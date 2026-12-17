export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',  // images can be large
    },
  },
}

export default async function handler(req, res) {
  // Same-origin only: no CORS headers, so other websites cannot call this from a browser
  if (req.method !== 'POST') return res.status(405).end()

  // Only signed-in users may spend the Anthropic key: verify the Supabase access token
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return res.status(401).json({ error: 'login_required' })
  try {
    const u = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
    })
    if (!u.ok) return res.status(401).json({ error: 'login_required' })
  } catch {
    return res.status(503).json({ error: 'auth_unavailable' })
  }

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set' })

  const { prompt, imageBase64 } = req.body || {}
  if (!prompt || typeof prompt !== 'string') return res.status(400).json({ error: 'prompt required' })
  if (prompt.length > 6000) return res.status(413).json({ error: 'prompt too long' })
  if (imageBase64 && (typeof imageBase64 !== 'string' || imageBase64.length > 7_000_000)) return res.status(413).json({ error: 'image too large' })

  const messages = imageBase64
    ? [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } },
        { type: 'text', text: prompt }
      ]}]
    : [{ role: 'user', content: prompt }]

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 900, messages }),
    })

    const data = await r.json()
    if (!r.ok) return res.status(r.status).json({ error: data?.error?.message || 'API error' })
    return res.json({ text: data.content?.[0]?.text || '' })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
