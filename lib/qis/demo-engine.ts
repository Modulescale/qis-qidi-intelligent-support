import type {
  CandidateCause, DeviceContext, DiagnosticClassification, DiagnosticQuestion, ErrorStringEvidence,
  QISResponse,
} from './contracts';
import { validateOfficialClaims } from './contracts';
import { retrieveOfficialProcedure, retrieveOfficialSources } from '@/lib/knowledge/qidi-index';
import { extractPrinterFromText, getPrinterById, resolvePrinter } from '@/lib/printers/registry';

export const DEMO_QUERY = 'Q2에서 익스트루더가 딱딱거리면서 필라멘트가 나오지 않아.';
export const VFA_QUERY = 'VFA 증상이 X축과 Y축에 광범위하게 나타남.';

const extrusionCandidates: CandidateCause[] = [
  { cause: 'extrusion_path_obstruction', label: '압출 경로 막힘 가능성', matchLevel: 'strong', score: 0.84,
    evidenceFor: ['extruder_clicking', 'no_extrusion'], evidenceAgainst: [], status: 'active', sourceSupport: [] },
  { cause: 'extruder_gear_issue', label: '익스트루더 기어 문제', matchLevel: 'possible', score: 0.58,
    evidenceFor: ['no_extrusion'], evidenceAgainst: [], status: 'queued', sourceSupport: [] },
];

const vfaCandidates: CandidateCause[] = [
  { cause: 'motion_system_area', label: 'Motion System', matchLevel: 'strong', score: 0.78,
    evidenceFor: ['vfa_surface_artifact'], evidenceAgainst: [], status: 'active', sourceSupport: [] },
  { cause: 'belt_pulley_area', label: 'Belt / Pulley', matchLevel: 'possible', score: 0.62,
    evidenceFor: ['axis_surface_pattern'], evidenceAgainst: [], status: 'queued', sourceSupport: [] },
  { cause: 'speed_resonance_area', label: 'Speed-dependent resonance', matchLevel: 'possible', score: 0.55,
    evidenceFor: ['periodic_vertical_artifact'], evidenceAgainst: [], status: 'queued', sourceSupport: [] },
  { cause: 'input_shaping_area', label: 'Input shaping related behavior', matchLevel: 'low', score: 0.36,
    evidenceFor: ['vfa_surface_artifact'], evidenceAgainst: [], status: 'queued', sourceSupport: [] },
];

export interface AnalyzeContext {
  printerId?: string | null;
  printerModel?: string | null;
  previousSymptoms?: string[];
  previousEvidence?: QISResponse['evidence'];
  previousAnswers?: string[];
  previousClassification?: DiagnosticClassification | null;
  previousRetainedUserInput?: string;
  exactErrorStrings?: ErrorStringEvidence[];
}

export function extractPrinter(message: string, context: AnalyzeContext = {}): DeviceContext {
  const printer = getPrinterById(context.printerId) ?? resolvePrinter(context.printerModel) ?? extractPrinterFromText(message);
  return {
    brand: 'QIDI', printerId: printer?.id ?? null, model: printer?.canonicalName ?? null,
    firmware: null, resolution: printer ? 'resolved' : 'pending', knowledgeStatus: printer?.knowledgeStatus ?? null,
  };
}

export function normalizeSymptoms(message: string): string[] {
  const normalized = message.toLowerCase();
  const symptoms = new Set<string>();
  if (/\bvfa\b|vertical fine artifact|수직.*패턴|세로.*패턴/.test(normalized)) symptoms.add('vfa_surface_artifact');
  if (/x\s*축|x[- ]?axis/.test(normalized)) symptoms.add('x_axis_surface_artifact');
  if (/y\s*축|y[- ]?axis/.test(normalized)) symptoms.add('y_axis_surface_artifact');
  if (/반복|주기|비슷한 간격|periodic/.test(normalized) && symptoms.has('vfa_surface_artifact')) symptoms.add('periodic_vertical_artifact');
  if (/익스트루더|압출|필라멘트|extrud|filament/.test(normalized)) {
    if (/필라멘트\s*압출|extrusion/.test(normalized)) symptoms.add('extrusion_issue');
    if (/딱딱|클릭|click/.test(normalized)) symptoms.add('extruder_clicking');
    if (/안 나|나오지|출력.*안|no extrusion/.test(normalized)) symptoms.add('no_extrusion');
  }
  return [...symptoms];
}

