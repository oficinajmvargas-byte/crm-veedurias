// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Todos los nombres, correos y radicados de estas pruebas son inventados.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { abrirBase } from '../servidor/base.ts';
import { limpiarCorreos, tipoDeCorreo } from '../servidor/correos.ts';
import { esLaOficina, recibir } from '../servidor/entrada.ts';
import { abrir } from '../servidor/adentro.ts';
import { esRespuesta, tutelasDe } from '../servidor/organizar.ts';

const YO = 'oficina@ejemplo.test';
const id = (n: number) => n.toString(16).padStart(16, '0');
const correo = (n: number, x: object) => ({ id: id(n), fecha: '2026-12-20', de: 'pqrs@idu.gov.co', para: [YO], asunto: 'x', codigos: [], adjuntos: [], hilo: id(n), asuntos: [], asignada: '', ...x });
function preparar() {
  const db = abrirBase(':memory:', join(import.meta.dirname, '..', 'sql', 'esquema.sql'));
  db.exec(`INSERT INTO entidades VALUES (1,'IDU'),(2,'Metro');
    INSERT INTO casos (id,entidad_id,asunto,radicados,estado,prioridad,ultima_actuacion,creado_en) VALUES (1,1,'Andenes','2026ER000001','Pendiente de respuesta','Alta','2026-10-01','x'),
      (2,1,'Puentes','2026ER000002','Pendiente de respuesta','Alta','2026-10-01','x'),(3,2,'Puentes','2026ER000002','Pendiente de respuesta','Alta','2026-10-01','x');
    INSERT INTO correos VALUES ('${id(1)}','2026-12-01','Respuesta de entidad',1,NULL,'pqrs@idu.gov.co','a',NULL,NULL),('${id(2)}','2026-12-01','Respuesta de entidad',1,NULL,'otro@idu.gov.co','b',NULL,NULL);
    INSERT INTO caso_correos VALUES (1,'${id(1)}');`);
  return db;
}
const casosDe = (db: ReturnType<typeof preparar>, n: number) => db.prepare('SELECT caso_id FROM caso_correos JOIN casos c ON c.id = caso_id WHERE correo_id = ? AND c.asunto <> \'Correos por identificar\' ORDER BY 1').all(id(n)).map((x) => x.caso_id);

const estado = (db: ReturnType<typeof preparar>, n: number) => (db.prepare('SELECT estado FROM casos WHERE id = ?').get(n) as { estado: string }).estado;
const entregar = (db: ReturnType<typeof preparar>, l: object[]) => ({ ...recibir(db, { correos: l }, YO), ...recibir(db, { organizar: {} }, YO) });

