// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import '@fontsource/anton/latin.css';
import '@fontsource-variable/dm-sans/wght.css';
import './estilos.css';
createRoot(document.getElementById('raiz')!).render(<StrictMode><App /></StrictMode>);
