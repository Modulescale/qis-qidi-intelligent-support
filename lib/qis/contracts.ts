export const QIS_MODES = ['idle', 'conversation', 'diagnostic', 'repair', 'resolution', 'escalation'] as const;
export const CLASSIFICATION_STATES = ['pending', 'classified', 'needs_clarification'] as const;
export const DIAGNOSTIC_SYSTEMS = ['extrusion', 'xy_motion', 'print_quality'] as const;

export type QISMode = (typeof QIS_MODES)[number];
export type ClassificationState = (typeof CLASSIFICATION_STATES)[number];
export type DiagnosticSystem = (typeof DIAGNOSTIC_SYSTEMS)[number];
export type QuestionSystem = DiagnosticSystem | 'generic';
export type EvidenceClass = 'OFFICIAL_QIDI' | 'QIS_ANALYSIS' | 'UNVERIFIED';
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
}

export interface OfficialSource {
  id: string;
  title: string;
  section: string;
  printerId: string;
  printerModel: string;
  url: string;
  excerpt?: string;
  knowledgeScope: 'printer_specific';
  classification: 'OFFICIAL_QIDI';
}

export interface OfficialProcedure {
  id: string;
  title: string;
  sourceIds: string[];
}

export interface DiagnosticChoice { label: string; value: string; hint?: string; }
export interface DiagnosticQuestion {
  id: string;
  system: QuestionSystem;
  question: string;
  choices: DiagnosticChoice[];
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
    Array.isArray(candidate.evidence) && Array.isArray(candidate.officialSources)
  );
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

export function validateOfficialClaims(response: QISResponse): QISResponse {
  const prohibitedClaim = /QIDI(?:에서는|가)|공식 (?:해결|절차|지침)/i.test(response.assistantMessage);
  const safe = !response.officialSources.length && prohibitedClaim
    ? { ...response, assistantMessage: 'QIDI 공식 Wiki에서 직접 확인된 지침이 없습니다. 현재는 QIS 분석으로 증상 범위를 좁히겠습니다.' }
    : response;
  return validateDiagnosticState(safe);
}
