# QIS — QIDI Intelligent Support

QIS is a QIDI printer diagnostic support system: chat first, diagnosis second, evidence always. V1 focuses on QIDI Q2 and separates AI analysis from source-backed official information.

## Current product slice

- Korean-first landing and conversation UI
- Explicit UI state machine: idle → conversation → diagnostic → repair → resolution → escalation
- Q2, extrusion, clicking and no-extrusion extraction in the local demo adapter
- Guided diagnostic choices, candidate updates and procedure navigation
- Persistent demo session in browser storage
- Copy/download support summary
- Official-claim guardrail: no `OFFICIAL_QIDI` presentation without source records
- PostgreSQL + pgvector schema, hierarchy-aware crawler/chunker and hybrid retrieval primitives

The built-in procedure is clearly labelled `DEMO PROCEDURE`; it is not repair advice and must not be presented as QIDI guidance.

## Architecture

`app/` contains the Vinext/Next UI and route handlers. `components/` owns product surfaces. `lib/qis/` contains contracts and deterministic demo orchestration. `services/` contains crawler/indexer workers. `database/` contains PostgreSQL migrations and development seeds. `packages/symptom-ontology/` is the versioned ontology source.

## Local setup

1. Install Node.js 22.13+ and pnpm.
2. Run `pnpm install`.
3. Copy `.env.example` to `.env.local` and keep `DEMO_MODE=true` until verified Wiki data exists.
4. Run `pnpm dev` and open the printed local URL.

Use `docker compose up -d postgres` for PostgreSQL + pgvector. Apply seeds after the migration if the volume was previously initialized.

## Knowledge pipeline

Run `python services/crawler/qidi_crawler.py <QIDI_WIKI_URL> --output work/page.json`. Only `wiki.qidi3d.com` is accepted. Parsed blocks retain heading, text, image/video and list order. Pass block JSON to `services/indexer/chunker.py`, embed the resulting chunks, then store them with source and section IDs.

## Testing

- `pnpm typecheck`
- `pnpm lint`
- `pnpm build`
- `python -m unittest discover -s tests/unit -p "test_*.py"`

Retrieval fixtures remain pending until the first real crawl is reviewed. Synthetic expected answers are intentionally not labelled official.

## Deployment

The frontend demo is Cloudflare/Sites compatible. The supplied PostgreSQL connection is for a separately deployed API/worker; hosted Sites cannot connect to PostgreSQL over raw TCP. Keep official-claim output disabled until the production knowledge API returns validated sources.

## Brand asset

The requested logo image was not present in the workspace. `Brand` exposes a conservative asset slot; replace it with `public/brand/qis-logo.png` when the source-of-truth file is supplied.
