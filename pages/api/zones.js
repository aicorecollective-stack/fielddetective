// Protected / archaeological zones from OpenStreetMap (Overpass API).
// GET /api/zones?cell=<latIdx>_<lngIdx>  — one 0.1° x 0.1° grid cell per request, cached at the CDN.
// NOTE: OSM coverage is incomplete. This is an advisory layer, never a legal clearance.

const CELL = 0.1
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

// Join member ways of a relation into closed rings
function stitch(ways) {
  const segs = ways.filter(w => w.length > 1).map(w => w.slice())
  const rings = []
  const same = (a, b) => a[0] === b[0] && a[1] === b[1]
  while (segs.length) {
    let ring = segs.pop()
    let guard = 0
    while (!same(ring[0], ring[ring.length - 1]) && guard++ < 5000) {
      const end = ring[ring.length - 1]
      const i = segs.findIndex(s => same(s[0], end) || same(s[s.length - 1], end))
      if (i === -1) break
      const s = segs.splice(i, 1)[0]
      ring = ring.concat(same(s[0], end) ? s.slice(1) : s.slice(0, -1).reverse())
    }
    if (ring.length >= 4 && same(ring[0], ring[ring.length - 1])) rings.push(ring)
  }
  return rings
}

function thin(ring, max = 250) {
  if (ring.length <= max) return ring
  const step = Math.ceil(ring.length / max)
  const out = ring.filter((_, i) => i % step === 0)
  const last = ring[ring.length - 1]
  if (out[out.length - 1] !== last) out.push(last)
  return out
}

function toFeature(el) {
  const tags = el.tags || {}
  const isArch = tags.historic === 'archaeological_site'
  const title = `${tags.protection_title || ''} ${tags.name || ''} ${tags.network || ''}`
  const kind = isArch ? 'arch' : /natura|2000|ειδικ|ζώνη/i.test(title) ? 'natura' : 'prot'
  const f = {
    id: `${el.type[0]}${el.id}`,
    kind,
    name: tags['name:el'] || tags.name || tags['name:en'] || '',
    title: tags.protection_title || tags.site_type || '',
    center: null,
    rings: [],
  }
  const r = (g) => [Number(g.lat.toFixed(5)), Number(g.lon.toFixed(5))]
  if (el.type === 'node') {
    f.center = [el.lat, el.lon]
  } else if (el.type === 'way' && el.geometry) {
    const ring = el.geometry.map(r)
    const closed = ring.length >= 4 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    if (closed) f.rings.push(thin(ring))
    else if (ring.length) f.center = ring[Math.floor(ring.length / 2)]
  } else if (el.type === 'relation' && el.members) {
    const outer = el.members.filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => m.geometry.map(r))
    f.rings = stitch(outer).map(x => thin(x))
    if (!f.rings.length && outer[0]) f.center = outer[0][0]
  }
  if (!f.center && !f.rings.length) return null
  if (!f.center && f.rings.length) {
    const p = f.rings[0]
    f.center = [p.reduce((a, c) => a + c[0], 0) / p.length, p.reduce((a, c) => a + c[1], 0) / p.length]
  }
  return f
}

export default async function handler(req, res) {
  const m = /^(-?\d+)_(-?\d+)$/.exec(String(req.query.cell || ''))
  if (!m) return res.status(400).json({ error: 'cell=<latIdx>_<lngIdx> required' })
  const li = parseInt(m[1], 10), gi = parseInt(m[2], 10)
  const s = li * CELL, w = gi * CELL, n = s + CELL, e = w + CELL
  // Greece and surroundings only — keeps the endpoint from being used as an open Overpass proxy
  if (s < 33 || n > 43 || w < 18 || e > 31) return res.status(400).json({ error: 'outside supported area' })

  const bbox = `${s},${w},${n},${e}`
  const q = `[out:json][timeout:25];
(
  nwr["historic"="archaeological_site"](${bbox});
  nwr["boundary"="protected_area"](${bbox});
  nwr["leisure"="nature_reserve"](${bbox});
);
out geom qt;`

  let lastErr = 'Overpass unavailable'
  for (const url of ENDPOINTS) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'FieldDetective/1.0 (fielddetective.app)' },
        body: 'data=' + encodeURIComponent(q),
      })
      if (!r.ok) { lastErr = `Overpass ${r.status}`; continue }
      const data = await r.json()
      const seen = new Set()
      const features = []
      for (const el of data.elements || []) {
        const f = toFeature(el)
        if (f && !seen.has(f.id)) { seen.add(f.id); features.push(f) }
      }
      res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=2592000')
      return res.json({ cell: req.query.cell, features })
    } catch (err) {
      lastErr = err.message
    }
  }
  return res.status(502).json({ error: lastErr })
}
