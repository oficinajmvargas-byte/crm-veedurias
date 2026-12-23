// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { CONSULTA, leer } from './consulta.ts';
export type Yo = { id: number; nombre: string; usuario: string; rol: 'admin' | 'veedor'; debe_cambiar: number; temas: number[] };
export type Persona = { id: number; nombre: string; temas: number[] };
export type Catalogo = { estados: string[]; prioridades: string[]; temas: { id: number; nombre: string }[]; entidades: string[]; personas: Persona[]; correo_listo?: boolean; avisos_mac?: boolean; usuarios_sin_codigo?: boolean; clave_avisos?: string };
export type Caso = {
  id: number; entidad: string; asunto: string; radicados: string; pista_radicado: string | null; estado: string; prioridad: string; responsable_id: number | null; responsable: string | null;
  ultima_actuacion: string; plazo: number; siguiente_paso: string; observacion: string; carpeta_url: string | null; temas: number[]; documentos: number; correos: number;
  dias: number; alerta: string; revisar_respuesta: boolean; reportes: number; unidos: number; veces: number; posibles: number; texto_unidos: string | null; principal_id: number | null;
  seguimiento: string | null; seguimiento_correos: string | null; seguimiento_nota: string | null; seguimiento_enviado: string | null;
  lat: number | null; lon: number | null; lugar: string | null; lugar_tipo: 'lugar' | 'localidad' | 'sede' | null;
};
export type Correo = { guardado?: number; id: string; fecha: string; tipo: string; asunto: string; remitente: string | null; adjuntos?: string | null; entidad?: string | null };
export type Documento = { id: string; nombre: string; tipo: string; carpeta: string | null; modificado: string | null };
export type Detalle = Caso & { recordatorio: { para: string[]; asunto: string; texto: string } | null; editable: boolean; especialistas: { id: number; nombre: string }[]; lista_correos: Correo[]; lista_documentos: Documento[];
  lista_posibles: { id: number; motivo: string; tipo: 'caso' | 'documento'; otro: string; asunto: string; detalle: string | null }[];
  lista_unidos: { id: number; asunto: string; radicados: string; entidad: string }[]; lista_reportes: { id: string; tipo: string; descripcion: string; direccion: string | null; creado: string }[];
  actuaciones: { id: number; cuando: string; tipo: string; texto: string; quien: string | null }[] };

export class ErrorApi extends Error { estado: number; datos: Record<string, unknown>; constructor(m: string, estado: number, datos: Record<string, unknown> = {}) { super(m); this.estado = estado; this.datos = datos; } }

export async function pedir<T = { ok: true }>(ruta: string, metodo = 'GET', cuerpo?: unknown): Promise<T> {
  if (CONSULTA) {
    const d = await leer(ruta, metodo, cuerpo).catch((e: unknown) => { throw new ErrorApi(e instanceof Error ? e.message : 'Algo falló.', 400); });
    if (d === null) throw new ErrorApi('Escribe la contraseña.', 401);
    return d as T;
  }
  let r: Response;
  try {
    r = await fetch(`/api${ruta}`, { method: metodo, credentials: 'same-origin', ...(metodo === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo ?? {}) }) });
  } catch { throw new ErrorApi('No hay conexión con el servidor.', 0); }
  const datos = await r.json().catch(() => ({ error: 'El servidor no respondió bien.' }));
  if (!r.ok) throw new ErrorApi(datos.error ?? 'Algo falló.', r.status, datos);
  return datos as T;
}
export const codigo = (id: number) => `VC-${String(id).padStart(4, '0')}`;
export const numeroDe = (v: unknown) => Number(String(v).replace(/\D/g, ''));
export const cuando = (f: string) => new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }).format(new Date(f));
export const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
export const dia = (f: string | null) => f ? new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' }).format(new Date(f.length === 10 ? `${f}T12:00:00-05:00` : f)) : '';
export const enDrive = (id: string) => `https://drive.google.com/open?id=${encodeURIComponent(id)}`;
export const enGmail = (id: string) => `https://mail.google.com/mail/#all/${encodeURIComponent(id)}`;
export const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
