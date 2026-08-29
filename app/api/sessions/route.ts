export async function POST() {
  return Response.json({ id: crypto.randomUUID(), mode: 'idle', createdAt: new Date().toISOString(), persistence: 'demo_memory' }, { status: 201 });
}
