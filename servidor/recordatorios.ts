// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Recordatorios de seguimiento: se envían solos el día anterior a la fecha, desde las 7 a. m., o cuando alguien toca el botón.
import type { DatabaseSync } from 'node:sqlite';
import { hoyBogota } from './dias.ts';

export type Recordatorio = { caso: number; para: string[]; asunto: string; texto: string };
type Fila = { id: number; asunto: string; radicados: string; estado: string; siguiente_paso: string; entidad: string; fecha: string; correos: string; nota: string };
const SELECT = `SELECT c.id, c.asunto, c.radicados, c.estado, c.siguiente_paso, e.nombre entidad, s.fecha, s.correos, s.nota
  FROM seguimientos s JOIN casos c ON c.id = s.caso_id JOIN entidades e ON e.id = c.entidad_id`;
const larga = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const temprano = (d: Date) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'America/Bogota' }).format(d)) < 7;

/** De mañana hacia atrás hasta una semana: si el computador estuvo apagado, el aviso sale al encenderlo. */
const ventana = (d: Date): [string, string] => [hoyBogota(new Date(d.getTime() - 7 * 86_400_000)), hoyBogota(new Date(d.getTime() + 86_400_000))];

function redactar(f: Fila): Recordatorio {
  const codigo = `VC-${String(f.id).padStart(4, '0')}`;
  return { caso: f.id, para: f.correos.split(',').filter(Boolean), asunto: `Recordatorio de seguimiento ${codigo}: ${f.asunto}`.replace(/\s+/g, ' ').slice(0, 180),
    texto: ['Este es un recordatorio de seguimiento de la veeduría.', '', `Caso: ${codigo} – ${f.asunto}`, `Entidad: ${f.entidad}`, ...(f.radicados ? [`Radicado: ${f.radicados}`] : []), `Estado: ${f.estado}`,
      `Fecha de seguimiento: ${larga.format(new Date(`${f.fecha}T12:00:00Z`))}`, ...(f.nota || f.siguiente_paso ? ['', `Qué hacer: ${f.nota || f.siguiente_paso}`] : []), '', 'Veedurías · José Manuel Vargas'].join('\n') };
}
export function recordatorioDe(db: DatabaseSync, caso: number): Recordatorio | null {
  const f = db.prepare(`${SELECT} WHERE c.id = ?`).get(caso) as Fila | undefined;
  return f ? redactar(f) : null;
}
/** Los correos que toca enviar ahora. Los más viejos se ven como atrasados en el CRM. */
export function pendientes(db: DatabaseSync, ahora = new Date()): Recordatorio[] {
  if (temprano(ahora)) return [];
  return (db.prepare(`${SELECT} WHERE s.enviado_en IS NULL AND s.fecha BETWEEN ? AND ? AND c.estado <> 'Respondida' AND c.id NOT IN (SELECT caso_id FROM uniones) ORDER BY s.fecha LIMIT 50`)
    .all(...ventana(ahora)) as Fila[]).map(redactar);
}
export function marcarEnviado(db: DatabaseSync, r: Recordatorio, usuario: number | null) {
  const ahora = new Date().toISOString();
  db.prepare('UPDATE seguimientos SET enviado_en = ? WHERE caso_id = ?').run(ahora, r.caso);
  db.prepare("INSERT INTO actuaciones (caso_id, usuario_id, cuando, tipo, texto) VALUES (?,?,?,'cambio',?)").run(r.caso, usuario, ahora, `Envió el recordatorio de seguimiento a ${['los admins', ...r.para].join(', ')}`);
}
export type Aviso = { titulo: string; cuerpo: string; ruta: string };
const CERCA = `${SELECT} WHERE s.fecha BETWEEN ? AND ? AND c.estado <> 'Respondida' AND c.id NOT IN (SELECT caso_id FROM uniones)`;
function armar(l: Fila[], hoy: string): Aviso[] {
  if (l.length > 3) return [{ titulo: `${l.length} casos para seguimiento`, cuerpo: l.slice(0, 3).map((f) => f.asunto).join(' · '), ruta: '#/para-mi' }];
  return l.map((f) => ({ titulo: `Seguimiento ${f.fecha > hoy ? 'mañana' : f.fecha === hoy ? 'hoy' : 'atrasado'}: ${f.asunto}`.slice(0, 200),
    cuerpo: [`VC-${String(f.id).padStart(4, '0')}`, f.entidad, f.nota || f.siguiente_paso].filter(Boolean).join(' · ').slice(0, 400), ruta: `#/caso/${f.id}` }));
}
// En «avisados» y «avisados_persona», «dia» es la fecha de seguimiento: así cada fecha se avisa una sola vez y, si se cambia, se avisa de nuevo.
/** Avisos del Mac donde corre el CRM. Quedan anotados al pedirlos. */
export function avisosDelMac(db: DatabaseSync, ahora = new Date()): Aviso[] {
  if (temprano(ahora)) return [];
  const [desde, hasta] = ventana(ahora);
  const l = db.prepare(`${CERCA} AND NOT EXISTS (SELECT 1 FROM avisados a WHERE a.caso_id = c.id AND a.dia = s.fecha) ORDER BY s.fecha`).all(desde, hasta) as Fila[];
  for (const f of l) db.prepare('INSERT INTO avisados VALUES (?,?)').run(f.id, f.fecha);
  return armar(l, hoyBogota(ahora));
}
/** Avisos de una persona: a los admins, de todos los casos; a cada veedor, de los suyos. */
export function avisosPara(db: DatabaseSync, p: { id: number; rol: string }, ahora = new Date()): Aviso[] {
  if (temprano(ahora)) return [];
  const [desde, hasta] = ventana(ahora);
  const l = db.prepare(`${CERCA} AND (? = 'admin' OR c.responsable_id = ?) AND NOT EXISTS (SELECT 1 FROM avisados_persona a WHERE a.usuario_id = ? AND a.caso_id = c.id AND a.dia = s.fecha) ORDER BY s.fecha`).all(desde, hasta, p.rol, p.id, p.id) as Fila[];
  for (const f of l) db.prepare('INSERT INTO avisados_persona VALUES (?,?,?)').run(p.id, f.id, f.fecha);
  return armar(l, hoyBogota(ahora));
}
