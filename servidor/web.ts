// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Convierte una solicitud web en una del CRM y al revés. La usa el servidor local.
import type { Respuesta, Solicitud } from './api.ts';

const NOMBRE = 'crm_sesion';
const json = (datos: unknown, estado: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(datos), { status: estado, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });

export async function responder(req: Request, ejecutar: (s: Solicitud) => Promise<Respuesta>): Promise<Response> {
  const url = new URL(req.url);
  let cuerpo: Record<string, unknown> = {};
  if (req.method !== 'GET') {
    // Defensa contra solicitudes enviadas desde otras páginas.
    const origen = req.headers.get('origin');
    if (!req.headers.get('content-type')?.startsWith('application/json') || (origen && new URL(origen).host !== (req.headers.get('host') ?? url.host))) return json({ error: 'Solicitud no permitida.' }, 403);
    try {
      const t = await req.text();
      const v: unknown = t.length < 50_000 ? JSON.parse(t || '{}') : null;
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
      cuerpo = v as Record<string, unknown>;
    } catch { return json({ error: 'Solicitud inválida.' }, 400); }
  }
  const token = /(?:^|;\s*)crm_sesion=([\w-]+)/.exec(req.headers.get('cookie') ?? '')?.[1] ?? null;
  const r = await ejecutar({ metodo: req.method, ruta: url.pathname.replace(/^\/api/, ''), cuerpo, token });
  const segura = url.protocol === 'https:' ? '; Secure' : '';
  return json(r.datos, r.estado, r.token === undefined ? {} : {
    'set-cookie': `${NOMBRE}=${r.token ?? ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${r.token ? 43_200 : 0}${segura}` });
}
