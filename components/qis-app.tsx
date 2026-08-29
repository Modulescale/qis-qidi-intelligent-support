'use client';

import Image from 'next/image';
import { FormEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isQISResponse, type ErrorStringEvidence, type OfficialProcedure, type QISMode, type QISResponse, type StructuredAnswer } from '@/lib/qis/contracts';
import { applyExactErrorEvidence } from '@/lib/qis/evidence';
import { knowledgeStatusLabel, searchPrinters } from '@/lib/printers/registry';
import { appendSnapshotToTimeline } from '@/lib/qis/history';
import {
  createEmptySessionState, resolveHistoryIndex, restoreSnapshotState,
  type DiagnosticSnapshot, type ImageAttachment, type QISMessage, type SnapshotState,
} from '@/lib/qis/session-state';

type BrowserHistoryPayload = { history: DiagnosticSnapshot[]; currentLocalId: string | null; archivedBranches: DiagnosticSnapshot[][] };

const BROWSER_HISTORY_PREFIX = 'qis-browser-history:';
const DEMO_QUERY = 'Q2에서 익스트루더가 딱딱거리면서 필라멘트가 나오지 않아.';

const symptomLabels: Record<string, string> = {
  extrusion_issue: '필라멘트 압출', extruder_clicking: '딱딱거리는 소리', no_extrusion: '필라멘트 미출력', clicking_confirmed: '클릭음 재현', unclassified: '분류 대기',
  motor_turns_silent: '모터 회전 · 무소음', gear_not_moving: '기어 미동작', unknown: '사용자 확인 불가',
  vfa_surface_artifact: 'VFA', x_axis_surface_artifact: 'X-axis', y_axis_surface_artifact: 'Y-axis',
  periodic_vertical_artifact: '주기적 세로 패턴', vfa_both_axes: 'X/Y 양축 패턴', vfa_x_dominant: 'X축 우세',
  vfa_y_dominant: 'Y축 우세', vfa_axis_unknown: '축 방향 미확인', vfa_reduces_with_speed: '저속에서 감소',
  vfa_same_at_low_speed: '저속에서도 동일', vfa_speed_untested: '속도 비교 전',
};
const systemLabels: Record<string, string> = {
  extrusion: 'Extrusion', hotend: 'Hot End', first_layer: 'First Layer', bed_z: 'Bed / Z', xy_motion: 'XY Motion',
  print_quality: 'Print Quality', cooling: 'Cooling', electronics: 'Electronics', firmware: 'Firmware', network: 'Network',
  camera: 'Camera', slicer: 'Slicer', qidi_box: 'QIDI Box', accessory: 'Accessory', mechanical: 'Mechanical', other: 'Other', generic: 'Clarification',
};
function makeId() { return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
function makeMessage(role: QISMessage['role'], content: string, attachmentIds: string[] = []): QISMessage { return { id: makeId(), role, content, attachmentIds }; }

function readBrowserHistory(sessionId: string): BrowserHistoryPayload | null {
  try {
    const value = localStorage.getItem(`${BROWSER_HISTORY_PREFIX}${sessionId}`);
    return value ? JSON.parse(value) as BrowserHistoryPayload : null;
  } catch {
    return null;
  }
}

function writeBrowserHistory(sessionId: string, history: DiagnosticSnapshot[], currentLocalId: string | null, archivedBranches: DiagnosticSnapshot[][]) {
  try {
    localStorage.setItem(`${BROWSER_HISTORY_PREFIX}${sessionId}`, JSON.stringify({ history, currentLocalId, archivedBranches } satisfies BrowserHistoryPayload));
  } catch {
    // Storage can be disabled by the browser. The active in-memory session still works.
  }
}

export function QISApp() {
  const [messages, setMessages] = useState<QISMessage[]>([]);
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [pendingAttachmentIds, setPendingAttachmentIds] = useState<string[]>([]);
  const [exactErrorStrings, setExactErrorStrings] = useState<ErrorStringEvidence[]>([]);
  const [response, setResponse] = useState<QISResponse | null>(null);
  const [draft, setDraft] = useState('');
  const [procedureStep, setProcedureStep] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<DiagnosticSnapshot[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [historyNotice, setHistoryNotice] = useState('');
  const [landingNotice, setLandingNotice] = useState('');
  const [archivedBranches, setArchivedBranches] = useState<DiagnosticSnapshot[][]>([]);
  const [isHome, setIsHome] = useState(false);
  const [printerSelectorOpen, setPrinterSelectorOpen] = useState(false);
  const sessionIdRef = useRef('');
  const persistedIdsRef = useRef(new Map<string, string>());
  const branchIdsRef = useRef(new Map<string, string>());
  const persistenceQueueRef = useRef(Promise.resolve());
  const persistenceModeRef = useRef<'pending' | 'd1_snapshots' | 'browser_snapshots'>('pending');
  const interactionStartedRef = useRef(false);
  const analyzingRef = useRef(false);
  const mode: QISMode = response?.mode ?? 'idle';

  const restoreSnapshot = useCallback((snapshot: DiagnosticSnapshot) => {
    const restored = restoreSnapshotState(snapshot);
    setMessages(restored.messages); setAttachments(restored.attachments); setExactErrorStrings(restored.exactErrorStrings);
    setResponse(restored.response); setProcedureStep(restored.procedureStep); setAttempts(restored.attempts); setPendingAttachmentIds([]);
  }, []);

  useEffect(() => {
    localStorage.removeItem('qis-demo-session');
    const existing = localStorage.getItem('qis-session-id');
    const sessionId = existing || makeId();
    sessionIdRef.current = sessionId;
    localStorage.setItem('qis-session-id', sessionId);
    void fetch(`/api/sessions/${sessionId}/snapshots`).then(async (result) => {
      if (!result.ok) return;
      const payload = await result.json() as {
        session?: { currentSnapshotId?: string | null } | null;
        snapshots?: Array<{ id: string; branchId: string; parentSnapshotId: string | null; snapshotJson: string; createdAt: string }>;
        persistence?: 'd1_snapshots' | 'browser_snapshots';
      };
      persistenceModeRef.current = payload.persistence ?? 'd1_snapshots';
      if (persistenceModeRef.current === 'browser_snapshots') {
        const saved = readBrowserHistory(sessionId);
        if (!saved?.history.length) return;
        if (interactionStartedRef.current) return;
        const currentIndex = resolveHistoryIndex(saved.history, saved.currentLocalId);
        setHistory(saved.history); setArchivedBranches(saved.archivedBranches ?? []); setHistoryIndex(currentIndex); restoreSnapshot(saved.history[currentIndex]);
        return;
      }
      if (!payload.session?.currentSnapshotId || !payload.snapshots?.length) return;
      const rows = new Map(payload.snapshots.map((row) => [row.id, row]));
      const chain: DiagnosticSnapshot[] = [];
      let cursor: string | null = payload.session.currentSnapshotId;
      while (cursor) {
        const row = rows.get(cursor); if (!row) break;
        const parsed = JSON.parse(row.snapshotJson) as SnapshotState;
        chain.push({ ...parsed, localId: row.id, persistedId: row.id, branchId: row.branchId, parentLocalId: row.parentSnapshotId, createdAt: row.createdAt });
        persistedIdsRef.current.set(row.id, row.id); branchIdsRef.current.set(row.branchId, row.branchId);
        cursor = row.parentSnapshotId;
      }
      chain.reverse();
      if (chain.length && !interactionStartedRef.current) { setHistory(chain); setHistoryIndex(chain.length - 1); restoreSnapshot(chain.at(-1)!); }
    }).catch(() => {
      persistenceModeRef.current = 'browser_snapshots';
      const saved = readBrowserHistory(sessionId);
      if (!saved?.history.length) return;
      if (interactionStartedRef.current) return;
      const currentIndex = resolveHistoryIndex(saved.history, saved.currentLocalId);
      setHistory(saved.history); setArchivedBranches(saved.archivedBranches ?? []); setHistoryIndex(currentIndex); restoreSnapshot(saved.history[currentIndex]);
    });
  }, [restoreSnapshot]);

  const persistSnapshot = useCallback((snapshot: DiagnosticSnapshot) => {
    persistenceQueueRef.current = persistenceQueueRef.current.then(async () => {
      const sessionId = sessionIdRef.current; if (!sessionId) return;
      if (persistenceModeRef.current === 'browser_snapshots') return;
      const parentSnapshotId = snapshot.parentLocalId ? persistedIdsRef.current.get(snapshot.parentLocalId) ?? null : null;
      const branchId = branchIdsRef.current.get(snapshot.branchId) ?? snapshot.branchId;
      const result = await fetch(`/api/sessions/${sessionId}/snapshots`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ branchId, parentSnapshotId, messageCursor: snapshot.messages.length, snapshot: {
          messages: snapshot.messages, attachments: snapshot.attachments, response: snapshot.response, procedureStep: snapshot.procedureStep,
          attempts: snapshot.attempts, answeredQuestions: snapshot.answeredQuestions, exactErrorStrings: snapshot.exactErrorStrings, kind: snapshot.kind,
        } }),
      });
      if (!result.ok) throw new Error('snapshot_persistence_failed');
      const saved = await result.json() as { id: string; branchId: string; persistence?: 'd1_snapshots' | 'browser_snapshots' };
      if (saved.persistence === 'browser_snapshots') {
        persistenceModeRef.current = 'browser_snapshots';
        return;
      }
      persistedIdsRef.current.set(snapshot.localId, saved.id); branchIdsRef.current.set(snapshot.branchId, saved.branchId);
      setHistory((current) => current.map((item) => item.localId === snapshot.localId ? { ...item, persistedId: saved.id, branchId: saved.branchId } : item));
    }).catch(() => setHistoryNotice('Session history is available locally; sync will retry on the next step.'));
  }, []);

  const commitState = useCallback((next: Omit<SnapshotState, 'answeredQuestions' | 'attachments' | 'exactErrorStrings'> & { answeredQuestions?: string[]; attachments?: ImageAttachment[]; exactErrorStrings?: ErrorStringEvidence[] }) => {
    const parent = historyIndex >= 0 ? history[historyIndex] : null;
    const branching = historyIndex >= 0 && historyIndex < history.length - 1;
    const branchId = branching ? makeId() : parent?.branchId ?? makeId();
    const snapshot: DiagnosticSnapshot = {
      ...next,
      attachments: next.attachments ?? attachments,
      exactErrorStrings: next.exactErrorStrings ?? exactErrorStrings,
      answeredQuestions: next.answeredQuestions ?? next.messages.filter((message) => message.role === 'user').map((message) => message.content),
      localId: makeId(), persistedId: null, branchId, parentLocalId: parent?.localId ?? null, createdAt: new Date().toISOString(),
    };
    const nextTimeline = appendSnapshotToTimeline(history, historyIndex, snapshot);
    setHistory(nextTimeline.active); setHistoryIndex(nextTimeline.active.length - 1);
    const nextArchived = nextTimeline.archivedFuture.length ? [...archivedBranches, nextTimeline.archivedFuture] : archivedBranches;
    setArchivedBranches(nextArchived);
    if (persistenceModeRef.current !== 'd1_snapshots') writeBrowserHistory(sessionIdRef.current, nextTimeline.active, snapshot.localId, nextArchived);
    setMessages(snapshot.messages); setAttachments(snapshot.attachments); setExactErrorStrings(snapshot.exactErrorStrings);
    setResponse(snapshot.response); setProcedureStep(snapshot.procedureStep); setAttempts(snapshot.attempts); setIsHome(false);
    if (nextTimeline.branched) setHistoryNotice('새 진단 분기가 생성되었습니다.');
    persistSnapshot(snapshot);
  }, [archivedBranches, attachments, exactErrorStrings, history, historyIndex, persistSnapshot]);

  const goBack = useCallback(() => {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1; setHistoryIndex(nextIndex); restoreSnapshot(history[nextIndex]); setHistoryNotice(`진단 단계 ${nextIndex + 1}/${history.length}`);
    if (persistenceModeRef.current === 'browser_snapshots') writeBrowserHistory(sessionIdRef.current, history, history[nextIndex].localId, archivedBranches);
  }, [archivedBranches, history, historyIndex, restoreSnapshot]);
  const goForward = useCallback(() => {
    if (historyIndex < 0 || historyIndex >= history.length - 1) return;
    const nextIndex = historyIndex + 1; setHistoryIndex(nextIndex); restoreSnapshot(history[nextIndex]); setHistoryNotice(`진단 단계 ${nextIndex + 1}/${history.length}`);
    if (persistenceModeRef.current === 'browser_snapshots') writeBrowserHistory(sessionIdRef.current, history, history[nextIndex].localId, archivedBranches);
  }, [archivedBranches, history, historyIndex, restoreSnapshot]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey) return;
      if (event.key === 'ArrowLeft') { event.preventDefault(); goBack(); }
      if (event.key === 'ArrowRight') { event.preventDefault(); goForward(); }
    };
    window.addEventListener('keydown', onKeyDown); return () => window.removeEventListener('keydown', onKeyDown);
  }, [goBack, goForward]);

  async function requestAnalysis(message: string, current: QISResponse | null, forcedPrinterId?: string) {
    const result = await fetch(`/api/sessions/${sessionIdRef.current}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, current, forcedPrinterId, exactErrorStrings }),
    });
    if (!result.ok) throw new Error('analysis_request_failed');
    const payload = await result.json() as { response?: unknown };
    if (!isQISResponse(payload.response)) throw new Error('invalid_analysis_response');
    return payload.response;
  }

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const content = draft.trim(); if (!content && !pendingAttachmentIds.length) return;
    if (analyzingRef.current) return;
    interactionStartedRef.current = true; analyzingRef.current = true;
    const diagnosticInput = content || '진단 세션에 이미지를 첨부했습니다.';
    try {
      const nextResponse = await requestAnalysis(diagnosticInput, response);
      const attachmentNotice = pendingAttachmentIds.length
        ? '\n\n사진이 진단 세션에 첨부되었습니다. 현재 버전에서는 이미지 자동 판독 기능이 준비 중입니다.' : '';
      const nextMessages = [...messages, makeMessage('user', content || '사진 첨부', pendingAttachmentIds), makeMessage('assistant', `${nextResponse.assistantMessage}${attachmentNotice}`)];
      commitState({ messages: nextMessages, attachments, exactErrorStrings, response: nextResponse, procedureStep: 0, attempts, kind: 'user_message' });
      setDraft(''); setPendingAttachmentIds([]);
    } catch { setHistoryNotice('분석 서버에 연결하지 못했습니다. 입력 내용은 전송창에 보존되어 있습니다.'); }
    finally { analyzingRef.current = false; }
  }

  function addAttachment(file: File) {
    const supported = ['image/jpeg', 'image/png', 'image/webp'] as const;
    if (!supported.includes(file.type as typeof supported[number])) { setHistoryNotice('JPG, PNG 또는 WEBP 이미지만 첨부할 수 있습니다.'); return; }
    if (file.size > 2 * 1024 * 1024) { setHistoryNotice('현재 버전에서는 2MB 이하 이미지를 첨부해주세요.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const id = makeId();
      const attachment: ImageAttachment = {
        id, type: 'image', name: file.name, mimeType: file.type as ImageAttachment['mimeType'],
        previewUrl: reader.result, storageRef: `session://${sessionIdRef.current}/attachments/${id}`,
      };
      setAttachments((current) => [...current, attachment]);
      setPendingAttachmentIds((current) => [...current, id]);
      setHistoryNotice('사진이 진단 세션에 첨부되었습니다.');
    };
    reader.readAsDataURL(file);
  }

  function removePendingAttachment(id: string) {
    setPendingAttachmentIds((current) => current.filter((item) => item !== id));
    setAttachments((current) => current.filter((item) => item.id !== id));
  }

  function addExactError(raw: string) {
    const exact = raw.trim(); if (!exact) return;
    const item: ErrorStringEvidence = { type: 'error_string', raw: exact, normalized: exact, classification: 'USER_EVIDENCE' };
    const nextErrors = exactErrorStrings.some((entry) => entry.raw === exact) ? exactErrorStrings : [...exactErrorStrings, item];
    setExactErrorStrings(nextErrors);
    if (!response) { setLandingNotice(`오류 문자열 “${exact}”을 다음 진단의 정확한 Evidence로 보존했습니다.`); return; }
    const nextResponse = applyExactErrorEvidence(response, exact);
    const nextMessages = [
      ...messages,
      makeMessage('user', `오류 메시지: ${exact}`),
      makeMessage('assistant', '입력한 오류 문자열을 변경하지 않고 USER EVIDENCE로 추가했습니다. Wiki 정확 일치를 먼저 확인합니다.'),
    ];
    commitState({ messages: nextMessages, response: nextResponse, procedureStep, attempts, exactErrorStrings: nextErrors, kind: 'exact_error_evidence' });
  }

  async function selectPrinter(printerId: string, label: string) {
    if (!response) return;
    if (analyzingRef.current) return;
    interactionStartedRef.current = true; analyzingRef.current = true;
    const changed = Boolean(response.deviceContext.printerId && response.deviceContext.printerId !== printerId);
    try {
      const nextResponse = await requestAnalysis(response.retainedUserInput, response, printerId);
      const nextMessages = [...messages, makeMessage('user', changed ? `프린터 변경: ${label}` : label), makeMessage('assistant', nextResponse.assistantMessage)];
      commitState({ messages: nextMessages, response: nextResponse, procedureStep, attempts, kind: changed ? 'printer_changed' : 'printer_resolved' });
      setPrinterSelectorOpen(false);
    } catch { setHistoryNotice('프린터 기준 재분석에 실패했습니다. 현재 세션은 유지됩니다.'); }
    finally { analyzingRef.current = false; }
  }

  async function selectChoice(value: string, label: string) {
    if (!response) return;
    if (response.followUp?.id === 'printer-model') { setPrinterSelectorOpen(true); return; }
    if (analyzingRef.current) return;
    interactionStartedRef.current = true; analyzingRef.current = true;
    const choice = response.followUp?.choices.find((item) => item.value === value);
    const answer: StructuredAnswer = {
      questionId: response.followUp?.id ?? 'unknown-question', value, label,
      evidenceUpdate: choice?.evidenceUpdate ?? { type: 'explicit_selection', value, classification: 'USER_EVIDENCE' },
    };
    try {
      const result = await fetch(`/api/sessions/${sessionIdRef.current}/diagnostic-answer`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer, current: response }),
      });
      if (!result.ok) throw new Error('answer_analysis_failed');
      const payload = await result.json() as { response?: unknown };
      if (!isQISResponse(payload.response)) throw new Error('invalid_answer_response');
      const nextMessages = [...messages, makeMessage('user', label), makeMessage('assistant', payload.response.assistantMessage)];
      commitState({ messages: nextMessages, response: payload.response, procedureStep: 0, attempts, kind: 'diagnostic_answer' });
    } catch { setHistoryNotice('답변 재분석에 실패했습니다. 이전 진단 상태는 유지됩니다.'); }
    finally { analyzingRef.current = false; }
  }

  function changeProcedureStep(step: number) { commitState({ messages, response, procedureStep: step, attempts, kind: 'procedure_step' }); }
  function finishProcedure() { if (response) commitState({ messages, response: { ...response, mode: 'resolution', uiTransition: 'ask_resolution' }, procedureStep, attempts, kind: 'procedure_completed' }); }
  async function resolveIssue(solved: boolean) {
    if (!response) return;
    if (solved) {
      const nextMessages = [...messages, makeMessage('assistant', '해결 결과를 기록했습니다. 이 진단 세션의 요약을 확인할 수 있습니다.')];
      commitState({ messages: nextMessages, response, procedureStep, attempts, kind: 'resolved' }); return;
    }
    const nextAttempts = attempts + 1;
    try {
      const nextResponse = nextAttempts >= 2 ? { ...response, mode: 'escalation' as const, uiTransition: 'open_escalation' as const }
        : await requestAnalysis('안내된 절차를 수행했지만 문제가 해결되지 않았습니다.', response);
      const nextMessages = [...messages, makeMessage('assistant', nextAttempts >= 2 ? '현재 Evidence와 시도 결과를 지원팀 전달용 요약으로 정리했습니다.' : nextResponse.assistantMessage)];
      commitState({ messages: nextMessages, response: nextResponse, procedureStep, attempts: nextAttempts, kind: 'resolution_failed' });
    } catch { setHistoryNotice('재분석에 실패했습니다. 현재 절차와 세션은 유지됩니다.'); }
  }

  function startFreshSession(reason: 'refresh' | 'new_diagnosis') {
    const previousSessionId = sessionIdRef.current;
    if (previousSessionId) {
      localStorage.removeItem(`${BROWSER_HISTORY_PREFIX}${previousSessionId}`);
      void fetch(`/api/sessions/${previousSessionId}`, { method: 'DELETE' }).catch(() => undefined);
    }
    const sessionId = makeId(); const empty = createEmptySessionState(sessionId);
    sessionIdRef.current = sessionId; localStorage.setItem('qis-session-id', sessionId);
    persistenceModeRef.current = process.env.NEXT_PUBLIC_VERCEL_ENV ? 'browser_snapshots' : 'pending';
    persistedIdsRef.current.clear(); branchIdsRef.current.clear(); setHistory([]); setHistoryIndex(-1); setArchivedBranches([]); setHistoryNotice('');
    setMessages(empty.messages); setAttachments(empty.attachments); setPendingAttachmentIds([]); setExactErrorStrings(empty.exactErrorStrings);
    setResponse(empty.response); setDraft(''); setProcedureStep(empty.procedureStep); setAttempts(empty.attempts); setDiagnosisOpen(false);
    setPrinterSelectorOpen(false); setIsHome(false);
    setLandingNotice(reason === 'refresh' ? '현재 작업을 완전히 초기화했습니다.' : '새로운 문제 진단을 시작합니다.');
  }

  function goHome() { setIsHome(true); setLandingNotice('현재 진단 세션은 보존되어 있습니다.'); }

  const summary = useMemo(() => buildSummary(messages, response), [messages, response]);
  async function copySummary() { await navigator.clipboard.writeText(summary); setCopied(true); window.setTimeout(() => setCopied(false), 1400); }
  function downloadSummary() { const url = URL.createObjectURL(new Blob([summary], { type: 'text/plain;charset=utf-8' })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'qis-support-summary.txt'; anchor.click(); URL.revokeObjectURL(url); }

  const pendingAttachments = attachments.filter((item) => pendingAttachmentIds.includes(item.id));
  if (mode === 'idle' || isHome) return <Landing draft={draft} setDraft={setDraft} submit={submitMessage} attachments={pendingAttachments} addAttachment={addAttachment} removeAttachment={removePendingAttachment} addExactError={addExactError} resume={response ? () => setIsHome(false) : null} notice={landingNotice} />;
  return <main className={`workspace mode-${mode}`}>
    <Header mode={mode} newDiagnosis={() => startFreshSession('new_diagnosis')} canBack={historyIndex > 0} canForward={historyIndex >= 0 && historyIndex < history.length - 1} back={goBack} forward={goForward} refresh={() => startFreshSession('refresh')} home={goHome} notice={historyNotice}/>
    {response?.uiTransition === 'activate_diagnosis' && <div className="activation-toast"><span /> Diagnostic pattern detected</div>}
    <div className={`workspace-grid ${mode === 'repair' || mode === 'resolution' ? 'with-procedure' : ''}`}>
      <ChatPanel messages={messages} attachments={attachments} pendingAttachments={pendingAttachments} draft={draft} setDraft={setDraft} submit={submitMessage} addAttachment={addAttachment} removeAttachment={removePendingAttachment} addExactError={addExactError} followUp={mode === 'conversation' || mode === 'diagnostic' ? response?.followUp ?? null : null} onChoice={selectChoice} onPrinterSelect={selectPrinter}/>
      {(mode === 'repair' || mode === 'resolution') && response?.officialProcedure && <ProcedurePanel procedure={response.officialProcedure} step={procedureStep} setStep={changeProcedureStep} finish={finishProcedure} resolution={mode === 'resolution'} onResolve={resolveIssue}/>}
      {mode === 'escalation' && <EscalationPanel summary={summary} copied={copied} copy={copySummary} download={downloadSummary}/>}
      {response && mode !== 'conversation' && mode !== 'escalation' && <DiagnosisPanel response={response} open={diagnosisOpen} close={() => setDiagnosisOpen(false)} changePrinter={() => setPrinterSelectorOpen(true)}/>}
    </div>
    {response && mode !== 'conversation' && mode !== 'escalation' && <button className="mobile-diagnosis-trigger" onClick={() => setDiagnosisOpen(true)}>진단 상태 보기 <span>⌃</span></button>}
    {printerSelectorOpen && <div className="printer-modal" role="dialog" aria-modal="true" aria-label="QIDI 프린터 선택"><div className="printer-modal-card"><button className="printer-modal-close" onClick={() => setPrinterSelectorOpen(false)} aria-label="닫기">×</button><PrinterSelector onSelect={selectPrinter}/></div></div>}
  </main>;
}

