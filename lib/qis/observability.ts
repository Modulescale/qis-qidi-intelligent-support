import type { QISResponse } from '@/lib/qis/contracts';

export function logAgentOperation(input: {
  requestId: string;
  sessionId: string;
  engine: 'agent' | 'demo';
  response: QISResponse;
}) {
  const metadata = input.response.reasoningMetadata;
  console.info(JSON.stringify({
    event: 'qis_agent_operation',
    requestId: input.requestId,
    sessionId: input.sessionId,
    engine: input.engine,
    provider: metadata?.provider ?? null,
    model: metadata?.model ?? null,
    aiSucceeded: metadata?.aiSucceeded ?? false,
    failureCode: metadata?.failureCode ?? null,
    aiCallCount: metadata?.aiCallCount ?? 0,
    providerLatencyMs: metadata?.providerLatencyMs ?? 0,
    retrievalLatencyMs: metadata?.retrievalLatencyMs ?? 0,
    totalLatencyMs: metadata?.totalLatencyMs ?? 0,
    tokenUsage: {
      input: metadata?.inputTokens ?? null,
      output: metadata?.outputTokens ?? null,
      total: metadata?.totalTokens ?? null,
    },
    structuredOutputValid: metadata?.structuredOutputValid ?? null,
    retrievalExecuted: metadata?.knowledgeRetrievedBeforeReasoning ?? false,
    retrievedSourceCount: metadata?.retrievedSourceCount ?? input.response.officialSources.length,
    hypothesisCount: metadata?.hypothesisCount ?? input.response.candidates.length,
    procedureEligible: input.response.procedureEligibility?.eligible ?? false,
  }));
}
