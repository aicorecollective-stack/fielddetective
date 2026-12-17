import { useEffect, useRef, useState } from 'react'
import { MAP_LAYERS } from './constants'
import { getR, isAnc } from './helpers'
import { cellsFor, loadCell, checkPosition, ZONE_STYLE } from './zones'

// Deepest zoom that still makes sense for a layer: its native tile zoom + 2 levels of upscaling
const maxZoomFor = (cfg) => Math.min(22, (cfg.maxNativeZoom || cfg.maxZoom || 18) + 2)

// Build tile layer(s) for a config; historic layers sit on top of a base layer with some transparency
function buildLayers(L, cfg) {
  const mk = (c) => {
    // tiles stop at their native zoom; beyond that the browser upscales them so the user can zoom in further to mark spots
    const o = { attribution: c.attribution, maxZoom: 22, maxNativeZoom: c.maxNativeZoom || c.maxZoom || 18 }
    if (c.subdomains) o.subdomains = c.subdomains
    if (c.minZoom) o.minZoom = c.minZoom
    if (c.opacity) o.opacity = c.opacity
    if (c.bounds) o.bounds = c.bounds
    return L.tileLayer(c.url, o)
  }
  const under = cfg.under ? mk(MAP_LAYERS.find(l => l.k === cfg.under)) : null
  return { under, top: mk(cfg) }
}

