import { analyzeWithAgent } from '@/lib/qis/agent';
import { applyDemoAnswer } from '@/lib/qis/demo-engine';
import { isQISResponse, type StructuredAnswer } from '@/lib/qis/contracts';
import { loadCurrentSessionResponse } from '@/lib/qis/server-session';
import { forwardToReasoningHost } from '@/lib/qis/remote-agent';
import { createReasoningProvider } from '@/lib/providers';
import { logAgentOperation } from '@/lib/qis/observability';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const requestId = request.headers.get('x-vercel-id') ?? crypto.randomUUID();
  const body = await request.json() as { answer?: unknown; current?: unknown };
  if (!body.answer || typeof body.answer !== 'object') return Response.json({ error: 'invalid_diagnostic_answer' }, { status: 400 });
  const answer = body.answer as StructuredAnswer;
  if (typeof answer.questionId !== 'string' || typeof answer.value !== 'string' || typeof answer.label !== 'string' || !answer.evidenceUpdate) {
    return Response.json({ error: 'invalid_diagnostic_answer' }, { status: 400 });
  }
  const persisted = await loadCurrentSessionResponse(id);
  const current = isQISResponse(body.current) ? body.current : persisted;
  if (!current) return Response.json({ error: 'session_context_required' }, { status: 409 });
  const forwarded = await forwardToReasoningHost(`/api/sessions/${encodeURIComponent(id)}/diagnostic-answer`, { answer, current });
  if (forwarded) return forwarded;
  if (process.env.DEMO_MODE === 'true') {
    const response = applyDemoAnswer(current, answer.value);
    logAgentOperation({ requestId, sessionId: id, engine: 'demo', response });
    return Response.json({ sessionId: id, response, engine: 'demo' }, { headers: { 'x-qis-request-id': requestId } });
  }
  const provider = createReasoningProvider(request.headers.get('x-vercel-oidc-token'));
  const response = await analyzeWithAgent({ message: answer.label, current, answer, exactErrorStrings: current.exactErrorStrings }, provider);
  logAgentOperation({ requestId, sessionId: id, engine: 'agent', response });
  return Response.json({ sessionId: id, response, engine: 'agent' }, { headers: { 'x-qis-request-id': requestId } });
}
