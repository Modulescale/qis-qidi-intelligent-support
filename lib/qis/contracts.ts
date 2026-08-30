import ontology from '@/packages/symptom-ontology/ontology.json';

export const QIS_MODES = ['idle', 'conversation', 'diagnostic', 'repair', 'resolution', 'escalation'] as const;
export const CLASSIFICATION_STATES = ['pending', 'classified', 'needs_clarification'] as const;
export type DiagnosticSystem = keyof typeof ontology.categories;
export const DIAGNOSTIC_SYSTEMS = Object.freeze(Object.keys(ontology.categories) as DiagnosticSystem[]);

export type QISMode = (typeof QIS_MODES)[number];
export type ClassificationState = (typeof CLASSIFICATION_STATES)[number];
export type QuestionSystem = DiagnosticSystem | 'generic';
export type EvidenceClass = 'OFFICIAL_QIDI' | 'QIS_ANALYSIS' | 'USER_EVIDENCE' | 'UNVERIFIED';
export type MatchLevel = 'strong' | 'possible' | 'low';
export type DeviceResolution = 'resolved' | 'explicitly_unknown' | 'pending';

export interface DeviceContext {
  brand: 'QIDI';
  printerId: string | null;
  model: string | null;
  firmware: string | null;
  resolution: DeviceResolution;
  knowledgeStatus: 'indexed' | 'partial' | 'pending' | null;
}

export interface DiagnosticClassification {
  state: ClassificationState;
  primarySystem: DiagnosticSystem | null;
  secondaryCategory: DiagnosticSystem | null;
  label: string;
}

export interface CandidateCause {
  cause: string;
  label: string;
  matchLevel: MatchLevel;
  score: number;
  evidenceFor: string[];
  evidenceAgainst: string[];
  status: 'active' | 'failed' | 'queued';
  sourceSupport: string[];
  system?: DiagnosticSystem;
  source?: 'QIS_ANALYSIS';
  missingEvidence?: string[];
}

export interface OfficialSource {
  id: string;
  title: string;
  section: string;
  sectionId: string;
  printerId: string;
  printerModel: string;
  url: string;
  excerpt?: string;
  knowledgeScope: 'printer_specific';
  classification: 'OFFICIAL_QIDI';
}

export interface OfficialProcedureStep {
  index: number;
  title: string;
  body: string;
  imageUrl: string | null;
  imageCaption: string | null;
  warning: string | null;
  videoUrl: string | null;
  sourcePosition: number;
}

export interface OfficialProcedure {
  id: string;
  sourceType: 'OFFICIAL_QIDI';
  printerId: string;
  documentId: string;
  documentTitle: string;
  sectionHierarchy: string[];
  sectionTitle: string;
  sourceUrl: string;
  videoUrls: string[];
  steps: OfficialProcedureStep[];
}

export interface ErrorStringEvidence {
  type: 'error_string';
  raw: string;
  normalized: string;
  classification: 'USER_EVIDENCE';
}

export interface UserReport {
  id: string;
  type: 'USER_REPORT';
  text: string;
}

export interface InterpretedObservation {
  concept: string;
  evidenceType: string;
  systemHints: DiagnosticSystem[];
  supportingText: string;
  source: 'QIS_ANALYSIS';
}

export interface StructuredAnswer {
  questionId: string;
  value: string;
  label: string;
  evidenceUpdate: { type: string; value: string; classification: 'USER_EVIDENCE' };
}

export interface DiagnosticChoice {
  label: string;
  value: string;
  hint?: string;
  evidenceUpdate?: { type: string; value: string; classification: 'USER_EVIDENCE' };
}
export interface DiagnosticQuestion {
  id: string;
  system: QuestionSystem;
  purpose?: string;
  targets?: string[];
  question: string;
  choices: DiagnosticChoice[];
}

export interface ProcedureEligibility {
  eligible: boolean;
  reason: string;
}

export interface ReasoningMetadata {
  provider: string;
  model: string;
  aiAttempted: boolean;
  aiSucceeded: boolean;
  knowledgeQuery: string;
  knowledgeRetrievedBeforeReasoning: boolean;
  failureCode: string | null;
  aiCallCount?: number;
  providerLatencyMs?: number;
  retrievalLatencyMs?: number;
  totalLatencyMs?: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  structuredOutputValid?: boolean | null;
  retrievedSourceCount?: number;
  hypothesisCount?: number;
}

