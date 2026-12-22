// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Avisos a cualquier computador (Windows o Mac) que los haya activado, aunque la página esté cerrada.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { avisosPara } from './recordatorios.ts';

type Claves = { publicKey: string; privateKey: string };
/** Las claves se crean una sola vez y quedan junto a la base, fuera del repositorio. Si se borran, cada persona debe activar los avisos otra vez. */
export function clavesPush(archivo: string): Claves {
  if (!existsSync(archivo)) writeFileSync(archivo, JSON.stringify(generateVAPIDKeys()), { mode: 0o600 });
  return JSON.parse(readFileSync(archivo, 'utf8')) as Claves;
}
type Enviar = (datos: string, mensaje: string) => Promise<unknown>;
export const enviadorPush = (k: Claves, sitio: string): Enviar => (datos, mensaje) =>
  sendNotification(JSON.parse(datos), mensaje, { vapidDetails: { subject: sitio, ...k }, TTL: 12 * 3600, urgency: 'high', timeout: 15_000 });

export async function mandarPush(db: DatabaseSync, enviar: Enviar, ahora = new Date()) {
  const personas = db.prepare('SELECT DISTINCT u.id, u.rol FROM suscripciones s JOIN usuarios u ON u.id = s.usuario_id WHERE u.activo = 1').all() as { id: number; rol: string }[];
  for (const p of personas) for (const a of avisosPara(db, p, ahora)) {
    for (const s of db.prepare('SELECT endpoint, datos FROM suscripciones WHERE usuario_id = ?').all(p.id) as { endpoint: string; datos: string }[]) {
      try { await enviar(s.datos, JSON.stringify(a)); }
      catch (e) {
        const estado = (e as { statusCode?: number }).statusCode;
        if (estado === 404 || estado === 410) db.prepare('DELETE FROM suscripciones WHERE endpoint = ?').run(s.endpoint); // ese navegador ya no recibe avisos
        else console.error('Aviso no enviado:', estado ?? (e as Error).message);
      }
    }
  }
}
