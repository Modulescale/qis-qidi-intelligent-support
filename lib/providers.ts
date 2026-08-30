import { DIAGNOSTIC_SYSTEMS, isDiagnosticSystem, type DiagnosticSystem, type InterpretedObservation } from '@/lib/qis/contracts';

export type InterpretationResult = { observations: InterpretedObservation[]; knowledgeQuery: string };
export type ReasoningHypothesis = {
  id: string; label: string; system: DiagnosticSystem; evidenceFor: string[]; evidenceAgainst: string[];
  missingEvidence: string[]; officialSourceSupport: string[]; matchLevel: 'strong' | 'possible' | 'low';
};
export type ReasoningResult = {
  assistantMessage: string; primarySystem: DiagnosticSystem | null; secondarySystem: DiagnosticSystem | null;
  classificationLabel: string; hypotheses: ReasoningHypothesis[];
  evidenceUpdates: Array<{ label: string; classification: 'QIS_ANALYSIS' }>;
  nextQuestion: null | { purpose: string; targets: string[]; question: string; choices: Array<{ label: string; value: string; evidenceType: string; evidenceValue: string }> };
  procedureDecision: { eligible: boolean; reason: string; sourceDocumentId: string | null };
};

export type ProviderMetrics = {
  callCount: number;
  providerLatencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  structuredOutputValid: boolean | null;
};

export interface ReasoningProvider {
  readonly name: string;
  readonly model: string;
  readonly metrics?: Readonly<ProviderMetrics>;
  interpret(input: unknown): Promise<InterpretationResult>;
  reason(input: unknown): Promise<ReasoningResult>;
}
export interface LLMProvider { complete(input: { system: string; user: string }): Promise<string>; }
export interface EmbeddingProvider { embed(texts: string[]): Promise<number[][]>; }
export interface RerankerProvider { rerank(query: string, documents: Array<{ id: string; text: string }>): Promise<string[]>; }

export class ProviderError extends Error {
  constructor(readonly code: 'provider_unavailable' | 'timeout' | 'rate_limit' | 'invalid_output' | 'request_failed', message: string) { super(message); }
}
export class DisabledLLMProvider implements LLMProvider {
  async complete(): Promise<string> { throw new ProviderError('provider_unavailable', 'Configure AI_PROVIDER and OPENAI_API_KEY'); }
}

const systemEnum = [...DIAGNOSTIC_SYSTEMS];
const nullableSystem = { anyOf: [{ type: 'string', enum: systemEnum }, { type: 'null' }] };
const interpretationSchema = {
  type: 'object', additionalProperties: false, required: ['observations', 'knowledgeQuery'],
  properties: {
    observations: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['concept', 'evidenceType', 'systemHints', 'supportingText'], properties: {
        concept: { type: 'string' }, evidenceType: { type: 'string' },
        systemHints: { type: 'array', items: { type: 'string', enum: systemEnum } }, supportingText: { type: 'string' },
      } } },
    knowledgeQuery: { type: 'string' },
  },
};
const reasoningSchema = {
  type: 'object', additionalProperties: false,
  required: ['assistantMessage', 'primarySystem', 'secondarySystem', 'classificationLabel', 'hypotheses', 'evidenceUpdates', 'nextQuestion', 'procedureDecision'],
  properties: {
    assistantMessage: { type: 'string' }, primarySystem: nullableSystem, secondarySystem: nullableSystem, classificationLabel: { type: 'string' },
    hypotheses: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['id', 'label', 'system', 'evidenceFor', 'evidenceAgainst', 'missingEvidence', 'officialSourceSupport', 'matchLevel'], properties: {
        id: { type: 'string' }, label: { type: 'string' }, system: { type: 'string', enum: systemEnum },
        evidenceFor: { type: 'array', items: { type: 'string' } }, evidenceAgainst: { type: 'array', items: { type: 'string' } },
        missingEvidence: { type: 'array', items: { type: 'string' } }, officialSourceSupport: { type: 'array', items: { type: 'string' } },
        matchLevel: { type: 'string', enum: ['strong', 'possible', 'low'] },
      } } },
    evidenceUpdates: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['label', 'classification'], properties: { label: { type: 'string' }, classification: { type: 'string', enum: ['QIS_ANALYSIS'] } } } },
    nextQuestion: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false,
      required: ['purpose', 'targets', 'question', 'choices'], properties: {
        purpose: { type: 'string' }, targets: { type: 'array', items: { type: 'string' } }, question: { type: 'string' },
        choices: { type: 'array', items: { type: 'object', additionalProperties: false,
          required: ['label', 'value', 'evidenceType', 'evidenceValue'], properties: {
            label: { type: 'string' }, value: { type: 'string' }, evidenceType: { type: 'string' }, evidenceValue: { type: 'string' },
          } } },
      } }] },
    procedureDecision: { type: 'object', additionalProperties: false,
      required: ['eligible', 'reason', 'sourceDocumentId'], properties: {
        eligible: { type: 'boolean' }, reason: { type: 'string' }, sourceDocumentId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      } },
  },
};

