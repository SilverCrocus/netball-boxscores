export const NAVIGATION_PERFORMANCE_SCHEMA =
  'centrepass-navigation-performance.v1' as const;
export const MIN_ENFORCED_NAVIGATION_SAMPLES = 20;

export type NavigationProfile = 'desktop' | 'mobile';
export type NavigationInteraction = 'pointer' | 'touch' | 'keyboard';
export type GateStatus = 'pass' | 'fail' | 'observe';
export type NavigationTransitionId =
  | 'records-to-rankings'
  | 'rankings-to-standings'
  | 'standings-to-live'
  | 'live-to-records';
export type NavigationSampleLabel = 'warmup' | `measured-${number}`;
export type NavigationSampleFailureStage =
  | 'source_navigation'
  | 'source_heading'
  | 'probe_install'
  | 'link_discovery'
  | 'intent_activation'
  | 'intent_settlement'
  | 'navigation_activation'
  | 'destination_url'
  | 'destination_heading'
  | 'post_ready_observation';

const NAVIGATION_SAMPLE_FAILURE_REASONS = {
  source_navigation: 'source_navigation_failed',
  source_heading: 'source_heading_unavailable',
  probe_install: 'probe_install_failed',
  link_discovery: 'navigation_link_unavailable',
  intent_activation: 'intent_activation_failed',
  intent_settlement: 'intent_settlement_failed',
  navigation_activation: 'navigation_activation_failed',
  destination_url: 'destination_url_unavailable',
  destination_heading: 'destination_heading_unavailable',
  post_ready_observation: 'post_ready_observation_failed',
} as const satisfies Record<NavigationSampleFailureStage, string>;

export type NavigationSampleFailureReason =
  typeof NAVIGATION_SAMPLE_FAILURE_REASONS[NavigationSampleFailureStage];

export interface NavigationSampleFailureContext {
  readonly profile: NavigationProfile;
  readonly interaction: NavigationInteraction;
  readonly transitionId: NavigationTransitionId;
  readonly sample: NavigationSampleLabel;
  readonly stage: NavigationSampleFailureStage;
  readonly reason: NavigationSampleFailureReason;
}

type NavigationSampleFailureInput =
  Omit<NavigationSampleFailureContext, 'reason'>;

export class NavigationSampleMonitorError extends Error {
  readonly context: NavigationSampleFailureContext;

  constructor(input: NavigationSampleFailureInput) {
    super('A navigation sample could not be completed.');
    this.name = 'NavigationSampleMonitorError';
    this.context = Object.freeze({
      ...input,
      reason: NAVIGATION_SAMPLE_FAILURE_REASONS[input.stage],
    });
  }
}

export function navigationSampleLabel(
  sampleNumber: number,
): NavigationSampleLabel {
  return sampleNumber === 0 ? 'warmup' : `measured-${sampleNumber}`;
}

export interface NavigationPerformanceBudgets {
  routeP95Ms: number;
  acknowledgementP95Ms: number;
  maxIdleRscRequests: number;
  maxIdleRscBytes: number;
  maxUnexpectedRequestFailures: number;
  maxServerErrors: number;
}

export const DEFAULT_NAVIGATION_PERFORMANCE_BUDGETS: NavigationPerformanceBudgets = {
  routeP95Ms: 2_000,
  acknowledgementP95Ms: 150,
  maxIdleRscRequests: 8,
  // Phase 7 completed 14,485 response-body bytes. Keep some transport/build
  // headroom while retaining a meaningful regression boundary.
  maxIdleRscBytes: 20_000,
  maxUnexpectedRequestFailures: 0,
  maxServerErrors: 0,
};

