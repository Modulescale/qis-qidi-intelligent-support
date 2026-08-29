import { analyzeDemoMessage } from '@/lib/qis/demo-engine';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json() as { message?: unknown };
  if (typeof body.message !== 'string' || !body.message.trim()) return Response.json({ error: 'message_required' }, { status: 400 });
  return Response.json({ sessionId: id, response: analyzeDemoMessage(body.message) });
}