export function classifySymptoms(symptoms: string[]): DiagnosticClassification {
  const hasVfa = symptoms.some((symptom) => ['vfa_surface_artifact', 'x_axis_surface_artifact', 'y_axis_surface_artifact', 'periodic_vertical_artifact'].includes(symptom));
  if (hasVfa) return { state: 'classified', primarySystem: 'xy_motion', secondaryCategory: 'print_quality', label: 'XY Motion · VFA' };
  const hasExtrusion = symptoms.some((symptom) => ['extrusion_issue', 'extruder_clicking', 'no_extrusion'].includes(symptom));
  if (hasExtrusion) return { state: 'classified', primarySystem: 'extrusion', secondaryCategory: null, label: 'Extrusion' };
  return { state: 'needs_clarification', primarySystem: null, secondaryCategory: null, label: '분류 확인 필요' };
}

export function generateCandidates(classification: DiagnosticClassification, symptoms: string[]): CandidateCause[] {
  if (!symptoms.length || classification.state !== 'classified') return [];
  if (classification.primarySystem === 'extrusion') return extrusionCandidates;
  if (classification.primarySystem === 'xy_motion') return vfaCandidates;
  return [];
}

export function routeDiagnosticQuestion(input: {
  deviceContext: DeviceContext;
  symptoms: string[];
  classification: DiagnosticClassification;
  candidates: CandidateCause[];
  previousAnswers?: string[];
}): DiagnosticQuestion | null {
  const { deviceContext, symptoms, classification } = input;
  if (deviceContext.resolution === 'pending') {
    return { id: 'printer-model', system: 'generic', question: '어떤 프린터를 사용하고 있나요?',
      choices: [] };
  }
  if (!symptoms.length || classification.state !== 'classified' || !classification.primarySystem) {
    return { id: 'generic-problem-area', system: 'generic', question: '문제가 가장 두드러지는 부분을 선택해주세요.', choices: [
      { label: '표면 품질 또는 반복 패턴', value: 'area_surface_pattern' },
      { label: '필라멘트 압출', value: 'area_extrusion' },
      { label: '축 이동 또는 진동', value: 'area_motion' },
      { label: '잘 모르겠습니다', value: 'area_unknown' },
    ] };
  }
  if (classification.primarySystem === 'xy_motion') {
    return { id: 'vfa-pattern-scope', system: 'xy_motion', question: '세로 패턴이 X축과 Y축 방향의 벽면 모두에서 비슷한 간격으로 나타나나요?', choices: [
      { label: '네, 양쪽 모두 비슷합니다', value: 'vfa_both_axes' },
      { label: 'X축 방향에서 더 뚜렷합니다', value: 'vfa_x_dominant' },
      { label: 'Y축 방향에서 더 뚜렷합니다', value: 'vfa_y_dominant' },
      { label: '방향을 구분하기 어렵습니다', value: 'vfa_axis_unknown' },
    ] };
  }
  if (classification.primarySystem === 'extrusion') {
    return { id: 'load-test-result', system: 'extrusion', question: '필라멘트 Load를 시도했을 때 어떤 상태인가요?', choices: [
      { label: '딱딱거리는 소리가 계속됩니다', value: 'clicking_confirmed' },
      { label: '모터만 돌고 소리는 없습니다', value: 'motor_turns_silent' },
      { label: '기어가 움직이지 않습니다', value: 'gear_not_moving' },
      { label: '잘 모르겠습니다', value: 'unknown' },
    ] };
  }
  return null;
}

function assistantCopy(device: DeviceContext, classification: DiagnosticClassification): string {
  if (device.resolution === 'pending') return '증상 신호를 유지한 채 프린터 모델을 먼저 확인하겠습니다.';
  if (classification.primarySystem === 'xy_motion') return 'VFA로 의심되는 표면 패턴을 확인했습니다. X/Y 양쪽에서 나타난다면 모션 계통과 출력 품질 범위부터 확인하겠습니다.';
  if (classification.primarySystem === 'extrusion') return '압출 계통의 문제 패턴이 감지되었습니다. 원인을 좁히기 위해 한 가지 상태를 확인하겠습니다.';
  return `QIDI ${device.model}를 사용 중인 것으로 확인했습니다. 문제 계통을 정하기 위해 증상이 가장 두드러지는 부분을 확인하겠습니다.`;
}

