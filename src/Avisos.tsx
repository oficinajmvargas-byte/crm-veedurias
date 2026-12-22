// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Botón para activar los avisos en este computador. Una vez activados no muestra nada; se quitan desde los permisos del navegador.
import { useEffect, useState } from 'react';
import { pedir, type Catalogo } from './api.ts';

const puede = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function Avisos({ cat }: { cat: Catalogo }) {
  const [falta, setFalta] = useState(false), [ocupado, setOcupado] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    if (cat.avisos_mac || !puede()) return;
    // Al volver a entrar se guarda de nuevo: así quedan a nombre de quien usa ahora este computador.
    void (async () => {
      const s = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (s) await pedir('/avisos', 'POST', { suscripcion: s.toJSON() }); else setFalta(true);
    })().catch(() => setFalta(true));
  }, [cat.avisos_mac]);
  if (!falta) return null;
  const activar = async () => {
    setOcupado(true); setError('');
    try {
      if (await Notification.requestPermission() !== 'granted') throw new Error();
      await navigator.serviceWorker.register('/avisos.js');
      const r = await navigator.serviceWorker.ready, s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(cat.clave_avisos!) });
      await pedir('/avisos', 'POST', { suscripcion: s.toJSON() });
      await r.showNotification('Avisos activados', { body: 'Te avisaremos un día antes de cada seguimiento.', icon: '/icono.png' });
      setFalta(false);
    } catch { setError('No se pudo activar. Revisa el permiso de notificaciones de esta página e inténtalo otra vez.'); }
    setOcupado(false);
  };
  return <div className="avisos"><p><button disabled={ocupado} onClick={activar}>{ocupado ? 'Activando…' : 'Activar avisos'}</button></p>{error && <p className="error" role="alert">{error}</p>}</div>;
}
