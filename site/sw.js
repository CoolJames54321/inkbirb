// Shows a notification when feedback arrives. Only installed by the inbox page.
self.addEventListener('push', e => e.waitUntil((async () => {
  let title = 'New Inkbirb feedback', body = 'Open the inbox to read it.';
  try { const k = await (await (await caches.open('inbox')).match('/key')).text(), d = await (await fetch('/api/inbox', { headers: { authorization: 'Bearer ' + k } })).json(), n = d.items[0]; if (n) { title = { bug: 'Something’s broken', idea: 'New idea', other: 'New message' }[n.kind]; body = n.text.slice(0, 300); } } catch (err) { console.warn(err); }
  await self.registration.showNotification(title, { body, icon: '/img/icon.png', tag: 'feedback', renotify: true });
})()));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => { for (const c of await clients.matchAll({ type: 'window' })) if (new URL(c.url).pathname.startsWith('/inbox')) return c.focus(); return clients.openWindow('/inbox'); })()); });
