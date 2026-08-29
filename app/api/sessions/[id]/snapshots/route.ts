import { ensureHistorySchema, getD1 } from '@/db';

type SnapshotPayload = {
  branchId?: string;
  parentSnapshotId?: string | null;
  messageCursor?: number;
  snapshot?: unknown;
};

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const db = await getD1();
  if (!db) {
    return Response.json({
      session: null,
      snapshots: [],
      persistence: 'browser_snapshots',
    });
  }
  await ensureHistorySchema(db);
  const session = await db.prepare(
    'SELECT id, active_branch_id AS activeBranchId, current_snapshot_id AS currentSnapshotId, created_at AS createdAt, updated_at AS updatedAt FROM qis_sessions WHERE id = ?',
  ).bind(id).first();
  const snapshots = await db.prepare(
    'SELECT id, branch_id AS branchId, parent_snapshot_id AS parentSnapshotId, sequence, message_cursor AS messageCursor, snapshot_json AS snapshotJson, created_at AS createdAt FROM qis_diagnostic_snapshots WHERE session_id = ? ORDER BY sequence ASC',
  ).bind(id).all();
  return Response.json({ session, snapshots: snapshots.results, persistence: 'd1_snapshots' });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await context.params;
  const body = await request.json() as SnapshotPayload;
  if (!body.snapshot || typeof body.snapshot !== 'object') {
    return Response.json({ error: 'snapshot_required' }, { status: 400 });
  }

  const db = await getD1();
  if (!db) {
    return Response.json({
      id: crypto.randomUUID(),
      sessionId,
      branchId: body.branchId || crypto.randomUUID(),
      parentSnapshotId: body.parentSnapshotId ?? null,
      persistence: 'browser_snapshots',
    }, { status: 201 });
  }
  await ensureHistorySchema(db);
  const now = new Date().toISOString();
  const current = await db.prepare(
    'SELECT active_branch_id AS activeBranchId, current_snapshot_id AS currentSnapshotId FROM qis_sessions WHERE id = ?',
  ).bind(sessionId).first<{ activeBranchId: string; currentSnapshotId: string | null }>();

  let branchId = body.branchId || current?.activeBranchId || crypto.randomUUID();
  const isBranching = Boolean(current?.currentSnapshotId && body.parentSnapshotId && current.currentSnapshotId !== body.parentSnapshotId);
  if (isBranching) branchId = crypto.randomUUID();

  if (!current) {
    await db.batch([
      db.prepare('INSERT INTO qis_sessions (id, active_branch_id, current_snapshot_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?)')
        .bind(sessionId, branchId, now, now),
      db.prepare("INSERT INTO qis_history_branches (id, session_id, parent_branch_id, branched_from_snapshot_id, status, created_at) VALUES (?, ?, NULL, NULL, 'active', ?)")
        .bind(branchId, sessionId, now),
    ]);
  } else if (isBranching) {
    await db.batch([
      db.prepare("UPDATE qis_history_branches SET status = 'archived' WHERE id = ?").bind(current.activeBranchId),
      db.prepare("INSERT INTO qis_history_branches (id, session_id, parent_branch_id, branched_from_snapshot_id, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)")
        .bind(branchId, sessionId, current.activeBranchId, body.parentSnapshotId, now),
    ]);
  }

  const sequenceRow = await db.prepare(
    'SELECT COALESCE(MAX(sequence), -1) + 1 AS nextSequence FROM qis_diagnostic_snapshots WHERE session_id = ?',
  ).bind(sessionId).first<{ nextSequence: number }>();
  const snapshotId = crypto.randomUUID();
  const sequence = Number(sequenceRow?.nextSequence ?? 0);
  await db.batch([
    db.prepare('INSERT INTO qis_diagnostic_snapshots (id, session_id, branch_id, parent_snapshot_id, sequence, message_cursor, snapshot_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(snapshotId, sessionId, branchId, body.parentSnapshotId ?? null, sequence, Number(body.messageCursor ?? 0), JSON.stringify(body.snapshot), now),
    db.prepare('UPDATE qis_sessions SET active_branch_id = ?, current_snapshot_id = ?, updated_at = ? WHERE id = ?')
      .bind(branchId, snapshotId, now, sessionId),
  ]);

  return Response.json({ id: snapshotId, sessionId, branchId, parentSnapshotId: body.parentSnapshotId ?? null, sequence, createdAt: now }, { status: 201 });
}
