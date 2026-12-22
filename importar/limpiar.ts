// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Reglas de limpieza de los datos del tracker.
const esCodigo = (s: string) => !/^20\d\d[-–]20\d\d$/.test(s) && /\d{4}/.test(s) && /^[A-Z0-9][A-Z0-9-]*$/.test(s);

/** Números de radicado que sirven para reconocer un caso (sin rangos de años como 2024-2026). */
export function radicadosDe(t: string): Set<string> {
  return new Set((t.match(/[A-Z0-9][A-Z0-9-]{6,}/g) ?? []).filter((x) => esCodigo(x) && x.replace(/\D/g, '').length >= 7));
}

/** «Rotación directiva – 2026-401» → asunto «Rotación directiva», radicado «2026-401». */
export function separarAsunto(original: string): { asunto: string; radicados: string[] } {
  const partes = original.trim().replace(/\s+/g, ' ').split(' – '), radicados: string[] = [], resto: string[] = [];
  for (const p of partes) {
    const limpio = p.replace(/^(Radicado|Petición|petición|PQRS|DPC) /, '');
    if (esCodigo(limpio)) radicados.push(limpio); else resto.push(p);
  }
  const asunto = resto.join(' – ') || `Petición ${radicados[0]}`;
  return { asunto: asunto[0]!.toUpperCase() + asunto.slice(1), radicados: [...new Set(radicados)] };
}

const GENERO = /\b(género|mujer(es)?|línea púrpura|feminicidios?|violencias? (sexual|basada))/iu;
const SEGURIDAD = /\b((?<!medida de )seguridad(?! social)|inseguridad|policía|cámaras|cárcel|URI|vigilancia privada|línea 123|autoprotección|justicia)(?![\p{L}])/iu;

/** El tema «Seguridad y género» se separa en dos para poder asignar veedores por skill. Un caso puede tener varios temas. */
export function temasDelCaso(tema: string, texto: string): string[] {
  const g = GENERO.test(texto), s = SEGURIDAD.test(texto), t = new Set<string>();
  if (tema !== 'Seguridad y género') t.add(tema);
  if (g || (tema === 'Seguridad y género' && !s)) t.add('Género');
  if (s || (tema === 'Seguridad y género' && !g)) t.add('Seguridad e inseguridad');
  if (t.size > 1) t.delete('Otros');
  return [...t];
}

const ENTIDADES: [RegExp, string][] = [
  [/^Secretaría De Educación/i, 'Sec. de Educación'], [/^Secretaría Distrital De Integración/i, 'Sec. Integración Social'], [/^Secretaría Jurídica/i, 'Sec. Jurídica Distrital'],
  [/^Secretaría General/i, 'Sec. General Alcaldía Mayor'], [/^Secretaría Distrital De Seguridad/i, 'Sec. Seguridad'], [/^Secretaría Distrital De Hacienda/i, 'Sec. Hacienda'],
  [/^Alcaldía Local De Usaquén/i, 'Alcaldía Local de Usaquén'], [/^Contraloría De Bogotá/i, 'Contraloría de Bogotá'], [/^Instituto Para La Investigación Educativa/i, 'IDEP'],
  [/^Departamento Administrativo Del Servicio C/i, 'DASCD'], [/^Instituto Distrital De Turismo/i, 'IDT'], [/^Secretaría Distrital Del Hábitat/i, 'Sec. del Hábitat'],
  [/^Fondo De Prestaciones/i, 'FONCEP'], [/^Fundación Gilberto/i, 'FUGA'], [/^Secretaría Distrital De Desarrollo Ec/i, 'Sec. Desarrollo Económico'],
  [/^Departamento Administrativo De La Defensoría/i, 'DADEP'], [/^Empresa Metro/i, 'Empresa Metro de Bogotá'], [/^Terminal De Transporte/i, 'Terminal de Transporte'],
  [/^Subred .*Salud Norte/i, 'Subred Norte'], [/^Unidad Administrativa Especial De Rehab/i, 'Unidad de Mantenimiento Vial'], [/^Empresa De Renovación/i, 'RenoBo'],
  [/^Instituto De Desarrollo Urbano/i, 'IDU'], [/^Comisión De Regulación De Agua/i, 'CRA'], [/^Superintendencia De Servicios P/i, 'Superservicios'],
  [/^Agencia Distrital Para La Educación/i, 'ATENEA'], [/^Instituto Distrital De Protección Y Bienes/i, 'IDPYBA'], [/^Consejo Nacional Electoral/i, 'CNE'],
  [/^Fondo De Desarrollo Local De Kennedy/i, 'Alcaldía Local de Kennedy'], [/^Secretaría Distrital De Salud$/i, 'Sec. Salud'],
];
/** Une los nombres cortados o distintos de una misma entidad. Si no es seguro, no adivina. */
export function entidadOficial(n: string | undefined, conocidas: Set<string>): string | null {
  if (!n) return null;
  if (conocidas.has(n)) return n;
  return ENTIDADES.find(([r]) => r.test(n))?.[1] ?? null;
}
