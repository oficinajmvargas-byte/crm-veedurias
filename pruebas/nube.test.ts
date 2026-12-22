// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { abrirBase } from '../servidor/base.ts';
import { cifrarClave } from '../servidor/claves.ts';
import { crearNube, empacar, type Almacen, type Extras } from '../servidor/nube.ts';

const RUTA = join(import.meta.dirname, '..', 'sql', 'esquema.sql'), ESQUEMA = readFileSync(RUTA, 'utf8');
async function memoria() {
  const tmp = mkdtempSync(join(tmpdir(), 'crm-prueba-')), f = join(tmp, 'a.sqlite'), db = abrirBase(f, RUTA), h = cifrarClave('clave-de-prueba');
  db.exec("INSERT INTO entidades VALUES (1,'IDU'); INSERT INTO temas VALUES (1,'Género');");
  for (const [n, r] of [['jefa', 'admin'], ['ana', 'veedor']]) db.prepare('INSERT INTO usuarios (nombre,usuario,clave,rol,debe_cambiar,creado_en) VALUES (?,?,?,?,0,?)').run(n!, n!, h, r!, 'x');
  db.exec("INSERT INTO casos (id,entidad_id,asunto,estado,prioridad,ultima_actuacion,creado_en) VALUES (1,1,'a','Pendiente de respuesta','Alta','2026-10-01','x'); INSERT INTO caso_temas VALUES (1,1);");
  db.close();
  let version = 1, datos: Uint8Array = await empacar(readFileSync(f)), guardadas = 0;
  rmSync(tmp, { recursive: true });
  const espera = () => new Promise((r) => setTimeout(r, 3));
  const a: Almacen = { version: async () => { await espera(); return version; }, leer: async () => { await espera(); return { version, datos }; },
    guardar: async (antes, d) => { await espera(); if (antes !== version) return false; version++; datos = d; guardadas++; return true; } };
  return { a, guardadas: () => guardadas };
}
const nubeDe = (a: Almacen, extras: Partial<Extras> = {}) => crearNube(a, { conexiones: {}, ...extras }, ESQUEMA);
const entrar = async (n: ReturnType<typeof nubeDe>, usuario: string) => (await n.ejecutar({ metodo: 'POST', ruta: '/entrar', cuerpo: { usuario, clave: 'clave-de-prueba' }, token: null })).token!;

test('en internet no se pierden cambios hechos al mismo tiempo desde dos servidores', async () => {
  const { a } = await memoria(), x = nubeDe(a), y = nubeDe(a), jefa = await entrar(x, 'jefa');
  const r = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? x : y).ejecutar({ metodo: 'POST', ruta: '/casos/1/notas', cuerpo: { texto: `nota ${i}` }, token: jefa })));
  assert.deepEqual(r.map((q) => q.estado), Array(10).fill(200));
  const d = (await y.ejecutar({ metodo: 'GET', ruta: '/casos/1', cuerpo: {}, token: jefa })).datos as { actuaciones: { texto: string }[] };
  assert.deepEqual(d.actuaciones.map((k) => k.texto).sort(), Array.from({ length: 10 }, (_, i) => `nota ${i}`));
  x.cerrar(); y.cerrar();
});
test('leer no guarda nada, y el veedor no entra a lo del admin', async () => {
  const { a, guardadas } = await memoria(), n = nubeDe(a), ana = await entrar(n, 'ana'), antes = guardadas();
  const ver = async (ruta: string, token: string | null = ana) => (await n.ejecutar({ metodo: 'GET', ruta, cuerpo: {}, token })).estado;
  assert.deepEqual([await ver('/casos'), await ver('/usuarios'), await ver('/metricas'), await ver('/casos', null)], [200, 403, 403, 401]);
  assert.equal(guardadas(), antes);
  n.cerrar();
});
test('un usuario nuevo pide el código del correo; si el correo falla no se crea', async () => {
  const { a } = await memoria(), textos: string[] = [];
  const n = nubeDe(a, { correo: async (_c, _a, t) => { textos.push(t); } }), jefa = await entrar(n, 'jefa');
  const nuevo = { nombre: 'Luz', usuario: 'luz', rol: 'veedor', temas: [1] };
  const p = (await n.ejecutar({ metodo: 'POST', ruta: '/usuarios', cuerpo: nuevo, token: jefa })).datos as { pendiente: number };
  const codigo = /confirmación: (\d{6})/.exec(textos[0]!)![1]!;
  const r = await n.ejecutar({ metodo: 'POST', ruta: '/usuarios/confirmar', cuerpo: { pendiente: p.pendiente, codigo }, token: jefa });
  assert.equal(r.estado, 200); assert.equal((r.datos as { usuario: string }).usuario, 'luz');
  const sin = nubeDe(a);
  assert.equal((await sin.ejecutar({ metodo: 'POST', ruta: '/usuarios', cuerpo: { ...nuevo, usuario: 'otra' }, token: jefa })).estado, 502);
  assert.equal(await sin.conBase((d) => (d.prepare('SELECT count(*) n FROM usuarios_por_confirmar').get() as { n: number }).n), 0);
  n.cerrar(); sin.cerrar();
});
test('sin código, solo un admin crea usuarios y recibe la contraseña temporal', async () => {
  const { a } = await memoria(), n = nubeDe(a, { conexiones: { usuarios_sin_codigo: true } }), jefa = await entrar(n, 'jefa'), ana = await entrar(n, 'ana');
  const crear = (usuario: string, token: string) => n.ejecutar({ metodo: 'POST', ruta: '/usuarios', cuerpo: { nombre: 'Luz', usuario, rol: 'veedor', temas: [1] }, token });
  assert.equal((await crear('intrusa', ana)).estado, 403);
  const r = await crear('luz', jefa), clave = (r.datos as { clave_temporal: string }).clave_temporal;
  assert.equal(r.estado, 200);
  const luz = await n.ejecutar({ metodo: 'POST', ruta: '/entrar', cuerpo: { usuario: 'luz', clave }, token: null });
  assert.equal((await n.ejecutar({ metodo: 'GET', ruta: '/casos', cuerpo: {}, token: luz.token! })).estado, 403, 'primero cambia la contraseña');
  n.cerrar();
});
