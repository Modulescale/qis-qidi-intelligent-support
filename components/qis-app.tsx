'use client';

import Image from 'next/image';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeDemoMessage, applyDemoAnswer, DEMO_QUERY, reevaluateDiagnosis } from '@/lib/qis/demo-engine';
import type { QISMode, QISResponse } from '@/lib/qis/contracts';
import { knowledgeStatusLabel, searchPrinters } from '@/lib/printers/registry';
import { appendSnapshotToTimeline } from '@/lib/qis/history';

type Message = { id: string; role: 'user' | 'assistant'; content: string };
type SnapshotState = { messages: Message[]; response: QISResponse | null; procedureStep: number; attempts: number; answeredQuestions: string[]; kind: string };
type DiagnosticSnapshot = SnapshotState & { localId: string; persistedId: string | null; branchId: string; parentLocalId: string | null; createdAt: string };
type BrowserHistoryPayload = { history: DiagnosticSnapshot[]; currentLocalId: string | null };

const BROWSER_HISTORY_PREFIX = 'qis-browser-history:';

const PROCEDURE_STEPS = [
  { kicker: '상태 확인', title: '프린터를 안전한 대기 상태로 둡니다', body: '이 단계는 인터페이스 검증용 데모입니다. 실제 정비 작업을 수행하지 마세요.', tone: 'warning' },
  { kicker: '문서 단계', title: '공식 Wiki 지침이 이 위치에 표시됩니다', body: '수집된 문서의 제목, 단계별 문장, 이미지와 경고가 원래 순서를 유지한 채 연결됩니다.', tone: 'neutral' },
  { kicker: '결과 기록', title: '확인 결과를 진단 세션에 기록합니다', body: '완료 여부에 따라 현재 후보 원인을 유지하거나 다음 후보로 진단을 계속합니다.', tone: 'neutral' },
];

