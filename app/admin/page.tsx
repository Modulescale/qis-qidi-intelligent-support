import { getKnowledgeStats } from '@/lib/knowledge/qidi-index';
import { knowledgeStatusLabel, PRINTER_REGISTRY } from '@/lib/printers/registry';

export default function AdminPage() {
  const knowledge = getKnowledgeStats();
  const indexed = PRINTER_REGISTRY.filter((printer) => printer.knowledgeStatus === 'indexed').length;
  const metrics = [
    ['Documents', String(knowledge.stats.documents)], ['Chunks', String(knowledge.stats.chunks)],
    ['Models', String(PRINTER_REGISTRY.length)], ['Indexed', String(indexed)],
    ['Failed', String(knowledge.stats.failed)], ['Last sync', knowledge.generatedAt ? new Date(knowledge.generatedAt).toISOString().slice(0, 10) : 'Never'],
  ];
  return <main className="admin-shell"><header><div><span>QIS / KNOWLEDGE OPERATIONS</span><h1>Knowledge Status</h1></div><div className="admin-demo">LIVE WIKI INDEX</div></header>
    <section className="admin-source"><div><small>SOURCE</small><h2>QIDI Official Wiki</h2><p>https://wiki.qidi3d.com</p></div><div><span className="status-dot"/> Verified static index connected</div></section>
    <section className="metric-grid">{metrics.map(([label,value])=><article key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
    <section className="admin-table"><div><h2>Printer coverage</h2><span>{PRINTER_REGISTRY.length} registered models</span></div>{PRINTER_REGISTRY.map((printer) => { const stats = knowledge.byPrinter[printer.id] ?? { documents: 0, chunks: 0 }; return <article key={printer.id}><strong>QIDI {printer.canonicalName}</strong><span>{printer.wikiNamespace}</span><span>{stats.documents} docs · {stats.chunks} chunks</span><b className={printer.knowledgeStatus === 'indexed' ? 'ready' : ''}>{knowledgeStatusLabel(printer.knowledgeStatus).toUpperCase()}</b></article>; })}</section>
    <section className="admin-empty"><span>RETRIEVAL POLICY</span><h2>Exact model first</h2><p>현재 프린터와 일치하는 namespace만 QIDI OFFICIAL로 반환합니다. Software·Filament 공통 지식은 별도 scope로 보존됩니다.</p></section>
  </main>;
}