function Landing({ draft, setDraft, submit, attachments, addAttachment, removeAttachment, addExactError, resume, notice }: { draft: string; setDraft: (value: string) => void; submit: (event: FormEvent<HTMLFormElement>) => void; attachments: ImageAttachment[]; addAttachment:(file:File)=>void; removeAttachment:(id:string)=>void; addExactError:(raw:string)=>void; resume:(()=>void)|null; notice:string }) {
  return <main className="landing-shell"><div className="ambient ambient-one"/><div className="ambient ambient-two"/><header className="topbar"><ModuleScaleBrand/><div className="topbar-status"><span className="status-dot"/>QIDI Wiki knowledge connected</div></header><section className="hero"><div className="eyebrow"><span/> QIDI 공식 문서 기반 진단</div><QISLogo/><h1>프린터 문제를 이야기해주세요.</h1><p>증상을 이해하고 원인을 좁힌 뒤,<br className="desktop-break"/> QIDI 공식 기술 문서를 근거로 해결 과정을 안내합니다.</p>{notice && <div className="landing-notice">{notice}</div>}{resume && <button className="resume-session" onClick={resume}>현재 진단으로 돌아가기 →</button>}<Composer draft={draft} setDraft={setDraft} submit={submit} attachments={attachments} addAttachment={addAttachment} removeAttachment={removeAttachment} addExactError={addExactError} large/><button className="demo-query" onClick={() => setDraft(DEMO_QUERY)}>예시 증상으로 시작하기 <span>→</span></button><div className="trust-row"><span>9개 Wiki 모델</span><i/><span>프린터별 출처 필터</span><i/><span>검증된 공식 링크</span></div></section><footer className="landing-footer"><span>WIKI INDEX</span><p>공식 출처가 검증된 경우에만 QIDI OFFICIAL로 표시합니다.</p></footer></main>;
}
function ModuleScaleBrand() { return <div className="modulescale-brand" aria-label="ModuleScale"><Image src="/brand/modulescale-logo-white.png" alt="ModuleScale" width={1154} height={363} priority/></div>; }
function QISLogo() { return <div className="qis-hero-logo"><Image src="/brand/qis-logo.png" alt="QIS — QIDI Intelligent Support" width={1254} height={1254} priority unoptimized/></div>; }

