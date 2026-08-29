import { describe, expect, test } from 'vitest';
import { analyzeDemoMessage, applyDemoAnswer, applyExactErrorEvidence, VFA_QUERY } from '../../lib/qis/demo-engine';
import { appendSnapshotToTimeline } from '../../lib/qis/history';
import { rankRetrievalHits } from '../../lib/retrieval/hybrid';
import {
  createEmptySessionState, resolveHistoryIndex, restoreSnapshotState, resumeSession, showHome,
  type DiagnosticSnapshot, type ImageAttachment, type SessionViewState,
} from '../../lib/qis/session-state';

function snapshot(label: string, branchId = 'branch-main', attachments: ImageAttachment[] = []): DiagnosticSnapshot {
  return {
    localId: label, persistedId: null, branchId, parentLocalId: null, createdAt: '2026-08-29T00:00:00Z',
    messages: [{ id: label, role: 'user', content: label, attachmentIds: attachments.map((item) => item.id) }],
    attachments, response: analyzeDemoMessage(`Q2 ${label} 필라멘트가 나오지 않음`), procedureStep: 0, attempts: 0,
    answeredQuestions: [label], exactErrorStrings: [], kind: label,
  };
}

describe('QIS Phase 4B real Wiki and interaction regressions', () => {
  test('QIS-WIKI-001: Q2 clog resolves to an actual official procedure with a real image', () => {
    const initial = analyzeDemoMessage('익스트루더에서 딱딱 소리가 나며 필라멘트 로드가 되지 않음', { printerId: 'q2' });
    expect(initial.officialSources.some((source) => source.title === 'Q2 Filament Clogging')).toBe(true);
    const repaired = applyDemoAnswer(initial, 'clicking_confirmed');
    expect(repaired.mode).toBe('repair');
    expect(repaired.officialProcedure?.sourceType).toBe('OFFICIAL_QIDI');
    expect(repaired.officialProcedure?.documentTitle).toBe('Q2 Filament Clogging');
    expect(repaired.officialProcedure?.steps[0].body).toBe('Remove the extruder.');
    expect(repaired.officialProcedure?.steps[0].imageUrl).toMatch(/^https:\/\/wiki\.qidi3d\.com\//);
    expect(repaired.officialProcedure?.sourceUrl).toBe('https://wiki.qidi3d.com/en/Q2/clog');
  });

  test('QIS-WIKI-002: no verified procedure never enters Repair Mode', () => {
    const initial = analyzeDemoMessage('익스트루더가 딱딱거리며 필라멘트가 나오지 않음', { printerId: 'x-smart3' });
    const result = applyDemoAnswer(initial, 'clicking_confirmed');
    expect(result.officialProcedure).toBeNull();
    expect(result.mode).toBe('diagnostic');
  });

  test('QIS-NAV-001: A → B → C then Back restores B', () => {
    const history = [snapshot('A'), snapshot('B'), snapshot('C')];
    expect(restoreSnapshotState(history[1]).messages[0].content).toBe('B');
  });

  test('QIS-NAV-002: Back then Forward restores original C', () => {
    const history = [snapshot('A'), snapshot('B'), snapshot('C')];
    const backIndex = 1;
    expect(restoreSnapshotState(history[backIndex + 1]).messages[0].content).toBe('C');
  });

  test('QIS-NAV-003: a different answer after Back creates a branch and preserves future', () => {
    const history = [snapshot('A'), snapshot('B'), snapshot('C')];
    const result = appendSnapshotToTimeline(history, 1, snapshot('B2', 'branch-new'));
    expect(result.branched).toBe(true);
    expect(result.active.at(-1)?.branchId).toBe('branch-new');
    expect(result.archivedFuture.map((item) => item.localId)).toEqual(['C']);
  });

  test('QIS-NAV-004: missing persisted cursor restores the latest valid snapshot, never the oldest', () => {
    const history = [snapshot('A'), snapshot('B'), snapshot('C')];
    expect(resolveHistoryIndex(history, 'missing-id')).toBe(2);
  });

  test('QIS-RESET-001: Refresh produces idle empty state with a new session', () => {
    const reset = createEmptySessionState('session-new');
    expect(reset.sessionId).toBe('session-new');
    expect(reset.response).toBeNull();
    expect(reset.messages).toEqual([]);
    expect(reset.attachments).toEqual([]);
    expect(reset.exactErrorStrings).toEqual([]);
    expect(reset.view).toBe('landing');
  });

  test('QIS-HOME-001: Home keeps diagnosis and Resume restores workspace', () => {
    const current: SessionViewState = {
      ...createEmptySessionState('session-current'), view: 'workspace',
      response: analyzeDemoMessage('Q2 필라멘트가 안 나오고 딱딱거림'),
      messages: [{ id: '1', role: 'user', content: '증상', attachmentIds: [] }],
    };
    const home = showHome(current);
    expect(home.view).toBe('landing');
    expect(home.response).toBe(current.response);
    expect(resumeSession(home).view).toBe('workspace');
  });

  test('QIS-ATTACH-001: Back restores the attached image', () => {
    const attachment: ImageAttachment = { id: 'image-1', type: 'image', name: 'q2.webp', mimeType: 'image/webp', previewUrl: 'data:image/webp;base64,AA==', storageRef: 'session://s/attachments/image-1' };
    const attached = snapshot('attached', 'branch-main', [attachment]);
    const later = snapshot('diagnostic-step');
    const history = [attached, later];
    expect(restoreSnapshotState(history[0]).attachments).toEqual([attachment]);
    expect(restoreSnapshotState(history[0]).messages[0].attachmentIds).toEqual(['image-1']);
  });

  test('QIS-ERROR-001: exact error is retained verbatim and exact retrieval ranks first', () => {
    const current = analyzeDemoMessage('Q2에서 출력 오류가 발생함');
    const withError = applyExactErrorEvidence(current, 'MCU shutdown');
    expect(withError.exactErrorStrings[0]).toEqual({ type: 'error_string', raw: 'MCU shutdown', normalized: 'MCU shutdown', classification: 'USER_EVIDENCE' });
    const hits = rankRetrievalHits({ text: '오류', printerModel: 'Q2', exactError: 'MCU shutdown' }, [
      { id: 'fallback', documentId: 'd1', sectionId: 's1', printerModel: 'Q2', content: 'generic error', sourceUrl: 'https://wiki.qidi3d.com/en/Q2/a' },
      { id: 'exact', documentId: 'd2', sectionId: 's2', printerModel: 'Q2', content: 'MCU shutdown', sourceUrl: 'https://wiki.qidi3d.com/en/Q2/b' },
    ]);
    expect(hits[0].id).toBe('exact');
    expect(hits[0].exactMatch).toBe(true);
  });

  test('QIS-DIAG-001: VFA on Q2 never asks an extrusion question', () => {
    const result = analyzeDemoMessage(VFA_QUERY, { printerId: 'q2' });
    expect(result.followUp?.system).toBe('xy_motion');
    expect(result.followUp?.question).not.toMatch(/필라멘트|Load|Extrusion/i);
  });

  test('QIS-CONTEXT-001: resolved X-Max 4 retains context and advances a typed extrusion answer', () => {
    const resolved = analyzeDemoMessage('출력 상태를 확인하고 싶음', { printerId: 'x-max4' });
    const followUp = analyzeDemoMessage('필라멘트 압출', {
      printerId: resolved.deviceContext.printerId,
      previousSymptoms: resolved.symptoms,
      previousEvidence: [{ label: '기존 관찰', classification: 'USER_EVIDENCE' }],
      previousClassification: resolved.classification,
      previousRetainedUserInput: resolved.retainedUserInput,
    });
    expect(followUp.deviceContext.printerId).toBe('x-max4');
    expect(followUp.deviceContext.resolution).toBe('resolved');
    expect(followUp.classification.primarySystem).toBe('extrusion');
    expect(followUp.followUp?.id).toBe('load-test-result');
    expect(followUp.followUp?.id).not.toBe('printer-model');
    expect(followUp.evidence).toContainEqual({ label: '기존 관찰', classification: 'USER_EVIDENCE' });
  });
});
