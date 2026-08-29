import { ensureHistorySchema, getD1 } from '@/db';

export async function DELETE(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const db = await getD1();
  if (!db) return Response.json({ id, cleared: true, persistence: 'browser_snapshots' });
  await ensureHistorySchema(db);
  await db.batch([
    db.prepare('DELETE FROM qis_diagnostic_snapshots WHERE session_id = ?').bind(id),
    db.prepare('DELETE FROM qis_history_branches WHERE session_id = ?').bind(id),
    db.prepare('DELETE FROM qis_sessions WHERE id = ?').bind(id),
  ]);
  return Response.json({ id, cleared: true, persistence: 'd1_snapshots' });
}
