# QIS V1.1 Decisions

## Phase 4C–4D production reasoning brain

Production messages now enter `lib/qis/agent.ts` through a server route. The orchestrator separates deterministic device/error/answer extraction, semantic interpretation, QIDI-only knowledge retrieval, evidence-grounded reasoning, and the official-procedure gate. The legacy `demo-engine.ts` remains an explicit `DEMO_MODE=true` fixture and is not the production brain.

The first `ReasoningProvider` uses the Responses API and strict JSON-schema output. Vercel production selects AI Gateway (`openai/gpt-5.4-mini`) with the platform's server-only OIDC token; direct OpenAI remains an explicit fallback. The model is configurable with `AI_MODEL`, and vendor selection is isolated by `AI_PROVIDER`. Sites can forward server-to-server through `QIS_REASONING_API_URL`, keeping credentials out of the browser. Embedding and reranking providers remain separate extension points.

The agent performs at most two model calls per turn: semantic interpretation/query planning, then hypothesis/question reasoning after deterministic QIDI retrieval. Allowed domain tools are QIDI knowledge search, official source records, parsed procedure lookup, printer context, exact errors, and current session state. The model receives verified Wiki excerpts but cannot promote its own prose to `OFFICIAL_QIDI`.

`packages/symptom-ontology/ontology.json` is the runtime vocabulary for systems and evidence types, not an answer database. User reports, interpreted observations, deterministic evidence, structured answers, hypotheses, question history, retrieval metadata, and procedure eligibility are preserved in the structured response and therefore in every full-state snapshot.

Repair mode requires a resolved exact printer, an AI eligibility decision, a selected source present in the verified exact-printer retrieval result, and a successfully parsed non-empty official procedure. Provider timeout, rate limit, malformed output, unavailable credentials, or empty output preserves the session and returns a clear failure state with no invented procedure.

The Q2 Introduction page was added to the checked-in official index so first-layer/bed context can participate in Q2 reasoning. It is contextual evidence only; because it is not a parsed troubleshooting procedure, it cannot open Repair Mode.

## Diagnostic classification contract

The V1 root cause was an unconditional extrusion `load-test-result` fixture in `analyzeDemoMessage`. It ran after Q2 detection even when symptom normalization returned `unclassified` and `system` was `null`.

V1.1 makes classification explicit: `pending`, `classified`, or `needs_clarification`. The Question Router receives device resolution, normalized symptoms, classification, candidates, and previous answers. A subsystem question is legal only when the device context is resolved, at least one normalized symptom exists, classification is `classified`, and question/system values match. Invalid runtime states degrade to a generic clarification question.

## VFA

VFA terminology, X/Y axis signals, and periodic vertical artifacts normalize into the XY motion system with print quality as a secondary category. Motion, belt/pulley, resonance, and input-shaping entries are possible analysis areas only; they have no official-source classification.

## Brand hierarchy

ModuleScale owns the global header. QIS is the product identity used prominently on the landing surface and secondarily during diagnosis. Both supplied raster assets are used without redraw or aspect-ratio distortion. The QIS image uses screen compositing against the dark landing surface so its black raster background does not produce a visible square.

## Phase 3 history and knowledge

Diagnostic history is authoritative product data, so Sites D1 stores snapshots and branches. Browser storage retains only a session pointer. Branching is explicit: new input after Back creates a new branch and archives the old future without deleting it.

The printer registry is JSON-backed so TypeScript runtime logic and Python ingestion share the same source. Wiki discovery can propose namespaces, but a model is enabled only after verification. QIDI BOX remains outside the printer selector.

Official retrieval is exact-model only. Common software and filament documents have separate scopes; cross-model material cannot appear as QIDI OFFICIAL. Static source-verifiable chunks provide the hosted Phase 3 baseline while preserving the PostgreSQL/pgvector scale-out path.
