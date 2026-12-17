// Client-side helpers for the protected / archaeological zones layer.
// Data comes from /api/zones (OpenStreetMap). Advisory only — OSM coverage is incomplete.

export const CELL = 0.1
export const ZONE_STYLE = {
  arch:   { color: '#ef4444', fill: 0.22, emoji: '🏛️' },
  natura: { color: '#22c55e', fill: 0.15, emoji: '🌿' },
  prot:   { color: '#14b8a6', fill: 0.12, emoji: '🛡️' },
}
export const NEAR_M = { arch: 150, natura: 60, prot: 60 }

export const cellKey = (lat, lng) => `${Math.floor(lat / CELL)}_${Math.floor(lng / CELL)}`

// cells covering a bounds object {s,w,n,e}; refuses very large views
export function cellsFor(b, maxCells = 6) {
  const keys = []
  for (let i = Math.floor(b.s / CELL); i <= Math.floor(b.n / CELL); i++)
    for (let j = Math.floor(b.w / CELL); j <= Math.floor(b.e / CELL); j++) keys.push(`${i}_${j}`)
  return keys.length <= maxCells ? keys : null
}

const memo = new Map()   // cellKey -> Promise<features[]>
export function loadCell(key) {
  if (!memo.has(key)) {
    const lsKey = 'fd_zone_' + key
    let cached = null
    try { cached = JSON.parse(localStorage.getItem(lsKey)) } catch {}
    if (cached && Date.now() - cached.t < 7 * 864e5) {
      memo.set(key, Promise.resolve(cached.f))
    } else {
      const p = fetch('/api/zones?cell=' + key)
        .then(r => { if (!r.ok) throw new Error('zones ' + r.status); return r.json() })
        .then(d => {
          try { localStorage.setItem(lsKey, JSON.stringify({ t: Date.now(), f: d.features })) } catch {}
          return d.features
        })
        .catch(() => { memo.delete(key); return cached ? cached.f : [] })   // offline: stale cache or nothing
      memo.set(key, p)
    }
  }
  return memo.get(key)
}

// ── geometry (equirectangular, fine at these distances) ──
const M_LAT = 111320
function proj(p, lat0) { return [p[1] * M_LAT * Math.cos(lat0 * Math.PI / 180), p[0] * M_LAT] }

export function pointInRing(pt, ring) {
  const x = pt[1], y = pt[0]
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][1], yi = ring[i][0], xj = ring[j][1], yj = ring[j][0]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

export function distToRing(pos, ring) {
  const P = proj([pos.lat, pos.lng], pos.lat)
  let best = Infinity
  for (let i = 1; i < ring.length; i++) {
    best = Math.min(best, distToSeg(P, proj(ring[i - 1], pos.lat), proj(ring[i], pos.lat)))
  }
  return best
}

export function distToPoint(pos, c) {
  const P = proj([pos.lat, pos.lng], pos.lat), C = proj(c, pos.lat)
  return Math.hypot(P[0] - C[0], P[1] - C[1])
}

// Returns the most serious hit: { f, state: 'inside' | 'near', dist } or null
export function checkPosition(pos, features) {
  if (!pos || !features?.length) return null
  const rank = { arch: 0, natura: 1, prot: 2 }
  let best = null
  for (const f of features) {
    let state = null, dist = Infinity
    if (f.rings.length) {
      const pt = [pos.lat, pos.lng]
      if (f.rings.some(r => pointInRing(pt, r))) { state = 'inside'; dist = 0 }
      else {
        dist = Math.min(...f.rings.map(r => distToRing(pos, r)))
        if (dist <= NEAR_M[f.kind]) state = 'near'
      }
    } else if (f.center) {
      dist = distToPoint(pos, f.center)
      if (dist <= NEAR_M[f.kind]) state = dist <= 30 ? 'inside' : 'near'
    }
    if (!state) continue
    const score = (state === 'inside' ? 0 : 10) + rank[f.kind]
    if (!best || score < best.score || (score === best.score && dist < best.dist)) best = { f, state, dist, score }
  }
  return best && { f: best.f, state: best.state, dist: Math.round(best.dist) }
}
