/* AutoFácil: guarda la PÁGINA en el celular para que abra al instante y sin señal (los datos los guarda nube.js).
   Cada versión va ENTERA en su propia caja: se abre con la que hay y la nueva se baja por detrás para la próxima vez.
   CAJA la pone "node Pruebas/web/version-pagina.js" (la huella de los archivos): hay que correrlo antes de publicar. */
var CAJA = "autofacil-0b35ae1d00";
var CASCO = ["./", "index.html", "estilos.css", "motor.js", "nube.js", "tiquete.js", "app.js", "vender.js", "cuentas.js", "manifest.webmanifest", "icono-192.png", "icono-512.png"];
var RAIZ = new URL("./", location).pathname;
self.addEventListener("install", function (e) { e.waitUntil(caches.open(CAJA).then(function (c) { return c.addAll(CASCO.map(function (u) { return new Request(u, { cache: "reload" }); })); })); });
self.addEventListener("message", function (e) { if (e.data === "entra") self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(caches.keys().then(function (l) { return Promise.all(l.filter(function (k) { return k.indexOf("autofacil-") === 0 && k !== CAJA; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.indexOf(RAIZ) !== 0 || /\/_sim|\/v1\//.test(u.pathname)) return;
  e.respondWith(caches.open(CAJA).then(function (c) {
    return c.match(e.request, { ignoreSearch: true }).then(function (r) { return r || (e.request.mode === "navigate" ? c.match("index.html") : null); });
  }).then(function (r) { return r || fetch(e.request); }));
});
