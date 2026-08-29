export async function POST() {
  return Response.json({ id: crypto.randomUUID(), mode: 'idle', createdAt: new Date().toISOString(), persistence: 'd1_snapshots' }, { status: 201 });
}
