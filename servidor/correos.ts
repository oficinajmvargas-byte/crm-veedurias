// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Correos que llegan solos desde la cuenta de la oficina. Se guardan asunto, remitente, fecha, radicados y nombres de adjuntos; nunca el texto.
import type { DatabaseSync } from 'node:sqlite';
import { radicadosDe } from '../importar/limpiar.ts';
import { ayudante, buscarEntidad, casosPorCodigo, compartido, dominio, entidadesPorDominio, esRadicado, plano } from './organizar.ts';

export type CorreoNuevo = { id: string; fecha: string; de: string; para: string[]; asunto: string; codigos: string[]; adjuntos: string[]; hilo: string; asuntos: string[]; asignada: string; peticion: string; sinFondo: boolean };

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const lista = (v: unknown, cuantos: number, max: number) => (Array.isArray(v) ? v.slice(0, cuantos).map((x) => texto(x, max)).filter(Boolean) : []);
export function limpiarCorreos(v: unknown): CorreoNuevo[] {
  if (!Array.isArray(v)) throw new Error('Los correos llegaron en un formato inesperado.');
  return v.slice(0, 200).flatMap((x: Record<string, unknown>) => (/^[0-9a-f]{10,20}$/.test(texto(x?.id, 30)) && /^\d{4}-\d\d-\d\d$/.test(texto(x.fecha, 20)) ? [{ id: texto(x.id, 30), fecha: texto(x.fecha, 10), de: texto(x.de, 200).toLowerCase(),
    para: lista(x.para, 200, 200).map((p) => p.toLowerCase()), asunto: texto(x.asunto, 500).trim() || '(sin asunto)', codigos: lista(x.codigos, 40, 60), adjuntos: lista(x.adjuntos, 40, 200), hilo: texto(x.hilo, 30), asuntos: lista(x.asuntos, 20, 300), asignada: texto(x.asignada, 150), peticion: /^\d{7,12}$/.test(texto(x.peticion, 20)) ? texto(x.peticion, 12) : '', sinFondo: x.sinFondo === true }] : []));
}

const PUBLICO = /(^|\.)(gov|gob|mil)\.co$/;
const REBOTE = /^(mailer-daemon|postmaster)@/;

/** Los nombres son los mismos que usa la oficina en su tracker. */
export function tipoDeCorreo(c: { de: string; asunto: string; para: string[]; adjuntos?: string[] }, oficina: string): string {
  const a = plano(c.asunto);
  if (c.de === oficina) {
    if (/solicitud de respuesta integral|reitera/.test(a)) return 'Reiteración (solicitud de respuesta integral)';
    if (/tutela|desacato|impugnacion/.test(a)) return 'Tutela y actuación judicial';
    if (/derecho de peticion|peticion/.test(a) && !/^(re|rv|fwd?):/.test(a)) return 'Petición enviada';
    return 'Enviado por la oficina (otro)';
  }
  if (REBOTE.test(c.de) || /delivery status|undeliver|no se pudo entregar|no entregado/.test(a)) return 'Rebote (no entregado)';
  if (/tutela|desacato|\bfallo\b/.test(a) || /ramajudicial\.gov\.co$/.test(c.de)) return 'Tutela y actuación judicial';
  if (/traslad|remision por competencia/.test(a)) return 'Traslado';
  if (/prorroga|parcial|ampliacion de(l)? termino/.test(a)) return 'Respuesta parcial o prórroga';
  if (/notificacion de casos? solucionado|respuesta automatica|registro exitoso|radicacion exitosa|acuse|confirmacion|automatic reply|ha sido radicad|registro (de )?(su )?(peticion|solicitud)/.test(a)) return 'Acuse / radicado';
  // «RE: Comunicación Oficial N° …» sin un oficio propio: solo dicen que les llegó el traslado de la Secretaría General.
  const oficio = /^(?:re|rv|fwd?):\s*comunicacion oficial n\S*\s*([\d-]+)/.exec(a)?.[1];
  if (oficio && !/@alcaldiabogota\.gov\.co$/.test(c.de) && !(c.adjuntos ?? []).some((x) => !/\.(png|jpe?g|gif)$/i.test(x.trim()) && !x.includes(oficio))) return 'Acuse / radicado';
  if (/respuesta|\brta\b|contestacion|comunicacion oficial|definitiva/.test(a)) return 'Respuesta de entidad';
  if (/radicad/.test(a)) return 'Acuse / radicado';
  return 'Otro correo de entidad';
}

