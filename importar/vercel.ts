// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Completa la carpeta que se publica en Vercel (.vercel/output) después de compilar. Lo usa `npm run vercel`.
import { cpSync, rmSync, writeFileSync } from 'node:fs';
const SALIDA = '.vercel/output';
rmSync(`${SALIDA}/static`, { recursive: true, force: true });
cpSync('dist', `${SALIDA}/static`, { recursive: true });
writeFileSync(`${SALIDA}/functions/crm.func/package.json`, '{"type":"module"}');
writeFileSync(`${SALIDA}/functions/crm.func/.vc-config.json`, JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60, regions: ['iad1'] }));
writeFileSync(`${SALIDA}/config.json`, JSON.stringify({ version: 3, routes: [
  { src: '/(.*)', headers: { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', 'strict-transport-security': 'max-age=31536000' }, continue: true },
  { src: '/api/(.*)', dest: '/crm?ruta=$1' },
  { handle: 'filesystem' },
  { src: '/(.*)', dest: '/index.html' },
], crons: [{ path: '/api/diario', schedule: '10 12 * * *' }] }, null, 1));
