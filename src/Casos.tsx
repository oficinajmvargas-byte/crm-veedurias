// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { CONSULTA } from './consulta.ts';
import { ErrorApi, codigo, dia, hoy, pedir, plano, type Caso, type Catalogo, type Yo } from './api.ts';

const abierto = (c: Caso) => c.estado !== 'Respondida';
export const tocaSeguir = (c: Caso) => abierto(c) && Boolean(c.seguimiento) && c.seguimiento! <= hoy();
const VISTAS: [string, string, (c: Caso) => boolean][] = [
  ['todos', 'Todos', () => true],
  ['vencidos', 'Vencidos', (c) => c.alerta === 'Vencida'],
  ['por-vencer', 'Por vencer', (c) => c.alerta === 'Por vencer'],
  ['tutela', 'En tutela', (c) => c.alerta === 'En tutela'],
  ['otros', 'Otros abiertos', (c) => abierto(c) && !['Vencida', 'Por vencer', 'En tutela'].includes(c.alerta)],
  ['respondidos', 'Respondidos', (c) => !abierto(c)],
  // Hasta aquí van en el panorama (cada caso cae en uno solo). Las demás van en «Más vistas».
  ['libres', 'Sin responsable', (c) => abierto(c) && !c.responsable_id],
  ['completar', 'Datos por completar', (c) => abierto(c) && !c.radicados],
  ['seguimiento', 'Seguimiento hoy o atrasado', tocaSeguir],
  ['programados', 'Con fecha de seguimiento', (c) => Boolean(c.seguimiento)],
  ['revisar', 'Llegó respuesta', (c) => c.revisar_respuesta],
  ['repetidos', 'Posibles repetidos', (c) => c.posibles > 0],
  ['pendientes', 'Sin respuesta', abierto],
];
const PANORAMA = VISTAS.slice(1, 6), EXTRA = VISTAS.slice(6);
const PESO: Record<string, number> = { Vencida: 0, 'Por vencer': 1, Reiterar: 2, 'En tutela': 3, Verificar: 4, 'Subir documentos': 5, 'Seguir en otra entidad': 6, 'En término': 7, 'Al día': 8 };
const PRIO: Record<string, number> = { Alta: 0, Media: 1, Baja: 2 };
const urgencia = (a: Caso, b: Caso) => PESO[a.alerta]! - PESO[b.alerta]! || PRIO[a.prioridad]! - PRIO[b.prioridad]! || b.dias - a.dias || a.id - b.id;
const letras = (a: string, b: string) => a.localeCompare(b, 'es');
type Orden = 'urgencia' | 'seguimiento' | 'antiguo' | 'reciente' | 'prioridad' | 'entidad' | 'tema';
const ORDENES: [Orden, string][] = [['urgencia', 'Más urgente'], ['seguimiento', 'Fecha de seguimiento'], ['antiguo', 'Más antiguo'], ['reciente', 'Más reciente'], ['prioridad', 'Prioridad'], ['entidad', 'Entidad A–Z'], ['tema', 'Tema']];

export const Alerta = ({ c }: { c: Caso }) => <span className={`alerta a-${plano(c.alerta).replaceAll(' ', '-')}`}>{c.alerta}</span>;

const dias = (n: number) => `${n} ${n === 1 ? 'día hábil' : 'días hábiles'}`;
/** Barra del plazo legal: lo azul es el plazo y lo rojo es lo que la entidad se ha pasado. Solo cuando el plazo sigue corriendo. */
export function Plazo({ c }: { c: Caso }) {
  if (!abierto(c)) return <span className="tenue">{dia(c.ultima_actuacion)}</span>;
  if (!['Vencida', 'Por vencer', 'En término'].includes(c.alerta)) return <span className="tenue">{dias(c.dias)} desde el último movimiento</span>;
  const pasados = c.dias - c.plazo, total = Math.max(c.dias, c.plazo);
  return <span className="plazo"><span className="plazo-barra" aria-hidden="true"><i style={{ width: `${(Math.min(c.dias, c.plazo) / total) * 100}%` }} />{pasados > 0 && <i className="pasado" style={{ width: `${(pasados / total) * 100}%` }} />}</span>
    <span className={pasados > 0 ? 'plazo-texto tarde' : 'plazo-texto'}>{pasados > 0 ? `${dias(pasados)} de retraso` : pasados === 0 ? 'El plazo termina hoy' : `${pasados === -1 ? 'Queda' : 'Quedan'} ${dias(-pasados)}`}</span></span>;
}

