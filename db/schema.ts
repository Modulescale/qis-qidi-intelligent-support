export const historySchemaStatements = [
  `CREATE TABLE IF NOT EXISTS qis_sessions (
    id TEXT PRIMARY KEY,
    active_branch_id TEXT NOT NULL,
    current_snapshot_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS qis_history_branches (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    parent_branch_id TEXT,
    branched_from_snapshot_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('active', 'archived')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES qis_sessions(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS qis_diagnostic_snapshots (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    parent_snapshot_id TEXT,
    sequence INTEGER NOT NULL,
    message_cursor INTEGER NOT NULL,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES qis_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (branch_id) REFERENCES qis_history_branches(id),
    FOREIGN KEY (parent_snapshot_id) REFERENCES qis_diagnostic_snapshots(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_qis_snapshots_session_sequence
    ON qis_diagnostic_snapshots(session_id, sequence)`,
  `CREATE INDEX IF NOT EXISTS idx_qis_snapshots_branch_sequence
    ON qis_diagnostic_snapshots(branch_id, sequence)`,
] as const;
