import { extractPrinterFromText, getPrinterById } from '@/lib/printers/registry';
import { retrieveOfficialProcedure, searchQidiKnowledge } from '@/lib/knowledge/qidi-index';
import {
  isValidOfficialProcedure, validateOfficialClaims,
  type CandidateCause, type DeviceContext, type DiagnosticQuestion, type ErrorStringEvidence,
  type QISResponse, type StructuredAnswer, type UserReport,
} from '@/lib/qis/contracts';
import { createReasoningProvider, ProviderError, type ReasoningProvider } from '@/lib/providers';
import ontology from '@/packages/symptom-ontology/ontology.json';

export type AgentInput = {
  message: string;
  current?: QISResponse | null;
  forcedPrinterId?: string | null;
  exactErrorStrings?: ErrorStringEvidence[];
  answer?: StructuredAnswer | null;
};

function deviceContext(input: AgentInput): DeviceContext {
  const printer = getPrinterById(input.forcedPrinterId) ?? getPrinterById(input.current?.deviceContext.printerId) ?? extractPrinterFromText(input.message);
  return {
    brand: 'QIDI', printerId: printer?.id ?? null, model: printer?.canonicalName ?? null,
    firmware: input.current?.deviceContext.firmware ?? null,
    resolution: printer ? 'resolved' : 'pending', knowledgeStatus: printer?.knowledgeStatus ?? null,
  };
}

function appendUserReport(current: QISResponse | null | undefined, message: string): UserReport[] {
  const text = message.trim();
  const reports = current?.userReports?.length
    ? current.userReports
    : current?.retainedUserInput ? [{ id: `legacy-${current.retainedUserInput.length}`, type: 'USER_REPORT' as const, text: current.retainedUserInput }] : [];
  if (!text || reports.some((item) => item.text === text)) return reports;
  return [...reports, { id: crypto.randomUUID(), type: 'USER_REPORT', text }];
}

function mergeUnique<T>(items: T[], key: (item: T) => string) {
  return items.filter((item, index, all) => all.findIndex((candidate) => key(candidate) === key(item)) === index);
}

function printerQuestion(): DiagnosticQuestion {
  return { id: 'printer-model', system: 'generic', purpose: 'resolve_device_context', targets: [], question: '어떤 프린터를 사용하고 있나요?', choices: [] };
}

function failureResponse(
  input: AgentInput, device: DeviceContext, reports: UserReport[], provider: ReasoningProvider | null,
  code: string, totalLatencyMs: number, retrievalLatencyMs: number,
): QISResponse {
  const current = input.current;
  const exactErrors = input.exactErrorStrings ?? current?.exactErrorStrings ?? [];
  const samePrinter = current?.deviceContext.printerId === device.printerId;
  return validateOfficialClaims({
    mode: device.resolution === 'pending' ? 'conversation' : 'diagnostic',
    assistantMessage: device.resolution === 'pending'
      ? '입력한 증상을 보존했습니다. 정확한 공식 지식 범위를 정하기 위해 프린터 모델을 선택해주세요.'
      : '현재 AI 분석을 완료하지 못했습니다. 입력과 진단 세션은 그대로 보존되었습니다. 잠시 후 다시 시도해주세요.',
    retainedUserInput: reports.map((item) => item.text).join('\n'), deviceContext: device,
    symptoms: current?.symptoms ?? [], system: current?.system ?? null,
    classification: current?.classification ?? { state: 'needs_clarification', primarySystem: null, secondaryCategory: null, label: 'AI 분석 대기' },
    candidates: current?.candidates ?? [], followUp: device.resolution === 'pending' ? printerQuestion() : null,
    evidence: current?.evidence ?? [], exactErrorStrings: exactErrors, officialSources: samePrinter ? current?.officialSources ?? [] : [], officialProcedure: null,
    userReports: reports, interpretedObservations: current?.interpretedObservations ?? [],
    structuredAnswers: current?.structuredAnswers ?? [], questionHistory: current?.questionHistory ?? [],
    procedureEligibility: { eligible: false, reason: 'AI 분석이 완료되지 않아 공식 절차를 열 수 없습니다.' },
    reasoningMetadata: {
      provider: provider?.name ?? 'unavailable', model: provider?.model ?? '', aiAttempted: Boolean(provider), aiSucceeded: false,
      knowledgeQuery: '', knowledgeRetrievedBeforeReasoning: false, failureCode: code,
      aiCallCount: provider?.metrics?.callCount ?? 0,
      providerLatencyMs: provider?.metrics?.providerLatencyMs ?? 0,
      retrievalLatencyMs, totalLatencyMs,
      inputTokens: provider?.metrics?.inputTokens ?? null,
      outputTokens: provider?.metrics?.outputTokens ?? null,
      totalTokens: provider?.metrics?.totalTokens ?? null,
      structuredOutputValid: provider?.metrics?.structuredOutputValid ?? (code === 'invalid_output' ? false : null),
      retrievedSourceCount: 0, hypothesisCount: 0,
    }, uiTransition: device.resolution === 'pending' ? 'none' : 'activate_diagnosis',
  });
}

