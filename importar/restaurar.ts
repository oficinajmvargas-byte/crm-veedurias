// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Vuelve a crear la base desde la copia del repositorio. Uso: node importar/restaurar.ts crm.sql crm-nueva.sqlite claves-nuevas.txt
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { cifrarClave, claveTemporal } from '../servidor/claves.ts';

const [copia, base, claves] = process.argv.slice(2);
if (!copia || !base || !claves || existsSync(base) || existsSync(claves)) throw new Error('Faltan datos, o la base o el archivo de claves ya existen.');
const db = new DatabaseSync(base);
db.exec(readFileSync(copia, 'utf8'));
const l = (db.prepare("SELECT id, usuario FROM usuarios WHERE rol = 'admin' AND activo = 1").all() as { id: number; usuario: string }[]).map((u) => {
  const clave = claveTemporal();
  db.prepare('UPDATE usuarios SET clave = ?, debe_cambiar = 1 WHERE id = ?').run(cifrarClave(clave), u.id);
  return `Usuario: ${u.usuario}\nContraseña temporal: ${clave}\n`;
});
writeFileSync(claves, l.join('\n'), { mode: 0o600 });
console.log('Base restaurada. Las contraseñas nuevas de los admins quedaron en el archivo; ellos pueden dar una nueva a los veedores.');
