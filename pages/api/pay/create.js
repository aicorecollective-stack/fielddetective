import { getUser, adminClient } from '../../../lib/server/auth'
import { PACKS } from '../../../lib/packs'
import { createOrder, vivaConfigured } from '../../../lib/server/viva'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  if (!vivaConfigured()) return res.status(503).json({ error: 'payments_disabled' })
  let user
  try { user = await getUser(req) } catch { return res.status(503).json({ error: 'auth_unavailable' }) }
  if (!user) return res.status(401).json({ error: 'login_required' })

  const pack = PACKS.find(p => p.id === req.body?.packId)   // price always comes from the server, never the client
  if (!pack) return res.status(400).json({ error: 'unknown_pack' })
  const lang = req.body?.lang === 'el' ? 'el' : 'en'

  try {
    const db = adminClient()
    const { data: au } = await db.auth.admin.getUserById(user.id)
    const o = await createOrder({
      cents: pack.cents, email: au?.user?.email, lang,
      merchantTrns: `fd-${pack.id}-${user.id.slice(0, 8)}`,
      description: `FieldDetective — ${pack.label[lang]}`,
    })
    const { error } = await db.from('ai_orders').insert({
      order_code: o.orderCode, user_id: user.id, pack_id: pack.id, credits: pack.credits, amount_cents: pack.cents,
    })
    if (error) throw error
    return res.json({ url: o.url })
  } catch (e) {
    return res.status(502).json({ error: 'payment_error' })
  }
}