function attachOfficialKnowledge(response: QISResponse, includeProcedure = false): QISResponse {
  const officialSources = retrieveOfficialSources({
    printerId: response.deviceContext.printerId,
    text: response.retainedUserInput,
    symptoms: response.symptoms,
    system: response.classification.primarySystem,
    exactErrorStrings: response.exactErrorStrings,
  });
  const sourceIds = officialSources.map((source) => source.id);
  const officialProcedure = includeProcedure && response.classification.primarySystem === 'extrusion'
    ? retrieveOfficialProcedure({ printerId: response.deviceContext.printerId, sourceIds, system: response.classification.primarySystem })
    : null;
  return {
    ...response,
    officialSources,
    officialProcedure,
    candidates: response.candidates.map((candidate) => ({ ...candidate, sourceSupport: sourceIds })),
  };
}

export function analyzeDemoMessage(message: string, context: AnalyzeContext = {}): QISResponse {
  const deviceContext = extractPrinter(message, context);
  const symptoms = [...new Set([...(context.previousSymptoms ?? []), ...normalizeSymptoms(message)])];
  const classified = classifySymptoms(symptoms);
  const classification = classified.state === 'needs_clarification' && context.previousClassification?.state === 'classified'
    ? context.previousClassification
    : classified;
  const candidates = generateCandidates(classification, symptoms);
  const followUp = routeDiagnosticQuestion({ deviceContext, symptoms, classification, candidates, previousAnswers: context.previousAnswers });
  const currentEvidence = [
    ...symptoms.map((label) => ({ label, classification: 'QIS_ANALYSIS' as const })),
    ...(context.exactErrorStrings ?? []).map((item) => ({ label: item.raw, classification: 'USER_EVIDENCE' as const })),
  ];
  const evidence = [...(context.previousEvidence ?? []), ...currentEvidence].filter((item, index, all) =>
    all.findIndex((candidate) => candidate.label === item.label && candidate.classification === item.classification) === index);
  const retainedUserInput = context.previousRetainedUserInput
    ? `${context.previousRetainedUserInput}\n${message}`
    : message;
  const response: QISResponse = {
    mode: deviceContext.resolution === 'pending' ? 'conversation' : 'diagnostic',
    assistantMessage: assistantCopy(deviceContext, classification), retainedUserInput,
    deviceContext, symptoms, system: classification.primarySystem, classification, candidates, followUp,
    evidence,
    exactErrorStrings: context.exactErrorStrings ?? [],
    officialSources: [], officialProcedure: null,
    uiTransition: deviceContext.resolution === 'pending' ? 'none' : 'activate_diagnosis',
  };
  return validateOfficialClaims(attachOfficialKnowledge(response));
}

export function reevaluateDiagnosis(current: QISResponse): QISResponse {
  const refreshed = analyzeDemoMessage(current.retainedUserInput, {
    printerId: current.deviceContext.printerId, previousSymptoms: current.symptoms,
    previousEvidence: current.evidence, previousClassification: current.classification,
    exactErrorStrings: current.exactErrorStrings,
  });
  return validateOfficialClaims({
    ...refreshed,
    mode: current.mode,
    evidence: current.evidence,
    exactErrorStrings: current.exactErrorStrings,
    followUp: current.followUp,
    officialProcedure: current.officialProcedure,
    assistantMessage: current.assistantMessage,
    uiTransition: 'none',
  });
}

export function applyExactErrorEvidence(current: QISResponse, raw: string): QISResponse {
  const exact = raw.trim();
  if (!exact) return current;
  const item: ErrorStringEvidence = { type: 'error_string', raw: exact, normalized: exact, classification: 'USER_EVIDENCE' };
  const exactErrorStrings = current.exactErrorStrings.some((entry) => entry.raw === exact)
    ? current.exactErrorStrings
    : [...current.exactErrorStrings, item];
  return validateOfficialClaims(attachOfficialKnowledge({
    ...current,
    exactErrorStrings,
    evidence: current.evidence.some((entry) => entry.label === exact)
      ? current.evidence
      : [...current.evidence, { label: exact, classification: 'USER_EVIDENCE' }],
  }));
}

