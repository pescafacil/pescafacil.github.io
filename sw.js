// PescaFácil · service worker del celular.
// 1.4.67: los avisos con la página cerrada.
// 31/12/2026: la página ABRE SIN INTERNET. Se guarda la página, el manifiesto, los íconos y las dos librerías
// (Supabase y el QR). La página va primero por la red (así siempre llega la versión publicada) y, si no hay señal o
// tarda más de 4 s, sale la guardada. Solo se tocan esos archivos: lo demás del sitio (admin, manuales, otros
// sistemas) va directo a la red como siempre. Los datos NO se guardan aquí: eso lo hace la página (40-sin-internet.js).
var CACHE = "pf-pagina-v1";
var LIBRERIAS = [
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.48.1/dist/umd/supabase.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"
];
var BASE = new URL("./", self.registration.scope).pathname;            // "/" en pescafacil.github.io
var PAGINA = [BASE, BASE + "index.html"];
var ESTATICOS = [BASE + "manifest.webmanifest", BASE + "icono-192.png", BASE + "icono-512.png"];

self.addEventListener("install", function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){
    // Cada uno por aparte: si uno falla (sin señal), los demás igual quedan.
    return Promise.all([BASE].concat(ESTATICOS, LIBRERIAS).map(function(u){
      return fetch(u, u.indexOf("http") === 0 ? { mode: "cors" } : {}).then(function(r){ if(r && r.ok) return c.put(u, r); }).catch(function(){});
    }));
  }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener("activate", function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){ return k.indexOf("pf-pagina-") === 0 && k !== CACHE; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});

function deLaRedPrimero(req, clave){
  return caches.open(CACHE).then(function(c){
    var red = fetch(req).then(function(r){ if(r && r.ok) c.put(clave, r.clone()); return r; });
    var espera = new Promise(function(ok){ setTimeout(ok, 4000); }).then(function(){ return c.match(clave); });
    // Lo que llegue primero con algo: la red, o pasados 4 s lo guardado. Sin red: lo guardado.
    return new Promise(function(ok, mal){
      var listo = false;
      red.then(function(r){ if(!listo){ listo = true; ok(r); } }, function(err){
        c.match(clave).then(function(g){ if(listo) return; listo = true; if(g) ok(g); else mal(err); });
      });
      espera.then(function(g){ if(g && !listo){ listo = true; ok(g); } });
    });
  });
}
function guardadoPrimero(req, clave){
  return caches.open(CACHE).then(function(c){
    return c.match(clave).then(function(g){
      var red = fetch(req).then(function(r){ if(r && r.ok) c.put(clave, r.clone()); return r; });
      if(g){ red.catch(function(){}); return g; }
      return red;
    });
  });
}
self.addEventListener("fetch", function(e){
  var req = e.request;
  if(req.method !== "GET") return;
  var u = new URL(req.url);
  if(u.origin === self.location.origin){
    if(PAGINA.indexOf(u.pathname) >= 0){ e.respondWith(deLaRedPrimero(req, BASE)); return; }
    if(ESTATICOS.indexOf(u.pathname) >= 0){ e.respondWith(guardadoPrimero(req, u.pathname)); return; }
    return;
  }
  // Las librerías llevan la versión en la dirección: lo guardado sirve para siempre.
  var lib = u.origin + u.pathname;
  if(LIBRERIAS.indexOf(lib) >= 0) e.respondWith(guardadoPrimero(req, lib));
});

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
