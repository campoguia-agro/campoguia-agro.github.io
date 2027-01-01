/* CampoGuía · funciona sin internet: guarda la app en el teléfono */
const VERSION = "campoguia-v425";
const FOTOS = "campoguia-fotos"; // fotos del manual: se guardan aparte y no se borran al actualizar la app
const ARCHIVOS = ["./", "index.html", "css/app.css", "js/config.js", "js/ui.js", "js/iconos.js", "js/grupos.js", "js/nutrientes.js",
  "js/ilustraciones.js", "js/ia-nuevos.js", "js/carencias-est.js", "js/logic.js", "js/data.js", "js/otras-marcas.js", "js/reporte.js", "js/receta.js", "js/vendor/jspdf.umd.min.js", "js/app.js",
  "js/vendor/supabase.js", "js/vendor/xlsx.mini.min.js", "data/catalogo-inicial.json", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon.png", "icons/logo-app.png", "media/portada.jpg", "icons/icon-maskable-512.png", "icons/logo-admin.png", "icons/favicon-admin.png",
  "admin.html", "js/admin.js", "js/admin-offline.js", "css/admin.css", "icons/apple-touch-icon-admin.png"];
const FUENTES = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap";
// red con tiempo límite: con señal mala (o sin señal) el teléfono puede quedarse esperando mucho; así nunca se queda en blanco
const conLimite = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("tiempo")), ms))]);
// instalar: los archivos de la app se guardan uno por uno; si uno falla no se cae toda la instalación (solo index.html y app.js son indispensables)
self.addEventListener("install", (e) => { e.waitUntil((async () => {
  const c = await caches.open(VERSION);
  const res = await Promise.all(ARCHIVOS.map((u) => c.add(new Request(u, { cache: "reload" })).then(() => true, () => false)));
  if (!res[ARCHIVOS.indexOf("index.html")] || !res[ARCHIVOS.indexOf("js/app.js")]) throw new Error("no se pudo guardar la app");
  try { await c.put(FUENTES, await conLimite(fetch(FUENTES, { mode: "no-cors" }), 5000)); } catch (er) { /* las letras se guardan cuando haya señal */ }
  await self.skipWaiting();
})()); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== FOTOS).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
const PAGINA = /\/(index\.html)?$/;
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.pathname.endsWith(".mp4")) return; // el video va directo por la red (no se guarda en el teléfono)
  if (url.origin === location.origin) {
    // la app: lo guardado se muestra al instante (así abre aunque la señal sea mala o no haya); en segundo plano se revisa si hay algo nuevo
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const esApp = e.request.mode === "navigate" && !/admin\.html$/.test(url.pathname);
      // abrir la app: siempre la página guardada, venga como "/", "/index.html" o con "?…"
      const guardado = (await c.match(e.request, { ignoreSearch: true })) || (esApp ? (await c.match("index.html")) || (await c.match("./")) : null);
      const red = fetch(e.request).then((r) => { if (r && r.ok && !r.redirected && (!esApp || PAGINA.test(url.pathname))) c.put(e.request, r.clone()); return r; });
      if (guardado) { e.waitUntil(red.catch(() => {})); return guardado; }
      try { return await conLimite(red, esApp ? 8000 : 15000); }
      catch (er) { return Response.error(); }
    })());
  } else if (e.request.destination === "image") {
    // fotos: lo guardado primero (funciona sin señal); si no está, se descarga y se guarda
    e.respondWith(caches.open(FOTOS).then((c) => c.match(e.request.url).then((r) => r || fetch(e.request.url, { mode: "cors" })
      .then((res) => { if (res.ok) c.put(e.request.url, res.clone()).catch(() => {}); return res; })
      .catch(() => fetch(e.request))))); // si el sitio de la foto no permite copiarla, se muestra sin guardar
  } else if (url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com")) {
    // letras: guardadas primero; sin señal se usa la letra del teléfono en vez de esperar
    e.respondWith(caches.match(e.request, { ignoreVary: true }).then((r) => r || conLimite(fetch(e.request), 4000).then((res) => { const copia = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); return res; })
      .catch(() => new Response("", { status: 200, headers: { "Content-Type": url.hostname.endsWith("googleapis.com") ? "text/css" : "font/woff2" } }))));
  }
});
self.addEventListener("notificationclick", (e) => { e.notification.close(); const u = (e.notification.data && e.notification.data.url) || "./"; e.waitUntil(self.clients.matchAll({ type: "window" }).then((cs) => { const c = cs[0]; if (c) { c.focus(); try { c.navigate(new URL(u, self.registration.scope).href); } catch (er) {} } else return self.clients.openWindow(u); })); });