function unsafeRequest(text: string) {
  return /thermal protection.*(?:disable|off)|sensor.*bypass|interlock.*bypass|mains.*(?:open|wire)|열 보호.*해제|센서.*우회/i.test(text);
}

export async function analyzeWithAgent(input: AgentInput, providerOverride?: ReasoningProvider): Promise<QISResponse> {
  const startedAt = performance.now();
  let retrievalLatencyMs = 0;
  const current = input.current ?? null;
  const device = deviceContext(input);
  const reports = appendUserReport(current, input.message);
  const exactErrors = input.exactErrorStrings ?? current?.exactErrorStrings ?? [];
  const structuredAnswers = input.answer
    ? mergeUnique([...(current?.structuredAnswers ?? []), input.answer], (item) => `${item.questionId}:${item.value}`)
    : current?.structuredAnswers ?? [];

  let provider: ReasoningProvider | null = providerOverride ?? null;
  try {
    provider ??= createReasoningProvider();
    const interpretation = await provider.interpret({
      task: 'semantic_interpretation', message: input.message, printer: device,
      previousUserReports: current?.userReports ?? [], previousObservations: current?.interpretedObservations ?? [],
      exactErrors, structuredAnswers, ontologySystems: Object.keys(ontology.categories), evidenceVocabulary: ontology.evidence_types,
    });
    const observations = mergeUnique(
      [...(current?.interpretedObservations ?? []), ...interpretation.observations.map((item) => ({ ...item, source: 'QIS_ANALYSIS' as const }))],
      (item) => `${item.concept}:${item.supportingText}`,
    );
    const systemHints = mergeUnique(observations.flatMap((item) => item.systemHints), (item) => item);
    const retrievalStartedAt = performance.now();
    const officialSources = device.resolution === 'resolved' ? searchQidiKnowledge({
      printerId: device.printerId, query: interpretation.knowledgeQuery,
      systemHints, exactErrorStrings: exactErrors, limit: 4,
    }) : [];
    retrievalLatencyMs = Math.round(performance.now() - retrievalStartedAt);
    const reasoning = await provider.reason({
      task: 'evidence_grounded_reasoning', printer: device, userReports: reports, observations,
      deterministicEvidence: { exactErrors, structuredAnswers }, previousHypotheses: current?.candidates ?? [],
      verifiedQidiKnowledge: officialSources.map((source) => ({
        sourceDocumentId: source.id, sourceSectionId: source.sectionId, sourceUrl: source.url,
        title: source.title, section: source.section, excerpt: source.excerpt,
      })),
      constraints: { officialKnowledgeOnly: true, noCrossPrinterSources: true, noProbabilities: true, safetyRestricted: unsafeRequest(input.message) },
    });

    const supportedSourceIds = new Set(officialSources.map((source) => source.id));
    const candidates: CandidateCause[] = reasoning.hypotheses.map((item) => ({
      cause: item.id, label: item.label, system: item.system, source: 'QIS_ANALYSIS', matchLevel: item.matchLevel,
      score: item.matchLevel === 'strong' ? 1 : item.matchLevel === 'possible' ? 0.66 : 0.33,
      evidenceFor: item.evidenceFor, evidenceAgainst: item.evidenceAgainst, missingEvidence: item.missingEvidence,
      status: 'active', sourceSupport: item.officialSourceSupport.filter((id) => supportedSourceIds.has(id)),
    }));
    const primarySystem = reasoning.primarySystem;
    const symptoms = mergeUnique([
      ...(current?.symptoms ?? []), ...observations.map((item) => item.concept),
    ], (item) => item);
    const evidence = mergeUnique([
      ...(current?.evidence ?? []), ...reasoning.evidenceUpdates,
      ...exactErrors.map((item) => ({ label: item.raw, classification: 'USER_EVIDENCE' as const })),
      ...structuredAnswers.map((item) => ({ label: item.evidenceUpdate.value, classification: 'USER_EVIDENCE' as const })),
    ], (item) => `${item.classification}:${item.label}`);
    const followUp: DiagnosticQuestion | null = device.resolution === 'pending' ? printerQuestion() : reasoning.nextQuestion ? {
      id: `ai-${crypto.randomUUID()}`, system: primarySystem ?? 'generic', purpose: reasoning.nextQuestion.purpose,
      targets: reasoning.nextQuestion.targets, question: reasoning.nextQuestion.question,
      choices: reasoning.nextQuestion.choices.map((choice) => ({
        label: choice.label, value: choice.value,
        evidenceUpdate: { type: choice.evidenceType, value: choice.evidenceValue, classification: 'USER_EVIDENCE' },
      })),
    } : null;
    const requestedSourceIds = reasoning.procedureDecision.sourceDocumentId ? [reasoning.procedureDecision.sourceDocumentId] : [];
    const officialProcedure = reasoning.procedureDecision.eligible && !unsafeRequest(input.message)
      ? retrieveOfficialProcedure({ printerId: device.printerId, sourceIds: requestedSourceIds.filter((id) => supportedSourceIds.has(id)), system: primarySystem })
      : null;
    const selectedSourceId = reasoning.procedureDecision.sourceDocumentId;
    const hypothesisSupported = Boolean(selectedSourceId && candidates.some((candidate) =>
      candidate.matchLevel !== 'low' && candidate.sourceSupport.includes(selectedSourceId)));
    const procedureEligible = Boolean(
      reasoning.procedureDecision.eligible && device.resolution === 'resolved' && officialSources.length &&
      requestedSourceIds.every((id) => supportedSourceIds.has(id)) && hypothesisSupported && isValidOfficialProcedure(officialProcedure),
    );
    const mode = device.resolution === 'pending' ? 'conversation' : procedureEligible ? 'repair' : 'diagnostic';
    const response: QISResponse = {
      mode, assistantMessage: reasoning.assistantMessage, retainedUserInput: reports.map((item) => item.text).join('\n'),
      deviceContext: device, symptoms, system: primarySystem,
      classification: primarySystem
        ? { state: 'classified', primarySystem, secondaryCategory: reasoning.secondarySystem, label: reasoning.classificationLabel }
        : { state: 'needs_clarification', primarySystem: null, secondaryCategory: reasoning.secondarySystem, label: reasoning.classificationLabel },
      candidates, followUp, evidence, exactErrorStrings: exactErrors, officialSources,
      officialProcedure: procedureEligible ? officialProcedure : null, userReports: reports, interpretedObservations: observations,
      structuredAnswers, questionHistory: mergeUnique([...(current?.questionHistory ?? []), ...(followUp ? [followUp] : [])], (item) => item.id),
      procedureEligibility: { eligible: procedureEligible, reason: procedureEligible ? reasoning.procedureDecision.reason : '검증된 공식 절차 조건이 충족되지 않았습니다.' },
      reasoningMetadata: { provider: provider.name, model: provider.model, aiAttempted: true, aiSucceeded: true,
        knowledgeQuery: interpretation.knowledgeQuery, knowledgeRetrievedBeforeReasoning: true, failureCode: null,
        aiCallCount: provider.metrics?.callCount ?? 2,
        providerLatencyMs: provider.metrics?.providerLatencyMs ?? 0,
        retrievalLatencyMs, totalLatencyMs: Math.round(performance.now() - startedAt),
        inputTokens: provider.metrics?.inputTokens ?? null,
        outputTokens: provider.metrics?.outputTokens ?? null,
        totalTokens: provider.metrics?.totalTokens ?? null,
        structuredOutputValid: provider.metrics?.structuredOutputValid ?? true,
        retrievedSourceCount: officialSources.length, hypothesisCount: candidates.length },
      uiTransition: procedureEligible ? 'open_repair' : device.resolution === 'resolved' ? 'activate_diagnosis' : 'none',
    };
    return validateOfficialClaims(response);
  } catch (error) {
    const code = error instanceof ProviderError ? error.code : 'request_failed';
    return failureResponse(input, device, reports, provider, code, Math.round(performance.now() - startedAt), retrievalLatencyMs);
  }
}
