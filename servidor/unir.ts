// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Evita casos repetidos. Regla general: solo se une sin preguntar cuando hay una prueba fuerte (mismo radicado,
// misma carpeta, o mismo problema en el mismo sitio y en la misma época). Si solo se parece, se sugiere y decide una persona.
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { radicadosDe } from '../importar/limpiar.ts';
import { buscarEntidad, casoPorNumero, casosPorCodigo, cerrarConArchivos, deBogota } from './organizar.ts';

export type ReporteApp = { id: string; tipo: string; descripcion: string; lat: number; lon: number; direccion: string | null; creado: string };
export type ArchivoDrive = { id: string; nombre: string; tipo: string; modificado: string; padres: { id: string; nombre: string }[] };
type Fila = Record<string, any>;

const METROS = 150, DIAS = 60;
/** Nombre del reporte en la app, tema del CRM y prioridad. */
const TIPOS: Record<string, [string, string]> = {
  avance_obra: ['Avance de una obra', 'Movilidad y transporte'], obra_detenida: ['Obra detenida o abandonada', 'Movilidad y transporte'], obra_atrasada: ['Obra atrasada', 'Movilidad y transporte'],
  mala_calidad: ['Obra de mala calidad', 'Movilidad y transporte'], riesgo: ['Riesgo para peatones o vehículos', 'Movilidad y transporte'], otro_obra: ['Problema en una obra', 'Movilidad y transporte'],
  corte_agua: ['Sin agua', 'Agua, ambiente y riesgo'], baja_presion: ['Baja presión de agua', 'Agua, ambiente y riesgo'], agua_turbia: ['Agua turbia o con mal olor', 'Agua, ambiente y riesgo'], fuga_agua: ['Fuga de agua o tubo roto', 'Agua, ambiente y riesgo'],
  alcantarilla: ['Alcantarilla rebosada', 'Agua, ambiente y riesgo'], tapa_alcantarilla: ['Tapa de alcantarilla rota o faltante', 'Agua, ambiente y riesgo'], sumidero: ['Sumidero tapado', 'Agua, ambiente y riesgo'], inundacion: ['Encharcamiento o inundación', 'Agua, ambiente y riesgo'],
  corte_luz: ['Sin luz', 'Otros'], alumbrado: ['Alumbrado público dañado', 'Espacio público y economía popular'],
  robo_persona: ['Robo a una persona', 'Seguridad e inseguridad'], robo_vehiculo: ['Robo de vehículo', 'Seguridad e inseguridad'], robo_lugar: ['Robo en una casa o negocio', 'Seguridad e inseguridad'], amenaza: ['Amenazas o agresión en la calle', 'Seguridad e inseguridad'],
  acoso_calle: ['Acoso en la calle o en el transporte', 'Género'], lugar_inseguro: ['Lugar oscuro o inseguro', 'Seguridad e inseguridad'],
  basuras: ['Basuras o escombros en la calle', 'Agua, ambiente y riesgo'], espacio_publico: ['Espacio público en mal estado', 'Espacio público y economía popular'], otra: ['Otra observación', 'Otros'],
};
/** Estos reportes son hechos distintos aunque pasen en la misma esquina: nunca se unen solos. */
const HECHOS = new Set(['robo_persona', 'robo_vehiculo', 'robo_lugar', 'amenaza', 'acoso_calle', 'otra']);

const VACIAS = new Set('para por con sin del los las una uno que como mas sobre entre desde hasta este esta estos estas respuesta radicado tutela peticion derecho informacion solicitud secretaria distrital bogota localidad'.split(' '));
export const palabras = (t: string) => new Set(t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z]+/).filter((p) => p.length > 3 && !VACIAS.has(p)));
/** 0 = nada en común, 1 = las mismas palabras. */
export function parecido(a: string, b: string): number {
  const x = palabras(a), y = palabras(b);
  if (x.size < 2 || y.size < 2) return 0;
  let n = 0;
  for (const p of x) if (y.has(p)) n++;
  return n / (x.size + y.size - n);
}
export function metros(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const k = Math.PI / 180, x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k), y = (b.lat - a.lat) * k;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

