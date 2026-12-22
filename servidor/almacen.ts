// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Guarda la base del CRM en Postgres (Neon): una fila con la versión actual y una copia por día de las últimas dos semanas.
import { neon } from '@neondatabase/serverless';
import type { Almacen } from './nube.ts';

const DIAS_COPIA = 14;
export function almacenNeon(url: string) {
  const sql = neon(url);
  const bytes = (v: unknown) => new Uint8Array(Buffer.from(String(v), 'base64'));
  const almacen: Almacen = {
    version: async () => Number((await sql`SELECT version FROM crm_base WHERE id = 1`)[0]!.version),
    leer: async () => { const f = (await sql`SELECT version, encode(datos, 'base64') datos FROM crm_base WHERE id = 1`)[0]!; return { version: Number(f.version), datos: bytes(f.datos) }; },
    guardar: async (antes, datos) => (await sql`UPDATE crm_base SET version = version + 1, datos = decode(${Buffer.from(datos).toString('base64')}, 'base64'), cuando = now() WHERE id = 1 AND version = ${antes} RETURNING version`).length === 1,
  };
  return { ...almacen,
    crear: async () => { await sql`CREATE TABLE IF NOT EXISTS crm_base (id int PRIMARY KEY CHECK (id = 1), version bigint NOT NULL, datos bytea NOT NULL, cuando timestamptz NOT NULL DEFAULT now())`; await sql`CREATE TABLE IF NOT EXISTS crm_copias (dia date PRIMARY KEY, datos bytea NOT NULL)`; },
    /** Primera carga. No toca una base que ya exista. */
    estrenar: async (datos: Uint8Array) => (await sql`INSERT INTO crm_base (id, version, datos) VALUES (1, 1, decode(${Buffer.from(datos).toString('base64')}, 'base64')) ON CONFLICT DO NOTHING RETURNING version`).length === 1,
    copiar: async () => { await sql`INSERT INTO crm_copias SELECT (now() AT TIME ZONE 'America/Bogota')::date, datos FROM crm_base WHERE id = 1 ON CONFLICT (dia) DO UPDATE SET datos = excluded.datos`; await sql`DELETE FROM crm_copias WHERE dia < (now() AT TIME ZONE 'America/Bogota')::date - ${DIAS_COPIA}::int`; } };
}
