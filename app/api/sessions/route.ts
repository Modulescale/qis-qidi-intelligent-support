export async function POST() {
  return Response.json({
    id: crypto.randomUUID(),
    mode: 'idle',
    createdAt: new Date().toISOString(),
    persistence: process.env.VERCEL ? 'browser_snapshots' : 'd1_snapshots',
  }, { status: 201 });
}
