// Shows Folio reminders, also with Folio closed (sent by avisos/worker.js)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  const { title, body, tag } = e.data.json();
  e.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    lang: 'es',
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png'
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window' });
    if (!page) return self.clients.openWindow('./?ver=hoy');
    page.postMessage('hoy');
    return page.focus();
  })());
});
