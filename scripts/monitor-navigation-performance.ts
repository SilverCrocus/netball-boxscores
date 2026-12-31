import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { performance as nodePerformance } from 'node:perf_hooks';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
} from 'playwright';
import {
  DEFAULT_NAVIGATION_PERFORMANCE_BUDGETS,
  NAVIGATION_PERFORMANCE_SCHEMA,
  NavigationSampleMonitorError,
  calculateNavigationTiming,
  classifyNavigationMonitorFailure,
  countPreClickTargetRscRequests,
  createNavigationMonitorErrorReport,
  evaluateNavigationPerformance,
  navigationSampleLabel,
  renderNavigationMonitorErrorMarkdown,
  renderNavigationPerformanceMarkdown,
  shouldFailNavigationMonitor,
  summarizeNavigationSamples,
  validateNavigationPerformanceSamplePolicy,
  type IdlePrefetchMeasurement,
  type NavigationInteraction,
  type NavigationPerformanceReport,
  type NavigationProfile,
  type NavigationSample,
  type NavigationSampleFailureContext,
  type NavigationSampleFailureStage,
  type NavigationTransitionId,
  type PolicyContractMeasurement,
  type ProductionEndpointEvidence,
} from '@/lib/navigation-performance-monitor';

const DEFAULT_BASE_URL = 'https://www.centrepass.io';
const DEFAULT_OUTPUT_DIRECTORY = '.artifacts/performance-regression';
const DEFAULT_SAMPLES = 20;
const MAX_SAMPLES = 50;
const PAGE_TIMEOUT_MS = 45_000;
const INTENT_PREFETCH_TIMEOUT_MS = 5_000;
const INTENT_NO_REQUEST_GRACE_MS = 500;
const IDLE_OBSERVATION_MS = 3_000;
const IDLE_SETTLEMENT_TIMEOUT_MS = 2_000;
const POLICY_OBSERVATION_MS = 750;
const POST_READY_OBSERVATION_MS = 250;
const MAX_ENDPOINT_BODY_BYTES = 1_000_000;

type LogicalDestination = 'live' | 'standings' | 'rankings' | 'records';
type NetworkPhase = 'source' | 'intent' | 'post-click' | 'idle' | 'done';

interface TransitionDefinition {
  id: NavigationTransitionId;
  sourcePath: string;
  sourceDestination: LogicalDestination;
  targetDestination: LogicalDestination;
}

interface MonitorConfiguration {
  baseUrl: URL;
  expectedRelease: string | null;
  samples: number;
  enforceBudgets: boolean;
  outputDirectory: string;
}

interface EndpointResult {
  evidence: ProductionEndpointEvidence;
  body: unknown;
}

interface PageCounters {
  consoleErrors: number;
  pageErrors: number;
  unexpectedRequestFailures: number;
  benignAbortedRscRequests: number;
  serverErrors: number;
  sourceTargetRscRequests: number;
  intentTargetRscRequests: number;
  intentTargetRscSettled: number;
  intentTargetRscCompleted: number;
  intentTargetRscSized: number;
  postClickTargetRscRequests: number;
  ignoredKnownConsoleErrors: number;
  emittedRscRequests: number;
  settledRscRequests: number;
  completedRscRequests: number;
  sizedRscRequests: number;
  completedRscBytes: number;
  completedRscBytesAvailable: boolean;
}

interface PageObserver {
  counters: PageCounters;
  setPhase: (phase: NetworkPhase) => void;
  flush: () => Promise<void>;
  waitForRscSettlement: (timeoutMs: number) => Promise<boolean>;
}

interface ProbeWindow extends Window {
  __centrepassPerformanceProbe?: {
    startedAt: number | null;
    acknowledgementMs: number | null;
    observer: MutationObserver;
  };
}

type NavigationSampleIdentity = Pick<
  NavigationSampleFailureContext,
  'profile' | 'interaction' | 'transitionId' | 'sample'
>;

type NavigationSampleStageRunner = <T>(
  stage: NavigationSampleFailureStage,
  operation: () => Promise<T> | T,
) => Promise<T>;

async function runOptionalNavigationSampleStage<T>(
  stageRunner: NavigationSampleStageRunner | undefined,
  stage: NavigationSampleFailureStage,
  operation: () => Promise<T> | T,
): Promise<T> {
  return stageRunner ? stageRunner(stage, operation) : operation();
}

function argumentValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.find((value) => value.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function parseBoolean(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value.toLowerCase())) return true;
  if (['0', 'false', 'no', 'off'].includes(value.toLowerCase())) return false;
  throw new Error(`Expected a boolean value, received ${value}`);
}

function parseSampleCount(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return DEFAULT_SAMPLES;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_SAMPLES) {
    throw new Error(`Samples must be an integer between 1 and ${MAX_SAMPLES}`);
  }
  return parsed;
}

