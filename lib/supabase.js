import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true }
})

export const getProfile = async (userId) => {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
  return { data, error }
}

export const updateProfile = async (userId, updates) => {
  const { data, error } = await supabase.from('profiles')
    .update({ ...updates, updated_at: new Date() }).eq('id', userId).select().single()
  return { data, error }
}

export const uploadFinds = async (userId, finds) => {
  const rows = finds.map(f => ({
    user_id: userId, local_id: f.id, name: f.name, category: f.category,
    depth: f.depth, notes: f.notes, rarity: f.rarity, lat: f.lat, lng: f.lng,
    // _meta carries fields that have no dedicated column (no schema change needed); photos are not uploaded
    date: f.date, ai_data: { ...(f.aiData || {}), _meta: { sessionId: f.sessionId ?? null, soil: f.soil || '' } },
  }))
  return await supabase.from('finds').upsert(rows, { onConflict: 'user_id,local_id' })
}

export const uploadSessions = async (userId, sessions) => {
  const rows = sessions.map(s => ({
    user_id: userId, local_id: s.id, name: s.name, date: s.date,
    duration: s.duration, distance: s.distance, location: s.location,
    finds_count: s.finds, route: s.route || [],
  }))
  return await supabase.from('sessions').upsert(rows, { onConflict: 'user_id,local_id' })
}

// ── Restore from cloud ──────────────────────────────────────────────────────
export const downloadAll = async (userId) => {
  const [f, s] = await Promise.all([
    supabase.from('finds').select('*').eq('user_id', userId),
    supabase.from('sessions').select('*').eq('user_id', userId),
  ])
  if (f.error) throw f.error
  if (s.error) throw s.error
  const finds = (f.data || []).map(r => {
    const { _meta, ...ai } = r.ai_data || {}
    const aiData = Object.keys(ai).length ? ai : null
    return {
      id: r.local_id, name: r.name, category: r.category, depth: r.depth || 0, notes: r.notes || '',
      rarity: r.rarity || 1, lat: r.lat, lng: r.lng, date: r.date,
      sessionId: _meta?.sessionId ?? null, soil: _meta?.soil || '',
      photo: null, aiData, aiResult: aiData ? `${aiData.name} — ${aiData.period}` : '',
    }
  })
  const sessions = (s.data || []).map(r => ({
    id: r.local_id, name: r.name, date: r.date, duration: r.duration || 0, distance: r.distance || 0,
    location: r.location || '', finds: r.finds_count || 0, route: r.route || [], weather: '', elapsed: (r.duration || 0) * 60,
  }))
  return { finds, sessions }
}

// Add remote items that are not on this device; local items always win
export const mergeById = (local, remote) => {
  const have = new Set(local.map(x => String(x.id)))
  const added = remote.filter(x => !have.has(String(x.id)))
  return { merged: [...local, ...added], added: added.length }
}

// Headers for our own /api routes that need a signed-in user
export const authHeaders = async () => {
  const { data: { session } } = await supabase.auth.getSession()
  return { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) }
}
