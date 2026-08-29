# QIS Architecture

The frontend consumes validated `QISResponse` objects and never infers UI mode from prose. Production orchestration runs server-side: deterministic context extraction → semantic interpretation → exact-printer QIDI retrieval → hypothesis/evidence reasoning → question planning → official procedure eligibility. Provider interfaces isolate reasoning, embedding and reranking vendors. D1 owns Sites snapshots; the Vercel target uses browser snapshots while still sending the complete validated current state to the server on every reasoning request.

Boundaries: `app/components` presentation, `lib/qis` domain contract/orchestration, `lib/retrieval` ranking rules, `services` ingestion workers, and `database` durable schema.