export interface NavigationSample {
  transitionId: string;
  profile: NavigationProfile;
  interaction: NavigationInteraction;
  sample: number;
  sourcePath: string;
  targetPath: string;
  durationMs: number;
  acknowledgementMs: number | null;
  intentPrefetchWaitMs: number;
  intentTargetRscRequests: number;
  intentTargetRscSettled: number;
  intentTargetRscCompleted: number;
  intentTargetRscSized: number;
  postClickTargetRscRequests: number;
  consoleErrors: number;
  ignoredKnownConsoleErrors: number;
  pageErrors: number;
  unexpectedRequestFailures: number;
  benignAbortedRscRequests: number;
  serverErrors: number;
}

export interface NavigationSummary {
  transitionId: string;
  profile: NavigationProfile;
  interaction: NavigationInteraction;
  count: number;
  durationP50Ms: number;
  durationP95Ms: number;
  acknowledgementP50Ms: number;
  acknowledgementP95Ms: number;
  intentTargetRscRequests: number;
  intentTargetRscSettled: number;
  intentTargetRscCompleted: number;
  intentTargetRscSized: number;
  intentRequestSamples: number;
  intentSettledSamples: number;
  consumedIntentSamples: number;
  postClickTargetRscRequests: number;
  consoleErrors: number;
  ignoredKnownConsoleErrors: number;
  pageErrors: number;
  unexpectedRequestFailures: number;
  benignAbortedRscRequests: number;
  serverErrors: number;
}

export interface IdlePrefetchMeasurement {
  route: string;
  observedForMs: number;
  emittedRscRequests: number;
  settledRscRequests: number;
  completedRscRequests: number;
  sizedRscRequests: number;
  completedRscBytes: number | null;
  benignAbortedRscRequests: number;
  unexpectedRequestFailures: number;
  serverErrors: number;
}

export interface PolicyContractMeasurement {
  id: string;
  profile: NavigationProfile;
  sourcePath: string;
  targetPath: string;
  preClickTargetRscRequests: number;
  observationMs: number;
}

export interface GateResult {
  id: string;
  status: GateStatus;
  message: string;
}

const REPORT_ONLY_PERFORMANCE_BUDGET_GATES = new Set([
  'idle-prefetch-requests',
  'idle-prefetch-bytes',
]);

function isPerformanceBudgetGate(gate: GateResult): boolean {
  return (
    gate.id.startsWith('route-p95:')
    || gate.id.startsWith('acknowledgement-p95:')
    || REPORT_ONLY_PERFORMANCE_BUDGET_GATES.has(gate.id)
  );
}

export function shouldFailNavigationMonitor(
  gates: readonly GateResult[],
  budgetsEnforced: boolean,
): boolean {
  return gates.some((gate) => (
    gate.status === 'fail'
    && (budgetsEnforced || !isPerformanceBudgetGate(gate))
  ));
}

export interface ProductionEndpointEvidence {
  status: number;
  ok: boolean;
  latencyMs: number;
}

export interface NavigationPerformanceReport {
  runtime?: 'cloudflare' | 'next';
  schema: typeof NAVIGATION_PERFORMANCE_SCHEMA;
  startedAt: string;
  completedAt: string;
  baseUrl: string;
  expectedRelease: string | null;
  observedRelease: string;
  health: ProductionEndpointEvidence;
  readiness: ProductionEndpointEvidence;
  configuredSamples: number;
  budgets: NavigationPerformanceBudgets;
  summaries: NavigationSummary[];
  samples: NavigationSample[];
  idlePrefetch: IdlePrefetchMeasurement;
  policyContracts: PolicyContractMeasurement[];
  gates: GateResult[];
  passed: boolean;
  budgetsEnforced: boolean;
}

export interface NavigationMonitorFailure {
  code:
    | 'invalid_configuration'
    | 'production_prerequisite_failed'
    | 'production_release_mismatch'
    | 'route_discovery_failed'
    | 'navigation_sample_failed'
    | 'browser_monitor_failed'
    | 'unknown_monitor_failure';
  message: string;
  context?: NavigationSampleFailureContext;
}

