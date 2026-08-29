import { describe, expect, test } from 'vitest';
import { analyzeDemoMessage, VFA_QUERY } from '../../lib/qis/demo-engine';
import { getInvalidStateReasons, validateDiagnosticState } from '../../lib/qis/contracts';

describe('QIS V1.1 diagnostic regression suite', () => {
  test('QIS-DIAG-001: VFA on Q2 routes only to XY motion or print quality', () => {
    const result = analyzeDemoMessage(VFA_QUERY, { printerModel: 'Q2' });
    expect(result.symptoms).toContain('vfa_surface_artifact');
    expect(result.system).toBe('xy_motion');
    expect(result.classification.secondaryCategory).toBe('print_quality');
    expect(result.followUp?.system).toBe('xy_motion');
    expect(result.followUp?.question).not.toMatch(/필라멘트|Load/i);
    expect(result.candidates.every((candidate) => !candidate.cause.includes('extrusion'))).toBe(true);
  });

  test('QIS-DIAG-002: clicking plus no extrusion routes to extrusion', () => {
    const result = analyzeDemoMessage('Q2에서 필라멘트가 안 나오고 딱딱거려');
    expect(result.system).toBe('extrusion');
    expect(result.symptoms).toEqual(expect.arrayContaining(['extruder_clicking', 'no_extrusion']));
    expect(result.followUp?.system).toBe('extrusion');
    expect(result.followUp?.question).toMatch(/필라멘트 Load/);
  });

  test('QIS-DIAG-003: ambiguous issue uses generic clarification', () => {
    const result = analyzeDemoMessage('출력이 이상해', { printerModel: 'Q2' });
    expect(result.classification.state).toBe('needs_clarification');
    expect(result.system).toBeNull();
    expect(result.followUp?.system).toBe('generic');
    expect(result.candidates).toHaveLength(0);
  });

  test('QIS-DIAG-004: unknown printer keeps clear symptom context', () => {
    const result = analyzeDemoMessage(VFA_QUERY);
    expect(result.deviceContext.resolution).toBe('pending');
    expect(result.symptoms).toContain('vfa_surface_artifact');
    expect(result.classification.primarySystem).toBe('xy_motion');
    expect(result.followUp?.id).toBe('printer-model');
    expect(result.followUp?.system).toBe('generic');
  });

  test('QIS-DIAG-005: verified sources still do not imply an official procedure', () => {
    const result = analyzeDemoMessage('Q2에서 필라멘트가 안 나오고 딱딱거려');
    expect(result.officialSources.length).toBeGreaterThan(0);
    expect(result.officialSources.every((source) => source.printerId === 'q2')).toBe(true);
    expect(result.officialProcedure).toBeNull();
  });

  test('invalid pending classification cannot retain an extrusion question', () => {
    const extrusion = analyzeDemoMessage('Q2에서 필라멘트가 안 나오고 딱딱거려');
    const invalid = {
      ...extrusion,
      deviceContext: { ...extrusion.deviceContext, model: null, resolution: 'pending' as const },
      classification: { ...extrusion.classification, state: 'pending' as const, primarySystem: null },
      system: null,
    };
    expect(getInvalidStateReasons(invalid)).toEqual(expect.arrayContaining([
      'subsystem_question_before_printer_resolution', 'subsystem_question_before_classification',
    ]));
    expect(validateDiagnosticState(invalid).followUp?.system).toBe('generic');
  });
});
