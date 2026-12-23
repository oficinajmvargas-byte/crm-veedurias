// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Reglas del CRM. Recibe una solicitud ya leída y responde; no depende del servidor que la use.
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import { cifrarClave, claveCorrecta, claveTemporal, huella, nuevoToken } from './claves.ts';
import { alerta, diasHabiles, hoyBogota } from './dias.ts';
export { alerta };
import { recordatorioDe, type Recordatorio } from './recordatorios.ts';
import { anotar, buscarRepetidos, principalDe, separar, unir } from './unir.ts';

export type Solicitud = { metodo: string; ruta: string; cuerpo: Record<string, unknown>; token: string | null };
/** Lo que el servidor hace después de guardar, porque necesita internet. */
export type Tarea = { tipo: 'sincronizar' } | { tipo: 'recordatorio'; envio: Recordatorio; usuario: number } | { tipo: 'correo'; pendiente: number; codigo: string; asunto: string; texto: string };
export type Respuesta = { estado: number; datos: unknown; token?: string | null; tarea?: Tarea };
type Usuario = { id: number; nombre: string; usuario: string; rol: 'admin' | 'veedor'; debe_cambiar: number };
type Fila = Record<string, any>;

export const ESTADOS = ['Pendiente de respuesta', 'Prórroga – sin respuesta de fondo', 'Respuesta parcial', 'En vía judicial (tutela)',
  'Trasladada por competencia', 'Carpeta vacía', 'Por verificar', 'Respondida'];
const PRIORIDADES = ['Alta', 'Media', 'Baja'];
const MINUTOS_CODIGO = 30, HORAS_SESION = 12, MAX_FALLOS = 8, VENTANA = 15 * 60_000;
const CLAVE_FALSA = cifrarClave('no existe');

class Fallo extends Error { estado: number; extra: object; constructor(estado: number, m: string, extra: object = {}) { super(m); this.estado = estado; this.extra = extra; } }
const exigir: (c: unknown, estado: number, m: string) => asserts c = (c, estado, m) => { if (!c) throw new Fallo(estado, m); };

function texto(v: unknown, max: number, nombre: string, obligatorio = true): string {
  exigir(typeof v === 'string' && v.length <= max, 400, `Revisa el campo «${nombre}».`);
  const t = v.trim();
  exigir(t || !obligatorio, 400, `Falta «${nombre}».`);
  return t;
}
function fecha(v: unknown, futura = false): string {
  exigir(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 400, 'La fecha no es válida.');
  exigir(futura || v <= hoyBogota(), 400, 'La fecha no puede ser futura.');
  return v;
}
function punto(c: Record<string, unknown>): [number, number] {
  const { lat, lon } = c;
  exigir(typeof lat === 'number' && typeof lon === 'number' && lat > 3.6 && lat < 5.2 && lon > -74.6 && lon < -73.6, 400, 'Marca un punto en Bogotá o sus alrededores.');
  return [lat, lon];
}
function ids(v: unknown): number[] {
  exigir(Array.isArray(v) && v.length <= 60 && v.every(Number.isInteger), 400, 'La lista de temas no es válida.');
  return [...new Set(v as number[])];
}

export function atender(db: DatabaseSync, s: Solicitud): Respuesta {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = resolver(db, s);
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    if (e instanceof Fallo) return { estado: e.estado, datos: { error: e.message, ...e.extra } };
    console.error(e);
    return { estado: 500, datos: { error: 'Algo falló en el servidor. Intenta de nuevo.' } };
  }
}

