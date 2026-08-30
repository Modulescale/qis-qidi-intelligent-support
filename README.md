# QIS — QIDI Intelligent Support

QIS is a QIDI printer diagnostic support system: chat first, diagnosis second, evidence always. Phase 4C–4D moves production diagnosis to a server-side AI reasoning agent while preserving the verified QIDI Wiki procedure gate.

## Current product slice

- Korean-first landing and conversation UI
- Explicit UI state machine: idle → conversation → diagnostic → repair → resolution → escalation
- Server-side OpenAI Responses API integration with strict structured outputs and a replaceable `ReasoningProvider`
- Semantic user-report interpretation, QIDI knowledge retrieval, evidence-grounded hypotheses and targeted question planning
- Explicit separation of `USER_REPORT`, `QIS_ANALYSIS`, `USER_EVIDENCE`, and `OFFICIAL_QIDI`
- Ontology-backed diagnostic-system and evidence vocabulary
- Explicit `pending` / `classified` / `needs_clarification` classification states
- Extrusion and VFA/XY-motion symptom routing across the Wiki printer registry
- Subsystem question guardrails: no extrusion question before an extrusion classification
- Guided diagnostic choices, candidate updates and official procedure navigation
- D1/browser-backed diagnostic snapshots with full-state Back, Forward, and branching
- Image attachments with message and snapshot restoration; automated vision interpretation is not claimed
- Exact printer error strings retained as `USER_EVIDENCE` and ranked before full-text fallback
- Separate Home, current-work reset, and new-diagnosis actions
- Searchable registry for nine current and previous QIDI Wiki models
- 23 verified QIDI Wiki documents / 317 searchable chunks / 13 parsed procedures in the checked-in runtime index
- Exact-model retrieval boundary plus separate software and filament scopes
- Q2 Filament Clogging end-to-end repair slice with 10 ordered steps, 10 official images, video and source link
- Copy/download support summary
- Official-claim guardrail: no `OFFICIAL_QIDI` presentation without source records
- PostgreSQL + pgvector schema, hierarchy-aware crawler/chunker and hybrid retrieval primitives

Production repair mode requires both a verified `wiki.qidi3d.com` source and a valid parsed procedure. If either is missing, QIS remains in diagnostic mode. Production does not use hardcoded procedure steps.

## Architecture

`app/` contains the Vinext/Next UI and server route handlers. `components/` owns product surfaces. `lib/qis/agent.ts` owns production orchestration; `lib/providers.ts` isolates the AI vendor; `lib/qis/demo-engine.ts` is available only when `DEMO_MODE=true`. `services/` contains crawler/indexer workers. `packages/symptom-ontology/` is the runtime reasoning vocabulary.

## Local setup

1. Install Node.js 22.13+ and pnpm.
2. Run `pnpm install`.
3. Copy `.env.example` to `.env.local` and keep `DEMO_MODE=false` for the production reasoning path. Vercel uses AI Gateway with its automatically issued project OIDC token (delivered to server functions in `x-vercel-oidc-token`); local development can use `AI_GATEWAY_API_KEY` or the direct OpenAI fallback with `AI_PROVIDER=openai` and `OPENAI_API_KEY`. Credentials are read only by server routes and are never exposed through `NEXT_PUBLIC_*`.
4. Run `pnpm dev` and open the printed local URL.

Use `docker compose up -d postgres` for PostgreSQL + pgvector. Apply seeds after the migration if the volume was previously initialized.

## Knowledge pipeline

Run `python services/indexer/build_static_index.py` to refresh the verified hosted index from `services/crawler/knowledge_manifest.json`. Only `wiki.qidi3d.com` is accepted. Parsed blocks retain heading, text, image/video and list order. Discovery finds namespace candidates but does not automatically enable them.

## Testing

- `pnpm typecheck`
- `pnpm lint`
- `pnpm build`
- `pnpm test:diagnostic`
- `python -m unittest discover -s tests/unit -p "test_*.py"`

The suite covers provider-adapter structured output, agent orchestration, knowledge-before-reasoning order, novel input, re-evaluation, provider failure, exact-model procedure gates, navigation, attachments and UI containment. A live model call additionally requires Vercel AI Gateway authorization or a valid server-side `OPENAI_API_KEY`.

## Deployment

The private `chatgpt.site` deployment uses Sites D1 for diagnostic snapshots. The public Vercel deployment uses the standard Next.js build (`pnpm build:vercel`) and browser-scoped history persistence so external QA can refresh and navigate a session without a Cloudflare binding.

`vercel.json` keeps the public target on the Next.js runtime and exposes `robots.txt` with `Allow: /`. No application secret is included in the browser bundle. The primary deployment uses `AI_PROVIDER=vercel-ai-gateway`, `AI_MODEL=openai/gpt-5.4-mini`, and Vercel's server-only OIDC token. The Sites deployment can set `QIS_REASONING_API_URL` to the verified Vercel origin so its server routes use the same agent without exposing credentials. If authorization is unavailable, QIS preserves the session and shows an explicit analysis-unavailable state; it never substitutes fabricated official guidance.

The Vercel project is configured for `qis.modulescale.com`. Publish the exact DNS record reported by the current Vercel domain inspection through the authoritative DNS provider; no application code change is required.

The current production architecture, server-only environment-variable contract, exact DNS handoff, safe logging fields, and real-provider E2E checklist are maintained in [`docs/QIS_PRODUCTION_VERIFICATION.md`](docs/QIS_PRODUCTION_VERIFICATION.md). Use the DNS record returned by the current Vercel inspection rather than assuming a CNAME target.

## Versioning and rollback

Every validated release is preserved as an immutable `vX.Y.Z` Git branch. New work starts on `develop/vX.Y.Z-short-topic`, is validated before merging to `main`, and receives a new version branch before deployment. Historical mappings and the rollback procedure are documented in [`docs/QIS_VERSIONING.md`](docs/QIS_VERSIONING.md).

The checked-in Wiki index is source-verifiable and read-only at runtime; a future sync service can replace it without changing the retrieval contract. The PostgreSQL/pgvector schema remains the scale-out architecture for a dedicated API deployment.

## Brand hierarchy

ModuleScale is the parent brand in the global header. QIS is the product brand on the landing surface. The supplied source assets are stored under `public/brand/` and are also used for social preview metadata.
