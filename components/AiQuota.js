import { useEffect, useState } from 'react'
import { authHeaders } from '../lib/supabase'

// Shows today's free AI uses + paid credits, and lets the user buy more (Viva Smart Checkout).
export default function AiQuota({ lang, compact = false }) {
  const el = lang === 'el'
  const [q, setQ] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)

  const load = async () => {
    try {
      const r = await fetch('/api/ai-quota', { headers: await authHeaders() })
      if (r.ok) setQ(await r.json())
    } catch {}
  }
  useEffect(() => { load() }, [])

  const buy = async (packId) => {
    setBusy(packId); setErr(null)
    try {
      const r = await fetch('/api/pay/create', { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ packId, lang }) })
      const d = await r.json()
      if (!r.ok || !d.url) throw new Error(d.error || 'error')
      window.location.href = d.url
    } catch {
      setErr(el ? 'Η πληρωμή δεν είναι διαθέσιμη αυτή τη στιγμή.' : 'Payment is not available right now.')
      setBusy(null)
    }
  }

  if (!q) return null
  const euro = (c) => (c / 100).toFixed(2).replace('.', el ? ',' : '.') + ' €'
  return (
    <div style={{background:'#1e293b',border:'1px solid #334155',borderRadius:'12px',padding:'12px 14px',margin:'12px 0'}}>
      <div style={{color:'#e2e8f0',fontSize:'13px',fontWeight:'600'}}>
        🤖 {el ? 'Αναγνωρίσεις AI' : 'AI identifications'}
      </div>
      <div style={{color:'#94a3b8',fontSize:'12px',marginTop:'4px'}}>
        {el ? `Σήμερα: ${q.freeLeft}/${q.limit} δωρεάν` : `Today: ${q.freeLeft}/${q.limit} free`} · {el ? `${q.credits} επιπλέον` : `${q.credits} extra`}
      </div>
      {q.payEnabled && (!compact || q.freeLeft === 0) && (
        <div style={{display:'flex',flexDirection:'column',gap:'8px',marginTop:'10px'}}>
          {q.packs.map(p => (
            <button key={p.id} onClick={() => buy(p.id)} disabled={!!busy}
              style={{background:'linear-gradient(135deg,#d4a853,#b8882f)',border:'none',color:'#0f172a',padding:'11px',borderRadius:'10px',fontWeight:'700',fontSize:'13px',cursor:'pointer',opacity:busy&&busy!==p.id?0.5:1}}>
              {busy === p.id ? '…' : `${p.label[lang] || p.label.en} · ${euro(p.cents)}`}
            </button>
          ))}
          <div style={{color:'#64748b',fontSize:'11px'}}>{el ? 'Πληρωμή με κάρτα μέσω Viva. Οι επιπλέον αναγνωρίσεις δεν λήγουν.' : 'Card payment via Viva. Extra identifications do not expire.'}</div>
        </div>
      )}
      {err && <div style={{color:'#fca5a5',fontSize:'12px',marginTop:'8px'}}>{err}</div>}
    </div>
  )
}