export interface NavigationMonitorErrorReport {
  schema: typeof NAVIGATION_PERFORMANCE_SCHEMA;
  status: 'error';
  startedAt: string;
  completedAt: string;
  reason: NavigationMonitorFailure['code'];
  message: string;
  context?: NavigationSampleFailureContext;
}

function rounded(value: number): number {
  return Math.round(value * 10) / 10;
}

export function validateNavigationPerformanceSamplePolicy(
  samples: number,
  enforceBudgets: boolean,
): void {
  if (enforceBudgets && samples < MIN_ENFORCED_NAVIGATION_SAMPLES) {
    throw new Error(
      `Budget enforcement requires at least ${MIN_ENFORCED_NAVIGATION_SAMPLES} samples per transition`,
    );
  }
}

export function countPreClickTargetRscRequests(
  sourceTargetRscRequests: number,
  intentTargetRscRequests: number,
): number {
  return sourceTargetRscRequests + intentTargetRscRequests;
}

export function calculateNavigationTiming(
  navigationStartedAtMs: number,
  destinationObservedAtMs: number,
  acknowledgementMs: number | null,
): Pick<NavigationSample, 'durationMs' | 'acknowledgementMs'> {
  if (destinationObservedAtMs < navigationStartedAtMs) {
    throw new Error('Destination observation preceded navigation start');
  }
  return {
    durationMs: rounded(destinationObservedAtMs - navigationStartedAtMs),
    acknowledgementMs: acknowledgementMs === null
      ? null
      : rounded(acknowledgementMs),
  };
}

export function classifyNavigationMonitorFailure(
  error: unknown,
): NavigationMonitorFailure {
  if (error instanceof NavigationSampleMonitorError) {
    return {
      code: 'navigation_sample_failed',
      message: 'A navigation sample could not be completed.',
      context: error.context,
    };
  }
  const message = error instanceof Error ? error.message : '';
  if (
    message.startsWith('Samples must be ')
    || message.startsWith('Expected a boolean value')
    || message.startsWith('Performance base URL')
    || message.startsWith('Budget enforcement requires')
  ) {
    return {
      code: 'invalid_configuration',
      message: 'The navigation monitor configuration is invalid.',
    };
  }
  if (
    message.startsWith('Production health prerequisite failed')
    || message.startsWith('Production readiness prerequisite failed')
  ) {
    return {
      code: 'production_prerequisite_failed',
      message: 'Production health or readiness checks did not pass.',
    };
  }
  if (message.startsWith('Production release mismatch')) {
    return {
      code: 'production_release_mismatch',
      message: 'Production is not running the expected release.',
    };
  }
  if (
    message.startsWith('No visible navigation link found')
    || message.startsWith('Standings link ')
    || message.startsWith('Source route ')
  ) {
    return {
      code: 'route_discovery_failed',
      message: 'A required navigation route could not be verified.',
    };
  }
  if (/^(desktop|mobile)\/(pointer|touch|keyboard)\//.test(message)) {
    return {
      code: 'navigation_sample_failed',
      message: 'A navigation sample could not be completed.',
    };
  }
  if (error instanceof Error) {
    return {
      code: 'browser_monitor_failed',
      message: 'The browser performance monitor did not complete.',
    };
  }
  return {
    code: 'unknown_monitor_failure',
    message: 'The navigation monitor ended unexpectedly.',
  };
}

export function createNavigationMonitorErrorReport(
  startedAt: string,
  completedAt: string,
  error: unknown,
): NavigationMonitorErrorReport {
  const failure = classifyNavigationMonitorFailure(error);
  return {
    schema: NAVIGATION_PERFORMANCE_SCHEMA,
    status: 'error',
    startedAt,
    completedAt,
    reason: failure.code,
    message: failure.message,
    ...(failure.context ? { context: failure.context } : {}),
  };
}

