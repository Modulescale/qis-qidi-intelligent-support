'use client';

import Image from 'next/image';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { analyzeDemoMessage, applyDemoAnswer, DEMO_QUERY } from '@/lib/qis/demo-engine';
import { isQISResponse } from '@/lib/qis/contracts';
import type { QISMode, QISResponse } from '@/lib/qis/contracts';

type Message = { id: string; role: 'user' | 'assistant'; content: string };
type StoredSession = { messages: Message[]; response: QISResponse | null; procedureStep: number; attempts: number };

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

function makeId() { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

export function QISApp() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [response, setResponse] = useState<QISResponse | null>(null);
  const [draft, setDraft] = useState('');
  const [procedureStep, setProcedureStep] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const mode: QISMode = response?.mode ?? 'idle';

  useEffect(() => {
    try {
      const saved = localStorage.getItem('qis-demo-session');
      if (!saved) return;
      const session = JSON.parse(saved) as StoredSession;
      if (session.response && !isQISResponse(session.response)) {
        localStorage.removeItem('qis-demo-session');
        return;
      }
      // Browser storage is the external demo session source; hydrate it once.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMessages(session.messages ?? []); setResponse(session.response ?? null);
      setProcedureStep(session.procedureStep ?? 0); setAttempts(session.attempts ?? 0);
    } catch { localStorage.removeItem('qis-demo-session'); }
  }, []);

  useEffect(() => {
    const session: StoredSession = { messages, response, procedureStep, attempts };
    localStorage.setItem('qis-demo-session', JSON.stringify(session));
  }, [messages, response, procedureStep, attempts]);

  function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;
    const next = analyzeDemoMessage(content);
    setMessages((current) => [...current, { id: makeId(), role: 'user', content }, { id: makeId(), role: 'assistant', content: next.assistantMessage }]);
    setResponse(next); setDraft('');
  }

  function selectChoice(value: string, label: string) {
    if (!response) return;
    if (response.followUp?.id === 'printer-model') {
      if (value !== 'q2') {
        const unsupported = { ...response, assistantMessage: '현재 QIS V1은 Q2 공식 지원 데이터를 우선 제공합니다. 선택한 모델에 대해 근거 없는 해결 방법을 생성하지 않습니다.' };
        setMessages((current) => [...current, { id: makeId(), role: 'user', content: label }, { id: makeId(), role: 'assistant', content: unsupported.assistantMessage }]);
        setResponse(unsupported); return;
      }
      const next = analyzeDemoMessage(response.retainedUserInput, { printerModel: 'Q2' });
      setMessages((current) => [...current, { id: makeId(), role: 'user', content: label }, { id: makeId(), role: 'assistant', content: next.assistantMessage }]);
      setResponse(next); return;
    }
    const next = applyDemoAnswer(response, value);
    setMessages((current) => [...current, { id: makeId(), role: 'user', content: label }, { id: makeId(), role: 'assistant', content: next.assistantMessage }]);
    setResponse(next); setProcedureStep(0);
  }

  function finishProcedure() { if (response) setResponse({ ...response, mode: 'resolution', uiTransition: 'ask_resolution' }); }
  function resolveIssue(solved: boolean) {
    if (!response) return;
    if (solved) {
      setMessages((current) => [...current, { id: makeId(), role: 'assistant', content: '해결 결과를 기록했습니다. 이 데모 세션의 진단 요약을 확인할 수 있습니다.' }]);
      return;
    }
    const nextAttempts = attempts + 1; setAttempts(nextAttempts);
    if (nextAttempts >= 2) setResponse({ ...response, mode: 'escalation', uiTransition: 'open_escalation' });
    else {
      setMessages((current) => [...current, { id: makeId(), role: 'assistant', content: '현재 후보를 낮추고 다음 원인을 확인하겠습니다.' }]);
      setResponse({ ...analyzeDemoMessage(DEMO_QUERY), candidates: response.candidates.map((candidate, index) => ({ ...candidate, status: index === 0 ? 'failed' : 'active' })) });
    }
  }

  function resetSession() {
    setMessages([]); setResponse(null); setDraft(''); setProcedureStep(0); setAttempts(0); setDiagnosisOpen(false);
    localStorage.removeItem('qis-demo-session');
  }

  const summary = useMemo(() => buildSummary(messages, response), [messages, response]);
  async function copySummary() { await navigator.clipboard.writeText(summary); setCopied(true); window.setTimeout(() => setCopied(false), 1400); }
  function downloadSummary() {
    const url = URL.createObjectURL(new Blob([summary], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'qis-support-summary.txt'; anchor.click(); URL.revokeObjectURL(url);
  }

  if (mode === 'idle') return <Landing draft={draft} setDraft={setDraft} submit={submitMessage} />;

  return (
    <main className={`workspace mode-${mode}`}>
      <Header mode={mode} reset={resetSession} />
      {response?.uiTransition === 'activate_diagnosis' && <div className="activation-toast"><span /> Diagnostic pattern detected</div>}
      <div className={`workspace-grid ${mode === 'repair' || mode === 'resolution' ? 'with-procedure' : ''}`}>
        <ChatPanel messages={messages} draft={draft} setDraft={setDraft} submit={submitMessage} followUp={mode === 'conversation' || mode === 'diagnostic' ? response?.followUp ?? null : null} onChoice={selectChoice} />
        {(mode === 'repair' || mode === 'resolution') && <ProcedurePanel step={procedureStep} setStep={setProcedureStep} finish={finishProcedure} resolution={mode === 'resolution'} onResolve={resolveIssue} />}
        {mode === 'escalation' && <EscalationPanel summary={summary} copied={copied} copy={copySummary} download={downloadSummary} />}
        {response && mode !== 'conversation' && mode !== 'escalation' && <DiagnosisPanel response={response} open={diagnosisOpen} close={() => setDiagnosisOpen(false)} />}
      </div>
      {response && mode !== 'conversation' && mode !== 'escalation' && <button className="mobile-diagnosis-trigger" onClick={() => setDiagnosisOpen(true)}>진단 상태 보기 <span>⌃</span></button>}
    </main>
  );
}

function Landing({ draft, setDraft, submit }: { draft: string; setDraft: (value: string) => void; submit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <main className="landing-shell"><div className="ambient ambient-one"/><div className="ambient ambient-two"/>
    <header className="topbar"><ModuleScaleBrand/><div className="topbar-status"><span className="status-dot"/>Q2 support preview</div></header>
    <section className="hero"><div className="eyebrow"><span/> QIDI 공식 문서 기반 진단</div><QISLogo/>
      <h1>프린터 문제를 이야기해주세요.</h1><p>증상을 이해하고 원인을 좁힌 뒤,<br className="desktop-break"/> QIDI 공식 기술 문서를 근거로 해결 과정을 안내합니다.</p>
      <Composer draft={draft} setDraft={setDraft} submit={submit} large/>
      <button className="demo-query" onClick={() => setDraft(DEMO_QUERY)}>예시 증상으로 시작하기 <span>→</span></button>
      <div className="trust-row"><span>Q2 우선 지원</span><i/><span>공식 출처 표시</span><i/><span>모르면 모른다고 답변</span></div>
    </section><footer className="landing-footer"><span>DEMO MODE</span><p>Knowledge backend가 연결되기 전까지 공식 지침으로 표시하지 않습니다.</p></footer></main>;
}

function ModuleScaleBrand() {
  return <div className="modulescale-brand" aria-label="ModuleScale"><Image src="/brand/modulescale-logo-white.png" alt="ModuleScale" width={1154} height={363} priority/></div>;
}

function QISLogo() {
  return <div className="qis-hero-logo"><Image src="/brand/qis-logo.png" alt="QIS — QIDI Intelligent Support" width={1254} height={1254} priority unoptimized/></div>;
}

function Header({ mode, reset }: { mode: QISMode; reset: () => void }) {
  return <header className="workspace-header"><ModuleScaleBrand/><div className="session-state"><span className={`mode-dot dot-${mode}`}/><div><small>SESSION STATE</small><strong>{mode.toUpperCase()}</strong></div></div><button className="text-button" onClick={reset}>새 진단</button></header>;
}

function ChatPanel({ messages, draft, setDraft, submit, followUp, onChoice }: { messages: Message[]; draft: string; setDraft: (value:string)=>void; submit:(event:FormEvent<HTMLFormElement>)=>void; followUp: QISResponse['followUp']; onChoice:(value:string,label:string)=>void }) {
  return <section className="chat-panel"><div className="panel-heading"><span>CONVERSATION</span><small>{messages.length} messages</small></div>
    <div className="message-list">{messages.map((message) => <article className={`message ${message.role}`} key={message.id}><div className="message-role">{message.role === 'user' ? 'YOU' : 'QIS'}</div><p>{message.content}</p></article>)}
      {followUp && <div className="question-card"><div className="question-kicker"><span/> GUIDED CHECK · {systemLabels[followUp.system].toUpperCase()}</div><h2>{followUp.question}</h2><div className="choice-list">{followUp.choices.map((choice,index)=><button key={choice.value} onClick={()=>onChoice(choice.value,choice.label)}><small>0{index+1}</small><span>{choice.label}</span><b>→</b></button>)}</div></div>}
    </div><div className="compact-composer"><Composer draft={draft} setDraft={setDraft} submit={submit}/></div></section>;
}

function Composer({ draft, setDraft, submit, large=false }: { draft:string; setDraft:(value:string)=>void; submit:(event:FormEvent<HTMLFormElement>)=>void; large?:boolean }) {
  return <form className={`composer ${large?'composer-large':''}`} onSubmit={submit}><label className="sr-only" htmlFor={large?'landing-message':'session-message'}>프린터 문제 설명</label>
    <textarea id={large?'landing-message':'session-message'} value={draft} onChange={(event)=>setDraft(event.target.value)} placeholder="QIDI 프린터의 증상을 설명해주세요." rows={large?3:2}/>
    <div className="composer-footer"><div className="composer-tools"><button type="button" title="V2 예정"><span>＋</span> 사진</button><button type="button"><span>⌁</span> 오류 메시지</button></div><button className="send-button" disabled={!draft.trim()} aria-label="메시지 보내기">↑</button></div></form>;
}

function DiagnosisPanel({ response, open, close }: { response: QISResponse; open:boolean; close:()=>void }) {
  return <aside className={`diagnosis-panel ${open?'sheet-open':''}`}><button className="sheet-close" onClick={close} aria-label="닫기">×</button>
    <div className="panel-heading"><span>DIAGNOSIS</span><small>QIS ANALYSIS</small></div>
    <div className="device-block"><small>DEVICE</small><div><span className="device-icon">{response.deviceContext.model ?? '?'}</span><div><strong>QIDI {response.deviceContext.model ?? '확인 필요'}</strong><p>{response.deviceContext.resolution === 'resolved' ? 'Device context resolved' : 'Device context pending'}</p></div></div></div>
    <div className="assessment-block"><small>CURRENT ASSESSMENT</small><strong>{response.classification.primarySystem ? systemLabels[response.classification.primarySystem] : 'System Pending'}</strong><p>{response.classification.primarySystem === 'xy_motion' ? 'VFA · Print Quality' : response.classification.label}</p><span>{response.classification.state.replace('_',' ').toUpperCase()}</span></div>
    <div className="diagnosis-section"><h3>OBSERVED <small>{response.symptoms.length}</small></h3><div className="symptom-chips">{response.symptoms.length ? response.symptoms.map((symptom)=><span key={symptom}><i/> {symptomLabels[symptom] ?? symptom}</span>) : <span className="muted-chip">분류할 증상 확인 중</span>}</div></div>
    <div className="diagnosis-section"><h3>POSSIBLE AREAS</h3><div className="candidate-list">{response.candidates.length ? response.candidates.map((candidate)=><div className={`candidate candidate-${candidate.status}`} key={candidate.cause}><div><span>{candidate.status==='failed'?'FAILED':candidate.matchLevel.toUpperCase()}</span><strong>{candidate.label}</strong></div><div className="match-bars">{[1,2,3].map((bar)=><i className={candidate.score*3>=bar?'active':''} key={bar}/>)}</div></div>) : <p className="empty-state">분류 후 가능한 영역을 표시합니다.</p>}</div></div>
    <div className="diagnosis-section"><h3>EVIDENCE <small>{response.evidence.length}</small></h3><div className="evidence-list">{response.evidence.length ? response.evidence.map((item,index)=><span key={`${item.label}-${index}`}>{symptomLabels[item.label] ?? item.label}</span>) : <p className="empty-state">아직 확인된 Evidence가 없습니다.</p>}</div></div>
    <div className="source-separation"><div><span className="analysis-badge">QIS ANALYSIS</span><p>사용자가 제공한 증상과 현재 진단 상태를 기반으로 한 QIS의 분석입니다. QIDI 공식 지침과 별개입니다.</p></div><div className="official-empty"><span>QIDI OFFICIAL</span><strong>No verified source yet</strong><p>QIS는 공식 문서가 확인되기 전까지 QIDI 공식 해결 절차를 생성하지 않습니다.</p></div></div>
  </aside>;
}

function ProcedurePanel({ step, setStep, finish, resolution, onResolve }: { step:number; setStep:(step:number)=>void; finish:()=>void; resolution:boolean; onResolve:(solved:boolean)=>void }) {
  if (resolution) return <section className="procedure-panel resolution-panel"><div className="resolution-mark">✓</div><span className="procedure-label">RESOLUTION CHECK</span><h2>문제가 해결되었나요?</h2><p>응답은 세션에 기록되고, 미해결 시 다음 후보 원인으로 진단이 계속됩니다.</p><div className="resolution-actions"><button className="primary-action" onClick={()=>onResolve(true)}>해결되었습니다</button><button className="secondary-action" onClick={()=>onResolve(false)}>아직 해결되지 않았습니다</button></div></section>;
  const current = PROCEDURE_STEPS[step];
  return <section className="procedure-panel"><div className="procedure-top"><div><span className="procedure-label">DEMO PROCEDURE</span><small>공식 QIDI 지침 아님</small></div><strong>STEP {String(step+1).padStart(2,'0')} <i/> {String(PROCEDURE_STEPS.length).padStart(2,'0')}</strong></div>
    <div className={`procedure-visual ${current.tone}`}><div className="visual-grid"/><span>{step+1}</span><small>WIKI ASSET SLOT</small></div>
    <div className="procedure-copy"><small>{current.kicker}</small><h2>{current.title}</h2><p>{current.body}</p></div>
    <div className="demo-warning"><span>!</span><p><strong>Development demo</strong> 실제 Knowledge Source 연결 전까지 이 내용을 정비 지침으로 사용하지 마세요.</p></div>
    <div className="procedure-nav"><button onClick={()=>setStep(Math.max(0,step-1))} disabled={step===0}>← 이전</button><div>{PROCEDURE_STEPS.map((_,index)=><i className={index===step?'active':''} key={index}/>)}</div>{step<PROCEDURE_STEPS.length-1?<button className="primary-action" onClick={()=>setStep(step+1)}>완료 & 다음 →</button>:<button className="primary-action" onClick={finish}>절차 완료 →</button>}</div>
  </section>;
}

function EscalationPanel({ summary, copied, copy, download }: { summary:string; copied:boolean; copy:()=>void; download:()=>void }) {
  return <section className="escalation-panel"><span className="procedure-label">ESCALATION</span><h1>지원팀 전달용 요약이 준비되었습니다.</h1><p>공식 지식으로 해결되지 않은 세션의 기기, 증상, 답변과 시도 결과를 한 번에 전달할 수 있습니다.</p><pre>{summary}</pre><div><button className="primary-action" onClick={copy}>{copied?'복사됨':'요약 복사'}</button><button className="secondary-action" onClick={download}>텍스트 다운로드</button></div></section>;
}

function buildSummary(messages: Message[], response: QISResponse | null) {
  const answers = messages.filter((message)=>message.role==='user').map((message)=>`- ${message.content}`).join('\n');
  return `QIS SUPPORT SUMMARY\n\nPrinter: ${response?.deviceContext.model ?? 'Unknown'}\nFirmware: ${response?.deviceContext.firmware ?? 'Not provided'}\nSystem: ${response?.system ?? 'Unknown'}\nSymptoms: ${response?.symptoms.join(', ') || 'Unclassified'}\n\nUser inputs:\n${answers || '- None'}\n\nCandidate causes:\n${response?.candidates.map((candidate)=>`- ${candidate.label}: ${candidate.status}`).join('\n') || '- None'}\n\nOfficial Wiki sources:\n${response?.officialSources.length ? response.officialSources.map((source)=>`- ${source.title}: ${source.url}`).join('\n') : '- No official source connected (DEMO MODE)'}`;
}
