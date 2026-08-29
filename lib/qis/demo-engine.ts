import { QISResponse, validateOfficialClaims } from './contracts';

export const DEMO_QUERY = 'Q2에서 익스트루더가 딱딱거리면서 필라멘트가 나오지 않아.';
const baseCandidates: QISResponse['candidates'] = [
  { cause: 'extrusion_path_obstruction', label: '압출 경로 막힘 가능성', matchLevel: 'strong', score: 0.84,
    evidenceFor: ['extruder_clicking', 'no_extrusion'], evidenceAgainst: [], status: 'active', sourceSupport: [] },
  { cause: 'extruder_gear_issue', label: '익스트루더 기어 문제', matchLevel: 'possible', score: 0.58,
    evidenceFor: ['no_extrusion'], evidenceAgainst: [], status: 'queued', sourceSupport: [] },
];

export function analyzeDemoMessage(message: string): QISResponse {
  const normalized = message.toLowerCase();
  const q2Detected = /\bq2\b|큐투/.test(normalized);
  const extrusionDetected = /익스트루더|압출|필라멘트|extrud|filament/.test(normalized);
  const clickingDetected = /딱딱|클릭|click/.test(normalized);
  const noExtrusionDetected = /안 나|나오지|출력.*안|no extrusion/.test(normalized);
  const symptoms = [...(clickingDetected ? ['extruder_clicking'] : []), ...(noExtrusionDetected ? ['no_extrusion'] : [])];

  if (!q2Detected) {
    return validateOfficialClaims({
      mode: 'conversation', assistantMessage: '문제를 확인하기 전에 사용 중인 프린터 모델을 알려주세요. QIS V1은 Q2 지원 데이터를 우선 제공합니다.',
      deviceContext: { brand: 'QIDI', model: null, firmware: null }, symptoms, system: extrusionDetected ? 'extrusion' : null,
      candidates: [], followUp: { id: 'printer-model', question: '어떤 프린터를 사용하고 있나요?',
        choices: ['Q2', 'Plus4', 'Max4', 'X-Max3', '기타'].map((label) => ({ label, value: label.toLowerCase() })) },
      evidence: symptoms.map((label) => ({ label, classification: 'AI_ANALYSIS' as const })), officialSources: [], uiTransition: 'none',
    });
  }

  return validateOfficialClaims({
    mode: 'diagnostic',
    assistantMessage: extrusionDetected ? '압출 계통의 문제 패턴이 감지되었습니다. 원인을 좁히기 위해 한 가지 상태를 확인하겠습니다.' : 'Q2 문제로 확인했습니다. 증상을 조금 더 구체적으로 설명해주세요.',
    deviceContext: { brand: 'QIDI', model: 'Q2', firmware: null }, symptoms: symptoms.length ? symptoms : ['unclassified'],
    system: extrusionDetected ? 'extrusion' : null, candidates: extrusionDetected ? baseCandidates : [],
    followUp: { id: 'load-test-result', question: '필라멘트 Load를 시도했을 때 어떤 상태인가요?', choices: [
      { label: '딱딱거리는 소리가 계속됩니다', value: 'clicking_confirmed' },
      { label: '모터만 돌고 소리는 없습니다', value: 'motor_turns_silent' },
      { label: '기어가 움직이지 않습니다', value: 'gear_not_moving' },
      { label: '잘 모르겠습니다', value: 'unknown' },
    ] },
    evidence: symptoms.map((label) => ({ label, classification: 'AI_ANALYSIS' as const })), officialSources: [], uiTransition: 'activate_diagnosis',
  });
}

export function applyDemoAnswer(current: QISResponse, answer: string): QISResponse {
  const confirmed = answer === 'clicking_confirmed';
  const candidates = current.candidates.map((candidate, index) => ({ ...candidate,
    matchLevel: (index === 0 && confirmed ? 'strong' : candidate.matchLevel) as typeof candidate.matchLevel,
    score: index === 0 && confirmed ? 0.91 : candidate.score,
    evidenceFor: index === 0 && confirmed ? [...new Set([...candidate.evidenceFor, 'clicking_confirmed'])] : candidate.evidenceFor }));
  return validateOfficialClaims({ ...current, mode: 'repair',
    assistantMessage: '현재 관찰된 증상은 압출 경로의 기계적 저항 가능성과 일치합니다. 아래 화면은 UI 검증용 데모이며 실제 정비 지침이 아닙니다.',
    candidates, followUp: null, evidence: [...current.evidence, { label: answer, classification: 'AI_ANALYSIS' }], uiTransition: 'open_repair' });
}
