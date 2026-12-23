// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Une solo los correos sueltos con su caso, siguiendo la cadena: petición → registro con su número → respuesta con ese número.
// Regla: se une cuando la pista señala un único caso. Si no, no se adivina: queda guardado en «Correos por identificar» de su entidad
// y se vuelve a intentar cada vez, porque la respuesta que llega después suele decir de qué era.
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { entidadOficial, radicadosDe } from '../importar/limpiar.ts';
import { anotar, principalDe } from './unir.ts';

type Fila = Record<string, any>;
export const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Las 20 alcaldías locales y la Secretaría de Gobierno escriben desde el mismo dominio: quién es se sabe por lo que va antes de la arroba. */
const GOBIERNO = 'gobiernobogota.gov.co', LOCALIDADES: Record<string, string> = { usaquen: 'Alcaldía Local de Usaquén', chapinero: 'Alcaldía Local de Chapinero', santafe: 'Alcaldía Local de Santa Fe', scristobal: 'Alcaldía Local de San Cristóbal', usme: 'Alcaldía Local de Usme', tunjuelito: 'Alcaldía Local de Tunjuelito', bosa: 'Alcaldía Local de Bosa', kennedy: 'Alcaldía Local de Kennedy', fontibon: 'Alcaldía Local de Fontibón', engativa: 'Alcaldía Local de Engativá', suba: 'Alcaldía Local de Suba', bunidos: 'Alcaldía Local de Barrios Unidos', teusaquillo: 'Alcaldía Local de Teusaquillo', martires: 'Alcaldía Local de Los Mártires', anarino: 'Alcaldía Local de Antonio Nariño', paranda: 'Alcaldía Local de Puente Aranda', candelaria: 'Alcaldía Local de La Candelaria', ruribe: 'Alcaldía Local de Rafael Uribe Uribe', cbolivar: 'Alcaldía Local de Ciudad Bolívar', sumapaz: 'Alcaldía Local de Sumapaz', nivelcentral: 'Sec. Gobierno' };
export const dominio = (c: string) => {
  const [quien = '', d = ''] = c.split('@'), local = d === GOBIERNO ? Object.keys(LOCALIDADES).find((l) => quien.includes(l)) : undefined;
  return local ? `${local}@${d}` : d;
};
/** El asunto sin años ni signos, para buscarlo dentro de un correo. */
export const clave = (asunto: string) => plano(asunto).replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const COMUNES = new Set(['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.es', 'icloud.com', 'live.com', 'googlemail.com', 'google.com']);
const DE_LA_OFICINA = ['Interno del equipo', 'Petición enviada', 'Enviado por la oficina (otro)', 'Reiteración (solicitud de respuesta integral)'];
/** «Bogotá te escucha» escribe por todas las entidades desde una sola dirección, y varias contestan con el mismo número:
 *  ese número dice el tema, no quién respondió. La entidad se toma de la firma del correo. */
export const compartido = (de: string) => /^avisoinformativo_sdqs@/.test(de);
export const deBogota = (x: string) => /^\d{6,8}20\d\d$/.test(x);
/** Un tema corto («Traslado por competencia») sale en cualquier correo: no sirve para reconocer un caso. */
export const LARGO_TEMA = 32;
/** Dentro del texto solo cuentan los números que parecen radicado (llevan el año): así no se confunden con teléfonos o NIT. */
export const esRadicado = (x: string) => /20(2[4-9])/.test(x) && !/^20\d{6}$/.test(x) && radicadosDe(x).size > 0;

/** Número de tutela, escrito de cualquiera de las formas que usan los juzgados → «TUTELA-2026-2222»; el de «tutela en línea» → «LINEA-1111111». */
export function tutelasDe(t: string, esTutela = /tutela/i.test(t)): Set<string> {
  const r = new Set<string>(); if (!esTutela) return r;
  for (const x of t.replace(/(\d)\s*-\s*(?=\d)/g, '$1-').match(/\d[\d-]{5,34}\d/g) ?? []) {
    const n = x.replace(/-/g, ''), m = /^\d{12}(20\d\d)(\d{5})\d{0,2}$/.exec(n) ?? /^\d{2}(20\d\d)(\d{5})00$/.exec(n) ?? /^(20[2-3]\d)-0*(\d{2,5})(?:-\d\d)?$/.exec(x);
    if (m && Number(m[2]) > 31) r.add(`TUTELA-${m[1]}-${Number(m[2])}`);
  }
  for (const x of t.matchAll(/tutela(?: en l[ií]nea)?(?: con n[uú]mero| n[uú]mero| no\.?| n[°º]\.?)?\s*:?\s*(4\d{6})\b/gi)) r.add(`LINEA-${x[1]}`);
  return r;
}

