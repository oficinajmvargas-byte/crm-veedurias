// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Avisos del Mac donde corre el CRM. Llegan aunque la página esté cerrada.
import { execFile } from 'node:child_process';

/** El texto va como argumento, nunca dentro del código, para que un asunto no pueda ejecutar nada. */
export function avisoMac(titulo: string, cuerpo: string): Promise<void> {
  return new Promise((bien, mal) => execFile('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv) sound name "Glass"', '-e', 'end run', titulo.slice(0, 120), cuerpo.slice(0, 240)],
    { timeout: 15_000 }, (e) => (e ? mal(e) : bien())));
}
