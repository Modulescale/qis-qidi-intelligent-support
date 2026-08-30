import { analyzeWithAgent } from '@/lib/qis/agent';
import { analyzeDemoMessage } from '@/lib/qis/demo-engine';
import { isQISResponse, type ErrorStringEvidence } from '@/lib/qis/contracts';
import { loadCurrentSessionResponse } from '@/lib/qis/server-session';
import { forwardToReasoningHost } from '@/lib/qis/remote-agent';
import { createReasoningProvider } from '@/lib/providers';
import { logAgentOperation } from '@/lib/qis/observability';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const requestId = request.headers.get('x-vercel-id') ?? crypto.randomUUID();
  const body = await request.json() as { message?: unknown; current?: unknown; forcedPrinterId?: unknown; exactErrorStrings?: unknown };
  if (typeof body.message !== 'string' || !body.message.trim()) return Response.json({ error: 'message_required' }, { status: 400 });
  if (body.message.length > 4_000) return Response.json({ error: 'message_too_long' }, { status: 413 });
  const persisted = await loadCurrentSessionResponse(id);
  const current = isQISResponse(body.current) ? body.current : persisted;
  const exactErrorStrings = Array.isArray(body.exactErrorStrings) ? body.exactErrorStrings as ErrorStringEvidence[] : current?.exactErrorStrings ?? [];
  const forwarded = await forwardToReasoningHost(`/api/sessions/${encodeURIComponent(id)}/messages`, {
    message: body.message, current, forcedPrinterId: body.forcedPrinterId, exactErrorStrings,
  });
  if (forwarded) return forwarded;
  if (process.env.DEMO_MODE === 'true') {
    const response = analyzeDemoMessage(body.message, {
      printerId: typeof body.forcedPrinterId === 'string' ? body.forcedPrinterId : current?.deviceContext.printerId,
      previousSymptoms: current?.symptoms, previousEvidence: current?.evidence,
      previousClassification: current?.classification, previousRetainedUserInput: current?.retainedUserInput, exactErrorStrings,
    });
    logAgentOperation({ requestId, sessionId: id, engine: 'demo', response });
    return Response.json({ sessionId: id, response, engine: 'demo' }, { headers: { 'x-qis-request-id': requestId } });
  }
  const provider = createReasoningProvider(request.headers.get('x-vercel-oidc-token'));
  const response = await analyzeWithAgent({
    message: body.message, current, forcedPrinterId: typeof body.forcedPrinterId === 'string' ? body.forcedPrinterId : null, exactErrorStrings,
  }, provider);
  logAgentOperation({ requestId, sessionId: id, engine: 'agent', response });
  return Response.json({ sessionId: id, response, engine: 'agent' }, { headers: { 'x-qis-request-id': requestId } });
}