export default function MapComponent({ finds, currentPos, routePoints, layerIdx, onMapClick, tapMode, mapGetCenterRef, mapInstRef, showZones, onZoneAlert, lang, fogOn, fogRoutes, fogRadius }) {
  const divRef     = useRef(null)
  const mapRef     = useRef(null)
  const tileRef    = useRef(null)
  const underRef   = useRef(null)
  const layerMaxRef = useRef(20)
  const curPosRef  = useRef(null)
  const markersRef = useRef([])
  const routePLRef = useRef(null)
  const posRef     = useRef(null)
  const zoneGroupRef = useRef(null)
  const zonesRef     = useRef({})        // featureId -> feature
  const lastAlertRef = useRef('')
  const onZoneAlertRef = useRef(onZoneAlert)
  useEffect(() => { onZoneAlertRef.current = onZoneAlert }, [onZoneAlert])
  const fogRef = useRef(null)
  const fogDataRef = useRef({ routes: [], radius: 2, pos: null })
  const [ready, setReady] = useState(false)
  const [mapH, setMapH]   = useState(400)
  const onMapClickRef = useRef(onMapClick)
  useEffect(() => { onMapClickRef.current = onMapClick }, [onMapClick])

  // Compute pixel height (Leaflet needs explicit px, not %)
  useEffect(() => {
    const calc = () => {
      // Leave room for: top bar 52px + recording bar 44px + controls 110px + bottom nav 56px + buffer 20px = 282px
      // But controls only show when recording, so we use a generous fixed offset
      setMapH(Math.max(180, window.innerHeight - 310))
    }
    calc()
    window.addEventListener('resize', calc)
    return () => window.removeEventListener('resize', calc)
  }, [])

  // Load Leaflet
  useEffect(() => {
    if (window.L) { setReady(true); return }
    const css = document.createElement('link')
    css.rel = 'stylesheet'
    css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'
    document.head.appendChild(css)
    const js = document.createElement('script')
    js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'
    js.onload = () => setReady(true)
    document.head.appendChild(js)
  }, [])

  // Init map
  useEffect(() => {
    if (!ready || !divRef.current || mapRef.current) return
    const L = window.L
    const center = currentPos ? [currentPos.lat, currentPos.lng] : [37.9838, 23.7275]
    mapRef.current = L.map(divRef.current, { zoomControl: true, maxZoom: 20, zoomSnap: 0.5, zoomDelta: 1 }).setView(center, 14)
    // "Max zoom on my position" button under the +/- control
    const Locate = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const a = L.DomUtil.create('a', 'leaflet-bar leaflet-control')
        a.href = '#'; a.title = 'Max zoom'; a.innerHTML = '🎯'
        a.style.cssText = 'width:34px;height:34px;line-height:34px;text-align:center;font-size:18px;background:#fff;display:block;text-decoration:none;border-radius:4px'
        L.DomEvent.disableClickPropagation(a)
        L.DomEvent.on(a, 'click', (e) => {
          L.DomEvent.preventDefault(e)
          const m = mapRef.current, p = curPosRef.current
          if (!m) return
          m.setView(p ? [p.lat, p.lng] : m.getCenter(), layerMaxRef.current, { animate: true })
        })
        return a
      }
    })
    new Locate().addTo(mapRef.current)
    const first = buildLayers(L, MAP_LAYERS[0])
    tileRef.current = first.top.addTo(mapRef.current)
    if (mapInstRef)    mapInstRef.current    = mapRef.current
    if (mapGetCenterRef) mapGetCenterRef.current = () => { const c = mapRef.current?.getCenter(); return c ? { lat: c.lat, lng: c.lng } : null }
    mapRef.current.on('click', e => { if (onMapClickRef.current) onMapClickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }) })
    ;[100, 400, 900].forEach(d => setTimeout(() => mapRef.current?.invalidateSize(), d))
    return () => { if (mapRef.current) { mapRef.current.remove(); mapRef.current = null } }
  }, [ready])

  useEffect(() => { curPosRef.current = currentPos }, [currentPos])

  // Switch layer
  useEffect(() => {
    if (!ready || !mapRef.current || !window.L) return
    const L = window.L
    if (tileRef.current)  { try { mapRef.current.removeLayer(tileRef.current) } catch {} tileRef.current = null }
    if (underRef.current) { try { mapRef.current.removeLayer(underRef.current) } catch {} underRef.current = null }
    const { under, top } = buildLayers(L, MAP_LAYERS[layerIdx])
    if (under) underRef.current = under.addTo(mapRef.current)
    tileRef.current = top.addTo(mapRef.current)
    const mz = maxZoomFor(MAP_LAYERS[layerIdx])
    layerMaxRef.current = mz
    mapRef.current.setMaxZoom(mz)
    if (mapRef.current.getZoom() > mz) mapRef.current.setZoom(mz)
  }, [layerIdx, ready])

  // Finds markers
  useEffect(() => {
    if (!ready || !mapRef.current || !window.L) return
    const L = window.L
    markersRef.current.forEach(m => { try { mapRef.current.removeLayer(m) } catch {} })
    markersRef.current = []
    finds.forEach(f => {
      const rv = getR(f.rarity)
      const icon = L.divIcon({
        html: `<div style="width:26px;height:26px;border-radius:50%;background:${rv.color};border:3px solid white;display:flex;align-items:center;justify-content:center;font-size:12px;box-shadow:0 2px 6px rgba(0,0,0,0.4)">${rv.emoji}</div>`,
        iconSize: [26, 26], className: ''
      })
      markersRef.current.push(
        L.marker([f.lat, f.lng], { icon }).addTo(mapRef.current)
          .bindPopup(`<b>${f.name}</b><br><small>${f.category} · ${f.depth}cm</small>`)
      )
    })
  }, [finds, ready])

  // Route
  useEffect(() => {
    if (!ready || !mapRef.current || !window.L || routePoints.length < 2) return
    if (routePLRef.current) { try { mapRef.current.removeLayer(routePLRef.current) } catch {} }
    routePLRef.current = window.L.polyline(routePoints.map(p => [p.lat, p.lng]), { color: '#d4a853', weight: 3, dashArray: '6 4' }).addTo(mapRef.current)
  }, [routePoints, ready])

  // Protected / archaeological zones
  useEffect(() => {
    if (!ready || !mapRef.current || !window.L) return
    const L = window.L, map = mapRef.current
    if (!showZones) {
      if (zoneGroupRef.current) { map.removeLayer(zoneGroupRef.current); zoneGroupRef.current = null }
      lastAlertRef.current = ''
      if (onZoneAlertRef.current) onZoneAlertRef.current(null)
      return
    }
    const group = L.layerGroup().addTo(map)
    zoneGroupRef.current = group
    const drawn = new Set()
    let timer = null
    const draw = (f) => {
      if (drawn.has(f.id)) return
      drawn.add(f.id)
      zonesRef.current[f.id] = f
      const st = ZONE_STYLE[f.kind]
      const label = `${st.emoji} <b>${f.name || (f.kind==='arch' ? (lang==='el'?'Αρχαιολογικός χώρος':'Archaeological site') : (lang==='el'?'Προστατευόμενη περιοχή':'Protected area'))}</b>${f.title?`<br><small>${f.title}</small>`:''}`
      if (f.rings.length) {
        f.rings.forEach(r => L.polygon(r, { color: st.color, weight: 2, fillOpacity: st.fill, interactive: true }).bindPopup(label).addTo(group))
      } else if (f.center) {
        L.circle(f.center, { radius: 60, color: st.color, weight: 2, fillOpacity: 0.3 }).bindPopup(label).addTo(group)
      }
    }
    const refresh = async () => {
      if (map.getZoom() < 11) return
      const b = map.getBounds()
      const keys = cellsFor({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() })
      if (!keys) return
      const lists = await Promise.all(keys.map(loadCell))
      lists.flat().forEach(draw)
    }
    const onMove = () => { clearTimeout(timer); timer = setTimeout(refresh, 600) }
    map.on('moveend', onMove)
    refresh()
    return () => { clearTimeout(timer); map.off('moveend', onMove); try { map.removeLayer(group) } catch {} }
  }, [showZones, ready, lang])

  // Zone alert from live position (also fetches the cell around the user so alerts work without panning)
  useEffect(() => {
    if (!showZones || !currentPos || !onZoneAlertRef.current) return
    let cancelled = false
    ;(async () => {
      const key = `${Math.floor(currentPos.lat/0.1)}_${Math.floor(currentPos.lng/0.1)}`
      const list = await loadCell(key)
      list.forEach(f => { zonesRef.current[f.id] = f })
      if (cancelled) return
      const hit = checkPosition(currentPos, Object.values(zonesRef.current))
      const sig = hit ? `${hit.f.id}:${hit.state}` : ''
      if (sig !== lastAlertRef.current) {
        lastAlertRef.current = sig
        onZoneAlertRef.current(hit)
      }
    })()
    return () => { cancelled = true }
  }, [currentPos, showZones])

  // ── Fog of War: dark veil with holes cut along every walked route ──
  useEffect(() => { fogDataRef.current = { routes: fogRoutes || [], radius: fogRadius || 2, pos: currentPos }; if (fogRef.current) fogRef.current.redraw() },
    [fogRoutes, fogRadius, currentPos])

  useEffect(() => {
    if (!ready || !mapRef.current || !window.L) return
    const L = window.L, map = mapRef.current
    if (!fogOn) { if (fogRef.current) { map.removeLayer(fogRef.current); fogRef.current = null } return }
    const Fog = L.Layer.extend({
      onAdd(m) {
        this._map = m
        const c = this._canvas = L.DomUtil.create('canvas', 'leaflet-zoom-hide')
        c.style.pointerEvents = 'none'
        c.style.zIndex = 450
        m.getPanes().overlayPane.appendChild(c)
        m.on('moveend zoomend resize viewreset', this.redraw, this)
        this.redraw()
      },
      onRemove(m) {
        m.off('moveend zoomend resize viewreset', this.redraw, this)
        L.DomUtil.remove(this._canvas)
      },
      redraw() {
        const m = this._map, c = this._canvas
        if (!m || !c) return
        const size = m.getSize(), pad = 0.5
        const w = Math.round(size.x * (1 + 2 * pad)), h = Math.round(size.y * (1 + 2 * pad))
        const topLeft = m.containerPointToLayerPoint([-size.x * pad, -size.y * pad])
        L.DomUtil.setPosition(c, topLeft)
        c.width = w; c.height = h
        const ctx = c.getContext('2d')
        ctx.clearRect(0, 0, w, h)
        ctx.fillStyle = 'rgba(2,6,23,0.62)'
        ctx.fillRect(0, 0, w, h)
        const { routes, radius, pos } = fogDataRef.current
        const lat = m.getCenter().lat
        const mPerPx = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, m.getZoom())
        const width = Math.max(7, (radius * 2) / mPerPx)      // never thinner than 7px so a walked path stays visible
        ctx.globalCompositeOperation = 'destination-out'
        ctx.strokeStyle = 'rgba(0,0,0,1)'; ctx.fillStyle = 'rgba(0,0,0,1)'
        ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
        ctx.shadowColor = 'rgba(0,0,0,1)'; ctx.shadowBlur = Math.min(10, width / 2)
        const pt = (p) => { const q = m.latLngToLayerPoint([p.lat, p.lng]); return [q.x - topLeft.x, q.y - topLeft.y] }
        const inView = (x, y) => x > -width && y > -width && x < w + width && y < h + width
        for (const r of routes) {
          if (!r || r.length === 0) continue
          ctx.beginPath()
          let prev = null
          for (const p of r) {
            const [x, y] = pt(p)
            if (prev && !(inView(x, y) || inView(prev[0], prev[1]))) { prev = [x, y]; continue }   // skip off-screen segments
            if (!prev || !inView(prev[0], prev[1])) ctx.moveTo(x, y); else ctx.lineTo(x, y)
            prev = [x, y]
          }
          if (r.length === 1) { const [x, y] = pt(r[0]); ctx.arc(x, y, width / 2, 0, 7) ; ctx.fill() } else ctx.stroke()
        }
        if (pos) { const [x, y] = pt(pos); ctx.beginPath(); ctx.arc(x, y, width / 2, 0, 7); ctx.fill() }
        ctx.globalCompositeOperation = 'source-over'
      },
    })
    fogRef.current = new Fog().addTo(map)
    return () => { try { map.removeLayer(fogRef.current) } catch {} fogRef.current = null }
  }, [fogOn, ready])

  // Position dot
  useEffect(() => {
    if (!ready || !mapRef.current || !window.L || !currentPos) return
    const L = window.L
    if (posRef.current) { try { mapRef.current.removeLayer(posRef.current) } catch {} }
    const icon = L.divIcon({
      html: `<div style="width:16px;height:16px;border-radius:50%;background:#3b82f6;border:3px solid white;box-shadow:0 0 0 4px rgba(59,130,246,0.3)"></div>`,
      iconSize: [16, 16], className: ''
    })
    posRef.current = L.marker([currentPos.lat, currentPos.lng], { icon, zIndexOffset: 1000 }).addTo(mapRef.current)
    mapRef.current.panTo([currentPos.lat, currentPos.lng])
  }, [currentPos, ready])

  return (
    <div ref={divRef} style={{ width: '100%', height: mapH + 'px', cursor: tapMode ? 'crosshair' : 'grab' }}/>
  )
}