function Header({ mode, newDiagnosis, canBack, canForward, back, forward, refresh, home, notice }: { mode: QISMode; newDiagnosis: () => void; canBack: boolean; canForward: boolean; back: () => void; forward: () => void; refresh: () => void; home:()=>void; notice: string }) {
  return <header className="workspace-header"><ModuleScaleBrand/><div className="session-state"><span className={`mode-dot dot-${mode}`}/><div><small>SESSION STATE</small><strong>{mode.toUpperCase()}</strong>{notice && <em>{notice}</em>}</div></div><div className="session-controls"><button onClick={back} disabled={!canBack} title="이전 진단 단계" aria-label="이전 진단 단계">←</button><button onClick={forward} disabled={!canForward} title="다음 진단 단계" aria-label="다음 진단 단계">→</button><button onClick={refresh} title="현재 작업 초기화" aria-label="현재 작업 초기화">↻</button><button onClick={home} title="홈" aria-label="홈">⌂</button><button className="text-button" onClick={newDiagnosis}>새 진단</button></div></header>;
}

function PrinterSelector({ onSelect }: { onSelect: (id: string, label: string) => void }) {
  const [query, setQuery] = useState(''); const results = searchPrinters(query);
  return <div className="printer-selector"><div className="question-kicker"><span/> QIDI PRINTER REGISTRY</div><h2>사용 중인 QIDI 프린터</h2><label><span className="sr-only">모델 검색</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="모델 검색…" autoFocus/></label>{(['current', 'previous'] as const).map((generation) => { const group = results.filter((printer) => printer.generation === generation); if (!group.length) return null; return <section key={generation}><h3>{generation === 'current' ? 'CURRENT GENERATION' : 'OTHER WIKI MODELS'}</h3><div>{group.map((printer) => <button key={printer.id} onClick={() => onSelect(printer.id, printer.canonicalName)}><span><strong>{printer.canonicalName}</strong><small>{printer.wikiNamespace}</small></span><em>{knowledgeStatusLabel(printer.knowledgeStatus)}</em><b>→</b></button>)}</div></section>; })}{!results.length && <p className="printer-empty">일치하는 Wiki 등록 모델이 없습니다.</p>}</div>;
}

