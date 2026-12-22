// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Trae lo nuevo de la app y del Drive. Las direcciones y la clave del Drive van en un archivo privado, fuera del repositorio.
import { existsSync, readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type { ConfigCorreo } from './correo.ts';
import type { ConfigRespaldo } from './respaldo.ts';
import { recibirDrive, recibirReportes, type ArchivoDrive, type ReporteApp } from './unir.ts';

export type Conexiones = { app?: string; drive?: { url: string; clave: string }; correo?: ConfigCorreo; avisos_mac?: boolean; usuarios_sin_codigo?: boolean; respaldo?: ConfigRespaldo };
export const leerConexiones = (archivo: string): Conexiones => (existsSync(archivo) ? (JSON.parse(readFileSync(archivo, 'utf8')) as Conexiones) : {});

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
export function limpiarReportes(v: unknown): ReporteApp[] {
  if (!Array.isArray(v)) throw new Error('La app respondió algo inesperado.');
  return v.flatMap((x: Record<string, unknown>) => {
    const r = { id: texto(x.id, 60), tipo: texto(x.tipo, 40), descripcion: texto(x.descripcion, 3000), lat: Number(x.lat), lon: Number(x.lng), direccion: texto(x.direccion, 200) || null, creado: texto(x.creado, 40) };
    return r.id && Number.isFinite(r.lat) && Number.isFinite(r.lon) && !Number.isNaN(Date.parse(r.creado)) ? [r] : [];
  });
}
export function limpiarArchivos(v: unknown): ArchivoDrive[] {
  const l = (v as { archivos?: unknown })?.archivos;
  if (!Array.isArray(l)) throw new Error(texto((v as { error?: unknown })?.error, 200) || 'El Drive respondió algo inesperado.');
  return l.flatMap((x: Record<string, unknown>) => (texto(x.id, 100) && texto(x.nombre, 400) ? [{ id: texto(x.id, 100), nombre: texto(x.nombre, 400), tipo: texto(x.tipo, 60) || 'Archivo', modificado: texto(x.modificado, 10),
    padres: Array.isArray(x.padres) ? x.padres.slice(0, 15).map((p: Record<string, unknown>) => ({ id: texto(p.id, 100), nombre: texto(p.nombre, 400) })) : [] }] : []));
}

async function traer(url: string, opciones: RequestInit = {}): Promise<unknown> {
  const r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(330_000) });
  if (!r.ok) throw new Error(`Respondió con el código ${r.status}.`);
  try { return await r.json(); } catch { throw new Error('No respondió con datos. Revisa que la conexión siga autorizada.'); }
}

let ocupado = false;
/** Una sola revisión a la vez. Si una fuente falla, la otra sigue y el error queda a la vista. */
export async function sincronizar(db: DatabaseSync, con: Conexiones, cuales: ('app' | 'drive')[] = ['app', 'drive']): Promise<Record<string, string>> {
  if (ocupado) return { aviso: 'Ya hay una revisión en curso.' };
  ocupado = true;
  const salida: Record<string, string> = {};
  try {
    for (const nombre of cuales) {
      let ok = 1, resultado = '';
      try {
        if (nombre === 'app' && con.app) {
          const l = limpiarReportes(await traer(con.app));
          const r = enBloque(db, () => recibirReportes(db, l));
          resultado = `${l.length} publicados, ${r.nuevos} nuevos: ${r.casos} casos creados, ${r.unidos} unidos a un caso, ${r.sugeridos} posibles repetidos.`;
        } else if (nombre === 'drive' && con.drive) {
          // La clave va en el cuerpo, no en la dirección, para que no quede en historiales.
          const l = limpiarArchivos(await traer(con.drive.url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ clave: con.drive.clave }) }));
          const r = enBloque(db, () => recibirDrive(db, l));
          resultado = `${l.length} archivos, ${r.nuevos} nuevos: ${r.unidos} unidos a un caso, ${r.sugeridos} por confirmar, ${r.sin_caso} sin caso.`;
        } else continue;
      } catch (e) { ok = 0; resultado = e instanceof Error ? e.message : 'Algo falló.'; }
      db.prepare('INSERT OR REPLACE INTO fuentes VALUES (?,?,?,?)').run(nombre, new Date().toISOString(), ok, resultado);
      salida[nombre] = resultado;
    }
  } finally { ocupado = false; }
  return salida;
}
export function enBloque<T>(db: DatabaseSync, f: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