const symptomLabels: Record<string, string> = {
  extruder_clicking: '딱딱거리는 소리', no_extrusion: '필라멘트 미출력', clicking_confirmed: '클릭음 재현', unclassified: '분류 대기',
  motor_turns_silent: '모터 회전 · 무소음', gear_not_moving: '기어 미동작', unknown: '사용자 확인 불가',
  vfa_surface_artifact: 'VFA', x_axis_surface_artifact: 'X-axis', y_axis_surface_artifact: 'Y-axis',
  periodic_vertical_artifact: '주기적 세로 패턴', vfa_both_axes: 'X/Y 양축 패턴', vfa_x_dominant: 'X축 우세',
  vfa_y_dominant: 'Y축 우세', vfa_axis_unknown: '축 방향 미확인', vfa_reduces_with_speed: '저속에서 감소',
  vfa_same_at_low_speed: '저속에서도 동일', vfa_speed_untested: '속도 비교 전',
};
const systemLabels: Record<string, string> = { extrusion: 'Extrusion', xy_motion: 'XY Motion', print_quality: 'Print Quality', generic: 'Clarification' };
function makeId() { return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

function readBrowserHistory(sessionId: string): BrowserHistoryPayload | null {
  try {
    const value = localStorage.getItem(`${BROWSER_HISTORY_PREFIX}${sessionId}`);
    return value ? JSON.parse(value) as BrowserHistoryPayload : null;
  } catch {
    return null;
  }
}

function writeBrowserHistory(sessionId: string, history: DiagnosticSnapshot[], currentLocalId: string | null) {
  try {
    localStorage.setItem(`${BROWSER_HISTORY_PREFIX}${sessionId}`, JSON.stringify({ history, currentLocalId } satisfies BrowserHistoryPayload));
  } catch {
    // Storage can be disabled by the browser. The active in-memory session still works.
  }
}

export function QISApp() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [response, setResponse] = useState<QISResponse | null>(null);
  const [draft, setDraft] = useState('');
  const [procedureStep, setProcedureStep] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<DiagnosticSnapshot[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [historyNotice, setHistoryNotice] = useState('');
  const [printerSelectorOpen, setPrinterSelectorOpen] = useState(false);
  const sessionIdRef = useRef('');
  const persistedIdsRef = useRef(new Map<string, string>());
  const branchIdsRef = useRef(new Map<string, string>());
  const persistenceQueueRef = useRef(Promise.resolve());
  const persistenceModeRef = useRef<'pending' | 'd1_snapshots' | 'browser_snapshots'>('pending');
  const mode: QISMode = response?.mode ?? 'idle';

  const restoreSnapshot = useCallback((snapshot: DiagnosticSnapshot) => {
    setMessages(snapshot.messages); setResponse(snapshot.response); setProcedureStep(snapshot.procedureStep); setAttempts(snapshot.attempts);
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
        const currentIndex = Math.max(0, saved.history.findIndex((item) => item.localId === saved.currentLocalId));
        setHistory(saved.history); setHistoryIndex(currentIndex); restoreSnapshot(saved.history[currentIndex]);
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
      if (chain.length) { setHistory(chain); setHistoryIndex(chain.length - 1); restoreSnapshot(chain.at(-1)!); }
    }).catch(() => {
      persistenceModeRef.current = 'browser_snapshots';
      const saved = readBrowserHistory(sessionId);
      if (!saved?.history.length) return;
      const currentIndex = Math.max(0, saved.history.findIndex((item) => item.localId === saved.currentLocalId));
      setHistory(saved.history); setHistoryIndex(currentIndex); restoreSnapshot(saved.history[currentIndex]);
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
          messages: snapshot.messages, response: snapshot.response, procedureStep: snapshot.procedureStep,
          attempts: snapshot.attempts, answeredQuestions: snapshot.answeredQuestions, kind: snapshot.kind,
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

  const commitState = useCallback((next: Omit<SnapshotState, 'answeredQuestions'> & { answeredQuestions?: string[] }) => {
    const parent = historyIndex >= 0 ? history[historyIndex] : null;
    const branching = historyIndex >= 0 && historyIndex < history.length - 1;
    const branchId = branching ? makeId() : parent?.branchId ?? makeId();
    const snapshot: DiagnosticSnapshot = {
      ...next, answeredQuestions: next.answeredQuestions ?? next.messages.filter((message) => message.role === 'user').map((message) => message.content),
      localId: makeId(), persistedId: null, branchId, parentLocalId: parent?.localId ?? null, createdAt: new Date().toISOString(),
    };
    const nextTimeline = appendSnapshotToTimeline(history, historyIndex, snapshot);
    setHistory(nextTimeline.active); setHistoryIndex(nextTimeline.active.length - 1);
    if (persistenceModeRef.current === 'browser_snapshots') writeBrowserHistory(sessionIdRef.current, nextTimeline.active, snapshot.localId);
    setMessages(snapshot.messages); setResponse(snapshot.response); setProcedureStep(snapshot.procedureStep); setAttempts(snapshot.attempts);
    if (nextTimeline.branched) setHistoryNotice('새 진단 분기가 생성되었습니다.');
    persistSnapshot(snapshot);
  }, [history, historyIndex, persistSnapshot]);

  const goBack = useCallback(() => {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1; setHistoryIndex(nextIndex); restoreSnapshot(history[nextIndex]); setHistoryNotice(`진단 단계 ${nextIndex + 1}/${history.length}`);
    if (persistenceModeRef.current === 'browser_snapshots') writeBrowserHistory(sessionIdRef.current, history, history[nextIndex].localId);
  }, [history, historyIndex, restoreSnapshot]);
  const goForward = useCallback(() => {
    if (historyIndex < 0 || historyIndex >= history.length - 1) return;
    const nextIndex = historyIndex + 1; setHistoryIndex(nextIndex); restoreSnapshot(history[nextIndex]); setHistoryNotice(`진단 단계 ${nextIndex + 1}/${history.length}`);
    if (persistenceModeRef.current === 'browser_snapshots') writeBrowserHistory(sessionIdRef.current, history, history[nextIndex].localId);
  }, [history, historyIndex, restoreSnapshot]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey) return;
      if (event.key === 'ArrowLeft') { event.preventDefault(); goBack(); }
      if (event.key === 'ArrowRight') { event.preventDefault(); goForward(); }
    };
    window.addEventListener('keydown', onKeyDown); return () => window.removeEventListener('keydown', onKeyDown);
  }, [goBack, goForward]);

  function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const content = draft.trim(); if (!content) return;
    const nextResponse = analyzeDemoMessage(content);
    const nextMessages = [...messages, { id: makeId(), role: 'user' as const, content }, { id: makeId(), role: 'assistant' as const, content: nextResponse.assistantMessage }];
    commitState({ messages: nextMessages, response: nextResponse, procedureStep: 0, attempts, kind: 'user_message' }); setDraft('');
  }

  function selectPrinter(printerId: string, label: string) {
    if (!response) return;
    const changed = Boolean(response.deviceContext.printerId && response.deviceContext.printerId !== printerId);
    const analyzed = analyzeDemoMessage(response.retainedUserInput, { printerId });
    const nextResponse = changed ? { ...analyzed, evidence: response.evidence } : analyzed;
    const nextMessages = [...messages,
      { id: makeId(), role: 'user' as const, content: changed ? `프린터 변경: ${label}` : label },
      { id: makeId(), role: 'assistant' as const, content: changed ? `QIDI ${label} 기준으로 현재 Evidence와 Wiki 지식을 다시 평가했습니다.` : nextResponse.assistantMessage },
    ];
    commitState({ messages: nextMessages, response: nextResponse, procedureStep, attempts, kind: changed ? 'printer_changed' : 'printer_resolved' });
    setPrinterSelectorOpen(false);
  }

  function selectChoice(value: string, label: string) {
    if (!response) return;
    if (response.followUp?.id === 'printer-model') { setPrinterSelectorOpen(true); return; }
    const nextResponse = applyDemoAnswer(response, value);
    const nextMessages = [...messages, { id: makeId(), role: 'user' as const, content: label }, { id: makeId(), role: 'assistant' as const, content: nextResponse.assistantMessage }];
    commitState({ messages: nextMessages, response: nextResponse, procedureStep: 0, attempts, kind: 'diagnostic_answer' });
  }

  function reEvaluate() {
    if (!response) return;
    setHistoryNotice('Re-evaluating diagnosis · Searching current QIDI knowledge…');
    const nextResponse = reevaluateDiagnosis(response);
    const changed = JSON.stringify({ c: response.candidates, s: response.officialSources }) !== JSON.stringify({ c: nextResponse.candidates, s: nextResponse.officialSources });
    commitState({ messages, response: nextResponse, procedureStep, attempts, kind: 'knowledge_reevaluation' });
    setHistoryNotice(changed ? 'Assessment updated' : 'Assessment unchanged');
  }

  function changeProcedureStep(step: number) { commitState({ messages, response, procedureStep: step, attempts, kind: 'procedure_step' }); }
  function finishProcedure() { if (response) commitState({ messages, response: { ...response, mode: 'resolution', uiTransition: 'ask_resolution' }, procedureStep, attempts, kind: 'procedure_completed' }); }
  function resolveIssue(solved: boolean) {
    if (!response) return;
    if (solved) {
      const nextMessages = [...messages, { id: makeId(), role: 'assistant' as const, content: '해결 결과를 기록했습니다. 이 진단 세션의 요약을 확인할 수 있습니다.' }];
      commitState({ messages: nextMessages, response, procedureStep, attempts, kind: 'resolved' }); return;
    }
    const nextAttempts = attempts + 1;
    const nextResponse = nextAttempts >= 2 ? { ...response, mode: 'escalation' as const, uiTransition: 'open_escalation' as const }
      : { ...analyzeDemoMessage(response.retainedUserInput, { printerId: response.deviceContext.printerId }), candidates: response.candidates.map((candidate, index) => ({ ...candidate, status: index === 0 ? 'failed' as const : 'active' as const })) };
    const nextMessages = [...messages, { id: makeId(), role: 'assistant' as const, content: nextAttempts >= 2 ? '현재 Evidence와 시도 결과를 지원팀 전달용 요약으로 정리했습니다.' : '현재 후보를 낮추고 다음 원인을 확인하겠습니다.' }];
    commitState({ messages: nextMessages, response: nextResponse, procedureStep, attempts: nextAttempts, kind: 'resolution_failed' });
  }

  function resetSession() {
    const sessionId = makeId(); sessionIdRef.current = sessionId; localStorage.setItem('qis-session-id', sessionId);
    persistenceModeRef.current = process.env.NEXT_PUBLIC_VERCEL_ENV ? 'browser_snapshots' : 'pending';
    persistedIdsRef.current.clear(); branchIdsRef.current.clear(); setHistory([]); setHistoryIndex(-1); setHistoryNotice('');
    setMessages([]); setResponse(null); setDraft(''); setProcedureStep(0); setAttempts(0); setDiagnosisOpen(false);
  }

  const summary = useMemo(() => buildSummary(messages, response), [messages, response]);
  async function copySummary() { await navigator.clipboard.writeText(summary); setCopied(true); window.setTimeout(() => setCopied(false), 1400); }
  function downloadSummary() { const url = URL.createObjectURL(new Blob([summary], { type: 'text/plain;charset=utf-8' })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'qis-support-summary.txt'; anchor.click(); URL.revokeObjectURL(url); }

  if (mode === 'idle') return <Landing draft={draft} setDraft={setDraft} submit={submitMessage} />;
  return <main className={`workspace mode-${mode}`}>
    <Header mode={mode} reset={resetSession} canBack={historyIndex > 0} canForward={historyIndex >= 0 && historyIndex < history.length - 1} back={goBack} forward={goForward} refresh={reEvaluate} canRefresh={Boolean(response)} notice={historyNotice}/>
    {response?.uiTransition === 'activate_diagnosis' && <div className="activation-toast"><span /> Diagnostic pattern detected</div>}
    <div className={`workspace-grid ${mode === 'repair' || mode === 'resolution' ? 'with-procedure' : ''}`}>
      <ChatPanel messages={messages} draft={draft} setDraft={setDraft} submit={submitMessage} followUp={mode === 'conversation' || mode === 'diagnostic' ? response?.followUp ?? null : null} onChoice={selectChoice} onPrinterSelect={selectPrinter}/>
      {(mode === 'repair' || mode === 'resolution') && <ProcedurePanel step={procedureStep} setStep={changeProcedureStep} finish={finishProcedure} resolution={mode === 'resolution'} onResolve={resolveIssue}/>} 
      {mode === 'escalation' && <EscalationPanel summary={summary} copied={copied} copy={copySummary} download={downloadSummary}/>} 
      {response && mode !== 'conversation' && mode !== 'escalation' && <DiagnosisPanel response={response} open={diagnosisOpen} close={() => setDiagnosisOpen(false)} changePrinter={() => setPrinterSelectorOpen(true)}/>} 
    </div>
    {response && mode !== 'conversation' && mode !== 'escalation' && <button className="mobile-diagnosis-trigger" onClick={() => setDiagnosisOpen(true)}>진단 상태 보기 <span>⌃</span></button>}
    {printerSelectorOpen && <div className="printer-modal" role="dialog" aria-modal="true" aria-label="QIDI 프린터 선택"><div className="printer-modal-card"><button className="printer-modal-close" onClick={() => setPrinterSelectorOpen(false)} aria-label="닫기">×</button><PrinterSelector onSelect={selectPrinter}/></div></div>}
  </main>;
}

