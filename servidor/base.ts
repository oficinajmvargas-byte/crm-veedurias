// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export function abrirBase(archivo: string, esquema?: string): DatabaseSync {
  const db = new DatabaseSync(archivo);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = DELETE;');
  if (esquema) db.exec(readFileSync(esquema, 'utf8'));
  return db;
}
