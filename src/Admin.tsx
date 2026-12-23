// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { dia, enDrive, enGmail, pedir, plano, type Catalogo, type Correo, type Documento, type Yo } from './api.ts';
import { ElegirTemas } from './Casos.tsx';

type Usuario = { id: number; nombre: string; usuario: string; rol: 'admin' | 'veedor'; activo: number; debe_cambiar: number; abiertos: number; temas: number[] };

export function Veedores({ yo, cat, alCambiar, fallo }: { yo: Yo; cat: Catalogo; alCambiar: () => Promise<void>; fallo: (e: unknown) => void }) {
  const [lista, setLista] = useState<Usuario[] | null>(null), [temas, setTemas] = useState<number[]>([]), [clave, setClave] = useState<{ quien: string; clave: string } | null>(null), [pendiente, setPendiente] = useState<number | null>(null), [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(() => pedir<Usuario[]>('/usuarios').then(setLista, fallo), [fallo]);
  useEffect(() => { void cargar(); }, [cargar]);
  const cambiar = async (u: Usuario, cuerpo: unknown) => {
    try { const r = await pedir<{ clave_temporal?: string }>(`/usuarios/${u.id}`, 'PATCH', cuerpo); if (r.clave_temporal) setClave({ quien: u.usuario, clave: r.clave_temporal }); await Promise.all([cargar(), alCambiar()]); }
    catch (e) { fallo(e); }
  };
  const crear = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setOcupado(true);
    try {
      const r = await pedir<{ pendiente?: number; usuario?: string; clave_temporal?: string }>('/usuarios', 'POST', { ...f, temas });
      form.reset(); setTemas([]);
      if (r.clave_temporal) { setClave({ quien: r.usuario!, clave: r.clave_temporal }); scrollTo(0, 0); await Promise.all([cargar(), alCambiar()]); } else setPendiente(r.pendiente!);
    } catch (x) { fallo(x); }
    setOcupado(false);
  };
  const confirmar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try { const r = await pedir<{ usuario: string; clave_temporal: string }>('/usuarios/confirmar', 'POST', { pendiente, codigo: new FormData(e.currentTarget).get('codigo') }); setPendiente(null); setClave({ quien: r.usuario, clave: r.clave_temporal }); await Promise.all([cargar(), alCambiar()]); } catch (x) { fallo(x); }
  };
  const nuevoTema = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    try { await pedir('/temas', 'POST', { nombre: new FormData(form).get('nombre') }); form.reset(); await alCambiar(); } catch (x) { fallo(x); }
  };
  return <><h1>Usuarios</h1>
    {clave && <p className="nota" role="status">Contraseña temporal de <b>{clave.quien}</b>: <code>{clave.clave}</code><br />Cópiala ahora: no se vuelve a mostrar. Al entrar le pide cambiarla. <button className="suave" onClick={() => setClave(null)}>Ya la copié</button></p>}
    <ul className="personas">{lista?.map((u) => <li key={u.id} className={u.activo ? '' : 'inactivo'}>
      <div><strong>{u.nombre}</strong> <small>@{u.usuario} · {u.rol === 'admin' ? 'Admin' : 'Veedor'}{!u.activo && ' · desactivado'} · {u.abiertos} {u.abiertos === 1 ? 'caso abierto' : 'casos abiertos'}</small>
        <p>{u.temas.length ? cat.temas.filter((t) => u.temas.includes(t.id)).map((t) => <span className="ficha" key={t.id}>{t.nombre}</span>) : <span className="tenue">Sin skills</span>}</p></div>
      <details><summary>Editar</summary>
        <ElegirTemas cat={cat} valor={u.temas} cambiar={(t) => cambiar(u, { temas: t })} titulo="Skills (se guardan al marcar)" />
        <p className="acciones">{u.id !== yo.id && <><button className="suave" onClick={() => cambiar(u, { rol: u.rol === 'admin' ? 'veedor' : 'admin' })}>{u.rol === 'admin' ? 'Quitar admin' : 'Volver admin'}</button>
          <button className="suave" onClick={() => cambiar(u, { reiniciar_clave: true })}>Nueva contraseña temporal</button>
          <button className="suave" onClick={() => { if (!u.activo || confirm(`¿Desactivar a ${u.nombre}? Sus casos abiertos quedan sin responsable.`)) void cambiar(u, { activo: !u.activo }); }}>{u.activo ? 'Desactivar' : 'Activar'}</button></>}</p>
      </details></li>)}</ul>
    <div className="columnas">{pendiente ? <form className="hoja" onSubmit={confirmar}><h2>Confirma el usuario nuevo</h2><p>Enviamos un código de 6 números a los correos de los admins. Vence en 30 minutos.</p><label>Código<input name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></label><p className="acciones"><button>Confirmar y crear</button><button type="button" className="suave" onClick={() => setPendiente(null)}>Cancelar</button></p></form> : <form className="hoja" onSubmit={crear}><h2>Crear usuario</h2><p className="tenue">{cat.usuarios_sin_codigo ? 'Al crearlo verás una contraseña temporal para entregarle a la persona.' : 'Se crea cuando confirmes el código que llega por correo.'}</p>
      <label>Nombre<input name="nombre" required /></label>
      <div className="dos"><label>Usuario (sin espacios)<input name="usuario" autoCapitalize="none" autoComplete="off" pattern="[A-Za-z0-9._\-]{3,60}" required /></label>
        <label>Nivel<select name="rol" defaultValue="veedor"><option value="veedor">Veedor</option><option value="admin">Admin</option></select></label></div>
      <ElegirTemas cat={cat} valor={temas} cambiar={setTemas} titulo="Skills: tendrá prioridad en estos temas" /><button disabled={ocupado}>{cat.usuarios_sin_codigo ? (ocupado ? 'Creando…' : 'Crear usuario') : ocupado ? 'Enviando código…' : 'Enviar código'}</button></form>}
    <form className="hoja" onSubmit={nuevoTema}><h2>Agregar un tema</h2><p className="tenue">Los temas sirven para clasificar casos y como skills.</p><label>Nombre del tema<input name="nombre" maxLength={80} required /></label><button className="suave">Agregar</button></form></div></>;
}

