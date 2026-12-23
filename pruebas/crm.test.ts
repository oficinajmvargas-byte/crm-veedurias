// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { test } from 'node:test';
import { alerta, atender } from '../servidor/api.ts';
import { abrirBase } from '../servidor/base.ts';
import { cifrarClave } from '../servidor/claves.ts';
import { diasHabiles, festivos } from '../servidor/dias.ts';
import { avisosDelMac, marcarEnviado, pendientes } from '../servidor/recordatorios.ts';
import { esPublico, respaldar, volcar } from '../servidor/respaldo.ts';
import { mandarPush } from '../servidor/push.ts';
import { recibirDrive, recibirReportes, revisarExistentes, sugerir } from '../servidor/unir.ts';
import { radicadosDe, separarAsunto, temasDelCaso } from '../importar/limpiar.ts';

const ESQUEMA = join(import.meta.dirname, '..', 'sql', 'esquema.sql');
function preparar(archivo = ':memory:') {
  const db = abrirBase(archivo, ESQUEMA), h = cifrarClave('clave-de-prueba');
  db.exec("INSERT INTO entidades VALUES (1,'IDU'); INSERT INTO temas VALUES (1,'Género'),(2,'Salud');");
  for (const [n, r] of [['jefa', 'admin'], ['ana', 'veedor'], ['luis', 'veedor']]) db.prepare('INSERT INTO usuarios (nombre,usuario,clave,rol,debe_cambiar,creado_en) VALUES (?,?,?,?,0,?)').run(n!, n!, h, r!, 'x');
  db.exec(`INSERT INTO usuario_temas VALUES (2,1); INSERT INTO casos (id,entidad_id,asunto,estado,prioridad,ultima_actuacion,creado_en) VALUES (1,1,'a','Pendiente de respuesta','Alta','2026-10-01','x'),(2,1,'b','Pendiente de respuesta','Baja','2026-10-01','x');
    INSERT INTO caso_temas VALUES (1,1),(2,2);`);
  return db;
}
const entrar = (db: ReturnType<typeof preparar>, usuario: string) => atender(db, { metodo: 'POST', ruta: '/entrar', cuerpo: { usuario, clave: 'clave-de-prueba' }, token: null }).token!;

