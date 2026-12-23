// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Conector de Google de la oficina (Apps Script). Le entrega al CRM los correos nuevos cada 10 minutos y los archivos cada 4 horas.
// Solo LEE. Del correo manda asunto, remitente, destinatarios, fecha, números de radicado, tema y nombres de adjuntos.
// Si un correo sigue sin caso, también manda su texto y sus PDF para buscar el tema: el CRM los lee y los olvida, no los guarda.
// Para ponerlo: pegar este archivo y conectores/appsscript.json, escribir la carpeta principal en CARPETA y ejecutar «instalar».
const CRM = 'https://veedurias-jose-manuel.vercel.app/api/entrada';
const CARPETA = ''; // lo que sale después de /folders/ en la dirección; si son varias, separadas por comas
const DESDE = '2026-12-15'; // hasta aquí llegaban los datos cargados a mano

function instalar() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('correos').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('archivos').timeBased().everyHours(4).create();
  // El «aud» identifica a este conector; no es secreto. Va en CRM_ENTRADA.
  const d = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(ScriptApp.getIdentityToken().split('.')[1])).getDataAsString());
  console.log(JSON.stringify({ correo: d.email, aud: d.aud }));
}
function enviar(datos) {
  const r = UrlFetchApp.fetch(CRM, { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + ScriptApp.getIdentityToken() }, payload: JSON.stringify(datos), muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('El CRM respondió ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}
function conAviso(fuente, f) {
  const l = fuente === 'drive' ? LockService.getUserLock() : LockService.getScriptLock(); // uno no frena al otro
  if (!l.tryLock(1000)) return;
  try { f(); } catch (e) { try { enviar({ fuente: fuente, error: 'No se pudo leer: ' + String(e.message).slice(0, 200) }); } catch (x) { /* queda en el registro de Apps Script */ } throw e; } finally { l.releaseLock(); }
}

function correos() {
  const t = Date.now();
  conAviso('correo', leerCorreos);
  if (Date.now() - t < 80000 && porSeguir().length) archivos(); // si queda tiempo, sigue con el Drive
}
function leerCorreos() {
  const p = PropertiesService.getScriptProperties(), inicio = Date.now(), fin = inicio + 4.5 * 60 * 1000;
  // Se repasan dos días por si algo falló; lo que el CRM ya tiene no se vuelve a leer.
  const desde = Number(p.getProperty('CORREO_HASTA') || new Date(DESDE + 'T00:00:00-05:00').getTime()) - 2 * 86400000;
  let ids = [], pagina;
  do {
    const r = Gmail.Users.Messages.list('me', { q: 'after:' + Math.floor(desde / 1000) + ' -in:drafts -in:chats', maxResults: 500, pageToken: pagina });
    ids = ids.concat((r.messages || []).map((m) => m.id)); pagina = r.nextPageToken;
  } while (pagina);
  // Los ya revisados se recuerdan aquí. Si no hay nada nuevo no se llama al CRM, salvo una vez por hora para avisar que sigue funcionando.
  const vistos = JSON.parse(p.getProperty('VISTOS') || '[]'), nuevos = ids.filter((id) => vistos.indexOf(id) < 0);
  if (!nuevos.length && p.getProperty('AL_DIA') === 'si' && inicio - Number(p.getProperty('AVISO') || 0) < 3600000) { p.setProperty('CORREO_HASTA', String(inicio)); return; }
  let faltan = [], r = enviar({ ids: nuevos.slice(0, 500) });
  faltan = r.faltan;
  for (let i = 500; i < nuevos.length; i += 500) faltan = faltan.concat(enviar({ ids: nuevos.slice(i, i + 500) }).faltan);
  faltan.reverse(); // del más viejo al más nuevo
  // Primero los nuevos; después, los que ya estaban en el CRM pero nunca se revisaron por dentro.
  const cola = faltan.concat(r.releer), cuenta = { nuevos: 0, ajenos: 0 };
  let hechos = vistos, i = 0;
  for (; i < cola.length && Date.now() < fin; i += 20) {
    const grupo = cola.slice(i, i + 20), leidos = grupo.map((id) => leerUno(id, r.asuntos)), idos = grupo.filter((id, k) => !leidos[k]);
    const x = enviar({ correos: leidos.filter(Boolean) });
    cuenta.nuevos += x.nuevos; cuenta.ajenos += x.ajenos;
    if (idos.length) enviar({ quitar: idos });
    hechos = grupo.filter((id) => ids.indexOf(id) >= 0).concat(hechos).slice(0, 400);
    p.setProperty('VISTOS', JSON.stringify(hechos));
  }
  // Los que siguen sin caso se abren por dentro (texto y PDF) para encontrar su tema. El CRM no guarda ese contenido.
  let j = 0, bulto = [], peso = 0;
  const abrir = r.abrir || [], soltar = () => { if (bulto.length) enviar({ adentro: bulto }); bulto = []; peso = 0; };
  for (; i >= cola.length && j < abrir.length && Date.now() < fin; j++) {
    const x = abrirUno(abrir[j]), p = JSON.stringify(x).length;
    if (peso + p > 3500000 || bulto.length >= 15) soltar();
    bulto.push(x); peso += p;
  }
  soltar();
  enviar({ organizar: cuenta });
  p.setProperty('AL_DIA', i >= cola.length && r.releer.length < 400 && j >= abrir.length ? 'si' : 'no');
  if (i >= faltan.length) p.setProperties({ CORREO_HASTA: String(inicio), AVISO: String(inicio), VISTOS: JSON.stringify(ids.slice(0, 400)) });
}
// Google limita cuánto se lee por minuto: se va despacio y, si avisa, se espera y se repite.
function conCalma(f) {
  for (let i = 0; ; i++) {
    Utilities.sleep(250);
    try { return f(); } catch (e) { if (i > 2 || !/quota|rate/i.test(String(e.message))) throw e; Utilities.sleep(30000); }
  }
}
function leerUno(id, asuntos) {
  let m;
  try { m = conCalma(() => Gmail.Users.Messages.get('me', id, { format: 'full' })); } catch (e) { if (/not found/i.test(String(e.message))) return null; throw e; }
  const h = {}, adjuntos = [], partes = { 'text/plain': '', 'text/html': '' };
  (m.payload.headers || []).forEach((x) => { h[x.name.toLowerCase()] = x.value; });
  (function ver(x) {
    if (x.filename) adjuntos.push(x.filename);
    else if (x.mimeType in partes && x.body && x.body.data) partes[x.mimeType] += ' ' + leerTexto(x.body.data);
    (x.parts || []).forEach(ver);
  })(m.payload);
  const cuerpo = partes['text/plain'].trim() || partes['text/html'].replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ');
  const texto = [h.subject || '', m.snippet || '', cuerpo].join(' ').slice(0, 200000);
  // Aquí se busca y solo salen las señales: radicados, el tema de un caso conocido y la entidad asignada.
  const plano = ' ' + (texto + ' ' + adjuntos.join(' ')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ') + ' ';
  const direcciones = (t) => (t || '').match(/[^\s<>,;"']+@[^\s<>,;"']+/g) || [], seguido = texto.replace(/\s+/g, ' ');
  // «Bogotá te escucha» firma con el nombre de la entidad que contesta.
  const asignada = seguido.match(/Atentamente,?\s*(.{4,120}?)\s*Sistema (?:Distrital para la|de) Gesti/i) || seguido.match(/asignada a (?:la |el )?([^.,;]{5,120})/i);
  // Cada aviso habla de una petición. Si la cierra por duplicada o por no ser de su competencia, no es una respuesta de fondo.
  const deBogota = /^avisoinformativo_sdqs@/i.test(direcciones(h.from)[0] || ''), peticion = deBogota && seguido.match(/(?:petici[oó]n No\.?|registr[oó] con el No\.?)\s*\[?\s*(\d{7,12})/i);
  // Una «Respuesta Definitiva» sin documento casi siempre dice «la recibimos» o «se le dará respuesta»: tampoco cuenta.
  const vacia = /respuesta definitiva/i.test(h.subject || '') && !adjuntos.some((a) => !/\.(png|jpe?g|gif)$/i.test(a)) && !/no desarrolla actividades|se dio respuesta|respuesta definitiva a su solicitud/i.test(seguido);
  const sinFondo = deBogota && (vacia || /duplicad|duplicidad|no petici[oó]n|no (?:es|somos|son) (?:de |los |la )?(?:nuestra |su )?competen|por no competencia/i.test(seguido));
  return { id: id, peticion: peticion ? peticion[1] : '', sinFondo: Boolean(sinFondo), fecha: Utilities.formatDate(new Date(Number(m.internalDate)), 'America/Bogota', 'yyyy-MM-dd'), de: direcciones(h.from)[0] || '', para: direcciones(h.to).concat(direcciones(h.cc), direcciones(h.bcc)).slice(0, 200),
    asunto: h.subject || '', codigos: Array.from(new Set(texto.match(/[A-Z0-9][A-Z0-9-]{6,}/g) || [])).filter((x) => x.replace(/\D/g, '').length >= 7).slice(0, 40), adjuntos: adjuntos,
    hilo: m.threadId, asuntos: asuntos.filter((a) => plano.indexOf(' ' + a + ' ') >= 0).slice(0, 20), asignada: asignada ? asignada[1] : '' };
}
function abrirUno(id) {
  let m;
  try { m = conCalma(() => Gmail.Users.Messages.get('me', id, { format: 'full' })); } catch (e) { if (/not found/i.test(String(e.message))) return { id: id }; throw e; }
  const partes = { 'text/plain': '', 'text/html': '' }, pdfs = [];
  let libre = 2400000;
  (function ver(x) {
    if (x.filename) {
      if (/\.pdf$/i.test(x.filename) && x.body && x.body.attachmentId && x.body.size < libre && pdfs.length < 3) {
        libre -= x.body.size;
        const d = conCalma(() => Gmail.Users.Messages.Attachments.get('me', id, x.body.attachmentId)).data;
        pdfs.push(typeof d === 'string' ? d.replace(/-/g, '+').replace(/_/g, '/') : Utilities.base64Encode(d));
      }
    } else if (x.mimeType in partes && x.body && x.body.data) partes[x.mimeType] += ' ' + leerTexto(x.body.data);
    (x.parts || []).forEach(ver);
  })(m.payload);
  const simple = partes['text/plain'].trim(), t = (simple.length > 200 ? simple : simple + ' ' + partes['text/html']).replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ');
  return { id: id, texto: t.replace(/\s+/g, ' ').slice(0, 20000), pdfs: pdfs };
}
function leerTexto(d) { try { return Utilities.newBlob(typeof d === 'string' ? Utilities.base64DecodeWebSafe(d) : d).getDataAsString(); } catch (e) { return ''; } }

function archivos() { conAviso('drive', leerArchivos); }
// La carpeta no cabe en una sola pasada (Google corta a los 6 minutos): lo que falta se anota y se sigue en la siguiente revisión de correos.
function leerArchivos() {
  const fin = Date.now() + 4 * 60 * 1000, fecha = (d) => Utilities.formatDate(d, 'America/Bogota', 'yyyy-MM-dd'), raices = CARPETA.split(',').map((id) => id.trim());
  const faltan = porSeguir(), pendientes = (faltan.length ? faltan : raices).map((id) => { const c = DriveApp.getFolderById(id); return { carpeta: c, padres: faltan.length ? arriba(c, raices) : [] }; });
  let lista = [];
  while (pendientes.length && Date.now() < fin) {
    const x = pendientes.pop(), ruta = [{ id: x.carpeta.getId(), nombre: x.carpeta.getName() }].concat(x.padres), hijos = x.carpeta.getFiles(), sub = x.carpeta.getFolders();
    while (hijos.hasNext()) { const f = hijos.next(); lista.push({ id: f.getId(), nombre: f.getName(), tipo: tipoDe(f.getMimeType()), modificado: fecha(f.getLastUpdated()), padres: ruta }); }
    while (sub.hasNext()) { const c = sub.next(); lista.push({ id: c.getId(), nombre: c.getName(), tipo: 'Carpeta', modificado: fecha(c.getLastUpdated()), padres: ruta }); pendientes.push({ carpeta: c, padres: ruta }); }
  }
  for (let i = 0; i < lista.length; i += 300) enviar({ archivos: lista.slice(i, i + 300) });
  seguirCon(pendientes.map((x) => x.carpeta.getId()));
}
function arriba(c, raices) {
  const l = [];
  while (raices.indexOf(c.getId()) < 0 && l.length < 20) { const p = c.getParents(); if (!p.hasNext()) break; c = p.next(); l.push({ id: c.getId(), nombre: c.getName() }); }
  return l;
}
// Cada propiedad guarda hasta 9 KB: por eso va en partes.
function porSeguir() { const p = PropertiesService.getScriptProperties().getProperties(); return Object.keys(p).filter((k) => /^FALTAN\d+$/.test(k)).reduce((l, k) => l.concat(p[k].split(',')), []); }
function seguirCon(ids) {
  const p = PropertiesService.getScriptProperties();
  p.getKeys().filter((k) => /^FALTAN\d+$/.test(k)).forEach((k) => p.deleteProperty(k));
  for (let i = 0; i < ids.length; i += 150) p.setProperty('FALTAN' + i / 150, ids.slice(i, i + 150).join(','));
}
function tipoDe(m) {
  const t = { 'application/pdf': 'PDF', 'application/zip': 'ZIP', 'application/vnd.google-apps.document': 'Documento de Google', 'application/vnd.google-apps.spreadsheet': 'Hoja de Google' };
  return t[m] || (/word/.test(m) ? 'Word' : /sheet|excel/.test(m) ? 'Excel' : /^image/.test(m) ? 'Imagen' : /^video/.test(m) ? 'Video' : 'Archivo');
}