function parseBaseUrl(value: string | undefined): URL {
  const url = new URL(value || DEFAULT_BASE_URL);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Performance base URL must use HTTP or HTTPS');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('Performance base URL must not contain credentials, a query, or a fragment');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url;
}

function readConfiguration(): MonitorConfiguration {
  const configuration = {
    baseUrl: parseBaseUrl(
      argumentValue('base-url') ?? process.env.PERF_BASE_URL,
    ),
    expectedRelease: (
      argumentValue('expected-release')
      ?? process.env.PERF_EXPECTED_RELEASE_SHA
      ?? ''
    ).trim() || null,
    samples: parseSampleCount(
      argumentValue('samples') ?? process.env.PERF_SAMPLES,
    ),
    enforceBudgets: parseBoolean(
      argumentValue('enforce-budgets') ?? process.env.PERF_ENFORCE_BUDGETS,
    ),
    outputDirectory: path.resolve(
      argumentValue('output')
      ?? process.env.PERF_OUTPUT_DIRECTORY
      ?? DEFAULT_OUTPUT_DIRECTORY,
    ),
  };
  validateNavigationPerformanceSamplePolicy(
    configuration.samples,
    configuration.enforceBudgets,
  );
  return configuration;
}

function isLogicalDestination(
  pathname: string,
  destination: LogicalDestination,
): boolean {
  if (destination === 'standings') {
    return pathname === '/standings' || pathname.endsWith('/standings');
  }
  if (destination === 'live') {
    return pathname === '/live' || /^\/match\/[^/]+$/.test(pathname);
  }
  return pathname === `/${destination}`;
}

function isRscRequest(request: Request): boolean {
  try {
    return new URL(request.url()).searchParams.has('_rsc');
  } catch {
    return false;
  }
}

function isSameOriginRequest(request: Request, baseUrl: URL): boolean {
  try {
    return new URL(request.url()).origin === baseUrl.origin;
  } catch {
    return false;
  }
}

function isTargetRscRequest(
  request: Request,
  baseUrl: URL,
  destination: LogicalDestination,
): boolean {
  if (!isRscRequest(request) || !isSameOriginRequest(request, baseUrl)) return false;
  return isLogicalDestination(new URL(request.url()).pathname, destination);
}

function isKnownAnalyticsCspNoise(message: string): boolean {
  return (
    message.startsWith(
      "Loading the script 'https://www.googletagmanager.com/gtag/js?id=",
    )
    && message.includes(
      'violates the following Content Security Policy directive',
    )
  );
}

