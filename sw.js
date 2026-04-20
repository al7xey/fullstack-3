const VERSION = 'v5';
const SHELL_CACHE = `todo-notes-shell-${VERSION}`;
const CONTENT_CACHE = `todo-notes-content-${VERSION}`;

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.json',
  '/content/home.html',
  '/content/about.html',
  '/socket.io/socket.io.js',
  '/icons/favicon.ico',
  '/icons/favicon-16x16.png',
  '/icons/favicon-32x32.png',
  '/icons/favicon-48x48.png',
  '/icons/favicon-64x64.png',
  '/icons/favicon-128x128.png',
  '/icons/favicon-256x256.png',
  '/icons/favicon-512x512.png',
  '/icons/icon-152x152.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== CONTENT_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname.startsWith('/content/') && url.pathname.endsWith('.html')) {
    event.respondWith(networkFirst(request, CONTENT_CACHE, '/content/home.html'));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(cacheFirst(new Request('/index.html'), SHELL_CACHE, '/index.html'));
    return;
  }

  if (isShellAsset(url.pathname)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }

  event.respondWith(networkFirst(request, CONTENT_CACHE));
});

self.addEventListener('push', (event) => {
  let payload = {};

  if (event.data) {
    try {
      payload = event.data.json();
    } catch (error) {
      payload = { body: event.data.text() };
    }
  }

  const reminderId = payload.reminderId || null;
  const title = payload.title || 'Todo Notes';

  const options = {
    body: payload.body || 'Новое уведомление',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/favicon-64x64.png',
    data: {
      url: payload.url || '/#home',
      reminderId
    }
  };

  if (reminderId) {
    options.actions = [
      {
        action: 'snooze',
        title: 'Отложить на 5 минут'
      }
    ];
  }

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const data = notification.data || {};
  const urlToOpen = data.url || '/#home';

  notification.close();

  if (event.action === 'snooze' && data.reminderId) {
    event.waitUntil(handleSnooze(data.reminderId, urlToOpen));
    return;
  }

  event.waitUntil(focusOrOpen(urlToOpen));
});

function isShellAsset(pathname) {
  if (SHELL_ASSETS.includes(pathname)) {
    return true;
  }

  return /\.(css|js|json|png|ico)$/i.test(pathname);
}

async function cacheFirst(request, cacheName, fallbackPath) {
  const cache = await caches.open(cacheName);
  const cachedResponse = await cache.match(request);

  if (cachedResponse) {
    return cachedResponse;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    if (fallbackPath) {
      const fallback = await cache.match(fallbackPath);
      if (fallback) {
        return fallback;
      }
    }

    throw error;
  }
}

async function networkFirst(request, cacheName, fallbackPath) {
  const cache = await caches.open(cacheName);

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cachedResponse = await cache.match(request);
    if (cachedResponse) {
      return cachedResponse;
    }

    if (fallbackPath) {
      const fallback = await cache.match(fallbackPath);
      if (fallback) {
        return fallback;
      }

      const shellCache = await caches.open(SHELL_CACHE);
      const shellFallback = await shellCache.match(fallbackPath);
      if (shellFallback) {
        return shellFallback;
      }
    }

    throw error;
  }
}

async function handleSnooze(reminderId, urlToOpen) {
  try {
    await fetch('/snooze?reminderId=' + encodeURIComponent(reminderId), {
      method: 'POST'
    });
  } catch (error) {
    console.error('Snooze request failed', error);
  }

  await focusOrOpen(urlToOpen);
}

async function focusOrOpen(url) {
  const allClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true
  });

  for (const client of allClients) {
    if ('focus' in client) {
      await client.focus();
      return client;
    }
  }

  if (self.clients.openWindow) {
    return self.clients.openWindow(url);
  }

  return null;
}