function Panorama({ casos, vista, elegir }: { casos: Caso[]; vista: string; elegir: (v: string) => void }) {
  const partes = PANORAMA.map(([k, n, f]) => ({ k, n, v: casos.filter(f).length }));
  return <section className="panorama"><h1><b>{casos.length.toLocaleString('es-CO')}</b> {casos.length === 1 ? 'caso' : 'casos'} en seguimiento</h1>
    <div className="franja" aria-hidden="true">{partes.filter((p) => p.v > 0).map((p) => <i key={p.k} className={`f-${p.k}`} style={{ flexGrow: p.v }} data-apagada={vista !== p.k && partes.some((x) => x.k === vista)} />)}</div>
    <div className="partes" role="group" aria-label="Ver por situación">{partes.map((p) => <button key={p.k} aria-pressed={vista === p.k} onClick={() => elegir(vista === p.k ? 'todos' : p.k)}><b>{p.v.toLocaleString('es-CO')}</b><span><i className={`f-${p.k}`} />{p.n}</span></button>)}</div></section>;
}

export function Lista({ casos, cat, fechas, falta }: { casos: Caso[]; cat: Catalogo; fechas?: boolean; falta?: boolean }) {
  const [cuantos, setCuantos] = useState(50);
  const temas = new Map(cat.temas.map((t) => [t.id, t.nombre]));
  if (!casos.length) return <p className="vacio">No hay casos aquí.</p>;
  return <>
    <ul className="lista">{casos.slice(0, cuantos).map((c) => <li key={c.id}><a href={`#/caso/${c.id}`}>
      <span className="cod">{codigo(c.id)}</span>
      <span className="cuerpo"><strong>{c.asunto}</strong><span>{c.entidad}{c.radicados && ` · Rad. ${c.radicados}`}</span>
        <span className="tenue">{c.temas.map((t) => temas.get(t)).join(' · ')}{c.reportes > 0 && ` · ${c.reportes} ${c.reportes === 1 ? 'reporte' : 'reportes'} de la app`}{c.unidos > 0 && ` · ${c.unidos} ${c.unidos === 1 ? 'caso unido' : 'casos unidos'}`}</span>
        {falta && <span><b>Falta el radicado.</b>{c.pista_radicado && ' Hay uno para confirmar en sus correos.'}</span>}</span>
      <span className="fecha">{c.seguimiento ? <><small>Seguimiento</small><b>{dia(c.seguimiento)}</b></> : fechas && <small>Sin fecha de seguimiento</small>}</span>
      <span className="lado"><Alerta c={c} />{c.revisar_respuesta && <span className="alerta a-nueva">Llegó respuesta</span>}{c.posibles > 0 && <span className="alerta a-verificar">Posible repetido</span>}
        <Plazo c={c} /><span className="tenue">{c.responsable ?? 'Sin responsable'}. Prioridad {c.prioridad.toLowerCase()}</span></span>
    </a></li>)}</ul>
    {casos.length > cuantos && <button className="suave mas" onClick={() => setCuantos(cuantos + 100)}>Ver más ({casos.length - cuantos})</button>}
  </>;
}

// Los filtros se recuerdan al abrir un caso y volver, hasta salir o cerrar la pestaña.
type Filtros = { vista: string; orden: Orden; q: string; tema: number; entidad: string; persona: number };
const LIMPIO: Filtros = { vista: 'todos', orden: 'urgencia', q: '', tema: 0, entidad: '', persona: 0 }, GUARDADO = 'crm-filtros';
export const olvidarFiltros = () => { try { sessionStorage.removeItem(GUARDADO); } catch { /* sin guardar */ } };
function filtrosGuardados(): Filtros {
  try { const f = { ...LIMPIO, ...(JSON.parse(sessionStorage.getItem(GUARDADO) ?? '{}') as Partial<Filtros>) }; return VISTAS.some(([k]) => k === f.vista) && ORDENES.some(([k]) => k === f.orden) ? f : LIMPIO; } catch { return LIMPIO; }
}

