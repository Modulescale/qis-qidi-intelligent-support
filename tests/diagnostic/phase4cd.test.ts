import { describe, expect, test, vi } from 'vitest';
import { analyzeWithAgent } from '../../lib/qis/agent';
import { OpenAIReasoningProvider, ProviderError, type InterpretationResult, type ReasoningProvider, type ReasoningResult } from '../../lib/providers';
import type { StructuredAnswer } from '../../lib/qis/contracts';

const bedInterpretation: InterpretationResult = {
  observations: [{ concept: 'uneven first-layer adhesion', evidenceType: 'adhesion_behavior', systemHints: ['first_layer', 'bed_z'], supportingText: '한쪽 영역의 안착 불균형', source: 'QIS_ANALYSIS' }],
  knowledgeQuery: 'Q2 first layer adhesion build plate leveling height',
};

function reasoning(overrides: Partial<ReasoningResult> = {}): ReasoningResult {
  return {
    assistantMessage: '첫 레이어 안착과 베드 높이 관련 가능성을 비교하고 있습니다.',
    primarySystem: 'first_layer', secondarySystem: 'bed_z', classificationLabel: 'First Layer · Bed / Z',
    hypotheses: [{ id: 'z-distance', label: '노즐과 베드 간격 관련 가능성', system: 'bed_z', evidenceFor: ['한쪽 영역 안착 불균형'], evidenceAgainst: [], missingEvidence: ['레벨링 완료 여부', '문제 영역 범위'], officialSourceSupport: [], matchLevel: 'possible' }],
    evidenceUpdates: [{ label: 'uneven first-layer adhesion', classification: 'QIS_ANALYSIS' }],
    nextQuestion: { purpose: 'differentiate_hypotheses', targets: ['z-distance'], question: '레벨링은 완료되지만 특정 영역에서만 첫 레이어가 뜨나요?', choices: [
      { label: '특정 영역만 뜹니다', value: 'regional_lift', evidenceType: 'adhesion_behavior', evidenceValue: 'regional_first_layer_lift' },
      { label: '전체 영역에서 뜹니다', value: 'whole_bed_lift', evidenceType: 'adhesion_behavior', evidenceValue: 'whole_bed_first_layer_lift' },
    ] },
    procedureDecision: { eligible: false, reason: '추가 Evidence가 필요합니다.', sourceDocumentId: null },
    ...overrides,
  };
}

class FixedProvider implements ReasoningProvider {
  readonly name = 'test-semantic-provider'; readonly model = 'test-model'; calls: string[] = [];
  constructor(private readonly interpretation: InterpretationResult, private readonly result: ReasoningResult) {}
  async interpret() { this.calls.push('interpret'); return this.interpretation; }
  async reason(input: unknown) { this.calls.push(`reason:${JSON.stringify(input)}`); return this.result; }
}

