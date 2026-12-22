// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Conector del Drive (Google Apps Script). Solo LEE nombres de archivos y carpetas; no abre su contenido ni cambia nada.
// En «Configuración del proyecto → Propiedades de la secuencia de comandos» van dos datos:
//   CARPETA = el código de la carpeta principal (lo que sale después de /folders/ en su dirección)
//   CLAVE   = una clave larga; la misma va en el archivo conexiones.json del CRM
function doPost(e) {
  const p = PropertiesService.getScriptProperties(), clave = p.getProperty('CLAVE') || '';
  let dada = '';
  try { dada = JSON.parse(e.postData.contents).clave; } catch (x) { /* se responde abajo */ }
  if (clave.length < 24 || dada !== clave) return responder({ error: 'Clave incorrecta.' });
  const archivos = [], fin = Date.now() + 5 * 60 * 1000;
  const fecha = (d) => Utilities.formatDate(d, 'America/Bogota', 'yyyy-MM-dd');
  const pendientes = [{ carpeta: DriveApp.getFolderById(p.getProperty('CARPETA')), padres: [] }];
  while (pendientes.length) {
    // Una lista a medias podría confundirse con la completa: mejor avisar.
    if (Date.now() > fin) return responder({ error: 'La carpeta es muy grande para leerla de una vez.' });
    const { carpeta, padres } = pendientes.pop();
    const ruta = [{ id: carpeta.getId(), nombre: carpeta.getName() }].concat(padres);
    const hijos = carpeta.getFiles();
    while (hijos.hasNext()) { const f = hijos.next(); archivos.push({ id: f.getId(), nombre: f.getName(), tipo: tipoDe(f.getMimeType()), modificado: fecha(f.getLastUpdated()), padres: ruta }); }
    const sub = carpeta.getFolders();
    while (sub.hasNext()) { const c = sub.next(); archivos.push({ id: c.getId(), nombre: c.getName(), tipo: 'Carpeta', modificado: fecha(c.getLastUpdated()), padres: ruta }); pendientes.push({ carpeta: c, padres: ruta }); }
  }
  return responder({ archivos });
}
function tipoDe(m) {
  const t = { 'application/pdf': 'PDF', 'application/zip': 'ZIP', 'application/vnd.google-apps.document': 'Documento de Google', 'application/vnd.google-apps.spreadsheet': 'Hoja de Google' };
  return t[m] || (/word/.test(m) ? 'Word' : /sheet|excel/.test(m) ? 'Excel' : /^image/.test(m) ? 'Imagen' : /^video/.test(m) ? 'Video' : 'Archivo');
}
function responder(d) { return ContentService.createTextOutput(JSON.stringify(d)).setMimeType(ContentService.MimeType.JSON); }
