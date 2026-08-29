import { describe, expect, test } from 'vitest';
import { analyzeDemoMessage, reevaluateDiagnosis, VFA_QUERY } from '../../lib/qis/demo-engine';
import { resolvePrinter, searchPrinters } from '../../lib/printers/registry';
import { retrieveOfficialSources } from '../../lib/knowledge/qidi-index';
import { appendSnapshotToTimeline } from '../../lib/qis/history';

describe('QIS Phase 3 printer registry and Wiki retrieval', () => {
  test('max search returns X-Max 4 and X-Max3', () => {
    expect(searchPrinters('max').map((printer) => printer.id)).toEqual(expect.arrayContaining(['x-max4', 'x-max3']));
  });

  test('Q1 resolves to Q1 Pro', () => {
    expect(resolvePrinter('Q1')?.id).toBe('q1-pro');
  });

  test('plus search keeps X-Plus4, Plus4 and X-Plus3 distinct', () => {
    const ids = searchPrinters('plus').map((printer) => printer.id);
    expect(ids).toEqual(expect.arrayContaining(['x-plus4', 'plus4', 'x-plus3']));
    expect(resolvePrinter('Plus4')?.id).toBe('plus4');
    expect(resolvePrinter('X-Plus4')?.id).toBe('x-plus4');
  });

  test('retrieval enforces the exact printer boundary', () => {
    const sources = retrieveOfficialSources({ printerId: 'x-max3', text: 'hotend clog filament', symptoms: ['no_extrusion'], system: 'extrusion' });
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((source) => source.printerId === 'x-max3')).toBe(true);
    expect(sources.every((source) => source.url.includes('/X-Max3/'))).toBe(true);
  });

  test('VFA remains XY Motion after Wiki connection', () => {
    const result = analyzeDemoMessage(VFA_QUERY, { printerId: 'q2' });
    expect(result.system).toBe('xy_motion');
    expect(result.followUp?.system).toBe('xy_motion');
    expect(result.officialSources.every((source) => source.printerId === 'q2')).toBe(true);
    expect(result.followUp?.question).not.toMatch(/필라멘트|Load/i);
  });

  test('re-evaluation preserves current evidence and answers', () => {
    const current = analyzeDemoMessage('Q2에서 필라멘트가 안 나오고 딱딱거려');
    const withEvidence = { ...current, evidence: [...current.evidence, { label: 'user_confirmed', classification: 'QIS_ANALYSIS' as const }] };
    const refreshed = reevaluateDiagnosis(withEvidence);
    expect(refreshed.evidence).toEqual(withEvidence.evidence);
    expect(refreshed.deviceContext.printerId).toBe('q2');
  });

  test('new input after Back creates a branch and archives the old future', () => {
    const result = appendSnapshotToTimeline(['A', 'B', 'C', 'D'], 2, 'D2');
    expect(result.active).toEqual(['A', 'B', 'C', 'D2']);
    expect(result.archivedFuture).toEqual(['D']);
    expect(result.branched).toBe(true);
  });
});
