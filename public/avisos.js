// © 2026 Valentina Balanta. Todos los derechos reservados. Uso sujeto a LICENSE.
// Recibe los avisos aunque el CRM esté cerrado y abre el caso al tocarlos.
addEventListener('push', (e) => {
  const a = e.data.json();
  e.waitUntil(registration.showNotification(a.titulo, { body: a.cuerpo, icon: '/icono.png', tag: a.ruta, data: a.ruta }));
});
addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL('/' + e.notification.data, location.origin).href;
  e.waitUntil(clients.matchAll({ type: 'window' }).then(async (l) => { const v = l[0]; if (!v) return clients.openWindow(url); await v.navigate(url).catch(() => clients.openWindow(url)); return v.focus(); }));
});
