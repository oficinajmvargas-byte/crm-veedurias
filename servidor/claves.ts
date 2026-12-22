// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const huella = (t: string) => createHash('sha256').update(t).digest('hex');
export const nuevoToken = () => randomBytes(32).toString('base64url');
export const claveTemporal = () => randomBytes(9).toString('base64url');
export function cifrarClave(clave: string): string {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${scryptSync(clave, sal, 32).toString('hex')}`;
}
export function claveCorrecta(clave: string, guardada: string): boolean {
  const [sal, hash] = guardada.split(':');
  return timingSafeEqual(scryptSync(clave, Buffer.from(sal!, 'hex'), 32), Buffer.from(hash!, 'hex'));
}
