export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json() as { solved?: unknown };
  if (typeof body.solved !== 'boolean') return Response.json({ error: 'solved_boolean_required' }, { status: 400 });
  return Response.json({ sessionId: id, result: body.solved ? 'resolved' : 'continue_diagnosis', nextMode: body.solved ? 'resolution' : 'diagnostic' });
}
