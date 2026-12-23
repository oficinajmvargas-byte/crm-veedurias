// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Puerta por donde el conector de Google (conectores/oficina.gs) entrega correos y archivos.
// No hay contraseña que guardar: Google firma quién llama y aquí se comprueba que sea la cuenta de la oficina, desde ese conector.
import { createPublicKey, verify, type JsonWebKeyInput } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { limpiarCorreos, recibirCorreos } from './correos.ts';
import { enBloque, limpiarArchivos } from './fuentes.ts';
import { ayudante, clave, LARGO_TEMA, organizar } from './organizar.ts';
import { recibirDrive } from './unir.ts';
import { type Adentro, POR_ABRIR, revisarAdentro } from './adentro.ts';

export type ConfigEntrada = { correo: string; aud: string };
type Llave = JsonWebKeyInput['key'] & { kid?: string };
let llaves: { hasta: number; lista: Llave[] } | null = null;
async function llavesDeGoogle(kid: string): Promise<Llave[]> {
  if (!llaves || llaves.hasta < Date.now() || !llaves.lista.some((k) => k.kid === kid)) {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error('Google no entregó sus llaves.');
    llaves = { hasta: Date.now() + 3_600_000, lista: ((await r.json()) as { keys: Llave[] }).keys };
  }
  return llaves.lista;
}
/** Verdadero solo si Google firmó el permiso, sigue vigente y es de la cuenta y el conector configurados. */
export async function esLaOficina(permiso: string, con: ConfigEntrada | undefined, traer = llavesDeGoogle): Promise<boolean> {
  if (!con?.correo || !con.aud) return false;
  const p = permiso.replace(/^Bearer /, '').split('.');
  if (p.length !== 3 || permiso.length > 5000) return false;
  try {
    const leer = (x: string) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8')) as Record<string, unknown>;
    const cabeza = leer(p[0]!), d = leer(p[1]!), ahora = Date.now() / 1000;
    if (cabeza.alg !== 'RS256' || typeof cabeza.kid !== 'string') return false;
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(String(d.iss)) || d.aud !== con.aud || d.email !== con.correo || d.email_verified !== true) return false;
    if (typeof d.exp !== 'number' || d.exp < ahora || typeof d.iat !== 'number' || d.iat > ahora + 300) return false;
    const llave = (await traer(cabeza.kid)).find((k) => k.kid === cabeza.kid);
    return Boolean(llave) && verify('RSA-SHA256', Buffer.from(`${p[0]}.${p[1]}`), createPublicKey({ key: llave!, format: 'jwk' }), Buffer.from(p[2]!, 'base64url'));
  } catch { return false; }
}

/** Lo que manda el conector: `ids` (¿cuáles faltan?), `correos`, `quitar` (ya no están en Gmail), `adentro` (texto y PDF de los que siguen sin caso), `organizar`, `archivos` o `error`. */
export function recibir(db: DatabaseSync, d: Record<string, unknown>, oficina: string): Record<string, unknown> {
  const anotarFuente = (nombre: string, ok: number, resultado: string) => db.prepare('INSERT OR REPLACE INTO fuentes VALUES (?,?,?,?)').run(nombre, new Date().toISOString(), ok, resultado);
  return enBloque(db, () => {
    if (Array.isArray(d.ids)) {
      const hay = db.prepare('SELECT 1 FROM correos WHERE id = ?');
      const { todas } = ayudante(db);
      return { faltan: d.ids.slice(0, 1000).filter((x) => typeof x === 'string' && !hay.get(x)),
        // Los que ya estaban pero nunca se revisaron por dentro, y los temas que el conector debe buscar en cada correo.
        releer: todas("SELECT id FROM correos m WHERE tipo <> 'Interno del equipo' AND NOT EXISTS (SELECT 1 FROM correo_pistas p WHERE p.correo_id = m.id) ORDER BY fecha DESC LIMIT 400").map((x) => x.id),
        abrir: todas(POR_ABRIR).map((x) => x.id),
        asuntos: [...new Set(todas('SELECT DISTINCT asunto FROM casos').map((x) => clave(x.asunto)))].filter((x) => x.length >= LARGO_TEMA) };
    }
    if (d.correos) {
      const l = limpiarCorreos(d.correos), r = recibirCorreos(db, l, oficina);
      return r;
    }
    if (d.adentro) return revisarAdentro(db, d.adentro as Adentro[]);
    if (Array.isArray(d.quitar)) { for (const x of d.quitar.slice(0, 400)) if (typeof x === 'string') db.prepare("INSERT OR IGNORE INTO correo_pistas SELECT id, 'leido', '0' FROM correos WHERE id = ?").run(x); return {}; }
    if (d.organizar) {
      const o = d.organizar as Record<string, unknown>, n = (x: unknown) => Number(x) || 0, r = organizar(db, oficina);
      anotarFuente('correo', 1, `${n(o.nuevos)} nuevos. ${r.unidos} se unieron a un caso y ${r.terminados} casos pasaron a «Respondida». ${n(o.ajenos)} no eran de veedurías y no se guardaron.`);
      return r;
    }
    if (d.archivos) {
      const l = limpiarArchivos(d), r = recibirDrive(db, l);
      anotarFuente('drive', 1, `${l.length} revisados, ${r.nuevos} nuevos: ${r.unidos} unidos a un caso, ${r.sugeridos} por confirmar, ${r.sin_caso} sin caso. ${r.terminados} casos pasaron a «Respondida».`);
      return r;
    }
    if (typeof d.error === 'string') { anotarFuente(d.fuente === 'drive' ? 'drive' : 'correo', 0, d.error.slice(0, 300)); return { anotado: true }; }
    throw new Error('No llegó nada que guardar.');
  });
}