/** El caso de cada entidad donde se guarda lo que todavía no se sabe a qué petición pertenece. */
export const GUARDADOS = 'Correos por identificar';
const EN_GUARDADOS = `SELECT id FROM casos WHERE asunto = '${GUARDADOS}'`;
/** Lo que no es de un caso: notas del equipo, avisos de la cuenta (usuario creado, recordatorios) y lo que la oficina escribe a otras personas. */
export const DE_UN_CASO = `m.tipo NOT IN ('Interno del equipo','Enviado por la oficina (otro)') AND m.asunto NOT LIKE 'Registro exitoso de peticionario%' AND m.asunto NOT LIKE 'Asignaciones en el Sistema%' AND m.asunto NOT LIKE '%recuperaci_n de login%' AND m.asunto NOT LIKE '%encuesta%' AND m.asunto NOT LIKE '%C_mo te fue con%' AND m.asunto NOT LIKE '%c_digo de validaci_n%' AND m.asunto NOT LIKE 'Verificaci_n Email%' AND m.asunto NOT LIKE 'Recall:%' AND coalesce(m.remitente,'') NOT LIKE '%@email.openai.com'`;
/** Sin caso de verdad: los guardados no cuentan. */
export const SIN_CASO = `NOT EXISTS (SELECT 1 FROM caso_correos k WHERE k.correo_id = m.id AND k.caso_id NOT IN (${EN_GUARDADOS}))`;

