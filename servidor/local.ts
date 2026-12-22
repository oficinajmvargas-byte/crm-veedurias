// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Servidor para usar el CRM en un solo computador: npm run dev
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { atender, type Respuesta, type Solicitud } from './api.ts';
import { abrirBase } from './base.ts';
import { conAdmins, enviarCorreo } from './correo.ts';
import { enBloque, leerConexiones, sincronizar } from './fuentes.ts';
import { clavesPush, enviadorPush, mandarPush } from './push.ts';
import { avisoMac } from './mac.ts';
import { avisosDelMac, marcarEnviado, pendientes } from './recordatorios.ts';
import { respaldar } from './respaldo.ts';
import { revisarExistentes } from './unir.ts';
import { responder } from './web.ts';

const raiz = join(import.meta.dirname, '..'), sitio = join(raiz, 'dist');
const archivo = process.env.CRM_BASE ?? join(raiz, '..', 'crm-veedurias-datos', 'crm.sqlite');
if (!existsSync(archivo)) throw new Error(`No encuentro la base ${archivo}. Corre primero la importación (ver README).`);
// Al abrir se crean las tablas nuevas que falten; las que existen no se tocan.
const db = abrirBase(archivo, join(raiz, 'sql', 'esquema.sql'));
// Direcciones y claves de la app, el Drive y el correo: archivo privado junto a la base, fuera del repositorio.
const conexiones = () => leerConexiones(process.env.CRM_CONEXIONES ?? join(dirname(archivo), 'conexiones.json'));
const llaves = clavesPush(join(dirname(archivo), 'claves-avisos.json'));
// En internet: CRM_URL=https://… (activa la sesión segura) y CRM_ESCUCHAR=0.0.0.0 para que el alojamiento lo pueda publicar.
const sitioWeb = process.env.CRM_URL ?? '', escuchar = process.env.CRM_ESCUCHAR ?? '127.0.0.1';
if (escuchar !== '127.0.0.1' && !sitioWeb.startsWith('https://')) throw new Error('Para publicarlo falta CRM_URL con https.');
const puerto = Number(process.env.PORT ?? 8790);
const TIPOS: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff' };

async function ejecutar(s: Solicitud): Promise<Respuesta> {
  const { tarea, ...r } = atender(db, s);
  if (s.ruta === '/catalogo' && r.estado === 200) { const { correo: k, avisos_mac } = conexiones(); return { ...r, datos: { ...(r.datos as object), correo_listo: Boolean(k?.usuario && k.clave), avisos_mac: Boolean(avisos_mac), clave_avisos: llaves.publicKey } }; }
  if (tarea?.tipo === 'recordatorio') {
    try { const k = conexiones().correo; await enviarCorreo(k, tarea.envio.asunto, tarea.envio.texto, conAdmins(k, tarea.envio.para)); marcarEnviado(db, tarea.envio, tarea.usuario); }
    catch (e) { return { estado: 502, datos: { error: `No salió el recordatorio. ${e instanceof Error ? e.message : ''}` } }; }
  }
  if (tarea?.tipo === 'sincronizar') return { ...r, datos: { ...enBloque(db, () => revisarExistentes(db)), fuentes: await sincronizar(db, conexiones()) } };
  if (tarea?.tipo === 'correo') {
    try { await enviarCorreo(conexiones().correo, tarea.asunto, tarea.texto); }
    catch (e) {
      db.prepare('DELETE FROM usuarios_por_confirmar WHERE id = ?').run(tarea.pendiente);
      return { estado: 502, datos: { error: `No se creó el usuario porque no salió el correo de confirmación. ${e instanceof Error ? e.message : ''}` } };
    }
  }
  return r;
}
// Revisión automática: la app cada 15 minutos y el Drive cada hora, mientras este servidor esté encendido.
if (!process.env.CRM_SIN_REVISION) {
  const revisar = (cuales: ('app' | 'drive')[]) => void sincronizar(db, conexiones(), cuales).catch((e) => console.error(e));
  setTimeout(() => revisar(['app', 'drive']), 5_000);
  setInterval(() => revisar(['app']), 15 * 60_000);
  let enviando = false;
  const recordar = async () => {
    const correo = conexiones().correo;
    if (enviando || !correo?.usuario || !correo.clave) return;
    enviando = true;
    try { for (const p of pendientes(db)) { await enviarCorreo(correo, p.asunto, p.texto, conAdmins(correo, p.para)); marcarEnviado(db, p, null); } }
    catch (e) { console.error('Recordatorios:', e instanceof Error ? e.message : e); } finally { enviando = false; }
  };
  const avisar = async () => {
    if (!conexiones().avisos_mac) return;
    for (const a of avisosDelMac(db)) await avisoMac(a.titulo, a.cuerpo).catch((e) => console.error('Aviso del Mac:', e));
  };
  const push = enviadorPush(llaves, sitioWeb || 'mailto:no-responder@example.com');
  let mandando = false;
  const empujar = async () => { if (mandando) return; mandando = true; try { await mandarPush(db, push); } catch (e) { console.error('Avisos:', e); } finally { mandando = false; } };
  let copiando = false;
  const copiar = async () => { if (copiando) return; copiando = true; try { await respaldar(db, conexiones().respaldo); } catch (e) { console.error('Copia:', e); } finally { copiando = false; } };
  setTimeout(() => void copiar(), 20_000);
  setInterval(() => void copiar(), 30 * 60_000);
  setTimeout(() => void empujar(), 12_000);
  setInterval(() => void empujar(), 5 * 60_000);
  setTimeout(() => void avisar(), 10_000);
  setInterval(() => void avisar(), 5 * 60_000);
  setTimeout(() => void recordar(), 10_000);
  setInterval(() => void recordar(), 10 * 60_000);
  setInterval(() => revisar(['drive']), 60 * 60_000 + 7_000);
}

const MAX_CUERPO = 5_000_000;
async function servir(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', `${sitioWeb ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    const partes: Buffer[] = [];
    let total = 0;
    for await (const p of req) {
      total += (p as Buffer).length;
      if (total > MAX_CUERPO) { res.writeHead(413, { connection: 'close' }).end(); return; }
      partes.push(p as Buffer);
    }
    const r = await responder(new Request(url, { method: req.method ?? 'GET', headers: req.headers as Record<string, string>,
      ...(partes.length ? { body: Buffer.concat(partes) } : {}) }), ejecutar);
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
    return;
  }
  const f = join(sitio, normalize(decodeURIComponent(url.pathname)));
  const elegido = f.startsWith(sitio) && extname(f) && existsSync(f) ? f : join(sitio, 'index.html');
  res.writeHead(200, { 'content-type': TIPOS[extname(elegido)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' }).end(readFileSync(elegido));
}
// Una dirección mal escrita o una conexión cortada no debe tumbar el CRM.
createServer((req, res) => void servir(req, res).catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); })).listen(puerto, escuchar, () => console.log(`CRM en http://localhost:${puerto}`));
