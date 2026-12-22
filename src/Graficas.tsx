// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Gráficas en SVG, sin librerías. Todas muestran el detalle al pasar el mouse, con el teclado y al tocar.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type FocusEvent, type ReactNode } from 'react';

export type Serie = { nombre: string; color: string };
export type Dato = { nombre: string; titulo?: string; valor: number; partes?: number[]; detalle?: string; color?: string; abrir?: () => void };
export type Punto = { clave: string; nombre: string; valores: number[] };
const AZUL = '#2F5FA8', REJA = '#E5DECF';
const num = (n: number) => n.toLocaleString('es-CO');

type Globo = { x: number; y: number; titulo: string; filas: [string, string, string?][] };
function useGlobo() {
  const [g, setG] = useState<Globo | null>(null), caja = useRef<HTMLDivElement>(null);
  const en = (cx: number, cy: number, titulo: string, filas: Globo['filas']) => { const r = caja.current!.getBoundingClientRect(); setG({ x: Math.min(Math.max(cx - r.left, 95), Math.max(95, r.width - 95)), y: cy - r.top, titulo, filas }); };
  const props = (titulo: string, filas: Globo['filas'], abrir?: () => void) => ({
    tabIndex: 0, role: abrir ? 'button' : 'img', 'aria-label': `${titulo}: ${filas.map((f) => `${f[0]} ${f[1]}`).join(', ')}`, className: abrir ? 'marca-g toca' : 'marca-g',
    onPointerMove: (e: PointerEvent) => en(e.clientX, e.clientY, titulo, filas), onPointerLeave: () => setG(null), onBlur: () => setG(null),
    onFocus: (e: FocusEvent) => { const r = e.currentTarget.getBoundingClientRect(); en(r.left + r.width / 2, r.top, titulo, filas); },
    onClick: abrir, onKeyDown: (e: KeyboardEvent) => { if (abrir && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); abrir(); } },
  });
  const globo = g && <div className="globo" style={{ left: g.x, top: g.y }} aria-hidden><b>{g.titulo}</b>{g.filas.map(([n, v, c]) => <span key={n}>{c && <i style={{ background: c }} />}{n}<strong>{v}</strong></span>)}</div>;
  return { caja, globo, props, en, quitar: () => setG(null) };
}
function useAncho() {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(0);
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.floor(e!.contentRect.width))); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return [ref, w] as const;
}
function escala(max: number) {
  const m = Math.max(1, max), p = 10 ** Math.floor(Math.log10(m / 4 || 1)), paso = Math.max(1, [1, 2, 5, 10].map((x) => x * p).find((x) => m / x <= 5)!);
  const tope = Math.ceil(m / paso) * paso;
  return { tope, marcas: Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => i * paso) };
}
const filasDe = (d: Dato, series: Serie[] | null, sufijo: string): Globo['filas'] => series && d.partes
  ? [...series.flatMap((s, i): Globo['filas'] => (d.partes![i] ? [[s.nombre, num(d.partes![i]!), s.color]] : [])), ['Total', num(d.valor)]] : [[d.detalle ?? 'Casos', `${num(d.valor)}${sufijo}`]];
/** Barra con la punta redondeada y la base recta. */
const arriba = (x: number, y: number, w: number, h: number, r: number) => { const q = Math.min(r, h, w / 2); return `M${x},${y + h}V${y + q}Q${x},${y} ${x + q},${y}H${x + w - q}Q${x + w},${y} ${x + w},${y + q}V${y + h}Z`; };

export const Leyenda = ({ series }: { series: Serie[] }) => <ul className="claves">{series.map((s) => <li key={s.nombre}><i style={{ background: s.color }} />{s.nombre}</li>)}</ul>;

