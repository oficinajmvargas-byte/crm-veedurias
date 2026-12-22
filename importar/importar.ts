// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Limpia los datos del tracker y crea la base SQL.
// Uso: node importar/importar.ts datos.json crm.sqlite "Nombre del admin" usuario archivo-de-la-clave.txt
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { abrirBase } from '../servidor/base.ts';
import { cifrarClave, claveTemporal } from '../servidor/claves.ts';
import { entidadOficial, radicadosDe, separarAsunto, temasDelCaso } from './limpiar.ts';

type Proceso = { entidad: string; proceso: string; estado: string; prioridad: string; fecha: string; paso?: string; observacion?: string; tema: string; carpeta?: string; correo?: string };
type Correo = { id: string; fecha: string; tipo: string; entidad?: string; remitente?: string; asunto?: string; radicados?: string; adjuntos?: string };
type Archivo = { id: string; modificado: string; nombre: string; carpeta?: string; tipo: string };

const [origen, destino, nombre, usuario, archivoClave] = process.argv.slice(2);
if (!origen || !destino || !nombre || !usuario || !archivoClave) throw new Error('Faltan datos: mira el uso al inicio del archivo.');
if (existsSync(destino)) throw new Error(`${destino} ya existe. No se sobrescribe para no borrar trabajo del equipo.`);
const d = JSON.parse(readFileSync(origen, 'utf8')) as { procesos: Proceso[]; correos: Correo[]; drive: Archivo[] };
const db = abrirBase(destino, join(import.meta.dirname, '..', 'sql', 'esquema.sql'));
const ahora = new Date().toISOString();
db.exec('BEGIN');

const conocidas = new Set(d.procesos.map((p) => p.entidad));
const id = (tabla: 'entidades' | 'temas', n: string) => {
  db.prepare(`INSERT OR IGNORE INTO ${tabla} (nombre) VALUES (?)`).run(n);
  return (db.prepare(`SELECT id FROM ${tabla} WHERE nombre = ?`).get(n) as { id: number }).id;
};
for (const t of ['Género', 'Seguridad e inseguridad']) id('temas', t);

// Correos: se dejan por fuera los que la oficina ya marcó como no relacionados.
const correos = d.correos.filter((c) => c.tipo !== 'Otro (no relacionado)');
for (const c of correos) {
  const e = entidadOficial(c.entidad, conocidas);
  db.prepare('INSERT INTO correos VALUES (?,?,?,?,?,?,?,?,?)').run(c.id, c.fecha, c.tipo, e ? id('entidades', e) : null, e ? null : (c.entidad ?? null),
    c.remitente ?? null, c.asunto?.trim() || '(sin asunto)', c.radicados ?? null, c.adjuntos ?? null);
}
const entidadCorreo = new Map((db.prepare('SELECT m.id, e.nombre FROM correos m JOIN entidades e ON e.id = m.entidad_id').all() as { id: string; nombre: string }[]).map((f) => [f.id, f.nombre]));

const porRadicado = new Map<string, { caso: number; entidad: string }[]>();
const porCarpeta = new Map<string, number>(), nombresCarpeta = new Map<string, number[]>();
const vincular = db.prepare('INSERT OR IGNORE INTO caso_correos VALUES (?,?)');
const existeCorreo = new Set(correos.map((c) => c.id));
for (const p of d.procesos) {
  const { asunto, radicados } = separarAsunto(p.proceso);
  const caso = Number(db.prepare(`INSERT INTO casos (entidad_id, asunto, asunto_original, radicados, estado, prioridad, ultima_actuacion, siguiente_paso, observacion, carpeta_url, creado_en)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id('entidades', p.entidad), asunto, p.proceso, radicados.join(', '), p.estado, p.prioridad, p.fecha, p.paso ?? '', p.observacion ?? '', p.carpeta ?? null, ahora).lastInsertRowid);
  for (const t of temasDelCaso(p.tema, p.proceso)) db.prepare('INSERT OR IGNORE INTO caso_temas VALUES (?,?)').run(caso, id('temas', t));
  for (const r of radicadosDe(p.proceso)) porRadicado.set(r, [...(porRadicado.get(r) ?? []), { caso, entidad: p.entidad }]);
  if (p.correo && existeCorreo.has(p.correo)) vincular.run(caso, p.correo);
  const carpeta = p.carpeta?.split('/').pop();
  if (carpeta) porCarpeta.set(carpeta, caso);
}

// Un correo se une a un caso solo si el radicado lo identifica sin duda.
for (const c of correos) {
  const encontrados = [...radicadosDe(`${c.asunto ?? ''} ${c.radicados ?? ''}`)].flatMap((r) => {
    const l = porRadicado.get(r) ?? [];
    return l.length <= 1 ? l : l.filter((x) => x.entidad === entidadCorreo.get(c.id));
  });
  for (const x of new Set(encontrados.map((e) => e.caso))) vincular.run(x, c.id);
}

// Archivos del Drive: se sube por las carpetas hasta llegar a la carpeta de un caso.
const carpetas = new Map<string, Archivo[]>();
for (const a of d.drive) if (a.tipo.startsWith('Carpeta')) carpetas.set(a.nombre, [...(carpetas.get(a.nombre) ?? []), a]);
for (const a of d.drive) {
  const c = porCarpeta.get(a.id);
  if (c) nombresCarpeta.set(a.nombre, [...(nombresCarpeta.get(a.nombre) ?? []), c]);
}
const casoDe = (a: Archivo, saltos = 0): number | null => {
  if (porCarpeta.has(a.id)) return porCarpeta.get(a.id)!;
  if (!a.carpeta || saltos > 12) return null;
  const directos = nombresCarpeta.get(a.carpeta), padres = carpetas.get(a.carpeta);
  // Si dos carpetas se llaman igual no se adivina: queda «sin caso» para que un admin lo vincule.
  if (padres && padres.length > 1) return null;
  if (directos?.length === 1) return directos[0]!;
  return padres?.length === 1 ? casoDe(padres[0]!, saltos + 1) : null;
};
for (const a of d.drive) db.prepare('INSERT INTO documentos VALUES (?,?,?,?,?,?)').run(a.id, a.nombre, a.tipo.startsWith('Carpeta') ? 'Carpeta' : a.tipo, a.carpeta ?? null, a.modificado, casoDe(a));

const clave = claveTemporal();
db.prepare("INSERT INTO usuarios (nombre, usuario, clave, rol, creado_en) VALUES (?,?,?,'admin',?)").run(nombre, usuario, cifrarClave(clave), ahora);
writeFileSync(archivoClave, `CRM de Veedurías: primera entrada\nUsuario: ${usuario}\nContraseña temporal: ${clave}\n(Al entrar te pide cambiarla.)\n`, { mode: 0o600 });
db.exec('COMMIT');

const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
console.log({
  casos: n('SELECT count(*) n FROM casos'), casos_con_radicado: n("SELECT count(*) n FROM casos WHERE radicados <> ''"), casos_con_carpeta: n('SELECT count(*) n FROM casos WHERE carpeta_url IS NOT NULL'),
  entidades: n('SELECT count(*) n FROM entidades'), correos: n('SELECT count(*) n FROM correos'), correos_descartados: d.correos.length - correos.length,
  correos_en_casos: n('SELECT count(DISTINCT correo_id) n FROM caso_correos'), documentos: n('SELECT count(*) n FROM documentos'), documentos_en_casos: n('SELECT count(*) n FROM documentos WHERE caso_id IS NOT NULL'),
});
db.close();
