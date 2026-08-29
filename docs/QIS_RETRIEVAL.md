# QIS Retrieval

Pipeline: normalize → printer filter → exact error/title/component match → PostgreSQL FTS → vector search → reciprocal-rank fusion → domain rerank → evidence threshold. Q2 results exclude other models by default. A valid official hit must retain document ID, section ID and source URL. Low confidence causes another question, never an invented procedure.
