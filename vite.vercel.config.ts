// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Une el servidor en un solo archivo para Vercel.
import { defineConfig } from 'vite';
export default defineConfig({ publicDir: false, ssr: { noExternal: true }, build: { ssr: 'servidor/vercel.ts', target: 'node24', outDir: '.vercel/output/functions/crm.func', emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'index.mjs', format: 'es', codeSplitting: false } } } });
