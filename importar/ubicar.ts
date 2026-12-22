// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Pone cada caso en el mapa. Uso: node importar/ubicar.ts crm.sqlite   (no mueve lo que ya marcó una persona)
// Coordenadas: © colaboradores de OpenStreetMap (ODbL). Las entidades que no aparecen aquí se marcan a mano desde el CRM.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { abrirBase } from '../servidor/base.ts';

type P = [number, number];
const LOCALIDADES: Record<string, [P, P]> = { // [alcaldía local, centro de la localidad]
  'Usaquén': [[4.69517, -74.03138], [4.71326, -74.04367]], 'Chapinero': [[4.64179, -74.06465], [4.65722, -74.04643]], 'Santa Fe': [[4.60658, -74.07011], [4.60858, -74.06075]],
  'San Cristóbal': [[4.56982, -74.08642], [4.55845, -74.08872]], 'Usme': [[4.47134, -74.12563], [4.5148, -74.09736]], 'Tunjuelito': [[4.55612, -74.12183], [4.5729, -74.1343]],
  'Bosa': [[4.61066, -74.18486], [4.61802, -74.1943]], 'Kennedy': [[4.61919, -74.15767], [4.6315, -74.14899]], 'Fontibón': [[4.67434, -74.14317], [4.67506, -74.13266]],
  'Engativá': [[4.68745, -74.09799], [4.70917, -74.11029]], 'Suba': [[4.74052, -74.08413], [4.74052, -74.07969]], 'Barrios Unidos': [[4.67622, -74.08032], [4.66439, -74.07497]],
  'Teusaquillo': [[4.62699, -74.07233], [4.64158, -74.0858]], 'Los Mártires': [[4.60127, -74.08351], [4.60483, -74.08547]], 'Antonio Nariño': [[4.5858, -74.10116], [4.58947, -74.10462]],
  'Puente Aranda': [[4.60587, -74.10319], [4.61478, -74.11458]], 'La Candelaria': [[4.59985, -74.07152], [4.59644, -74.07354]], 'Rafael Uribe Uribe': [[4.58138, -74.11482], [4.56502, -74.11444]],
  'Ciudad Bolívar': [[4.56629, -74.14375], [4.56582, -74.16179]], 'Sumapaz': [[4.21399, -74.14619], [4.02926, -74.24762]],
};
const SEDES: Record<string, P> = {
  'IDU': [4.60744, -74.07025], 'EAAB': [4.6282, -74.09158], 'Sec. Salud': [4.616, -74.09407], 'Sec. Ambiente': [4.64183, -74.06565], 'Sec. Integración Social': [4.63798, -74.06602],
  'Sec. Desarrollo Económico': [4.66451, -74.08542], 'Sec. General Alcaldía Mayor': [4.59866, -74.07731], 'Sec. Hacienda': [4.62505, -74.08145], 'IDPC': [4.59748, -74.07031], 'IDPAC': [4.64825, -74.11438],
  'IDIGER': [4.67477, -74.11356], 'FUGA': [4.59536, -74.07241], 'Terminal de Transporte': [4.65756, -74.11367], 'Jardín Botánico': [4.6679, -74.10009], 'IDT': [4.63106, -74.07469],
  'Caja de la Vivienda Popular': [4.64147, -74.06498], 'Grupo Energía Bogotá': [4.65737, -74.05557], 'IDARTES': [4.60261, -74.07386], 'Contraloría de Bogotá': [4.62939, -74.08191],
};
const LUGARES: [RegExp, string, P][] = [
  [/Portal Norte/i, 'Portal Norte', [4.75462, -74.04555]], [/Nueva Zelandia/i, 'Nueva Zelandia, Suba', [4.75832, -74.04822]], [/Plaza de Bolívar/i, 'Plaza de Bolívar', [4.59817, -74.076]],
  [/Plaza Fundacional/i, 'Plaza Fundacional de Usaquén', [4.69516, -74.03096]], [/Estación de Policía de Usaquén/i, 'Estación de Policía de Usaquén', [4.74158, -74.02667]],
  [/Embalses? .*Tominé/i, 'Embalse de Tominé', [4.97772, -73.82654]],
];

export function ubicarAlguno(entidad: string, asunto: string): { lugar: string; tipo: 'lugar' | 'localidad'; punto: P } | null {
  const l = LUGARES.find(([r]) => r.test(asunto));
  if (l) return { lugar: l[1], tipo: 'lugar', punto: l[2] };
  if (entidad.startsWith('Alcaldía Local')) return null; // su sede ya queda en la localidad
  const n = Object.keys(LOCALIDADES).filter((x) => new RegExp(`(?<!\\p{L})${x}(?!\\p{L})`, 'u').test(asunto));
  return n.length === 1 ? { lugar: `Localidad de ${n[0]}`, tipo: 'localidad', punto: LOCALIDADES[n[0]!]![1] } : null;
}
export function ubicarTodo(db: DatabaseSync) {
  for (const e of db.prepare('SELECT id, nombre FROM entidades').all() as { id: number; nombre: string }[]) {
    const p = SEDES[e.nombre] ?? LOCALIDADES[e.nombre.replace('Alcaldía Local de ', '')]?.[0];
    if (p) db.prepare('INSERT OR IGNORE INTO sedes VALUES (?,?,?)').run(e.id, ...p);
  }
  for (const c of db.prepare('SELECT c.id, c.asunto, e.nombre FROM casos c JOIN entidades e ON e.id = c.entidad_id').all() as { id: number; asunto: string; nombre: string }[]) {
    const u = ubicarAlguno(c.nombre, c.asunto);
    if (u) db.prepare('INSERT OR IGNORE INTO ubicaciones VALUES (?,?,?,?,?)').run(c.id, ...u.punto, u.lugar, u.tipo);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const db = abrirBase(process.argv[2]!, join(import.meta.dirname, '..', 'sql', 'esquema.sql'));
  db.exec('BEGIN'); ubicarTodo(db); db.exec('COMMIT');
  const n = (s: string) => (db.prepare(s).get() as { n: number }).n;
  console.log({ en_lugar: n("SELECT count(*) n FROM ubicaciones WHERE tipo='lugar'"), en_localidad: n("SELECT count(*) n FROM ubicaciones WHERE tipo='localidad'"),
    en_sede: n('SELECT count(*) n FROM casos WHERE id NOT IN (SELECT caso_id FROM ubicaciones) AND entidad_id IN (SELECT entidad_id FROM sedes)'),
    sin_punto: n('SELECT count(*) n FROM casos WHERE id NOT IN (SELECT caso_id FROM ubicaciones) AND entidad_id NOT IN (SELECT entidad_id FROM sedes)') });
}