const QIS_INSTRUCTIONS = `You are the reasoning component of QIS, a QIDI printer support system.
Interpret user reports semantically, compare them with only the supplied verified QIDI Wiki excerpts, update hypotheses from the full session state, and select the single highest-information follow-up question.
Never invent a source, official claim, procedure, probability, printer model, or exact error. Never mix printers. Treat user reports, QIS analysis, and QIDI official text as separate evidence classes. Do not expose chain-of-thought. Do not recommend disabling thermal protection, bypassing sensors or interlocks, unsafe mains work, or dangerous heater operation.`;

type FetchLike = typeof fetch;
export class OpenAIReasoningProvider implements ReasoningProvider {
  readonly name: string;
  private readonly endpoint: string;
  readonly metrics: ProviderMetrics = {
    callCount: 0, providerLatencyMs: 0, inputTokens: null, outputTokens: null,
    totalTokens: null, structuredOutputValid: null,
  };
  constructor(
    private readonly apiKey: string,
    readonly model = 'gpt-5.4-mini',
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs = 20_000,
    options: { name?: string; endpoint?: string } = {},
  ) {
    this.name = options.name ?? 'openai';
    this.endpoint = options.endpoint ?? 'https://api.openai.com/v1/responses';
  }
  async interpret(input: unknown): Promise<InterpretationResult> {
    const value = await this.requestStructured('qis_interpretation', interpretationSchema, input);
    if (!isInterpretationResult(value)) {
      this.metrics.structuredOutputValid = false;
      throw new ProviderError('invalid_output', 'Interpretation schema validation failed');
    }
    this.metrics.structuredOutputValid = true;
    return value;
  }
  async reason(input: unknown): Promise<ReasoningResult> {
    const value = await this.requestStructured('qis_reasoning', reasoningSchema, input);
    if (!isReasoningResult(value)) {
      this.metrics.structuredOutputValid = false;
      throw new ProviderError('invalid_output', 'Reasoning schema validation failed');
    }
    this.metrics.structuredOutputValid = true;
    return value;
  }
  private async requestStructured(name: string, schema: object, input: unknown): Promise<unknown> {
    if (!this.apiKey) throw new ProviderError('provider_unavailable', 'OPENAI_API_KEY is not configured');
    const startedAt = performance.now();
    this.metrics.callCount += 1;
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST', signal: controller.signal,
        headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.model, instructions: QIS_INSTRUCTIONS,
          input: [{ role: 'user', content: [{ type: 'input_text', text: JSON.stringify(input) }] }],
          text: { format: { type: 'json_schema', name, strict: true, schema }, verbosity: 'low' },
          reasoning: { effort: 'low' }, store: false, max_output_tokens: 2500 }),
      });
      if (response.status === 401 || response.status === 403) throw new ProviderError('provider_unavailable', `AI provider authorization failed (${response.status})`);
      if (response.status === 429) throw new ProviderError('rate_limit', 'AI provider rate limited the request');
      if (!response.ok) throw new ProviderError('request_failed', `AI provider returned ${response.status}`);
      const payload = await response.json() as {
        output_text?: string;
        output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
        usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
      };
      if (payload.usage) {
        this.metrics.inputTokens = (this.metrics.inputTokens ?? 0) + (payload.usage.input_tokens ?? 0);
        this.metrics.outputTokens = (this.metrics.outputTokens ?? 0) + (payload.usage.output_tokens ?? 0);
        this.metrics.totalTokens = (this.metrics.totalTokens ?? 0) + (payload.usage.total_tokens ?? 0);
      }
      const outputText = payload.output_text ?? payload.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text;
      if (!outputText) throw new ProviderError('invalid_output', 'AI provider returned no structured text');
      try { return JSON.parse(outputText) as unknown; } catch { throw new ProviderError('invalid_output', 'AI provider returned malformed JSON'); }
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (error instanceof Error && error.name === 'AbortError') throw new ProviderError('timeout', 'AI provider timed out');
      throw new ProviderError('request_failed', error instanceof Error ? error.message : 'AI request failed');
    } finally {
      clearTimeout(timer);
      this.metrics.providerLatencyMs += Math.round(performance.now() - startedAt);
    }
  }
}

