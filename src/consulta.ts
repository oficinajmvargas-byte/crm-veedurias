// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Versión de solo consulta: una página sin servidor. Los casos llegan cifrados en datos.bin y se abren en el navegador con la contraseña.
import { alerta, diasHabiles, hoyBogota } from '../servidor/dias.ts';
import type { Caso, Catalogo } from './api.ts';

export const CONSULTA = import.meta.env?.MODE === 'consulta';
export type Paquete = { fecha: string; catalogo: Catalogo; casos: Caso[]; detalles: Record<string, Caso>; metricas: unknown };
export const VUELTAS = 600_000;
export const normal = (c: string) => c.toLowerCase().replace(/[^a-z0-9]/g, '');
type Bytes = Uint8Array<ArrayBuffer>;

export async function llaveDe(clave: string, sal: Bytes): Promise<Bytes> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(normal(clave)), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: VUELTAS }, base, 256));
}
const pasar = async (b: Bytes, t: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(t)).arrayBuffer());
/** Formato: 16 bytes de sal, 12 de inicio y el paquete comprimido y cifrado con AES-GCM. */
export async function cerrar(p: Paquete, clave: string): Promise<Bytes> {
  const sal = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await crypto.subtle.importKey('raw', await llaveDe(clave, sal), 'AES-GCM', false, ['encrypt']);
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, await pasar(new TextEncoder().encode(JSON.stringify(p)), new CompressionStream('gzip')));
  return new Uint8Array([...sal, ...iv, ...new Uint8Array(c)]);
}
export async function abrir(b: Bytes, llave: Bytes): Promise<Paquete> {
  const k = await crypto.subtle.importKey('raw', llave, 'AES-GCM', false, ['decrypt']);
  const c = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, k, b.slice(28));
  return JSON.parse(new TextDecoder().decode(await pasar(new Uint8Array(c), new DecompressionStream('gzip')))) as Paquete;
}

let datos: Paquete | null = null;
export const fechaDatos = () => datos?.fecha ?? '';
const GUARDADA = 'consulta-llave';
const alDia = (c: Caso): Caso => { const dias = diasHabiles(c.ultima_actuacion, hoyBogota()); return { ...c, dias, alerta: alerta(c.estado, dias, c.plazo) }; };
const traer = async (): Promise<Bytes> => {
  const r = await fetch(`${import.meta.env.BASE_URL}datos.bin`, { cache: 'no-cache' });
  if (!r.ok) throw new Error('No se pudieron traer los datos. Revisa tu internet.');
  return new Uint8Array(await r.arrayBuffer());
};
/** Responde lo mismo que el servidor, pero solo lecturas. `null`: falta la contraseña. */
export async function leer(ruta: string, metodo: string, cuerpo: unknown): Promise<unknown> {
  if (ruta === '/entrar') {
    const b = await traer(), k = await llaveDe(String((cuerpo as { clave?: unknown }).clave ?? ''), b.slice(0, 16));
    try { datos = await abrir(b, k); } catch { throw new Error('La contraseña no es correcta.'); }
    try { sessionStorage.setItem(GUARDADA, btoa(String.fromCharCode(...k))); } catch { /* sin guardar */ }
    return { ok: true };
  }
  if (ruta === '/salir') { datos = null; try { sessionStorage.removeItem(GUARDADA); } catch { /* sin guardar */ } return { ok: true }; }
  if (!datos) {
    let g: string | null = null; try { g = sessionStorage.getItem(GUARDADA); } catch { /* sin guardar */ }
    if (!g) return null;
    const b = await traer();
    try { datos = await abrir(b, Uint8Array.from(atob(g), (x) => x.charCodeAt(0))); } catch { return null; }
  }
  if (metodo !== 'GET') throw new Error('Esta versión es solo para consultar.');
  if (ruta === '/yo') return { id: 0, nombre: 'Consulta', usuario: '', rol: 'admin', debe_cambiar: 0, temas: [] };
  if (ruta === '/catalogo') return datos.catalogo;
  if (ruta === '/casos') return datos.casos.map(alDia);
  if (ruta === '/metricas') return datos.metricas;
  const c = datos.detalles[/^\/casos\/(\d+)$/.exec(ruta)?.[1] ?? ''];
  if (!c) throw new Error('Ese caso no existe.');
  return alDia(c);
}
