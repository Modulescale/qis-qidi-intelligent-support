# QIS V1.1 Decisions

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
