# QIS Architecture

The frontend consumes validated `QISResponse` objects and never infers UI mode from prose. Conversation orchestration calls context extraction, ontology normalization, candidate generation, retrieval, evidence validation and response composition in that order. Provider interfaces isolate LLM, embedding and reranking vendors. PostgreSQL owns durable sessions and knowledge; the current browser demo persists only local session state.

Boundaries: `app/components` presentation, `lib/qis` domain contract/orchestration, `lib/retrieval` ranking rules, `services` ingestion workers, and `database` durable schema.