describe('QIS Phase 4C–4D intelligent support brain', () => {
  test('QIS-REASON-001 / QIS-NOVEL-001: an unseen natural-language report becomes a semantic observation and targeted question', async () => {
    const provider = new FixedProvider(bedInterpretation, reasoning());
    const result = await analyzeWithAgent({ message: '첫 장의 가장자리 일부가 판에서 살짝 들리고 높이도 균일하지 않은 듯합니다.', forcedPrinterId: 'q2' }, provider);
    expect(result.userReports?.[0].text).toContain('가장자리 일부');
    expect(result.interpretedObservations?.[0].systemHints).toEqual(expect.arrayContaining(['first_layer', 'bed_z']));
    expect(result.followUp?.purpose).toBe('differentiate_hypotheses');
    expect(result.followUp?.question).not.toMatch(/필라멘트 Load|VFA/i);
    expect(result.candidates[0].source).toBe('QIS_ANALYSIS');
  });

  test('QIS-REASON-002 / QIS-BED-001: Q2 knowledge is retrieved before hypothesis finalization', async () => {
    const provider = new FixedProvider(bedInterpretation, reasoning());
    const result = await analyzeWithAgent({ message: '출력물 안착이 한쪽에서 불안정하지만 레벨링은 끝납니다.', forcedPrinterId: 'q2' }, provider);
    expect(provider.calls[0]).toBe('interpret');
    expect(provider.calls[1]).toContain('verifiedQidiKnowledge');
    expect(provider.calls[1]).toContain('Q2 Introduction');
    expect(result.officialSources.some((source) => source.printerId === 'q2')).toBe(true);
    expect(result.reasoningMetadata?.knowledgeRetrievedBeforeReasoning).toBe(true);
    expect(result.mode).toBe('diagnostic');
    expect(result.officialProcedure).toBeNull();
  });

  test('QIS-REASON-003: a structured answer is retained as deterministic evidence and changes the hypothesis set', async () => {
    const first = await analyzeWithAgent({ message: '첫 레이어가 일부 영역에서 뜹니다.', forcedPrinterId: 'q2' }, new FixedProvider(bedInterpretation, reasoning()));
    const answer: StructuredAnswer = { questionId: first.followUp!.id, value: 'regional_lift', label: '특정 영역만 뜹니다', evidenceUpdate: { type: 'adhesion_behavior', value: 'regional_first_layer_lift', classification: 'USER_EVIDENCE' } };
    const revised = reasoning({ hypotheses: [{ id: 'localized-bed-geometry', label: '국부 베드 높이 차이 가능성', system: 'bed_z', evidenceFor: ['regional_first_layer_lift'], evidenceAgainst: [], missingEvidence: ['문제 위치'], officialSourceSupport: [], matchLevel: 'strong' }] });
    const second = await analyzeWithAgent({ message: answer.label, current: first, answer }, new FixedProvider(bedInterpretation, revised));
    expect(second.structuredAnswers).toContainEqual(answer);
    expect(second.evidence).toContainEqual({ label: 'regional_first_layer_lift', classification: 'USER_EVIDENCE' });
    expect(second.candidates[0].cause).toBe('localized-bed-geometry');
  });

  test('QIS-VFA-001: production reasoning keeps VFA away from extrusion questions', async () => {
    const interpretation: InterpretationResult = { observations: [{ concept: 'periodic vertical surface artifact', evidenceType: 'visual_artifact', systemHints: ['xy_motion', 'print_quality'], supportingText: '일정 간격 세로 줄무늬', source: 'QIS_ANALYSIS' }], knowledgeQuery: 'Q2 periodic vertical artifact belt motion' };
    const result = await analyzeWithAgent({ message: '옆면에 일정 간격 세로 줄무늬가 반복됩니다.', forcedPrinterId: 'q2' }, new FixedProvider(interpretation, reasoning({ primarySystem: 'xy_motion', secondarySystem: 'print_quality', classificationLabel: 'XY Motion · Print Quality', nextQuestion: { purpose: 'differentiate_motion_hypotheses', targets: ['belt'], question: '속도를 낮추면 줄무늬 간격이나 강도가 달라지나요?', choices: [] } })));
    expect(result.system).toBe('xy_motion');
    expect(result.followUp?.question).not.toMatch(/필라멘트|압출|Load/i);
  });

  test('QIS-EXTRUSION-001: production reasoning uses extrusion/hotend knowledge without XY routing', async () => {
    const interpretation: InterpretationResult = { observations: [{ concept: 'clicking with absent extrusion', evidenceType: 'extrusion_behavior', systemHints: ['extrusion', 'hotend'], supportingText: '딱딱 소리와 미출력', source: 'QIS_ANALYSIS' }], knowledgeQuery: 'Q2 extruder clicking no filament clog hotend' };
    const result = await analyzeWithAgent({ message: '익스트루더에서 딱딱 소리가 나고 필라멘트가 나오지 않습니다.', forcedPrinterId: 'q2' }, new FixedProvider(interpretation, reasoning({ primarySystem: 'extrusion', secondarySystem: 'hotend', classificationLabel: 'Extrusion · Hot End', nextQuestion: { purpose: 'confirm_extrusion_behavior', targets: ['clog'], question: '필라멘트 Load 중 기어가 회전하면서 클릭음이 반복되나요?', choices: [] } })));
    expect(result.system).toBe('extrusion');
    expect(result.officialSources.some((source) => source.title === 'Q2 Filament Clogging')).toBe(true);
    expect(result.followUp?.question).not.toMatch(/X축|Y축|벨트/i);
  });

  test('QIS-WIKI-001: production agent opens Repair Mode only for a supported verified Q2 procedure', async () => {
    const interpretation: InterpretationResult = { observations: [{ concept: 'clicking with absent extrusion', evidenceType: 'extrusion_behavior', systemHints: ['extrusion', 'hotend'], supportingText: '딱딱 소리와 미출력', source: 'QIS_ANALYSIS' }], knowledgeQuery: 'Q2 filament clog extruder clicking no extrusion' };
    const sourceId = '8b03bf500b4298bd4708';
    const eligible = reasoning({
      primarySystem: 'extrusion', secondarySystem: 'hotend', classificationLabel: 'Extrusion · Hot End', nextQuestion: null,
      hypotheses: [{ id: 'clog', label: '압출 경로 막힘 가능성', system: 'extrusion', evidenceFor: ['딱딱 소리', '미출력'], evidenceAgainst: [], missingEvidence: [], officialSourceSupport: [sourceId], matchLevel: 'strong' }],
      procedureDecision: { eligible: true, reason: '증상과 공식 막힘 문서가 일치합니다.', sourceDocumentId: sourceId },
    });
    const result = await analyzeWithAgent({ message: '딱딱 소리가 반복되고 필라멘트가 전혀 나오지 않습니다.', forcedPrinterId: 'q2' }, new FixedProvider(interpretation, eligible));
    expect(result.mode).toBe('repair');
    expect(result.officialProcedure?.documentTitle).toBe('Q2 Filament Clogging');
    expect(result.officialProcedure?.steps[0].body).toBe('Remove the extruder.');
    expect(result.procedureEligibility?.eligible).toBe(true);
  });

  test('QIS-WIKI-002: model eligibility cannot bypass missing exact-printer source support', async () => {
    const sourceId = '8b03bf500b4298bd4708';
    const unsupported = reasoning({
      primarySystem: 'extrusion', secondarySystem: 'hotend',
      hypotheses: [{ id: 'clog', label: '막힘 가능성', system: 'extrusion', evidenceFor: [], evidenceAgainst: [], missingEvidence: [], officialSourceSupport: [sourceId], matchLevel: 'strong' }],
      procedureDecision: { eligible: true, reason: 'model requested', sourceDocumentId: sourceId },
    });
    const result = await analyzeWithAgent({ message: '필라멘트가 나오지 않습니다.', forcedPrinterId: 'x-smart3' }, new FixedProvider({ ...bedInterpretation, knowledgeQuery: 'filament clog' }, unsupported));
    expect(result.mode).toBe('diagnostic');
    expect(result.officialProcedure).toBeNull();
  });

  test('QIS-ERROR-001: exact error remains verbatim in deterministic context passed to reasoning', async () => {
    const provider = new FixedProvider(bedInterpretation, reasoning());
    const exact = { type: 'error_string' as const, raw: 'Heater extruder not heating', normalized: 'Heater extruder not heating', classification: 'USER_EVIDENCE' as const };
    const result = await analyzeWithAgent({ message: '오류가 표시됩니다.', forcedPrinterId: 'q2', exactErrorStrings: [exact] }, provider);
    expect(result.exactErrorStrings[0].raw).toBe('Heater extruder not heating');
    expect(provider.calls[1]).toContain('Heater extruder not heating');
  });

  test('QIS-UNKNOWN-001: unknown input does not receive the legacy fixed four-choice loop', async () => {
    const unknown: InterpretationResult = { observations: [{ concept: 'unresolved printer behavior', evidenceType: 'user_report', systemHints: ['other'], supportingText: '증상 단서 부족', source: 'QIS_ANALYSIS' }], knowledgeQuery: 'Q2 unresolved printer behavior' };
    const result = await analyzeWithAgent({ message: '뭔가 평소와 다릅니다.', forcedPrinterId: 'q2' }, new FixedProvider(unknown, reasoning({ primarySystem: null, secondarySystem: null, classificationLabel: '추가 관찰 필요', hypotheses: [], nextQuestion: { purpose: 'collect_observable_behavior', targets: [], question: '화면, 소리, 움직임, 출력물 중 가장 먼저 달라진 현상을 자유롭게 설명해주세요.', choices: [] } })));
    expect(result.followUp?.id).not.toBe('generic-problem-area');
    expect(result.followUp?.question).not.toMatch(/표면 품질 또는 반복 패턴/);
  });

  test('QIS-AI-001: OpenAI provider path accepts schema-valid structured Responses output', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ output_text: JSON.stringify(bedInterpretation) }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ output_text: JSON.stringify(reasoning()) }), { status: 200 }));
    const provider = new OpenAIReasoningProvider('server-secret', 'gpt-5.4-mini', fetchMock as typeof fetch);
    expect((await provider.interpret({ message: 'novel' })).knowledgeQuery).toContain('first layer');
    expect((await provider.reason({ knowledge: [] })).hypotheses).toHaveLength(1);
    const request = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(request.text.format.type).toBe('json_schema');
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe('Bearer server-secret');
  });

  test('QIS-AI-002 / QIS-WIKI-002: provider failure preserves state and never fabricates a procedure', async () => {
    const provider: ReasoningProvider = { name: 'failing', model: 'none', interpret: async () => { throw new ProviderError('timeout', 'timeout'); }, reason: async () => { throw new Error('unreachable'); } };
    const result = await analyzeWithAgent({ message: '처음 보는 증상입니다.', forcedPrinterId: 'q2' }, provider);
    expect(result.userReports?.[0].text).toBe('처음 보는 증상입니다.');
    expect(result.reasoningMetadata?.failureCode).toBe('timeout');
    expect(result.officialProcedure).toBeNull();
    expect(result.mode).toBe('diagnostic');
    expect(result.assistantMessage).toMatch(/완료하지 못했습니다/);
  });
});
