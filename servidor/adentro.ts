// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Lee por dentro los correos que siguen sin caso (su texto y sus PDF) para sacar señales: radicados, tema y tutela.
// El texto y los PDF se usan y se olvidan: solo se guardan las señales.
import type { DatabaseSync } from 'node:sqlite';
import { extractText, getDocumentProxy } from 'unpdf';
import { radicadosDe } from '../importar/limpiar.ts';
import { ayudante, buscarEntidad, clave, esRadicado, tutelasDe } from './organizar.ts';

export type Adentro = { id: string; textos: string[] };
const PAGINAS = 4;
/** Lo que mandó el conector → texto. Un PDF escaneado o dañado simplemente no aporta. */
export async function abrir(v: unknown): Promise<Adentro[]> {
  if (!Array.isArray(v)) throw new Error('Los adjuntos llegaron en un formato inesperado.');
  const r: Adentro[] = [];
  for (const x of v.slice(0, 20) as Record<string, unknown>[]) {
    if (typeof x?.id !== 'string' || !/^[0-9a-f]{10,20}$/.test(x.id)) continue;
    const textos = [typeof x.texto === 'string' ? x.texto.slice(0, 20_000) : ''];
    for (const p of Array.isArray(x.pdfs) ? x.pdfs.slice(0, 4) : []) {
      if (typeof p !== 'string') continue;
      try {
        const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(p, 'base64')));
        const { text } = await extractText(pdf, { mergePages: false });
        textos.push(text.slice(0, PAGINAS).join('\n').slice(0, 20_000));
      } catch { /* no se pudo abrir */ }
    }
    r.push({ id: x.id, textos });
  }
  return r;
}
const VACIAS = new Set('para sobre entre desde como derecho peticion solicitud informacion respuesta integral distrito distrital bogota entidad institucional 2024 2025 2026 2027'.split(' '));
const palabras = (t: string) => [...new Set(clave(t).split(' ').filter((w) => w.length >= 4 && !VACIAS.has(w)))];
/** ¿El texto nombra el tema? Todas sus palabras deben salir juntas, en un tramo corto. */
export function nombra(texto: string[], tema: string[]): boolean {
  const tramo = tema.length * 2 + 6, donde = tema.map((w) => texto.flatMap((x, i) => (x === w ? [i] : [])));
  if (donde.some((l) => !l.length)) return false;
  return donde.flat().some((i) => donde.every((l) => l.some((j) => j >= i && j < i + tramo)));
}
export function revisarAdentro(db: DatabaseSync, l: Adentro[]): { revisados: number } {
  const { todas, una, correr } = ayudante(db), buscar = buscarEntidad(db);
  const temas = [...new Set(todas('SELECT DISTINCT asunto FROM casos').map((c) => clave(c.asunto.split(' – ')[0]!)))].map((t) => ({ t, p: palabras(t) })).filter((x) => x.p.length >= 3);
  let revisados = 0;
  for (const c of l) {
    const m = una('SELECT tipo, asunto FROM correos WHERE id = ?', c.id);
    if (!m) continue;
    revisados++;
    const pista = (tipo: string, valor: string) => correr('INSERT OR IGNORE INTO correo_pistas VALUES (?,?,?)', c.id, tipo, valor);
    pista('adentro', '1');
    // El tema y los números de una respuesta están al comienzo del oficio; más abajo se citan otras cosas.
    const comienzo = c.textos.map((t) => t.slice(0, 6000)), dichas = clave(comienzo.join(' ')).split(' ');
    const halladas = temas.filter((x) => nombra(dichas, x.p)), largas = halladas.filter((x) => !halladas.some((y) => y !== x && y.p.length > x.p.length && x.p.every((w) => y.p.includes(w))));
    for (const x of largas.slice(0, 6)) pista('tema', x.t);
    for (const x of new Set(comienzo.flatMap((t) => [...radicadosDe(t.slice(0, 3500))].filter(esRadicado).slice(0, 10)))) pista('codigo', x);
    if (m.tipo === 'Tutela y actuación judicial') {
      const todo = `${m.asunto} ${c.textos.join(' ')}`.replace(/\s+/g, ' ');
      for (const x of [...tutelasDe(todo.slice(0, 8000), true)].slice(0, 4)) pista('codigo', x);
      const e = [...todo.matchAll(/(?:accionad[oa]s?|demandad[oa]s?|contra)\s*:?\s*(?:nombre\s*:?\s*)?(?:la |el )?([^.,;:]{5,90})/gi)].map((x) => buscar(x[1]!)).filter((x) => x !== null);
      if (new Set(e).size === 1) pista('accionada', String(e[0]));
    }
  }
  return { revisados };
}
/** Los que siguen sin caso y nunca se abrieron, del más nuevo al más viejo. */
export const POR_ABRIR = `SELECT id FROM correos m WHERE tipo NOT IN ('Interno del equipo','Enviado por la oficina (otro)') AND NOT EXISTS (SELECT 1 FROM caso_correos k WHERE k.correo_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM correo_pistas p WHERE p.correo_id = m.id AND p.tipo = 'adentro') AND NOT EXISTS (SELECT 1 FROM correo_pistas p WHERE p.correo_id = m.id AND p.tipo = 'leido' AND p.valor = '0') ORDER BY fecha DESC LIMIT 400`;