function createPageObserver(
  page: Page,
  baseUrl: URL,
  targetDestination: LogicalDestination | null,
): PageObserver {
  let phase: NetworkPhase = 'source';
  const requestPhases = new WeakMap<Request, NetworkPhase>();
  const successfulIntentTargetRscRequests = new WeakSet<Request>();
  const pendingRscRequests = new Set<Request>();
  const settlementWaiters = new Set<() => void>();
  const pending: Promise<void>[] = [];
  const counters: PageCounters = {
    consoleErrors: 0,
    pageErrors: 0,
    unexpectedRequestFailures: 0,
    benignAbortedRscRequests: 0,
    serverErrors: 0,
    sourceTargetRscRequests: 0,
    intentTargetRscRequests: 0,
    intentTargetRscSettled: 0,
    intentTargetRscCompleted: 0,
    intentTargetRscSized: 0,
    postClickTargetRscRequests: 0,
    ignoredKnownConsoleErrors: 0,
    emittedRscRequests: 0,
    settledRscRequests: 0,
    completedRscRequests: 0,
    sizedRscRequests: 0,
    completedRscBytes: 0,
    completedRscBytesAvailable: true,
  };

  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (isKnownAnalyticsCspNoise(message.text())) {
      counters.ignoredKnownConsoleErrors += 1;
      return;
    }
    counters.consoleErrors += 1;
  });
  page.on('pageerror', () => {
    counters.pageErrors += 1;
  });
  page.on('request', (request) => {
    if (!isSameOriginRequest(request, baseUrl)) return;
    requestPhases.set(request, phase);
    if (isRscRequest(request) && phase === 'idle') {
      counters.emittedRscRequests += 1;
      pendingRscRequests.add(request);
    }
    if (
      targetDestination
      && isTargetRscRequest(request, baseUrl, targetDestination)
    ) {
      if (phase === 'source') counters.sourceTargetRscRequests += 1;
      if (phase === 'intent') counters.intentTargetRscRequests += 1;
      if (phase === 'post-click') counters.postClickTargetRscRequests += 1;
    }
  });
  page.on('response', (response) => {
    const request = response.request();
    if (
      response.ok()
      && requestPhases.get(request) === 'intent'
      && targetDestination
      && isTargetRscRequest(request, baseUrl, targetDestination)
    ) {
      successfulIntentTargetRscRequests.add(request);
    }
    if (
      isSameOriginRequest(request, baseUrl)
      && response.status() >= 500
    ) {
      counters.serverErrors += 1;
    }
  });
  page.on('requestfailed', (request) => {
    if (!isSameOriginRequest(request, baseUrl)) return;
    const requestPhase = requestPhases.get(request);
    if (requestPhase === 'idle' && isRscRequest(request)) {
      counters.settledRscRequests += 1;
      pendingRscRequests.delete(request);
      if (pendingRscRequests.size === 0) {
        for (const notify of settlementWaiters) notify();
        settlementWaiters.clear();
      }
    }
    if (
      requestPhase === 'intent'
      && targetDestination
      && isTargetRscRequest(request, baseUrl, targetDestination)
    ) {
      counters.intentTargetRscSettled += 1;
    }
    const failure = request.failure()?.errorText ?? '';
    if (isRscRequest(request) && failure.includes('ERR_ABORTED')) {
      counters.benignAbortedRscRequests += 1;
      return;
    }
    counters.unexpectedRequestFailures += 1;
  });
  page.on('requestfinished', (request) => {
    if (!isSameOriginRequest(request, baseUrl)) return;
    const requestPhase = requestPhases.get(request);
    if (isRscRequest(request)) {
      if (requestPhase === 'idle') {
        counters.settledRscRequests += 1;
        counters.completedRscRequests += 1;
        pendingRscRequests.delete(request);
        if (pendingRscRequests.size === 0) {
          for (const notify of settlementWaiters) notify();
          settlementWaiters.clear();
        }
      }
      if (
        requestPhase === 'intent'
        && targetDestination
        && isTargetRscRequest(request, baseUrl, targetDestination)
      ) {
        counters.intentTargetRscSettled += 1;
        if (successfulIntentTargetRscRequests.has(request)) {
          counters.intentTargetRscCompleted += 1;
        }
      }
      const sizePromise = request.sizes()
        .then((sizes) => {
          if (requestPhase === 'idle') {
            counters.completedRscBytes += Math.max(0, sizes.responseBodySize);
            counters.sizedRscRequests += 1;
          }
          if (
            requestPhase === 'intent'
            && targetDestination
            && isTargetRscRequest(request, baseUrl, targetDestination)
            && successfulIntentTargetRscRequests.has(request)
          ) {
            counters.intentTargetRscSized += 1;
          }
        })
        .catch(() => {
          if (requestPhase === 'idle') {
            counters.completedRscBytesAvailable = false;
          }
        });
      pending.push(sizePromise);
    }
  });

  return {
    counters,
    setPhase(nextPhase) {
      phase = nextPhase;
    },
    async flush() {
      await Promise.allSettled(pending);
    },
    async waitForRscSettlement(timeoutMs) {
      if (pendingRscRequests.size === 0) return true;
      let timeout: ReturnType<typeof setTimeout> | null = null;
      await new Promise<void>((resolve) => {
        const settle = () => {
          if (timeout) clearTimeout(timeout);
          settlementWaiters.delete(settle);
          resolve();
        };
        settlementWaiters.add(settle);
        timeout = setTimeout(settle, timeoutMs);
      });
      return pendingRscRequests.size === 0;
    },
  };
}