function ayudas(db: DatabaseSync) {
  const una = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as Fila | undefined;
  const todas = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).all(...p) as Fila[];
  const correr = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).run(...p);
  return { una, todas, correr };
}
export const principalDe = (db: DatabaseSync, id: number): number => ayudas(db).una('SELECT principal_id p FROM uniones WHERE caso_id = ?', id)?.p ?? id;

export function anotar(db: DatabaseSync, fuente: 'app' | 'drive' | 'crm', accion: string, caso: number | null, detalle: string, usuario: number | null = null) {
  const { correr } = ayudas(db), ahora = new Date().toISOString();
  correr('INSERT INTO registro (cuando, usuario_id, fuente, accion, caso_id, detalle) VALUES (?,?,?,?,?,?)', ahora, usuario, fuente, accion, caso, detalle);
  if (caso) correr("INSERT INTO actuaciones (caso_id, usuario_id, cuando, tipo, texto) VALUES (?,?,?,'cambio',?)", caso, usuario, ahora, `${accion}: ${detalle}`);
}
export function sugerir(db: DatabaseSync, tipo: 'caso' | 'documento', caso: number, b: string, motivo: string): boolean {
  return ayudas(db).correr('INSERT OR IGNORE INTO sugerencias (tipo, caso_id, b, motivo) VALUES (?,?,?,?)', tipo, caso, b, motivo).changes > 0;
}
const vc = (id: number) => `VC-${String(id).padStart(4, '0')}`;

/** Deja `repetido` dentro de `principal`. Si el repetido ya tenía otros adentro, pasan también al principal. */
export function unir(db: DatabaseSync, principal: number, repetido: number, fuente: 'app' | 'drive' | 'crm', motivo: string, usuario: number | null = null) {
  const { correr } = ayudas(db);
  correr('UPDATE uniones SET principal_id = ? WHERE principal_id = ?', principal, repetido);
  correr('INSERT INTO uniones VALUES (?,?)', repetido, principal);
  correr("UPDATE sugerencias SET estado = 'unida' WHERE tipo = 'caso' AND estado = 'pendiente' AND ((caso_id = ? AND b = ?) OR (caso_id = ? AND b = ?))", principal, String(repetido), repetido, String(principal));
  anotar(db, fuente, 'Unió casos repetidos', principal, `${vc(repetido)} quedó dentro de ${vc(principal)}. ${motivo}`, usuario);
}
export function separar(db: DatabaseSync, repetido: number, usuario: number) {
  const { correr } = ayudas(db), principal = principalDe(db, repetido);
  correr('DELETE FROM uniones WHERE caso_id = ?', repetido);
  // Queda anotado como «no son el mismo» para que no se vuelva a sugerir ni a unir solo.
  correr("INSERT INTO sugerencias (tipo, caso_id, b, motivo, estado) VALUES ('caso',?,?,'Los separó una persona','descartada') ON CONFLICT DO UPDATE SET estado = 'descartada'", Math.min(principal, repetido), String(Math.max(principal, repetido)));
  anotar(db, 'crm', 'Separó casos', principal, `${vc(repetido)} volvió a ser un caso aparte.`, usuario);
}

