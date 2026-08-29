# QIS — QIDI Intelligent Support

QIS is a QIDI printer diagnostic support system: chat first, diagnosis second, evidence always. Phase 4B connects the repair view to parsed official QIDI Wiki procedures and completes the interactive diagnosis controls.

## Current product slice

- Korean-first landing and conversation UI
- Explicit UI state machine: idle → conversation → diagnostic → repair → resolution → escalation
- Explicit `pending` / `classified` / `needs_clarification` classification states
- Extrusion and VFA/XY-motion symptom routing across the Wiki printer registry
- Subsystem question guardrails: no extrusion question before an extrusion classification
- Guided diagnostic choices, candidate updates and official procedure navigation
- D1/browser-backed diagnostic snapshots with full-state Back, Forward, and branching
- Image attachments with message and snapshot restoration; automated vision interpretation is not claimed
- Exact printer error strings retained as `USER_EVIDENCE` and ranked before full-text fallback
- Separate Home, current-work reset, and new-diagnosis actions
- Searchable registry for nine current and previous QIDI Wiki models
- 22 verified QIDI Wiki documents / 302 searchable chunks / 13 parsed procedures / 161 images / 3 videos in the checked-in runtime index
- Exact-model retrieval boundary plus separate software and filament scopes
- Q2 Filament Clogging end-to-end repair slice with 10 ordered steps, 10 official images, video and source link
- Copy/download support summary
- Official-claim guardrail: no `OFFICIAL_QIDI` presentation without source records
- PostgreSQL + pgvector schema, hierarchy-aware crawler/chunker and hybrid retrieval primitives

Production repair mode requires both a verified `wiki.qidi3d.com` source and a valid parsed procedure. If either is missing, QIS remains in diagnostic mode. Production does not use hardcoded procedure steps.

## Architecture

`app/` contains the Vinext/Next UI and route handlers. `components/` owns product surfaces. `lib/qis/` contains contracts and deterministic demo orchestration. `services/` contains crawler/indexer workers. `database/` contains PostgreSQL migrations and development seeds. `packages/symptom-ontology/` is the versioned ontology source.

## Local setup

1. Install Node.js 22.13+ and pnpm.
2. Run `pnpm install`.
3. Copy `.env.example` to `.env.local`. Keep API and provider secrets server-side only.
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

Registry alias, official procedure guardrails, exact-model and exact-error retrieval, VFA routing, attachments, reset/home behavior, full-state history, and branching are covered by the diagnostic suite. Synthetic candidate causes remain QIS Analysis and are never labelled official.

## Deployment

The private `chatgpt.site` deployment uses Sites D1 for diagnostic snapshots. The public Vercel deployment uses the standard Next.js build (`pnpm build:vercel`) and browser-scoped history persistence so external QA can refresh and navigate a session without a Cloudflare binding.

`vercel.json` keeps the public target on the Next.js runtime and exposes `robots.txt` with `Allow: /`. No application secret is included in the browser bundle. If an LLM, embedding, or administrative sync provider is enabled later, configure its key only as a Vercel server-side environment variable.

The project is ready for `qis.modulescale.com`: add the hostname to the Vercel project, then publish the exact CNAME record Vercel reports through the authoritative DNS provider. No code change is required.

The checked-in Wiki index is source-verifiable and read-only at runtime; a future sync service can replace it without changing the retrieval contract. The PostgreSQL/pgvector schema remains the scale-out architecture for a dedicated API deployment.

## Brand hierarchy

ModuleScale is the parent brand in the global header. QIS is the product brand on the landing surface. The supplied source assets are stored under `public/brand/` and are also used for social preview metadata.
