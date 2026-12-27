/* AutoFácil en el celular · LA NUBE Y LA MEMORIA DEL CELULAR.
   Todo queda guardado aquí (IndexedDB): lo que bajó, las fotos y lo que se registra. Lo que se hace sin señal espera
   en la COLA y se manda solo, en orden, cuando vuelve; cada cosa lleva su referencia única y nunca entra dos veces. */
(function () {
  "use strict";
  var URL_NUBE = "https://phrsccoipcgjxlqlctjl.supabase.co";
  var LLAVE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBocnNjY29pcGNnanhscWxjdGpsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIyMDUyNjEsImV4cCI6MjEwNzc4MTI2MX0.KfNT_coWocg1GG6PaVP79kSYve-9rbI5l-_xs9DzSE4";
  var N = { negocio: null, nombre: "", datos: null, cola: [], fotos: {}, senal: true, trabajando: false, alCambiar: null, error: null };

  // ===================== MEMORIA =====================
  var bd = null, memoria = { kv: {}, fotos: {}, cola: {} };
  function abrirBd() {
    return bd || (bd = new Promise(function (ok) {
      try {
        var r = indexedDB.open("autofacil", 1);
        r.onupgradeneeded = function () { ["kv", "fotos", "cola"].forEach(function (s) { r.result.createObjectStore(s); }); };
        r.onsuccess = function () { ok(r.result); }; r.onerror = function () { ok(null); };
      } catch (e) { ok(null); }
    }));
  }
  function conBd(almacen, modo, que) {
    return abrirBd().then(function (d) {
      if (!d) throw new Error("sin memoria");
      return new Promise(function (ok, mal) {
        var t = d.transaction(almacen, modo), r = que(t.objectStore(almacen));
        t.oncomplete = function () { ok(r && r.result); }; t.onerror = t.onabort = function () { mal(t.error || new Error("El celular no tiene espacio para guardar.")); };
      });
    });
  }
  function leer(a, k) { return conBd(a, "readonly", function (s) { return s.get(k); }).catch(function () { return memoria[a][k]; }); }
  function poner(a, k, v) { memoria[a][k] = a === "cola" ? v : undefined; return conBd(a, "readwrite", function (s) { return s.put(v, k); }); }
  function quitar(a, k) { delete memoria[a][k]; return conBd(a, "readwrite", function (s) { return s.delete(k); }).catch(function () { }); }
  function todos(a, rango) { return conBd(a, "readonly", function (s) { return s.getAll(rango); }).catch(function () { return Object.keys(memoria[a]).map(function (k) { return memoria[a][k]; }); }); }

  // ===================== SESIÓN =====================
  function SinSenal() { var e = new Error("Sin señal"); e.sinSenal = true; return e; }
  function SinSesion() { var e = new Error("Vuelve a entrar con tu correo y tu contraseña."); e.sinSesion = true; return e; }
  var ses = null; try { ses = JSON.parse(localStorage.getItem("af_sesion") || "null"); } catch (e) { }
  function guardarSesion(s) { ses = s; if (s) localStorage.setItem("af_sesion", JSON.stringify(s)); else localStorage.removeItem("af_sesion"); }
  N.sesion = function () { return ses; };

  function pedir(ruta, cuerpo, tok) {
    // Con señal mala una foto se demora: se le da tiempo según lo que pese (unos 8 KB por segundo).
    var b = JSON.stringify(cuerpo || {}), c = new AbortController(), reloj = setTimeout(function () { c.abort(); }, 25000 + b.length / 8);
    return fetch(URL_NUBE + ruta, { method: "POST", signal: c.signal, headers: { apikey: LLAVE, Authorization: "Bearer " + (tok || LLAVE), "Content-Type": "application/json" }, body: b })
      .catch(function () { throw SinSenal(); })
      .then(function (r) { return r.text().catch(function () { throw SinSenal(); }).then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) { } return { ok: r.ok, codigo: r.status, datos: j }; }); })
      .then(function (r) { clearTimeout(reloj); if (r.codigo >= 500 && !(r.datos && r.datos.code)) throw SinSenal(); return r; }, function (e) { clearTimeout(reloj); throw e; });
  }
  function deRespuesta(d) { return { t: d.access_token, r: d.refresh_token, vence: Date.now() + (d.expires_in || 3600) * 1000, id: d.user && d.user.id, correo: d.user && d.user.email }; }
  N.entrar = function (correo, clave) {
    return pedir("/auth/v1/token?grant_type=password", { email: correo, password: clave }).then(function (r) {
      if (!r.ok) throw new Error(r.codigo === 429 ? "Demasiados intentos: espera un minuto." : "El correo o la contraseña no coinciden.");
      guardarSesion(deRespuesta(r.datos));
    });
  };
  var renovando = null;
  function token() {
    if (!ses) return Promise.reject(SinSesion());
    if (ses.vence > Date.now() + 60000) return Promise.resolve(ses.t);
    return renovando || (renovando = pedir("/auth/v1/token?grant_type=refresh_token", { refresh_token: ses.r }).then(function (r) {
      renovando = null;
      if (!r.ok) {
        // otra pestaña pudo renovarla primero
        var o = null; try { o = JSON.parse(localStorage.getItem("af_sesion") || "null"); } catch (e) { }
        if (o && ses && o.r !== ses.r) { ses = o; return ses.t; }
        if (r.codigo === 429) throw SinSenal();
        throw SinSesion();
      }
      var antes = ses; guardarSesion(deRespuesta(r.datos)); if (!ses.id) { ses.id = antes.id; ses.correo = antes.correo; guardarSesion(ses); }
      return ses.t;
    }, function (e) { renovando = null; throw e; }));
  }
  N.rpc = function (fn, args) {
    return token().then(function (t) { return pedir("/rest/v1/rpc/" + fn, args, t); }).then(function (r) {
      if (r.ok) return r.datos;
      if (r.codigo === 401) { if (ses) { ses.vence = 0; } throw r.datos && r.datos.code === "28000" ? SinSesion() : SinSenal(); }
      var e = new Error((r.datos && r.datos.message) || "No se pudo (" + r.codigo + ")"); e.code = r.datos && r.datos.code; throw e;
    });
  };
  N.funcion = function (nombre, cuerpo) {
    return token().then(function (t) { return pedir("/functions/v1/" + nombre, cuerpo, t); }).then(function (r) { if (!r.ok || (r.datos && r.datos.error)) throw new Error((r.datos && r.datos.error) || "No se pudo"); return r.datos; });
  };
  N.salir = function () {
    var t = ses && ses.t; guardarSesion(null); localStorage.removeItem("af_negocio");
    if (t) pedir("/auth/v1/logout?scope=local", {}, t).catch(function () { });
    // Los datos del negocio no se quedan en un celular donde ya nadie entró; lo que falta por mandar SÍ se conserva.
    return abrirBd().then(function () { return Promise.all([conBd("kv", "readwrite", function (s) { return s.clear(); }), conBd("fotos", "readwrite", function (s) { return s.clear(); })]).catch(function () { }); });
  };

  // ===================== EL NEGOCIO =====================
  N.negocios = function () {
    return N.rpc("auto_cel_negocios", {}).then(function (l) { poner("kv", "negocios:" + ses.id, l).catch(function () { }); return l; })
      .catch(function (e) { if (!e.sinSenal) throw e; return leer("kv", "negocios:" + ses.id).then(function (l) { if (!l) throw e; return l; }); });
  };
  /** Los negocios que ya se conocían en este celular (para abrir sin esperar a la señal), o null. */
  N.negociosGuardados = function () { return leer("kv", "negocios:" + ses.id).then(function (l) { return l && l.length ? l : null; }, function () { return null; }); };
  N.abrir = function (neg) {
    N.negocio = neg.id; N.nombre = neg.nombre; N.fotos = {}; localStorage.setItem("af_negocio", neg.id);
    return Promise.all([leer("kv", clave()), todos("cola"), todos("fotos", rangoFotos())]).then(function (x) {
      N.datos = x[0] || { partes: {}, ops: [], yo: null, pc: null, leido: 0 };
      N.cola = (x[1] || []).filter(function (o) { return o.neg === neg.id && o.uid === ses.id; }).sort(function (a, b) { return a.orden - b.orden; });
      (x[2] || []).forEach(function (f) { if (f && f.neg === neg.id) N.fotos[f.id] = f; });
    });
  };
  function clave() { return "datos:" + ses.id + ":" + N.negocio; }
  function rangoFotos() { try { return IDBKeyRange.bound(N.negocio + ":", N.negocio + ":\uffff"); } catch (e) { return undefined; } }

  /** Los datos sin huellas y los pedidos en orden: lo que necesita el motor. */
  N.partes = function () { var o = {}; Object.keys(N.datos.partes).forEach(function (k) { o[k] = N.datos.partes[k].d; }); return o; };
  N.ops = function () {
    var ya = {}; (N.datos.ops || []).forEach(function (o) { ya[o.ref] = 1; });
    return (N.datos.ops || []).concat(N.cola.filter(function (o) { return !ya[o.ref]; }).map(function (o) {
      return { ref: o.ref, tipo: o.tipo, datos: o.datos, hecho: o.hecho, quien: (N.datos.yo || {}).nombre || "", mio: true, estado: o.error ? "error" : "pendiente", error: o.error, enCola: !o.enviado };
    }));
  };
  N.sinMandar = function () { return N.cola.filter(function (o) { return !o.enviado && !o.error; }).length; };

  // ===================== REGISTRAR =====================
  var orden = 0;
  N.registrar = function (tipo, datos) {
    var az = new Uint8Array(9); crypto.getRandomValues(az);
    var ref = "c" + Date.now().toString(36) + "-" + Array.prototype.map.call(az, function (b) { return "0123456789abcdefghjkmnpqrstvwxyz"[b & 31]; }).join("");
    orden = Math.max(Date.now(), orden + 1);
    var o = { ref: ref, neg: N.negocio, uid: ses.id, tipo: tipo, datos: datos, hecho: new Date().toISOString(), orden: orden };
    // Primero queda guardado en el celular; si no hay dónde, no se dice que quedó.
    return poner("cola", ref, o).then(function () { N.cola.push(o); cambio(); N.sincronizar(); return ref; },
      function () { delete memoria.cola[ref]; throw new Error("El celular no dejó guardar (sin espacio o en modo incógnito). Libera espacio e intenta otra vez."); });
  };
  /** Quitar algo que el computador todavía no tiene. "ok", "ya" (ya lo bajó) o la explicación. */
  N.quitar = function (ref) {
    var usan = N.cola.some(function (o) { return o.ref !== ref && !o.error && JSON.stringify(o.datos).indexOf('"@' + ref + '"') >= 0; });
    if (usan) return Promise.resolve("Hay algo más en camino que depende de esto: quita primero lo otro.");
    var o = N.cola.filter(function (x) { return x.ref === ref; })[0];
    function sacar() { if (o) o.quitada = true; N.cola = N.cola.filter(function (x) { return x.ref !== ref; }); N.datos.ops = (N.datos.ops || []).filter(function (x) { return x.ref !== ref; }); guardar(); return quitar("cola", ref).then(function () { cambio(); return "ok"; }); }
    if (o && (o.error || (!o.enviado && !o.mandando && !o.intentado))) return sacar();
    // ya pudo haber llegado a la nube (aunque aquí no se supiera): se pregunta allá
    return N.rpc("auto_cel_cancelar", { p_negocio: N.negocio, p_ref: ref }).then(function (r) { return r === "ok" || (r === "No existe" && o) ? sacar() : r; });
  };
  /** Esconde el aviso de algo que no se pudo. */
  N.olvidarError = function (ref) {
    var v = JSON.parse(localStorage.getItem("af_vistos") || "[]"); v.push(ref); localStorage.setItem("af_vistos", JSON.stringify(v.slice(-200)));
    var o = N.cola.filter(function (x) { return x.ref === ref; })[0];
    if (o) { o.quitada = true; N.cola = N.cola.filter(function (x) { return x !== o; }); quitar("cola", ref); }
    cambio();
  };
  N.errores = function () { var v = JSON.parse(localStorage.getItem("af_vistos") || "[]"); return N.ops().filter(function (o) { return o.estado === "error" && o.mio !== false && v.indexOf(o.ref) < 0; }); };

  /** Quedó registrado, pero el computador avisa algo que hay que mirar. */
  N.avisos = function () { var v = JSON.parse(localStorage.getItem("af_vistos") || "[]"); return N.ops().filter(function (o) { return o.estado === "aplicada" && o.mio !== false && o.resultado && o.resultado.aviso && v.indexOf(o.ref) < 0; }); };

  // ===================== IR Y VOLVER =====================
  var otraVez = false;
  function cambio() { if (N.alCambiar) N.alCambiar(); }
  function guardar() { return poner("kv", clave(), N.datos).catch(function () { }); }

  N.sincronizar = function () {
    if (!ses || !N.negocio) return Promise.resolve();
    if (N.trabajando) { otraVez = true; return Promise.resolve(); }
    N.trabajando = true; var de = N.negocio;
    return mandar().then(bajar).then(function () { N.senal = true; N.error = null; }, function (e) {
      if (e.sinSenal) N.senal = false; else { N.senal = true; N.error = e; }
    }).then(function () {
      N.trabajando = false; if (de === N.negocio) cambio();
      if (N.senal && !N.error) { bajarFotos(); mandarFotos(); }
      if (otraVez) { otraVez = false; if (N.senal) return N.sincronizar(); }
    });
  };

  function porMandar(foto) { return N.cola.filter(function (o) { return !o.enviado && !o.error && !o.mandando && (o.tipo === "foto") === foto && o.neg === N.negocio && o.uid === ses.id; }); }
  // Primero lo que mueve plata y mercancía, en orden (nada depende de una foto).
  function mandar() {
    var tanda = porMandar(false).slice(0, 25);
    return tanda.length ? enviar(tanda).then(mandar) : Promise.resolve();
  }
  // Las fotos pesan: de a una y por aparte, para que con señal mala no atajen las ventas ni lo que baja.
  var subiendoFoto = false;
  // La de un producto nuevo espera a que el producto ya esté en la nube.
  function fotosListas() { return porMandar(true).filter(function (f) { var p = String(f.datos.producto_id); return !N.cola.some(function (o) { return !o.enviado && "@" + o.ref === p; }); }); }
  function mandarFotos() {
    var f = subiendoFoto || !ses ? [] : fotosListas(); if (!f.length) return;
    subiendoFoto = true;
    enviar(f.slice(0, 1)).then(function () { subiendoFoto = false; cambio(); if (fotosListas().length) mandarFotos(); else N.sincronizar(); },
      function () { subiendoFoto = false; });      // se intenta otra vez en la próxima vuelta
  }
  function enviar(tanda) {
    var ahora = new Date().toISOString();           // con esto la nube corrige un celular con la hora mala
    tanda.forEach(function (o) { o.mandando = true; o.intentado = true; });
    return N.rpc("auto_cel_enviar", { p_negocio: tanda[0].neg, p_ops: tanda.map(function (o) { return { ref: o.ref, tipo: o.tipo, datos: o.datos, hecho: o.hecho, ahora: ahora }; }) }).then(function (l) {
      var m = {}; (l || []).forEach(function (x) { m[x.ref] = x; });
      return Promise.all(tanda.map(function (o) {
        o.mandando = false; var x = m[o.ref]; if (!x) return null;
        if (x.error) o.error = x.error; else o.enviado = true;
        if (o.quitada) return null;               // la quitaron mientras iba: no se vuelve a guardar
        return poner("cola", o.ref, Object.assign({}, o, { mandando: false })).catch(function () { });
      }));
    }, function (e) { tanda.forEach(function (o) { o.mandando = false; }); throw e; });
  }

  function bajar() {
    var h = {}, d = N.datos, neg = N.negocio; Object.keys(d.partes).forEach(function (k) { h[k] = d.partes[k].h; });
    return N.rpc("auto_cel_leer", { p_negocio: neg, p_huellas: h }).then(function (r) {
      if (neg !== N.negocio) return;
      var vivas = {}; (r.vivas || []).forEach(function (k) { vivas[k] = 1; });
      Object.keys(d.partes).forEach(function (k) { if (!vivas[k]) delete d.partes[k]; });
      (r.partes || []).forEach(function (p) { d.partes[p.clave] = { h: p.huella, d: p.datos }; });
      // si le cambiaron los permisos, las partes recortadas se piden otra vez completas
      var firma = JSON.stringify([r.yo.dueno, r.yo.todo, r.yo.permisos]), antes = d.firma; d.firma = firma;
      if (antes && antes !== firma) { d.partes = {}; otraVez = true; }
      d.ops = r.ops || []; d.yo = r.yo; d.pc = r.pc; d.leido = Date.now(); d.desfase = Date.now() - new Date(r.ahora).getTime();
      var llego = {}; d.ops.forEach(function (o) { llego[o.ref] = 1; });
      N.cola.filter(function (o) { return o.enviado; }).forEach(function (o) { quitar("cola", o.ref); });
      N.cola = N.cola.filter(function (o) { return !o.enviado; });
      return guardar();
    });
  }

  var bajando = false, probadas = {};   // foto pedida → cuándo: si allá todavía está la anterior, se espera para volver a pedirla
  function bajarFotos() {
    if (bajando || !N.datos.partes.catalogo) return;
    var neg = N.negocio, k = function (p) { return neg + ":" + p.i + ":" + p.fo; }, cuales = N.datos.partes.catalogo.d.filter(function (p) { return p.fo && (!N.fotos[p.i] || N.fotos[p.i].v !== p.fo) && !(probadas[k(p)] && Date.now() - probadas[k(p)].t < (probadas[k(p)].n < 4 ? 10000 : 120000)); }).slice(0, 15);
    if (!cuales.length) return;
    bajando = true; cuales.forEach(function (p) { probadas[k(p)] = { t: Date.now(), n: ((probadas[k(p)] || {}).n || 0) + 1 }; });
    N.rpc("auto_cel_fotos", { p_negocio: neg, p_ids: cuales.map(function (p) { return p.i; }) }).then(function (l) {
      bajando = false; if (neg !== N.negocio) return;
      var nuevas = 0; (l || []).forEach(function (f) { if (!/^data:image\//.test(f.datos || "") || (N.fotos[f.id] && N.fotos[f.id].v === f.v)) return; var x = { neg: neg, id: f.id, v: f.v, datos: f.datos }; N.fotos[f.id] = x; poner("fotos", neg + ":" + f.id, x).catch(function () { }); nuevas++; });
      if (nuevas) cambio();
      bajarFotos();
    }, function () { bajando = false; cuales.forEach(function (p) { delete probadas[k(p)]; }); });
  }

  /** El resumen del mes (lo guarda por si después no hay señal). */
  N.resumen = function (dia) {
    var k = "mes:" + N.negocio + ":" + dia;
    return N.rpc("auto_leer", { p_negocio: N.negocio, p_dia: dia }).then(function (r) { poner("kv", k, r).catch(function () { }); return r; })
      .catch(function (e) { if (!e.sinSenal) throw e; return leer("kv", k).then(function (r) { if (!r) throw e; return r; }); });
  };

  window.LaNube = N;
})();
