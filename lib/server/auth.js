// Server-side helpers: verify the caller's Supabase session and talk to Supabase with the service role.
import { createClient } from '@supabase/supabase-js'

export const adminClient = () => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, key, { auth: { persistSession: false } })
}

// Returns { id } for a valid signed-in user, null for missing/invalid token; throws if Supabase is unreachable
export async function getUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const u = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
  })
  if (!u.ok) return null
  const j = await u.json()
  return j?.id ? { id: j.id } : null
}

// "Today" in Greece, so the free allowance resets at local midnight
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Athens' })