export function renderNavigationMonitorErrorMarkdown(
  report: NavigationMonitorErrorReport,
): string {
  const lines = [
    '# CentrePass navigation performance',
    '',
    `**MONITOR ERROR** — ${report.message}`,
    '',
    `Reason: \`${report.reason}\``,
  ];
  if (report.context) {
    lines.push(
      '',
      '## Navigation sample context',
      '',
      `- Profile: \`${report.context.profile}\``,
      `- Interaction: \`${report.context.interaction}\``,
      `- Transition: \`${report.context.transitionId}\``,
      `- Sample: \`${report.context.sample}\``,
      `- Stage: \`${report.context.stage}\``,
      `- Failure reason: \`${report.context.reason}\``,
    );
  }
  return `${lines.join('\n')}\n`;
}

export function nearestRank(values: readonly number[], percentile: number): number {
  if (values.length === 0) return 0;
  if (!Number.isFinite(percentile) || percentile <= 0 || percentile > 1) {
    throw new Error('Percentile must be greater than zero and at most one');
  }

  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(percentile * sorted.length) - 1);
  return rounded(sorted[index] ?? 0);
}

function effectiveAcknowledgement(sample: NavigationSample): number {
  // A route that commits before its pending indicator can paint has already
  // acknowledged the action. Slow routes must surface the pending state.
  return sample.acknowledgementMs ?? sample.durationMs;
}

export function summarizeNavigationSamples(
  samples: readonly NavigationSample[],
): NavigationSummary[] {
  const groups = new Map<string, NavigationSample[]>();
  for (const sample of samples) {
    const key = [sample.transitionId, sample.profile, sample.interaction].join(':');
    const group = groups.get(key) ?? [];
    group.push(sample);
    groups.set(key, group);
  }

  return [...groups.values()]
    .map((group) => {
      const first = group[0];
      if (!first) throw new Error('Navigation sample group is unexpectedly empty');
      return {
        transitionId: first.transitionId,
        profile: first.profile,
        interaction: first.interaction,
        count: group.length,
        durationP50Ms: nearestRank(group.map((sample) => sample.durationMs), 0.5),
        durationP95Ms: nearestRank(group.map((sample) => sample.durationMs), 0.95),
        acknowledgementP50Ms: nearestRank(
          group.map(effectiveAcknowledgement),
          0.5,
        ),
        acknowledgementP95Ms: nearestRank(
          group.map(effectiveAcknowledgement),
          0.95,
        ),
        intentTargetRscRequests: group.reduce(
          (total, sample) => total + sample.intentTargetRscRequests,
          0,
        ),
        intentTargetRscSettled: group.reduce(
          (total, sample) => total + sample.intentTargetRscSettled,
          0,
        ),
        intentTargetRscCompleted: group.reduce(
          (total, sample) => total + sample.intentTargetRscCompleted,
          0,
        ),
        intentTargetRscSized: group.reduce(
          (total, sample) => total + sample.intentTargetRscSized,
          0,
        ),
        intentRequestSamples: group.filter(
          (sample) => sample.intentTargetRscRequests > 0,
        ).length,
        intentSettledSamples: group.filter((sample) => (
          sample.intentTargetRscRequests > 0
          && sample.intentTargetRscSettled === sample.intentTargetRscRequests
        )).length,
        consumedIntentSamples: group.filter((sample) => (
          sample.intentTargetRscRequests > 0
          && sample.intentTargetRscCompleted === sample.intentTargetRscRequests
          && sample.intentTargetRscSized === sample.intentTargetRscRequests
        )).length,
        postClickTargetRscRequests: group.reduce(
          (total, sample) => total + sample.postClickTargetRscRequests,
          0,
        ),
        consoleErrors: group.reduce(
          (total, sample) => total + sample.consoleErrors,
          0,
        ),
        ignoredKnownConsoleErrors: group.reduce(
          (total, sample) => total + sample.ignoredKnownConsoleErrors,
          0,
        ),
        pageErrors: group.reduce(
          (total, sample) => total + sample.pageErrors,
          0,
        ),
        unexpectedRequestFailures: group.reduce(
          (total, sample) => total + sample.unexpectedRequestFailures,
          0,
        ),
        benignAbortedRscRequests: group.reduce(
          (total, sample) => total + sample.benignAbortedRscRequests,
          0,
        ),
        serverErrors: group.reduce(
          (total, sample) => total + sample.serverErrors,
          0,
        ),
      };
    })
    .sort((left, right) => (
      left.profile.localeCompare(right.profile)
      || left.transitionId.localeCompare(right.transitionId)
      || left.interaction.localeCompare(right.interaction)
    ));
}