export function Barras({ datos, series, sufijo }: { datos: Dato[]; series: Serie[] | null; sufijo: string }) {
  const { caja, globo, props } = useGlobo(), max = sufijo ? 100 : Math.max(1, ...datos.map((d) => d.valor));
  return <div className="grafica" ref={caja}><div className="h-barras">{datos.map((d) => <div key={d.nombre} {...props(d.nombre, filasDe(d, series, sufijo), d.abrir)}>
    <span>{d.nombre}</span><span className="carril"><span style={{ width: `${(d.valor / max) * 100}%` }}>{series && d.partes ? series.map((s, i) => d.partes![i]! > 0 && <i key={s.nombre} style={{ flex: `${d.partes![i]} 0 0`, background: s.color }} />) : <i style={{ flex: 1, background: AZUL }} />}</span><b>{num(d.valor)}{sufijo}</b></span></div>)}</div>{globo}</div>;
}

const ALTO = 280, M = { a: 22, d: 14, b: 30, i: 44 };
function Marco({ w, alto, tope, marcas, sufijo = '', children }: { w: number; alto: number; tope: number; marcas: number[]; sufijo?: string; children: ReactNode }) {
  const h = alto - M.a - M.b;
  return <svg width={w} height={alto} className="svg-g">{marcas.map((t) => { const y = M.a + h - (t / tope) * h; return <g key={t} aria-hidden><line x1={M.i} x2={w - M.d} y1={y} y2={y} stroke={t ? REJA : '#A6ADBA'} /><text x={M.i - 8} y={y + 4} textAnchor="end">{num(t)}{sufijo}</text></g>; })}{children}</svg>;
}

export function Columnas({ datos, series, sufijo }: { datos: Dato[]; series: Serie[] | null; sufijo: string }) {
  const { caja, globo, props } = useGlobo(), [ref, w] = useAncho();
  const largo = Math.max(0, ...datos.map((d) => d.nombre.length)), minimo = 26 * datos.length + M.i + M.d, cabe = datos.length > 40 ? minimo * 0.6 : minimo;
  const inclinar = largo > 7 && largo * 7 > (Math.max(w, cabe) - M.i - M.d) / Math.max(1, datos.length), izq = inclinar ? 70 : 0;
  const ancho = Math.max(w - izq, cabe), banda = (ancho - M.i - M.d) / Math.max(1, datos.length), bajo = inclinar ? 118 : M.b, alto = ALTO + bajo - M.b, h = ALTO - M.a - M.b;
  const { tope, marcas } = sufijo ? { tope: 100, marcas: [0, 25, 50, 75, 100] } : escala(Math.max(0, ...datos.map((d) => d.valor))), g = Math.min(24, banda * 0.7);
  const cada = inclinar ? 1 : Math.max(1, Math.ceil((largo * 7.5 + 6) / banda));
  return <div className="grafica" ref={caja}><div className="rueda" ref={ref}>{w > 0 && <svg width={ancho + izq} height={alto} className="svg-g">
    <g transform={`translate(${izq},0)`}>{marcas.map((t) => { const y = M.a + h - (t / tope) * h; return <g key={t} aria-hidden><line x1={M.i} x2={ancho - M.d} y1={y} y2={y} stroke={t ? REJA : '#A6ADBA'} /><text x={M.i - 8} y={y + 4} textAnchor="end">{num(t)}{sufijo}</text></g>; })}
      {datos.map((d, n) => {
        const cx = M.i + banda * (n + 0.5), x = cx - g / 2, y0 = M.a + h; let y = y0;
        const partes = series && d.partes ? series.map((s, i) => ({ v: d.partes![i]!, c: s.color })).filter((p) => p.v > 0) : d.valor > 0 ? [{ v: d.valor, c: AZUL }] : [];
        const nombre = d.nombre.length > 20 ? `${d.nombre.slice(0, 19)}…` : d.nombre;
        return <g key={`${d.nombre}-${n}`} {...props(d.titulo ?? d.nombre, filasDe(d, series, sufijo), d.abrir)}><rect x={cx - banda / 2} y={M.a} width={banda} height={h} fill="transparent" />
          {partes.map((p, i) => { const t = (p.v / tope) * h; y -= t; const ultimo = i === partes.length - 1, hueco = i && t > 3 ? 2 : 0; return <path key={i} d={arriba(x, y, g, Math.max(1, t - hueco), ultimo ? 4 : 0)} fill={p.c} />; })}
          {datos.length <= 14 && <text x={cx} y={y - 6} textAnchor="middle" className="valor">{num(d.valor)}{sufijo}</text>}
          {n % cada === 0 && (inclinar ? <text transform={`translate(${cx + 4},${y0 + 16}) rotate(-40)`} textAnchor="end">{nombre}</text> : <text x={cx} y={y0 + 20} textAnchor="middle">{nombre}</text>)}</g>;
      })}</g></svg>}</div>{globo}</div>;
}