export function Casos({ cat, casos }: { cat: Catalogo; casos: Caso[] }) {
  const [filtros, setFiltros] = useState(filtrosGuardados), [abiertos, setAbiertos] = useState(false), { vista, orden, q, tema, entidad, persona } = filtros;
  const poner = (f: Partial<Filtros>) => setFiltros((a) => ({ ...a, ...f }));
  useEffect(() => { try { sessionStorage.setItem(GUARDADO, JSON.stringify(filtros)); } catch { /* sin guardar */ } }, [filtros]);
  const base = useMemo(() => {
    const p = plano(q).split(/\s+/).filter(Boolean);
    return casos.filter((c) => (!tema || c.temas.includes(tema)) && (!entidad || c.entidad === entidad) && (!persona || c.responsable_id === persona)
      && (!p.length || p.every((x) => plano(`${codigo(c.id)} ${c.asunto} ${c.entidad} ${c.radicados} ${c.observacion} ${c.texto_unidos ?? ''}`).includes(x))));
  }, [casos, q, tema, entidad, persona]);
  const visibles = useMemo(() => {
    const nombre = new Map(cat.temas.map((t) => [t.id, t.nombre])), nt = (c: Caso) => nombre.get(c.temas[0]!) ?? '';
    const regla: Record<Orden, (a: Caso, b: Caso) => number> = {
      urgencia, seguimiento: (a, b) => letras(a.seguimiento ?? '9999', b.seguimiento ?? '9999') || urgencia(a, b), antiguo: (a, b) => letras(a.ultima_actuacion, b.ultima_actuacion) || a.id - b.id, reciente: (a, b) => letras(b.ultima_actuacion, a.ultima_actuacion) || a.id - b.id,
      prioridad: (a, b) => PRIO[a.prioridad]! - PRIO[b.prioridad]! || urgencia(a, b), entidad: (a, b) => letras(a.entidad, b.entidad) || urgencia(a, b), tema: (a, b) => letras(nt(a), nt(b)) || urgencia(a, b),
    };
    return base.filter(VISTAS.find(([k]) => k === vista)![2]).sort((a, b) => (vista === 'completar' ? Number(!a.pista_radicado) - Number(!b.pista_radicado) : 0) || regla[orden](a, b));
  }, [base, vista, orden, cat]);
  const filtrado = Boolean(q || tema || entidad || persona), cuantos = [tema, entidad, persona, EXTRA.some(([k]) => k === vista)].filter(Boolean).length;
  return <>
    <Panorama casos={base} vista={vista} elegir={(v) => poner({ vista: v })} />
    {!CONSULTA && <div className="titulo centro"><a className="boton" href="#/nuevo">Crear caso</a></div>}
    <div className={abiertos ? 'filtros' : 'filtros cerrados'}>
      <label className="ancho">Buscar<input type="search" value={q} onChange={(e) => poner({ q: e.target.value })} placeholder="Asunto, entidad, radicado o código" /></label>
      <button className="suave solo-celular" aria-expanded={abiertos} onClick={() => setAbiertos(!abiertos)}>{abiertos ? 'Ocultar filtros' : 'Filtros y orden'}{cuantos > 0 && ` (${cuantos})`}</button>
      <label>Tema<select value={tema} onChange={(e) => poner({ tema: Number(e.target.value) })}><option value={0}>Todos</option>{cat.temas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
      <label>Entidad<select value={entidad} onChange={(e) => poner({ entidad: e.target.value })}><option value="">Todas</option>{cat.entidades.map((e) => <option key={e}>{e}</option>)}</select></label>
      <label>Responsable<select value={persona} onChange={(e) => poner({ persona: Number(e.target.value) })}><option value={0}>Todos</option>{cat.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
      <label>Ordenar por<select value={orden} onChange={(e) => poner({ orden: e.target.value as Orden })}>{ORDENES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <label>Más vistas<select value={EXTRA.some(([k]) => k === vista) ? vista : ''} onChange={(e) => poner({ vista: e.target.value || 'todos' })}><option value="">Ninguna</option>{EXTRA.map(([k, n, f]) => <option key={k} value={k}>{n} ({base.filter(f).length})</option>)}</select></label>

    </div>
    <p className="cuenta-casos">{vista === 'todos' ? 'Todos' : VISTAS.find(([k]) => k === vista)![1]}: <b>{visibles.length.toLocaleString('es-CO')}</b> {visibles.length === 1 ? 'caso' : 'casos'}{(filtrado || vista !== 'todos') && <> <button className="enlace" onClick={() => poner({ q: '', tema: 0, entidad: '', persona: 0, vista: 'todos' })}>Ver todos</button></>}</p>
    <Lista key={JSON.stringify(filtros)} casos={visibles} cat={cat} falta={vista === 'completar'} />
  </>;
}

export function ParaMi({ yo, cat, casos, avisos }: { yo: Yo; cat: Catalogo; casos: Caso[]; avisos: ReactNode }) {
  const manana = new Date(Date.parse(hoy()) + 86_400_000).toISOString().slice(0, 10);
  // Los propios y, para los admins, también los de otros con seguimiento cercano. Del más pronto al más lejano; sin fecha, al final.
  const mios = casos.filter((c) => abierto(c) && (CONSULTA ? c.responsable_id || c.seguimiento : c.responsable_id === yo.id || (yo.rol === 'admin' && c.seguimiento && c.seguimiento <= manana))).sort(urgencia);
  const conFecha = mios.filter((c) => c.seguimiento).sort((a, b) => letras(a.seguimiento!, b.seguimiento!)), sinFecha = mios.filter((c) => !c.seguimiento);
  const cola = casos.filter((c) => !c.responsable_id && abierto(c) && c.temas.some((t) => yo.temas.includes(t))).sort(urgencia);
  return <>
    <h1>Procesos</h1>
    {CONSULTA ? <p className="tenue">Casos abiertos con responsable o con fecha de seguimiento.</p> : <p>Tus skills: {yo.temas.length ? cat.temas.filter((t) => yo.temas.includes(t.id)).map((t) => <span className="ficha" key={t.id}>{t.nombre}</span>) : 'todavía no tienes. Un admin te las puede agregar.'}</p>}
    {avisos}
    <h2>Casos abiertos ({mios.length})</h2>
    {conFecha.length > 0 && <Lista casos={conFecha} cat={cat} />}
    {(sinFecha.length > 0 || !mios.length) && <div className="sin-fecha"><Lista casos={sinFecha} cat={cat} fechas /></div>}
    {yo.temas.length > 0 && <><h2>De tus temas y sin responsable ({cola.length})</h2><p className="tenue">Tienes prioridad para tomarlos.</p><Lista casos={cola} cat={cat} /></>}
  </>;
}

export function ElegirTemas({ cat, valor, cambiar, titulo }: { cat: Catalogo; valor: number[]; cambiar: (v: number[]) => void; titulo: string }) {
  return <fieldset className="temas"><legend>{titulo}</legend>{cat.temas.map((t) => <label key={t.id}><input type="checkbox" checked={valor.includes(t.id)}
    onChange={(e) => cambiar(e.target.checked ? [...valor, t.id] : valor.filter((x) => x !== t.id))} />{t.nombre}</label>)}</fieldset>;
}

export function NuevoCaso({ cat, alCrear }: { cat: Catalogo; alCrear: (id: number) => unknown }) {
  const [temas, setTemas] = useState<number[]>([]), [error, setError] = useState(''), [parecidos, setParecidos] = useState<{ id: number; asunto: string; motivo: string }[]>([]), [datos, setDatos] = useState<Record<string, unknown>>({});
  const crear = async (d: Record<string, unknown>) => {
    setError('');
    try { await alCrear((await pedir<{ id: number }>('/casos', 'POST', d)).id); }
    catch (x) { setError((x as Error).message); setDatos(d); setParecidos(x instanceof ErrorApi && Array.isArray(x.datos.repetidos) ? x.datos.repetidos : []); }
  };
  const enviar = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void crear({ ...Object.fromEntries(new FormData(e.currentTarget)), temas }); };
  return <form className="hoja" onSubmit={enviar} onChange={() => setParecidos([])}><h1>Crear caso</h1>
    <label>Entidad<input name="entidad" list="entidades" required /></label><datalist id="entidades">{cat.entidades.map((e) => <option key={e} value={e} />)}</datalist>
    <label>Asunto<input name="asunto" required /></label>
    <div className="dos"><label>Radicado (si ya lo tienes)<input name="radicados" /></label><label>Fecha en que se radicó<input name="fecha" type="date" required /></label></div>
    <label>Prioridad<select name="prioridad" defaultValue="Media">{cat.prioridades.map((p) => <option key={p}>{p}</option>)}</select></label>
    <ElegirTemas cat={cat} valor={temas} cambiar={setTemas} titulo="Temas" />
    {error && <p className="error" role="alert">{error}</p>}
    {parecidos.length > 0 && <ul className="pares">{parecidos.map((p) => <li key={p.id}><p className="tenue">{p.motivo}</p><a href={`#/caso/${p.id}`} target="_blank" rel="noreferrer">{codigo(p.id)}</a> <strong>{p.asunto}</strong>
      <p className="acciones"><button type="button" onClick={() => crear({ ...datos, unir_a: p.id })}>Es este: unirlo</button></p></li>)}</ul>}
    <div>{parecidos.length > 0 ? <button type="button" className="suave" onClick={() => crear({ ...datos, aparte: true })}>Es otro caso: crearlo aparte</button> : <button>Crear caso</button>} <a href="#/casos">Cancelar</a></div>
  </form>;
}