interface GateInput {
  runtime?: 'cloudflare' | 'next';
  summaries: readonly NavigationSummary[];
  configuredSamples: number;
  idlePrefetch: IdlePrefetchMeasurement;
  policyContracts: readonly PolicyContractMeasurement[];
  budgets?: NavigationPerformanceBudgets;
  budgetsEnforced?: boolean;
}

function hasCompleteIdlePrefetchEvidence(
  measurement: IdlePrefetchMeasurement,
): boolean {
  return (
    measurement.settledRscRequests === measurement.emittedRscRequests
    && measurement.completedRscRequests + measurement.benignAbortedRscRequests
      === measurement.emittedRscRequests
    && measurement.sizedRscRequests === measurement.completedRscRequests
    && measurement.unexpectedRequestFailures === 0
  );
}

export function evaluateNavigationPerformance({
  runtime = 'next',
  summaries,
  configuredSamples,
  idlePrefetch,
  policyContracts,
  budgets = DEFAULT_NAVIGATION_PERFORMANCE_BUDGETS,
  budgetsEnforced = false,
}: GateInput): GateResult[] {
  const gates: GateResult[] = [];

  if (budgetsEnforced) {
    gates.push({
      id: 'minimum-enforced-samples',
      status: configuredSamples >= MIN_ENFORCED_NAVIGATION_SAMPLES
        ? 'pass'
        : 'fail',
      message: `budget enforcement configured ${configuredSamples}/${MIN_ENFORCED_NAVIGATION_SAMPLES} minimum samples per transition`,
    });
  }

  for (const summary of summaries) {
    const label = `${summary.profile}/${summary.interaction}/${summary.transitionId}`;
    gates.push({
      id: `samples:${label}`,
      status: summary.count >= configuredSamples ? 'pass' : 'fail',
      message: `${label} captured ${summary.count}/${configuredSamples} required samples`,
    });
    gates.push({
      id: `route-p95:${label}`,
      status: summary.durationP95Ms <= budgets.routeP95Ms ? 'pass' : 'fail',
      message: `${label} route p95 ${summary.durationP95Ms}ms (budget ${budgets.routeP95Ms}ms)`,
    });
    gates.push({
      id: `acknowledgement-p95:${label}`,
      status: summary.acknowledgementP95Ms <= budgets.acknowledgementP95Ms
        ? 'pass'
        : 'fail',
      message: `${label} acknowledgement p95 ${summary.acknowledgementP95Ms}ms (budget ${budgets.acknowledgementP95Ms}ms)`,
    });

    const runtimeErrors = summary.consoleErrors + summary.pageErrors;
    gates.push({
      id: `runtime-errors:${label}`,
      status: runtimeErrors === 0 ? 'pass' : 'fail',
      message: `${label} recorded ${runtimeErrors} browser runtime error(s)`,
    });
    gates.push({
      id: `network-errors:${label}`,
      status: (
        summary.unexpectedRequestFailures <= budgets.maxUnexpectedRequestFailures
        && summary.serverErrors <= budgets.maxServerErrors
      ) ? 'pass' : 'fail',
      message: `${label} recorded ${summary.unexpectedRequestFailures} unexpected request failure(s) and ${summary.serverErrors} HTTP 5xx response(s)`,
    });

    const shouldRequireIntentPrefetchEvidence = (
      summary.profile === 'desktop'
      && ['pointer', 'keyboard'].includes(summary.interaction)
      && ['records-to-rankings', 'live-to-records'].includes(summary.transitionId)
    );
    if (runtime === 'cloudflare') {
      // The Vite client ships all routes together. A Worker transition must
      // not emit Next.js flight requests at any stage of navigation.
      const requests = summary.intentTargetRscRequests + summary.postClickTargetRscRequests;
      gates.push({
        id: `worker-routing:${label}`,
        status: requests === 0 ? 'pass' : 'fail',
        message: `${label} emitted ${requests} unexpected Next.js route requests on Cloudflare`,
      });
    } else if (shouldRequireIntentPrefetchEvidence) {
      const hasCompleteIntentPrefetchEvidence = (
        summary.intentRequestSamples === summary.count
        && summary.intentSettledSamples === summary.count
        && summary.intentTargetRscCompleted > 0
        && summary.intentTargetRscSized === summary.intentTargetRscCompleted
      );
      gates.push({
        id: `intent-prefetch:${label}`,
        status: hasCompleteIntentPrefetchEvidence ? 'pass' : 'fail',
        message: `${label} emitted intent requests in ${summary.intentRequestSamples}/${summary.count} sample(s), settled ${summary.intentTargetRscSettled}/${summary.intentTargetRscRequests} before click across ${summary.intentSettledSamples}/${summary.count} sample(s), completed ${summary.intentTargetRscCompleted} successful target RSC request(s), and sized ${summary.intentTargetRscSized}/${summary.intentTargetRscCompleted} completed request(s)`,
      });
      gates.push({
        id: `post-click-rsc:${label}`,
        status: summary.postClickTargetRscRequests === 0 ? 'pass' : 'fail',
        message: `${label} emitted ${summary.postClickTargetRscRequests} target RSC request(s) after click`,
      });
    }
  }

  gates.push({
    id: 'idle-prefetch-evidence',
    status: hasCompleteIdlePrefetchEvidence(idlePrefetch) ? 'pass' : 'fail',
    message: `${idlePrefetch.route} settled ${idlePrefetch.settledRscRequests}/${idlePrefetch.emittedRscRequests}; terminal outcomes were ${idlePrefetch.completedRscRequests} completed + ${idlePrefetch.benignAbortedRscRequests} benignly aborted = ${idlePrefetch.completedRscRequests + idlePrefetch.benignAbortedRscRequests}/${idlePrefetch.emittedRscRequests}; sized ${idlePrefetch.sizedRscRequests}/${idlePrefetch.completedRscRequests} completed request(s), with ${idlePrefetch.unexpectedRequestFailures} unexpected failure(s)`,
  });
  gates.push({
    id: 'idle-prefetch-requests',
    status: idlePrefetch.emittedRscRequests <= budgets.maxIdleRscRequests
      ? 'pass'
      : 'fail',
    message: `${idlePrefetch.route} emitted ${idlePrefetch.emittedRscRequests} idle RSC request(s) (budget ${budgets.maxIdleRscRequests})`,
  });
  gates.push({
    id: 'idle-prefetch-bytes',
    status: !hasCompleteIdlePrefetchEvidence(idlePrefetch)
      ? 'fail'
      : idlePrefetch.completedRscBytes === null
        ? 'observe'
      : idlePrefetch.completedRscBytes <= budgets.maxIdleRscBytes
        ? 'pass'
        : 'fail',
    message: !hasCompleteIdlePrefetchEvidence(idlePrefetch)
      ? `${idlePrefetch.route} response-body byte evidence is incomplete`
      : idlePrefetch.completedRscBytes === null
        ? `${idlePrefetch.route} response-body byte sizes were unavailable`
      : `${idlePrefetch.route} completed ${idlePrefetch.completedRscBytes} idle RSC response-body bytes (budget ${budgets.maxIdleRscBytes})`,
  });
  gates.push({
    id: 'idle-prefetch-network-errors',
    status: (
      idlePrefetch.unexpectedRequestFailures <= budgets.maxUnexpectedRequestFailures
      && idlePrefetch.serverErrors <= budgets.maxServerErrors
    ) ? 'pass' : 'fail',
    message: `${idlePrefetch.route} recorded ${idlePrefetch.unexpectedRequestFailures} unexpected request failure(s) and ${idlePrefetch.serverErrors} HTTP 5xx response(s)`,
  });

  for (const contract of policyContracts) {
    gates.push({
      id: `policy:${contract.id}`,
      status: contract.preClickTargetRscRequests === 0 ? 'pass' : 'fail',
      message: `${contract.id} emitted ${contract.preClickTargetRscRequests} target RSC request(s) before click during ${contract.observationMs}ms observation`,
    });
  }

  return gates;
}

