import { execFileSync } from 'node:child_process';
import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './src/edge/worker.ts' with { type: 'cf-worker' };

const local =
  process.env.CP_LOCAL_DATABASE ?? 'postgresql://centrepass_edge:local@127.0.0.1:56409/centrepass_dev';
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(local).hostname)) {
  throw new Error('CP_LOCAL_DATABASE must use a local database.');
}

export default defineConfig({
  accountId: 'e5b68c2e3948a70a7b9986a45d3bc2b9',
  worker: {
    name: 'centrepass',
    entrypoint,
    compatibilityDate: '2026-12-15',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: true,
    previewUrls: false,
    domains: ['centrepass.io', 'www.centrepass.io'],
    assets: {
      htmlHandling: 'none',
      runWorkerFirst: ['/', '/index.html', '/_reports/*', '/api/*'],
    },
    env: {
      ASSETS: bindings.assets(),
      PUBLIC_MATCHES: bindings.kv({ id: '97502968a68848b3b5105565b2f02e10' }),
      DB: bindings.hyperdrive({ id: '76443912803b4ade8f9e7471cd240596', dev: { connectionString: local } }),
      AUTH_LIMIT: bindings.rateLimit({ namespace: '491701', simple: { limit: 5, period: 60 } }),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      QUERY_LIMIT: bindings.rateLimit({ namespace: '491702', simple: { limit: 30, period: 60 } }),
      AI_LIMIT: bindings.rateLimit({ namespace: '491703', simple: { limit: 3, period: 60 } }),
      AI: bindings.ai(),
      RELEASE: bindings.text(
        process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      ),
    },
    observability: {
      enabled: true,
      headSamplingRate: 0.02,
      redactQueryString: true,
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
});