function ChatPanel({ messages, attachments, pendingAttachments, draft, setDraft, submit, addAttachment, removeAttachment, addExactError, followUp, onChoice, onPrinterSelect }: { messages: QISMessage[]; attachments:ImageAttachment[]; pendingAttachments:ImageAttachment[]; draft: string; setDraft: (value:string)=>void; submit:(event:FormEvent<HTMLFormElement>)=>void; addAttachment:(file:File)=>void; removeAttachment:(id:string)=>void; addExactError:(raw:string)=>void; followUp: QISResponse['followUp']; onChoice:(value:string,label:string)=>void; onPrinterSelect:(id:string,label:string)=>void }) {
  const attachmentMap = new Map(attachments.map((attachment) => [attachment.id, attachment]));
  const messageListRef = useRef<HTMLDivElement>(null);
  const previousMessageCountRef = useRef(0);
  const previousFollowUpRef = useRef<string | null>(null);
  const nearBottomRef = useRef(true);

  useLayoutEffect(() => {
    const list = messageListRef.current; if (!list) return;
    const messageAdded = messages.length > previousMessageCountRef.current;
    const followUpChanged = followUp?.id !== previousFollowUpRef.current;
    if (messageAdded || (followUpChanged && nearBottomRef.current)) {
      list.scrollTo({ top: list.scrollHeight, behavior: messageAdded ? 'smooth' : 'auto' });
      nearBottomRef.current = true;
    }
    previousMessageCountRef.current = messages.length;
    previousFollowUpRef.current = followUp?.id ?? null;
  }, [followUp?.id, messages.length]);

  return <section className="chat-panel"><div className="panel-heading"><span>CONVERSATION</span><small>{messages.length} messages</small></div><div className="message-list" ref={messageListRef} onScroll={(event)=>{const list=event.currentTarget;nearBottomRef.current=list.scrollHeight-list.scrollTop-list.clientHeight<96;}}>{messages.map((message) => <article className={`message ${message.role}`} key={message.id}><div className="message-role">{message.role === 'user' ? 'YOU' : 'QIS'}</div><p>{message.content}</p>{message.attachmentIds.length > 0 && <div className="message-attachments">{message.attachmentIds.map((id) => { const attachment = attachmentMap.get(id); return attachment ? <figure key={id}><span className="attachment-preview" style={{ position:'relative' }}><Image src={attachment.previewUrl} alt={attachment.name} fill sizes="160px" unoptimized/></span><figcaption>{attachment.name}</figcaption></figure> : null; })}</div>}</article>)}{followUp?.id === 'printer-model' ? <div className="question-card printer-question"><PrinterSelector onSelect={onPrinterSelect}/></div> : followUp && <div className="question-card"><div className="question-kicker"><span/> GUIDED CHECK · {systemLabels[followUp.system].toUpperCase()}</div><h2>{followUp.question}</h2><div className="choice-list">{followUp.choices.map((choice,index)=><button key={choice.value} onClick={()=>onChoice(choice.value,choice.label)}><small>0{index+1}</small><span>{choice.label}</span><b>→</b></button>)}</div></div>}</div><div className="compact-composer"><Composer draft={draft} setDraft={setDraft} submit={submit} attachments={pendingAttachments} addAttachment={addAttachment} removeAttachment={removeAttachment} addExactError={addExactError}/></div></section>;
}
function Composer({ draft, setDraft, submit, attachments, addAttachment, removeAttachment, addExactError, large=false }: { draft:string; setDraft:(value:string)=>void; submit:(event:FormEvent<HTMLFormElement>)=>void; attachments:ImageAttachment[]; addAttachment:(file:File)=>void; removeAttachment:(id:string)=>void; addExactError:(raw:string)=>void; large?:boolean }) {
  const fileInput = useRef<HTMLInputElement>(null); const [errorOpen, setErrorOpen] = useState(false); const [errorDraft, setErrorDraft] = useState('');
  function commitError() { if (!errorDraft.trim()) return; addExactError(errorDraft); setErrorDraft(''); setErrorOpen(false); }
  return <form className={`composer ${large?'composer-large':''}`} onSubmit={submit}><label className="sr-only" htmlFor={large?'landing-message':'session-message'}>프린터 문제 설명</label><textarea id={large?'landing-message':'session-message'} value={draft} onChange={(event)=>setDraft(event.target.value)} placeholder="QIDI 프린터의 증상을 설명해주세요." rows={large?3:2}/>{attachments.length > 0 && <div className="composer-attachments">{attachments.map((attachment)=><figure key={attachment.id}><span className="attachment-preview" style={{ position:'relative' }}><Image src={attachment.previewUrl} alt={attachment.name} fill sizes="96px" unoptimized/></span><figcaption>{attachment.name}</figcaption><button type="button" onClick={()=>removeAttachment(attachment.id)} aria-label={`${attachment.name} 삭제`}>×</button></figure>)}</div>}{errorOpen && <div className="error-evidence-input"><label htmlFor={large?'landing-error':'session-error'}>프린터에 표시된 오류 메시지를 그대로 입력해주세요.</label><div><input id={large?'landing-error':'session-error'} value={errorDraft} onChange={(event)=>setErrorDraft(event.target.value)} onKeyDown={(event)=>{if(event.key==='Enter'){event.preventDefault();commitError();}}} placeholder="MCU shutdown" autoFocus/><button type="button" onClick={commitError}>추가</button></div></div>}<div className="composer-footer"><div className="composer-tools"><input ref={fileInput} className="sr-only" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple onChange={(event)=>{Array.from(event.target.files??[]).forEach(addAttachment);event.target.value='';}}/><button type="button" onClick={()=>fileInput.current?.click()}><span>＋</span> 사진</button><button type="button" onClick={()=>setErrorOpen((current)=>!current)} aria-expanded={errorOpen}><span>⌁</span> 오류 메시지</button></div><button className="send-button" disabled={!draft.trim() && !attachments.length} aria-label="메시지 보내기">↑</button></div></form>;
}

