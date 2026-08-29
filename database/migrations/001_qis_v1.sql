CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE evidence_class AS ENUM ('OFFICIAL_QIDI', 'AI_ANALYSIS', 'UNVERIFIED');
CREATE TYPE session_mode AS ENUM ('idle', 'conversation', 'diagnostic', 'repair', 'resolution', 'escalation');

CREATE TABLE printers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), brand text NOT NULL, model text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(brand, model));
CREATE TABLE firmware_releases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), printer_id uuid NOT NULL REFERENCES printers(id), version text NOT NULL, release_date date, changes jsonb NOT NULL DEFAULT '[]', fixes jsonb NOT NULL DEFAULT '[]', source_url text NOT NULL, UNIQUE(printer_id, version));
CREATE TABLE wiki_documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), printer_id uuid REFERENCES printers(id), source_url text NOT NULL UNIQUE, canonical_url text NOT NULL, page_title text NOT NULL, category text, language text NOT NULL DEFAULT 'en', content_hash text NOT NULL, wiki_updated_at timestamptz, last_crawled_at timestamptz NOT NULL DEFAULT now(), classification evidence_class NOT NULL DEFAULT 'OFFICIAL_QIDI');
CREATE TABLE wiki_sections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL REFERENCES wiki_documents(id) ON DELETE CASCADE, parent_id uuid REFERENCES wiki_sections(id), heading text NOT NULL, section_path text[] NOT NULL, level smallint NOT NULL CHECK (level BETWEEN 1 AND 6), position integer NOT NULL, body text NOT NULL DEFAULT '');
CREATE TABLE wiki_assets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL REFERENCES wiki_documents(id) ON DELETE CASCADE, section_id uuid REFERENCES wiki_sections(id) ON DELETE SET NULL, kind text NOT NULL CHECK (kind IN ('image','video','table')), source_url text, caption text, alt_text text, position integer NOT NULL, metadata jsonb NOT NULL DEFAULT '{}');
CREATE TABLE knowledge_chunks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL REFERENCES wiki_documents(id) ON DELETE CASCADE, section_id uuid NOT NULL REFERENCES wiki_sections(id) ON DELETE CASCADE, printer_model text NOT NULL, category text, component text, language text NOT NULL, content text NOT NULL, search_text tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED, embedding vector(1536), metadata jsonb NOT NULL DEFAULT '{}', content_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX knowledge_chunks_printer_idx ON knowledge_chunks(printer_model);
CREATE INDEX knowledge_chunks_category_component_idx ON knowledge_chunks(category, component);
CREATE INDEX knowledge_chunks_fts_idx ON knowledge_chunks USING gin(search_text);
CREATE INDEX knowledge_chunks_vector_idx ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE symptom_categories (id text PRIMARY KEY, label text NOT NULL);
CREATE TABLE symptoms (id text PRIMARY KEY, category_id text NOT NULL REFERENCES symptom_categories(id), label text NOT NULL, ontology_version text NOT NULL);
CREATE TABLE causes (id text PRIMARY KEY, label text NOT NULL, system text NOT NULL);
CREATE TABLE symptom_cause_map (symptom_id text NOT NULL REFERENCES symptoms(id), cause_id text NOT NULL REFERENCES causes(id), weight numeric(5,4) NOT NULL DEFAULT 0.5, PRIMARY KEY(symptom_id, cause_id));
CREATE TABLE diagnostic_questions (id text PRIMARY KEY, question text NOT NULL, choices jsonb NOT NULL, information_gain numeric(5,4) NOT NULL DEFAULT 0);
CREATE TABLE diagnostic_rules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cause_id text NOT NULL REFERENCES causes(id), question_id text REFERENCES diagnostic_questions(id), rule jsonb NOT NULL, version text NOT NULL);
CREATE TABLE procedures (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cause_id text NOT NULL REFERENCES causes(id), printer_id uuid NOT NULL REFERENCES printers(id), title text NOT NULL, source_document_id uuid NOT NULL REFERENCES wiki_documents(id), warnings jsonb NOT NULL DEFAULT '[]');
CREATE TABLE procedure_steps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), procedure_id uuid NOT NULL REFERENCES procedures(id) ON DELETE CASCADE, step_number integer NOT NULL, title text NOT NULL, instruction text NOT NULL, asset_id uuid REFERENCES wiki_assets(id), source_section_id uuid NOT NULL REFERENCES wiki_sections(id), warning text, UNIQUE(procedure_id, step_number));

CREATE TABLE diagnostic_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), mode session_mode NOT NULL DEFAULT 'idle', printer_id uuid REFERENCES printers(id), firmware text, slicer text, material text, state jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE diagnostic_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, session_id uuid NOT NULL REFERENCES diagnostic_sessions(id) ON DELETE CASCADE, event_type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX diagnostic_events_session_idx ON diagnostic_events(session_id, created_at);
CREATE TABLE diagnosis_candidates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES diagnostic_sessions(id) ON DELETE CASCADE, cause_id text NOT NULL REFERENCES causes(id), match_score numeric(5,4) NOT NULL, evidence_for jsonb NOT NULL DEFAULT '[]', evidence_against jsonb NOT NULL DEFAULT '[]', source_support uuid[] NOT NULL DEFAULT '{}', status text NOT NULL);
CREATE TABLE procedure_runs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES diagnostic_sessions(id), procedure_id uuid NOT NULL REFERENCES procedures(id), current_step integer NOT NULL DEFAULT 1, result text, started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz);
CREATE TABLE unresolved_queries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid REFERENCES diagnostic_sessions(id), normalized_query text NOT NULL, printer_model text, reason text NOT NULL, occurrence_count integer NOT NULL DEFAULT 1, last_seen_at timestamptz NOT NULL DEFAULT now());
