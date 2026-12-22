// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Arma datos.bin (cifrado) para la versión de solo consulta. Uso: node importar/consulta.ts crm.sqlite clave.txt carpeta-de-salida
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { backup, DatabaseSync } from 'node:sqlite';
import { atender } from '../servidor/api.ts';
import { huella, nuevoToken } from '../servidor/claves.ts';
import { hoyBogota } from '../servidor/dias.ts';
import { cerrar, type Paquete } from '../src/consulta.ts';

const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const claveNueva = () => Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => LETRAS[randomInt(LETRAS.length)]).join('')).join('-');
/** Quita correos, celulares y cédulas de los textos. Los radicados no se tocan. */
export const limpiar = (t: string) => t.replace(/[\w.+-]+@[\w-]+\.[\w.-]*\w/g, '[correo]').replace(/(?<![\d-])3[0-2]\d[ .-]?\d{3}[ .-]?\d{4}(?![\d-])/g, '[celular]')
  .replace(/\b(c\.? ?c\.?|c[ée]dula)(\D{0,12})\d[\d.]{5,}\d/gi, '$1$2[número]');
const INTACTOS = new Set(['id', 'radicados', 'pista_radicado', 'carpeta_url', 'otro', 'fecha', 'cuando', 'modificado', 'creado', 'ultima_actuacion', 'seguimiento']);
export const limpiarTodo = (v: unknown, k = ''): unknown => typeof v === 'string' ? (INTACTOS.has(k) ? v : limpiar(v)) : Array.isArray(v) ? v.map((x) => limpiarTodo(x, k))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, limpiarTodo(b, a)])) : v;

/** `db` debe ser una copia: aquí se abre una sesión de admin para leer lo mismo que ve el CRM. */
export function armar(db: DatabaseSync): Paquete {
  const token = nuevoToken(), admin = db.prepare("SELECT id FROM usuarios WHERE rol = 'admin' AND activo = 1").get() as { id: number };
  db.prepare('UPDATE usuarios SET debe_cambiar = 0 WHERE id = ?').run(admin.id);
  db.prepare('INSERT INTO sesiones VALUES (?,?,?)').run(huella(token), admin.id, Date.now() + 3_600_000);
  const leer = (ruta: string) => { const r = atender(db, { metodo: 'GET', ruta, cuerpo: {}, token }); if (r.estado !== 200) throw new Error(`${ruta}: ${r.estado}`); return r.datos as any; };
  const sinCorreos = (c: any) => ({ ...c, seguimiento_correos: null });
  const detalles = Object.fromEntries((db.prepare('SELECT id FROM casos').all() as { id: number }[]).map(({ id }) => {
    const d = leer(`/casos/${id}`);
    return [id, { ...sinCorreos(d), editable: false, recordatorio: null, especialistas: [], lista_correos: d.lista_correos.map((m: any) => ({ id: m.id, fecha: m.fecha, tipo: m.tipo, asunto: m.asunto, remitente: null })),
      lista_reportes: d.lista_reportes.map((r: any) => ({ ...r, direccion: null })) }];
  }));
  return limpiarTodo({ fecha: hoyBogota(), catalogo: leer('/catalogo'), casos: leer('/casos').map(sinCorreos), detalles, metricas: leer('/metricas') }) as Paquete;
}
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const [base, archivoClave, salida] = process.argv.slice(2) as [string, string, string];
  if (!existsSync(archivoClave)) writeFileSync(archivoClave, `${claveNueva()}\n`, { mode: 0o600 });
  const tmp = mkdtempSync(join(tmpdir(), 'crm-consulta-'));
  try {
    const real = new DatabaseSync(base, { readOnly: true }); await backup(real, join(tmp, 'c.sqlite')); real.close();
    const db = new DatabaseSync(join(tmp, 'c.sqlite')), p = armar(db); db.close();
    const b = await cerrar(p, readFileSync(archivoClave, 'utf8'));
    writeFileSync(join(salida, 'datos.bin'), b);
    console.log(`${p.casos.length} casos, ${Object.keys(p.detalles).length} fichas, ${(b.length / 1e6).toFixed(2)} MB cifrados`);
  } finally { rmSync(tmp, { recursive: true }); }
}
