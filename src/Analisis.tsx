// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONSULTA } from './consulta.ts';
import { codigo, cuando, hoy, pedir, type Caso, type Catalogo } from './api.ts';
import { Lista } from './Casos.tsx';
import { Areas, Calor, Columnas, Dona, Barras, Leyenda, Lineas, type Dato, type Serie } from './Graficas.tsx';

type DatosRegistro = { fuentes: { nombre: string; cuando: string; ok: number; resultado: string }[]; registro: { id: number; cuando: string; accion: string; caso_id: number | null; detalle: string; quien: string | null }[] };
function Registro({ fallo, alRevisar }: { fallo: (e: unknown) => void; alRevisar: () => Promise<unknown> }) {
  const [d, setD] = useState<DatosRegistro | null>(null), [ocupado, setOcupado] = useState(false), [aviso, setAviso] = useState(''), [cuantos, setCuantos] = useState(15);
  const cargar = useCallback(() => pedir<DatosRegistro>('/registro').then(setD, fallo), [fallo]);
  useEffect(() => { void cargar(); }, [cargar]);
  const revisar = async () => {
    setOcupado(true);
    try { const r = await pedir<{ unidos: number; sugeridos: number }>('/sincronizar', 'POST'); setAviso(`Revisión terminada: ${r.unidos} casos unidos y ${r.sugeridos} posibles repetidos nuevos.`); await Promise.all([cargar(), alRevisar()]); } catch (e) { fallo(e); }
    setOcupado(false);
  };
  return <section><h2>Conexiones y registro</h2>
    <ul className="enlaces">{[['app', 'App Mi Barrio'], ['correo', 'Correo de la oficina'], ['drive', 'Google Drive'], ['respaldo', 'Copia diaria en el repositorio']].map(([k, n]) => { const f = d?.fuentes.find((x) => x.nombre === k); return <li key={k}><b>{n}:</b> {f ? <>{!f.ok && 'falló. '}{f.resultado} <small>{cuando(f.cuando)}</small></> : 'sin conectar todavía.'}</li>; })}</ul>
    <p><button className="suave" disabled={ocupado} onClick={revisar}>{ocupado ? 'Revisando…' : 'Revisar ahora'}</button></p>{aviso && <p className="bien" role="status">{aviso}</p>}
    {d?.registro.length ? <ol className="historial">{d.registro.slice(0, cuantos).map((r) => <li key={r.id}><p><b>{r.accion}.</b> {r.detalle}</p><small>{r.quien ?? 'Automático'} · {cuando(r.cuando)}{r.caso_id && <> · <a href={`#/caso/${r.caso_id}`}>{codigo(r.caso_id)}</a></>}</small></li>)}</ol> : <p className="vacio">Todavía no hay movimientos.</p>}
    {(d?.registro.length ?? 0) > cuantos && <button className="suave" onClick={() => setCuantos(cuantos + 50)}>Ver más</button>}</section>;
}

const dentro = (f: string, ms: string[], anio: string) => (ms.length ? ms.includes(f.slice(0, 7)) : f.startsWith(anio));
type CorreoDia = { fecha: string; tipo: string; entidad: string | null; casos: number[] };
type Datos = { repetidos: { id: number; asunto: string; entidad: string; veces: number; reportes: number }[]; veedores: { id: number; nombre: string; rol: string; actuaciones: number }[]; inicios: Record<string, string>; correos: CorreoDia[] };

// Colores fijos por significado: no cambian al filtrar.
const SITUACION: Serie[] = [{ nombre: 'Respondidos', color: '#1E8A6E' }, { nombre: 'Abiertos sin vencer', color: '#2F5FA8' }, { nombre: 'En tutela', color: '#C98A00' }, { nombre: 'Vencidos', color: '#D92724' }];
const PRIORIDAD: Serie[] = [{ nombre: 'Alta', color: '#D92724' }, { nombre: 'Media', color: '#C98A00' }, { nombre: 'Baja', color: '#2F5FA8' }];
const CORREOS: Serie[] = [{ nombre: 'Peticiones y reiteraciones', color: '#2F5FA8' }, { nombre: 'Respuestas', color: '#1E8A6E' }, { nombre: 'Acuses y traslados', color: '#C98A00' }, { nombre: 'Tutelas', color: '#D92724' }];
const COLORES = ['#2F5FA8', '#D92724', '#1E8A6E', '#C98A00', '#B8418C'];
const situacion = (c: Caso) => c.estado === 'Respondida' ? 'Respondidos' : c.alerta === 'Vencida' ? 'Vencidos' : c.alerta === 'En tutela' ? 'En tutela' : 'Abiertos sin vencer';
const grupoCorreo = (t: string) => /^(Petición|Reiteración)/.test(t) ? CORREOS[0]!.nombre : /^Respuesta/.test(t) ? CORREOS[1]!.nombre : /^(Acuse|Traslado)/.test(t) ? CORREOS[2]!.nombre : /^Tutela/.test(t) ? CORREOS[3]!.nombre : null;

