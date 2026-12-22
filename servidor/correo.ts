// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Envía los códigos de confirmación y los recordatorios. La cuenta y los destinatarios se leen del archivo privado de conexiones.
import { createTransport } from 'nodemailer';

export type ConfigCorreo = { usuario: string; clave: string; para: string[] };
/** Los recordatorios siempre llegan también a los correos fijos de los admins. */
export const conAdmins = (c: ConfigCorreo | undefined, para: string[]) => [...new Set([...(c?.para ?? []), ...para].map((x) => x.trim().toLowerCase()))];
export async function enviarCorreo(c: ConfigCorreo | undefined, asunto: string, texto: string, para = c?.para): Promise<void> {
  if (!c?.usuario || !c.clave || !para?.length) throw new Error('Falta conectar el correo.');
  const t = createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: c.usuario, pass: c.clave }, connectionTimeout: 15_000, socketTimeout: 20_000 });
  try { await t.sendMail({ from: { name: 'Veedurías · No responder', address: c.usuario }, to: para, subject: asunto, text: `${texto}\n\nMensaje automático. Por favor no respondas a este correo.` }); }
  catch { throw new Error('Gmail no aceptó el envío. Revisa la cuenta y su contraseña de aplicación.'); }
}
