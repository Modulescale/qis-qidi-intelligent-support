import { applyDemoAnswer } from '@/lib/qis/demo-engine';
import { isQISResponse } from '@/lib/qis/contracts';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json() as { answer?: unknown; current?: unknown };
  if (typeof body.answer !== 'string' || !isQISResponse(body.current)) return Response.json({ error: 'invalid_diagnostic_answer' }, { status: 400 });
  return Response.json({ sessionId: id, response: applyDemoAnswer(body.current, body.answer) });
}