const fmt = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat('es-CO', { ...o, timeZone: 'UTC' }); return (d: string) => f.format(new Date(`${d}T12:00:00Z`)); };
const mesLargo = fmt({ month: 'long' }), mesCorto = fmt({ month: 'short' }), diaCorto = fmt({ day: 'numeric', month: 'short' });
const nombreMes = (m: string) => { const n = mesLargo(`${m}-15`); return n[0]!.toUpperCase() + n.slice(1); };
const mesAntes = (m: string) => { const d = new Date(`${m}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
const num = (n: number) => n.toLocaleString('es-CO');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Recuerda las opciones mientras la pestaña siga abierta: así no se pierden al entrar a un caso y volver. */
function useOpcion<T>(clave: string, inicial: T) {
  const [v, setV] = useState<T>(() => { try { const g = sessionStorage.getItem(`analisis-${clave}`); return g ? JSON.parse(g) as T : inicial; } catch { return inicial; } });
  useEffect(() => { try { sessionStorage.setItem(`analisis-${clave}`, JSON.stringify(v)); } catch { /* sin guardar */ } }, [clave, v]);
  return [v, setV] as const;
}
function Botones<T extends string>({ nombre, valor, cambiar, opciones }: { nombre: string; valor: T; cambiar: (v: T) => void; opciones: readonly (readonly [T, string, boolean?])[] }) {
  return <div className="grupo" role="group" aria-label={nombre}><span>{nombre}</span>{opciones.map(([k, n, no]) => <button key={k} disabled={no} aria-pressed={valor === k} onClick={() => cambiar(k)}>{n}</button>)}</div>;
}
function Elegir<T extends string>({ nombre, valor, cambiar, opciones }: { nombre: string; valor: T; cambiar: (v: T) => void; opciones: readonly (readonly [T, string])[] }) {
  return <label>{nombre}<select value={valor} onChange={(e) => cambiar(e.target.value as T)}>{opciones.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>;
}
function Tabla({ cabeza, filas }: { cabeza: string[]; filas: (string | number)[][] }) {
  return <div className="tabla"><table><thead><tr>{cabeza.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{filas.map((f) => <tr key={f[0]}>{f.map((x, i) => <td key={i}>{x}</td>)}</tr>)}</tbody></table></div>;
}
function bajarCsv(nombre: string, filas: (string | number)[][]) {
  // El apóstrofo evita que Excel ejecute como fórmula un texto que empiece por =, +, - o @.
  const celda = (x: string | number) => { const s = String(x); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const u = URL.createObjectURL(new Blob(['\ufeff' + filas.map((f) => f.map(celda).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = u; a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
}

const DIMENSIONES = [['situacion', 'Situación'], ['tema', 'Tema'], ['entidad', 'Entidad'], ['mes', 'Mes'], ['responsable', 'Responsable'], ['prioridad', 'Prioridad'], ['estado', 'Estado detallado']] as const;
const MEDIDAS = [['casos', 'Número de casos'], ['vencidos', 'Casos vencidos'], ['abiertos', 'Casos abiertos'], ['p_respondidos', '% respondidos'], ['p_vencidos', '% vencidos']] as const;
type Dim = (typeof DIMENSIONES)[number][0]; type Medida = (typeof MEDIDAS)[number][0];
const RANGOS: [string, number, number][] = [['0 a 5', 0, 5], ['6 a 10', 6, 10], ['11 a 15', 11, 15], ['16 a 30', 16, 30], ['31 o más', 31, Infinity]];

export function Metricas({ cat, casos, fallo, alCambiar }: { cat: Catalogo; casos: Caso[]; fallo: (e: unknown) => void; alCambiar: () => Promise<void> }) {
  const [m, setM] = useState<Datos | null>(null);
  const [meses, setMeses] = useOpcion<string[]>('meses', []), [fecha, setFecha] = useOpcion<'inicio' | 'ultima'>('fecha', 'inicio');
  const [anio, setAnio] = useOpcion('anio', ''), [ritmo, setRitmo] = useState<number | null>(null), [respuesta, setRespuesta] = useState<number | null>(null);
  const [tema, setTema] = useOpcion('tema', '0'), [entidad, setEntidad] = useOpcion('entidad', ''), [persona, setPersona] = useOpcion('persona', '');
  const [dim, setDim] = useOpcion<Dim>('dim', 'tema'), [medida, setMedida] = useOpcion<Medida>('medida', 'casos'), [forma, setForma] = useOpcion<'barras' | 'columnas' | 'dona' | 'tabla'>('forma', 'barras');
  const [dividir, setDividir] = useOpcion<'no' | 'situacion' | 'prioridad'>('dividir', 'situacion'), [orden, setOrden] = useOpcion<'mayor' | 'menor' | 'nombre'>('orden', 'mayor'), [tope, setTope] = useOpcion('tope', '10');
  const [que, setQue] = useOpcion<'correos' | 'casos'>('que', 'correos'), [paso, setPaso] = useOpcion<'dia' | 'semana' | 'mes'>('paso', 'semana'), [linea, setLinea] = useOpcion<'lineas' | 'columnas' | 'acumulado' | 'tabla'>('linea', 'lineas');
  const [filaCalor, setFilaCalor] = useOpcion<'entidad' | 'tema'>('calor', 'entidad'), [colCalor, setColCalor] = useOpcion<'mes' | 'situacion'>('calorcol', 'mes');
  const [sel, setSel] = useState<{ titulo: string; casos: Caso[] } | null>(null);
  const detalle = useRef<HTMLElement>(null);
  const traer = useCallback(() => pedir<Datos>('/metricas').then(setM, fallo), [fallo]);
  useEffect(() => { void traer(); }, [traer]);
  useEffect(() => { setSel(null); }, [anio, meses, fecha, tema, entidad, persona]);
  useEffect(() => { if (sel) detalle.current?.scrollIntoView({ block: 'start' }); }, [sel]);

  const cuandoFue = useCallback((c: Caso) => (fecha === 'inicio' && m?.inicios[c.id]) || c.ultima_actuacion, [fecha, m]);
  const nombres = useMemo(() => new Map(cat.temas.map((t) => [t.id, t.nombre])), [cat]);
  // Todo menos el mes, para poder comparar un mes con el anterior.
  const sinMes = useMemo(() => casos.filter((c) => (tema === '0' || c.temas.includes(Number(tema))) && (!entidad || c.entidad === entidad) && (!persona || (persona === 'nadie' ? !c.responsable_id : c.responsable_id === Number(persona)))), [casos, tema, entidad, persona]);
  const enMes = useCallback((l: Caso[], ms: string[]) => l.filter((c) => dentro(cuandoFue(c), ms, anio)), [cuandoFue, anio]);
  const base = useMemo(() => enMes(sinMes, meses), [enMes, sinMes, meses]);
  const correos = useMemo(() => {
    if (!m) return [];
    const ids = new Set(sinMes.map((c) => c.id)), porCaso = tema !== '0' || persona !== '';
    return m.correos.filter((k) => (porCaso ? k.casos.some((i) => ids.has(i)) : !entidad || k.entidad === entidad || k.casos.some((i) => ids.has(i))));
  }, [m, sinMes, tema, persona, entidad]);
  if (!m) return <p className="espera">Calculando…</p>;

  const todosMeses = [...new Set(casos.map((c) => cuandoFue(c).slice(0, 7)))].sort();
  const claves = (c: Caso, d: Dim): string[] => d === 'tema' ? c.temas.map((t) => nombres.get(t) ?? '—') : [d === 'situacion' ? situacion(c) : d === 'entidad' ? c.entidad : d === 'mes' ? cuandoFue(c).slice(0, 7) : d === 'responsable' ? c.responsable ?? 'Sin responsable' : d === 'prioridad' ? c.prioridad : c.estado];
  const agrupar = (l: Caso[], d: Dim) => { const g = new Map<string, Caso[]>(); for (const c of l) for (const k of claves(c, d)) { const a = g.get(k); if (a) a.push(c); else g.set(k, [c]); } return g; };
  const cuantos = (l: Caso[], s: string) => l.filter((c) => situacion(c) === s).length;
  const medir = (l: Caso[], q: Medida) => q === 'casos' ? l.length : q === 'vencidos' ? cuantos(l, 'Vencidos') : q === 'abiertos' ? l.length - cuantos(l, 'Respondidos') : pct(cuantos(l, q === 'p_vencidos' ? 'Vencidos' : 'Respondidos'), l.length);
  const verNombre = (d: Dim, k: string) => (d === 'mes' ? nombreMes(k) : k);
  const abrir = (titulo: string, l: Caso[]) => setSel({ titulo, casos: l });

  // ---- Cifras, comparadas con el mes anterior cuando se elige uno solo ----
  const previo = meses.length === 1 ? mesAntes(meses[0]!) : null, antes = previo && todosMeses.includes(previo) ? enMes(sinMes, [previo]) : null;
  const correosDe = (ms: string[], g?: string) => correos.filter((k) => dentro(k.fecha, ms, anio) && (!g || grupoCorreo(k.tipo) === g)).length;
  const cifra = (nombre: string, f: (l: Caso[]) => Caso[]) => ({ nombre, valor: f(base).length, antes: antes && f(antes).length, abrir: () => abrir(nombre, f(base)) });
  const cifras = [cifra('Casos', (l) => l), cifra('Respondidos', (l) => l.filter((c) => situacion(c) === 'Respondidos')), cifra('Vencidos', (l) => l.filter((c) => situacion(c) === 'Vencidos')), cifra('En tutela', (l) => l.filter((c) => situacion(c) === 'En tutela')),
    cifra('Abiertos sin responsable', (l) => l.filter((c) => !c.responsable_id && c.estado !== 'Respondida')), cifra('Llegó respuesta, por revisar', (l) => l.filter((c) => c.revisar_respuesta)),
    { nombre: 'Peticiones enviadas', valor: correosDe(meses, CORREOS[0]!.nombre), antes: antes && correosDe([previo!], CORREOS[0]!.nombre), abrir: null }, { nombre: 'Correos de respuesta', valor: correosDe(meses, CORREOS[1]!.nombre), antes: antes && correosDe([previo!], CORREOS[1]!.nombre), abrir: null }];

  // ---- Arma tu gráfica ----
  const esPct = medida.startsWith('p_'), sinDona = dim === 'tema' || esPct, formaReal = sinDona && forma === 'dona' ? 'barras' : forma;
  const series = medida !== 'casos' || dividir === 'no' || dividir === dim || formaReal === 'dona' ? null : dividir === 'situacion' ? SITUACION : PRIORIDAD;
  const parte = (c: Caso) => (dividir === 'situacion' ? situacion(c) : c.prioridad);
  let grupos = [...agrupar(base, dim)].map(([k, l]) => ({ k, l, v: medir(l, medida) })).filter((g) => g.v > 0 || esPct);
  const cronologico = dim === 'mes';
  grupos.sort(cronologico ? (a, b) => a.k.localeCompare(b.k) : orden === 'nombre' ? (a, b) => a.k.localeCompare(b.k, 'es') : orden === 'menor' ? (a, b) => a.v - b.v || a.k.localeCompare(b.k, 'es') : (a, b) => b.v - a.v || b.l.length - a.l.length);
  const totalGrupos = grupos.length;
  if (tope !== 'todos' && !cronologico && formaReal !== 'dona') grupos = grupos.slice(0, Number(tope));
  const aDato = (g: { k: string; l: Caso[]; v: number }): Dato => ({ nombre: verNombre(dim, g.k), valor: g.v, partes: series?.map((s) => g.l.filter((c) => parte(c) === s.nombre).length), detalle: esPct ? `de ${g.l.length} casos` : undefined, abrir: () => abrir(verNombre(dim, g.k), g.l) });
  let datos = grupos.map(aDato);
  if (formaReal === 'dona') {
    const fijos = dim === 'situacion' ? SITUACION : dim === 'prioridad' ? PRIORIDAD : null;
    const l = [...grupos].sort((a, b) => b.v - a.v), otros = fijos ? [] : l.slice(5);
    datos = (fijos ? l : l.slice(0, 5)).map((g, i) => ({ ...aDato(g), color: fijos?.find((s) => s.nombre === g.k)?.color ?? COLORES[i] }));
    if (otros.length) { const x = otros.flatMap((g) => g.l); datos.push({ nombre: `Otros (${otros.length})`, valor: otros.reduce((a, g) => a + g.v, 0), color: '#8A8F99', abrir: () => abrir('Otros', x) }); }
  }
  const nMedida = MEDIDAS.find(([k]) => k === medida)![1], nDim = DIMENSIONES.find(([k]) => k === dim)![1];
  const cabeza = [nDim, ...(series ? [...series.map((s) => s.nombre), 'Total'] : [nMedida])], filas = datos.map((d) => [d.nombre, ...(d.partes ?? []), esPct ? `${d.valor} %` : d.valor]);

  // ---- Evolución ----
  const inicioDe = (f: string) => { if (paso === 'mes') return `${f.slice(0, 7)}-01`; if (paso === 'dia') return f; const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };
  const sigue = (f: string) => { const d = new Date(`${f}T12:00:00Z`); if (paso === 'mes') d.setUTCMonth(d.getUTCMonth() + 1); else d.setUTCDate(d.getUTCDate() + (paso === 'dia' ? 1 : 7)); return d.toISOString().slice(0, 10); };
  const seriesT = que === 'correos' ? CORREOS : SITUACION;
  const eventos: [string, string][] = que === 'casos' ? base.map((c) => [cuandoFue(c), situacion(c)]) : correos.filter((k) => dentro(k.fecha, meses, anio)).flatMap((k): [string, string][] => { const g = grupoCorreo(k.tipo); return g ? [[k.fecha, g]] : []; });
  const puntos: { clave: string; nombre: string; valores: number[] }[] = [];
  if (eventos.length) {
    const cuenta = new Map<string, number[]>();
    for (const [f, g] of eventos) { const k = inicioDe(f), v = cuenta.get(k) ?? seriesT.map(() => 0); v[seriesT.findIndex((s) => s.nombre === g)]!++; cuenta.set(k, v); }
    const ks = [...cuenta.keys()].sort(), suma = seriesT.map(() => 0);
    for (let k = ks[0]!; k <= ks.at(-1)!; k = sigue(k)) {
      let v = cuenta.get(k) ?? seriesT.map(() => 0);
      if (linea === 'acumulado') v = v.map((x, i) => (suma[i]! += x));
      puntos.push({ clave: k, nombre: paso === 'mes' ? mesCorto(k) : diaCorto(k), valores: v });
    }
  }
  const nPunto = (n: string) => (paso === 'semana' ? `Semana del ${n}` : n);

  // ---- Mapa de calor ----
  const cols = colCalor === 'mes' ? todosMeses.filter((x) => (!meses.length || meses.includes(x)) && base.some((c) => cuandoFue(c).startsWith(x))) : SITUACION.map((s) => s.nombre);
  const calor = [...agrupar(base, filaCalor)].sort((a, b) => b[1].length - a[1].length).slice(0, 12).map(([k, l]) => ({ nombre: k, celdas: cols.map((x) => l.filter((c) => (colCalor === 'mes' ? cuandoFue(c).startsWith(x) : situacion(c) === x))) }));
  const abiertos = base.filter((c) => c.estado !== 'Respondida');
  const espera = RANGOS.map(([n, a, b]): Dato => { const l = abiertos.filter((c) => c.dias >= a && c.dias <= b); return { nombre: n, valor: l.length, abrir: () => abrir(`Abiertos hace ${n} días hábiles`, l) }; });
  const porPersona = m.veedores.map((v) => { const l = base.filter((c) => c.responsable_id === v.id); return [v.nombre, l.length, cuantos(l, 'Respondidos'), cuantos(l, 'Vencidos'), v.actuaciones]; });
  const ids = new Set(base.map((c) => c.id)), repetidos = m.repetidos.filter((r) => ids.has(r.id));
  const filtrado = anio || meses.length || tema !== '0' || entidad || persona, corte = m.correos.at(-1)?.fecha;
  const actual = Number(hoy().slice(0, 4)), futuro = Number(anio) > actual;
  const anios = [...new Set([...todosMeses.map((x) => x.slice(0, 4)), ...casos.flatMap((c) => (c.seguimiento ? [c.seguimiento.slice(0, 4)] : [])), String(actual), String(actual + 1)])].sort();
  const botonesMes = todosMeses.filter((x) => x.startsWith(anio)), variosAnios = new Set(botonesMes.map((x) => x.slice(0, 4))).size > 1;
  // ---- Seguimientos programados y estimación del año que viene ----
  const conFecha = sinMes.filter((c) => c.seguimiento && c.estado !== 'Respondida' && dentro(c.seguimiento, meses, anio));
  const mesesSeg = futuro ? Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`) : [...new Set(conFecha.map((c) => c.seguimiento!.slice(0, 7)))].sort();
  const programados = mesesSeg.map((x): Dato => { const l = conFecha.filter((c) => c.seguimiento!.startsWith(x)); return { nombre: `${mesCorto(`${x}-15`)}${anio ? '' : ` ${x.slice(0, 4)}`}`, valor: l.length, abrir: () => abrir(`Seguimientos de ${nombreMes(x).toLowerCase()} de ${x.slice(0, 4)}`, l) }; });
  const cerrados = todosMeses.filter((x) => x < hoy().slice(0, 7)), abiertosHoy = sinMes.filter((c) => c.estado !== 'Respondida').length;
  const usual = cerrados.length ? Math.round(sinMes.filter((c) => cerrados.includes(cuandoFue(c).slice(0, 7))).length / cerrados.length) : 0;
  const porMes = ritmo ?? usual, tasa = respuesta ?? pct(cuantos(sinMes, 'Respondidos'), sinMes.length);
  const futuros = Array.from({ length: 12 }, (_, i) => { const n = porMes * (i + 1), r = Math.round((n * tasa) / 100); return { clave: String(i), nombre: mesCorto(`${actual + 1}-${String(i + 1).padStart(2, '0')}-15`), valores: [r, abiertosHoy + n - r] }; });
  const EST: Serie[] = [SITUACION[0]!, { nombre: 'Abiertos', color: SITUACION[1]!.color }], fin = futuros[11]!.valores;
  const seleccion = sel && <section ref={detalle} className="seleccion"><div className="titulo"><h2>{sel.titulo} ({sel.casos.length})</h2><button className="suave" onClick={() => setSel(null)}>Cerrar</button></div><Lista key={sel.titulo} casos={sel.casos} cat={cat} /></section>;
  const seguimientos = <section><h2>Seguimientos programados{anio && ` en ${anio}`}</h2>{conFecha.length ? <><p className="tenue">Casos abiertos con fecha de seguimiento. Toca un mes para verlos.</p><Columnas datos={programados} series={null} sufijo="" /></> : <p className="vacio">No hay seguimientos con fecha{anio && ` en ${anio}`}. Se ponen dentro de cada caso, en «Próximo seguimiento».</p>}</section>;
  const estimacion = <section><h2>Cómo se vería {actual + 1}</h2><p className="tenue">Es una estimación, no son datos reales. Supone el mismo número de casos nuevos cada mes y parte de los {num(abiertosHoy)} casos abiertos hoy. Cambia los números para probar.</p>
    <div className="filtros estima"><label>Casos nuevos por mes<input type="number" min={0} max={5000} value={porMes} onChange={(e) => setRitmo(Math.min(5000, Math.max(0, Math.round(Number(e.target.value)) || 0)))} /></label><label>De cada 100 nuevos, se responden<input type="number" min={0} max={100} value={tasa} onChange={(e) => setRespuesta(Math.min(100, Math.max(0, Math.round(Number(e.target.value)) || 0)))} /></label></div>
    <dl className="cifras tres"><div><dt>Casos nuevos en el año</dt><dd>{num(porMes * 12)}</dd></div><div><dt>De esos, respondidos</dt><dd>{num(fin[0]!)}</dd></div><div><dt>Abiertos al terminar el año</dt><dd>{num(fin[1]!)}</dd></div></dl>
    <Leyenda series={EST} /><Lineas puntos={futuros} series={EST} titulo={(n) => `${n} ${actual + 1} (estimado)`} />
    <p className="tenue">Al inicio usa el promedio de los meses ya terminados ({num(usual)} casos) y el porcentaje respondido hasta hoy. Son pocos meses, así que tómalo como una guía.</p></section>;
  const elegirMes = (x: string) => setMeses(meses.includes(x) ? meses.filter((y) => y !== x) : [...meses, x].sort());

  return <div className="analisis"><div className="titulo cabeza"><h1>Análisis</h1><p className="acciones no-imprimir"><button className="suave" onClick={() => window.print()}>Imprimir o PDF</button>
      <button className="suave" onClick={() => bajarCsv('casos-veedurias.csv', [['Código', 'Asunto', 'Entidad', 'Radicados', 'Temas', 'Estado', 'Situación', 'Prioridad', 'Responsable', 'Inicio', 'Último movimiento', 'Días hábiles'], ...base.map((c) => [codigo(c.id), c.asunto, c.entidad, c.radicados, c.temas.map((t) => nombres.get(t)).join(', '), c.estado, situacion(c), c.prioridad, c.responsable ?? '', m.inicios[c.id] ?? '', c.ultima_actuacion, c.dias])])}>Descargar para Excel</button></p></div>
    <div className="vistas anios" role="group" aria-label="Año">{['', ...anios].map((a) => <button key={a} aria-pressed={anio === a} onClick={() => { setAnio(a); setMeses([]); }}>{a || 'Todos los años'}</button>)}</div>
    {botonesMes.length > 0 && <div className="vistas meses" role="group" aria-label="Mes"><button aria-pressed={!meses.length} onClick={() => setMeses([])}>Todos los meses</button>{botonesMes.map((x) => <button key={x} aria-pressed={meses.includes(x)} onClick={() => elegirMes(x)}>{nombreMes(x)}{variosAnios && ` ${x.slice(0, 4)}`} <b>{enMes(sinMes, [x]).length}</b></button>)}</div>}
    <div className="filtros no-imprimir">
      <Elegir nombre="Tema" valor={tema} cambiar={setTema} opciones={[['0', 'Todos'], ...cat.temas.map((t) => [String(t.id), t.nombre] as const)]} />
      <Elegir nombre="Entidad" valor={entidad} cambiar={setEntidad} opciones={[['', 'Todas'], ...cat.entidades.map((e) => [e, e] as const)]} />
      <Elegir nombre="Responsable" valor={persona} cambiar={setPersona} opciones={[['', 'Todos'], ['nadie', 'Sin responsable'], ...cat.personas.map((p) => [String(p.id), p.nombre] as const)]} />
      <Elegir nombre="El mes de un caso es" valor={fecha} cambiar={setFecha} opciones={[['inicio', 'Cuando empezó'], ['ultima', 'Su último movimiento']]} /></div>
    <p className="tenue">{num(base.length)} casos{anio && ` de ${anio}`}{meses.length > 0 && ` de ${meses.map((x) => nombreMes(x).toLowerCase()).join(', ')}`}.{!futuro && ' Puedes marcar varios meses.'}{!futuro && corte && ` Los correos llegan hasta el ${diaCorto(corte)}.`} {filtrado ? <button className="enlace" onClick={() => { setAnio(''); setMeses([]); setTema('0'); setEntidad(''); setPersona(''); }}>Quitar filtros</button> : null}</p>

    {futuro && !base.length ? <>{seguimientos}{seleccion}{estimacion}</> : <>
    <dl className="cifras">{cifras.map((c) => <div key={c.nombre}><dt>{c.nombre}</dt><dd>{c.abrir ? <button className="enlace" onClick={c.abrir} aria-label={`Ver ${c.nombre}: ${c.valor}`}>{c.valor.toLocaleString('es-CO')}</button> : c.valor.toLocaleString('es-CO')}</dd>
      {c.antes !== null && <small>{c.valor === c.antes ? 'Igual que' : `${c.valor > c.antes ? '▲' : '▼'} ${Math.abs(c.valor - c.antes)} frente a`} {nombreMes(previo!).toLowerCase()}</small>}</div>)}</dl>

    <section><h2>Arma tu gráfica</h2>
      <div className="filtros no-imprimir"><Elegir nombre="Agrupar por" valor={dim} cambiar={setDim} opciones={DIMENSIONES} /><Elegir nombre="Medir" valor={medida} cambiar={setMedida} opciones={MEDIDAS} />
        <Elegir nombre="Dividir por color" valor={dividir} cambiar={setDividir} opciones={[['no', 'No dividir'], ['situacion', 'Situación'], ['prioridad', 'Prioridad']]} />
        <Elegir nombre="Orden" valor={orden} cambiar={setOrden} opciones={[['mayor', 'De mayor a menor'], ['menor', 'De menor a mayor'], ['nombre', 'Por nombre']]} /><Elegir nombre="Mostrar" valor={tope} cambiar={setTope} opciones={[['5', 'Los primeros 5'], ['10', 'Los primeros 10'], ['20', 'Los primeros 20'], ['todos', 'Todos']]} /></div>
      <div className="controles no-imprimir"><Botones nombre="Gráfica" valor={formaReal} cambiar={setForma} opciones={[['barras', 'Barras'], ['columnas', 'Columnas'], ['dona', 'Dona', sinDona], ['tabla', 'Tabla']]} />
        <button className="suave" onClick={() => bajarCsv('grafica.csv', [cabeza, ...filas])}>Descargar estos datos</button></div>
      <h3>{nMedida} por {nDim.toLowerCase()}{grupos.length < totalGrupos && ` (${grupos.length} de ${totalGrupos})`}</h3>
      {dim === 'tema' && <p className="tenue">Un caso puede tener más de un tema, por eso la dona no está disponible.</p>}
      {!datos.length ? <p className="vacio">No hay casos con estos filtros.</p> : formaReal === 'tabla' ? <Tabla cabeza={cabeza} filas={filas} /> : <>
        {series && <Leyenda series={series} />}
        {formaReal === 'dona' ? <Dona datos={datos} /> : formaReal === 'columnas' ? <Columnas datos={datos} series={series} sufijo={esPct ? ' %' : ''} /> : <Barras datos={datos} series={series} sufijo={esPct ? ' %' : ''} />}
        <p className="tenue no-imprimir">Toca una parte de la gráfica para ver sus casos.</p></>}
    </section>
    {seleccion}

    <section><h2>Cómo va en el tiempo</h2>
      <div className="controles no-imprimir"><Botones nombre="Ver" valor={que} cambiar={setQue} opciones={[['correos', 'Correos'], ['casos', 'Casos']]} /><Botones nombre="Cada" valor={paso} cambiar={setPaso} opciones={[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']]} />
        <Botones nombre="Gráfica" valor={linea} cambiar={setLinea} opciones={[['lineas', 'Líneas'], ['columnas', 'Columnas'], ['acumulado', 'Acumulado'], ['tabla', 'Tabla']]} /></div>
      {!puntos.length ? <p className="vacio">No hay datos con estos filtros.</p> : linea === 'tabla' ? <Tabla cabeza={[paso === 'mes' ? 'Mes' : paso === 'semana' ? 'Semana del' : 'Día', ...seriesT.map((s) => s.nombre)]} filas={puntos.map((p) => [p.nombre, ...p.valores])} /> : <><Leyenda series={seriesT} />
        {linea === 'columnas' ? <Columnas datos={puntos.map((p) => ({ nombre: p.nombre, titulo: nPunto(p.nombre), valor: p.valores.reduce((a, b) => a + b, 0), partes: p.valores }))} series={seriesT} sufijo="" /> : linea === 'acumulado' ? <Areas puntos={puntos} series={seriesT} titulo={nPunto} /> : <Lineas puntos={puntos} series={seriesT} titulo={nPunto} />}</>}
      {que === 'casos' && <p className="tenue">El color muestra la situación de hoy, no la que tenían en esa fecha.</p>}
    </section>

    {seguimientos}
    <section><h2>Mapa de calor</h2><div className="controles no-imprimir"><Botones nombre="Filas" valor={filaCalor} cambiar={setFilaCalor} opciones={[['entidad', 'Entidades'], ['tema', 'Temas']]} /><Botones nombre="Columnas" valor={colCalor} cambiar={setColCalor} opciones={[['mes', 'Meses'], ['situacion', 'Situación']]} /></div>
      <p className="tenue">Más oscuro: más casos. Se muestran las 12 filas con más casos.</p>
      {calor.length ? <Calor columnas={cols.map((x) => (colCalor === 'mes' ? nombreMes(x) : x))} filas={calor.map((f) => ({ nombre: f.nombre, celdas: f.celdas.map((l, i) => ({ valor: l.length, abrir: () => abrir(`${f.nombre} · ${colCalor === 'mes' ? nombreMes(cols[i]!) : cols[i]}`, l) })) }))} /> : <p className="vacio">No hay casos con estos filtros.</p>}</section>

    <div className="columnas">
      <section><h2>Cuánto llevan esperando</h2><p className="tenue">Casos abiertos, en días hábiles desde el último movimiento.</p><Columnas datos={espera} series={null} sufijo="" /></section>
      <section><h2>Lo que más se repite</h2>{repetidos.length ? <ol className="enlaces">{repetidos.map((r) => <li key={r.id}><b>{r.veces} veces</b> · <a href={`#/caso/${r.id}`}>{r.asunto}</a><small>{codigo(r.id)} · {r.entidad}{r.reportes > 0 && ` · ${r.reportes} desde la app`}</small></li>)}</ol> : <p className="vacio">Ningún caso se ha repetido con estos filtros.</p>}</section>
      <section><h2>Trabajo por persona</h2><Tabla cabeza={['Persona', 'Casos', 'Respondidos', 'Vencidos', 'Movimientos (30 días)']} filas={porPersona} /></section>
      {!CONSULTA && <Registro fallo={fallo} alRevisar={() => Promise.all([traer(), alCambiar()])} />}
    </div></>}</div>;
}