/** Casos de la misma entidad que ya tratan de lo mismo. `seguro` = comparten un radicado. */
export function buscarRepetidos(db: DatabaseSync, c: { entidad: string; asunto: string; radicados: string }, menos = 0): { id: number; asunto: string; motivo: string; seguro: boolean }[] {
  const mios = radicadosDe(`${c.asunto} ${c.radicados}`);
  return ayudas(db).todas('SELECT c.id, c.asunto, c.asunto_original, c.radicados FROM casos c JOIN entidades e ON e.id = c.entidad_id WHERE e.nombre = ? AND c.id <> ? AND c.id NOT IN (SELECT caso_id FROM uniones)', c.entidad, menos)
    .map((f) => {
      const comun = [...radicadosDe(`${f.asunto_original ?? f.asunto} ${f.radicados}`)].find((r) => mios.has(r)), p = parecido(c.asunto, f.asunto);
      return { id: f.id as number, asunto: f.asunto as string, seguro: Boolean(comun), p: comun ? 2 : p, motivo: comun ? `Misma entidad y mismo radicado (${comun}).` : `Misma entidad y asunto parecido (${Math.round(p * 100)} %).` };
    }).filter((x) => x.p >= 0.6).sort((a, b) => b.p - a.p).slice(0, 5).map(({ p: _, ...x }) => x);
}

/** Revisa los casos que ya existen: une los que comparten entidad y radicado, y sugiere los que solo se parecen. */
export function revisarExistentes(db: DatabaseSync) {
  const { todas, una } = ayudas(db);
  let unidos = 0, sugeridos = 0;
  const casos = todas('SELECT c.id, e.nombre entidad, coalesce(c.asunto_original, c.asunto) asunto, c.radicados FROM casos c JOIN entidades e ON e.id = c.entidad_id ORDER BY c.id');
  for (const c of casos) {
    if (principalDe(db, c.id) !== c.id || c.entidad === 'Por identificar') continue;
    for (const r of buscarRepetidos(db, c as { entidad: string; asunto: string; radicados: string }, c.id)) {
      if (r.id > c.id) continue;
      if (una("SELECT 1 FROM sugerencias WHERE tipo = 'caso' AND caso_id = ? AND b = ? AND estado = 'descartada'", r.id, String(c.id))) continue;
      if (r.seguro) { unir(db, r.id, c.id, 'crm', r.motivo); unidos++; break; }
      if (sugerir(db, 'caso', r.id, String(c.id), r.motivo)) sugeridos++;
    }
  }
  return { unidos, sugeridos };
}

