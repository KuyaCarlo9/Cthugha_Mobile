const CACHE_NAME = "cthugha-afss-cache-v2";
const PRECACHE_URLS = ["/", "/index.html", "/manifest.json", "/manifest.webmanifest", "/icon.svg"];

function isCacheableResponse(response) {
  return Boolean(
    response && response.status === 200 && (response.type === "basic" || response.type === "cors"),
  );
}

function extractAssetUrlsFromHtml(htmlText, baseUrl) {
  const urls = new Set();
  const attrRegex = /(?:src|href)=["']([^"']+)["']/gi;
  let match = attrRegex.exec(htmlText);
  while (match !== null) {
    const raw = match[1];
    if (raw && !raw.startsWith("data:") && !raw.startsWith("mailto:") && !raw.startsWith("#")) {
      try {
        const resolved = new URL(raw, baseUrl);
        if (resolved.origin === self.location.origin) {
          urls.add(resolved.pathname + resolved.search);
        }
      } catch {
        // Ignore malformed URLs in HTML attributes
      }
    }
    match = attrRegex.exec(htmlText);
  }
  return Array.from(urls);
}

async function precacheShellAndDiscoveredAssets() {
  const cache = await caches.open(CACHE_NAME);

  await Promise.allSettled(
    PRECACHE_URLS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: "no-cache" });
        if (isCacheableResponse(response)) {
          await cache.put(url, response.clone());
        }
      } catch {
        // Best-effort precache for individual static shell entries
      }
    }),
  );

  // Discover and precache built Vite JS/CSS assets referenced by /index.html
  // so offline reloads work even immediately after initial SW registration.
  try {
    const htmlResponse = (await cache.match("/index.html")) || (await cache.match("/"));
    if (htmlResponse) {
      const htmlText = await htmlResponse.clone().text();
      const discoveredUrls = extractAssetUrlsFromHtml(htmlText, self.location.origin);
      await Promise.allSettled(
        discoveredUrls.map(async (assetUrl) => {
          try {
            const existing = await cache.match(assetUrl);
            if (!existing) {
              const assetResponse = await fetch(assetUrl);
              if (isCacheableResponse(assetResponse)) {
                await cache.put(assetUrl, assetResponse.clone());
              }
            }
          } catch {
            // Ignore individual asset fetch failures during install
          }
        }),
      );
    }
  } catch {
    // Ignore HTML parsing errors
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(precacheShellAndDiscoveredAssets());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function handleNavigationRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    return (
      (await cache.match(request)) ||
      (await cache.match("/index.html")) ||
      (await cache.match("/")) ||
      Response.error()
    );
  }
}

async function handleAssetRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    return (await cache.match(request)) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") {
    return;
  }

  let requestUrl;
  try {
    requestUrl = new URL(event.request.url);
  } catch {
    return;
  }

  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  if (event.request.mode === "navigate" || event.request.destination === "document") {
    event.respondWith(handleNavigationRequest(event.request));
    return;
  }

  event.respondWith(handleAssetRequest(event.request));
});