export function createReasoningProvider(runtimeOidcToken?: string | null): ReasoningProvider {
  const gatewayToken = process.env.AI_GATEWAY_API_KEY || runtimeOidcToken || process.env.VERCEL_OIDC_TOKEN;
  const configured = (process.env.AI_PROVIDER || process.env.LLM_PROVIDER || '').toLowerCase();
  const provider = configured || (gatewayToken ? 'vercel-ai-gateway' : 'openai');
  if (provider === 'vercel-ai-gateway') {
    return new OpenAIReasoningProvider(
      gatewayToken ?? '', process.env.AI_MODEL || 'openai/gpt-5.4-mini', fetch, 25_000,
      { name: 'vercel-ai-gateway', endpoint: 'https://ai-gateway.vercel.sh/v1/responses' },
    );
  }
  if (provider !== 'openai') throw new ProviderError('provider_unavailable', `Unsupported AI provider: ${provider}`);
  return new OpenAIReasoningProvider(process.env.OPENAI_API_KEY ?? '', process.env.AI_MODEL || 'gpt-5.4-mini');
}
export function isInterpretationResult(value: unknown): value is InterpretationResult {
  if (!value || typeof value !== 'object') return false; const result = value as InterpretationResult;
  return typeof result.knowledgeQuery === 'string' && result.knowledgeQuery.trim().length > 0 && Array.isArray(result.observations) && result.observations.every((item) =>
    item && typeof item.concept === 'string' && typeof item.evidenceType === 'string' && typeof item.supportingText === 'string' &&
    Array.isArray(item.systemHints) && item.systemHints.every(isDiagnosticSystem));
}
export function isReasoningResult(value: unknown): value is ReasoningResult {
  if (!value || typeof value !== 'object') return false; const result = value as ReasoningResult;
  const systemOk = (system: unknown) => system === null || isDiagnosticSystem(system);
  return typeof result.assistantMessage === 'string' && systemOk(result.primarySystem) && systemOk(result.secondarySystem) &&
    typeof result.classificationLabel === 'string' && Array.isArray(result.hypotheses) && result.hypotheses.every((item) =>
      typeof item.id === 'string' && typeof item.label === 'string' && isDiagnosticSystem(item.system) &&
      ['strong', 'possible', 'low'].includes(item.matchLevel) && Array.isArray(item.evidenceFor) && Array.isArray(item.evidenceAgainst) &&
      Array.isArray(item.missingEvidence) && Array.isArray(item.officialSourceSupport)) && Array.isArray(result.evidenceUpdates) &&
    Boolean(result.procedureDecision) && typeof result.procedureDecision.eligible === 'boolean';
}