export function ayudante(db: DatabaseSync) {
  return { una: (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as Fila | undefined, todas: (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).all(...p) as Fila[], correr: (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).run(...p) };
}
/** A qué entidad pertenece un correo, según los que ya se conocen de ese dominio. */
export function entidadesPorDominio(db: DatabaseSync) {
  const { todas } = ayudante(db), dominios = new Map<string, Map<number, number>>();
  for (const f of todas(`SELECT remitente, entidad_id FROM correos WHERE remitente LIKE '%@%' AND tipo NOT IN (${DE_LA_OFICINA.map(() => '?').join()})`, ...DE_LA_OFICINA)) {
    const d = dominio(String(f.remitente).toLowerCase().replace(/[<>\s].*$/, ''));
    if (!d || COMUNES.has(d) || d.endsWith(GOBIERNO) || compartido(String(f.remitente).toLowerCase())) continue;
    const m = dominios.get(d) ?? new Map<number, number>(); dominios.set(d, m);
    if (f.entidad_id) m.set(f.entidad_id, (m.get(f.entidad_id) ?? 0) + 1);
  }
  const locales = new Map(todas('SELECT id, nombre FROM entidades').map((e) => [e.nombre as string, e.id as number]));
  return { conocido: (d: string) => dominios.has(d), de: (d: string): number | null => {
    if (d.endsWith(GOBIERNO)) return locales.get(LOCALIDADES[d.split('@')[0]!] ?? '') ?? null;
    const m = [...(dominios.get(d) ?? [])].sort((a, b) => b[1] - a[1]), total = m.reduce((s, x) => s + x[1], 0);
    return m[0] && m[0][1] >= 2 && m[0][1] / total >= 0.9 ? m[0][0] : null;
  } };
}
/** «Subred Integrada de Servicios de Salud Sur E.S.E.» → «subred sur»: el nombre sin lo que cada quien escribe distinto. */
const nucleo = (n: string) => clave(n).replace(/\bintegrada de servicios de salud\b|\bunidad administrativa especial( de)?\b|\bs a s\b|\bs a\b|\be s p\b|\be s e\b|\bde bogota( d c)?$/g, ' ').replace(/\s+/g, ' ').trim();
const SIGLAS: Record<string, string> = { 'instituto para la economia social': 'ipes', 'empresa de acueducto y alcantarillado': 'eaab' };
/** El nombre largo que usa «Bogotá te escucha» → la entidad del CRM. */
export function buscarEntidad(db: DatabaseSync) {
  const l = ayudante(db).todas('SELECT id, nombre FROM entidades'), porNombre = new Map(l.map((e) => [clave(e.nombre), e.id as number])), nombres = new Set(l.map((e) => e.nombre as string));
  return (n: string): number | null => {
    const t = n.trim().replace(/\s+/g, ' '), oficial = entidadOficial(t, nombres), corto = clave(t).replace(/^secretaria (distrital )?(de |del |de la )?/, 'sec ');
    if (!t) return null;
    if (oficial && porNombre.has(clave(oficial))) return porNombre.get(clave(oficial))!;
    if (porNombre.has(clave(t))) return porNombre.get(clave(t))!;
    const c = l.filter((e) => clave(e.nombre).replace(/^sec (de |del |de la )?/, 'sec ') === corto);
    if (c.length === 1) return c[0]!.id;
    // «Instituto … – IDPC»: la sigla del final, o el mismo nombre sin «S.A.», «de Bogotá», etc.
    const sigla = /[–-]\s*([\p{L}]{3,8})$/u.exec(t)?.[1], n2 = nucleo(t.replace(/\s+–\s*[\p{L}]{3,8}$/u, '')), s = l.filter((e) => (sigla && clave(e.nombre) === clave(sigla)) || clave(e.nombre) === SIGLAS[n2] || nucleo(e.nombre) === n2);
    if (s.length === 1) return s[0]!.id;
    // «Orquesta Filarmónica de Bogotá - OFB»: el nombre del CRM viene completo dentro del largo. Si caben dos, gana el más largo.
    const dentro = l.map((e) => ({ id: e.id as number, n: nucleo(e.nombre) })).filter((e) => e.n.length >= 3 && !e.n.startsWith('sec ') && ` ${nucleo(t)} `.includes(` ${e.n} `)).sort((x, y) => y.n.length - x.n.length);
    return dentro[0] && dentro[0].n.length > (dentro[1]?.n.length ?? 0) ? dentro[0].id : null;
  };
}

/** Radicado → casos, sumando los números que traen los correos ya unidos a un solo caso. */
export function casosPorCodigo(db: DatabaseSync): Map<string, Map<number, number>> {
  const { todas } = ayudante(db), m = new Map<string, Map<number, number>>(), entidad = new Map<number, number>();
  const poner = (x: string, caso: number) => m.set(x, (m.get(x) ?? new Map()).set(caso, entidad.get(caso)!));
  const casos = todas('SELECT id, entidad_id, coalesce(asunto_original, asunto) t, radicados FROM casos');
  for (const c of casos) entidad.set(c.id, c.entidad_id);
  for (const c of casos) for (const x of radicadosDe(`${c.t} ${c.radicados}`)) poner(x, principalDe(db, c.id));
  for (const c of casos) for (const x of tutelasDe(`${c.t} ${/tutela/i.test(c.t) ? c.radicados : ''}`)) poner(x, principalDe(db, c.id));
  // Un número que sale en muchos correos es de una firma o una norma, no de un caso.
  const usos = new Map<string, Set<string>>(), sumar = (x: string, id: string) => usos.set(x, (usos.get(x) ?? new Set()).add(id));
  const codigos = [...todas("SELECT correo_id id, valor FROM correo_pistas WHERE tipo = 'codigo'"), ...todas("SELECT id, coalesce(radicados,'') || ' ' || asunto valor FROM correos").flatMap((c) => [...radicadosDe(c.valor)].map((valor) => ({ id: c.id, valor })))];
  for (const c of codigos) sumar(c.valor, c.id);
  const unCaso = new Map<string, number>();
  for (const k of todas(`SELECT correo_id, group_concat(caso_id) l FROM caso_correos WHERE caso_id NOT IN (${EN_GUARDADOS}) GROUP BY correo_id`)) { const s = new Set(String(k.l).split(',').map((x) => principalDe(db, Number(x)))); if (s.size === 1) unCaso.set(k.correo_id, [...s][0]!); }
  // Un correo que cita muchos números es una lista: no enseña nada. Y si el número ya es de un caso, manda el caso.
  const cita = new Map<string, number>(), propios = new Set(m.keys());
  for (const c of codigos) cita.set(c.id, (cita.get(c.id) ?? 0) + 1);
  for (const c of codigos) if (unCaso.has(c.id) && !propios.has(c.valor) && !deBogota(c.valor) && usos.get(c.valor)!.size <= 12 && cita.get(c.id)! <= 6) poner(c.valor, unCaso.get(c.id)!);
  return m;
}

/** Número de «Bogotá te escucha» → tema, según los correos que traen los dos. Vale si un tema gana con claridad. */
function temasPorNumero(pistas: Iterable<{ tipo: string; valor: string }[]>): Map<string, string> {
  const cuenta = new Map<string, Map<string, number>>(), juntos = new Map<string, Set<string>>(), r = new Map<string, string>();
  for (const l of pistas) {
    const t = l.filter((p) => p.tipo === 'asunto' && p.valor.length >= LARGO_TEMA), n = l.filter((p) => p.tipo === 'codigo' && deBogota(p.valor));
    if (t.length === 1 && n.length === 1) { const m = cuenta.get(n[0]!.valor) ?? new Map<string, number>(); cuenta.set(n[0]!.valor, m.set(t[0]!.valor, (m.get(t[0]!.valor) ?? 0) + 1)); }
    // Un correo que contesta varios números a la vez dice el tema de todos; solo se usa si no hay nada más claro.
    else if (t.length === 1 && n.length > 1 && n.length <= 4) for (const x of n) juntos.set(x.valor, (juntos.get(x.valor) ?? new Set<string>()).add(t[0]!.valor));
  }
  for (const [n, m] of cuenta) { const [a, b] = [...m].sort((x, y) => y[1] - x[1]); if (!b || a![1] >= 3 * b[1]) r.set(n, a![0]); }
  for (const [n, s] of juntos) if (!cuenta.has(n) && s.size === 1) r.set(n, [...s][0]!);
  return r;
}
function pistasPorCorreo(db: DatabaseSync) {
  const m = new Map<string, { tipo: string; valor: string }[]>();
  for (const p of ayudante(db).todas('SELECT correo_id, tipo, valor FROM correo_pistas')) { const l = m.get(p.correo_id); if (l) l.push({ tipo: p.tipo, valor: p.valor }); else m.set(p.correo_id, [{ tipo: p.tipo, valor: p.valor }]); }
  return m;
}
/** Para los archivos: el número de «Bogotá te escucha» más la entidad de la carpeta señalan el caso. */
export function casoPorNumero(db: DatabaseSync): (numero: string, entidad: number) => number | null {
  const temas = temasPorNumero(pistasPorCorreo(db).values()), casos = ayudante(db).todas('SELECT id, entidad_id, asunto FROM casos');
  return (numero, entidad) => { const t = temas.get(numero), l = t ? [...new Set(casos.filter((c) => c.entidad_id === entidad && clave(c.asunto) === t).map((c) => principalDe(db, c.id)))] : []; return l.length === 1 ? l[0]! : null; };
}

/** Número de «Bogotá te escucha» → el caso donde se registró esa petición: el que lo tiene escrito o al que se unió su aviso de registro. */
function casoDeCadaPeticion(db: DatabaseSync): Map<string, number> {
  const { todas } = ayudante(db), escrito = new Map<string, Set<number>>(), registro = new Map<string, Set<number>>(), r = new Map<string, number>();
  const poner = (m: Map<string, Set<number>>, x: string, caso: number) => m.set(x, (m.get(x) ?? new Set<number>()).add(principalDe(db, caso)));
  for (const c of todas('SELECT id, coalesce(asunto_original, asunto) t, radicados FROM casos')) for (const x of radicadosDe(`${c.t} ${c.radicados}`)) if (deBogota(x)) poner(escrito, x, c.id);
  for (const k of todas("SELECT p.valor, k.caso_id FROM correo_pistas p JOIN correos m ON m.id = p.correo_id JOIN caso_correos k ON k.correo_id = m.id JOIN casos c ON c.id = k.caso_id WHERE p.tipo = 'peticion' AND m.asunto LIKE 'Registro exitoso de petici_n' AND m.entidad_id = c.entidad_id")) poner(registro, k.valor, k.caso_id);
  for (const m of [escrito, registro]) for (const [x, s] of m) if (s.size === 1 && !r.has(x)) r.set(x, [...s][0]!);
  return r;
}

/** Une todo lo que se pueda y repite hasta que no salga nada nuevo, porque cada unión da pistas para la siguiente. */
export function organizar(db: DatabaseSync, oficina: string): { unidos: number; terminados: number } {
  const { una, todas, correr } = ayudante(db);
  // Los guardados se sacan un momento para volver a intentarlos; al final regresan los que sigan sin saberse.
  correr(`DELETE FROM caso_correos WHERE caso_id IN (${EN_GUARDADOS})`);
  const dominios = entidadesPorDominio(db), entidadDeCaso = new Map(todas('SELECT id, entidad_id FROM casos').map((c) => [c.id as number, c.entidad_id as number]));
  const yaUnidos = new Set(todas('SELECT DISTINCT correo_id FROM caso_correos').map((x) => x.correo_id as string));
  // Los de «Bogotá te escucha» se revisan aunque ya tengan caso: pudieron quedar solo en el de otra entidad con el mismo número.
  const sueltos = todas("SELECT id, remitente, asunto, radicados, entidad_id FROM correos m WHERE tipo <> 'Interno del equipo'").filter((c) => !yaUnidos.has(c.id) || compartido(String(c.remitente ?? '').toLowerCase()));
  // La Secretaría General escribe desde el dominio común del Distrito: sus dos ventanillas sí son suyas.
  correr("UPDATE correos SET entidad_id = (SELECT id FROM entidades WHERE nombre = 'Sec. General Alcaldía Mayor'), entidad_texto = NULL WHERE entidad_id IS NULL AND (remitente LIKE 'administradorsiga@alcaldia%' OR remitente LIKE 'ventanillaelectronica@alcaldia%') AND EXISTS (SELECT 1 FROM entidades WHERE nombre = 'Sec. General Alcaldía Mayor')");
  // Una firma que antes no se reconoció se vuelve a intentar: pudo agregarse la entidad.
  const buscar = buscarEntidad(db);
  for (const f of todas("SELECT DISTINCT valor FROM correo_pistas WHERE tipo = 'firma'")) { const e = buscar(f.valor); if (e) correr("UPDATE OR REPLACE correo_pistas SET tipo = 'entidad', valor = ? WHERE tipo = 'firma' AND valor = ?", String(e), f.valor); }
  const pistas = pistasPorCorreo(db), temaDe = temasPorNumero(pistas.values());
  const porAsunto = new Map<string, Map<number, number>>();
  for (const c of todas('SELECT id, entidad_id, asunto FROM casos')) { const k = clave(c.asunto); if (k.length >= LARGO_TEMA) porAsunto.set(k, (porAsunto.get(k) ?? new Map()).set(principalDe(db, c.id), c.entidad_id)); }
  const porTema = new Map<string, Map<number, number>>();
  for (const c of todas('SELECT id, entidad_id, asunto FROM casos')) { const k = clave(c.asunto.split(' – ')[0]!); porTema.set(k, (porTema.get(k) ?? new Map()).set(principalDe(db, c.id), c.entidad_id)); }
  const delCaso = new Set(todas('SELECT coalesce(asunto_original, asunto) t, radicados FROM casos').flatMap((c) => [...radicadosDe(`${c.t} ${c.radicados}`)]));
  // La oficina guarda las respuestas en la carpeta del caso con su número: el correo que trae ese número es del mismo caso.
  const enDrive = new Map<string, Map<number, number>>();
  for (const d of todas("SELECT caso_id, nombre || ' ' || coalesce(carpeta, '') t FROM documentos WHERE caso_id IS NOT NULL")) for (const x of radicadosDe(d.t)) if (esRadicado(x) && !deBogota(x) && !/^20\d\d-\d\d-\d\d$/.test(x)) { const k = principalDe(db, d.caso_id); enDrive.set(x, (enDrive.get(x) ?? new Map()).set(k, entidadDeCaso.get(k)!)); }
  const general = una("SELECT id FROM entidades WHERE nombre = 'Sec. General Alcaldía Mayor'")?.id;
  let unidos = 0, quedan = sueltos;
  for (let vuelta = 0; vuelta < 10; vuelta++) {
    const porCodigo = casosPorCodigo(db), hilos = new Map<string, Map<number, number>>();
    for (const h of todas("SELECT DISTINCT p.valor, k.caso_id, c.entidad_id FROM correo_pistas p JOIN caso_correos k ON k.correo_id = p.correo_id JOIN casos c ON c.id = k.caso_id WHERE p.tipo = 'hilo'")) hilos.set(h.valor, (hilos.get(h.valor) ?? new Map()).set(principalDe(db, h.caso_id), h.entidad_id));
    const siguen: Fila[] = [], madres = casoDeCadaPeticion(db);
    // Una conversación donde escribió la oficina es de verdad: lo que llega ahí le contesta, aunque sea un aviso automático.
    const conversados = new Set(todas("SELECT DISTINCT p.valor FROM correo_pistas p JOIN correos m ON m.id = p.correo_id WHERE p.tipo = 'hilo' AND m.remitente = ?", oficina).map((x) => x.valor as string));
    for (const c of quedan) {
      const mias = pistas.get(c.id) ?? [], de = (t: string) => mias.filter((p) => p.tipo === t).map((p) => p.valor), propio = c.remitente === oficina, comun = compartido(String(c.remitente ?? '').toLowerCase());
      const entidad: number | null = comun ? Number(de('entidad')[0]) || null : c.entidad_id ?? (propio ? null : dominios.de(dominio(String(c.remitente ?? '').toLowerCase())));
      const destinos = propio ? [...new Set(de('para').map(dominios.de).filter((x) => x !== null))] : [];
      const unico = (m: Map<number, number> | undefined): number | null => { if (!m) return null; if (m.size === 1) return [...m.keys()][0]!; const e = entidad ? [...m].filter((x) => x[1] === entidad) : []; return e.length === 1 ? e[0]![0] : null; };
      // Una entidad no contesta por otra: si se sabe de quién es el correo, el caso debe ser de la misma. Solo se confía sin mirar en el radicado escrito en el caso.
      const misma = (m: Map<number, number> | undefined) => m && (entidad ? new Map([...m].filter((x) => x[1] === entidad)) : m);
      const casosDe = (codigos: string[]) => [...new Set(codigos.map((x) => unico(delCaso.has(x) ? porCodigo.get(x) : misma(porCodigo.get(x)))).filter((x) => x !== null))];
      if (comun) {
        const suya = de('peticion'), n = suya.length ? suya : [...radicadosDe(c.asunto)].filter(deBogota), propiosTema = de('asunto').filter((t) => t.length >= LARGO_TEMA), temas = propiosTema.length ? propiosTema : n.flatMap((x) => temaDe.get(x) ?? []);
        const l = entidad ? [...new Set(temas.flatMap((t) => { const m = misma(porAsunto.get(t)); return m?.size === 1 ? [...m.keys()] : []; }))] : [];
        let exacto = l.length ? l : entidad ? casosDe([...radicadosDe(c.asunto), ...n]).filter((x) => entidadDeCaso.get(x) === entidad) : [], porque = 'mismo tema y entidad';
        if (!exacto.length && entidad) { exacto = casosDe(de('codigo').filter((x) => !deBogota(x))).filter((x) => entidadDeCaso.get(x) === entidad); porque = 'un radicado que cita'; }
        // Lo que avisa otra entidad sobre la misma petición (traslados, «no es de mi competencia») va al caso donde se registró.
        if (!exacto.length && entidad) { exacto = [...new Set(de('tema').flatMap((t) => [...(misma(porTema.get(t))?.keys() ?? [])]))]; porque = 'el oficio nombra el tema'; }
        if (exacto.length !== 1 && n.length === 1 && madres.has(n[0]!) && !yaUnidos.has(c.id)) { exacto = [madres.get(n[0]!)!]; porque = 'aviso de la misma petición'; }
        // Nadie se reconoce en la firma: la Secretaría General administra «Bogotá te escucha», y su caso del mismo tema guarda esos avisos.
        if (!exacto.length && !yaUnidos.has(c.id) && (!entidad || /no competencia/i.test(c.asunto))) { exacto = [...new Set(temas.flatMap((t) => [...(porAsunto.get(t) ?? [])].filter((x) => x[1] === general).map((x) => x[0])))]; porque = 'aviso de la petición con ese tema'; }
        if (exacto.length !== 1) { siguen.push(c); continue; }
        if (!una('SELECT 1 FROM caso_correos WHERE caso_id = ? AND correo_id = ?', exacto[0]!, c.id)) { correr('INSERT INTO caso_correos VALUES (?,?)', exacto[0]!, c.id); anotar(db, 'crm', 'Unió un correo', exacto[0]!, `«${c.asunto}» (${porque}).`); unidos++; }
        continue;
      }
      let casos = casosDe([...radicadosDe(`${c.asunto} ${c.radicados ?? ''}`)]), por = 'mismo radicado';
      // Una tutela se reconoce por su número, sin importar qué juzgado o entidad escriba.
      if (!casos.length) { const l = [...new Set([...tutelasDe(c.asunto), ...de('codigo').filter((x) => /^(TUTELA|LINEA)-/.test(x))].flatMap((x) => [...(porCodigo.get(x)?.keys() ?? [])]))]; if (l.length === 1) { casos = l; por = 'misma tutela'; } }
      if (!casos.length) { casos = casosDe(de('codigo')); por = 'un radicado que cita'; if (casos.length > 1) casos = []; }
      if (!casos.length && !propio) { const l = [...new Set([...radicadosDe(c.asunto), ...de('codigo')].map((x) => unico(misma(enDrive.get(x)))).filter((x) => x !== null))]; if (l.length === 1) { casos = l; por = 'su número está en la carpeta del caso'; } }
      if (!casos.length) {
        const temas = de('asunto').map((t) => porAsunto.get(t)).filter((m) => m !== undefined);
        // Una petición a varias entidades se une al caso de cada una; lo demás, solo si el tema y la entidad dejan un único caso.
        if (propio && destinos.length) casos = [...new Set(temas.flatMap((m) => destinos.map((e) => { const l = [...m].filter((x) => x[1] === e); return l.length === 1 ? l[0]![0] : null; }).filter((x) => x !== null)))];
        else { casos = [...new Set(temas.map((m) => (entidad ? unico(new Map([...m].filter((x) => x[1] === entidad))) : m.size === 1 ? unico(m) : null)).filter((x) => x !== null))]; if (casos.length > 1) casos = []; }
        por = 'mismo tema y entidad';
      }
      // El oficio adjunto nombra el tema, y esa entidad tiene un solo caso con él.
      if (!casos.length && !propio && entidad) { const l = [...new Set(de('tema').flatMap((t) => [...(misma(porTema.get(t))?.keys() ?? [])]))]; if (l.length === 1) { casos = l; por = 'el oficio nombra el tema'; } }
      // La entidad ya se conoce y el correo cita un solo número de «Bogotá te escucha»: ese número dice el tema.
      if (!casos.length && !propio) {
        const n = [...new Set([...radicadosDe(`${c.asunto} ${c.radicados ?? ''}`), ...de('codigo')].map((x) => x.replace(/^SDQS-?/, '')).filter(deBogota))], t = [...new Set(n.flatMap((x) => temaDe.get(x) ?? []))];
        if (entidad && t.length === 1) { const m = misma(porAsunto.get(t[0]!)); if (m?.size === 1) { casos = [...m.keys()]; por = 'número de Bogotá te escucha y entidad'; } }
        // La Secretaría General reenvía desde su propio correo los avisos de «Bogotá te escucha», con el número en el asunto.
        const enAsunto = [...radicadosDe(c.asunto)].filter(deBogota);
        if (!casos.length && enAsunto.length === 1 && madres.has(enAsunto[0]!) && (!entidad || entidadDeCaso.get(madres.get(enAsunto[0]!)!) === entidad)) { casos = [madres.get(enAsunto[0]!)!]; por = 'aviso de la misma petición'; }
      }
      // Gmail junta avisos automáticos distintos que se titulan igual: la conversación solo vale si de verdad es una respuesta.
      if (!casos.length && (propio || /^(re|rv|fwd?|fw)\s*:/i.test(c.asunto) || de('hilo').some((h) => conversados.has(h)))) { const x = de('hilo').map((h) => unico(misma(hilos.get(h)))).find((v) => v !== null); if (x) { casos = [x]; por = 'misma conversación'; } }
      if (!casos.length) { siguen.push(c); continue; }
      for (const caso of casos) { correr('INSERT OR IGNORE INTO caso_correos VALUES (?,?)', caso, c.id); anotar(db, 'crm', 'Unió un correo', caso, `«${c.asunto}» (${por}).`); }
      unidos++;
    }
    if (siguen.length === quedan.length) break;
    quedan = siguen;
  }
  guardar(db, pistas, dominios.de);
  return { unidos, terminados: cerrarRespondidos(db) };
}
/** Lo que no se pudo unir va al caso «Correos por identificar» de su entidad, para que nada quede suelto ni unido a la fuerza. */
function guardar(db: DatabaseSync, pistas: Map<string, { tipo: string; valor: string }[]>, deDominio: (d: string) => number | null) {
  const { una, todas, correr } = ayudante(db), nadie = una("SELECT id FROM entidades WHERE nombre = 'Por identificar'")?.id as number | undefined;
  for (const m of todas(`SELECT m.id, m.fecha, m.remitente, m.entidad_id FROM correos m WHERE ${DE_UN_CASO} AND ${SIN_CASO}`)) {
    const de = String(m.remitente ?? '').toLowerCase(), firma = Number(pistas.get(m.id)?.find((p) => p.tipo === 'entidad')?.valor) || null;
    const entidad = (compartido(de) ? firma ?? m.entidad_id : m.entidad_id ?? deDominio(dominio(de))) ?? nadie;
    if (!entidad) continue;
    const caso = una('SELECT id FROM casos WHERE entidad_id = ? AND asunto = ?', entidad, GUARDADOS)?.id ?? Number(correr("INSERT INTO casos (entidad_id,asunto,estado,prioridad,ultima_actuacion,creado_en,siguiente_paso,observacion) VALUES (?,?,'Por verificar','Baja',?,?,?,?)", entidad, GUARDADOS, m.fecha, new Date().toISOString(),
      'Nada urgente: cada correo pasa solo a su caso cuando llega algo que lo identifique.', 'Aquí se guardan los correos de esta entidad que traen un número pero no dicen a qué petición pertenecen, sobre todo acuses de recibo.').lastInsertRowid);
    correr('INSERT OR IGNORE INTO caso_correos VALUES (?,?)', caso, m.id);
    correr('UPDATE casos SET ultima_actuacion = max(ultima_actuacion, ?) WHERE id = ?', m.fecha, caso);
  }
}

/** En un caso también hay avisos de otras entidades sobre la misma petición: esos no cambian el estado. */
const DE_ESTA_ENTIDAD = "(m.remitente NOT LIKE 'avisoinformativo_sdqs@%' OR EXISTS (SELECT 1 FROM correo_pistas p JOIN casos y ON y.id = k.caso_id WHERE p.correo_id = m.id AND p.tipo = 'entidad' AND p.valor = CAST(y.entidad_id AS TEXT)))";
const CERRO = 'Llegó la respuesta';
const PASO = 'Leer la respuesta. Si no contesta todo, volver a «Pendiente» y reiterar.';
/** ¿El archivo es una respuesta? La oficina nombra la carpeta «tema – radicado de entrada – radicado de salida», o deja dentro un oficio con otro número. */
export function esRespuesta(archivo: string, carpeta: string): boolean {
  const a = plano(archivo).replace(/_/g, ' '), c = plano(carpeta);
  if (/traslad|prorroga|parcial|tutela|solicitud de respuesta/.test(`${a} ${c}`)) return false;
  if (/respuesta/.test(a) || /^respuesta/.test(c)) return true;
  const numeros = (t: string) => [...radicadosDe(t)].filter((x) => !deBogota(x)), dentro = numeros(carpeta), suyos = numeros(archivo);
  return dentro.length >= 2 || (!/^(acuse|derecho de peticion|peticion|anexo)/.test(a) && dentro.length === 1 && suyos.length > 0 && !suyos.some((x) => x.includes(dentro[0]!) || dentro[0]!.includes(x)));
}
/** Lo mismo que con los correos, cuando la respuesta está guardada en el Drive. */
export function cerrarConArchivos(db: DatabaseSync): number {
  const { todas, correr } = ayudante(db), vistos = new Map<number, Fila>();
  for (const d of todas(`SELECT c.id, d.nombre, d.carpeta, d.modificado FROM casos c JOIN documentos d ON d.caso_id = c.id
    WHERE c.estado = 'Pendiente de respuesta' AND d.tipo NOT IN ('Carpeta','Imagen','Video') AND c.id NOT IN (SELECT caso_id FROM uniones)
      AND NOT EXISTS (SELECT 1 FROM registro r WHERE r.caso_id = c.id AND r.accion = '${CERRO}')
      AND NOT EXISTS (SELECT 1 FROM actuaciones a WHERE a.caso_id = c.id AND a.usuario_id IS NOT NULL AND a.texto LIKE '%Estado:%')
      AND NOT EXISTS (SELECT 1 FROM caso_correos k JOIN correos m ON m.id = k.correo_id WHERE k.caso_id = c.id AND m.fecha >= d.modificado AND ${DE_ESTA_ENTIDAD} AND m.tipo IN ('Respuesta parcial o prórroga','Traslado','Reiteración (solicitud de respuesta integral)','Tutela y actuación judicial'))
    ORDER BY d.modificado`)) if (esRespuesta(d.nombre, d.carpeta ?? '')) vistos.set(d.id, d);
  for (const [id, d] of vistos) {
    correr("UPDATE casos SET estado = 'Respondida', ultima_actuacion = max(ultima_actuacion, ?), siguiente_paso = ? WHERE id = ?", d.modificado, PASO, id);
    anotar(db, 'drive', CERRO, id, `El caso pasó a «Respondida» porque la respuesta está en el Drive («${d.nombre}»). Falta revisar que conteste todo.`);
  }
  return vistos.size;
}
/** Un caso pendiente con respuesta de la entidad pasa a «Respondida», salvo que después la oficina haya insistido o la entidad lo haya trasladado o aplazado.
 *  Se hace una sola vez por caso: si alguien lo devuelve a pendiente, se respeta. */
export function cerrarRespondidos(db: DatabaseSync): number {
  const { todas, correr } = ayudante(db);
  const l = todas(`SELECT c.id, max(m.fecha) fecha FROM casos c JOIN caso_correos k ON k.caso_id = c.id JOIN correos m ON m.id = k.correo_id
    WHERE c.estado = 'Pendiente de respuesta' AND m.tipo = 'Respuesta de entidad'
      AND CASE WHEN m.remitente LIKE 'avisoinformativo_sdqs@%' THEN EXISTS (SELECT 1 FROM correo_pistas p WHERE p.correo_id = m.id AND p.tipo = 'entidad' AND p.valor = CAST(c.entidad_id AS TEXT)) WHEN m.entidad_id IS NULL THEN m.remitente NOT LIKE '%@alcaldiabogota.gov.co' ELSE m.entidad_id = c.entidad_id END
      AND NOT EXISTS (SELECT 1 FROM correo_pistas p WHERE p.correo_id = m.id AND p.tipo = 'sinfondo')
      -- Lo que contestan el mismo día en que se envió la petición es un aviso automático.
      AND NOT EXISTS (SELECT 1 FROM caso_correos kp JOIN correos p ON p.id = kp.correo_id WHERE kp.caso_id = c.id AND p.tipo = 'Petición enviada' AND p.fecha >= m.fecha)
      AND c.id NOT IN (SELECT caso_id FROM uniones)
      AND NOT EXISTS (SELECT 1 FROM registro r WHERE r.caso_id = c.id AND r.accion = '${CERRO}')
      AND NOT EXISTS (SELECT 1 FROM actuaciones a WHERE a.caso_id = c.id AND a.usuario_id IS NOT NULL AND a.texto LIKE '%Estado:%') GROUP BY c.id`)
    .filter((c) => !todas(`SELECT 1 FROM caso_correos k JOIN correos m ON m.id = k.correo_id WHERE k.caso_id = ? AND m.fecha >= ? AND ${DE_ESTA_ENTIDAD} AND m.tipo IN ('Respuesta parcial o prórroga','Traslado','Reiteración (solicitud de respuesta integral)','Tutela y actuación judicial')`, c.id, c.fecha).length);
  for (const c of l) {
    correr("UPDATE casos SET estado = 'Respondida', ultima_actuacion = max(ultima_actuacion, ?), siguiente_paso = ? WHERE id = ?", c.fecha, PASO, c.id);
    anotar(db, 'crm', CERRO, c.id, 'El caso pasó a «Respondida» porque tiene un correo de respuesta de la entidad. Falta revisar que conteste todo.');
  }
  return l.length;
}
