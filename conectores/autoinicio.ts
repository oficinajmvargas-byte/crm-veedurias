// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Deja el CRM encendido siempre en este Mac: arranca al iniciar sesión, sin abrir ninguna app.
// Poner: node conectores/autoinicio.ts poner      Quitar: node conectores/autoinicio.ts quitar
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

const nombre = 'co.veedurias.crm', carpeta = join(homedir(), 'Library', 'LaunchAgents'), archivo = join(carpeta, `${nombre}.plist`), sesion = `gui/${userInfo().uid}`;
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const quitar = () => { try { execFileSync('launchctl', ['bootout', `${sesion}/${nombre}`], { stdio: 'ignore' }); } catch { /* no estaba puesto */ } };
if (process.argv[2] === 'poner') {
  const registro = join(homedir(), 'Library', 'Logs', 'crm-veedurias.log');
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(archivo, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${nombre}</string>
<key>ProgramArguments</key><array><string>${x(process.execPath)}</string><string>${x(join(import.meta.dirname, '..', 'servidor', 'local.ts'))}</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>30</integer>
<key>StandardOutPath</key><string>${x(registro)}</string><key>StandardErrorPath</key><string>${x(registro)}</string>
</dict></plist>\n`);
  quitar(); execFileSync('launchctl', ['bootstrap', sesion, archivo]);
  console.log('Listo: el CRM queda encendido y arranca solo.');
} else if (process.argv[2] === 'quitar') { quitar(); rmSync(archivo, { force: true }); console.log('Quitado.'); }
else console.log('Usa: poner o quitar');
