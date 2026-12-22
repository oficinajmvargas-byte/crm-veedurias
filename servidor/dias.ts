// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Días hábiles de Colombia: sin sábados, domingos ni festivos (Ley 51 de 1983).
const DIA = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const ms = (f: string) => Date.parse(`${f}T00:00:00Z`);

export const hoyBogota = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d);

function pascua(a: number): number {
  const g = a % 19, c = Math.floor(a / 100), h = (c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 19 * g + 15) % 30;
  const i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - g) / 11));
  const j = (a + Math.floor(a / 4) + i + 2 - c + Math.floor(c / 4)) % 7, l = i - j;
  const mes = 3 + Math.floor((l + 40) / 44);
  return Date.UTC(a, mes - 1, l + 28 - 31 * Math.floor(mes / 4));
}
const cache = new Map<number, Set<string>>();
export function festivos(a: number): Set<string> {
  let s = cache.get(a);
  if (s) return s;
  const lunes = (t: number) => t + ((8 - new Date(t).getUTCDay()) % 7) * DIA;
  const p = pascua(a);
  s = new Set([
    ...[[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].map(([m, d]) => iso(Date.UTC(a, m! - 1, d))),
    ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => iso(lunes(Date.UTC(a, m! - 1, d)))),
    ...[-3, -2, 43, 64, 71].map((n) => iso(p + n * DIA)),
  ]);
  cache.set(a, s);
  return s;
}
/** Días hábiles transcurridos después de `desde`, hasta `hasta` incluido. */
export function diasHabiles(desde: string, hasta: string): number {
  let n = 0;
  for (let t = ms(desde) + DIA; t <= ms(hasta); t += DIA) {
    const f = iso(t), d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6 && !festivos(Number(f.slice(0, 4))).has(f)) n++;
  }
  return n;
}

export function alerta(estado: string, dias: number, plazo: number): string {
  switch (estado) {
    case 'Respondida': return 'Al día';
    case 'En vía judicial (tutela)': return 'En tutela';
    case 'Respuesta parcial': return 'Reiterar';
    case 'Carpeta vacía': return 'Subir documentos';
    case 'Trasladada por competencia': return 'Seguir en otra entidad';
    case 'Por verificar': return 'Verificar';
    default: return dias > plazo ? 'Vencida' : plazo - dias <= 3 ? 'Por vencer' : 'En término';
  }
}