export function recibirReportes(db: DatabaseSync, lista: ReporteApp[]) {
  const { una, todas, correr } = ayudas(db);
  const r = { nuevos: 0, unidos: 0, casos: 0, sugeridos: 0 };
  for (const x of [...lista].sort((a, b) => a.creado.localeCompare(b.creado))) {
    if (una('SELECT 1 FROM reportes WHERE id = ?', x.id)) continue;
    r.nuevos++;
    const [nombre, tema] = TIPOS[x.tipo] ?? TIPOS.otra!, ahora = new Date().toISOString();
    const guardar = (caso: number) => correr('INSERT INTO reportes VALUES (?,?,?,?,?,?,?,?,?)', x.id, caso, x.tipo, x.descripcion, x.lat, x.lon, x.direccion, x.creado, ahora);
    // Mismo problema, a menos de 150 m y con menos de 60 días de diferencia: es el mismo caso.
    const cerca = HECHOS.has(x.tipo) ? undefined : todas('SELECT * FROM reportes WHERE tipo = ?', x.tipo)
      .map((o) => ({ caso: o.caso_id as number, m: metros(x, o as { lat: number; lon: number }), d: Math.abs(Date.parse(o.creado) - Date.parse(x.creado)) / 86_400_000 }))
      .filter((o) => o.m <= METROS && o.d <= DIAS && una('SELECT estado FROM casos WHERE id = ?', principalDe(db, o.caso))!.estado !== 'Respondida').sort((a, b) => a.m - b.m)[0];
    if (cerca) {
      const caso = principalDe(db, cerca.caso);
      guardar(caso);
      anotar(db, 'app', 'Unió un reporte de la app', caso, `«${nombre}», a ${Math.round(cerca.m)} m de otro reporte igual.`);
      r.unidos++;
      continue;
    }
    correr("INSERT OR IGNORE INTO entidades (nombre) VALUES ('Por identificar')");
    correr('INSERT OR IGNORE INTO temas (nombre) VALUES (?)', tema);
    const asunto = `${nombre}${x.direccion ? ` – ${x.direccion}` : ''}`;
    const caso = Number(correr(`INSERT INTO casos (entidad_id, asunto, estado, prioridad, ultima_actuacion, siguiente_paso, observacion, creado_en)
      VALUES ((SELECT id FROM entidades WHERE nombre = 'Por identificar'),?,'Por verificar','Media',?,'Verificar el reporte y definir la entidad responsable',?,?)`, asunto, x.creado.slice(0, 10), x.descripcion.slice(0, 3000), ahora).lastInsertRowid);
    correr('INSERT INTO caso_temas VALUES (?,(SELECT id FROM temas WHERE nombre = ?))', caso, tema);
    correr("INSERT INTO ubicaciones VALUES (?,?,?,?,'lugar')", caso, x.lat, x.lon, x.direccion ?? 'Punto del reporte');
    guardar(caso);
    anotar(db, 'app', 'Creó un caso desde la app', caso, asunto);
    r.casos++;
    // ¿Se parece a un caso que ya venía de los documentos? Lo decide una persona.
    if (x.tipo === 'otra' || !HECHOS.has(x.tipo)) for (const o of todas("SELECT c.id, c.asunto, u.lat, u.lon, u.tipo FROM casos c LEFT JOIN ubicaciones u ON u.caso_id = c.id WHERE c.id <> ? AND c.estado <> 'Respondida' AND c.id NOT IN (SELECT caso_id FROM uniones)", caso)) {
      const p = parecido(`${asunto} ${x.descripcion}`, o.asunto), m = o.tipo === 'lugar' ? metros(x, o as { lat: number; lon: number }) : Infinity;
      if (p >= 0.4 || m <= 200) { if (sugerir(db, 'caso', o.id, String(caso), m <= 200 ? `Quedan a ${Math.round(m)} m.` : `Asunto parecido (${Math.round(p * 100)} %).`)) r.sugeridos++; }
    }
  }
  return r;
}