export interface QISResponse {
  mode: QISMode;
  assistantMessage: string;
  retainedUserInput: string;
  deviceContext: DeviceContext;
  symptoms: string[];
  system: DiagnosticSystem | null;
  classification: DiagnosticClassification;
  candidates: CandidateCause[];
  followUp: DiagnosticQuestion | null;
  evidence: Array<{ label: string; classification: EvidenceClass }>;
  exactErrorStrings: ErrorStringEvidence[];
  userReports?: UserReport[];
  interpretedObservations?: InterpretedObservation[];
  structuredAnswers?: StructuredAnswer[];
  questionHistory?: DiagnosticQuestion[];
  procedureEligibility?: ProcedureEligibility;
  reasoningMetadata?: ReasoningMetadata;
  officialSources: OfficialSource[];
  officialProcedure: OfficialProcedure | null;
  uiTransition: 'none' | 'activate_diagnosis' | 'open_repair' | 'ask_resolution' | 'open_escalation';
}

export function isQISResponse(value: unknown): value is QISResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<QISResponse>;
  return Boolean(
    candidate.mode && QIS_MODES.includes(candidate.mode) &&
    typeof candidate.assistantMessage === 'string' &&
    candidate.deviceContext?.brand === 'QIDI' && 'printerId' in candidate.deviceContext &&
    candidate.classification && CLASSIFICATION_STATES.includes(candidate.classification.state) &&
    Array.isArray(candidate.symptoms) && Array.isArray(candidate.candidates) &&
    Array.isArray(candidate.evidence) && Array.isArray(candidate.officialSources) &&
    Array.isArray(candidate.exactErrorStrings ?? [])
  );
}

export function isDiagnosticSystem(value: unknown): value is DiagnosticSystem {
  return typeof value === 'string' && DIAGNOSTIC_SYSTEMS.includes(value as DiagnosticSystem);
}

export function getInvalidStateReasons(response: QISResponse): string[] {
  const reasons: string[] = [];
  const question = response.followUp;
  const classification = response.classification;

  if (question && question.system !== 'generic') {
    if (response.deviceContext.resolution === 'pending') reasons.push('subsystem_question_before_printer_resolution');
    if (!response.symptoms.length || response.symptoms.includes('unclassified')) reasons.push('subsystem_question_without_normalized_symptom');
    if (classification.state !== 'classified' || !classification.primarySystem) reasons.push('subsystem_question_before_classification');
    if (classification.primarySystem && question.system !== classification.primarySystem) reasons.push('question_system_mismatch');
  }
  if (!response.symptoms.length && response.candidates.length) reasons.push('candidate_without_symptom');
  if (!response.officialSources.length && response.officialProcedure) reasons.push('official_procedure_without_source');
  if (response.mode === 'repair' && !isValidOfficialProcedure(response.officialProcedure)) reasons.push('repair_without_valid_official_procedure');
  return reasons;
}

function genericFallback(): DiagnosticQuestion {
  return {
    id: 'generic-problem-area', system: 'generic',
    question: '문제가 가장 두드러지는 부분을 선택해주세요.',
    choices: [
      { label: '표면 품질 또는 반복 패턴', value: 'area_surface_pattern' },
      { label: '필라멘트 압출', value: 'area_extrusion' },
      { label: '축 이동 또는 진동', value: 'area_motion' },
      { label: '잘 모르겠습니다', value: 'area_unknown' },
    ],
  };
}

export function validateDiagnosticState(response: QISResponse): QISResponse {
  let safe = response;
  if (!safe.symptoms.length && safe.candidates.length) safe = { ...safe, candidates: [] };
  if (!safe.officialSources.length && safe.officialProcedure) safe = { ...safe, officialProcedure: null };
  if (safe.mode === 'repair' && !isValidOfficialProcedure(safe.officialProcedure)) {
    safe = { ...safe, mode: 'diagnostic', uiTransition: 'none' };
  }

  const questionReasons = getInvalidStateReasons(safe).filter((reason) => reason.includes('question'));
  if (questionReasons.length) {
    safe = {
      ...safe,
      followUp: genericFallback(),
      classification: { ...safe.classification, state: 'needs_clarification' },
    };
  }
  return safe;
}

export function isValidOfficialProcedure(procedure: OfficialProcedure | null): procedure is OfficialProcedure {
  if (!procedure || procedure.sourceType !== 'OFFICIAL_QIDI' || !procedure.steps.length) return false;
  try {
    const source = new URL(procedure.sourceUrl);
    if (source.protocol !== 'https:' || source.hostname !== 'wiki.qidi3d.com') return false;
  } catch {
    return false;
  }
  return procedure.steps.every((step, index) => step.index === index + 1 && Boolean(step.body.trim()));
}

export function validateOfficialClaims(response: QISResponse): QISResponse {
  const prohibitedClaim = /QIDI(?:에서는|가)|공식 (?:해결|절차|지침)/i.test(response.assistantMessage);
  const safe = !response.officialSources.length && prohibitedClaim
    ? { ...response, assistantMessage: 'QIDI 공식 Wiki에서 직접 확인된 지침이 없습니다. 현재는 QIS 분석으로 증상 범위를 좁히겠습니다.' }
    : response;
  return validateDiagnosticState(safe);
}