test('un correo nuevo se une por radicado o conversación, y si hay duda queda sin caso', () => {
  const db = preparar();
  const r = entregar(db, [
    correo(10, { asunto: 'Respuesta 2026ER000001' }), correo(11, { asunto: 'Re: petición', hilo: id(10) }), correo(16, { asunto: 'Registro exitoso', hilo: id(10) }), correo(17, { asunto: 'Re: otra cosa', de: 'a@metro.gov.co', asignada: 'Metro', hilo: id(10), codigos: ['2026ZZ777777'] }), correo(12, { asunto: 'Respuesta', codigos: ['2026ER000002'] }),
    correo(13, { asunto: 'Respuesta', de: 'x@nueva.gov.co', codigos: ['2026ER000002'] }), correo(14, { asunto: 'Oferta de zapatos', de: 'ventas@tienda.com' }), correo(15, { asunto: 'Respuesta general', codigos: ['8999990612'] }),
  ]);
  assert.deepEqual([r.nuevos, r.ajenos, r.unidos], [7, 1, 3]);
  assert.deepEqual([10, 11, 12, 13, 15, 16, 17].map((n) => casosDe(db, n)), [[1], [1], [2], [], [], [], []]);
  assert.equal(db.prepare('SELECT 1 FROM correos WHERE id = ?').get(id(14)), undefined);
  assert.deepEqual([1, 2, 3].map((n) => estado(db, n)), ['Respondida', 'Respondida', 'Pendiente de respuesta']);
});
test('lo que no se identifica se guarda en su entidad y pasa solo a su caso cuando llega algo que lo aclara', () => {
  const db = preparar(), guardado = (n: number) => db.prepare("SELECT e.nombre FROM caso_correos k JOIN casos c ON c.id = k.caso_id JOIN entidades e ON e.id = c.entidad_id WHERE k.correo_id = ? AND c.asunto = 'Correos por identificar'").all(id(n)).map((x) => x.nombre);
  db.exec("INSERT INTO entidades VALUES (3,'Por identificar')");
  entregar(db, [correo(60, { asunto: 'Radicado recibido', codigos: ['2026ER000555'] }), correo(61, { asunto: 'Aviso', de: 'x@nueva.gov.co', codigos: ['2026ZZ000556'] })]);
  assert.deepEqual([guardado(60), guardado(61), guardado(2)], [['IDU'], ['Por identificar'], ['IDU']]);
  assert.ok((recibir(db, { ids: [] }, YO) as { abrir?: string[] }).abrir?.includes(id(60)) ?? true);
  // Repetir no crea otro caso, y un número guardado no arrastra a otros correos.
  entregar(db, [correo(62, { asunto: 'Otro aviso', codigos: ['2026ER000555'] })]);
  assert.deepEqual([guardado(60), guardado(62), db.prepare("SELECT count(*) n FROM casos WHERE asunto = 'Correos por identificar'").get()!.n], [['IDU'], ['IDU'], 2]);
  // La respuesta cita el número del acuse y el radicado del caso: los dos salen de «por identificar».
  entregar(db, [correo(63, { asunto: 'Respuesta 2026ER000001', codigos: ['2026ER000555'] })]);
  assert.deepEqual([60, 62, 63].map((n) => casosDe(db, n)), [[1], [1], [1]]);
  // También sirve el número que la oficina escribió en la carpeta del Drive.
  db.exec("INSERT INTO documentos (id,nombre,tipo,carpeta,modificado,caso_id) VALUES ('D1','oficio.pdf','PDF','Puentes – 2026ZZ000556','2026-12-20',3)");
  recibir(db, { organizar: {} }, YO);
  assert.deepEqual(casosDe(db, 61), [3]);
});
test('un aviso de «Bogotá te escucha» sin firma va al caso del mismo tema de la Secretaría General', () => {
  const db = preparar(), n = '9000012026', de = 'avisoinformativo_sdqs@alcaldia.gov.co';
  db.exec("INSERT INTO entidades VALUES (4,'Sec. General Alcaldía Mayor'); INSERT INTO casos (id,entidad_id,asunto,radicados,estado,prioridad,ultima_actuacion,creado_en) VALUES (4,1,'Compra de vehículos oficiales y motos (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x'),(5,4,'Compra de vehículos oficiales y motos (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x')");
  entregar(db, [correo(70, { asunto: 'Radicación', codigos: [n], asuntos: ['compra de vehiculos oficiales y motos'] }), correo(71, { de, asunto: 'Notificación de gestión cierre por no competencia', peticion: n })]);
  assert.deepEqual([casosDe(db, 71), estado(db, 5)], [[5], 'Pendiente de respuesta']);
});
test('la cadena petición → registro → respuesta une sin repetir el tema, aunque lleguen en desorden', () => {
  const db = preparar();
  db.exec("INSERT INTO casos (id,entidad_id,asunto,radicados,estado,prioridad,ultima_actuacion,creado_en) VALUES (4,1,'Compra de vehículos oficiales y motos (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x'),(5,2,'Compra de vehículos oficiales y motos (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x')");
  const sdqs = 'avisoinformativo_sdqs@alcaldia.gov.co', tema = ['compra de vehiculos oficiales y motos'], n = '9000012026';
  assert.ok((recibir(db, { ids: [] }, YO).asuntos as string[]).includes(tema[0]!));
  // El número es el mismo para todas las entidades: solo se cierra el caso de la que firma la respuesta.
  entregar(db, [correo(20, { de: sdqs, asunto: `Respuesta Definitiva [${n}]`, codigos: [n], asignada: 'IDU' }), correo(21, { de: sdqs, asunto: `Respuesta Definitiva [${n}]`, codigos: [n] }), correo(22, { asunto: 'Radicación', codigos: [n], asuntos: tema }), correo(23, { de: sdqs, asunto: 'Registro exitoso', asuntos: tema })]);
  assert.deepEqual([20, 21, 22, 23].map((n) => casosDe(db, n)), [[4], [], [4], []]);
  assert.deepEqual([4, 5].map((n) => estado(db, n)), ['Respondida', 'Pendiente de respuesta']);
  entregar(db, [correo(24, { de: sdqs, asunto: `Respuesta Definitiva [${n}]`, codigos: [n], asignada: 'Metro' })]);
  assert.deepEqual([casosDe(db, 24), estado(db, 5)], [[5], 'Respondida']);
});
test('no se da por terminado si la oficina insistió, si solo es un traslado o si alguien lo devolvió a pendiente', () => {
  const db = preparar();
  entregar(db, [correo(30, { asunto: 'Respuesta 2026ER000001' }), correo(31, { fecha: '2026-12-21', de: YO, para: ['pqrs@idu.gov.co'], asunto: 'Solicitud de respuesta integral 2026ER000001' })]);
  assert.equal(estado(db, 1), 'Pendiente de respuesta');
  const otra = preparar(); entregar(otra, [correo(30, { asunto: 'Traslado 2026ER000001', fecha: '2026-12-22' })]);
  assert.equal(estado(otra, 1), 'Pendiente de respuesta');
  const tres = preparar(); entregar(tres, [correo(30, { asunto: 'Respuesta 2026ER000001' })]); tres.exec("UPDATE casos SET estado='Pendiente de respuesta' WHERE id=1");
  entregar(tres, [correo(32, { asunto: 'Respuesta 2026ER000001' })]);
  assert.equal(estado(tres, 1), 'Pendiente de respuesta');
});
test('repetir la entrega no duplica, y se pide releer solo lo que falta', () => {
  const db = preparar(), l = [correo(10, { asunto: 'Respuesta 2026ER000001' })];
  entregar(db, l);
  assert.deepEqual([entregar(db, l).nuevos, casosDe(db, 10).length], [0, 1]);
  const r = recibir(db, { ids: [id(1), id(10), id(20)] }, YO) as { faltan: string[]; releer: string[] };
  assert.deepEqual([r.faltan, r.releer.sort()], [[id(20)], [id(1), id(2)]]);
  recibir(db, { quitar: [id(1)] }, YO);
  assert.deepEqual((recibir(db, { ids: [] }, YO) as { releer: string[] }).releer, [id(2)]);
});
test('un archivo que ya estaba sin caso se une cuando aparece cómo reconocerlo', () => {
  const db = preparar(), a = [{ id: 'F9', nombre: 'S2026000777.pdf', tipo: 'PDF', modificado: '2026-12-20', padres: [] }], caso = () => (db.prepare("SELECT caso_id FROM documentos WHERE id = 'F9'").get() as { caso_id: number | null }).caso_id;
  recibir(db, { archivos: a }, YO); assert.equal(caso(), null);
  entregar(db, [correo(40, { asunto: 'Respuesta 2026ER000001', codigos: ['S2026000777'] })]);
  recibir(db, { archivos: a }, YO); assert.equal(caso(), 1);
});
test('los archivos del Drive entran, y un fallo queda a la vista', () => {
  const db = preparar();
  assert.equal(recibir(db, { archivos: [{ id: 'F1', nombre: 'Respuesta 2026ER000001.pdf', tipo: 'PDF', modificado: '2026-12-20', padres: [] }] }, YO).unidos, 1);
  recibir(db, { fuente: 'drive', error: 'No se pudo leer' }, YO);
  assert.deepEqual({ ...db.prepare("SELECT ok, resultado FROM fuentes WHERE nombre='drive'").get() }, { ok: 0, resultado: 'No se pudo leer' });
  assert.throws(() => recibir(db, {}, YO));
});
test('los correos se limpian y se clasifican', () => {
  assert.equal(limpiarCorreos([{ id: '../x', fecha: '2026-12-20' }, { id: id(1), fecha: 'ayer' }, null]).length, 0);
  const t = (asunto: string, de = 'a@idu.gov.co') => tipoDeCorreo({ de, asunto, para: [] }, YO);
  const traslado = (adjuntos: string[]) => tipoDeCorreo({ de: 'a@idu.gov.co', asunto: 'RE: Comunicación Oficial N° 2-2026-00001', para: [], adjuntos }, YO);
  assert.deepEqual([traslado(['image.png', '2-2026-00001_1.pdf']), traslado(['oficio de respuesta.pdf'])], ['Acuse / radicado', 'Respuesta de entidad']);
  assert.deepEqual([t('Derecho de petición', YO), t('Traslado por competencia'), t('Respuesta automática'), t('Respuesta definitiva'), t('Fallo de tutela'), t('Encuesta'), t('Undeliverable', 'postmaster@idu.gov.co')],
    ['Petición enviada', 'Traslado', 'Acuse / radicado', 'Respuesta de entidad', 'Tutela y actuación judicial', 'Otro correo de entidad', 'Rebote (no entregado)']);
});
test('solo entra la cuenta de la oficina, desde su conector y con la firma de Google', async () => {
  const g = generateKeyPairSync('rsa', { modulusLength: 2048 }), otra = generateKeyPairSync('rsa', { modulusLength: 2048 }), con = { correo: YO, aud: 'conector' };
  const llaves = async () => [{ ...g.publicKey.export({ format: 'jwk' }), kid: 'k' }], ahora = Math.floor(Date.now() / 1000);
  const b = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
  const permiso = (x = {}, llave = g.privateKey, alg = 'RS256') => { const t = `${b({ alg, kid: 'k' })}.${b({ iss: 'https://accounts.google.com', aud: 'conector', email: YO, email_verified: true, iat: ahora, exp: ahora + 3600, ...x })}`; return `Bearer ${t}.${sign('RSA-SHA256', Buffer.from(t), llave).toString('base64url')}`; };
  assert.equal(await esLaOficina(permiso(), con, llaves as never), true);
  for (const malo of [permiso({ email: 'otra@ejemplo.test' }), permiso({ aud: 'otro' }), permiso({ exp: ahora - 5 }), permiso({ email_verified: false }), permiso({ iss: 'https://malo.test' }), permiso({}, otra.privateKey), permiso({}, g.privateKey, 'none'), '', 'Bearer a.b.c'])
    assert.equal(await esLaOficina(malo, con, llaves as never), false);
  assert.equal(await esLaOficina(permiso(), undefined, llaves as never), false);
});
test('reconoce cuándo un archivo del Drive es una respuesta', () => {
  const si: [string, string][] = [['Respuesta final.pdf', 'Tema'], ['anexo.xlsx', 'Tema – 1-2026-10001 – 2-2026-20002'], ['20266021100001.pdf', 'Tema – 20266010200002'], ['x.pdf', 'Respuesta 2026ER0001']];
  const no: [string, string][] = [['Acuse_radicado_20266010200002.eml', 'Tema – 20266010200002'], ['20266010200002.pdf', 'Tema – 20266010200002'], ['PQRSD-E26-03367.pdf', 'Tema – E26-03367'], ['Derecho_de_peticion.pdf', 'Tema – E2026000001'], ['Respuesta.pdf', 'Traslado – 1-2026-10001'], ['Respuesta parcial.pdf', 'Tema'], ['9000012026.pdf', 'Tema – BTE 9000012026']];
  assert.deepEqual(si.filter(([a, c]) => !esRespuesta(a, c)), []);
  assert.deepEqual(no.filter(([a, c]) => esRespuesta(a, c)), []);
});
test('un archivo solo se une al caso de la entidad de su carpeta', () => {
  const db = preparar(), tema = 'Compra de vehículos oficiales y motos', n = '9000012026';
  db.exec(`INSERT INTO entidades VALUES (3,'IDPC'); INSERT INTO casos (id,entidad_id,asunto,radicados,estado,prioridad,ultima_actuacion,creado_en) VALUES (4,1,'${tema} (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x'),(5,3,'${tema} (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x')`);
  entregar(db, [correo(40, { asunto: 'Radicación', codigos: [n], asuntos: ['compra de vehiculos oficiales y motos'] })]);
  const archivo = (id: string, nombre: string, carpeta: string, entidad: string) => ({ id, nombre, tipo: 'PDF', modificado: '2026-12-22', padres: [{ id: `c${id}`, nombre: carpeta }, { id: entidad, nombre: entidad }] });
  recibir(db, { archivos: [archivo('a', 'oficio 20260040000100.pdf', `BTE ${n} – 20260040000200`, 'Instituto Distrital de Patrimonio Cultural – IDPC'), archivo('b', 'x.pdf', `Vehículos oficiales y motos – ${n}`, 'Metro'), archivo('c', 'x.pdf', 'Vehículos oficiales – motos', 'IDU')] }, YO);
  assert.deepEqual(db.prepare('SELECT caso_id FROM documentos ORDER BY id').all().map((x) => x.caso_id), [5, null, 4]);
  assert.deepEqual([4, 5].map((n) => estado(db, n)), ['Pendiente de respuesta', 'Respondida']);
});
test('las alcaldías comparten dominio: cada correo va a la suya, y un aviso del mismo día no cierra el caso', () => {
  const db = preparar(), tema = 'compra de vehiculos oficiales y motos';
  db.exec("INSERT INTO entidades VALUES (4,'Alcaldía Local de Usme'),(5,'Alcaldía Local de Suba')");
  for (const [caso, e] of [[6, 4], [7, 5]]) db.exec(`INSERT INTO casos (id,entidad_id,asunto,radicados,estado,prioridad,ultima_actuacion,creado_en) VALUES (${caso},${e},'Compra de vehículos oficiales y motos (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x')`);
  entregar(db, [correo(50, { de: YO, para: ['cdi.usme@gobiernobogota.gov.co', 'cdi.suba@gobiernobogota.gov.co'], asunto: 'Derecho de petición', asuntos: [tema], fecha: '2026-12-15' }),
    correo(51, { de: 'cdi.usme@gobiernobogota.gov.co', asunto: 'Respuesta', asuntos: [tema], fecha: '2026-12-15' }), correo(52, { de: 'salidascdi.suba@gobiernobogota.gov.co', asunto: 'Respuesta', asuntos: [tema], fecha: '2026-12-18' }), correo(53, { de: 'persona@gobiernobogota.gov.co', asunto: 'Respuesta', asuntos: [tema] })]);
  assert.deepEqual([50, 51, 52, 53].map((n) => casosDe(db, n)), [[6, 7], [6], [7], []]);
  assert.deepEqual([6, 7].map((n) => estado(db, n)), ['Pendiente de respuesta', 'Respondida']);
});
test('lo que otra entidad avisa sobre la misma petición va al caso donde se registró, sin cambiarle el estado', () => {
  const db = preparar(), sdqs = 'avisoinformativo_sdqs@alcaldia.gov.co', n = '9000022026';
  db.exec("INSERT INTO casos (id,entidad_id,asunto,radicados,estado,prioridad,ultima_actuacion,creado_en) VALUES (4,1,'Compra de vehículos oficiales y motos (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x')");
  entregar(db, [correo(60, { de: sdqs, asunto: 'Registro exitoso de petición', peticion: n, asignada: 'IDU', asuntos: ['compra de vehiculos oficiales y motos'] }), correo(61, { de: sdqs, asunto: 'Notificación de gestión cierre por no competencia', peticion: n }),
    correo(62, { de: sdqs, asunto: `Respuesta Definitiva [${n}]`, peticion: n, asignada: 'Empresa que no está' }), correo(63, { de: sdqs, asunto: `Respuesta Definitiva [${n}]`, peticion: n, asignada: 'IDU', sinFondo: true }), correo(64, { de: sdqs, asunto: `Traslado [${n}]`, peticion: n, asignada: 'Metro', fecha: '2026-12-22' })]);
  assert.deepEqual([60, 61, 62, 63, 64].map((x) => casosDe(db, x)), [[4], [4], [4], [4], [4]]);
  assert.equal(estado(db, 4), 'Pendiente de respuesta');
  entregar(db, [correo(65, { de: sdqs, asunto: `Respuesta Definitiva [${n}]`, peticion: n, asignada: 'IDU' })]);
  assert.equal(estado(db, 4), 'Respondida');
});
test('lo que dice el oficio por dentro une el correo, y la tutela se reconoce en todas sus formas', async () => {
  const db = preparar();
  db.exec("INSERT INTO casos (id,entidad_id,asunto,radicados,estado,prioridad,ultima_actuacion,creado_en) VALUES (4,1,'Compra de vehículos oficiales y motos (2024–2026)','','Pendiente de respuesta','Alta','2026-10-01','x'),(5,2,'Cruces peligrosos – tutela 2026-3333','','En vía judicial (tutela)','Alta','2026-10-01','x')");
  recibir(db, { correos: [correo(70, { asunto: 'Oficio 2-2026-11111' }), correo(71, { asunto: 'Oficio 2-2026-22222' }), correo(72, { asunto: 'NOTIFICACIÓN TUTELA 11001418900020260333300', de: 'j1@cendoj.ramajudicial.gov.co' })] }, YO);
  assert.deepEqual(((recibir(db, { ids: [] }, YO) as { abrir: string[] }).abrir).includes(id(70)), true);
  recibir(db, { adentro: await abrir([{ id: id(70), texto: 'Asunto: su petición sobre la compra de motos y de vehículos que son oficiales. Cordial saludo.', pdfs: ['bm8gZXMgcGRm'] }, { id: id(71), texto: 'La compra fue en mayo. ' + 'nada '.repeat(60) + 'vehículos oficiales y motos' }]) }, YO);
  recibir(db, { organizar: {} }, YO);
  assert.deepEqual([70, 71, 72].map((x) => casosDe(db, x)), [[4], [], [5]]);
  assert.deepEqual([...tutelasDe('Tutela 11001-40-05-000-2026-11111-00, 4520260222200 y tutela en línea No 4111111')], ['TUTELA-2026-11111', 'TUTELA-2026-2222', 'LINEA-4111111']);
});