export function recibirDrive(db: DatabaseSync, lista: ArchivoDrive[]) {
  const { una, todas, correr } = ayudas(db);
  const r = { nuevos: 0, unidos: 0, sugeridos: 0, sin_caso: 0, terminados: 0 };
  const carpetas = new Map<string, number>();
  for (const c of todas('SELECT id, carpeta_url FROM casos WHERE carpeta_url IS NOT NULL')) carpetas.set(String(c.carpeta_url).split('/').pop()!.split('?')[0]!, c.id);
  const conCarpeta = new Set(carpetas.values()), porNumero = casoPorNumero(db), entidadDelCaso = new Map<number, number>();
  const porRadicado = new Map<string, Set<number>>();
  const casos = todas('SELECT c.id, c.entidad_id, c.asunto, coalesce(c.asunto_original, c.asunto) original, c.radicados, e.nombre entidad FROM casos c JOIN entidades e ON e.id = c.entidad_id');
  for (const c of casos) entidadDelCaso.set(c.id, c.entidad_id);
  for (const c of casos) for (const x of radicadosDe(`${c.original} ${c.radicados}`)) porRadicado.set(x, (porRadicado.get(x) ?? new Set()).add(principalDe(db, c.id)));
  // Los números que traen los correos ya unidos a un caso también sirven para reconocer sus archivos.
  const escritos = new Set(porRadicado.keys());
  for (const [x, m] of casosPorCodigo(db)) if (!porRadicado.has(x)) porRadicado.set(x, new Set(m.keys()));
  const entidadDe = buscarEntidad(db);
  for (const a of lista) {
    const ya = una('SELECT caso_id FROM documentos WHERE id = ?', a.id);
    if (ya) correr('UPDATE documentos SET nombre = ?, modificado = ? WHERE id = ?', a.nombre, a.modificado, a.id);
    if (ya?.caso_id) continue;
    if (!ya) r.nuevos++;
    // Uno que ya estaba sin caso se vuelve a intentar: puede que ahora sí haya cómo reconocerlo.
    const guardar = (caso: number | null) => { if (!ya) correr('INSERT INTO documentos VALUES (?,?,?,?,?,?)', a.id, a.nombre, a.tipo, a.padres[0]?.nombre ?? null, a.modificado, caso); else if (caso) correr('UPDATE documentos SET caso_id = ? WHERE id = ?', caso, a.id); };
    const ruta = [{ id: a.id, nombre: a.nombre }, ...a.padres];
    const deCarpeta = ruta.map((p) => carpetas.get(p.id)).find((x) => x);
    const nivel = ruta.findIndex((p) => entidadDe(p.nombre)), entidad = nivel > 0 ? entidadDe(ruta[nivel]!.nombre) : null;
    // El mismo número de «Bogotá te escucha» lo contestan varias entidades: solo vale junto con la entidad de la carpeta.
    const deRadicado = ruta.slice(0, nivel > 0 ? nivel : undefined).map((p) => new Set([...radicadosDe(p.nombre)].flatMap((x) => {
      const l = [...(porRadicado.get(x) ?? [])], suyos = entidad ? l.filter((c) => entidadDelCaso.get(c) === entidad) : l;
      if (!deBogota(x) || !entidad) return suyos.length || !entidad ? suyos : escritos.has(x) ? l : []; // de otra entidad solo se acepta el radicado escrito en el caso
      const n = suyos.length ? null : porNumero(x, entidad);
      return n ? [n] : suyos;
    }))).find((s) => s.size === 1);
    // Carpeta de la entidad → carpeta del tema: vale si el nombre es casi igual al asunto, o es ese asunto recortado, y señala un solo caso que no tenga ya otra carpeta.
    const tema = nivel > 0 ? ruta[nivel - 1]!.nombre : '', corto = palabras(tema);
    const deEntidad = nivel > 0 ? casos.filter((c) => c.entidad_id === entidad && !conCarpeta.has(c.id)).map((c) => { const s = palabras(c.asunto); return { id: principalDe(db, c.id), p: Math.max(parecido(tema, c.asunto), corto.size >= 2 && [...corto].every((x) => s.has(x)) ? 0.6 : 0) }; }).filter((x) => x.p >= 0.6).sort((x, y) => y.p - x.p) : [];
    const deTema = deEntidad[0] && !deEntidad.some((x) => x.id !== deEntidad[0]!.id && x.p === deEntidad[0]!.p) ? deEntidad[0].id : null;
    const caso = deCarpeta ? principalDe(db, deCarpeta) : deRadicado ? [...deRadicado][0]! : deTema;
    guardar(caso);
    if (caso) { anotar(db, 'drive', 'Unió un archivo del Drive', caso, `«${a.nombre}» (${deCarpeta ? 'está en la carpeta del caso' : deRadicado ? 'tiene el mismo radicado' : 'misma entidad y mismo tema'}).`); r.unidos++; continue; }
    const mejor = casos.map((c) => ({ id: c.id as number, p: Math.max(...ruta.slice(0, 3).map((p) => parecido(p.nombre, c.asunto))) })).filter((x) => x.p >= 0.5).sort((x, y) => y.p - x.p);
    // Si varios casos empatan (la misma petición a muchas entidades) no se adivina.
    if (mejor[0] && mejor[0].p > (mejor[1]?.p ?? 0)) { if (sugerir(db, 'documento', principalDe(db, mejor[0].id), a.id, `El nombre se parece al asunto (${Math.round(mejor[0].p * 100)} %).`)) r.sugeridos++; }
    else r.sin_caso++;
  }
  r.terminados = cerrarConArchivos(db);
  return r;
}
