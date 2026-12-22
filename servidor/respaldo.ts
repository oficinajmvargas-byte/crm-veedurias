// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Copia diaria de los datos, en SQL, a una carpeta de un repositorio PRIVADO. En el computador no queda ninguna copia.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { hoyBogota } from './dias.ts';

export type ConfigRespaldo = { repo: string; rama: string; carpeta: string; llave?: string; conocidos?: string };
// Lo que no se copia: sesiones, códigos y navegadores. Las contraseñas tampoco: al restaurar se crean nuevas.
const VACIAS = new Set(['sesiones', 'intentos', 'usuarios_por_confirmar', 'suscripciones', 'avisados', 'avisados_persona']);
export const SIN_CLAVE = `00:${'0'.repeat(64)}`;

export function volcar(db: DatabaseSync): string {
  const filas = (sql: string) => db.prepare(sql).all() as Record<string, string>[];
  const objetos = filas("SELECT type tipo, name nombre, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type = 'table' DESC, name");
  const l = ['PRAGMA foreign_keys=OFF;', 'BEGIN;'];
  for (const o of objetos) {
    l.push(`${o.sql};`);
    if (o.tipo !== 'table' || VACIAS.has(o.nombre!)) continue;
    const cols = filas(`SELECT name FROM pragma_table_info('${o.nombre}')`).map((c) => (o.nombre === 'usuarios' && c.name === 'clave' ? `'''${SIN_CLAVE}'''` : `quote("${c.name}")`));
    for (const f of filas(`SELECT ${cols.join(" || ',' || ")} v FROM "${o.nombre}" ORDER BY 1`)) l.push(`INSERT INTO "${o.nombre}" VALUES(${f.v});`);
  }
  return `${[...l, 'COMMIT;'].join('\n')}\n`;
}

/** Nunca se guardan datos en un repositorio que cualquiera pueda abrir. */
export async function esPublico(repo: string, traer: typeof fetch = fetch): Promise<boolean> {
  const m = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(repo);
  if (!m) return false;
  const r = await traer(`https://github.com/${m[1]}`, { method: 'HEAD', signal: AbortSignal.timeout(20_000) });
  if (r.status === 404) return false;
  if (r.ok) return true;
  throw new Error(`No se pudo comprobar que el repositorio sea privado (${r.status}).`);
}

const correr = promisify(execFile);
export async function subirCopia(c: ConfigRespaldo, sql: string, dia: string): Promise<boolean> {
  const carpeta = mkdtempSync(join(tmpdir(), 'crm-copia-'));
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(c.llave ? { GIT_SSH_COMMAND: `/usr/bin/ssh -i "${c.llave}" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o 'UserKnownHostsFile="${c.conocidos}"'` } : {}) };
  const git = async (...a: string[]) => (await correr('/usr/bin/git', ['-C', carpeta, ...a], { env, timeout: 180_000 })).stdout;
  try {
    // Solo se baja la carpeta de la copia, no todo el repositorio.
    await git('clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', '--branch', c.rama, '--', c.repo, '.');
    await git('sparse-checkout', 'set', '--no-cone', `/${c.carpeta}/`);
    await git('checkout', '-q', c.rama);
    mkdirSync(join(carpeta, c.carpeta), { recursive: true });
    writeFileSync(join(carpeta, c.carpeta, 'crm.sql'), sql);
    await git('add', '-f', '--', `${c.carpeta}/crm.sql`);
    if (!(await git('status', '--porcelain', '--', c.carpeta)).trim()) return false;
    await git('-c', 'user.name=CRM de Veedurías', '-c', 'user.email=respaldo@crm-veedurias.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `Copia de los datos del CRM: ${dia}`);
    await git('push', '-q', 'origin', `HEAD:${c.rama}`);
    return true;
  } finally { rmSync(carpeta, { recursive: true, force: true }); }
}

/** Una vez al día. Si falla, vuelve a intentar en la siguiente revisión. */
export async function respaldar(db: DatabaseSync, c: ConfigRespaldo | undefined, ahora = new Date()): Promise<void> {
  if (!c?.repo) return;
  const dia = hoyBogota(ahora), f = db.prepare("SELECT cuando, ok FROM fuentes WHERE nombre = 'respaldo'").get() as { cuando: string; ok: number } | undefined;
  if (f?.ok && hoyBogota(new Date(f.cuando)) === dia) return;
  // La fecha de la última copia se deja por fuera para no crear una versión nueva cuando nada cambió.
  const sql = volcar(db).split('\n').filter((x) => !x.startsWith('INSERT INTO "fuentes"')).join('\n');
  let ok = 1, resultado = '';
  try {
    if (await esPublico(c.repo)) throw new Error('El repositorio de la copia es público.');
    resultado = (await subirCopia(c, sql, dia)) ? 'Copia guardada.' : 'Sin cambios desde la última copia.';
  }
  catch (e) { ok = 0; resultado = 'No se pudo guardar la copia.'; console.error('Copia:', e instanceof Error ? e.message : e); }
  db.prepare('INSERT OR REPLACE INTO fuentes VALUES (?,?,?,?)').run('respaldo', ahora.toISOString(), ok, resultado);
}