function DiagnosisPanel({ response, open, close, changePrinter }: { response: QISResponse; open:boolean; close:()=>void; changePrinter:()=>void }) {
  const observed = response.interpretedObservations?.length
    ? response.interpretedObservations.map((item) => item.concept)
    : response.symptoms;
  return <aside className={`diagnosis-panel ${open?'sheet-open':''}`}>
    <button className="sheet-close" onClick={close} aria-label="닫기">×</button>
    <div className="panel-heading"><span>DIAGNOSIS</span><small>QIS ANALYSIS</small></div>
    <button className="device-block device-button" onClick={changePrinter} title="프린터 변경"><small>DEVICE</small><div><span className="device-icon">{response.deviceContext.model?.replace(/[^A-Z0-9]/gi,'').slice(0,4) ?? '?'}</span><div><strong>QIDI {response.deviceContext.model ?? '확인 필요'}</strong><p>{response.deviceContext.knowledgeStatus ? knowledgeStatusLabel(response.deviceContext.knowledgeStatus) : 'Device context pending'} · 변경</p></div></div></button>
    <div className="assessment-block"><small>CURRENT ASSESSMENT</small><strong>{response.classification.primarySystem ? systemLabels[response.classification.primarySystem] : 'System Pending'}</strong><p>{response.classification.label}</p><span>{response.classification.state.replace('_',' ').toUpperCase()}</span></div>
    <div className="diagnosis-section"><h3>USER REPORT <small>{response.userReports?.length ?? 0}</small></h3><div className="evidence-list">{response.userReports?.length ? response.userReports.map((report)=><span key={report.id}>{report.text}</span>) : <p className="empty-state">사용자 원문을 보존하고 있습니다.</p>}</div></div>
    <div className="diagnosis-section"><h3>OBSERVED <small>{observed.length}</small></h3><div className="symptom-chips">{observed.length ? observed.map((symptom)=><span key={symptom}><i/> {symptomLabels[symptom] ?? symptom}</span>) : <span className="muted-chip">의미 해석 대기</span>}</div></div>
    <div className="diagnosis-section"><h3>POSSIBLE AREAS</h3><div className="candidate-list">{response.candidates.length ? response.candidates.map((candidate)=><div className={`candidate candidate-${candidate.status}`} key={candidate.cause}><div><span>{candidate.status==='failed'?'FAILED':candidate.matchLevel.toUpperCase()}</span><strong>{candidate.label}</strong></div><div className="match-bars">{[1,2,3].map((bar)=><i className={candidate.score*3>=bar?'active':''} key={bar}/>)}</div></div>) : <p className="empty-state">분석 후 가능한 영역을 표시합니다.</p>}</div></div>
    <div className="diagnosis-section"><h3>EVIDENCE <small>{response.evidence.length}</small></h3><div className="evidence-list">{response.evidence.length ? response.evidence.map((item,index)=><span key={`${item.label}-${index}`}>{symptomLabels[item.label] ?? item.label}</span>) : <p className="empty-state">확정 Evidence를 추가로 확인 중입니다.</p>}</div></div>
    <div className="source-separation"><div><span className="analysis-badge">QIS ANALYSIS</span><p>사용자 원문, 해석된 관찰과 현재 Evidence를 바탕으로 한 분석입니다. QIDI 공식 지침과 별개입니다.</p></div>{response.officialSources.length ? <div className="official-sources"><span>QIDI OFFICIAL</span><strong>{response.deviceContext.model} · verified sources</strong>{response.officialSources.map((source)=><a key={source.id} href={source.url} target="_blank" rel="noreferrer"><b>{source.title}</b><small>{source.section}</small>{source.excerpt && <p>{source.excerpt}</p>}<em>QIDI 공식 원문 열기 ↗</em></a>)}</div> : <div className="official-empty"><span>QIDI OFFICIAL</span><strong>No verified source yet</strong><p>현재 프린터의 공식 문서가 확인되기 전까지 공식 해결 절차를 생성하지 않습니다.</p></div>}</div>
  </aside>;
}

