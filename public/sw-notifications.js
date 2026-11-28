self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : 'New notification from VeriBox' };
  }

  const title = payload.title || 'VeriBox';
  const body = payload.body || 'You have a new update in VeriBox.';
  const tag = payload.tag || 'veribox-push-' + Date.now();
  const url = payload.url || (payload.data && payload.data.url) || '/';

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    silent: false,
    requireInteraction: Boolean(payload.requireInteraction),
    vibrate: [180, 70, 220],
    data: {
      url,
      ...(payload.data || {}),
    },
  };

  event.waitUntil(
    self.registration.showNotification(title, options).then(() =>
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({
            type: 'VERIBOX_PUSH_RECEIVED',
            payload: { title, body, tag, data: options.data },
          });
        }
      })
    )
  );
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const data = (notification && notification.data) || {};
  notification.close();

  const targetUrl =
    typeof data.url === 'string' && data.url.startsWith('/')
      ? new URL(data.url, self.location.origin).href
      : self.location.origin + '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.postMessage({
              type: 'VERIBOX_NOTIFICATION_CLICK',
              data,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
