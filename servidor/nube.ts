// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// El CRM en internet. La base SQL se guarda completa en un almacén con número de versión: cada solicitud trabaja sobre la
// última versión y solo guarda si nadie la cambió mientras tanto; si alguien la cambió, se repite sobre la nueva. Así no se pierde ningún cambio.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { atender, type Respuesta, type Solicitud } from './api.ts';
import { conAdmins, enviarCorreo } from './correo.ts';
import { enBloque, sincronizar, type Conexiones } from './fuentes.ts';
import { avisosPara, marcarEnviado, pendientes } from './recordatorios.ts';
import { revisarExistentes } from './unir.ts';

export type Almacen = {
  version: () => Promise<number>;
  leer: () => Promise<{ version: number; datos: Uint8Array }>;
  /** Guarda como `antes + 1` solo si la versión sigue siendo `antes`. */
  guardar: (antes: number, datos: Uint8Array) => Promise<boolean>;
};
export type Extras = { conexiones: Conexiones; clave_avisos?: string; push?: (datos: string, mensaje: string) => Promise<unknown>; correo?: typeof enviarCorreo };

const comprimir = promisify(gzip), abrirZip = promisify(gunzip);
export const empacar = (b: Uint8Array) => comprimir(b);

export function crearNube(almacen: Almacen, extras: Extras, esquema: string) {
  const carpeta = mkdtempSync(join(tmpdir(), 'crm-')), archivo = join(carpeta, 'crm.sqlite');
  let db: DatabaseSync | null = null, version = -1, fila: Promise<unknown> = Promise.resolve();
  const soltar = () => { try { db?.close(); } catch { /* ya estaba cerrada */ } db = null; version = -1; };
  const alDia = async (): Promise<DatabaseSync> => {
    if (db && (await almacen.version()) === version) return db;
    soltar();
    const r = await almacen.leer();
    rmSync(`${archivo}-journal`, { force: true });
    writeFileSync(archivo, await abrirZip(r.datos), { mode: 0o600 });
    db = new DatabaseSync(archivo);
    db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = DELETE;');
    db.exec(esquema);
    version = r.version;
    return db;
  };
  const cambios = (d: DatabaseSync) => (d.prepare('SELECT total_changes() n').get() as { n: number }).n;

  /** Una a la vez en esta copia del servidor; entre copias distintas decide la versión. `f` puede repetirse: no debe enviar nada. */
  function conBase<T>(f: (db: DatabaseSync) => T | Promise<T>): Promise<T> {
    const turno = fila.then(async () => {
      for (let i = 0; i < 8; i++) {
        const d = await alDia(), antes = cambios(d);
        try {
          const r = await f(d);
          if (cambios(d) === antes) return r;
          if (await almacen.guardar(version, await comprimir(readFileSync(archivo)))) { version++; return r; }
        } catch (e) { soltar(); throw e; }
        soltar();
        await new Promise((s) => setTimeout(s, 30 + Math.random() * 120));
      }
      throw new Error('Hay muchas personas guardando al mismo tiempo.');
    });
    fila = turno.catch(() => undefined);
    return turno;
  }

  const { conexiones: con } = extras, mandar = extras.correo ?? enviarCorreo;
  const correoListo = Boolean(con.correo?.usuario && con.correo.clave);

  async function ejecutar(s: Solicitud): Promise<Respuesta> {
    const { tarea, ...r } = await conBase((d) => atender(d, s));
    if (s.ruta === '/catalogo' && r.estado === 200) return { ...r, datos: { ...(r.datos as object), correo_listo: correoListo, usuarios_sin_codigo: Boolean(con.usuarios_sin_codigo), avisos_mac: false, clave_avisos: extras.clave_avisos } };
    if (tarea?.tipo === 'recordatorio') {
      try { await mandar(con.correo, tarea.envio.asunto, tarea.envio.texto, conAdmins(con.correo, tarea.envio.para)); }
      catch (e) { return { estado: 502, datos: { error: `No salió el recordatorio. ${e instanceof Error ? e.message : ''}` } }; }
      await conBase((d) => marcarEnviado(d, tarea.envio, tarea.usuario));
    }
    if (tarea?.tipo === 'sincronizar') return { ...r, datos: await conBase(async (d) => ({ ...enBloque(d, () => revisarExistentes(d)), fuentes: await sincronizar(d, con) })) };
    // Con «usuarios_sin_codigo» basta con que lo cree un admin: se confirma de una vez y se entrega la contraseña temporal.
    if (tarea?.tipo === 'correo' && con.usuarios_sin_codigo) return conBase((d) => atender(d, { metodo: 'POST', ruta: '/usuarios/confirmar', cuerpo: { pendiente: tarea.pendiente, codigo: tarea.codigo }, token: s.token }));
    if (tarea?.tipo === 'correo') {
      try { await mandar(con.correo, tarea.asunto, tarea.texto); }
      catch (e) {
        await conBase((d) => { d.prepare('DELETE FROM usuarios_por_confirmar WHERE id = ?').run(tarea.pendiente); });
        return { estado: 502, datos: { error: `No se creó el usuario porque no salió el correo de confirmación. ${e instanceof Error ? e.message : ''}` } };
      }
    }
    return r;
  }

  /** Lo de todos los días: traer lo nuevo, enviar recordatorios y mandar avisos. Si una parte falla, las otras siguen. */
  async function diario(): Promise<Record<string, string>> {
    const salida: Record<string, string> = {};
    const parte = async (nombre: string, f: () => Promise<string>) => { try { salida[nombre] = await f(); } catch (e) { salida[nombre] = 'falló'; console.error(nombre, e instanceof Error ? e.message : e); } };
    await parte('fuentes', async () => { await conBase((d) => sincronizar(d, con)); return 'listo'; });
    if (correoListo) await parte('recordatorios', async () => {
      const l = await conBase((d) => pendientes(d));
      for (const p of l) { await mandar(con.correo, p.asunto, p.texto, conAdmins(con.correo, p.para)); await conBase((d) => marcarEnviado(d, p, null)); }
      return String(l.length);
    });
    const push = extras.push;
    if (push) await parte('avisos', async () => {
      const l = await conBase((d) => (d.prepare('SELECT DISTINCT u.id, u.rol FROM suscripciones s JOIN usuarios u ON u.id = s.usuario_id WHERE u.activo = 1').all() as { id: number; rol: string }[])
        .flatMap((p) => { const avisos = avisosPara(d, p), a = d.prepare('SELECT endpoint, datos FROM suscripciones WHERE usuario_id = ?').all(p.id) as { endpoint: string; datos: string }[]; return a.flatMap((x) => avisos.map((v) => ({ ...x, aviso: v }))); }));
      const muertos = new Set<string>();
      for (const x of l) try { await push(x.datos, JSON.stringify(x.aviso)); } catch (e) { if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) muertos.add(x.endpoint); }
      if (muertos.size) await conBase((d) => { for (const m of muertos) d.prepare('DELETE FROM suscripciones WHERE endpoint = ?').run(m); });
      return String(l.length);
    });
    return salida;
  }
  return { ejecutar, diario, conBase, cerrar: () => { soltar(); rmSync(carpeta, { recursive: true, force: true }); } };
}
