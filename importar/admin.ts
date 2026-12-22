// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Crea un admin desde el computador donde está la base. Uso: node importar/admin.ts crm.sqlite "Nombre" usuario archivo-de-la-clave.txt
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { abrirBase } from '../servidor/base.ts';
import { cifrarClave, claveTemporal } from '../servidor/claves.ts';

const [base, nombre, usuario, archivo] = process.argv.slice(2);
if (!base || !nombre || !usuario || !archivo || existsSync(archivo)) throw new Error('Faltan datos o el archivo de la clave ya existe.');
const db = abrirBase(base, join(import.meta.dirname, '..', 'sql', 'esquema.sql')), clave = claveTemporal();
db.prepare("INSERT INTO usuarios (nombre, usuario, clave, rol, creado_en) VALUES (?,?,?,'admin',?)").run(nombre, usuario, cifrarClave(clave), new Date().toISOString());
writeFileSync(archivo, `CRM de Veedurías: primera entrada\nUsuario: ${usuario}\nContraseña temporal: ${clave}\n(Al entrar te pide cambiarla.)\n`, { mode: 0o600 });
console.log(`Admin «${usuario}» creado. La contraseña quedó en el archivo.`);
