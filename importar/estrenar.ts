// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Sube la base por primera vez. Uso: DATABASE_URL=… node importar/estrenar.ts crm.sqlite. No reemplaza una base que ya exista.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { almacenNeon } from '../servidor/almacen.ts';
import { empacar } from '../servidor/nube.ts';
const tmp = mkdtempSync(join(tmpdir(), 'crm-estreno-')), copia = join(tmp, 'crm.sqlite');
try {
  const origen = new DatabaseSync(process.argv[2]!, { readOnly: true });
  await backup(origen, copia); origen.close();
  const db = new DatabaseSync(copia);
  // Las sesiones y los navegadores del CRM anterior no pasan.
  db.exec('DELETE FROM sesiones; DELETE FROM intentos; DELETE FROM suscripciones; DELETE FROM usuarios_por_confirmar; VACUUM;');
  const casos = (db.prepare('SELECT count(*) n FROM casos').get() as { n: number }).n; db.close();
  const a = almacenNeon(process.env.DATABASE_URL!);
  await a.crear();
  console.log((await a.estrenar(await empacar(readFileSync(copia)))) ? `Base cargada: ${casos} casos.` : 'Ya había una base: no se cambió nada.');
} finally { rmSync(tmp, { recursive: true, force: true }); }
