/** Shown instantly while a page's code and data load, so navigation never feels frozen. */
export default function Loading() {
  return (
    <div className="page-wrapper" aria-busy="true" aria-label="Loading">
      <div className="ds-shiny" style={{ fontWeight: 600, marginBottom: 14 }}>Loading the latest from your team…</div>
      <div className="ds-sk" style={{ height: 30, width: 280, maxWidth: '70%', marginBottom: 8 }} />
      <div className="ds-sk" style={{ height: 16, width: 380, maxWidth: '85%', marginBottom: 22 }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 16 }}>
        {[0, 1, 2, 3].map(i => <div key={i} className="ds-sk" style={{ height: 96, borderRadius: 16 }} />)}
      </div>
      <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {[62, 48, 70, 55, 40, 66].map(w => (
          <div key={w} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <div className="ds-sk" style={{ width: 18, height: 18, borderRadius: '50%' }} />
            <div style={{ flex: 1 }}><div className="ds-sk" style={{ height: 12, width: `${w}%`, marginBottom: 6 }} /><div className="ds-sk" style={{ height: 10, width: '30%' }} /></div>
          </div>
        ))}
      </div>
    </div>
  );
}
