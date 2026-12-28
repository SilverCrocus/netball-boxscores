# CentrePass documentation

This directory contains the current architecture, performance policy, release
evidence templates, and operational runbooks for CentrePass.

Cloudflare Workers became the public origin on 26 December 2026. Use the
[Cloudflare runbook](runbooks/cloudflare.md) for deployments, DNS, recovery
and verification. The earlier Render service was suspended at handoff.

## Start here

- [Architecture](architecture.md) covers the current runtime, domain model, data flow,
  route groups, security boundaries, and sources of truth.
- [CentrePass Performance](player-performance.md) covers verified court time, player ratings, plus-minus and validation.
- [CentrePass Impact research](impact.md) covers the 2017–26 study, player evidence, rotation checks in two leagues and the public search explanation.
- [Performance](performance.md) covers implemented performance work, accepted and
  pending evidence, automated monitoring, budgets, and the next decision gates.
- [Project README](../README.md) covers local setup, safe development defaults, and
  everyday commands.

## Operations

| Area | Document | Purpose |
| --- | --- | --- |
| Production | [Cloudflare](runbooks/cloudflare.md) | Worker build, security, DNS, publication and verification |
| Performance | [Navigation monitoring](runbooks/navigation-performance-monitoring.md) | Release-specific desktop and mobile checks |
| Glasgow | [Source provenance](runbooks/glasgow-2026-source-provenance.md) | Source and receipt evidence |
| Glasgow | [Launch](runbooks/glasgow-2026-launch.md) | Governed DRAFT-to-PUBLISHED flow |
| Glasgow | [Results fallback](runbooks/glasgow-2026-results.md) | Emergency guarded manual imports |
| Glasgow | [Correction](runbooks/glasgow-2026-compensating-correction.md) | Immutable compensating corrections |
| Glasgow | [Rollback](runbooks/glasgow-2026-rollback.md) | Data-preserving emergency unpublish |

The correction JSON template is
[`runbooks/templates/glasgow-2026-results-correction.json`](runbooks/templates/glasgow-2026-results-correction.json).
The Glasgow flag asset licence and provenance live beside the assets in
[`public/flags/glasgow-2026/README.md`](../public/flags/glasgow-2026/README.md).

## Earlier Node and Render stack

These documents explain earlier controls and recovery dependencies. Their
environment flags, polling process and deployment instructions apply to the
Node service. The Cloudflare commands above govern the live application.

| Area | Document | Purpose |
| --- | --- | --- |
| Release | [Production release](runbooks/production-release.md) | Governed preflight, deployment, feature enablement, publication, and verification |
| Release | [Production readiness evidence](releases/production-readiness-template.md) | Per-release evidence template |
| Environment | [Production environment](runbooks/production-environment.md) | Render, Supabase, feature-flag, role, and secret contracts |
| Database | [Analytics roles](runbooks/analytics-readonly-role.md) | Least-privilege analytics and operations database roles |
| Verification | [Production smoke](runbooks/production-smoke.md) | Automated and browser QA |
| Monitoring | [Production monitoring](runbooks/production-monitoring.md) | Post-deploy and incident observation |
| Performance | [Live measurement](runbooks/live-performance-measurement.md) | Server/data timing capture and interpretation |
| Recovery | [Production rollback](runbooks/production-rollback.md) | Application and feature containment |
| Glasgow | [Automatic live results](runbooks/glasgow-2026-live-feed.md) | Official-feed polling, audit, monitoring, and containment |

## Historical evidence

Files under [`history/`](history/) are immutable point-in-time evidence, not
current operating instructions:

- [2026-07-17 Wave 2 audit](history/2026-07-17-wave2-security-ci-performance-audit.md)
- [2026-07-22 Render preview migration incident](history/2026-07-22-render-preview-migration-incident.md)

Never use a historical commit, service ID, metric, approval, or test result as
current evidence without verifying it again.

## Documentation lifecycle

- The code, Prisma migrations, `cloudflare.config.ts`, `render.yaml`, workflows and runtime
  health/readiness responses are authoritative when prose and implementation
  disagree.
- Operational runbooks must describe commands that exist in `package.json` and
  must preserve production approval, target, and evidence boundaries.
- One-off plans and completed implementation specifications do not stay in the
  active tree. Git history retains them.
- A historical incident or audit is kept only when it explains a durable
  control or release-ledger fact. It must be labelled as historical.
- New roadmap items belong in [performance.md](performance.md) or an issue, not
  in an undated root-level todo file.
- After changing code or documentation, validate internal links and documented
  commands, then refresh Graphify. Generated `graphify-out/` changes are not
  included in feature branches unless explicitly required.
