// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CONSULTA, fechaDatos } from './consulta.ts';
import { dia, ErrorApi, pedir, type Caso, type Catalogo, type Yo } from './api.ts';
import { Sueltos, Veedores } from './Admin.tsx';
import { Metricas } from './Analisis.tsx';
import { Avisos } from './Avisos.tsx';
import { FichaCaso } from './Ficha.tsx';
import { MapaCasos } from './Mapa.tsx';
import { Casos, NuevoCaso, olvidarFiltros, ParaMi } from './Casos.tsx';

const LOGO = `${import.meta.env.BASE_URL}logo.png`;
const leerRuta = () => location.hash.replace(/^#\/?/, '') || 'casos';

export function App() {
  const [yo, setYo] = useState<Yo | null | undefined>(undefined);
  const [cat, setCat] = useState<Catalogo | null>(null);
  const [casos, setCasos] = useState<Caso[] | null>(null);
  const [error, setError] = useState('');
  const [ruta, setRuta] = useState(leerRuta);

  const fallo = useCallback((e: unknown) => {
    if (e instanceof ErrorApi && e.estado === 401) setYo(null);
    else setError(e instanceof Error ? e.message : 'Algo falló.');
  }, []);
  const entrar = useCallback(() => pedir<Yo>('/yo').then(setYo, (e) => { setYo(null); if (e instanceof ErrorApi && e.estado !== 401) setError(e.message); }), []);
  const cargar = useCallback(async () => {
    try {
      const [c, l] = await Promise.all([pedir<Catalogo>('/catalogo'), pedir<Caso[]>('/casos')]);
      setCat(c); setCasos(l); setError('');
    } catch (e) { fallo(e); }
  }, [fallo]);

  useEffect(() => { void entrar(); const f = () => { setRuta(leerRuta()); setError(''); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, [entrar]);
  const listo = yo && !yo.debe_cambiar;
  useEffect(() => { if (listo) void cargar(); }, [listo, cargar]);

  if (yo === undefined) return <p className="espera">Cargando…</p>;
  if (!yo) return <Entrada alEntrar={entrar} aviso={error} />;
  if (yo.debe_cambiar) return <CambiarClave alCambiar={entrar} obligatorio />;
  const salir = async () => { await pedir('/salir', 'POST').catch(() => undefined); olvidarFiltros(); setCasos(null); setYo(null); location.hash = ''; };
  const admin = yo.rol === 'admin';
  const partes = ruta.split('/'), pantalla = partes[0]!;
  const enlaces: [string, string][] = [['casos', 'Casos'], ['mapa', 'Mapa'], ['para-mi', 'Procesos'], ...(CONSULTA ? [['metricas', 'Análisis']] as [string, string][] : admin ? [['metricas', 'Análisis'], ['veedores', 'Usuarios'], ['sin-caso', 'Sin caso']] as [string, string][] : [])];

  return <>
    <header className="barra">
      <a className="marca" href="#/casos"><img src={LOGO} alt="José Manuel Vargas" /><span>Veedurías</span></a>
      <nav aria-label="Principal">{enlaces.map(([r, n]) => <a key={r} href={`#/${r}`} aria-current={pantalla === r || (r === 'casos' && pantalla === 'caso') ? 'page' : undefined}>{n}</a>)}</nav>
      <div className="cuenta">{CONSULTA ? <span>Datos al {dia(fechaDatos())}</span> : <a href="#/clave">{yo.nombre} · {admin ? 'Admin' : 'Veedor'}</a>}<button className="suave" onClick={salir}>Salir</button></div>
    </header>
    <main>
      {error && <p className="error" role="alert">{error} <button className="suave" onClick={() => setError('')}>Cerrar</button></p>}
      {pantalla === 'clave' && !CONSULTA ? <CambiarClave alCambiar={() => { location.hash = '#/casos'; }} />
        : !cat || !casos ? <p className="espera">Cargando casos…</p>
        : pantalla === 'caso' ? <FichaCaso key={partes[1]} id={Number(partes[1])} yo={yo} cat={cat} alCambiar={cargar} fallo={fallo} />
        : pantalla === 'nuevo' && !CONSULTA ? <NuevoCaso cat={cat} alCrear={async (id) => { await cargar(); location.hash = `#/caso/${id}`; }} />
        : pantalla === 'mapa' ? <MapaCasos cat={cat} casos={casos} />
        : pantalla === 'para-mi' ? <ParaMi yo={yo} cat={cat} casos={casos} avisos={CONSULTA ? null : <Avisos cat={cat} />} />
        : admin && pantalla === 'metricas' ? <Metricas cat={cat} casos={casos} fallo={fallo} alCambiar={cargar} />
        : admin && !CONSULTA && pantalla === 'veedores' ? <Veedores yo={yo} cat={cat} alCambiar={async () => { await cargar(); await entrar(); }} fallo={fallo} />
        : admin && !CONSULTA && pantalla === 'sin-caso' ? <Sueltos fallo={fallo} alCambiar={cargar} />
        : <Casos cat={cat} casos={casos} />}
    </main>
  </>;
}

function Entrada({ alEntrar, aviso }: { alEntrar: () => Promise<unknown>; aviso: string }) {
  const [error, setError] = useState(aviso), [ocupado, setOcupado] = useState(false);
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setOcupado(true); setError('');
    try { await pedir('/entrar', 'POST', { usuario: f.get('usuario'), clave: f.get('clave') }); await alEntrar(); }
    catch (x) { setError((x as Error).message); setOcupado(false); }
  };
  return <main className="afiche"><div className="afiche-titulo"><p className="cinta">Veeduría ciudadana juvenil, Bogotá</p><h1>Seguimiento de veedurías</h1></div>
    <div className="puerta"><img src={LOGO} alt="José Manuel Vargas" />
    <form onSubmit={enviar}>
      {!CONSULTA && <label>Usuario<input name="usuario" autoComplete="username" autoCapitalize="none" required /></label>}
      <label>Contraseña<input name="clave" type="password" autoComplete="current-password" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
    </form></div></main>;
}

function CambiarClave({ alCambiar, obligatorio = false }: { alCambiar: () => unknown; obligatorio?: boolean }) {
  const [error, setError] = useState('');
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('nueva') !== f.get('otra')) { setError('Las dos contraseñas nuevas no son iguales.'); return; }
    try { await pedir('/clave', 'POST', { actual: f.get('actual'), nueva: f.get('nueva') }); await alCambiar(); } catch (x) { setError((x as Error).message); }
  };
  return <section className="puerta"><h1>{obligatorio ? 'Crea tu contraseña' : 'Cambiar contraseña'}</h1>
    {obligatorio && <p>Entraste con una contraseña temporal. Cámbiala para continuar.</p>}
    <form onSubmit={enviar}>
      <label>Contraseña actual<input name="actual" type="password" autoComplete="current-password" required /></label>
      <label>Contraseña nueva (mínimo 10 caracteres)<input name="nueva" type="password" autoComplete="new-password" minLength={10} required /></label>
      <label>Repite la nueva<input name="otra" type="password" autoComplete="new-password" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button>Guardar</button>
    </form></section>;
}
