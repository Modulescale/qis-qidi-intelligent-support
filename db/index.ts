import { historySchemaStatements } from './schema';

type CloudflareWorkersModule = {
  env?: { DB?: D1Database };
};

export async function getD1() {
  if (process.env.VERCEL) return null;

  try {
    // Keep the Cloudflare binding available to the existing Sites deployment
    // without making the module a hard dependency of the Vercel build.
    const moduleName = 'cloudflare:workers';
    const workers = await import(/* @vite-ignore */ moduleName) as CloudflareWorkersModule;
    return workers.env?.DB ?? null;
  } catch {
    return null;
  }
}

let schemaReady = false;

export async function ensureHistorySchema(db: D1Database) {
  if (schemaReady) return;
  await db.batch(historySchemaStatements.map((statement) => db.prepare(statement)));
  await db.prepare('PRAGMA optimize').run();
  schemaReady = true;
}