function Landing({ draft, setDraft, submit }: { draft: string; setDraft: (value: string) => void; submit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <main className="landing-shell"><div className="ambient ambient-one"/><div className="ambient ambient-two"/><header className="topbar"><ModuleScaleBrand/><div className="topbar-status"><span className="status-dot"/>QIDI Wiki knowledge connected</div></header><section className="hero"><div className="eyebrow"><span/> QIDI 공식 문서 기반 진단</div><QISLogo/><h1>프린터 문제를 이야기해주세요.</h1><p>증상을 이해하고 원인을 좁힌 뒤,<br className="desktop-break"/> QIDI 공식 기술 문서를 근거로 해결 과정을 안내합니다.</p><Composer draft={draft} setDraft={setDraft} submit={submit} large/><button className="demo-query" onClick={() => setDraft(DEMO_QUERY)}>예시 증상으로 시작하기 <span>→</span></button><div className="trust-row"><span>9개 Wiki 모델</span><i/><span>프린터별 출처 필터</span><i/><span>검증된 공식 링크</span></div></section><footer className="landing-footer"><span>WIKI INDEX</span><p>공식 출처가 검증된 경우에만 QIDI OFFICIAL로 표시합니다.</p></footer></main>;
}
function ModuleScaleBrand() { return <div className="modulescale-brand" aria-label="ModuleScale"><Image src="/brand/modulescale-logo-white.png" alt="ModuleScale" width={1154} height={363} priority/></div>; }
function QISLogo() { return <div className="qis-hero-logo"><Image src="/brand/qis-logo.png" alt="QIS — QIDI Intelligent Support" width={1254} height={1254} priority unoptimized/></div>; }

function Header({ mode, reset, canBack, canForward, back, forward, refresh, canRefresh, notice }: { mode: QISMode; reset: () => void; canBack: boolean; canForward: boolean; back: () => void; forward: () => void; refresh: () => void; canRefresh: boolean; notice: string }) {
  return <header className="workspace-header"><ModuleScaleBrand/><div className="session-state"><span className={`mode-dot dot-${mode}`}/><div><small>SESSION STATE</small><strong>{mode.toUpperCase()}</strong>{notice && <em>{notice}</em>}</div></div><div className="session-controls"><button onClick={back} disabled={!canBack} title="이전 진단 단계" aria-label="이전 진단 단계">←</button><button onClick={forward} disabled={!canForward} title="다음 진단 단계" aria-label="다음 진단 단계">→</button><button onClick={refresh} disabled={!canRefresh} title="현재 Evidence로 진단 재평가" aria-label="진단 재평가">↻</button><button className="text-button" onClick={reset}>새 진단</button></div></header>;
}

function PrinterSelector({ onSelect }: { onSelect: (id: string, label: string) => void }) {
  const [query, setQuery] = useState(''); const results = searchPrinters(query);
  return <div className="printer-selector"><div className="question-kicker"><span/> QIDI PRINTER REGISTRY</div><h2>사용 중인 QIDI 프린터</h2><label><span className="sr-only">모델 검색</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="모델 검색…" autoFocus/></label>{(['current', 'previous'] as const).map((generation) => { const group = results.filter((printer) => printer.generation === generation); if (!group.length) return null; return <section key={generation}><h3>{generation === 'current' ? 'CURRENT GENERATION' : 'OTHER WIKI MODELS'}</h3><div>{group.map((printer) => <button key={printer.id} onClick={() => onSelect(printer.id, printer.canonicalName)}><span><strong>{printer.canonicalName}</strong><small>{printer.wikiNamespace}</small></span><em>{knowledgeStatusLabel(printer.knowledgeStatus)}</em><b>→</b></button>)}</div></section>; })}{!results.length && <p className="printer-empty">일치하는 Wiki 등록 모델이 없습니다.</p>}</div>;
}

function ChatPanel({ messages, draft, setDraft, submit, followUp, onChoice, onPrinterSelect }: { messages: Message[]; draft: string; setDraft: (value:string)=>void; submit:(event:FormEvent<HTMLFormElement>)=>void; followUp: QISResponse['followUp']; onChoice:(value:string,label:string)=>void; onPrinterSelect:(id:string,label:string)=>void }) {
  return <section className="chat-panel"><div className="panel-heading"><span>CONVERSATION</span><small>{messages.length} messages</small></div><div className="message-list">{messages.map((message) => <article className={`message ${message.role}`} key={message.id}><div className="message-role">{message.role === 'user' ? 'YOU' : 'QIS'}</div><p>{message.content}</p></article>)}{followUp?.id === 'printer-model' ? <div className="question-card printer-question"><PrinterSelector onSelect={onPrinterSelect}/></div> : followUp && <div className="question-card"><div className="question-kicker"><span/> GUIDED CHECK · {systemLabels[followUp.system].toUpperCase()}</div><h2>{followUp.question}</h2><div className="choice-list">{followUp.choices.map((choice,index)=><button key={choice.value} onClick={()=>onChoice(choice.value,choice.label)}><small>0{index+1}</small><span>{choice.label}</span><b>→</b></button>)}</div></div>}</div><div className="compact-composer"><Composer draft={draft} setDraft={setDraft} submit={submit}/></div></section>;
}
function Composer({ draft, setDraft, submit, large=false }: { draft:string; setDraft:(value:string)=>void; submit:(event:FormEvent<HTMLFormElement>)=>void; large?:boolean }) { return <form className={`composer ${large?'composer-large':''}`} onSubmit={submit}><label className="sr-only" htmlFor={large?'landing-message':'session-message'}>프린터 문제 설명</label><textarea id={large?'landing-message':'session-message'} value={draft} onChange={(event)=>setDraft(event.target.value)} placeholder="QIDI 프린터의 증상을 설명해주세요." rows={large?3:2}/><div className="composer-footer"><div className="composer-tools"><button type="button" title="V2 예정"><span>＋</span> 사진</button><button type="button"><span>⌁</span> 오류 메시지</button></div><button className="send-button" disabled={!draft.trim()} aria-label="메시지 보내기">↑</button></div></form>; }

function DiagnosisPanel({ response, open, close, changePrinter }: { response: QISResponse; open:boolean; close:()=>void; changePrinter:()=>void }) {
  return <aside className={`diagnosis-panel ${open?'sheet-open':''}`}><button className="sheet-close" onClick={close} aria-label="닫기">×</button><div className="panel-heading"><span>DIAGNOSIS</span><small>QIS ANALYSIS</small></div><button className="device-block device-button" onClick={changePrinter} title="프린터 변경"><small>DEVICE</small><div><span className="device-icon">{response.deviceContext.model?.replace(/[^A-Z0-9]/gi,'').slice(0,4) ?? '?'}</span><div><strong>QIDI {response.deviceContext.model ?? '확인 필요'}</strong><p>{response.deviceContext.knowledgeStatus ? knowledgeStatusLabel(response.deviceContext.knowledgeStatus) : 'Device context pending'} · 변경</p></div></div></button><div className="assessment-block"><small>CURRENT ASSESSMENT</small><strong>{response.classification.primarySystem ? systemLabels[response.classification.primarySystem] : 'System Pending'}</strong><p>{response.classification.primarySystem === 'xy_motion' ? 'VFA · Print Quality' : response.classification.label}</p><span>{response.classification.state.replace('_',' ').toUpperCase()}</span></div><div className="diagnosis-section"><h3>OBSERVED <small>{response.symptoms.length}</small></h3><div className="symptom-chips">{response.symptoms.length ? response.symptoms.map((symptom)=><span key={symptom}><i/> {symptomLabels[symptom] ?? symptom}</span>) : <span className="muted-chip">분류할 증상 확인 중</span>}</div></div><div className="diagnosis-section"><h3>POSSIBLE AREAS</h3><div className="candidate-list">{response.candidates.length ? response.candidates.map((candidate)=><div className={`candidate candidate-${candidate.status}`} key={candidate.cause}><div><span>{candidate.status==='failed'?'FAILED':candidate.matchLevel.toUpperCase()}</span><strong>{candidate.label}</strong></div><div className="match-bars">{[1,2,3].map((bar)=><i className={candidate.score*3>=bar?'active':''} key={bar}/>)}</div></div>) : <p className="empty-state">분류 후 가능한 영역을 표시합니다.</p>}</div></div><div className="diagnosis-section"><h3>EVIDENCE <small>{response.evidence.length}</small></h3><div className="evidence-list">{response.evidence.length ? response.evidence.map((item,index)=><span key={`${item.label}-${index}`}>{symptomLabels[item.label] ?? item.label}</span>) : <p className="empty-state">아직 확인된 Evidence가 없습니다.</p>}</div></div><div className="source-separation"><div><span className="analysis-badge">QIS ANALYSIS</span><p>사용자가 제공한 증상과 현재 진단 상태를 기반으로 한 QIS의 분석입니다. QIDI 공식 지침과 별개입니다.</p></div>{response.officialSources.length ? <div className="official-sources"><span>QIDI OFFICIAL</span><strong>{response.deviceContext.model} · verified sources</strong>{response.officialSources.map((source)=><a key={source.id} href={source.url} target="_blank" rel="noreferrer"><b>{source.title}</b><small>{source.section}</small>{source.excerpt && <p>{source.excerpt}</p>}<em>원문 열기 ↗</em></a>)}</div> : <div className="official-empty"><span>QIDI OFFICIAL</span><strong>No verified source yet</strong><p>QIS는 현재 프린터의 공식 문서가 확인되기 전까지 QIDI 공식 해결 절차를 생성하지 않습니다.</p></div>}</div></aside>;
}

function ProcedurePanel({ step, setStep, finish, resolution, onResolve }: { step:number; setStep:(step:number)=>void; finish:()=>void; resolution:boolean; onResolve:(solved:boolean)=>void }) {
  if (resolution) return <section className="procedure-panel resolution-panel"><div className="resolution-mark">✓</div><span className="procedure-label">RESOLUTION CHECK</span><h2>문제가 해결되었나요?</h2><p>응답은 세션에 기록되고, 미해결 시 다음 후보 원인으로 진단이 계속됩니다.</p><div className="resolution-actions"><button className="primary-action" onClick={()=>onResolve(true)}>해결되었습니다</button><button className="secondary-action" onClick={()=>onResolve(false)}>아직 해결되지 않았습니다</button></div></section>;
  const current = PROCEDURE_STEPS[step]; return <section className="procedure-panel"><div className="procedure-top"><div><span className="procedure-label">DEMO PROCEDURE</span><small>공식 Source는 우측 패널에서 확인</small></div><strong>STEP {String(step+1).padStart(2,'0')} <i/> {String(PROCEDURE_STEPS.length).padStart(2,'0')}</strong></div><div className={`procedure-visual ${current.tone}`}><div className="visual-grid"/><span>{step+1}</span><small>WIKI ASSET SLOT</small></div><div className="procedure-copy"><small>{current.kicker}</small><h2>{current.title}</h2><p>{current.body}</p></div><div className="demo-warning"><span>!</span><p><strong>Development demo</strong> 이 절차 뷰는 아직 실제 공식 절차와 연결되지 않았습니다.</p></div><div className="procedure-nav"><button onClick={()=>setStep(Math.max(0,step-1))} disabled={step===0}>← 이전</button><div>{PROCEDURE_STEPS.map((_,index)=><i className={index===step?'active':''} key={index}/>)}</div>{step<PROCEDURE_STEPS.length-1?<button className="primary-action" onClick={()=>setStep(step+1)}>완료 & 다음 →</button>:<button className="primary-action" onClick={finish}>절차 완료 →</button>}</div></section>;
}
function EscalationPanel({ summary, copied, copy, download }: { summary:string; copied:boolean; copy:()=>void; download:()=>void }) { return <section className="escalation-panel"><span className="procedure-label">ESCALATION</span><h1>지원팀 전달용 요약이 준비되었습니다.</h1><p>공식 지식으로 해결되지 않은 세션의 기기, 증상, 답변과 시도 결과를 한 번에 전달할 수 있습니다.</p><pre>{summary}</pre><div><button className="primary-action" onClick={copy}>{copied?'복사됨':'요약 복사'}</button><button className="secondary-action" onClick={download}>텍스트 다운로드</button></div></section>; }
function buildSummary(messages: Message[], response: QISResponse | null) { const answers = messages.filter((message)=>message.role==='user').map((message)=>`- ${message.content}`).join('\n'); return `QIS SUPPORT SUMMARY\n\nPrinter: ${response?.deviceContext.model ?? 'Unknown'}\nFirmware: ${response?.deviceContext.firmware ?? 'Not provided'}\nSystem: ${response?.system ?? 'Unknown'}\nSymptoms: ${response?.symptoms.join(', ') || 'Unclassified'}\n\nUser inputs:\n${answers || '- None'}\n\nCandidate causes:\n${response?.candidates.map((candidate)=>`- ${candidate.label}: ${candidate.status}`).join('\n') || '- None'}\n\nOfficial Wiki sources:\n${response?.officialSources.length ? response.officialSources.map((source)=>`- ${source.title}: ${source.url}`).join('\n') : '- No verified source for the selected printer'}`; }