function Tiempo({ puntos, series, titulo, apilado }: { puntos: Punto[]; series: Serie[]; titulo: (n: string) => string; apilado: boolean }) {
  const { caja, globo, en, quitar } = useGlobo(), [ref, w] = useAncho(), [i, setI] = useState<number | null>(null);
  const { tope, marcas } = escala(Math.max(0, ...puntos.map((p) => (apilado ? p.valores.reduce((a, b) => a + b, 0) : Math.max(...p.valores)))));
  const h = ALTO - M.a - M.b, util = w - M.i - M.d, x = (n: number) => M.i + (puntos.length > 1 ? (n / (puntos.length - 1)) * util : util / 2), y = (v: number) => M.a + h - (v / tope) * h;
  const base = (n: number, s: number) => puntos[n]!.valores.slice(0, s).reduce((a, b) => a + b, 0), cima = (n: number, s: number) => puntos[n]!.valores[s]! + (apilado ? base(n, s) : 0);
  const cada = Math.max(1, Math.ceil(puntos.length / Math.max(2, Math.floor(util / 62))));
  const ver = (n: number, cx?: number, cy?: number) => {
    const r = ref.current!.getBoundingClientRect(), p = puntos[n]!; setI(n);
    en(cx ?? r.left + x(n), cy ?? r.top + 60, titulo(p.nombre), [...series.map((s, k): [string, string, string] => [s.nombre, num(p.valores[k]!), s.color]), ['Total', num(p.valores.reduce((a, b) => a + b, 0))]]);
  };
  const cerrar = () => { setI(null); quitar(); };
  return <div className="grafica" ref={caja}><div ref={ref} tabIndex={0} role="img" aria-label="Gráfica en el tiempo. Usa las flechas para recorrerla, o la vista de tabla."
    onPointerMove={(e) => ver(Math.max(0, Math.min(puntos.length - 1, Math.round(((e.clientX - ref.current!.getBoundingClientRect().left - M.i) / Math.max(1, util)) * (puntos.length - 1)))), e.clientX, e.clientY)} onPointerLeave={cerrar} onBlur={cerrar}
    onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); ver(Math.max(0, Math.min(puntos.length - 1, (i ?? (d > 0 ? -1 : puntos.length)) + d))); } }}>
    {w > 0 && <Marco w={w} alto={ALTO} tope={tope} marcas={marcas}>
      {puntos.map((p, n) => n % cada === 0 && <text key={p.clave} x={x(n)} y={ALTO - 8} textAnchor="middle" aria-hidden>{p.nombre}</text>)}
      {i !== null && puntos[i] && <line x1={x(i)} x2={x(i)} y1={M.a} y2={M.a + h} stroke="#A6ADBA" />}
      {series.map((s, k) => { const cimas = puntos.map((_, n) => `${x(n)},${y(cima(n, k))}`); return <g key={s.nombre}>
        {apilado && puntos.length > 1 && <polygon points={[...cimas, ...puntos.map((_, n) => `${x(n)},${y(base(n, k))}`).reverse()].join(' ')} fill={s.color} opacity={0.22} />}
        <polyline points={cimas.join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {puntos.map((p, n) => (n === i || puntos.length <= 6) && <circle key={p.clave} cx={x(n)} cy={y(cima(n, k))} r={4.5} fill={s.color} stroke="#FFFCF6" strokeWidth={2} />)}</g>; })}
    </Marco>}</div>{globo}</div>;
}
export const Lineas = (p: { puntos: Punto[]; series: Serie[]; titulo: (n: string) => string }) => <Tiempo {...p} apilado={false} />;
export const Areas = (p: { puntos: Punto[]; series: Serie[]; titulo: (n: string) => string }) => <Tiempo {...p} apilado />;

