// Viva Wallet webhook: GET = endpoint verification, POST = "Transaction Payment Created" (EventTypeId 1796).
// The payload is never trusted by itself: the transaction is re-fetched from Viva and checked before credits are added.
import { adminClient } from '../../../lib/server/auth'
import { getTransaction, webhookKey } from '../../../lib/server/viva'

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try { return res.status(200).json(await webhookKey()) } catch { return res.status(500).end() }
  }
  if (req.method !== 'POST') return res.status(405).end()

  const ev = req.body || {}
  const d = ev.EventData || {}
  if (ev.EventTypeId !== 1796 || d.StatusId !== 'F' || !d.TransactionId) return res.status(200).json({ ok: true, ignored: true })

  try {
    const db = adminClient()
    const tx = await getTransaction(d.TransactionId)
    const orderCode = String(tx.orderCode ?? d.OrderCode)
    const { data: order } = await db.from('ai_orders').select('amount_cents,status').eq('order_code', orderCode).maybeSingle()
    if (!order) return res.status(200).json({ ok: true, unknown_order: true })   // not ours
    const paidCents = Math.round(Number(tx.amount) * 100)
    if (tx.statusId !== 'F' || String(tx.orderCode) !== orderCode || paidCents !== order.amount_cents) {
      return res.status(200).json({ ok: true, mismatch: true })
    }
    await db.rpc('complete_ai_order', { p_order: orderCode, p_tx: String(d.TransactionId) })
    return res.status(200).json({ ok: true })
  } catch (e) {
    return res.status(500).json({ error: 'retry' })   // non-2xx makes Viva retry
  }
}
