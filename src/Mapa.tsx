// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CONSULTA } from './consulta.ts';
import type { Caso, Catalogo } from './api.ts';
import { Lista } from './Casos.tsx';

const BOGOTA: [number, number] = [4.655, -74.09];
function crearMapa(el: HTMLElement, centro: [number, number], zoom: number) {
  const m = L.map(el, { scrollWheelZoom: false }).setView(centro, zoom);
  // OpenStreetMap bloquea las imágenes si no sabe qué sitio las pide; solo recibe el dominio.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
  return m;
}
const TIPOS = [['lugar', 'Lugar nombrado o marcado'], ['localidad', 'Localidad'], ['sede', 'Sede de la entidad']] as const;
const icono = (n: number, tipo: string, urgente: boolean, sel: boolean) => {
  const t = n > 99 ? 46 : n > 9 ? 38 : 30;
  return L.divIcon({ className: '', iconSize: [t, t], html: `<span class="punto p-${tipo}${urgente ? ' urgente' : ''}${sel ? ' elegido' : ''}" style="width:${t}px;height:${t}px">${n}</span>` });
};

export function MapaCasos({ cat, casos }: { cat: Catalogo; casos: Caso[] }) {
  const caja = useRef<HTMLDivElement>(null), mapa = useRef<L.Map | null>(null), capa = useRef<L.LayerGroup | null>(null);
  const [tema, setTema] = useState(0), [solo, setSolo] = useState('abiertos'), [tipos, setTipos] = useState<string[]>(['lugar', 'localidad', 'sede']), [sel, setSel] = useState('');
  const base = useMemo(() => casos.filter((c) => (!tema || c.temas.includes(tema)) && (solo === 'todos' || (solo === 'vencidos' ? c.alerta === 'Vencida' : c.estado !== 'Respondida'))), [casos, tema, solo]);
  const grupos = useMemo(() => {
    const g = new Map<string, Caso[]>();
    for (const c of base) if (c.lat !== null && c.lon !== null && tipos.includes(c.lugar_tipo!)) { const k = `${c.lat.toFixed(5)},${c.lon.toFixed(5)}`; g.set(k, [...(g.get(k) ?? []), c]); }
    return g;
  }, [base, tipos]);
  useEffect(() => {
    const m = crearMapa(caja.current!, BOGOTA, 11);
    mapa.current = m; capa.current = L.layerGroup().addTo(m);
    return () => { m.remove(); mapa.current = null; };
  }, []);
  useEffect(() => {
    capa.current!.clearLayers();
    for (const [k, l] of grupos) {
      const c = l[0]!, tipo = l.some((x) => x.lugar_tipo === 'lugar') ? 'lugar' : c.lugar_tipo!;
      const titulo = `${c.lugar}: ${l.length} ${l.length === 1 ? 'caso' : 'casos'}`;
      L.marker([c.lat!, c.lon!], { icon: icono(l.length, tipo, l.some((x) => x.alerta === 'Vencida'), k === sel), title: titulo, alt: titulo }).on('click', () => setSel(k)).addTo(capa.current!);
    }
  }, [grupos, sel]);
  const elegidos = grupos.get(sel), sin = base.filter((c) => c.lat === null);
  return <>
    <h1>Mapa</h1>
    <div className="filtros"><label>Mostrar<select value={solo} onChange={(e) => setSolo(e.target.value)}><option value="abiertos">Abiertos</option><option value="vencidos">Vencidos</option><option value="todos">Todos</option></select></label>
      <label>Tema<select value={tema} onChange={(e) => setTema(Number(e.target.value))}><option value={0}>Todos</option>{cat.temas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label></div>
    <div className="leyenda" role="group" aria-label="Tipo de punto">{TIPOS.map(([k, n]) => <button key={k} aria-pressed={tipos.includes(k)} onClick={() => setTipos(tipos.includes(k) ? tipos.filter((x) => x !== k) : [...tipos, k])}><i className={`punto p-${k}`} />{n} <b>{base.filter((c) => c.lugar_tipo === k).length}</b></button>)}
      <span><i className="punto p-sede urgente" />Borde rojo: hay vencidos</span></div>
    <div className="mapa" ref={caja} />
    {elegidos ? <><h2>{elegidos[0]!.lugar} ({elegidos.length})</h2><Lista key={sel} casos={elegidos} cat={cat} /></> : <p className="tenue">Toca un punto para ver sus casos.</p>}
    {sin.length > 0 && <details><summary>Sin punto en el mapa ({sin.length})</summary>{!CONSULTA && <p className="tenue">Abre un caso y márcalo. Un admin puede marcar la sede de la entidad y así ubica todos sus casos de una vez.</p>}<Lista casos={sin} cat={cat} /></details>}
  </>;
}

export function MarcarPunto({ caso, admin, alCaso, alSede }: { caso: Caso; admin: boolean; alCaso: (p: { lat: number; lon: number; lugar: string }) => Promise<boolean>; alSede: (p: { lat: number; lon: number }) => Promise<boolean> }) {
  const caja = useRef<HTMLDivElement>(null), [p, setP] = useState<{ lat: number; lon: number } | null>(null), [lugar, setLugar] = useState('');
  useEffect(() => {
    const m = crearMapa(caja.current!, caso.lat !== null ? [caso.lat, caso.lon!] : BOGOTA, caso.lat !== null ? 14 : 11);
    const pin = L.marker(caso.lat !== null ? [caso.lat, caso.lon!] : BOGOTA, { icon: icono(1, caso.lugar_tipo ?? 'sede', false, false) });
    if (caso.lat !== null) pin.addTo(m);
    m.on('click', (e) => { pin.setLatLng(e.latlng).setIcon(icono(1, 'lugar', false, true)).addTo(m); setP({ lat: e.latlng.lat, lon: e.latlng.lng }); });
    return () => { m.remove(); };
  }, [caso.id, caso.lat, caso.lon, caso.lugar_tipo]);
  return <><div className="mapa chico" ref={caja} />
    <p className="tenue">{p ? 'Punto nuevo sin guardar.' : 'Toca el mapa para mover el punto.'}</p>
    {p && <div className="hoja"><label>Nombre del lugar<input value={lugar} onChange={(e) => setLugar(e.target.value)} maxLength={200} placeholder="Por ejemplo: Calle 170 con carrera 15" /></label>
      <p className="acciones"><button disabled={!lugar.trim()} onClick={() => void alCaso({ ...p, lugar })}>Guardar punto del caso</button>
        {admin && caso.entidad !== 'Por identificar' && <button className="suave" onClick={() => void alSede(p)}>Es la sede de {caso.entidad}</button>}</p></div>}</>;
}
