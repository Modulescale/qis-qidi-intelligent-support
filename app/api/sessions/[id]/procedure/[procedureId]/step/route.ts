export async function POST(request: Request, context: { params: Promise<{ id: string; procedureId: string }> }) {
  const params = await context.params;
  const body = await request.json() as { step?: unknown; completed?: unknown };
  if (!Number.isInteger(body.step) || typeof body.completed !== 'boolean') return Response.json({ error: 'invalid_step_result' }, { status: 400 });
  return Response.json({ sessionId: params.id, procedureId: params.procedureId, step: body.step, completed: body.completed, persistence: 'demo_memory' });
}