async function fetchJson(
  baseUrl: URL,
  pathname: string,
): Promise<EndpointResult> {
  const url = new URL(pathname, baseUrl);
  const startedAt = nodePerformance.now();
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  const latencyMs = Math.round((nodePerformance.now() - startedAt) * 10) / 10;
  const declaredLength = Number(response.headers.get('content-length') ?? 0);
  if (
    Number.isFinite(declaredLength)
    && declaredLength > MAX_ENDPOINT_BODY_BYTES
  ) {
    throw new Error(`${pathname} response exceeded the bounded evidence size`);
  }
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_ENDPOINT_BODY_BYTES) {
    throw new Error(`${pathname} response exceeded the bounded evidence size`);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${pathname} did not return JSON`);
  }
  return {
    evidence: {
      status: response.status,
      ok: response.ok,
      latencyMs,
    },
    body,
  };
}

function objectValue(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object'
    ? value as Record<string, unknown>
    : {};
}

async function verifyProductionPrerequisites(
  configuration: MonitorConfiguration,
): Promise<{
  health: ProductionEndpointEvidence;
  readiness: ProductionEndpointEvidence;
  observedRelease: string;
  runtime: 'cloudflare' | 'next';
}> {
  const healthResult = await fetchJson(configuration.baseUrl, '/api/health');
  const readinessResult = await fetchJson(configuration.baseUrl, '/api/readiness');
  const healthBody = objectValue(healthResult.body);
  const readinessBody = objectValue(readinessResult.body);
  const release = objectValue(healthBody.release);
  const runtime = healthBody.runtime === 'cloudflare' ? 'cloudflare' : 'next';
  if (runtime === 'cloudflare' && (
    readinessBody.runtime !== runtime
    || objectValue(readinessBody.release).commit !== release.commit
  )) throw new Error('Production runtime or release changed during prerequisites');
  const observedRelease = typeof release.commit === 'string'
    ? release.commit
    : '';

  healthResult.evidence.ok = (
    healthResult.evidence.ok
    && healthBody.status === 'ok'
    && observedRelease.length > 0
  );
  readinessResult.evidence.ok = (
    readinessResult.evidence.ok
    && readinessBody.status === 'ready'
  );

  if (!healthResult.evidence.ok) {
    throw new Error('Production health prerequisite failed');
  }
  if (!readinessResult.evidence.ok) {
    throw new Error('Production readiness prerequisite failed');
  }
  if (
    configuration.expectedRelease
    && observedRelease !== configuration.expectedRelease
  ) {
    throw new Error(
      `Production release mismatch: expected ${configuration.expectedRelease}, observed ${observedRelease}`,
    );
  }

  return {
    runtime,
    health: healthResult.evidence,
    readiness: readinessResult.evidence,
    observedRelease,
  };
}

function contextOptions(profile: NavigationProfile) {
  if (profile === 'mobile') {
    return {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block' as const,
      reducedMotion: 'reduce' as const,
    };
  }
  return {
    viewport: { width: 1_440, height: 900 },
    hasTouch: false,
    isMobile: false,
    serviceWorkers: 'block' as const,
    reducedMotion: 'reduce' as const,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function waitForHeading(
  page: Page,
  previousHeading: string | null = null,
): Promise<string> {
  const visibleHeadings = page.locator('main h1:visible');
  const heading = previousHeading
    ? visibleHeadings.filter({
      hasNotText: new RegExp(`^\\s*${escapeRegExp(previousHeading)}\\s*$`),
    }).first()
    : visibleHeadings.first();
  await heading.waitFor({ state: 'visible', timeout: PAGE_TIMEOUT_MS });
  const text = (await heading.textContent())?.trim();
  if (!text) throw new Error('Page rendered without a meaningful main heading');
  return text;
}

async function gotoSource(
  page: Page,
  baseUrl: URL,
  sourcePath: string,
  sourceDestination: LogicalDestination,
  stageRunner?: NavigationSampleStageRunner,
): Promise<void> {
  await runOptionalNavigationSampleStage(
    stageRunner,
    'source_navigation',
    async () => {
      const response = await page.goto(new URL(sourcePath, baseUrl).toString(), {
        waitUntil: 'domcontentloaded',
        timeout: PAGE_TIMEOUT_MS,
      });
      if (!response || response.status() >= 400) {
        throw new Error(`Source route ${sourcePath} returned ${response?.status() ?? 'no response'}`);
      }
      const current = new URL(page.url());
      if (!isLogicalDestination(current.pathname, sourceDestination)) {
        throw new Error(`Source route ${sourcePath} resolved to an unexpected path`);
      }
    },
  );
  await runOptionalNavigationSampleStage(
    stageRunner,
    'source_heading',
    () => waitForHeading(page),
  );
}

async function findVisibleNavigationLink(
  page: Page,
  baseUrl: URL,
  destination: LogicalDestination,
) {
  const startedAt = nodePerformance.now();
  while (nodePerformance.now() - startedAt < PAGE_TIMEOUT_MS) {
    // A result table can add many anchors between the initial lookup and
    // a click. A locator by href survives this change in document order.
    const direct = page.locator(`a[href="/${destination}"]:visible`).first();
    if (await direct.count()) return direct;
    const links = page.locator('a:visible');
    const count = await links.count();
    for (let index = 0; index < count; index += 1) {
      const link = links.nth(index);
      const href = await link.getAttribute('href');
      if (!href) continue;
      const resolved = new URL(href, page.url());
      if (
        resolved.origin === baseUrl.origin
        && isLogicalDestination(resolved.pathname, destination)
      ) {
        return page.locator('a[href=' + JSON.stringify(href) + ']:visible').first();
      }
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`No visible navigation link found for ${destination}`);
}

async function discoverCanonicalStandingsPath(
  browser: Browser,
  baseUrl: URL,
): Promise<string> {
  const context = await browser.newContext(contextOptions('desktop'));
  const page = await context.newPage();
  try {
    await gotoSource(page, baseUrl, '/rankings', 'rankings');
    const link = await findVisibleNavigationLink(page, baseUrl, 'standings');
    const href = await link.getAttribute('href');
    if (!href) throw new Error('Standings link has no destination');
    const resolved = new URL(href, page.url());
    if (resolved.origin !== baseUrl.origin) {
      throw new Error('Standings link unexpectedly crosses origins');
    }
    return `${resolved.pathname}${resolved.search}`;
  } finally {
    await context.close();
  }
}

async function installAcknowledgementProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const probeWindow = window as ProbeWindow;
    probeWindow.__centrepassPerformanceProbe?.observer.disconnect();
    const state = {
      startedAt: null as number | null,
      acknowledgementMs: null as number | null,
      observer: new MutationObserver(() => {
        if (state.startedAt === null || state.acknowledgementMs !== null) return;
        const pending = document.querySelector(
          '[data-navigation-pending="true"]',
        );
        if (pending) {
          state.acknowledgementMs = performance.now() - state.startedAt;
        }
      }),
    };
    state.observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-navigation-pending'],
      subtree: true,
    });
    probeWindow.__centrepassPerformanceProbe = state;
  });
}

async function startAcknowledgementProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = (window as ProbeWindow).__centrepassPerformanceProbe;
    if (!state) throw new Error('Acknowledgement probe is not installed');
    state.startedAt = performance.now();
    state.acknowledgementMs = null;
  });
}

async function readAcknowledgementTiming(page: Page): Promise<number | null> {
  try {
    return await page.evaluate(() => {
      const state = (window as ProbeWindow).__centrepassPerformanceProbe;
      if (!state || state.startedAt === null) {
        throw new Error('Acknowledgement probe did not survive navigation');
      }
      return state.acknowledgementMs;
    });
  } catch {
    // A full-document transition replaces the source window. Preserve a
    // monotonic event-to-event route measurement and let the acknowledgement
    // gate treat the completed navigation itself as the first acknowledgement.
    return null;
  }
}

async function waitForIntentPrefetch(observer: PageObserver): Promise<number> {
  const startedAt = nodePerformance.now();
  while (nodePerformance.now() - startedAt < INTENT_PREFETCH_TIMEOUT_MS) {
    if (
      observer.counters.intentTargetRscRequests > 0
      && observer.counters.intentTargetRscSettled
        >= observer.counters.intentTargetRscRequests
    ) {
      break;
    }
    if (
      observer.counters.intentTargetRscRequests === 0
      && nodePerformance.now() - startedAt >= INTENT_NO_REQUEST_GRACE_MS
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await observer.flush();
  return Math.round((nodePerformance.now() - startedAt) * 10) / 10;
}

function waitForDestinationReady(
  page: Page,
  destination: LogicalDestination,
  sourceHeading: string,
  stageRunner: NavigationSampleStageRunner,
): Promise<number> {
  const ready = (async () => {
    await stageRunner(
      'destination_url',
      () => page.waitForURL(
        (url) => isLogicalDestination(url.pathname, destination),
        { timeout: PAGE_TIMEOUT_MS },
      ),
    );
    await stageRunner(
      'destination_heading',
      () => waitForHeading(page, sourceHeading),
    );
    return nodePerformance.now();
  })();
  // If the interaction itself fails before this promise is awaited, the page
  // close in the sample's finally block will reject the bounded Playwright
  // waits. Attach a side handler so that rejection is still observed safely.
  void ready.catch(() => undefined);
  return ready;
}

async function performInteraction(
  page: Page,
  baseUrl: URL,
  interaction: NavigationInteraction,
  observer: PageObserver,
  destination: LogicalDestination,
  stageRunner: NavigationSampleStageRunner,
): Promise<{
  intentPrefetchWaitMs: number;
  durationMs: number;
  acknowledgementMs: number | null;
  intentTargetRscRequests: number;
  intentTargetRscSettled: number;
  intentTargetRscCompleted: number;
  intentTargetRscSized: number;
}> {
  const link = await stageRunner(
    'link_discovery',
    () => findVisibleNavigationLink(
      page,
      baseUrl,
      destination,
    ),
  );
  let intentPrefetchWaitMs = 0;

  if (interaction === 'pointer') {
    observer.setPhase('intent');
    await stageRunner(
      'intent_activation',
      () => link.hover({ timeout: PAGE_TIMEOUT_MS }),
    );
    intentPrefetchWaitMs = await stageRunner(
      'intent_settlement',
      () => waitForIntentPrefetch(observer),
    );
  } else if (interaction === 'keyboard') {
    observer.setPhase('intent');
    await stageRunner('intent_activation', () => link.focus());
    intentPrefetchWaitMs = await stageRunner(
      'intent_settlement',
      () => waitForIntentPrefetch(observer),
    );
  }

  const sourceHeading = await stageRunner(
    'source_heading',
    () => waitForHeading(page),
  );
  const destinationReady = waitForDestinationReady(
    page,
    destination,
    sourceHeading,
    stageRunner,
  );
  await stageRunner(
    'probe_install',
    () => startAcknowledgementProbe(page),
  );
  const navigationStartedAt = nodePerformance.now();
  const intentEvidence = {
    intentTargetRscRequests: observer.counters.intentTargetRscRequests,
    intentTargetRscSettled: observer.counters.intentTargetRscSettled,
    intentTargetRscCompleted: observer.counters.intentTargetRscCompleted,
    intentTargetRscSized: observer.counters.intentTargetRscSized,
  };
  observer.setPhase('post-click');
  await stageRunner('navigation_activation', async () => {
    if (interaction === 'pointer') {
      await link.click({ timeout: PAGE_TIMEOUT_MS });
    } else if (interaction === 'keyboard') {
      await link.press('Enter', { timeout: PAGE_TIMEOUT_MS });
    } else {
      await link.tap({ timeout: PAGE_TIMEOUT_MS });
    }
  });

  const destinationReadyAt = await destinationReady;
  const acknowledgementMs = await readAcknowledgementTiming(page);
  const timings = calculateNavigationTiming(
    navigationStartedAt,
    destinationReadyAt,
    acknowledgementMs,
  );
  // Keep observing briefly after readiness for hydration failures and late
  // network activity without adding this window to route or acknowledgement
  // timing.
  await stageRunner(
    'post_ready_observation',
    () => page.waitForTimeout(POST_READY_OBSERVATION_MS),
  );
  observer.setPhase('done');
  return {
    intentPrefetchWaitMs,
    ...timings,
    ...intentEvidence,
  };
}

async function runNavigationSample(
  context: BrowserContext,
  baseUrl: URL,
  transition: TransitionDefinition,
  profile: NavigationProfile,
  interaction: NavigationInteraction,
  sampleNumber: number,
): Promise<NavigationSample> {
  const identity: NavigationSampleIdentity = {
    profile,
    interaction,
    transitionId: transition.id,
    sample: navigationSampleLabel(sampleNumber),
  };
  let currentStage: NavigationSampleFailureStage = 'source_navigation';
  const stageRunner: NavigationSampleStageRunner = async (
    stage,
    operation,
  ) => {
    currentStage = stage;
    try {
      return await operation();
    } catch (error) {
      if (error instanceof NavigationSampleMonitorError) throw error;
      throw new NavigationSampleMonitorError({ ...identity, stage });
    }
  };
  let page: Page | null = null;
  let primaryError: unknown;
  try {
    const samplePage = await stageRunner(
      'source_navigation',
      () => context.newPage(),
    );
    page = samplePage;
    const observer = await stageRunner(
      'probe_install',
      () => createPageObserver(
        samplePage,
        baseUrl,
        transition.targetDestination,
      ),
    );
    await gotoSource(
      samplePage,
      baseUrl,
      transition.sourcePath,
      transition.sourceDestination,
      stageRunner,
    );
    await stageRunner(
      'probe_install',
      () => installAcknowledgementProbe(samplePage),
    );
    const interactionResult = await performInteraction(
      samplePage,
      baseUrl,
      interaction,
      observer,
      transition.targetDestination,
      stageRunner,
    );
    await stageRunner('post_ready_observation', () => observer.flush());

    return {
      transitionId: transition.id,
      profile,
      interaction,
      sample: sampleNumber,
      sourcePath: transition.sourcePath.split('?')[0] ?? transition.sourcePath,
      targetPath: `/${transition.targetDestination}`,
      durationMs: interactionResult.durationMs,
      acknowledgementMs: interactionResult.acknowledgementMs,
      intentPrefetchWaitMs: interactionResult.intentPrefetchWaitMs,
      intentTargetRscRequests: interactionResult.intentTargetRscRequests,
      intentTargetRscSettled: interactionResult.intentTargetRscSettled,
      intentTargetRscCompleted: interactionResult.intentTargetRscCompleted,
      intentTargetRscSized: interactionResult.intentTargetRscSized,
      postClickTargetRscRequests: observer.counters.postClickTargetRscRequests,
      consoleErrors: observer.counters.consoleErrors,
      ignoredKnownConsoleErrors: observer.counters.ignoredKnownConsoleErrors,
      pageErrors: observer.counters.pageErrors,
      unexpectedRequestFailures: observer.counters.unexpectedRequestFailures,
      benignAbortedRscRequests: observer.counters.benignAbortedRscRequests,
      serverErrors: observer.counters.serverErrors,
    };
  } catch (error) {
    primaryError = error;
    if (error instanceof NavigationSampleMonitorError) throw error;
    throw new NavigationSampleMonitorError({ ...identity, stage: currentStage });
  } finally {
    if (page) {
      try {
        await page.close();
      } catch {
        if (!primaryError) {
          throw new NavigationSampleMonitorError({
            ...identity,
            stage: 'post_ready_observation',
          });
        }
      }
    }
  }
}

async function measureTransitionMatrix(
  browser: Browser,
  baseUrl: URL,
  transitions: readonly TransitionDefinition[],
  samplesPerTransition: number,
): Promise<NavigationSample[]> {
  const samples: NavigationSample[] = [];
  for (const profile of ['desktop', 'mobile'] as const) {
    const context = await browser.newContext(contextOptions(profile));
    const interaction: NavigationInteraction = profile === 'desktop'
      ? 'pointer'
      : 'touch';
    try {
      for (const transition of transitions) {
        // One excluded warmup preserves a comparable browser/cache state without
        // presenting the monitor as a load test.
        await runNavigationSample(
          context,
          baseUrl,
          transition,
          profile,
          interaction,
          0,
        );
        for (let sampleNumber = 1; sampleNumber <= samplesPerTransition; sampleNumber += 1) {
          samples.push(await runNavigationSample(
            context,
            baseUrl,
            transition,
            profile,
            interaction,
            sampleNumber,
          ));
        }
      }
    } finally {
      await context.close();
    }
  }

  const keyboardContext = await browser.newContext(contextOptions('desktop'));
  try {
    for (const transition of transitions.filter(({ id }) => (
      id === 'records-to-rankings' || id === 'live-to-records'
    ))) {
      await runNavigationSample(
        keyboardContext,
        baseUrl,
        transition,
        'desktop',
        'keyboard',
        0,
      );
      for (let sampleNumber = 1; sampleNumber <= samplesPerTransition; sampleNumber += 1) {
        samples.push(await runNavigationSample(
          keyboardContext,
          baseUrl,
          transition,
          'desktop',
          'keyboard',
          sampleNumber,
        ));
      }
    }
  } finally {
    await keyboardContext.close();
  }
  return samples;
}

async function measureIdlePrefetch(
  browser: Browser,
  baseUrl: URL,
): Promise<IdlePrefetchMeasurement> {
  const context = await browser.newContext(contextOptions('desktop'));
  const page = await context.newPage();
  const observer = createPageObserver(page, baseUrl, null);
  observer.setPhase('idle');
  try {
    await gotoSource(page, baseUrl, '/records', 'records');
    await new Promise((resolve) => setTimeout(resolve, IDLE_OBSERVATION_MS));
    observer.setPhase('done');
    await observer.waitForRscSettlement(IDLE_SETTLEMENT_TIMEOUT_MS);
    await observer.flush();
    return {
      route: '/records',
      observedForMs: IDLE_OBSERVATION_MS,
      emittedRscRequests: observer.counters.emittedRscRequests,
      settledRscRequests: observer.counters.settledRscRequests,
      completedRscRequests: observer.counters.completedRscRequests,
      sizedRscRequests: observer.counters.sizedRscRequests,
      completedRscBytes: observer.counters.completedRscBytesAvailable
        ? observer.counters.completedRscBytes
        : null,
      benignAbortedRscRequests: observer.counters.benignAbortedRscRequests,
      unexpectedRequestFailures: observer.counters.unexpectedRequestFailures,
      serverErrors: observer.counters.serverErrors,
    };
  } finally {
    await context.close();
  }
}

async function measureConstrainedPolicyContract(
  browser: Browser,
  baseUrl: URL,
  input: {
    id: string;
    sourcePath: string;
    sourceDestination: LogicalDestination;
    targetDestination: LogicalDestination;
    saveData: boolean;
    effectiveType: string;
  },
): Promise<PolicyContractMeasurement> {
  const context = await browser.newContext(contextOptions('desktop'));
  await context.addInitScript(({ saveData, effectiveType }) => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData, effectiveType },
    });
  }, {
    saveData: input.saveData,
    effectiveType: input.effectiveType,
  });
  const page = await context.newPage();
  const observer = createPageObserver(page, baseUrl, input.targetDestination);
  try {
    await gotoSource(
      page,
      baseUrl,
      input.sourcePath,
      input.sourceDestination,
    );
    const link = await findVisibleNavigationLink(
      page,
      baseUrl,
      input.targetDestination,
    );
    observer.setPhase('intent');
    await link.hover({ timeout: PAGE_TIMEOUT_MS });
    await new Promise((resolve) => setTimeout(resolve, POLICY_OBSERVATION_MS));
    observer.setPhase('done');
    await observer.flush();
    return {
      id: input.id,
      profile: 'desktop',
      sourcePath: input.sourcePath,
      targetPath: `/${input.targetDestination}`,
      preClickTargetRscRequests: countPreClickTargetRscRequests(
        observer.counters.sourceTargetRscRequests,
        observer.counters.intentTargetRscRequests,
      ),
      observationMs: POLICY_OBSERVATION_MS,
    };
  } finally {
    await context.close();
  }
}

async function measurePolicyContracts(
  browser: Browser,
  baseUrl: URL,
): Promise<PolicyContractMeasurement[]> {
  return [
    await measureConstrainedPolicyContract(browser, baseUrl, {
      id: 'save-data-records-to-rankings',
      sourcePath: '/records',
      sourceDestination: 'records',
      targetDestination: 'rankings',
      saveData: true,
      effectiveType: '4g',
    }),
    await measureConstrainedPolicyContract(browser, baseUrl, {
      id: '2g-live-to-records',
      sourcePath: '/live',
      sourceDestination: 'live',
      targetDestination: 'records',
      saveData: false,
      effectiveType: '2g',
    }),
  ];
}

async function writeReport(
  configuration: MonitorConfiguration,
  report: NavigationPerformanceReport,
): Promise<void> {
  await mkdir(configuration.outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(configuration.outputDirectory, 'navigation-performance.json'),
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8',
    ),
    writeFile(
      path.join(configuration.outputDirectory, 'navigation-performance.md'),
      renderNavigationPerformanceMarkdown(report),
      'utf8',
    ),
  ]);
}

async function writeMonitorError(
  configuration: MonitorConfiguration | null,
  startedAt: string,
  error: unknown,
): Promise<void> {
  const outputDirectory = configuration?.outputDirectory
    ?? path.resolve(DEFAULT_OUTPUT_DIRECTORY);
  await mkdir(outputDirectory, { recursive: true });
  const payload = createNavigationMonitorErrorReport(
    startedAt,
    new Date().toISOString(),
    error,
  );
  await Promise.all([
    writeFile(
      path.join(outputDirectory, 'navigation-performance-error.json'),
      `${JSON.stringify(payload, null, 2)}\n`,
      'utf8',
    ),
    writeFile(
      path.join(outputDirectory, 'navigation-performance-error.md'),
      renderNavigationMonitorErrorMarkdown(payload),
      'utf8',
    ),
  ]);
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  let configuration: MonitorConfiguration | null = null;
  let browser: Browser | null = null;

  try {
    configuration = readConfiguration();
    const prerequisites = await verifyProductionPrerequisites(configuration);
    browser = await chromium.launch({ headless: true, channel: process.env.CP_BROWSER_CHANNEL });
    const canonicalStandingsPath = await discoverCanonicalStandingsPath(
      browser,
      configuration.baseUrl,
    );
    const transitions: TransitionDefinition[] = [
      {
        id: 'records-to-rankings',
        sourcePath: '/records',
        sourceDestination: 'records',
        targetDestination: 'rankings',
      },
      {
        id: 'rankings-to-standings',
        sourcePath: '/rankings',
        sourceDestination: 'rankings',
        targetDestination: 'standings',
      },
      {
        id: 'standings-to-live',
        sourcePath: canonicalStandingsPath,
        sourceDestination: 'standings',
        targetDestination: 'live',
      },
      {
        id: 'live-to-records',
        sourcePath: '/live',
        sourceDestination: 'live',
        targetDestination: 'records',
      },
    ];

    const idlePrefetch = await measureIdlePrefetch(
      browser,
      configuration.baseUrl,
    );
    const policyContracts = await measurePolicyContracts(
      browser,
      configuration.baseUrl,
    );
    const samples = await measureTransitionMatrix(
      browser,
      configuration.baseUrl,
      transitions,
      configuration.samples,
    );
    const summaries = summarizeNavigationSamples(samples);
    const gates = evaluateNavigationPerformance({
      runtime: prerequisites.runtime,
      summaries,
      configuredSamples: configuration.samples,
      idlePrefetch,
      policyContracts,
      budgets: DEFAULT_NAVIGATION_PERFORMANCE_BUDGETS,
      budgetsEnforced: configuration.enforceBudgets,
    });
    const passed = gates.every((gate) => gate.status !== 'fail');
    const report: NavigationPerformanceReport = {
      schema: NAVIGATION_PERFORMANCE_SCHEMA,
      runtime: prerequisites.runtime,
      startedAt,
      completedAt: new Date().toISOString(),
      baseUrl: configuration.baseUrl.origin,
      expectedRelease: configuration.expectedRelease,
      observedRelease: prerequisites.observedRelease,
      health: prerequisites.health,
      readiness: prerequisites.readiness,
      configuredSamples: configuration.samples,
      budgets: DEFAULT_NAVIGATION_PERFORMANCE_BUDGETS,
      summaries,
      samples,
      idlePrefetch,
      policyContracts,
      gates,
      passed,
      budgetsEnforced: configuration.enforceBudgets,
    };
    await writeReport(configuration, report);
    process.stdout.write(renderNavigationPerformanceMarkdown(report));
    if (shouldFailNavigationMonitor(gates, configuration.enforceBudgets)) {
      process.exitCode = 2;
    }
  } catch (error) {
    await writeMonitorError(configuration, startedAt, error);
    throw error;
  } finally {
    await browser?.close();
  }
}

main().catch((error: unknown) => {
  const failure = classifyNavigationMonitorFailure(error);
  process.stderr.write(
    `Navigation performance monitor failed (${failure.code}): ${failure.message}\n`,
  );
  process.exitCode = 1;
});
