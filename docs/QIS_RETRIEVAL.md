# QIS Retrieval

Pipeline: normalize → registry printer ID → exact-model filter → title/section/content scoring → evidence validation. The hosted Phase 3 index is a compact source-verifiable JSON corpus; PostgreSQL FTS, embeddings, reciprocal-rank fusion, and reranking remain the scale-out pipeline.

Printer-specific results always exclude other models. Software, filament, accessory, and general knowledge are separate scopes. A valid official hit must retain a document ID, section, exact printer ID, and verified `https://wiki.qidi3d.com` URL. Low confidence causes another question, never an invented procedure.
