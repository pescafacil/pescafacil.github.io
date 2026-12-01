// PescaFácil · service worker SOLO para los avisos (1.4.67). No guarda la página en caché a propósito: así el
// celular siempre carga la versión publicada.
self.addEventListener("install", function(){ self.skipWaiting(); });
self.addEventListener("activate", function(e){ e.waitUntil(self.clients.claim()); });
self.addEventListener("push", function(e){
  var d={}; try{ d=e.data ? e.data.json() : {}; }catch(x){ d={ cuerpo: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "PescaFácil", {
    body: d.cuerpo || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "icono-192.png", badge: "icono-192.png", data: { url: d.url || "./" }
  }));
});
self.addEventListener("notificationclick", function(e){
  e.notification.close();
  var destino=new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function(ws){
    for(var i=0;i<ws.length;i++){ if(ws[i].url.indexOf(self.registration.scope)===0 && "focus" in ws[i]) return ws[i].focus(); }
    return self.clients.openWindow(destino);
  }));
});
