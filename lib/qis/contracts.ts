export const QIS_MODES = ['idle', 'conversation', 'diagnostic', 'repair', 'resolution', 'escalation'] as const;
export type QISMode = (typeof QIS_MODES)[number];
export type EvidenceClass = 'OFFICIAL_QIDI' | 'AI_ANALYSIS' | 'UNVERIFIED';
export type MatchLevel = 'strong' | 'possible' | 'low';

export interface DeviceContext { brand: 'QIDI'; model: string | null; firmware: string | null; }
export interface CandidateCause {
  cause: string; label: string; matchLevel: MatchLevel; score: number;
  evidenceFor: string[]; evidenceAgainst: string[]; status: 'active' | 'failed' | 'queued'; sourceSupport: string[];
}
export interface OfficialSource {
  id: string; title: string; section: string; printerModel: string; url: string; classification: 'OFFICIAL_QIDI';
}
export interface DiagnosticChoice { label: string; value: string; hint?: string; }
export interface DiagnosticQuestion { id: string; question: string; choices: DiagnosticChoice[]; }
export interface QISResponse {
  mode: QISMode; assistantMessage: string; deviceContext: DeviceContext; symptoms: string[]; system: string | null;
  candidates: CandidateCause[]; followUp: DiagnosticQuestion | null;
  evidence: Array<{ label: string; classification: EvidenceClass }>;
  officialSources: OfficialSource[];
  uiTransition: 'none' | 'activate_diagnosis' | 'open_repair' | 'ask_resolution' | 'open_escalation';
}

export function isQISResponse(value: unknown): value is QISResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<QISResponse>;
  return Boolean(candidate.mode && QIS_MODES.includes(candidate.mode) && typeof candidate.assistantMessage === 'string' &&
    candidate.deviceContext?.brand === 'QIDI' && Array.isArray(candidate.symptoms) && Array.isArray(candidate.candidates) &&
    Array.isArray(candidate.evidence) && Array.isArray(candidate.officialSources));
}

export function validateOfficialClaims(response: QISResponse): QISResponse {
  const prohibitedClaim = /QIDI(?:에서는|가)|공식 (?:해결|절차|지침)/i.test(response.assistantMessage);
  if (!response.officialSources.length && prohibitedClaim) {
    return { ...response, assistantMessage: 'QIDI 공식 Wiki에서 이 조치에 대한 직접적인 지침을 찾지 못했습니다. 추가 상태를 확인하겠습니다.' };
  }
  return response;
}
