// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Entrada del CRM en Vercel. Las conexiones y claves llegan como variables privadas del proyecto, nunca en el código.
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import esquema from '../sql/esquema.sql?raw';
import { abrir } from './adentro.ts';
import { almacenNeon } from './almacen.ts';
import { esLaOficina, recibir, type ConfigEntrada } from './entrada.ts';
import type { Conexiones } from './fuentes.ts';
import { crearNube } from './nube.ts';
import { enviadorPush } from './push.ts';
import { responder } from './web.ts';

const json = (v: string | undefined) => (v ? JSON.parse(v) : undefined);
const almacen = almacenNeon(process.env.DATABASE_URL!), llaves = json(process.env.CRM_AVISOS) as { publicKey: string; privateKey: string } | undefined;
const nube = crearNube(almacen, { conexiones: (json(process.env.CRM_CONEXIONES) ?? {}) as Conexiones, clave_avisos: llaves?.publicKey,
  push: llaves && enviadorPush(llaves, `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`) }, esquema);
const autorizado = (v = '') => { const b = Buffer.from(`Bearer ${process.env.CRON_SECRET}`), a = Buffer.from(v); return Boolean(process.env.CRON_SECRET) && a.length === b.length && timingSafeEqual(a, b); };
const entrada = json(process.env.CRM_ENTRADA) as ConfigEntrada | undefined;
const MAX_CUERPO = 1_000_000, MAX_ENTRADA = 4_400_000;

export default async function servir(req: IncomingMessage, res: ServerResponse) {
  try {
    const url = new URL(req.url ?? '/', `https://${req.headers.host}`), ruta = url.searchParams.get('ruta') ?? url.pathname.replace(/^\/api\/?/, '');
    if (ruta === 'diario') {
      if (!autorizado(req.headers.authorization)) { res.writeHead(401).end(); return; }
      await almacen.copiar();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(await nube.diario()));
      return;
    }
    if (ruta === 'entrada' && !(req.method === 'POST' && await esLaOficina(req.headers.authorization ?? '', entrada))) { res.writeHead(401).end(); return; }
    const partes: Buffer[] = [];
    let total = 0;
    for await (const p of req) { total += (p as Buffer).length; if (total > (ruta === 'entrada' ? MAX_ENTRADA : MAX_CUERPO)) { res.writeHead(413).end(); return; } partes.push(p as Buffer); }
    if (ruta === 'entrada') {
      const d = JSON.parse(Buffer.concat(partes).toString('utf8')) as Record<string, unknown>;
      if (d.adentro) d.adentro = await abrir(d.adentro);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(await nube.conBase((db) => recibir(db, d, entrada!.correo))));
      return;
    }
    const r = await responder(new Request(new URL(`/api/${ruta}`, url), { method: req.method ?? 'GET', headers: req.headers as Record<string, string>, ...(partes.length ? { body: Buffer.concat(partes) } : {}) }), nube.ejecutar);
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'El CRM no pudo responder. Intenta de nuevo en un momento.' }));
  }
}
