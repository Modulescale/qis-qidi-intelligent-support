import { env } from 'cloudflare:workers';
import { historySchemaStatements } from './schema';

export function getD1() {
  if (!env.DB) throw new Error('Cloudflare D1 binding `DB` is unavailable.');
  return env.DB;
}

let schemaReady = false;

export async function ensureHistorySchema(db: D1Database) {
  if (schemaReady) return;
  await db.batch(historySchemaStatements.map((statement) => db.prepare(statement)));
  await db.prepare('PRAGMA optimize').run();
  schemaReady = true;
}