function ProcedurePanel({ procedure, step, setStep, finish, resolution, onResolve }: { procedure:OfficialProcedure; step:number; setStep:(step:number)=>void; finish:()=>void; resolution:boolean; onResolve:(solved:boolean)=>void }) {
  if (resolution) return <section className="procedure-panel resolution-panel"><div className="resolution-mark">✓</div><span className="procedure-label">RESOLUTION CHECK</span><h2>문제가 해결되었나요?</h2><p>응답은 세션에 기록되고, 미해결 시 다음 후보 원인으로 진단이 계속됩니다.</p><div className="resolution-actions"><button className="primary-action" onClick={()=>onResolve(true)}>해결되었습니다</button><button className="secondary-action" onClick={()=>onResolve(false)}>아직 해결되지 않았습니다</button></div></section>;
  const safeStep = Math.min(step, procedure.steps.length - 1); const current = procedure.steps[safeStep]; const videoUrl = current.videoUrl || procedure.videoUrls[0] || null; return <section className="procedure-panel"><div className="procedure-top"><div><span className="procedure-label">QIDI OFFICIAL PROCEDURE</span><small>{procedure.documentTitle}</small></div><strong>STEP {String(safeStep+1).padStart(2,'0')} <i/> {String(procedure.steps.length).padStart(2,'0')}</strong></div>{current.imageUrl ? <div className="procedure-visual official-asset"><Image src={current.imageUrl} alt={current.imageCaption || current.title} fill sizes="(max-width: 900px) 100vw, 48vw" unoptimized/></div> : <div className="procedure-visual official-asset-empty"><small>공식 문서에 이 단계의 이미지가 없습니다.</small></div>}<div className="procedure-copy"><small>{procedure.sectionTitle}</small><h2>{current.title}</h2>{current.body !== current.title && <p>{current.body}</p>}{current.imageCaption && <p className="image-caption">{current.imageCaption}</p>}<a className="official-source-link" href={procedure.sourceUrl} target="_blank" rel="noreferrer">QIDI 공식 원문 열기 ↗</a></div>{current.warning && <div className="official-warning"><span>!</span><p><strong>QIDI WARNING</strong> {current.warning}</p></div>}{videoUrl && <a className="procedure-video" href={videoUrl} target="_blank" rel="noreferrer">QIDI 공식 영상 열기 ↗</a>}<div className="procedure-nav"><button onClick={()=>setStep(Math.max(0,safeStep-1))} disabled={safeStep===0}>← 이전</button><div>{procedure.steps.map((_,index)=><i className={index===safeStep?'active':''} key={index}/>)}</div>{safeStep<procedure.steps.length-1?<button className="primary-action" onClick={()=>setStep(safeStep+1)}>완료 & 다음 →</button>:<button className="primary-action" onClick={finish}>절차 완료 →</button>}</div></section>;
}
function EscalationPanel({ summary, copied, copy, download }: { summary:string; copied:boolean; copy:()=>void; download:()=>void }) { return <section className="escalation-panel"><span className="procedure-label">ESCALATION</span><h1>지원팀 전달용 요약이 준비되었습니다.</h1><p>공식 지식으로 해결되지 않은 세션의 기기, 증상, 답변과 시도 결과를 한 번에 전달할 수 있습니다.</p><pre>{summary}</pre><div><button className="primary-action" onClick={copy}>{copied?'복사됨':'요약 복사'}</button><button className="secondary-action" onClick={download}>텍스트 다운로드</button></div></section>; }
function buildSummary(messages: QISMessage[], response: QISResponse | null) { const answers = messages.filter((message)=>message.role==='user').map((message)=>`- ${message.content}`).join('\n'); return `QIS SUPPORT SUMMARY\n\nPrinter: ${response?.deviceContext.model ?? 'Unknown'}\nFirmware: ${response?.deviceContext.firmware ?? 'Not provided'}\nSystem: ${response?.system ?? 'Unknown'}\nSymptoms: ${response?.symptoms.join(', ') || 'Unclassified'}\nExact errors: ${response?.exactErrorStrings.map((item)=>item.raw).join(', ') || 'None'}\n\nUser inputs:\n${answers || '- None'}\n\nCandidate causes:\n${response?.candidates.map((candidate)=>`- ${candidate.label}: ${candidate.status}`).join('\n') || '- None'}\n\nOfficial Wiki sources:\n${response?.officialSources.length ? response.officialSources.map((source)=>`- ${source.title}: ${source.url}`).join('\n') : '- No verified source for the selected printer'}`; }