/** Guarda los correos nuevos y las pistas de cada uno. Unirlos a su caso lo hace `organizar`. */
export function recibirCorreos(db: DatabaseSync, nuevos: CorreoNuevo[], oficina: string) {
  const { una, correr } = ayudante(db), dominios = entidadesPorDominio(db), entidadPorNombre = buscarEntidad(db);
  const r = { nuevos: 0, ajenos: 0, releidos: 0 }, porCodigo = casosPorCodigo(db);
  for (const c of nuevos) {
    const ya = una('SELECT entidad_id FROM correos WHERE id = ?', c.id), propio = c.de === oficina, otros = propio ? c.para.filter((p) => p !== oficina) : [c.de], ds = [...new Set(otros.map(dominio))];
    const codigos = c.codigos.filter(esRadicado), asignada = propio ? null : entidadPorNombre(c.asignada);
    if (!ya) {
      const enCaso = [...radicadosDe(c.asunto), ...codigos].filter((x) => porCodigo.has(x));
      const conversa = c.hilo && una("SELECT 1 FROM correo_pistas WHERE tipo = 'hilo' AND valor = ?", c.hilo);
      // Lo personal, la publicidad y lo que no es de una veeduría no entra al CRM: solo se cuenta.
      if (!ds.some((d) => PUBLICO.test(d) || dominios.conocido(d)) && !conversa && !enCaso.length && !c.asuntos.length && !/derecho de peticion|tutela|desacato/.test(plano(c.asunto)) && !(REBOTE.test(c.de) && /peticion|respuesta integral/.test(plano(c.asunto)))) { r.ajenos++; continue; }
      const entidades = compartido(c.de) ? [] : [...new Set(ds.map(dominios.de).filter((x) => x !== null))], entidad = asignada ?? (entidades.length === 1 ? entidades[0]! : null);
      const visibles = [...new Set([...radicadosDe(c.asunto), ...enCaso])];
      correr('INSERT INTO correos VALUES (?,?,?,?,?,?,?,?,?)', c.id, c.fecha, tipoDeCorreo(c, oficina), entidad, entidad || !ds[0] ? null : ds[0], c.de, c.asunto, visibles.join(', ') || null, c.adjuntos.join(' | ') || null);
      r.nuevos++;
    } else {
      r.releidos++;
      if (asignada && (!ya.entidad_id || compartido(c.de))) correr('UPDATE correos SET entidad_id = ?, entidad_texto = NULL WHERE id = ?', asignada, c.id);
    }
    const pista = (tipo: string, valor: string) => correr('INSERT OR IGNORE INTO correo_pistas VALUES (?,?,?)', c.id, tipo, valor);
    pista('leido', '1');
    if (asignada) pista('entidad', String(asignada)); else if (c.asignada) pista('firma', c.asignada);
    for (const x of new Set([...codigos, ...c.adjuntos.flatMap((a) => [...radicadosDe(a.replace(/[_.\s]+/g, ' '))].filter(esRadicado))])) pista('codigo', x);
    for (const x of c.asuntos) pista('asunto', x);
    if (c.peticion) pista('peticion', c.peticion);
    if (c.sinFondo) pista('sinfondo', '1');
    if (c.hilo) pista('hilo', c.hilo);
    if (propio) for (const d of ds) if (d) pista('para', d);
  }
  return r;
}