export function Sueltos({ fallo, alCambiar }: { fallo: (e: unknown) => void; alCambiar: () => Promise<void> }) {
  const [d, setD] = useState<{ correos: Correo[]; documentos: Documento[] } | null>(null), [ver, setVer] = useState<'correos' | 'espera' | 'documentos'>('correos'), [q, setQ] = useState(''), [tipo, setTipo] = useState(''), [cuantos, setCuantos] = useState(50);
  const cargar = useCallback(() => pedir<{ correos: Correo[]; documentos: Documento[] }>('/sueltos').then(setD, fallo), [fallo]);
  useEffect(() => { void cargar(); }, [cargar]);
  if (!d) return <p className="espera">Cargando…</p>;
  const porUnir = d.correos.filter((c) => !c.guardado), enEspera = d.correos.filter((c) => c.guardado);
  const filas = ver !== 'documentos' ? (ver === 'espera' ? enEspera : porUnir).map((c) => ({ id: c.id, titulo: c.asunto, tipo: c.tipo, extra: [c.entidad, c.remitente], fecha: c.fecha, url: enGmail(c.id) }))
    : d.documentos.map((x) => ({ id: x.id, titulo: x.nombre, tipo: x.tipo, extra: [x.carpeta], fecha: x.modificado, url: enDrive(x.id) }));
  const lista = filas.filter((f) => (!tipo || f.tipo === tipo) && plano(`${f.titulo} ${f.extra.join(' ')}`).includes(plano(q)));
  const vincular = async (e: FormEvent<HTMLFormElement>, id: string) => {
    e.preventDefault();
    const n = Number(String(new FormData(e.currentTarget).get('caso')).replace(/\D/g, ''));
    try { await pedir('/vincular', 'POST', { tipo: ver !== 'documentos' ? 'correo' : 'documento', id, caso: n }); await Promise.all([cargar(), alCambiar()]); } catch (x) { fallo(x); }
  };
  const mostrar = (v: typeof ver) => { setVer(v); setTipo(''); setCuantos(50); };
  return <><h1>Sin caso</h1><p>Correos y archivos que no están en ningún caso. Escribe el código del caso para vincularlos.</p>
    <div className="vistas"><button aria-pressed={ver === 'correos'} onClick={() => mostrar('correos')}>Correos <b>{porUnir.length}</b></button><button aria-pressed={ver === 'espera'} onClick={() => mostrar('espera')}>Por identificar <b>{enEspera.length}</b></button><button aria-pressed={ver === 'documentos'} onClick={() => mostrar('documentos')}>Archivos del Drive <b>{d.documentos.length}</b></button></div>
    {ver === 'espera' && <p className="tenue">Están guardados en el caso «Correos por identificar» de su entidad: traen un número, pero no dicen de qué petición son. Pasan solos a su caso cuando llega algo que lo aclare, o puedes vincularlos aquí.</p>}
    <div className="filtros"><label className="ancho">Buscar<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <label>Tipo<select value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="">Todos</option>{[...new Set(filas.map((f) => f.tipo))].sort().map((t) => <option key={t}>{t}</option>)}</select></label></div>
    <ul className="enlaces sueltos">{lista.slice(0, cuantos).map((f) => <li key={f.id}><div><a href={f.url} target="_blank" rel="noreferrer">{f.titulo}</a><small>{[f.tipo, dia(f.fecha), ...f.extra].filter(Boolean).join(' · ')}</small></div>
      <form onSubmit={(e) => vincular(e, f.id)}><input name="caso" aria-label="Código del caso" placeholder="VC-0001" required /><button className="suave">Vincular</button></form></li>)}</ul>
    {lista.length > cuantos && <button className="suave mas" onClick={() => setCuantos(cuantos + 100)}>Ver más ({lista.length - cuantos})</button>}</>;
}
