/*
 * Ouvre l'appli sans réseau. Les cartes téléchargées, elles, sont lues par src/map/fonds.ts.
 * vite.config.ts écrit ce fichier dans dist/ et y remplit la version et la liste des fichiers.
 */
const APP = 'trace-appli-__VERSION__'
const FILES = __FILES__

addEventListener('install', (e) => {
  const all = FILES.map((f) => new Request(f, { cache: 'reload' }))
  e.waitUntil(caches.open(APP).then((c) => c.addAll(all)).then(() => skipWaiting()))
})

addEventListener('activate', (e) => {
  const clean = async () => {
    for (const name of await caches.keys()) if (name.startsWith('trace-appli-') && name !== APP) await caches.delete(name)
    await clients.claim()
  }
  e.waitUntil(clean())
})

/** Le réseau d'abord, pour ne jamais servir une vieille version ; la copie s'il ne répond pas. */
async function page(request) {
  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(4000) })
    if (res.ok) return res
  } catch {
    /* pas de réseau */
  }
  return (await caches.match('index.html', { cacheName: APP })) ?? Response.error()
}

const file = async (request) => (await caches.match(request, { cacheName: APP, ignoreVary: true })) ?? fetch(request)

addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  if (request.mode === 'navigate') e.respondWith(page(request))
  else if (new URL(request.url).origin === location.origin) e.respondWith(file(request))
})
