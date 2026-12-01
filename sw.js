/* CampoGuía · funciona sin internet: guarda la app en el teléfono */
const VERSION = "campoguia-v217";
const FOTOS = "campoguia-fotos"; // fotos del manual: se guardan aparte y no se borran al actualizar la app
const ARCHIVOS = ["./", "index.html", "css/app.css", "js/config.js", "js/ui.js", "js/logic.js", "js/data.js", "js/otras-marcas.js", "js/reporte.js", "js/receta.js", "js/vendor/jspdf.umd.min.js", "js/app.js",
  "js/vendor/supabase.js", "js/vendor/xlsx.mini.min.js", "data/catalogo-inicial.json", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon.png", "icons/logo-app.png", "icons/icon-maskable-512.png", "icons/logo-admin.png", "icons/favicon-admin.png"];
const FUENTES = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap";
// instalar: los archivos de la app se guardan uno por uno; si uno falla no se cae toda la instalación (solo index.html y app.js son indispensables)
self.addEventListener("install", (e) => { e.waitUntil((async () => {
  const c = await caches.open(VERSION);
  const res = await Promise.all(ARCHIVOS.map((u) => c.add(new Request(u, { cache: "reload" })).then(() => true, () => false)));
  if (!res[ARCHIVOS.indexOf("index.html")] || !res[ARCHIVOS.indexOf("js/app.js")]) throw new Error("no se pudo guardar la app");
  try { await c.put(FUENTES, await fetch(FUENTES, { mode: "no-cors" })); } catch (er) { /* las letras se guardan cuando haya señal */ }
  await self.skipWaiting();
})()); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== FOTOS).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin === location.origin) {
    // la app: lo guardado se muestra al instante (así abre aunque la señal sea mala o no haya); en segundo plano se revisa si hay algo nuevo
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const guardado = await c.match(e.request, { ignoreSearch: true });
      const red = fetch(e.request).then((r) => { if (r && r.ok) c.put(e.request, r.clone()); return r; });
      if (guardado) { e.waitUntil(red.catch(() => {})); return guardado; }
      try { return await red; }
      catch (er) { const f = e.request.mode === "navigate" && !/admin\.html$/.test(url.pathname) ? await c.match("index.html") : null; return f || Response.error(); }
    })());
  } else if (e.request.destination === "image") {
    // fotos: lo guardado primero (funciona sin señal); si no está, se descarga y se guarda
    e.respondWith(caches.open(FOTOS).then((c) => c.match(e.request.url).then((r) => r || fetch(e.request).then((res) => { c.put(e.request.url, res.clone()); return res; }))));
  } else if (url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com")) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => { const copia = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); return res; })));
  }
});
self.addEventListener("notificationclick", (e) => { e.notification.close(); const u = (e.notification.data && e.notification.data.url) || "./"; e.waitUntil(self.clients.matchAll({ type: "window" }).then((cs) => { const c = cs[0]; if (c) { c.focus(); try { c.navigate(new URL(u, self.registration.scope).href); } catch (er) {} } else return self.clients.openWindow(u); })); });