function resolver(db: DatabaseSync, s: Solicitud): Respuesta {
  const todas = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).all(...p) as Fila[];
  const una = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as Fila | undefined;
  const correr = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).run(...p);
  const ok = (datos: unknown = { ok: true }): Respuesta => ({ estado: 200, datos });
  const ahora = new Date().toISOString(), hoy = hoyBogota();
  const { metodo, cuerpo: c } = s;
  const es = (m: string, r: RegExp) => (metodo === m ? r.exec(s.ruta) : null);
  const abrirSesion = (id: number) => {
    const token = nuevoToken();
    correr('INSERT INTO sesiones VALUES (?,?,?)', huella(token), id, Date.now() + HORAS_SESION * 3_600_000);
    return token;
  };

  if (es('POST', /^\/entrar$/)) {
    const usuario = texto(c.usuario, 60, 'usuario').toLowerCase(), clave = texto(c.clave, 200, 'contraseña');
    correr('DELETE FROM intentos WHERE cuando < ?', Date.now() - VENTANA);
    correr('DELETE FROM sesiones WHERE vence < ?', Date.now());
    exigir((una('SELECT count(*) n FROM intentos WHERE usuario = ?', usuario)!.n as number) < MAX_FALLOS, 429, 'Demasiados intentos. Espera 15 minutos.');
    const u = una('SELECT * FROM usuarios WHERE usuario = ? AND activo = 1', usuario);
    if (!claveCorrecta(clave, u?.clave ?? CLAVE_FALSA) || !u) {
      // Se responde sin lanzar un error para que el intento fallido sí quede guardado.
      correr('INSERT INTO intentos VALUES (?,?)', usuario, Date.now());
      return { estado: 401, datos: { error: 'Usuario o contraseña incorrectos.' } };
    }
    correr('DELETE FROM intentos WHERE usuario = ?', usuario);
    return { ...ok(), token: abrirSesion(u.id) };
  }

  const yo = s.token ? (una(`SELECT u.id, u.nombre, u.usuario, u.rol, u.debe_cambiar FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.huella = ? AND s.vence > ? AND u.activo = 1`, huella(s.token), Date.now()) as Usuario | undefined) : undefined;
  exigir(yo, 401, 'Entra con tu usuario y contraseña.');
  const temasDe = (id: number) => todas('SELECT tema_id FROM usuario_temas WHERE usuario_id = ?', id).map((t) => t.tema_id as number);

  if (es('GET', /^\/yo$/)) return ok({ ...yo, temas: temasDe(yo.id) });
  if (es('POST', /^\/salir$/)) { correr('DELETE FROM sesiones WHERE huella = ?', huella(s.token!)); return { ...ok(), token: null }; }
  if (es('POST', /^\/clave$/)) {
    const nueva = texto(c.nueva, 200, 'contraseña nueva');
    exigir(nueva.length >= 10, 400, 'La contraseña nueva debe tener al menos 10 caracteres.');
    exigir(claveCorrecta(texto(c.actual, 200, 'contraseña actual'), una('SELECT clave FROM usuarios WHERE id = ?', yo.id)!.clave), 400, 'La contraseña actual no es correcta.');
    exigir(nueva !== c.actual, 400, 'Usa una contraseña distinta de la actual.');
    correr('UPDATE usuarios SET clave = ?, debe_cambiar = 0 WHERE id = ?', cifrarClave(nueva), yo.id);
    correr('DELETE FROM sesiones WHERE usuario_id = ?', yo.id);
    return { ...ok(), token: abrirSesion(yo.id) };
  }
  exigir(!yo.debe_cambiar, 403, 'Primero cambia tu contraseña temporal.');

  // ---------- Casos ----------
  // Un caso y los repetidos que tiene adentro.
  const GRUPO = '(SELECT c.id UNION ALL SELECT x.caso_id FROM uniones x WHERE x.principal_id = c.id)';
  const SELECT_CASO = `SELECT c.id, e.nombre entidad, c.asunto, c.radicados, c.estado, c.prioridad, c.responsable_id, u.nombre responsable,
    c.ultima_actuacion, c.plazo, c.siguiente_paso, c.observacion, c.carpeta_url,
    (SELECT group_concat(DISTINCT tema_id) FROM caso_temas t WHERE t.caso_id IN ${GRUPO}) temas,
    (SELECT count(*) FROM documentos d WHERE d.caso_id IN ${GRUPO}) documentos,
    (SELECT count(DISTINCT k.correo_id) FROM caso_correos k WHERE k.caso_id IN ${GRUPO}) correos,
    (SELECT count(*) FROM reportes r WHERE r.caso_id IN ${GRUPO}) reportes,
    (SELECT count(*) FROM uniones x WHERE x.principal_id = c.id) unidos,
    (SELECT count(*) FROM casos o WHERE o.id IN ${GRUPO} AND NOT EXISTS (SELECT 1 FROM registro g WHERE g.caso_id = o.id AND g.accion = 'Creó un caso desde la app'))
      + (SELECT count(*) FROM reportes r WHERE r.caso_id IN ${GRUPO}) veces,
    (SELECT count(*) FROM sugerencias g WHERE g.estado = 'pendiente' AND ((g.caso_id = c.id AND (g.tipo = 'documento' OR CAST(g.b AS INTEGER) NOT IN (SELECT caso_id FROM uniones)))
      OR (g.tipo = 'caso' AND g.b = CAST(c.id AS TEXT) AND g.caso_id NOT IN (SELECT caso_id FROM uniones)))) posibles,
    (SELECT group_concat(o.asunto || ' ' || o.radicados, ' ') FROM uniones x JOIN casos o ON o.id = x.caso_id WHERE x.principal_id = c.id) texto_unidos,
    (SELECT principal_id FROM uniones x WHERE x.caso_id = c.id) principal_id,
    CASE WHEN c.radicados = '' THEN (SELECT group_concat(DISTINCT m.radicados) FROM caso_correos k JOIN correos m ON m.id = k.correo_id WHERE k.caso_id = c.id AND m.tipo <> 'Petición enviada' AND m.radicados <> '') END pista_radicado,
    sg.fecha seguimiento, sg.correos seguimiento_correos, sg.nota seguimiento_nota, sg.enviado_en seguimiento_enviado,
    coalesce(ub.lat, s.lat) lat, coalesce(ub.lon, s.lon) lon, coalesce(ub.lugar, CASE WHEN s.lat IS NOT NULL THEN 'Sede de ' || e.nombre END) lugar,
    coalesce(ub.tipo, CASE WHEN s.lat IS NOT NULL THEN 'sede' END) lugar_tipo,
    EXISTS (SELECT 1 FROM caso_correos k JOIN correos m ON m.id = k.correo_id WHERE k.caso_id IN ${GRUPO} AND m.tipo = 'Respuesta de entidad') llego_respuesta
    FROM casos c JOIN entidades e ON e.id = c.entidad_id LEFT JOIN usuarios u ON u.id = c.responsable_id LEFT JOIN sedes s ON s.entidad_id = c.entidad_id LEFT JOIN seguimientos sg ON sg.caso_id = c.id
    LEFT JOIN ubicaciones ub ON ub.caso_id = (SELECT z.caso_id FROM ubicaciones z WHERE z.caso_id IN ${GRUPO} ORDER BY z.tipo = 'lugar' DESC, z.caso_id = c.id DESC LIMIT 1)`;
  const VISIBLES = 'c.id NOT IN (SELECT caso_id FROM uniones)';
  const memoria = new Map<string, number>();
  const completar = (f: Fila): Fila => {
    const dias = memoria.get(f.ultima_actuacion) ?? diasHabiles(f.ultima_actuacion, hoy);
    memoria.set(f.ultima_actuacion, dias);
    return { ...f, temas: f.temas ? String(f.temas).split(',').map(Number) : [], dias, alerta: alerta(f.estado, dias, f.plazo),
      revisar_respuesta: Boolean(f.llego_respuesta) && f.estado === 'Pendiente de respuesta' };
  };
  const caso = (id: string) => { const f = una(`${SELECT_CASO} WHERE c.id = ?`, Number(id)); exigir(f, 404, 'Ese caso no existe.'); return completar(f); };
  /** Para cambiar un caso: si está dentro de otro, se trabaja en el principal. */
  const casoVivo = (id: string) => { const f = caso(id); exigir(!f.principal_id, 409, 'Este caso está unido a otro. Trabaja en el principal.'); return f; };
  const grupo = (id: number) => [id, ...todas('SELECT caso_id FROM uniones WHERE principal_id = ?', id).map((x) => x.caso_id as number)];
  const registrar = (id: number, tipo: 'nota' | 'cambio', t: string) =>
    correr('INSERT INTO actuaciones (caso_id, usuario_id, cuando, tipo, texto) VALUES (?,?,?,?,?)', id, yo.id, ahora, tipo, t);
  const puedeEditar = (f: Fila) => yo.rol === 'admin' || f.responsable_id === yo.id;
  /** Veedores activos cuyas skills coinciden con los temas del caso: tienen prioridad para tomarlo. */
  const especialistas = (id: number) => todas(`SELECT DISTINCT u.id, u.nombre FROM usuarios u JOIN usuario_temas ut ON ut.usuario_id = u.id
    JOIN caso_temas ct ON ct.tema_id = ut.tema_id WHERE ct.caso_id = ? AND u.activo = 1 ORDER BY u.nombre`, id);
  const entidadId = (nombre: string) => {
    correr('INSERT OR IGNORE INTO entidades (nombre) VALUES (?)', nombre);
    return una('SELECT id FROM entidades WHERE nombre = ?', nombre)!.id as number;
  };
  const ponerTemas = (tabla: 'caso_temas' | 'usuario_temas', columna: 'caso_id' | 'usuario_id', id: number, lista: number[]) => {
    correr(`DELETE FROM ${tabla} WHERE ${columna} = ?`, id);
    for (const t of lista) {
      exigir(una('SELECT 1 FROM temas WHERE id = ?', t), 400, 'Uno de los temas ya no existe.');
      correr(`INSERT INTO ${tabla} VALUES (?,?)`, id, t);
    }
  };
  const exigirActivo = (id: unknown) => {
    exigir(Number.isInteger(id) && una('SELECT 1 FROM usuarios WHERE id = ? AND activo = 1', id as number), 400, 'Esa persona no está activa.');
    return id as number;
  };
  let m: RegExpExecArray | null;

  if (es('GET', /^\/catalogo$/)) return ok({
    estados: ESTADOS, prioridades: PRIORIDADES, temas: todas('SELECT id, nombre FROM temas ORDER BY nombre'),
    entidades: todas('SELECT nombre FROM entidades ORDER BY nombre').map((e) => e.nombre),
    personas: todas('SELECT id, nombre FROM usuarios WHERE activo = 1 ORDER BY nombre').map((u) => ({ ...u, temas: temasDe(u.id) })),
  });
  if (es('POST', /^\/avisos$/)) {
    const s = c.suscripcion as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
    // Solo los servicios de avisos de Chrome, Edge, Firefox y Safari: así nadie usa el servidor para llamar otras direcciones.
    let u: URL | null = null; try { u = new URL(String(s?.endpoint)); } catch { /* se rechaza abajo */ }
    exigir(u && u.protocol === 'https:' && !u.port && /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)|updates\.push\.services\.mozilla\.com)$/.test(u.hostname)
      && u.href.length < 1500 && [s?.keys?.p256dh, s?.keys?.auth].every((k) => typeof k === 'string' && /^[\w=-]{10,200}$/.test(k)), 400, 'Este navegador no permite avisos.');
    correr('INSERT OR REPLACE INTO suscripciones VALUES (?,?,?,?)', u.href, yo.id, JSON.stringify({ endpoint: u.href, keys: { p256dh: s!.keys!.p256dh, auth: s!.keys!.auth } }), ahora);
    return ok();
  }
  if (es('GET', /^\/casos$/)) return ok(todas(`${SELECT_CASO} WHERE ${VISIBLES}`).map(completar));
  if (es('POST', /^\/casos$/)) {
    const temas = ids(c.temas);
    exigir(temas.length, 400, 'Elige al menos un tema.');
    const entidad = texto(c.entidad, 120, 'entidad'), asunto = texto(c.asunto, 400, 'asunto'), radicados = texto(c.radicados ?? '', 200, 'radicado', false).toUpperCase();
    const repetidos = buscarRepetidos(db, { entidad, asunto, radicados });
    const destino = c.unir_a === undefined ? null : principalDe(db, caso(String(c.unir_a)).id);
    if (repetidos.length && !destino && !c.aparte) throw new Fallo(409, 'Puede que este caso ya exista. Mira si es alguno de estos.', { repetidos });
    const id = Number(correr(`INSERT INTO casos (entidad_id, asunto, radicados, estado, prioridad, ultima_actuacion, creado_en, siguiente_paso)
      VALUES (?,?,?,?,?,?,?,?)`, entidadId(entidad), asunto, radicados,
      'Pendiente de respuesta', PRIORIDADES.includes(c.prioridad as string) ? (c.prioridad as string) : 'Media', fecha(c.fecha), ahora,
      'Revisar término; si está vencido, reiterar o interponer tutela').lastInsertRowid);
    ponerTemas('caso_temas', 'caso_id', id, temas);
    registrar(id, 'cambio', 'Creó el caso');
    if (destino) { unir(db, destino, id, 'crm', 'Se unió al momento de crearlo.', yo.id); return ok({ id: destino }); }
    // Si la persona dijo que es otro caso, se recuerda para no volver a sugerirlo.
    for (const r of repetidos) correr("INSERT OR IGNORE INTO sugerencias (tipo, caso_id, b, motivo, estado) VALUES ('caso',?,?,?,'descartada')", r.id, String(id), r.motivo);
    if (repetidos.length) anotar(db, 'crm', 'Creó un caso aparte', id, 'Se parecía a otro, pero la persona indicó que es distinto.', yo.id);
    return ok({ id });
  }
  if ((m = es('GET', /^\/casos\/(\d+)$/))) {
    const f = caso(m[1]!), g = grupo(f.id), en = g.map(() => '?').join();
    return ok({ ...f, editable: puedeEditar(f) && !f.principal_id, especialistas: especialistas(f.id),
      lista_unidos: todas('SELECT c.id, c.asunto, c.radicados, e.nombre entidad FROM uniones x JOIN casos c ON c.id = x.caso_id JOIN entidades e ON e.id = c.entidad_id WHERE x.principal_id = ? ORDER BY c.id', f.id),
      recordatorio: recordatorioDe(db, f.id),
      lista_posibles: todas(`SELECT g.id, g.motivo, 'caso' tipo, CAST(o.id AS TEXT) otro, o.asunto, e.nombre || CASE WHEN o.radicados <> '' THEN ' · ' || o.radicados ELSE '' END detalle
        FROM sugerencias g JOIN casos o ON o.id = CASE WHEN g.caso_id = ?1 THEN CAST(g.b AS INTEGER) ELSE g.caso_id END JOIN entidades e ON e.id = o.entidad_id
        WHERE g.tipo = 'caso' AND g.estado = 'pendiente' AND (g.caso_id = ?1 OR CAST(g.b AS INTEGER) = ?1) AND o.id NOT IN (SELECT caso_id FROM uniones)
        UNION ALL SELECT g.id, g.motivo, 'documento', d.id, d.nombre, d.carpeta FROM sugerencias g JOIN documentos d ON d.id = g.b WHERE g.tipo = 'documento' AND g.estado = 'pendiente' AND g.caso_id = ?1 AND d.caso_id IS NULL`, f.id),
      lista_reportes: todas(`SELECT id, tipo, descripcion, direccion, creado FROM reportes WHERE caso_id IN (${en}) ORDER BY creado DESC`, ...g),
      lista_correos: todas(`SELECT DISTINCT m.id, m.fecha, m.tipo, m.asunto, m.remitente, m.adjuntos FROM correos m JOIN caso_correos k ON k.correo_id = m.id WHERE k.caso_id IN (${en}) ORDER BY m.fecha DESC`, ...g),
      lista_documentos: todas(`SELECT id, nombre, tipo, carpeta, modificado FROM documentos WHERE caso_id IN (${en}) ORDER BY modificado DESC, nombre`, ...g),
      actuaciones: todas(`SELECT a.id, a.cuando, a.tipo, a.texto, u.nombre quien FROM actuaciones a LEFT JOIN usuarios u ON u.id = a.usuario_id WHERE a.caso_id IN (${en}) ORDER BY a.id DESC`, ...g) });
  }
  if ((m = es('PATCH', /^\/casos\/(\d+)$/))) {
    const f = casoVivo(m[1]!);
    exigir(puedeEditar(f), 403, 'Solo el responsable o un admin puede cambiar este caso.');
    const cambios: string[] = [];
    const poner = (col: string, v: SQLInputValue, etiqueta: string, muestra = String(v ?? '')) => {
      if (f[col] === v) return;
      correr(`UPDATE casos SET ${col} = ? WHERE id = ?`, v, f.id);
      cambios.push(muestra ? `${etiqueta}: ${muestra}` : `${etiqueta}: (vacío)`);
    };
    if ('estado' in c) { exigir(ESTADOS.includes(c.estado as string), 400, 'Ese estado no existe.'); poner('estado', c.estado as string, 'Estado'); }
    if ('prioridad' in c) { exigir(PRIORIDADES.includes(c.prioridad as string), 400, 'Esa prioridad no existe.'); poner('prioridad', c.prioridad as string, 'Prioridad'); }
    if ('plazo' in c) { exigir([10, 15, 30].includes(c.plazo as number), 400, 'Ese plazo no existe.'); poner('plazo', c.plazo as number, 'Plazo', `${c.plazo} días hábiles`); }
    if ('ultima_actuacion' in c) poner('ultima_actuacion', fecha(c.ultima_actuacion), 'Última actuación');
    if ('siguiente_paso' in c) poner('siguiente_paso', texto(c.siguiente_paso, 500, 'siguiente paso', false), 'Siguiente paso');
    if ('radicados' in c) poner('radicados', texto(c.radicados, 200, 'radicado', false).toUpperCase(), 'Radicado');
    if ('observacion' in c) poner('observacion', texto(c.observacion, 3000, 'observación', false), 'Observación');
    if ('responsable_id' in c) {
      exigir(yo.rol === 'admin' || c.responsable_id === null, 403, 'Solo un admin puede asignar casos a otra persona.');
      const id = c.responsable_id === null ? null : exigirActivo(c.responsable_id);
      poner('responsable_id', id, 'Responsable', id ? una('SELECT nombre FROM usuarios WHERE id = ?', id)!.nombre : 'sin responsable');
    }
    if ('temas' in c) {
      const t = ids(c.temas);
      exigir(t.length, 400, 'El caso necesita al menos un tema.');
      if ([...t].sort().join() !== [...f.temas].sort().join()) { ponerTemas('caso_temas', 'caso_id', f.id, t); cambios.push('Cambió los temas'); }
    }
    if (cambios.length) registrar(f.id, 'cambio', cambios.join(' · '));
    return ok();
  }
  if ((m = es('POST', /^\/casos\/(\d+)\/tomar$/))) {
    const f = casoVivo(m[1]!);
    exigir(!f.responsable_id, 409, `Este caso ya lo tiene ${f.responsable}.`);
    const e = especialistas(f.id);
    exigir(yo.rol === 'admin' || !e.length || e.some((x) => x.id === yo.id), 409,
      `Este tema tiene prioridad para ${e.map((x) => x.nombre).join(', ')}. Un admin puede asignártelo.`);
    correr('UPDATE casos SET responsable_id = ? WHERE id = ?', yo.id, f.id);
    registrar(f.id, 'cambio', 'Tomó el caso');
    return ok();
  }
  if ((m = es('POST', /^\/casos\/(\d+)\/notas$/))) {
    const f = casoVivo(m[1]!);
    exigir(puedeEditar(f), 403, 'Solo el responsable o un admin puede escribir en este caso.');
    registrar(f.id, 'nota', texto(c.texto, 3000, 'nota'));
    return ok();
  }

  if ((m = es('POST', /^\/casos\/(\d+)\/ubicacion$/))) {
    const f = casoVivo(m[1]!), [lat, lon] = punto(c);
    exigir(puedeEditar(f), 403, 'Solo el responsable o un admin puede mover este caso.');
    const lugar = texto(c.lugar, 200, 'lugar');
    correr("INSERT OR REPLACE INTO ubicaciones VALUES (?,?,?,?,'lugar')", f.id, lat, lon, lugar);
    registrar(f.id, 'cambio', `Ubicó el caso en el mapa: ${lugar}`);
    return ok();
  }
  if ((m = es('POST', /^\/casos\/(\d+)\/seguimiento$/))) {
    const f = casoVivo(m[1]!);
    exigir(puedeEditar(f), 403, 'Solo el responsable o un admin puede programar el seguimiento.');
    if (!c.fecha) {
      correr('DELETE FROM seguimientos WHERE caso_id = ?', f.id);
      if (f.seguimiento) registrar(f.id, 'cambio', 'Quitó la fecha de seguimiento');
      return ok();
    }
    const cual = fecha(c.fecha, true), nota = texto(c.nota ?? f.seguimiento_nota ?? '', 500, 'qué hacer', false);
    exigir(cual === f.seguimiento || cual >= hoyBogota(), 400, 'Elige hoy o una fecha futura.');
    const correos = [...new Set(texto(c.correos ?? f.seguimiento_correos ?? '', 600, 'correos', false).toLowerCase().split(/[\s,;]+/).filter(Boolean))];
    exigir(correos.length <= 5 && correos.every((x) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(x)), 400, 'Revisa los correos. Puedes poner hasta 5, separados por comas.');
    // Si cambia la fecha o a quién se avisa, el recordatorio vuelve a quedar pendiente.
    correr(`INSERT INTO seguimientos (caso_id, fecha, correos, nota) VALUES (?,?,?,?) ON CONFLICT(caso_id) DO UPDATE SET
      enviado_en = CASE WHEN fecha = excluded.fecha AND correos = excluded.correos THEN enviado_en END, fecha = excluded.fecha, correos = excluded.correos, nota = excluded.nota`, f.id, cual, correos.join(','), nota);
    if (cual !== f.seguimiento) registrar(f.id, 'cambio', `Programó seguimiento para el ${cual}`);
    return ok();
  }
  if ((m = es('POST', /^\/casos\/(\d+)\/recordatorio$/))) {
    const f = casoVivo(m[1]!);
    exigir(puedeEditar(f), 403, 'Solo el responsable o un admin puede enviar el recordatorio.');
    const envio = recordatorioDe(db, f.id);
    exigir(envio, 400, 'Primero guarda una fecha.');
    exigir(!f.seguimiento_enviado || Date.now() - Date.parse(f.seguimiento_enviado) > 5 * 60_000, 429, 'Ya se envió hace menos de 5 minutos.');
    return { ...ok(), tarea: { tipo: 'recordatorio', envio, usuario: yo.id } };
  }
  if ((m = es('POST', /^\/casos\/(\d+)\/unir$/))) {
    const f = casoVivo(m[1]!), o = casoVivo(String(c.caso));
    exigir(f.id !== o.id, 400, 'Es el mismo caso.');
    exigir(yo.rol === 'admin' || (puedeEditar(f) && (!o.responsable_id || o.responsable_id === yo.id)), 403, 'Solo puedes unir casos tuyos o sin responsable. Pídeselo a un admin.');
    unir(db, f.id, o.id, 'crm', 'Lo unió una persona.', yo.id);
    return ok();
  }
  if ((m = es('POST', /^\/casos\/(\d+)\/separar$/))) {
    const f = caso(m[1]!);
    exigir(f.principal_id, 409, 'Este caso no está unido a otro.');
    exigir(puedeEditar(caso(String(f.principal_id))), 403, 'Solo el responsable o un admin puede separar casos.');
    separar(db, f.id, yo.id);
    return ok();
  }

  if ((m = es('POST', /^\/repetidos\/(\d+)$/))) {
    const g = una("SELECT * FROM sugerencias WHERE id = ? AND estado = 'pendiente'", Number(m[1]));
    exigir(g, 404, 'Esa sugerencia ya se resolvió.');
    exigir(puedeEditar(caso(String(principalDe(db, g.caso_id)))) && (g.tipo === 'documento' || yo.rol === 'admin' || [null, yo.id].includes(caso(String(g.b)).responsable_id)), 403, 'Solo el responsable o un admin puede decidirlo.');
    if (!c.unir) { correr("UPDATE sugerencias SET estado = 'descartada' WHERE id = ?", g.id); anotar(db, 'crm', 'Descartó un posible repetido', g.caso_id, g.motivo, yo.id); return ok(); }
    if (g.tipo === 'caso') unir(db, casoVivo(String(g.caso_id)).id, casoVivo(String(g.b)).id, 'crm', `Lo confirmó una persona. ${g.motivo}`, yo.id);
    else {
      const id = principalDe(db, g.caso_id);
      correr('UPDATE documentos SET caso_id = ? WHERE id = ?', id, g.b);
      anotar(db, 'crm', 'Unió un archivo del Drive', id, 'Lo confirmó una persona.', yo.id);
    }
    correr("UPDATE sugerencias SET estado = 'unida' WHERE id = ?", g.id);
    return ok();
  }

  // ---------- Solo admin ----------
  exigir(yo.rol === 'admin', 403, 'Esta parte es solo para admins.');

  if (es('GET', /^\/usuarios$/)) return ok(todas(`SELECT u.id, u.nombre, u.usuario, u.rol, u.activo, u.debe_cambiar,
    (SELECT count(*) FROM casos c WHERE c.responsable_id = u.id AND c.estado <> 'Respondida') abiertos FROM usuarios u ORDER BY u.activo DESC, u.nombre`)
    .map((u) => ({ ...u, temas: temasDe(u.id) })));
  if (es('POST', /^\/usuarios$/)) {
    const usuario = texto(c.usuario, 60, 'usuario').toLowerCase();
    exigir(/^[a-z0-9._-]{3,60}$/.test(usuario), 400, 'El usuario va sin espacios ni tildes (mínimo 3 letras).');
    exigir(c.rol === 'admin' || c.rol === 'veedor', 400, 'Elige el rol.');
    exigir(!una('SELECT 1 FROM usuarios WHERE usuario = ?', usuario), 409, 'Ese usuario ya existe.');
    const nombre = texto(c.nombre, 120, 'nombre'), codigo = String(randomInt(1_000_000)).padStart(6, '0');
    correr('DELETE FROM usuarios_por_confirmar WHERE vence < ?', Date.now());
    const pendiente = Number(correr('INSERT INTO usuarios_por_confirmar (datos, codigo, vence, creado_por) VALUES (?,?,?,?)',
      JSON.stringify({ nombre, usuario, rol: c.rol, temas: ids(c.temas ?? []) }), huella(codigo), Date.now() + MINUTOS_CODIGO * 60_000, yo.id).lastInsertRowid);
    return { ...ok({ pendiente }), tarea: { tipo: 'correo', pendiente, codigo, asunto: `Confirmar usuario nuevo: ${nombre.replace(/\s+/g, ' ')}`,
      texto: `${yo.nombre} quiere crear este usuario en el CRM de Veedurías:\n\nNombre: ${nombre}\nUsuario: ${usuario}\nRol: ${c.rol}\n\nCódigo de confirmación: ${codigo}\n\nVence en ${MINUTOS_CODIGO} minutos. Si no lo reconoces, no compartas el código: sin él, el usuario no se crea.` } };
  }
  if (es('POST', /^\/usuarios\/confirmar$/)) {
    const p = una('SELECT * FROM usuarios_por_confirmar WHERE id = ? AND vence > ?', Number(c.pendiente), Date.now());
    exigir(p && p.intentos < 5, 410, 'Ese código ya venció. Crea el usuario otra vez.');
    if (huella(String(c.codigo ?? '').trim()) !== p.codigo) {
      correr('UPDATE usuarios_por_confirmar SET intentos = intentos + 1 WHERE id = ?', p.id);
      return { estado: 400, datos: { error: 'El código no es correcto.' } };
    }
    const d = JSON.parse(p.datos) as { nombre: string; usuario: string; rol: string; temas: number[] }, clave = claveTemporal();
    exigir(!una('SELECT 1 FROM usuarios WHERE usuario = ?', d.usuario), 409, 'Ese usuario ya existe.');
    const id = Number(correr('INSERT INTO usuarios (nombre, usuario, clave, rol, creado_en) VALUES (?,?,?,?,?)', d.nombre, d.usuario, cifrarClave(clave), d.rol, ahora).lastInsertRowid);
    ponerTemas('usuario_temas', 'usuario_id', id, d.temas);
    correr('DELETE FROM usuarios_por_confirmar WHERE id = ?', p.id);
    anotar(db, 'crm', 'Creó un usuario', null, `${d.nombre} (${d.rol}).`, yo.id);
    return ok({ usuario: d.usuario, clave_temporal: clave });
  }
  if ((m = es('PATCH', /^\/usuarios\/(\d+)$/))) {
    const u = una('SELECT * FROM usuarios WHERE id = ?', Number(m[1]));
    exigir(u, 404, 'Esa persona no existe.');
    if ('temas' in c) ponerTemas('usuario_temas', 'usuario_id', u.id, ids(c.temas));
    if ('rol' in c) { exigir(c.rol === 'admin' || c.rol === 'veedor', 400, 'Ese rol no existe.'); correr('UPDATE usuarios SET rol = ? WHERE id = ?', c.rol, u.id); }
    if ('activo' in c) {
      correr('UPDATE usuarios SET activo = ? WHERE id = ?', c.activo ? 1 : 0, u.id);
      if (!c.activo) { correr('DELETE FROM sesiones WHERE usuario_id = ?', u.id); correr("UPDATE casos SET responsable_id = NULL WHERE responsable_id = ? AND estado <> 'Respondida'", u.id); }
    }
    exigir(una("SELECT 1 FROM usuarios WHERE rol = 'admin' AND activo = 1"), 409, 'Debe quedar al menos un admin activo.');
    if (c.reiniciar_clave) {
      const clave = claveTemporal();
      correr('UPDATE usuarios SET clave = ?, debe_cambiar = 1 WHERE id = ?', cifrarClave(clave), u.id);
      correr('DELETE FROM sesiones WHERE usuario_id = ?', u.id);
      return ok({ clave_temporal: clave });
    }
    return ok();
  }
  if (es('POST', /^\/temas$/)) {
    const nombre = texto(c.nombre, 80, 'nombre');
    exigir(!una('SELECT 1 FROM temas WHERE nombre = ?', nombre), 409, 'Ese tema ya existe.');
    return ok({ id: Number(correr('INSERT INTO temas (nombre) VALUES (?)', nombre).lastInsertRowid) });
  }
  if (es('POST', /^\/sedes$/)) {
    const [lat, lon] = punto(c), e = una('SELECT id FROM entidades WHERE nombre = ?', texto(c.entidad, 120, 'entidad'));
    exigir(e, 404, 'Esa entidad no existe.');
    correr('INSERT OR REPLACE INTO sedes VALUES (?,?,?)', e.id, lat, lon);
    anotar(db, 'crm', 'Ubicó una sede', null, String(c.entidad), yo.id);
    return ok();
  }
  if (es('GET', /^\/registro$/)) return ok({
    fuentes: todas('SELECT * FROM fuentes ORDER BY nombre'),
    registro: todas('SELECT r.id, r.cuando, r.fuente, r.accion, r.caso_id, r.detalle, u.nombre quien FROM registro r LEFT JOIN usuarios u ON u.id = r.usuario_id ORDER BY r.id DESC LIMIT 500'),
  });
  if (es('POST', /^\/sincronizar$/)) return { ...ok(), tarea: { tipo: 'sincronizar' } };
  if (es('GET', /^\/sueltos$/)) return ok({
    correos: todas(`SELECT m.id, m.fecha, m.tipo, m.asunto, m.remitente, coalesce(e.nombre, m.entidad_texto) entidad,
      -- Un acuse que solo trae un número no dice a qué petición pertenece: espera a que llegue algo que cite ese número.
      (m.tipo = 'Acuse / radicado' OR (m.tipo IN ('Otro correo de entidad','Respuesta de entidad') AND (m.asunto LIKE 'PQRS %' OR m.asunto LIKE 'Recepci_n de Solicitud%' OR m.asunto LIKE 'Reclasificaci_n de la Solicitud%' OR m.asunto LIKE 'Se ha recibido su Correo%' OR m.asunto LIKE 'Se ha creado una nueva solicitud%' OR m.asunto LIKE 'Su solicitud ha sido registrada%' OR m.asunto LIKE 'Radicaci_n de correspondencia%' OR m.asunto GLOB '*[0-9] - [0-9]* 2026')))
        AND NOT EXISTS (SELECT 1 FROM correo_pistas p WHERE p.correo_id = m.id AND p.tipo = 'tema') espera FROM correos m LEFT JOIN entidades e ON e.id = m.entidad_id
      WHERE NOT EXISTS (SELECT 1 FROM caso_correos k WHERE k.correo_id = m.id)
      -- Las notas del equipo y los avisos de la cuenta (usuario creado, recordatorios) no son de un caso.
      AND m.tipo <> 'Interno del equipo' AND m.asunto NOT LIKE 'Registro exitoso de peticionario%' AND m.asunto NOT LIKE 'Asignaciones en el Sistema%' AND m.asunto NOT LIKE '%recuperaci_n de login%' AND m.asunto NOT LIKE '%encuesta%' AND m.asunto NOT LIKE '%C_mo te fue con%' AND m.asunto NOT LIKE '%c_digo de validaci_n%' AND m.asunto NOT LIKE 'Verificaci_n Email%' AND m.asunto NOT LIKE 'Recall:%' AND m.remitente NOT LIKE '%@email.openai.com'
      -- Lo que la oficina escribe a otras personas (reuniones, universidad, compras) tampoco.
      AND m.tipo <> 'Enviado por la oficina (otro)' ORDER BY m.fecha DESC`),
    documentos: todas(`SELECT id, nombre, tipo, carpeta, modificado FROM documentos WHERE caso_id IS NULL AND tipo NOT IN ('Carpeta','Video')
      -- Los guiones y la firma son material de la oficina, no documentos de un caso.
      AND coalesce(carpeta, '') NOT LIKE 'Guion%' AND NOT (tipo = 'Imagen' AND nombre LIKE '%firma.%') ORDER BY modificado DESC`),
  });
  if (es('POST', /^\/vincular$/)) {
    const f = casoVivo(String(principalDe(db, Number(c.caso))));
    const tipo = c.tipo === 'correo' ? 'correo' : 'documento', id = texto(c.id, 100, 'id');
    exigir(una(`SELECT 1 FROM ${tipo === 'correo' ? 'correos' : 'documentos'} WHERE id = ?`, id), 404, 'Ese elemento no existe.');
    if (tipo === 'correo') correr('INSERT OR IGNORE INTO caso_correos VALUES (?,?)', f.id, id);
    else correr('UPDATE documentos SET caso_id = ? WHERE id = ?', f.id, id);
    registrar(f.id, 'cambio', `Vinculó un ${tipo}`);
    return ok();
  }
  if (es('GET', /^\/metricas$/)) {
    const casos = todas(`${SELECT_CASO} WHERE ${VISIBLES}`).map(completar);
    const hace30 = new Date(Date.now() - 30 * 86_400_000).toISOString();
    return ok({
      repetidos: casos.filter((f) => f.veces > 1).sort((a, b) => b.veces - a.veces || a.id - b.id).slice(0, 10).map((f) => ({ id: f.id, asunto: f.asunto, entidad: f.entidad, veces: f.veces, reportes: f.reportes })),
      veedores: todas('SELECT id, nombre, rol FROM usuarios WHERE activo = 1 ORDER BY nombre').map((u) => {
        return { id: u.id, nombre: u.nombre, rol: u.rol, actuaciones: una('SELECT count(*) n FROM actuaciones WHERE usuario_id = ? AND cuando > ?', u.id, hace30)!.n };
      }),
      // Cuándo empezó cada caso: su primer correo o, si es anterior, la última actuación conocida.
      inicios: Object.fromEntries(todas(`SELECT c.id, min(c.ultima_actuacion, coalesce((SELECT min(date(m.fecha)) FROM caso_correos k JOIN correos m ON m.id = k.correo_id WHERE k.caso_id IN ${GRUPO}), c.ultima_actuacion)) f
        FROM casos c WHERE ${VISIBLES}`).map((x) => [x.id, x.f])),
      correos: todas(`SELECT date(m.fecha) fecha, m.tipo, (SELECT nombre FROM entidades WHERE id = m.entidad_id) entidad,
        (SELECT group_concat(DISTINCT coalesce(x.principal_id, k.caso_id)) FROM caso_correos k LEFT JOIN uniones x ON x.caso_id = k.caso_id WHERE k.correo_id = m.id) casos FROM correos m ORDER BY m.fecha`)
        .map((x) => ({ ...x, casos: x.casos ? String(x.casos).split(',').map(Number) : [] })),
    });
  }
  throw new Fallo(404, 'Esa dirección no existe.');
}
