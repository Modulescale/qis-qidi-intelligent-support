const metrics = [['Documents','0'],['Sections','0'],['Chunks','0'],['Indexed','0'],['Failed','0'],['Last sync','Never']];
export default function AdminPage() {
  return <main className="admin-shell"><header><div><span>QIS / KNOWLEDGE OPERATIONS</span><h1>Knowledge Status</h1></div><div className="admin-demo">DEMO MODE</div></header>
    <section className="admin-source"><div><small>SOURCE</small><h2>QIDI Wiki</h2><p>https://wiki.qidi3d.com</p></div><div><span className="status-dot"/> Awaiting first verified sync</div></section>
    <section className="metric-grid">{metrics.map(([label,value])=><article key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
    <section className="admin-table"><div><h2>Printer coverage</h2><span>1 target</span></div><article><strong>QIDI Q2</strong><span>Schema ready</span><span>Knowledge not indexed</span><b>OFFICIAL CLAIMS OFF</b></article></section>
    <section className="admin-empty"><span>UNRESOLVED QUERIES</span><h2>아직 수집된 항목이 없습니다.</h2><p>실제 세션 API와 데이터베이스 연결 후 낮은 Knowledge Match 쿼리가 이곳에 집계됩니다.</p></section>
  </main>;
}
