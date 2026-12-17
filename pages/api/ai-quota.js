import { getUser, adminClient, today } from '../../lib/server/auth'
import { FREE_PER_DAY, PACKS } from '../../lib/packs'
import { vivaConfigured } from '../../lib/server/viva'

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  let user
  try { user = await getUser(req) } catch { return res.status(503).json({ error: 'auth_unavailable' }) }
  if (!user) return res.status(401).json({ error: 'login_required' })
  const db = adminClient()
  if (!db) return res.status(500).json({ error: 'quota_not_configured' })
  const [u, c] = await Promise.all([
    db.from('ai_usage').select('used').eq('user_id', user.id).eq('day', today()).maybeSingle(),
    db.from('ai_credits').select('balance').eq('user_id', user.id).maybeSingle(),
  ])
  res.setHeader('Cache-Control', 'no-store')
  return res.json({
    limit: FREE_PER_DAY,
    freeLeft: Math.max(0, FREE_PER_DAY - (u.data?.used || 0)),
    credits: c.data?.balance || 0,
    payEnabled: vivaConfigured(),
    packs: PACKS.map(p => ({ id: p.id, credits: p.credits, cents: p.cents, label: p.label })),
  })
}
