import { ensureHistorySchema, getD1 } from '@/db';
import { isQISResponse, type QISResponse } from '@/lib/qis/contracts';

export async function loadCurrentSessionResponse(sessionId: string): Promise<QISResponse | null> {
  const db = await getD1();
  if (!db) return null;
  await ensureHistorySchema(db);
  const row = await db.prepare(
    `SELECT snapshot_json AS snapshotJson
     FROM qis_diagnostic_snapshots
     WHERE id = (SELECT current_snapshot_id FROM qis_sessions WHERE id = ?)`,
  ).bind(sessionId).first<{ snapshotJson: string }>();
  if (!row?.snapshotJson) return null;
  try {
    const parsed = JSON.parse(row.snapshotJson) as { response?: unknown };
    return isQISResponse(parsed.response) ? parsed.response : null;
  } catch { return null; }
}