function nextVfaQuestion(): DiagnosticQuestion {
  return { id: 'vfa-speed-dependence', system: 'xy_motion', question: '출력 속도를 낮췄을 때도 같은 간격의 패턴이 나타나나요?', choices: [
    { label: '속도를 낮추면 줄어듭니다', value: 'vfa_reduces_with_speed' },
    { label: '속도와 관계없이 비슷합니다', value: 'vfa_same_at_low_speed' },
    { label: '아직 비교하지 않았습니다', value: 'vfa_speed_untested' },
  ] };
}

export function applyDemoAnswer(current: QISResponse, answer: string): QISResponse {
  if (current.followUp?.system === 'generic' && current.followUp.id === 'generic-problem-area') {
    const signal = answer === 'area_extrusion' ? '필라멘트 압출' : answer === 'area_motion' ? '축 이동 진동' : answer === 'area_surface_pattern' ? 'VFA 표면 반복 패턴' : '';
    return analyzeDemoMessage(signal, {
      printerId: current.deviceContext.printerId, previousSymptoms: current.symptoms,
      previousEvidence: current.evidence, previousClassification: current.classification,
      previousRetainedUserInput: current.retainedUserInput, exactErrorStrings: current.exactErrorStrings,
    });
  }
  if (current.followUp?.system === 'xy_motion') {
    const candidates = current.candidates.map((candidate, index) => ({ ...candidate,
      score: index === 0 ? Math.min(candidate.score + 0.08, 0.95) : candidate.score,
      evidenceFor: index === 0 ? [...new Set([...candidate.evidenceFor, answer])] : candidate.evidenceFor }));
    return validateOfficialClaims(attachOfficialKnowledge({ ...current, mode: 'diagnostic',
      assistantMessage: current.followUp.id === 'vfa-pattern-scope'
        ? '축 방향 정보를 반영했습니다. 패턴이 속도 변화에 따라 달라지는지 확인하면 가능한 영역을 더 좁힐 수 있습니다.'
        : 'VFA 관련 관찰 결과를 반영했습니다. 아직 검증된 QIDI 공식 Source가 없어 정비 절차는 생성하지 않습니다.',
      candidates, followUp: current.followUp.id === 'vfa-pattern-scope' ? nextVfaQuestion() : null,
      evidence: [...current.evidence, { label: answer, classification: 'QIS_ANALYSIS' }], uiTransition: 'none' }));
  }
  const confirmed = answer === 'clicking_confirmed';
  const candidates = current.candidates.map((candidate, index) => ({ ...candidate,
    matchLevel: (index === 0 && confirmed ? 'strong' : candidate.matchLevel) as typeof candidate.matchLevel,
    score: index === 0 && confirmed ? 0.91 : candidate.score,
    evidenceFor: index === 0 && confirmed ? [...new Set([...candidate.evidenceFor, 'clicking_confirmed'])] : candidate.evidenceFor }));
  const enriched = attachOfficialKnowledge({ ...current, mode: 'diagnostic',
    assistantMessage: '현재 관찰된 증상은 압출 경로의 기계적 저항 가능성과 일치합니다.',
    candidates, followUp: null, evidence: [...current.evidence, { label: answer, classification: 'QIS_ANALYSIS' }], uiTransition: 'none' }, true);
  const canRepair = Boolean(enriched.officialProcedure);
  return validateOfficialClaims({
    ...enriched,
    mode: canRepair ? 'repair' : 'diagnostic',
    assistantMessage: canRepair
      ? `${enriched.officialProcedure?.documentTitle}의 실제 QIDI Wiki 절차를 확인했습니다. 원문 단계와 이미지를 그대로 구분해 안내합니다.`
      : '증상은 압출 경로의 저항 가능성과 일치하지만 검증 가능한 공식 절차를 찾지 못해 진단 상태를 유지합니다.',
    uiTransition: canRepair ? 'open_repair' : 'none',
  });
}