test('festivos y días hábiles de Colombia', () => {
  assert.deepEqual([...festivos(2026)].sort(), ['2026-01-01', '2026-01-12', '2026-03-23', '2026-04-02', '2026-04-03', '2026-05-01', '2026-05-18', '2026-06-08', '2026-06-15', '2026-06-29', '2026-07-20', '2026-08-07', '2026-08-17', '2026-10-12', '2026-11-02', '2026-11-16', '2026-12-08', '2026-12-25']);
  assert.equal(diasHabiles('2026-12-04', '2026-12-09'), 2);
  assert.equal(diasHabiles('2026-12-04', '2026-12-04'), 0);
  assert.equal(alerta('Pendiente de respuesta', 15, 15), 'Por vencer');
  assert.equal(alerta('Pendiente de respuesta', 16, 15), 'Vencida');
});
test('limpieza de asuntos, radicados y temas', () => {
  assert.deepEqual(separarAsunto('Canal Callejas – 2026ER000001'), { asunto: 'Canal Callejas', radicados: ['2026ER000001'] });
  assert.equal(separarAsunto('2026BAER0000001').asunto, 'Petición 2026BAER0000001');
  assert.equal(radicadosDe('Rotación 2024-2026').size, 0);
  assert.deepEqual(temasDelCaso('Seguridad y género', 'Línea Púrpura y Línea 123'), ['Género', 'Seguridad e inseguridad']);
});
test('solo los admin ven métricas y manejan veedores', () => {
  const db = preparar(), ana = entrar(db, 'ana'), jefa = entrar(db, 'jefa');
  const va = (token: string | null, metodo: string, ruta: string, cuerpo = {}) => atender(db, { metodo, ruta, cuerpo, token }).estado;
  for (const [m, r] of [['GET', '/metricas'], ['GET', '/usuarios'], ['POST', '/usuarios'], ['PATCH', '/usuarios/2'], ['POST', '/temas'], ['GET', '/sueltos'], ['POST', '/vincular']] as const) {
    assert.equal(va(ana, m, r, { rol: 'admin', nombre: 'x' }), 403, `${m} ${r}`); assert.equal(va(null, m, r), 401);
  }
  assert.equal(va(jefa, 'GET', '/metricas'), 200);
  assert.equal(va(jefa, 'POST', '/usuarios', { nombre: 'Sol', usuario: 'sol', rol: 'veedor', temas: [1] }), 200);
  assert.equal(va(jefa, 'PATCH', '/usuarios/2', { temas: [] }), 200);
  assert.equal(va(jefa, 'PATCH', '/usuarios/1', { rol: 'veedor' }), 409);
  assert.equal(va(jefa, 'GET', '/metricas'), 200, 'el último admin sigue siendo admin');
});
test('«Sin caso» no muestra videos, guiones ni la firma', () => {
  const db = preparar(), jefa = entrar(db, 'jefa');
  for (const [id, nombre, tipo, carpeta] of [['a', 'oficio.pdf', 'PDF', 'Respuesta'], ['b', 'clip.mov', 'Video', 'Video 1'], ['c', 'Guiones.pdf', 'PDF', 'Guion videos'], ['d', 'Firma.png', 'Imagen', 'Mi unidad'], ['e', 'x', 'Carpeta', null], ['f', 'foto.png', 'Imagen', null]] as const) db.prepare('INSERT INTO documentos (id,nombre,tipo,carpeta) VALUES (?,?,?,?)').run(id, nombre, tipo, carpeta);
  const r = atender(db, { metodo: 'GET', ruta: '/sueltos', cuerpo: {}, token: jefa }) as any;
  assert.deepEqual((r.cuerpo ?? r.datos).documentos.map((x: any) => x.id).sort(), ['a', 'f']);
});
test('la skill da prioridad para tomar el caso', () => {
  const db = preparar(), ana = entrar(db, 'ana'), luis = entrar(db, 'luis');
  const va = (token: string, metodo: string, ruta: string, cuerpo = {}) => atender(db, { metodo, ruta, cuerpo, token }).estado;
  assert.equal(va(luis, 'POST', '/casos/1/tomar'), 409);
  assert.equal(va(ana, 'POST', '/casos/1/tomar'), 200);
  assert.equal(va(luis, 'POST', '/casos/2/tomar'), 200, 'sin especialista lo toma cualquiera');
  assert.equal(va(luis, 'PATCH', '/casos/1', { estado: 'Respondida' }), 403);
  assert.equal(va(ana, 'PATCH', '/casos/1', { responsable_id: 3 }), 403);
  assert.equal(va(ana, 'PATCH', '/casos/1', { estado: 'Respondida' }), 200);
});
test('bloquea después de varias contraseñas equivocadas', () => {
  const db = preparar(), intento = (clave: string) => atender(db, { metodo: 'POST', ruta: '/entrar', cuerpo: { usuario: 'ana', clave }, token: null }).estado;
  for (let i = 0; i < 8; i++) assert.equal(intento('mala'), 401);
  assert.equal(intento('clave-de-prueba'), 429);
});
const reporte = (id: string, x = {}) => ({ id, tipo: 'alumbrado', descripcion: 'Poste apagado', lat: 4.7, lon: -74.05, direccion: 'Calle 1', creado: '2026-12-01T10:00:00Z', ...x });
test('muchos reportes del mismo problema quedan en un solo caso, con registro', () => {
  const db = preparar(), n = (s: string) => (db.prepare(s).get() as { n: number }).n;
  const l = [reporte('a'), reporte('b', { lat: 4.7005 }), reporte('lejos', { lat: 4.72 }), reporte('otro', { tipo: 'basuras' }), reporte('viejo', { creado: '2026-08-01T10:00:00Z' }), reporte('r1', { tipo: 'robo_persona' }), reporte('r2', { tipo: 'robo_persona' })];
  assert.equal(recibirReportes(db, l).casos, 6);
  assert.equal(recibirReportes(db, l).nuevos, 0, 'volver a leer no duplica');
  assert.equal(n('SELECT count(*) n FROM casos'), 8);
  assert.equal(n("SELECT count(*) n FROM registro WHERE fuente='app'"), 7);
  const m = atender(db, { metodo: 'GET', ruta: '/metricas', cuerpo: {}, token: entrar(db, 'jefa') }).datos as { repetidos: { veces: number; asunto: string }[]; inicios: Record<string, string>; correos: unknown[] };
  assert.equal(Object.keys(m.inicios).length, 8); assert.ok(Object.values(m.inicios).every((f) => /^\d{4}-\d\d-\d\d$/.test(f))); assert.ok(Array.isArray(m.correos));
  assert.deepEqual(m.repetidos.map((r) => [r.veces, r.asunto]), [[2, 'Alumbrado público dañado – Calle 1']]);
});
test('el Drive se une por carpeta o radicado y no crea casos', () => {
  const db = preparar();
  db.exec("UPDATE casos SET carpeta_url='https://drive.google.com/drive/folders/C1' WHERE id=1; UPDATE casos SET radicados='2026ER000001' WHERE id=2");
  const a = (id: string, nombre: string, padres: { id: string; nombre: string }[] = []) => ({ id, nombre, tipo: 'PDF', modificado: '2026-12-01', padres });
  const l = [a('d1', 'x.pdf', [{ id: 'S', nombre: 'Anexos' }, { id: 'C1', nombre: 'Caso' }]), a('d2', 'Respuesta 2026ER000001.pdf'), a('d3', 'foto.pdf')];
  assert.deepEqual(recibirDrive(db, l), { nuevos: 3, unidos: 2, sugeridos: 0, sin_caso: 1, terminados: 1 });
  assert.equal(recibirDrive(db, l).nuevos, 0);
  assert.deepEqual((db.prepare('SELECT caso_id FROM documentos ORDER BY id').all() as { caso_id: number }[]).map((x) => x.caso_id), [1, 2, null]);
  assert.equal((db.prepare('SELECT count(*) n FROM casos').get() as { n: number }).n, 2);
});
test('unir y separar a mano, sin perder nada', () => {
  const db = preparar(), jefa = entrar(db, 'jefa'), luis = entrar(db, 'luis');
  const va = (t: string, metodo: string, ruta: string, cuerpo = {}) => atender(db, { metodo, ruta, cuerpo, token: t });
  va(jefa, 'POST', '/casos/2/notas', { texto: 'nota del repetido' });
  assert.equal(va(luis, 'POST', '/casos/1/unir', { caso: 2 }).estado, 403);
  assert.equal(va(jefa, 'POST', '/casos/1/unir', { caso: 1 }).estado, 400);
  assert.equal(va(jefa, 'POST', '/casos/1/unir', { caso: 2 }).estado, 200);
  assert.equal((va(jefa, 'GET', '/casos').datos as unknown[]).length, 1);
  assert.ok((va(jefa, 'GET', '/casos/1').datos as { actuaciones: { texto: string }[] }).actuaciones.some((a) => a.texto === 'nota del repetido'));
  assert.equal(va(jefa, 'PATCH', '/casos/2', { estado: 'Respondida' }).estado, 409);
  assert.equal(va(jefa, 'POST', '/casos/2/separar').estado, 200);
  assert.equal((va(jefa, 'GET', '/casos').datos as unknown[]).length, 2);
  assert.equal(va(luis, 'GET', '/registro').estado, 403);
});
test('los posibles repetidos se deciden dentro del caso', () => {
  const db = preparar(), jefa = entrar(db, 'jefa'), luis = entrar(db, 'luis');
  sugerir(db, 'caso', 1, '2', 'Se parecen');
  const ver = (id: number) => atender(db, { metodo: 'GET', ruta: `/casos/${id}`, cuerpo: {}, token: jefa }).datos as { posibles: number; veces: number; lista_posibles: { id: number; otro: string }[] };
  assert.equal(ver(1).lista_posibles[0]!.otro, '2'); assert.equal(ver(2).lista_posibles[0]!.otro, '1'); assert.equal(ver(2).posibles, 1);
  const decidir = (token: string) => atender(db, { metodo: 'POST', ruta: `/repetidos/${ver(1).lista_posibles[0]!.id}`, cuerpo: { unir: true }, token }).estado;
  assert.equal(decidir(luis), 403); assert.equal(decidir(jefa), 200);
  assert.equal(ver(1).veces, 2); assert.equal(ver(1).posibles, 0);
});
test('avisa antes de crear un caso repetido y recuerda si es distinto', () => {
  const db = preparar(), jefa = entrar(db, 'jefa');
  const crear = (x = {}) => atender(db, { metodo: 'POST', ruta: '/casos', token: jefa, cuerpo: { entidad: 'IDU', asunto: 'Puente peatonal Portal Norte', radicados: '2026-1234567', fecha: '2026-12-01', temas: [1], ...x } });
  assert.equal(crear().estado, 200);
  const r = crear({ asunto: 'Otra cosa' });
  assert.equal(r.estado, 409);
  const id = (r.datos as { repetidos: { id: number }[] }).repetidos[0]!.id;
  assert.deepEqual(crear({ unir_a: id }).datos, { id });
  assert.equal(crear({ aparte: true }).estado, 200);
  assert.deepEqual(revisarExistentes(db), { unidos: 0, sugeridos: 0 });
});
test('un usuario nuevo solo se crea con el código del correo', () => {
  const db = preparar(), jefa = entrar(db, 'jefa');
  const va = (ruta: string, cuerpo: Record<string, unknown>) => atender(db, { metodo: 'POST', ruta, cuerpo, token: jefa });
  const r = va('/usuarios', { nombre: 'Sol', usuario: 'sol', rol: 'veedor', temas: [1] }), pendiente = (r.datos as { pendiente: number }).pendiente;
  assert.ok(!JSON.stringify(r.datos).includes('codigo') && r.tarea?.tipo === 'correo');
  const codigo = /confirmación: (\d{6})/.exec(r.tarea!.tipo === 'correo' ? r.tarea!.texto : '')![1]!;
  assert.equal(va('/usuarios/confirmar', { pendiente, codigo: codigo === '000000' ? '111111' : '000000' }).estado, 400);
  assert.equal(entrar(db, 'sol'), undefined);
  assert.equal(va('/usuarios/confirmar', { pendiente, codigo }).estado, 200);
  assert.equal(va('/usuarios/confirmar', { pendiente, codigo }).estado, 410);
});
test('el recordatorio sale una sola vez, el día anterior', () => {
  const db = preparar(), jefa = entrar(db, 'jefa'), luis = entrar(db, 'luis'), dia = '2031-03-10', a = (h: string) => new Date(`2031-03-09T${h}:00-05:00`);
  const va = (token: string, ruta: string, cuerpo = {}) => atender(db, { metodo: 'POST', ruta, cuerpo, token });
  assert.equal(va(luis, '/casos/1/seguimiento', { fecha: dia, correos: 'a@b.co' }).estado, 403);
  assert.equal(va(jefa, '/casos/1/seguimiento', { fecha: '2020-01-01' }).estado, 400);
  assert.equal(va(jefa, '/casos/1/seguimiento', { fecha: dia, correos: 'mal' }).estado, 400);
  assert.equal(va(jefa, '/casos/1/recordatorio').estado, 400, 'sin fecha ni correo no se envía');
  assert.equal(va(jefa, '/casos/1/seguimiento', { fecha: dia, correos: 'A@b.co; c@d.co', nota: 'Llamar' }).estado, 200);
  assert.equal(pendientes(db, a('06:30')).length, 0);
  assert.equal(pendientes(db, new Date('2031-03-08T10:00:00-05:00')).length, 0);
  const [p] = pendientes(db, a('07:05'));
  assert.deepEqual(p!.para, ['a@b.co', 'c@d.co']); assert.match(p!.texto, /10 de marzo de 2031[\s\S]*Llamar/);
  marcarEnviado(db, p!, null);
  assert.equal(pendientes(db, a('08:00')).length, 0);
  va(jefa, '/casos/1/seguimiento', { fecha: '2031-03-11', correos: 'a@b.co' });
  assert.equal(pendientes(db, new Date('2031-03-11T09:00:00-05:00')).length, 1, 'con fecha nueva vuelve a quedar pendiente');
  assert.equal(va(jefa, '/casos/1/seguimiento', {}).estado, 200);
  assert.equal(pendientes(db, new Date('2031-03-11T09:00:00-05:00')).length, 0);
});
test('el computador avisa el día anterior, una vez por fecha', () => {
  const db = preparar(), jefa = entrar(db, 'jefa');
  atender(db, { metodo: 'POST', ruta: '/casos/1/seguimiento', cuerpo: { fecha: '2031-03-10', nota: 'Llamar' }, token: jefa });
  const el = (f: string) => avisosDelMac(db, new Date(`${f}:00-05:00`));
  assert.equal(el('2031-03-08T10:00').length, 0); assert.equal(el('2031-03-09T06:00').length, 0);
  const [a] = el('2031-03-09T07:10'); assert.match(a!.titulo, /mañana/); assert.match(a!.cuerpo, /VC-0001.*Llamar/);
  assert.equal(el('2031-03-09T09:00').length, 0); assert.equal(el('2031-03-10T09:00').length, 0, 'no se repite');
  atender(db, { metodo: 'POST', ruta: '/casos/1/seguimiento', cuerpo: { fecha: '2031-03-20' }, token: jefa });
  assert.match(el('2031-03-21T09:00')[0]!.titulo, /atrasado/, 'con el computador apagado, avisa al encenderlo');
});
test('cada persona recibe sus avisos y se olvidan los navegadores que ya no existen', async () => {
  const db = preparar(), jefa = entrar(db, 'jefa'), luis = entrar(db, 'luis'), llegaron: string[] = [];
  const va = (token: string, ruta: string, cuerpo = {}) => atender(db, { metodo: 'POST', ruta, cuerpo, token }).estado;
  const sus = (endpoint: string) => ({ suscripcion: { endpoint, keys: { p256dh: 'B'.repeat(80), auth: 'a'.repeat(22) } } });
  for (const malo of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.malo.co/x', 'nada']) assert.equal(va(jefa, '/avisos', sus(malo)), 400);
  assert.equal(va(jefa, '/avisos', sus('https://fcm.googleapis.com/jefa')), 200);
  assert.equal(va(luis, '/avisos', sus('https://wns2-bn1p.notify.windows.com/luis')), 200);
  va(jefa, '/casos/1/seguimiento', { fecha: '2031-03-10' });
  const mandar = (h: string, falla = 0) => mandarPush(db, async (d) => { if (falla) throw Object.assign(new Error(), { statusCode: falla }); llegaron.push(JSON.parse(d).endpoint); }, new Date(`2031-03-${h}:00-05:00`));
  await mandar('09T06:00'); assert.equal(llegaron.length, 0);
  await mandar('09T08:00'); await mandar('10T09:00');
  assert.deepEqual(llegaron, ['https://fcm.googleapis.com/jefa'], 'el veedor no recibe casos ajenos y nadie recibe dos veces');
  va(jefa, '/casos/1/seguimiento', { fecha: '2031-03-12' });
  await mandar('11T08:00', 410);
  assert.equal((db.prepare('SELECT count(*) n FROM suscripciones').get() as { n: number }).n, 1);
});
test('la copia diaria llega al repositorio, se puede restaurar y no lleva contraseñas', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'crm-prueba-')), git = (...a: string[]) => execFileSync('/usr/bin/git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const repo = join(dir, 'remoto.git'), obra = join(dir, 'obra');
    git('init', '-q', '--bare', '-b', 'main', repo); git('init', '-q', '-b', 'main', obra);
    writeFileSync(join(obra, 'codigo.txt'), 'no tocar'); git('-C', obra, 'add', '.'); git('-C', obra, '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'uno'); git('-C', obra, 'push', '-q', repo, 'main');
    const db = preparar(), jefa = entrar(db, 'jefa'), c = { repo, rama: 'main', carpeta: 'datos' }, dia = (n: number) => new Date(`2031-03-${n}T10:00:00-05:00`);
    atender(db, { metodo: 'POST', ruta: '/casos/1/notas', cuerpo: { texto: "Comilla ' y\nsalto; ñ" }, token: jefa });
    const versiones = () => Number(git('-C', repo, 'rev-list', '--count', 'main'));
    await respaldar(db, c, dia(10)); assert.equal(versiones(), 2);
    await respaldar(db, c, dia(10)); await respaldar(db, c, dia(11)); assert.equal(versiones(), 2, 'sin cambios no crea otra versión');
    assert.equal(git('-C', repo, 'show', 'main:codigo.txt'), 'no tocar');
    const sql = git('-C', repo, 'show', 'main:datos/crm.sql');
    const clave = (db.prepare("SELECT clave FROM usuarios WHERE usuario = 'jefa'").get() as { clave: string }).clave;
    assert.ok(!sql.includes(clave)); assert.ok(!sql.includes('INSERT INTO "sesiones"'));
    const otra = new DatabaseSync(':memory:'); otra.exec(sql);
    assert.equal((otra.prepare("SELECT texto FROM actuaciones WHERE tipo = 'nota'").get() as { texto: string }).texto, "Comilla ' y\nsalto; ñ");
    assert.equal(volcar(otra).split('\n').filter((x) => !x.startsWith('INSERT INTO "fuentes"')).join('\n'), sql);
    assert.equal(atender(otra, { metodo: 'POST', ruta: '/entrar', cuerpo: { usuario: 'jefa', clave: 'clave-de-prueba' }, token: null }).estado, 401);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('el radicado se puede completar y solo se sugiere el de correos recibidos', () => {
  const db = preparar(), jefa = entrar(db, 'jefa'), va = (metodo: string, ruta: string, cuerpo = {}) => atender(db, { metodo, ruta, cuerpo, token: jefa });
  db.exec("INSERT INTO correos (id,fecha,tipo,asunto,radicados) VALUES ('m1','2026-10-02','Petición enviada','x','111'),('m2','2026-10-03','Traslado','y','2026-99'); INSERT INTO caso_correos VALUES (1,'m1'),(1,'m2')");
  const pista = () => (va('GET', '/casos/1').datos as { pista_radicado: string | null }).pista_radicado;
  assert.equal(pista(), '2026-99');
  assert.equal(va('PATCH', '/casos/1', { radicados: 'er-2026-5' }).estado, 200);
  assert.equal(pista(), null); assert.equal((va('GET', '/casos/1').datos as { radicados: string }).radicados, 'ER-2026-5');
});
test('la copia no se guarda en un repositorio público', async () => {
  const con = (status: number) => (async () => new Response(null, { status })) as typeof fetch, repo = 'git@github.com:cuenta/datos.git';
  assert.equal(await esPublico(repo, con(200)), true); assert.equal(await esPublico(repo, con(404)), false);
  await assert.rejects(esPublico(repo, con(500)));
});
test('la versión de consulta va cifrada y sin datos personales', async () => {
  const { abrir, cerrar, llaveDe } = await import('../src/consulta.ts'), { claveNueva, limpiar } = await import('../importar/consulta.ts');
  assert.equal(limpiar('Escribir a ana.p@correo.com o al 300 123 4567, C.C. 1.020.333.444, rad. 20261234567890'), 'Escribir a [correo] o al [celular], C.C. [número], rad. 20261234567890');
  const p = { fecha: '2026-12-22', catalogo: {}, casos: [{ asunto: 'Asunto reservado' }], detalles: {}, metricas: {} } as never, clave = claveNueva(), b = await cerrar(p, clave), sal = b.slice(0, 16);
  assert.ok(!Buffer.from(b).includes('reservado'));
  assert.deepEqual(await abrir(b, await llaveDe(clave.toUpperCase().replaceAll('-', ' '), sal)), p);
  await assert.rejects(llaveDe('otra', sal).then((k) => abrir(b, k)));
});