function gateIcon(status: GateStatus): string {
  if (status === 'pass') return 'PASS';
  if (status === 'fail') return 'FAIL';
  return 'OBSERVE';
}

export function renderNavigationPerformanceMarkdown(
  report: NavigationPerformanceReport,
): string {
  const lines = [
    '# CentrePass navigation performance',
    '',
    `- Result: **${report.passed ? 'PASS' : 'FAIL'}${report.budgetsEnforced ? '' : ' (report-only budgets)'}**`,
    `- Runtime: ${report.runtime === 'cloudflare' ? 'Cloudflare Worker' : 'Next.js'}`,
    `- Release: \`${report.observedRelease}\``,
    `- Expected release: ${report.expectedRelease ? `\`${report.expectedRelease}\`` : 'not supplied'}`,
    `- Window: ${report.startedAt} to ${report.completedAt}`,
    `- Health: ${report.health.ok ? 'ready' : 'failed'} (${report.health.latencyMs}ms)`,
    `- Readiness: ${report.readiness.ok ? 'ready' : 'failed'} (${report.readiness.latencyMs}ms)`,
    '',
    '## Navigation samples',
    '',
    '| Profile | Interaction | Transition | Samples | Route p50 | Route p95 | Ack p95 | Intent samples emitted/settled | Intent RSC req/settled/done/sized | Post-click target RSC | Runtime/network errors | Known CSP noise |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  for (const summary of report.summaries) {
    const errors = (
      summary.consoleErrors
      + summary.pageErrors
      + summary.unexpectedRequestFailures
      + summary.serverErrors
    );
    lines.push(
      `| ${summary.profile} | ${summary.interaction} | ${summary.transitionId} | ${summary.count} | ${summary.durationP50Ms}ms | ${summary.durationP95Ms}ms | ${summary.acknowledgementP95Ms}ms | ${summary.intentRequestSamples}/${summary.intentSettledSamples} | ${summary.intentTargetRscRequests}/${summary.intentTargetRscSettled}/${summary.intentTargetRscCompleted}/${summary.intentTargetRscSized} | ${summary.postClickTargetRscRequests} | ${errors} | ${summary.ignoredKnownConsoleErrors} |`,
    );
  }

  lines.push(
    '',
    '## Idle prefetch',
    '',
    `- Route: \`${report.idlePrefetch.route}\``,
    `- Emitted/settled RSC requests: ${report.idlePrefetch.emittedRscRequests}/${report.idlePrefetch.settledRscRequests}`,
    `- Completed/sized RSC responses: ${report.idlePrefetch.completedRscRequests}/${report.idlePrefetch.sizedRscRequests}`,
    `- Completed response-body bytes: ${report.idlePrefetch.completedRscBytes ?? 'unavailable'}`,
    `- Benign aborted RSC requests: ${report.idlePrefetch.benignAbortedRscRequests}`,
    '',
    '## Gates',
    '',
  );

  for (const gate of report.gates) {
    lines.push(`- **${gateIcon(gate.status)}** — ${gate.message}`);
  }

  lines.push(
    '',
    'Budget misses are evidence-only until enforcement is explicitly enabled.',
    '',
  );
  return lines.join('\n');
}