export function Dona({ datos }: { datos: Dato[] }) {
  const { caja, globo, props } = useGlobo(), total = datos.reduce((a, d) => a + d.valor, 0), R = 100, r = 62; let ang = -Math.PI / 2;
  const xy = (a: number, q: number) => `${(Math.cos(a) * q).toFixed(2)},${(Math.sin(a) * q).toFixed(2)}`, parte = (v: number) => `${((v / total) * 100).toFixed(v / total < 0.1 ? 1 : 0).replace('.', ',')} %`;
  return <div className="grafica dona" ref={caja}><svg viewBox="-104 -104 208 208">{datos.map((d) => {
    const a = ang, b = (ang += (d.valor / total) * Math.PI * 2), lleno = d.valor === total, g = b - a > Math.PI ? 1 : 0;
    return <path key={d.nombre} {...props(d.nombre, [['Casos', num(d.valor)], ['Parte', parte(d.valor)]], d.abrir)} fill={d.color} stroke="#FFFCF6" strokeWidth={lleno ? 0 : 1.6} fillRule="evenodd"
      d={lleno ? `M${R},0A${R},${R} 0 1 1 ${-R},0A${R},${R} 0 1 1 ${R},0ZM${r},0A${r},${r} 0 1 1 ${-r},0A${r},${r} 0 1 1 ${r},0Z` : `M${xy(a, R)}A${R},${R} 0 ${g} 1 ${xy(b, R)}L${xy(b, r)}A${r},${r} 0 ${g} 0 ${xy(a, r)}Z`} />; })}
    <text textAnchor="middle" y={4} className="centro">{num(total)}</text><text textAnchor="middle" y={22}>casos</text></svg>
    <ul className="claves">{datos.map((d) => <li key={d.nombre}><i style={{ background: d.color }} />{d.nombre}<b>{num(d.valor)}</b><small>{parte(d.valor)}</small></li>)}</ul>{globo}</div>;
}

export function Calor({ columnas, filas }: { columnas: string[]; filas: { nombre: string; celdas: { valor: number; abrir: () => void }[] }[] }) {
  const max = Math.max(1, ...filas.flatMap((f) => f.celdas.map((c) => c.valor)));
  // Un solo tono, de claro a oscuro. La raíz deja ver las diferencias entre valores pequeños.
  const mezcla = (t: number) => { const a = [0xE4, 0xEC, 0xF7], b = [0x1B, 0x3F, 0x78]; return `rgb(${a.map((x, i) => Math.round(x + (b[i]! - x) * t)).join()})`; };
  return <div className="tabla"><table className="calor"><thead><tr><th /> {columnas.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{filas.map((f) => <tr key={f.nombre}><th>{f.nombre}</th>{f.celdas.map((c, i) => { const t = Math.sqrt(c.valor / max);
    return <td key={i}>{c.valor ? <button onClick={c.abrir} aria-label={`${f.nombre}, ${columnas[i]}: ${c.valor} casos`} style={{ background: mezcla(t), color: t > 0.5 ? '#fff' : '#17253B' }}>{num(c.valor)}</button> : <span>0</span>}</td>; })}</tr>)}</tbody></table></div>;
}
