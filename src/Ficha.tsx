// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CONSULTA } from './consulta.ts';
import { codigo, cuando, dia, enDrive, enGmail, hoy, numeroDe, pedir, type Catalogo, type Detalle, type Yo } from './api.ts';
import { Alerta, ElegirTemas, Plazo } from './Casos.tsx';
import { MarcarPunto } from './Mapa.tsx';

type Props = { id: number; yo: Yo; cat: Catalogo; alCambiar: () => Promise<void>; fallo: (e: unknown) => void };

export function FichaCaso({ id, yo, cat, alCambiar, fallo }: Props) {
  const [c, setC] = useState<Detalle | null>(null), [aviso, setAviso] = useState('');
  const cargar = useCallback(() => pedir<Detalle>(`/casos/${id}`).then(setC, fallo), [id, fallo]);
  useEffect(() => { void cargar(); }, [cargar]);
  const hacer = async (ruta: string, metodo: string, cuerpo: unknown, mensaje: string) => {
    try { await pedir(`/casos/${id}${ruta}`, metodo, cuerpo); setAviso(mensaje); await Promise.all([cargar(), alCambiar()]); return true; }
    catch (e) { setAviso(''); fallo(e); return false; }
  };
  if (!c) return <p className="espera">Cargando…</p>;
  const pistas = [...new Set((c.pista_radicado ?? '').split(/[,;]\s*/).map((r) => r.trim()).filter(Boolean))].slice(0, 6);
  const admin = yo.rol === 'admin' && !CONSULTA, expertos = new Set(c.especialistas.map((e) => e.id));
  const guardar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void hacer('', 'PATCH', { ...f, plazo: Number(f.plazo) }, 'Cambios guardados.');
  };
  const nota = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (await hacer('/notas', 'POST', { texto: new FormData(form).get('texto') }, 'Nota guardada.')) form.reset();
  };
  const unirOtro = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, n = numeroDe(new FormData(form).get('caso'));
    if (await hacer('/unir', 'POST', { caso: n }, `${codigo(n)} quedó dentro de este caso.`)) form.reset();
  };
  const decidir = async (n: number, unir: boolean) => { try { await pedir(`/repetidos/${n}`, 'POST', { unir }); setAviso(unir ? 'Unidos.' : 'Quedan como distintos.'); await Promise.all([cargar(), alCambiar()]); } catch (e) { fallo(e); } };
  const separar = async (n: number) => { try { await pedir(`/casos/${n}/separar`, 'POST'); setAviso(`${codigo(n)} volvió a ser un caso aparte.`); await Promise.all([cargar(), alCambiar()]); } catch (e) { fallo(e); } };
  const sede = async (p: { lat: number; lon: number }) => { try { await pedir('/sedes', 'POST', { ...p, entidad: c.entidad }); setAviso(`Sede de ${c.entidad} guardada.`); await Promise.all([cargar(), alCambiar()]); return true; } catch (e) { fallo(e); return false; } };
  return <article>
    <p><a href="#/casos">← Casos</a></p>
    <header className="ficha-cabeza"><p className="tenue">{codigo(c.id)} · {c.entidad}</p><h1>{c.asunto}</h1>
      <p><Alerta c={c} /> {c.estado}. Último movimiento: {dia(c.ultima_actuacion)}</p>
      {c.estado !== 'Respondida' && <Plazo c={c} />}
      {c.radicados && <p>Radicado: <strong>{c.radicados}</strong></p>}
      <p>{c.temas.map((t) => <span className="ficha" key={t}>{cat.temas.find((x) => x.id === t)?.nombre}</span>)}</p>
      {c.revisar_respuesta && <p className="nota">A este caso le llegó un correo de respuesta y sigue como «Pendiente». Ábrelo abajo y, si respondió todo, cambia el estado.</p>}
    </header>
    {c.principal_id && <p className="nota">Este caso está unido a <a href={`#/caso/${c.principal_id}`}>{codigo(c.principal_id)}</a>. El seguimiento se hace allá. {!CONSULTA && <button className="suave" onClick={() => separar(c.id)}>Separar</button>}</p>}
    {!c.principal_id && <section className="responsable"><p><b>Responsable:</b> {c.responsable ?? 'nadie todavía'}</p>
      {!c.responsable_id && c.especialistas.length > 0 && <p className="tenue">Con prioridad por su skill: {c.especialistas.map((e) => e.nombre).join(', ')}</p>}
      {!CONSULTA && !c.responsable_id && (admin || !expertos.size || expertos.has(yo.id)) && <button onClick={() => hacer('/tomar', 'POST', {}, 'El caso es tuyo.')}>Tomar caso</button>}
      {c.responsable_id === yo.id && <button className="suave" onClick={() => hacer('', 'PATCH', { responsable_id: null }, 'Soltaste el caso.')}>Soltar caso</button>}
      {admin && <label>Asignar a<select value={c.responsable_id ?? ''} onChange={(e) => hacer('', 'PATCH', { responsable_id: e.target.value ? Number(e.target.value) : null }, 'Responsable actualizado.')}>
        <option value="">Nadie</option>
        {expertos.size > 0 && <optgroup label="Tienen la skill">{cat.personas.filter((p) => expertos.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</optgroup>}
        <optgroup label={expertos.size ? 'Otras personas' : 'Personas'}>{cat.personas.filter((p) => !expertos.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</optgroup>
      </select></label>}
    </section>}
    {aviso && <p className="bien" role="status">{aviso}</p>}
    <div className="columnas">
      <section><h2>Seguimiento</h2>
        {c.editable ? <form className="hoja" key={c.actuaciones[0]?.id ?? 0} onSubmit={guardar}>
          <div className="dos"><label>Estado<select name="estado" defaultValue={c.estado}>{cat.estados.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Prioridad<select name="prioridad" defaultValue={c.prioridad}>{cat.prioridades.map((x) => <option key={x}>{x}</option>)}</select></label></div>
          <div className="dos"><label>Última actuación<input type="date" name="ultima_actuacion" defaultValue={c.ultima_actuacion} required /></label>
            <label>Plazo<select name="plazo" defaultValue={c.plazo}><option value={15}>15 días (general)</option><option value={10}>10 días (documentos)</option><option value={30}>30 días (consulta)</option></select></label></div>
          <label>Radicado<input name="radicados" defaultValue={c.radicados} maxLength={200} /></label>
          {pistas.length > 0 && <div><small>En los correos de este caso aparece. Confirma que sea el suyo:</small><p className="acciones">{pistas.map((r) => <button type="button" className="suave" key={r} onClick={() => hacer('', 'PATCH', { radicados: r }, 'Radicado guardado.')}>Usar {r}</button>)}</p></div>}
          <label>Siguiente paso<textarea name="siguiente_paso" rows={2} defaultValue={c.siguiente_paso} /></label>
          <label>Observación<textarea name="observacion" rows={3} defaultValue={c.observacion} /></label>
          <button>Guardar cambios</button>
        </form> : <><p><b>Siguiente paso:</b> {c.siguiente_paso || '—'}</p>{c.observacion && <p><b>Observación:</b> {c.observacion}</p>}{!CONSULTA && <p className="tenue">Para hacer cambios, el caso debe estar a tu nombre.</p>}</>}
        {c.editable && <Temas c={c} cat={cat} guardar={(temas) => hacer('', 'PATCH', { temas }, 'Temas actualizados.')} />}
      </section>
      {!c.principal_id && (!CONSULTA || c.seguimiento) && <section><h2>Próximo seguimiento</h2>
        {c.seguimiento ? <p><b>{dia(c.seguimiento)}</b>{c.seguimiento < hoy() && c.estado !== 'Respondida' && ' · atrasado'}{c.seguimiento_nota && <> · {c.seguimiento_nota}</>}{c.seguimiento_enviado && <><br /><small>Último recordatorio enviado: {cuando(c.seguimiento_enviado)}</small></>}</p> : <p className="tenue">Sin fecha todavía.</p>}
        {c.editable && <Recordatorio key={`${c.seguimiento}${c.seguimiento_correos}${c.seguimiento_nota}`} c={c} listo={Boolean(cat.correo_listo)} hacer={hacer} />}
      </section>}
      {(!CONSULTA || c.actuaciones.length > 0) && <section><h2>Historial</h2>
        {c.editable && <form className="hoja" onSubmit={nota}><label>Agregar nota<textarea name="texto" rows={2} required /></label><button className="suave">Guardar nota</button></form>}
        {c.actuaciones.length ? <ol className="historial">{c.actuaciones.map((a) => <li key={a.id} className={a.tipo}><p>{a.texto}</p><small>{a.quien ?? 'Automático'} · {dia(a.cuando)}</small></li>)}</ol> : <p className="vacio">Todavía no hay movimientos en el CRM.</p>}
      </section>}
      <section><h2>En el mapa</h2><p>{c.lugar ?? 'Todavía sin punto.'}{c.lugar_tipo === 'localidad' && ' (punto aproximado)'}</p>
        {c.editable ? <MarcarPunto key={`${c.lat},${c.lon}`} caso={c} admin={admin} alCaso={(p) => hacer('/ubicacion', 'POST', p, 'Punto guardado.')} alSede={sede} /> : <p><a href="#/mapa">Ver el mapa</a></p>}
      </section>
      {(!CONSULTA || c.lista_posibles.length + c.lista_reportes.length + c.lista_unidos.length > 0) && <section><h2>Repetidos ({c.lista_posibles.length + c.lista_reportes.length + c.lista_unidos.length})</h2>
        {c.lista_posibles.length > 0 && <><h3>Por decidir</h3><ul className="pares">{c.lista_posibles.map((p) => <li key={p.id}><p className="tenue">{p.motivo}</p>
          {p.tipo === 'caso' ? <a href={`#/caso/${p.otro}`}>{codigo(Number(p.otro))}</a> : <a href={enDrive(p.otro)} target="_blank" rel="noreferrer">Archivo del Drive</a>} <strong>{p.asunto}</strong> <small>{p.detalle}</small>
          {c.editable && <p className="acciones"><button onClick={() => decidir(p.id, true)}>{p.tipo === 'caso' ? 'Es el mismo: unir' : 'Es de este caso'}</button><button className="suave" onClick={() => decidir(p.id, false)}>{p.tipo === 'caso' ? 'Son distintos' : 'No es de este caso'}</button></p>}</li>)}</ul></>}
        {c.lista_reportes.length + c.lista_unidos.length > 0 ? <><h3>Ya unidos a este caso</h3><ul className="enlaces">{c.lista_reportes.map((r) => <li key={r.id}>{r.descripcion}<small>Reporte de la app · {dia(r.creado)}{r.direccion && ` · ${r.direccion}`}</small></li>)}
          {c.lista_unidos.map((u) => <li key={u.id}><a href={`#/caso/${u.id}`}>{codigo(u.id)}</a> {u.asunto}<small>{[u.entidad, u.radicados].filter(Boolean).join(' · ')}</small>{c.editable && <button className="suave" onClick={() => separar(u.id)}>Separar</button>}</li>)}</ul></>
          : !c.lista_posibles.length && <p className="vacio">Este caso no tiene repetidos.</p>}
        {c.editable && <details><summary>Unir a mano un caso repetido</summary><form className="hoja" onSubmit={unirOtro}><label>Código del repetido<input name="caso" placeholder="VC-0002" required /></label><button className="suave">Unir a este caso</button></form></details>}
      </section>}
      <section><h2>Documentos del Drive ({c.lista_documentos.filter((d) => d.tipo !== 'Carpeta').length})</h2>
        {c.carpeta_url ? <p><a href={c.carpeta_url} target="_blank" rel="noreferrer">Abrir la carpeta del caso</a></p> : <p className="tenue">Aún sin carpeta en el Drive.</p>}
        <ul className="enlaces">{c.lista_documentos.map((d) => <li key={d.id}><a href={enDrive(d.id)} target="_blank" rel="noreferrer">{d.nombre}</a><small>{d.tipo} · {dia(d.modificado)}</small></li>)}</ul>
      </section>
      <section><h2>Correos ({c.lista_correos.length})</h2>
        {!c.lista_correos.length && <p className="vacio">Ningún correo vinculado.</p>}
        <ul className="enlaces">{c.lista_correos.map((m) => <li key={m.id}>{CONSULTA ? m.asunto : <a href={enGmail(m.id)} target="_blank" rel="noreferrer">{m.asunto}</a>}<small>{m.tipo} · {dia(m.fecha)}{m.remitente && ` · ${m.remitente}`}</small></li>)}</ul>
      </section>
    </div>
  </article>;
}

function Recordatorio({ c, listo, hacer }: { c: Detalle; listo: boolean; hacer: (ruta: string, metodo: string, cuerpo: unknown, mensaje: string) => Promise<boolean> }) {
  const [ocupado, setOcupado] = useState(false), r = c.recordatorio;
  const guardar = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void hacer('/seguimiento', 'POST', Object.fromEntries(new FormData(e.currentTarget)), 'Seguimiento guardado.'); };
  const enviar = async () => {
    if (!r || !confirm(`¿Enviar el recordatorio ahora a ${['los admins', ...r.para].join(', ')}?`)) return;
    setOcupado(true); await hacer('/recordatorio', 'POST', {}, 'Recordatorio enviado.'); setOcupado(false);
  };
  const en = (n: number) => { const f = new Date(Date.parse(hoy()) + n * 86_400_000).toISOString().slice(0, 10); void hacer('/seguimiento', 'POST', { fecha: f }, `Seguimiento guardado para el ${dia(f)}.`); };
  return <><p className="acciones">{([[3, 'En 3 días'], [7, 'En 1 semana'], [15, 'En 15 días']] as const).map(([n, t]) => <button key={n} type="button" className="suave" onClick={() => en(n)}>{t}</button>)}</p>
    <form className="hoja" onSubmit={guardar}>
      <label>Fecha de seguimiento<input type="date" name="fecha" defaultValue={c.seguimiento ?? ''} min={c.seguimiento && c.seguimiento < hoy() ? c.seguimiento : hoy()} required /></label>
      <p className="acciones"><button>Guardar seguimiento</button>{c.seguimiento && <button type="button" className="suave" onClick={() => hacer('/seguimiento', 'POST', {}, 'Seguimiento quitado.')}>Quitar fecha</button>}</p></form>
    {r && <><p className="acciones">{listo && <button disabled={ocupado} onClick={enviar}>{ocupado ? 'Enviando…' : 'Enviar recordatorio ahora'}</button>}
      <a className="boton claro" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/?${new URLSearchParams({ view: 'cm', fs: '1', to: r.para.join(','), su: r.asunto, body: r.texto })}`}>Abrir en Gmail</a></p>
      <details><summary>Ver el mensaje</summary><p className="mensaje"><b>{r.asunto}</b>{'\n\n'}{r.texto}</p></details></>}</>;
}

function Temas({ c, cat, guardar }: { c: Detalle; cat: Catalogo; guardar: (t: number[]) => Promise<boolean> }) {
  const [t, setT] = useState(c.temas);
  return <details><summary>Cambiar temas del caso</summary><ElegirTemas cat={cat} valor={t} cambiar={setT} titulo="Temas" /><button className="suave" onClick={() => guardar(t)}>Guardar temas</button></details>;
}
