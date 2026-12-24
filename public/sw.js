/* BitBudget service worker — shell resilience; API always network-first. */
const CACHE = "bitbudget-shell-v1"
const SHELL = ["/", "/icon.svg", "/apple-icon.svg", "/manifest.webmanifest"]

function cacheResponse(request, response) {
  if (!response || !response.ok) return
  const copy = response.clone()
  caches.open(CACHE).then((cache) => cache.put(request, copy))
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith("/api/")) return

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          cacheResponse(event.request, response)
          return response
        })
        .catch(async () => {
          const shell = await caches.match("/")
          if (shell) return shell
          return caches.match(event.request)
        }),
    )
    return
  }

  if (event.request.destination === "script" || event.request.destination === "style") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          cacheResponse(event.request, response)
          return response
        })
        .catch(() => caches.match(event.request)),
    )
  }
})

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {}
  const title = data.title || "bitbudget"
  const options = {
    body: data.body || "Time to log your spending!",
    icon: "/icon-vanilla.svg",
    badge: "/icon-vanilla.svg",
    data: { url: data.url || "/" },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const url = event.notification.data?.url || "/"
  event.waitUntil(clients.openWindow(url))
})