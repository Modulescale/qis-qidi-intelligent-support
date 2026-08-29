# QIS Phase 3

## History architecture

Every important transition produces a complete diagnostic snapshot rather than a message cursor alone. A snapshot stores messages, printer context, normalized symptoms, classification, evidence, candidates, official sources, current question, procedure step, attempts, answered questions, and transition kind. Sites D1 stores sessions, branches, and snapshots; local storage retains only the device-local session ID pointer.

Back and Forward restore the entire snapshot. If new input arrives while the cursor is behind the latest state, QIS creates a new branch, archives the old active branch, and keeps its future snapshots intact. Alt+Left and Alt+Right mirror the header controls.

Phase 4B replaced the former re-evaluate control: Refresh now clears the current work, Home preserves it, and New Diagnosis starts a fresh session.

## Printer registry

The registry is the shared source for extraction, search UI, crawler manifests, and retrieval boundaries. Current verified models are Q2, X-Plus 4, Plus4, X-Max 4, Plus5, Q1 Pro, X-Max3, X-Plus3, and X-Smart3. QIDI BOX is intentionally excluded because it is an accessory context.

Plus4 (`PLUS4`) and X-Plus 4 (`X-Plus4`) remain distinct. X-Max 4 uses the `Max4` namespace and Q1 Pro recognizes current `Q1-Pro` plus legacy `Q1` aliases.

## Knowledge brain

The current hosted index contains 23 verified documents and 317 hierarchy-aware chunks. It stores printer-specific, software, and filament scopes separately. Retrieval searches the selected printer's documents first and excludes other printer namespaces from QIDI OFFICIAL results. Every official hit requires a QIDI Wiki HTTPS URL, document ID, section ID, exact printer ID, and official classification.

The current corpus is intentionally compact. It proves the ingestion, registry, retrieval, validation, UI, and refresh contracts without claiming exhaustive Wiki coverage.
