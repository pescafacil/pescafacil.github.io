/* MesaFácil · MotorNube: la app del celular SIN el PC prendido (contrato: Nube/CELULAR-NUBE.md; base: el MotorNube de
   MascotaFácil). La página (Web/celular.html) abierta con ?n=<negocio> le pregunta a MotorNube.pedir(ruta, datos) en vez de
   hacer fetch('/api/...') al PC, y la respuesta tiene la MISMA forma de la ruta de ApiLocal (Web/API-CELULAR.md). Se arma con:
     1. los items que subió el PC (copia guardada en IndexedDB por negocio: sirve sin señal) y
     2. las operaciones (ops) que el PC todavía no aplicó (de todos los celulares, en orden) + las de este celular que no se
        han mandado, re-aplicadas encima con un efecto aproximado (el PC tiene la regla exacta y es la verdad).
   Lo que se registra aquí (pedidos, cobros, caja, abonos, gastos…) se guarda en la cola de la persona y se manda con señal.
   API:  MotorNube.pedir(ruta, datos) → Promise (datos == null = GET). Error = Error(mensaje) con e.status (400/401/403/409/404)
         y e.codigo ("sin_permiso", "autorizar", "sin_turno"; 401 si hay que volver a entrar).
         MotorNube.estado() → {sinEnviar, deOtros, enCamino, errores, avisos, pcVisto, ultimaSync, enLinea, sesion, …}
         MotorNube.onCambio(fn) → quitar();  MotorNube.sincronizar();  MotorNube.descartarError(ref);  MotorNube.negocio()
   Sin dependencias (ES2017). En Node (pruebas) usa memoria en vez de IndexedDB. */
(function (G) {
  "use strict";

  // ===================== CONFIGURACIÓN =====================
  // La llave pública (anon) del proyecto: la misma que lleva el PC (Utilidades/Nube.cs). No es secreta.
  var PROYECTO = "https://phrsccoipcgjxlqlctjl.supabase.co";
  var ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBocnNjY29pcGNnanhscWxjdGpsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIyMDUyNjEsImV4cCI6MjEwNzc4MTI2MX0.KfNT_coWocg1GG6PaVP79kSYve-9rbI5l-_xs9DzSE4";
  var FUNCION = "/functions/v1/mesa-cel";
  var CADA_MS = 20000;
  var TIEMPO_MS = 15000;                   // una petición que no responde en 15 s se da por "sin señal"
  var LOTE_BYTES = 1.5 * 1024 * 1024;      // la cola se manda en tandas de máx. 1,5 MB (y 200 ops)
  var OP_MAX_BYTES = 2 * 1024 * 1024;
  var PIN_VUELTAS = 150000;                // PBKDF2 del verificador del PIN para entrar sin señal
  var SIN_SENAL_HORAS = 72;                // sin señal solo se entra si la última sincronización buena es de hace menos de esto
  var SOLO_ADMIN = ["informe", "admin"];   // items que la nube solo le da al administrador
  var SOLO_COCINA = ["config", "usuario", "salon", "mesa", "categoria", "plato", "cuenta"];

  var MEDIOS = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia", "Fiado"];
  var DE_CAJA = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia"];
  var CAT_ING = ["Ingreso", "Base adicional"], CAT_EGR = ["Gasto", "Propinas", "Retiro"], DEL_SISTEMA = ["Compra", "Pago a proveedor"];
  var CAT_GASTO = ["Arriendo", "Servicios públicos", "Nómina", "Gas", "Mantenimiento y reparaciones", "Publicidad", "Transporte y domicilios", "Impuestos", "Aseo", "Gastos bancarios", "Otros"];
  var RUTAS_OP = ["/api/mesa/agregar", "/api/mesa/item", "/api/mesa/anular", "/api/mesa/enviar", "/api/mesa/repetir", "/api/mesa/entregar",
    "/api/mesa/datos", "/api/mesa/precuenta", "/api/mesa/liberar", "/api/mesa/mover", "/api/cocina/estado", "/api/cocina/lista", "/api/cobrar",
    "/api/venta/anular", "/api/caja/abrir", "/api/caja/movimiento", "/api/caja/movimiento/anular", "/api/caja/cerrar", "/api/abono", "/api/gasto"];
  var NO_PC = "Eso solo se puede con el PC prendido.";
  var SIN_CAJA = "Tu usuario no maneja la caja. Pídele a quien está en la caja que cobre (o a un administrador que te dé el rol de Cajero).";
  var SIN_TURNO = "No tienes la caja abierta. Abre tu turno en 💲 Caja (con la base en efectivo) para poder cobrar.";

  function local() {
    try { if (G.localStorage) return G.localStorage; } catch (e) {}
    var m = {};
    return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } };
  }
  var LS = local();

  function parametro(n) {
    try { var r = new RegExp("[?&]" + n + "=([^&#]*)").exec(G.location.search); return r ? decodeURIComponent(r[1].replace(/\+/g, " ")) : null; }
    catch (e) { return null; }
  }

  /** ?nube=<url> solo para las pruebas: la nube simulada en este mismo equipo (127.0.0.1 / localhost) o el mismo origen de
      la página. Cualquier otra se ignora: un enlace con ?nube=https://otro-sitio se llevaría los PIN. */
  function nubePermitida(u) {
    if (!u) return null;
    u = String(u).replace(/\/+$/, "");
    if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(u)) return u;
    try { if (G.location && G.location.origin && u === G.location.origin) return u; } catch (e) {}
    return null;
  }
  var CFG = (function () {
    var o = G.MOTOR_NUBE_CONFIG || {};
    var n = o.negocio || parametro("n");
    if (n) { n = String(n).trim().toLowerCase(); LS.setItem("mn_negocio", n); } else n = LS.getItem("mn_negocio") || "";
    return { url: String(o.url || nubePermitida(parametro("nube")) || PROYECTO).replace(/\/+$/, ""), anon: o.anon || ANON, negocio: n, almacen: o.almacen || null, tiempo: Number(o.tiempoMs) || TIEMPO_MS };
  })();

  // ===================== AYUDAS =====================
  /** Un error como los del PC: status HTTP y, a veces, código ("sin_permiso", "autorizar", "sin_turno"). */
  function err(m, status, codigo) {
    var e = new Error(m);
    e.status = status || 400;
    if (codigo) e.codigo = codigo; else if (status === 401) e.codigo = 401;
    if (status === 401) e.sesion = true;
    return e;
  }
  function prohibido(m, codigo) { return err(m, 403, codigo || "sin_permiso"); }
  function clon(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function soloAdmin(tipo) { return SOLO_ADMIN.indexOf(tipo) >= 0; }
  function sinTildes(s) { s = String(s == null ? "" : s); return (s.normalize ? s.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : s).toLowerCase(); }
  function n0(v) { v = Number(v); return isFinite(v) ? v : 0; }
  function ent(v) { v = n0(v); return v < 0 ? Math.ceil(v) : Math.floor(v); }
  function r0(v) { return Math.round(n0(v)); }
  function r2(v) { return Math.round(n0(v) * 100) / 100; }
  function r3(v) { return Math.round(n0(v) * 1000) / 1000; }
  function txt(v) { return v == null ? null : String(v).trim() || null; }
  function bool(v) { if (v === true) return true; var s = String(v == null ? "" : v).trim().toLowerCase(); return s === "1" || s === "true" || s === "si" || s === "sí"; }
  function miles(e) { return String(e).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  /** Como Plata.Texto: "$12.500", "-$10.000", "$12.500,50". */
  function plata(v) {
    v = n0(v);
    if (v < 0) return "-" + plata(-v);
    var e = Math.floor(v), d = Math.round((v - e) * 100);
    if (d === 100) { e++; d = 0; }
    return "$" + miles(e) + (d ? "," + ("0" + d).slice(-2) : "");
  }
  /** Como Plata.Leer: el punto es de miles y la coma el decimal; un solo punto con 1 o 2 cifras al final es decimal. */
  function leerPlata(t) {
    if (t == null) return 0;
    if (typeof t === "number") return Math.max(0, r2(t));
    var s = String(t).replace(/[^\d,.]/g, ""), e = s, d = "";
    var coma = s.lastIndexOf(","), punto = s.lastIndexOf(".");
    if (coma >= 0) { e = s.slice(0, coma); d = s.slice(coma + 1); }
    else if (punto >= 0 && s.indexOf(".") === punto && s.length - punto - 1 >= 1 && s.length - punto - 1 <= 2) { e = s.slice(0, punto); d = s.slice(punto + 1); }
    e = e.replace(/\D/g, ""); d = d.replace(/\D/g, "").slice(0, 2);
    return Number((e || "0") + (d ? "." + d : "")) || 0;
  }
  function leerPlataSigno(t) { if (typeof t === "number") return r2(t); var s = String(t == null ? "" : t).trim(); return s.charAt(0) === "-" ? -leerPlata(s.slice(1)) : leerPlata(s); }

  function dos(n) { return ("0" + n).slice(-2); }
  function diaDe(d) { return d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate()); }
  function iso(d) { return d ? diaDe(d) + "T" + dos(d.getHours()) + ":" + dos(d.getMinutes()) + ":" + dos(d.getSeconds()) : null; }
  function isoZona(d) { var o = -d.getTimezoneOffset(), s = o >= 0 ? "+" : "-"; o = Math.abs(o); return iso(d) + s + dos(Math.floor(o / 60)) + ":" + dos(o % 60); }
  function hhmm(d) { return dos(d.getHours()) + ":" + dos(d.getMinutes()); }
  /** "yyyy-MM-dd HH:mm" como las fechas que manda el PC. */
  function fmt(d) { return d ? diaDe(d) + " " + hhmm(d) : null; }
  /** ISO con o sin zona (sin zona = hora local), "yyyy-MM-dd", "yyyy-MM-dd HH:mm" o "dd/MM/yyyy HH:mm". */
  function fecha(s) {
    if (!s) return null;
    if (s instanceof Date) return s;
    s = String(s);
    var m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (!m) { var x = new Date(s); return isNaN(x) ? null : x; }
    if (/(Z|[+-]\d\d:?\d\d)$/.test(s)) { var z = new Date(s); return isNaN(z) ? null : z; }
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }
  function minDesde(s, ahora) { var d = fecha(s); return d ? Math.max(0, Math.floor((ahora - d) / 60000)) : 0; }
  function azarHex(n) {
    var s = "";
    try { var b = new Uint8Array(n); G.crypto.getRandomValues(b); for (var i = 0; i < n; i++) s += ("0" + b[i].toString(16)).slice(-2); return s; }
    catch (e) { while (s.length < n * 2) s += Math.floor(Math.random() * 16).toString(16); return s; }
  }
  /** Un id NUEVO para lo que se crea en el celular: negativo, al azar, entre −9.999.999 y −1.000.000 (el PC lo cambia por el real). */
  function idNuevo() { return -(1000000 + Math.floor(Math.random() * 9000000)); }
  /** Igual, pero fijo para una op (si llega una op sin _nuevo, todos los celulares le dan el mismo). */
  function idDeRef(ref, k) { var h = 7; ref = String(ref) + "|" + k; for (var i = 0; i < ref.length; i++) h = (h * 31 + ref.charCodeAt(i)) % 9000000; return -(1000000 + h); }
  function tarifa(imp) { return imp === "INC" ? 0.08 : imp === "IVA" ? 0.19 : 0; }


  // ===================== ALMACÉN (IndexedDB, o memoria) =====================
  function almacenMemoria() {
    var m = {};
    return {
      todos: function (pre) { return Promise.resolve(Object.keys(m).filter(function (k) { return k.indexOf(pre) === 0; }).map(function (k) { return [k, clon(m[k])]; })); },
      leer: function (k) { return Promise.resolve(k in m ? clon(m[k]) : null); },
      poner: function (pares) { pares.forEach(function (p) { m[p[0]] = clon(p[1]); }); return Promise.resolve(); },
      borrar: function (claves) { claves.forEach(function (k) { delete m[k]; }); return Promise.resolve(); },
      cambiar: function (pares, claves) { (claves || []).forEach(function (k) { delete m[k]; }); (pares || []).forEach(function (p) { m[p[0]] = clon(p[1]); }); return Promise.resolve(); },
      _m: m
    };
  }
  function almacenIDB() {
    var dbp = null;
    function db() {
      if (!dbp) dbp = new Promise(function (ok, mal) {
        var r = G.indexedDB.open("mesafacil-nube", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("kv"); };
        // Si otra pestaña tiene la copia abierta y algo la está borrando o cambiando, el navegador deja esto esperando para
        // siempre: la app se quedaba en blanco. Con un tope de 8 s sigue sin la copia guardada (lo dice) en vez de trabarse.
        var listo = false, tope = setTimeout(function () { if (!listo) { listo = true; dbp = null; mal(new Error("No se pudo abrir la copia del celular: cierra las otras pestañas de la app y vuelve a abrirla.")); } }, 8000);
        r.onsuccess = function () {
          var d = r.result;
          d.onversionchange = function () { try { d.close(); } catch (e) {} dbp = null; };
          if (listo) { try { d.close(); } catch (e) {} return; }
          listo = true; clearTimeout(tope); ok(d);
        };
        r.onerror = function () { if (listo) return; listo = true; clearTimeout(tope); dbp = null; mal(r.error); };
      });
      return dbp;
    }
    function tx(modo, f) {
      return db().then(function (d) {
        return new Promise(function (ok, mal) {
          var t = d.transaction("kv", modo), s = t.objectStore("kv"), res = f(s);
          t.oncomplete = function () { ok(res && res.valor !== undefined ? res.valor : res); };
          t.onerror = function () { mal(t.error); };
          t.onabort = function () { mal(t.error || new Error("No se pudo guardar en el celular")); };
        });
      });
    }
    return {
      todos: function (pre) {
        return tx("readonly", function (s) {
          var res = { valor: [] }, c = s.openCursor(G.IDBKeyRange.bound(pre, pre + "\uffff"));
          c.onsuccess = function () { var x = c.result; if (x) { res.valor.push([x.key, x.value]); x.continue(); } };
          return res;
        });
      },
      leer: function (k) { return tx("readonly", function (s) { var res = { valor: null }, r = s.get(k); r.onsuccess = function () { res.valor = r.result === undefined ? null : r.result; }; return res; }); },
      poner: function (pares) { return tx("readwrite", function (s) { pares.forEach(function (p) { s.put(p[1], p[0]); }); }); },
      borrar: function (claves) { return tx("readwrite", function (s) { claves.forEach(function (k) { s.delete(k); }); }); },
      /** Borrar y poner en UNA sola transacción (los items y el meta con su versión quedan juntos o no queda ninguno). */
      cambiar: function (pares, claves) { return tx("readwrite", function (s) { (claves || []).forEach(function (k) { s.delete(k); }); (pares || []).forEach(function (p) { s.put(p[1], p[0]); }); }); }
    };
  }
  var ALM = CFG.almacen || (G.indexedDB ? almacenIDB() : almacenMemoria());
  if (!ALM.cambiar) ALM.cambiar = function (pares, claves) { return Promise.resolve(claves && claves.length ? ALM.borrar(claves) : null).then(function () { return pares && pares.length ? ALM.poner(pares) : null; }); };

  // ===================== LO GUARDADO =====================
  var M = metaVacia();          // lo de este negocio (meta)
  var ITEMS = {};               // tipo → {clave → datos}
  var SES = null;               // {token, id, nombre, rol, esAdmin, negocio, local}
  var EST = null;               // estado derivado (caché)
  var listo = null;             // Promise de la carga
  var oyentes = [];
  var enLinea = true, ultimoError = "", errorGuardar = "";
  var pinMemoria = null;        // solo mientras dura una sesión sin señal (para pedir el token cuando vuelva)
  var colasGuardadas = {};      // usuario → había cola guardada (para vaciar su llave cuando ya no tiene nada)

  /** El meta: version (items) y versionOp (ops) hasta donde se bajó; epoca de la nube (si cambia, la copia se borra);
      ops por id; cola = lo hecho aquí que no se ha mandado (cada op con su usuario_id: solo se manda con la sesión de ESE
      usuario; se guarda aparte por usuario en "mn_cola_<negocio>_<id>"); errores = lo que no se pudo, hasta "Entendido";
      cacheUsuario = de quién es la copia de los items; desfase = hora de la nube − la del celular; contador = sube con cada
      cambio (es el "v" de /api/version). */
  function metaVacia() { return { version: 0, versionOp: 0, epoca: null, ops: [], pc: null, ultima: null, mandadas: [], cola: [], misRefs: {}, vistos: {}, errores: [],
    avisos: [], contador: 0, cacheUsuario: null, cacheRol: null, recargar: false, desfase: 0 }; }
  function pre() { return CFG.negocio + "|"; }
  function claveCola(id) { return "mn_cola_" + CFG.negocio + "_" + id; }
  /** Los pares que se guardan con el meta: el meta sin la cola y la cola de cada usuario en su propia llave. */
  function paresMeta() {
    var m = Object.assign({}, M); delete m.cola;
    var pares = [[pre() + "meta", m]], porU = {};
    M.cola.forEach(function (o) { (porU[o.usuario_id] = porU[o.usuario_id] || []).push(o); });
    Object.keys(colasGuardadas).forEach(function (u) { if (!porU[u]) pares.push([claveCola(u), []]); });
    colasGuardadas = {};
    Object.keys(porU).forEach(function (u) { pares.push([claveCola(u), porU[u]]); colasGuardadas[u] = 1; });
    return pares;
  }
  /** Guarda el meta. Si falla (sin espacio…), el error se ve en la franja y la promesa falla (quien la necesita, decide). */
  function guardarMeta() {
    return ALM.poner(paresMeta()).then(function () { if (errorGuardar) { errorGuardar = ""; } }, function (e) { malGuardado(e); throw e; });
  }
  function malGuardado(e) { errorGuardar = "No se pudo guardar en el celular" + (e && e.name === "QuotaExceededError" ? " (sin espacio)" : "") + ": " + ((e && e.message) || "error"); }
  function guardarMetaSuave() { return guardarMeta().catch(function () { avisar(); }); }
  function guardarSesion() { if (SES) LS.setItem("mn_sesion_" + CFG.negocio, JSON.stringify(SES)); else LS.removeItem("mn_sesion_" + CFG.negocio); }
  function avisar() { EST = null; var e = estado(); oyentes.slice().forEach(function (f) { try { f(e); } catch (x) {} }); }
  function dispositivo() { var d = LS.getItem("mn_disp"); if (!d) { d = "cel-" + azarHex(6); LS.setItem("mn_disp", d); } return d; }

  function iniciar() {
    if (listo) return listo;
    try { SES = JSON.parse(LS.getItem("mn_sesion_" + CFG.negocio) || "null"); } catch (e) { SES = null; }
    if (!CFG.negocio) return (listo = Promise.resolve());
    listo = Promise.all([ALM.leer(pre() + "meta"), ALM.todos(pre() + "i|"), ALM.todos("mn_cola_" + CFG.negocio + "_")]).then(function (r) {
      M = Object.assign(metaVacia(), r[0] || {});
      M.cola = [];
      r[2].forEach(function (p) { if (Array.isArray(p[1]) && p[1].length) { colasGuardadas[p[0].slice(("mn_cola_" + CFG.negocio + "_").length)] = 1; M.cola = M.cola.concat(p[1]); } });
      M.cola.sort(function (a, b) { return String(a.creado || a.hecho).localeCompare(String(b.creado || b.hecho)); });
      ITEMS = {};
      r[1].forEach(function (p) {
        var k = p[0].slice(pre().length + 2), i = k.indexOf("/");
        var tipo = k.slice(0, i), c = k.slice(i + 1);
        (ITEMS[tipo] = ITEMS[tipo] || {})[c] = p[1];
      });
      if (!Array.isArray(M.errores)) M.errores = [];
      if (!Array.isArray(M.avisos)) M.avisos = [];
    }).catch(function (e) { malGuardado(e); }).then(function () {
      try { if (G.navigator && G.navigator.storage && G.navigator.storage.persist) G.navigator.storage.persist().catch(function () {}); } catch (e) {}
      arrancarReloj(); if (SES) sincronizar();
    });
    return listo;
  }
  function claveItem(tipo, c) { return pre() + "i|" + tipo + "/" + c; }
  /** Borra la copia de los items (no la cola ni los errores) y vuelve a bajar todo desde 0. */
  function vaciarItems() {
    var claves = [];
    Object.keys(ITEMS).forEach(function (t) { Object.keys(ITEMS[t]).forEach(function (c) { claves.push(claveItem(t, c)); }); });
    ITEMS = {}; EST = null;
    M.version = 0; M.versionOp = 0; M.ops = [];
    return claves;
  }
  /** ¿Puede ver este item quien entra? (lo mismo que reparte la nube: si la copia la bajó otro en este celular). */
  function itemPara(tipo, d, id, rol, esAdmin) {
    if (esAdmin) return true;
    if (soloAdmin(tipo)) return false;
    if (rol === "Cocina") return SOLO_COCINA.indexOf(tipo) >= 0;
    if (tipo === "venta" || tipo === "turno" || tipo === "gasto") return rol === "Cajero" && d && Number(d.usuarioId) === Number(id);
    if (tipo === "cliente") return rol === "Cajero";
    return true;
  }
  function filtrarCachePara(id, esAdmin, rol) {
    if (esAdmin) return Promise.resolve();
    var claves = [];
    Object.keys(ITEMS).forEach(function (t) {
      Object.keys(ITEMS[t]).forEach(function (c) {
        if (!itemPara(t, ITEMS[t][c], id, rol, false)) { delete ITEMS[t][c]; claves.push(claveItem(t, c)); }
      });
    });
    EST = null;
    return claves.length ? ALM.borrar(claves).catch(malGuardado) : Promise.resolve();
  }
  /** Entra otra persona en este celular: su copia de los items se vuelve a bajar entera (la nube le da solo lo suyo). */
  function cambioDeUsuario(id, esAdmin, rol) {
    if (M.cacheUsuario != null && Number(M.cacheUsuario) === Number(id)) return Promise.resolve();
    if (M.version > 0 || Object.keys(ITEMS).length) M.recargar = true;
    else M.cacheUsuario = id;
    return filtrarCachePara(id, esAdmin, rol);
  }

  // ===================== LA NUBE =====================
  function sinSenal(m) { enLinea = false; var e = err(m || "Sin señal: no hay internet en este momento.", 0); e.red = true; return e; }
  /** Una llamada a la Edge Function, con tiempo límite. Sin red, tiempo agotado, 5xx o algo que no es JSON = "sin señal" (e.red). */
  function llamar(accion, args, ms) {
    var cuerpo = JSON.stringify(Object.assign({ accion: accion }, args || {}));
    if (!G.fetch) return Promise.reject(sinSenal());
    ms = ms || (CFG.tiempo + Math.floor(cuerpo.length / 1048576) * 10000);
    var ctl = null;
    try { if (typeof G.AbortController === "function") ctl = new G.AbortController(); } catch (e) { ctl = null; }
    var reloj = null;
    var tope = new Promise(function (ok, mal) {
      reloj = setTimeout(function () { try { if (ctl) ctl.abort(); } catch (e) {} mal(sinSenal("Sin señal: la nube no respondió a tiempo.")); }, ms);
    });
    var op = { method: "POST", headers: { "Content-Type": "application/json", apikey: CFG.anon, Authorization: "Bearer " + CFG.anon }, body: cuerpo };
    if (ctl) op.signal = ctl.signal;
    var p = G.fetch(CFG.url + FUNCION, op).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = null; }
        if (r.status >= 500 || !j || typeof j !== "object") throw sinSenal("La nube no está respondiendo bien (" + r.status + "). Se intenta otra vez solo.");
        enLinea = true;
        if (!r.ok) throw err(j.error || j.message || ("La nube respondió " + r.status), r.status);
        return j;
      });
    }, function (e) { if (e && e.red) throw e; throw sinSenal(); });
    return Promise.race([p, tope]).then(function (j) { clearTimeout(reloj); return j; }, function (e) { clearTimeout(reloj); throw e; });
  }

  var sincronizando = null, otraVez = false;
  function sincronizar() {
    if (!CFG.negocio) return Promise.resolve();
    if (sincronizando) { otraVez = true; return sincronizando; }
    sincronizando = (listo || iniciar()).then(sincronizarYa).then(function () { ultimoError = ""; }, function (e) { ultimoError = e.message; })
      .then(function () {
        sincronizando = null; avisar();
        if (otraVez) { otraVez = false; return sincronizar(); }
      });
    return sincronizando;
  }

  function sincronizarYa() {
    if (!SES) return Promise.resolve();
    var paso = Promise.resolve();
    // una sesión que se abrió sin señal: pedir el token de verdad ahora
    if (!SES.token && SES.local && pinMemoria)
      paso = llamar("entrar", { negocio: CFG.negocio, id: SES.id, pin: pinMemoria }).then(function (j) {
        SES.token = j.token; SES.local = false; pinMemoria = null; guardarSesion();
      }, function (e) { if (e.status === 401) { pinMemoria = null; } throw e; });
    return paso.then(function () {
      if (!SES || !SES.token) return;
      return enviarCola().then(traerDatos);
    }).catch(function (e) {
      if (e.status === 401 && SES) { SES.token = null; SES.vencida = true; guardarSesion(); }
      throw e;
    });
  }

  function limpiarDatos(d) { d = clon(d || {}); if (d && typeof d === "object") { delete d.autoriza; delete d.pin; delete d.clave; } return d; }
  /** Guarda un error para mostrarlo hasta que la persona toque "Entendido". */
  function guardarError(o, motivo) {
    if (!o || !o.ref || M.vistos[o.ref]) return;
    var ya = M.errores.filter(function (x) { return x.ref === o.ref; })[0];
    var x = { ref: o.ref, ruta: o.ruta, error: motivo || o.error || "No se pudo", hecho: o.hecho, usuario_id: o.usuario_id, datos: limpiarDatos(o.datos), visto: isoZona(new Date()) };
    if (ya) { ya.error = x.error; return; }
    M.errores.push(x);
  }
  /** Lo que el PC registró pero con un aviso (resultado.aviso / avisos). */
  function avisosDe(o) {
    var r = o && o.resultado, a = r && (r.avisos || r.aviso);
    if (typeof a === "string") a = [a];
    return Array.isArray(a) ? a.filter(function (x) { return x != null && String(x).trim() !== ""; }).map(String) : [];
  }
  function guardarAviso(o) {
    var a = avisosDe(o);
    if (!o || !o.ref || !a.length || M.vistos[o.ref]) return;
    if (M.avisos.some(function (x) { return x.ref === o.ref; })) return;
    M.avisos.push({ ref: o.ref, ruta: o.ruta, avisos: a, hecho: o.hecho, usuario_id: o.usuario_id, datos: limpiarDatos(o.datos), visto: isoZona(new Date()) });
  }

  /** Manda la cola de la persona que tiene la sesión (lo de otra se queda hasta que ella entre aquí con señal), en tandas. */
  function enviarCola() {
    if (!SES || !SES.token) return Promise.resolve();
    var mias = M.cola.filter(function (o) { return o.usuario_id === SES.id; });
    if (!mias.length) return Promise.resolve();
    var lote = [], peso = 0, quitar = {};
    for (var i = 0; i < mias.length && lote.length < 200; i++) {
      var o = mias[i], uno = { ref: o.ref, ruta: o.ruta, datos: o.datos, hecho: o.hecho, creado: o.creado || o.hecho }, n = JSON.stringify(uno).length;
      if (n > OP_MAX_BYTES) { guardarError(o, "Es muy pesado para mandarlo (más de 2 MB)."); quitar[o.ref] = 1; continue; }
      if (lote.length && peso + n > LOTE_BYTES) break;
      lote.push(uno); peso += n;
    }
    var antes = function () { M.cola = M.cola.filter(function (o) { return !quitar[o.ref]; }); };
    if (!lote.length) { antes(); EST = null; return guardarMeta().then(function () { return enviarCola(); }); }
    return llamar("enviar", { token: SES.token, dispositivo: dispositivo(), ops: lote }).then(function (r) {
      var ids = (r && r.ids) || {}, rech = {}, viejo = !(r && Array.isArray(r.rechazados));
      ((r && r.rechazados) || []).forEach(function (x) { if (x && x.ref) rech[x.ref] = x.error || "La nube no lo aceptó"; });
      var avanzo = false;
      lote.forEach(function (l) {
        var o = M.cola.filter(function (c) { return c.ref === l.ref; })[0]; if (!o) return;
        if (rech[o.ref]) { guardarError(o, rech[o.ref]); quitar[o.ref] = 1; avanzo = true; }
        else if (ids[o.ref] != null || viejo) {
          o.id = ids[o.ref] || null; o.enviado = isoZona(new Date()); M.mandadas.push(o); M.misRefs[o.ref] = Date.now(); quitar[o.ref] = 1; avanzo = true;
        }
      });
      antes(); EST = null; M.contador++;
      return guardarMeta().then(function () { if (avanzo) return enviarCola(); });
    });
  }

  /** Cada op por id (la nube manda solo las que cambiaron desde desde_op). Las ya resueltas se olvidan a los 3 días. */
  function juntarOps(nuevas, incremental) {
    var porId = {};
    if (incremental) M.ops.forEach(function (o) { porId[o.id] = o; });
    (nuevas || []).forEach(function (o) { if (o && o.id != null) porId[o.id] = o; });
    var hace3d = Date.now() - 3 * 86400000;
    M.ops = Object.keys(porId).map(function (k) { return porId[k]; }).filter(function (o) {
      if (o.estado === "pendiente" || o.estado === "aplicando") return true;
      var f = fecha(o.aplicado || o.hecho); return !f || f.getTime() > hace3d;
    }).sort(function (a, b) { return a.id - b.id; });
  }

  function traerDatos() {
    var cambios = {}, borrar = {}, epocaVista = false, hubo = false;
    var prep = Promise.resolve();
    if (M.recargar) {
      var cl = vaciarItems();
      M.recargar = false; M.cacheUsuario = SES.id;
      prep = ALM.cambiar(paresMeta(), cl).catch(function (e) { malGuardado(e); throw e; });
    }
    function pagina() {
      var t0 = Date.now();
      return llamar("datos", { token: SES.token, desde: M.version, desde_op: M.versionOp || 0 }).then(function (r) {
        if (r.epoca != null) {
          var ep = Number(r.epoca);
          if (M.epoca != null && ep !== Number(M.epoca) && !epocaVista) {
            epocaVista = true;
            var cl = vaciarItems(); cambios = {}; borrar = {};
            M.epoca = ep;
            return ALM.cambiar(paresMeta(), cl).catch(function (e) { malGuardado(e); throw e; }).then(pagina);
          }
          M.epoca = ep;
        }
        epocaVista = true;
        if (typeof r.esAdmin === "boolean" && SES && SES.esAdmin !== r.esAdmin) { SES.esAdmin = r.esAdmin; guardarSesion(); }
        (r.items || []).forEach(function (it) {
          var tipo = String(it.tipo), c = String(it.clave), k = claveItem(tipo, c);
          var mapa = ITEMS[tipo] = ITEMS[tipo] || {};
          hubo = true;
          if (it.borrado || it.datos == null) { delete mapa[c]; delete cambios[k]; borrar[k] = 1; }
          else { mapa[c] = it.datos; delete borrar[k]; cambios[k] = it.datos; }
        });
        if ((r.ops || []).length) hubo = true;
        M.version = Number(r.version) || M.version;
        var incremental = r.version_op != null;
        juntarOps(r.ops, incremental);
        if (incremental) M.versionOp = Math.max(Number(M.versionOp) || 0, Number(r.version_op) || 0);
        M.pc = r.pc || null;
        var an = fecha(r.ahora);
        if (an) M.desfase = an.getTime() - Math.round((t0 + Date.now()) / 2);
        if (r.mas) return pagina();
      });
    }
    return prep.then(pagina).then(function () {
      var enNube = {};
      M.ops.forEach(function (o) {
        enNube[o.ref] = 1;
        if (o.estado === "error" && M.misRefs[o.ref]) guardarError(o, o.error);
        if (o.estado === "aplicada" && M.misRefs[o.ref]) guardarAviso(o);
      });
      var hace2d = Date.now() - 2 * 86400000, hace30d = Date.now() - 30 * 86400000;
      M.mandadas = M.mandadas.filter(function (o) { return !enNube[o.ref] && (fecha(o.enviado) || new Date()).getTime() > hace2d; });
      Object.keys(M.misRefs).forEach(function (r) { if (M.misRefs[r] < Date.now() - 4 * 86400000) delete M.misRefs[r]; });
      M.errores = M.errores.filter(function (x) { var f = fecha(x.visto); return !f || f.getTime() > hace30d; });
      M.avisos = (M.avisos || []).filter(function (x) { var f = fecha(x.visto); return !M.vistos[x.ref] && (!f || f.getTime() > hace30d); });
      Object.keys(M.vistos).forEach(function (r) { if (!M.misRefs[r] && !enNube[r] && !M.errores.some(function (x) { return x.ref === r; })) delete M.vistos[r]; });
      M.ultima = isoZona(new Date());
      if (M.cacheUsuario == null && SES) M.cacheUsuario = SES.id;
      if (hubo) M.contador++;
      EST = null;
      var pares = Object.keys(cambios).map(function (k) { return [k, cambios[k]]; }).concat(paresMeta());
      return ALM.cambiar(pares, Object.keys(borrar)).then(function () { errorGuardar = ""; }, function (e) {
        malGuardado(e);
        M.version = 0; M.versionOp = 0;
        throw err(errorGuardar);
      });
    });
  }

  // ===================== EL ESTADO (items + ops re-aplicadas) =====================
  function Estado() {
    this.t = {};
    this.propios = {};
    this.mapa = {};       // negativo → real (de las ops ya aplicadas, y alias: el plato que se juntó con otro)
    this.conflictos = {}; // ref → op de ESTE celular que ya no se puede re-aplicar
  }
  Estado.prototype.real = function (id) {
    if (typeof id === "string" && !/^-?\d+$/.test(id)) return id;
    var n = Number(id);
    if (!isFinite(n) || n === 0) return n;
    for (var i = 0; i < 4; i++) { var v = this.mapa[String(n)]; if (v == null || Number(v) === n) break; n = Number(v); }
    return n;
  };
  Estado.prototype.mapaDe = function (tipo) { return this.t[tipo] || (this.t[tipo] = {}); };
  Estado.prototype.get = function (tipo, id) { var m = this.t[tipo]; if (!m) return null; return m[String(this.real(id))] || m[String(id)] || null; };
  Estado.prototype.todos = function (tipo) { var m = this.t[tipo] || {}; return Object.keys(m).map(function (k) { return m[k]; }); };
  Estado.prototype.mut = function (tipo, id) {
    var m = this.mapaDe(tipo), k = String(this.real(id));
    if (!m[k]) { if (m[String(id)]) k = String(id); else return null; }
    var pk = tipo + "/" + k;
    if (!this.propios[pk]) { m[k] = clon(m[k]); this.propios[pk] = 1; }
    return m[k];
  };
  Estado.prototype.poner = function (tipo, id, datos) { var k = String(id); this.mapaDe(tipo)[k] = datos; this.propios[tipo + "/" + k] = 1; return datos; };
  /** Copia propia de un item buscándolo por el objeto (para claves que no son el id, p. ej. gasto/"Caja-7"). */
  Estado.prototype.mutClave = function (tipo, obj) {
    var m = this.mapaDe(tipo), k = Object.keys(m).filter(function (x) { return m[x] === obj; })[0];
    if (k == null) return null;
    var pk = tipo + "/" + k;
    if (!this.propios[pk]) { m[k] = clon(m[k]); this.propios[pk] = 1; }
    return m[k];
  };
  Estado.prototype.config = function () { return (this.t.config && this.t.config.negocio) || {}; };
  Estado.prototype.alias = function (nuevo, real) { if (nuevo != null && Number(nuevo) < 0 && Number(nuevo) !== Number(real)) this.mapa[String(nuevo)] = Number(real); };

  /** Cambia cada entero negativo conocido (ids que ya creó el PC) por su real. */
  var DINERO = ["esperado", "contado", "monto", "base", "propina", "descuento", "recibido", "total", "valor"];
  function reemplazar(v, mapa) {
    if (Array.isArray(v)) return v.map(function (x) { return reemplazar(x, mapa); });
    if (v && typeof v === "object") { var o = {}; Object.keys(v).forEach(function (k) { o[k] = k === "_nuevo" || DINERO.indexOf(k) >= 0 ? v[k] : reemplazar(v[k], mapa); }); return o; }
    if (typeof v === "number" && v <= -1000000 && mapa[String(v)] != null) return Number(mapa[String(v)]);
    if (typeof v === "string" && /^-\d{7}$/.test(v) && mapa[v] != null) return String(mapa[v]);
    return v;
  }

  /** Las ops que todavía no están en los items, en orden: las pendientes de la nube, lo mandado que aún no se ve y la cola. */
  function opsEnCamino() {
    var vistas = {}, l = [];
    M.ops.filter(function (o) { return o.estado === "pendiente" || o.estado === "aplicando"; }).sort(function (a, b) { return a.id - b.id; })
      .forEach(function (o) { vistas[o.ref] = 1; l.push(o); });
    M.mandadas.forEach(function (o) { if (!vistas[o.ref]) { vistas[o.ref] = 1; l.push(o); } });
    M.cola.forEach(function (o) { if (!vistas[o.ref]) l.push(o); });
    return l;
  }

  function usuarioDe(st, id) {
    var u = st.get("usuario", id);
    if (u) return { id: Number(u.id), nombre: u.nombre, rol: u.rol, esAdmin: bool(u.esAdmin) || u.rol === "Admin" };
    if (SES && SES.id === Number(id)) return { id: SES.id, nombre: SES.nombre, rol: SES.rol, esAdmin: !!SES.esAdmin };
    return { id: Number(id) || 0, nombre: "", rol: "", esAdmin: false };
  }

  function derivar() {
    var st = new Estado();
    Object.keys(ITEMS).forEach(function (tipo) { st.t[tipo] = Object.assign({}, ITEMS[tipo]); });
    M.ops.forEach(function (o) {
      var nu = o.resultado && o.resultado.nuevos;
      if (o.estado === "aplicada" && nu) Object.keys(nu).forEach(function (k) { st.mapa[k] = nu[k]; });
    });
    opsEnCamino().forEach(function (o) {
      var f = EFECTOS[o.ruta];
      if (!f) return;
      try { f(st, reemplazar(o.datos || {}, st.mapa), ctxDe(st, o)); }
      catch (e) {
        if (esMia(o)) st.conflictos[o.ref] = { ref: o.ref, ruta: o.ruta, error: (e && e.message) || "No se pudo", hecho: o.hecho, usuario_id: o.usuario_id, datos: o.datos };
      }
    });
    return st;
  }
  function esMia(o) {
    if (M.misRefs[o.ref]) return true;
    return M.cola.some(function (c) { return c.ref === o.ref; }) || M.mandadas.some(function (c) { return c.ref === o.ref; });
  }
  function ctxDe(st, o) { return { u: usuarioDe(st, o.usuario_id), hecho: fecha(o.hecho) || new Date(), ref: o.ref, op: o, nueva: false }; }
  function estadoActual() { if (!EST) EST = derivar(); return EST; }
  function version() { return n0(M.version) + n0(M.versionOp) + n0(M.contador); }

  // ===================== ROLES (los mismos de ApiLocal.PermisosDe) =====================
  function permisos(u) {
    var admin = !!u.esAdmin || u.rol === "Admin", caja = admin || u.rol === "Cajero";
    return { pedir: admin || u.rol === "Cajero" || u.rol === "Mesero", cobrar: caja, caja: caja, gastos: caja, porFuera: admin, fiados: caja,
      anular: caja, descuento: caja, autorizar: caja && !admin, informe: admin, cocina: admin || u.rol === "Cocina", admin: admin };
  }
  function exigir(ok, m) { if (!ok) throw prohibido(m); }
  /** La autorización de un administrador (descuento o anular de un cajero). Solo al hacerlo AQUÍ: la nube le quita el PIN a
      las ops que bajan de otros celulares, y el PC la revisa de verdad al aplicarla. */
  function exigirAutoriza(st, d, c, que) {
    if (!c.nueva || !permisos(c.u).autorizar) return;
    var a = d.autoriza;
    var admins = st.config().admins || [];
    if (!a || !a.id || !String(a.pin || "").trim() || (admins.length && !admins.some(function (x) { return Number(x.id) === Number(a.id); })))
      throw prohibido(que + " necesita la autorización de un administrador (su PIN o su clave).", "autorizar");
  }

  // ===================== PIEZAS =====================
  function ahora() { return ahoraCorregida(); }
  function mediosCaja(st) { var m = st.config().mediosCaja; return Array.isArray(m) && m.length ? m : DE_CAJA; }
  function medios(st) { var m = st.config().medios; return Array.isArray(m) && m.length ? m : MEDIOS; }
  function hoyTexto() { return diaDe(ahora()); }
  function nombreSalon(st, id) { var s = st.get("salon", id); return s ? s.nombre : ""; }
  function porId(a, b) { return n0(a.id) - n0(b.id); }
  function porNombre(a, b) { return String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"); }
  /** ORDER BY Orden, Nombre (salones, categorías) como MesasDatos/CartaDatos. */
  function porOrden(a, b) { return (n0(a.orden) - n0(b.orden)) || porNombre(a, b) || porId(a, b); }
  function activo(x) { return x && x.activo !== false && x.activo !== "false" && x.activa !== false && x.activa !== "false"; }
  function noAnulado(i) { return i.estado !== "Anulado"; }
  function itemsDe(c) { return (c && c.items) || []; }
  function cantSinPagar(i) { return i.pagado ? 0 : Math.max(0, n0(i.cant) - n0(i.cantPagada)); }
  function impDeItem(st, i) { if (i.impuesto) return i.impuesto; var p = st.get("plato", i.plato); return (p && p.impuesto) || "INC"; }

  function cuentasAbiertas(st) { return st.todos("cuenta").filter(function (c) { return c.abierta !== false && c.abierta !== "false"; }); }
  function abierta(c) { return c && c.abierta !== false && c.abierta !== "false"; }
  function totalDe(c) { return itemsDe(c).filter(noAnulado).reduce(function (s, i) { return s + n0(i.cant) * n0(i.precio); }, 0); }
  function pagadoDe(c) { return n0(c.pagado); }
  function pendienteDe(c) { return totalDe(c) - pagadoDe(c); }
  function sumaEstado(c, est) { return itemsDe(c).filter(function (i) { return est.indexOf(i.estado) >= 0; }).reduce(function (s, i) { return s + n0(i.cant); }, 0); }
  function impuestoDe(st, c) {
    var g = {};
    itemsDe(c).filter(noAnulado).forEach(function (i) { var t = tarifa(impDeItem(st, i)); g[t] = (g[t] || 0) + n0(i.cant) * n0(i.precio); });
    return Object.keys(g).reduce(function (s, t) { t = Number(t); return t > 0 ? s + Math.round(g[t] - g[t] / (1 + t)) : s; }, 0);
  }
  /** La cuenta abierta de una mesa (o del pedido para llevar: mesa = −cuenta). */
  function cuentaDeMesa(st, mesaId) {
    mesaId = n0(mesaId);
    if (mesaId < 0 && mesaId > -1000000) { var c0 = st.get("cuenta", -mesaId); return abierta(c0) ? c0 : null; }
    var r = st.real(mesaId);
    return cuentasAbiertas(st).filter(function (c) { return n0(c.mesa) > 0 && st.real(c.mesa) === r; })[0] || null;
  }
  function exigirCuentaDeMesa(st, mesaId) {
    var c = cuentaDeMesa(st, mesaId);
    if (!c) throw err("Esa mesa ya no tiene cuenta abierta (la cobraron o la liberaron).");
    return st.mut("cuenta", c.id);
  }
  /** La cuenta del cobro: "cuenta" o "mesa" (negativo = −cuenta de un pedido para llevar). */
  function cuentaDe(st, d) {
    var id = n0(d.cuenta), c = null;
    if (id) c = st.get("cuenta", id);
    else if (n0(d.mesa)) c = cuentaDeMesa(st, d.mesa);
    // la cuenta nueva de otra op que no quedó: la de la mesa (igual hace el PC con NubeIds en 0)
    if (!c && id < 0 && n0(d.mesa) > 0) c = cuentaDeMesa(st, d.mesa);
    if (!abierta(c)) throw err("Esa cuenta ya no está abierta (la cobraron o la liberaron).");
    return c;
  }
  function itemDe(c, id, st) { var r = st.real(id); return itemsDe(c).filter(function (i) { return st.real(i.id) === r; })[0] || null; }
  function estadoJson(st, c, t) {
    var tot = totalDe(c), pag = pagadoDe(c);
    return { cuenta: c.id, mesa: c.mesa, nombre: c.nombreMesa, salon: n0(c.mesa) < 0 ? "Para llevar" : c.salon, mesero: c.mesero, meseroId: n0(c.meseroId),
      personas: n0(c.personas), min: minDesde(c.abiertaA, t), total: tot, pagado: pag, pendiente: tot - pag,
      porEnviar: sumaEstado(c, ["PorEnviar"]), enCocina: sumaEstado(c, ["Enviado", "Preparando"]), listos: sumaEstado(c, ["Listo"]), pidio: !!c.pidio };
  }
  function ultimaRonda(c) {
    var its = itemsDe(c).filter(noAnulado), r = its.reduce(function (m, i) { return Math.max(m, n0(i.ronda)); }, 0);
    if (!r) return null;
    return { ronda: r, platos: its.filter(function (i) { return n0(i.ronda) === r; }).map(function (i) { return { plato: i.plato, nombre: i.nombre, cant: i.cant, nota: i.nota || null }; }) };
  }
  function mesaJson(st, mesaId) {
    mesaId = n0(mesaId);
    var m = st.get("mesa", mesaId), c = cuentaDeMesa(st, mesaId), t = ahora();
    if (!m && mesaId < 0 && c) m = { id: mesaId, nombre: c.nombreMesa, salon: 0, puestos: 1, _llevar: true };
    if (!m) throw err("No existe esa mesa.");
    var its = c ? itemsDe(c).filter(noAnulado) : [];
    return { id: m.id, nombre: m.nombre, salon: m._llevar ? "Para llevar" : nombreSalon(st, m.salon), puestos: m.puestos,
      cuenta: c ? c.id : 0, mesero: c ? c.mesero : null, personas: c ? n0(c.personas) : m.puestos, min: c ? minDesde(c.abiertaA, t) : 0,
      total: c ? totalDe(c) : 0, impuesto: c ? impuestoDe(st, c) : 0, v: version(), pidio: !!(c && c.pidio), pagado: c ? pagadoDe(c) : 0,
      items: its.map(function (i) { return { id: i.id, plato: i.plato, nombre: i.nombre, cant: i.cant, precio: i.precio, valor: n0(i.cant) * n0(i.precio), nota: i.nota || null, estado: i.estado, ronda: n0(i.ronda), estacion: i.estacion, pagado: !!i.pagado }; }),
      pendiente: c ? pendienteDe(c) : 0, ultimaRonda: c ? ultimaRonda(c) : null };
  }
  function platoCarta(p) { return { id: p.id, cod: p.cod, nombre: p.nombre, cat: p.cat, precio: p.precio, desc: p.desc }; }

  // ---- cocina ----
  function comandas(st, estacion, t) {
    var desde = t.getTime() - 12 * 3600000, limite = t.getTime() - 15 * 60000, por = {}, orden = [];
    var filas = [];
    st.todos("cuenta").forEach(function (c) {
      itemsDe(c).forEach(function (i) {
        if (n0(i.ronda) <= 0) return;
        var f = fecha(i.enviadoA); if (!f || f.getTime() < desde) return;
        if (estacion && i.estacion !== estacion) return;
        filas.push({ c: c, i: i, f: f });
      });
    });
    filas.sort(function (a, b) { return a.f - b.f || n0(a.i.id) - n0(b.i.id); });
    filas.forEach(function (x) {
      var c = x.c, i = x.i, k = c.id + "-" + i.ronda + "-" + i.estacion, cm = por[k];
      if (!cm) { cm = por[k] = { clave: k, cuenta: c.id, ronda: n0(i.ronda), estacion: i.estacion, mesa: n0(c.mesa) < 0 ? (c.tipo || "Para llevar") : c.nombreMesa, salon: n0(c.mesa) < 0 ? "" : c.salon, mesero: c.mesero, personas: n0(c.personas), _env: x.f, _fin: null, pendiente: false, platos: [] }; orden.push(cm); }
      cm.platos.push({ id: i.id, nombre: i.nombre, cant: i.cant, nota: i.nota || null, estado: i.estado, motivo: i.motivo || null });
      if (i.estado === "Enviado" || i.estado === "Preparando") cm.pendiente = true;
      [i.listoA, i.entregadoA, i.anuladoA].forEach(function (s) { var g = fecha(s); if (g && (!cm._fin || g > cm._fin)) cm._fin = g; });
    });
    return orden.filter(function (cm) {
      if (cm.pendiente) { cm._fin = null; return true; }
      if (cm.platos.every(function (p) { return p.estado === "Anulado"; })) return false;
      return cm._fin && cm._fin.getTime() >= limite;
    }).map(function (cm) {
      var r = { clave: cm.clave, cuenta: cm.cuenta, ronda: cm.ronda, estacion: cm.estacion, mesa: cm.mesa, salon: cm.salon, mesero: cm.mesero, personas: cm.personas,
        enviado: hhmm(cm._env), min: Math.max(0, Math.floor(((cm._fin || t) - cm._env) / 60000)), pendiente: cm.pendiente, platos: cm.platos };
      return r;
    });
  }
  function listos(st, t, u) {
    var l = [];
    cuentasAbiertas(st).forEach(function (c) {
      itemsDe(c).forEach(function (i) {
        if (i.estado !== "Listo") return;
        l.push({ ItemId: i.id, MesaId: n0(c.mesa) > 0 ? c.mesa : 0, Mesa: n0(c.mesa) > 0 ? c.nombreMesa : "", MeseroId: c.meseroId || null, Mesero: c.mesero || "", Plato: i.nombre,
          Cantidad: n0(i.cant), min: minDesde(i.listoA, t), mio: Number(c.meseroId) === Number(u.id), _f: fecha(i.listoA) || t });
      });
    });
    l.sort(function (a, b) { return a._f - b._f; });
    l.forEach(function (x) { delete x._f; });
    return l;
  }
  function pendientesCocina(st, t) { return comandas(st, null, t).filter(function (c) { return c.pendiente; }); }
  function resumenCocina(cms) {
    return { n: cms.length, platos: cms.reduce(function (s, c) { return s + c.platos.filter(function (p) { return p.estado === "Enviado" || p.estado === "Preparando"; }).reduce(function (a, p) { return a + n0(p.cant); }, 0); }, 0),
      vieja: cms.reduce(function (m, c) { return Math.max(m, c.min); }, 0) };
  }

  // ---- caja ----
  /** Los turnos abiertos en el orden de las cajas (CajaDatos.TurnosAbiertos: ORDER BY c.Orden = el orden de config.cajas). */
  function porCaja(st) {
    var orden = {}; cajasConfig(st).forEach(function (c, i) { orden[String(c.id)] = i; });
    return function (a, b) { var x = orden[String(a.cajaId)], y = orden[String(b.cajaId)]; return ((x == null ? 1e6 : x) - (y == null ? 1e6 : y)) || porId(a, b); };
  }
  function turnosAbiertos(st) { return st.todos("turno").filter(function (t) { return t.abierto !== false && t.abierto !== "false"; }).sort(porCaja(st)); }
  /** Todas las cajas abiertas, también las de otros cajeros (que no bajan como item): config.abiertos del PC. */
  function turnosOcupados(st) {
    var ab = turnosAbiertos(st), vistos = {};
    st.todos("turno").forEach(function (t) { vistos[String(st.real(t.id))] = 1; });
    (st.config().abiertos || []).forEach(function (x) { if (x && !vistos[String(st.real(x.id))]) ab.push(x); });
    return ab.sort(porCaja(st));
  }
  function turnoAbiertoDe(st, uid) { return turnosAbiertos(st).filter(function (t) { return Number(t.usuarioId) === Number(uid); })[0] || null; }
  function cajasConfig(st) { var c = st.config().cajas; return Array.isArray(c) ? c : []; }
  function turnoJson(t, u) { return { id: t.id, cajaId: t.cajaId, caja: t.caja, cajero: t.cajero, desde: t.desde, baseEfectivo: n0(t.baseEfectivo), mio: Number(t.usuarioId) === Number(u.id), abierto: t.abierto !== false && t.abierto !== "false" }; }
  function cajasJson(st, u) {
    var ab = turnosAbiertos(st), mio = ab.filter(function (t) { return Number(t.usuarioId) === Number(u.id); })[0], adm = permisos(u).admin;
    return { abiertos: ab.filter(function (t) { return adm || Number(t.usuarioId) === Number(u.id); }).map(function (t) { return turnoJson(t, u); }),
      libres: cajasConfig(st).filter(function (c) { return !turnosOcupados(st).some(function (t) { return Number(t.cajaId) === Number(c.id); }); }).map(function (c) { return { id: c.id, nombre: c.nombre }; }),
      mio: mio ? mio.id : 0, sugerido: mio ? mio.id : (adm && ab.length === 1 ? ab[0].id : 0), puedeEscoger: adm };
  }
  /** El turno donde va la plata (ApiLocal.TurnoDe). */
  function turnoDe(st, d, u, c) {
    try { return turnoDe0(st, d, u, c); }
    catch (e) {
      // re-aplicando lo de OTRA persona cuyo turno este celular no recibe (un mesero, o una cajera con la caja de otro):
      // la cuenta sí cambia (la mesa queda libre, el fiado debe) aunque la plata de esa caja no se vea aquí
      if (c && !c.nueva && SES && Number(SES.id) !== Number(u.id) && !SES.esAdmin)
        return { id: n0(d.turno), caja: "", cajero: u.nombre, usuarioId: u.id, abierto: true, baseEfectivo: 0, _ajeno: true };
      throw e;
    }
  }
  function turnoDe0(st, d, u, c) {
    var id = n0(d.turno), ab = turnosAbiertos(st), adm = permisos(u).admin;
    if (c) c.reasignado = 0;
    if (id) {
      var r = st.real(id), t = ab.filter(function (x) { return st.real(x.id) === r; })[0];
      if (!t && c && !c.nueva) t = turnoCerradoReaplicar(st, u, r, c);
      if (!t) {
        var otro = turnosOcupados(st).filter(function (x) { return st.real(x.id) === r; })[0];
        if (otro && Number(otro.usuarioId) !== Number(u.id) && !adm) throw prohibido("Esa caja la tiene abierta " + otro.cajero + ": la plata solo puede entrar o salir de tu caja.");
        throw err("Esa caja ya se cerró: escoge otra o abre la tuya.");
      }
      if (c && c.reasignado && st.real(c.reasignado) === st.real(t.id)) return t;
      if (Number(t.usuarioId) !== Number(u.id) && !adm) throw prohibido("Esa caja la tiene abierta " + t.cajero + ": la plata solo puede entrar o salir de tu caja.");
      return t;
    }
    var mio = ab.filter(function (x) { return Number(x.usuarioId) === Number(u.id); })[0];
    if (mio) return mio;
    if (adm && ab.length === 1) return ab[0];
    if (adm && ab.length > 1) throw err("Hay " + ab.length + " cajas abiertas: escoge en cuál va.");
    throw err(SIN_TURNO, 409, "sin_turno");
  }
  /** ApiLocal.TurnoCerradoDesdeNube: lo que llega después de cerrada su caja entra en la del usuario (o la única abierta). */
  function turnoCerradoReaplicar(st, u, r, c) {
    var original = st.get("turno", r);
    if (!original || (original.abierto !== false && original.abierto !== "false")) return null;
    var propia = Number(original.usuarioId) === Number(u.id), ocu = turnosOcupados(st);
    var t = turnoAbiertoDe(st, u.id);
    if (!t && (permisos(u).admin || propia) && ocu.length === 1) {
      t = st.get("turno", ocu[0].id);
      if (!t) t = st.poner("turno", ocu[0].id, { id: ocu[0].id, cajaId: ocu[0].cajaId, caja: ocu[0].caja, cajero: ocu[0].cajero, usuarioId: ocu[0].usuarioId, abierto: true, baseEfectivo: 0, resumen: resumenVacio(0), _deOtro: true });
    }
    if (!t) throw err(ocu.length === 0
      ? "Cuando llegó esto, la caja ya estaba cerrada y no había ninguna abierta: abre una caja en el PC y vuelve a registrarlo."
      : "Cuando llegó esto, la caja ya estaba cerrada: regístralo en el PC en la caja que es.");
    if (propia) c.reasignado = t.id;
    return t;
  }
  function exigirCajaPropia(u, t, c) {
    if (permisos(u).admin || !t || Number(t.usuarioId) === Number(u.id)) return;
    if (c && c.reasignado && t && Number(c.reasignado) === Number(t.id)) return;
    throw prohibido("Esa caja la abrió " + t.cajero + ": solo puedes mover la plata de tu caja.");
  }
  function resumenVacio(base) {
    return { facturas: 0, anuladas: 0, ventas: 0, consumo: 0, descuentos: 0, propinas: 0, impuestos: 0, fiado: 0, abonos: 0, entradas: 0, salidas: 0, personas: 0,
      porMedio: [], esperado: DE_CAJA.map(function (m) { return { medio: m, valor: m === "Efectivo" ? n0(base) : 0 }; }), propinasPorMesero: [], movimientos: [] };
  }
  /** El resumen del turno para cambiarlo (copia propia en el estado). */
  function resumenMut(st, t) { if (t._ajeno) return resumenVacio(0); var tm = st.mut("turno", t.id); if (!tm.resumen) tm.resumen = resumenVacio(tm.baseEfectivo); return tm.resumen; }
  function sumarLista(l, k, nombre, v) {
    var x = l.filter(function (y) { return y[k] === nombre; })[0];
    if (!x) { x = {}; x[k] = nombre; x.valor = 0; l.push(x); }
    x.valor = n0(x.valor) + v;
  }
  function resumenJson(st, t, u) {
    var r = clon(t.resumen || resumenVacio(t.baseEfectivo));
    var tj = turnoJson(t, u);
    r.porMedio = (r.porMedio || []).filter(function (x) { return n0(x.valor) !== 0; });
    r.movimientos = (r.movimientos || []).slice(0, 60);
    var o = { turno: tj };
    ["facturas", "anuladas", "ventas", "consumo", "descuentos", "propinas", "impuestos", "fiado", "abonos", "entradas", "salidas", "personas"].forEach(function (k) { o[k] = n0(r[k]); });
    o.porMedio = r.porMedio; o.esperado = r.esperado || resumenVacio(t.baseEfectivo).esperado; o.propinasPorMesero = r.propinasPorMesero || [];
    o.movimientos = r.movimientos.map(function (m) { var x = Object.assign({}, m); delete x.clienteId; return x; });
    o.puedeCerrar = tj.abierto && (tj.mio || permisos(u).admin);
    return o;
  }
  function efectivoEsperado(t) { var e = ((t.resumen && t.resumen.esperado) || []).filter(function (x) { return x.medio === "Efectivo"; })[0]; return e ? n0(e.valor) : n0(t.baseEfectivo); }
  /** Un movimiento de caja nuevo en el resumen del turno. */
  function movimiento(st, t, id, tipo, cat, concepto, medio, monto, c, cliente) {
    var r = resumenMut(st, t);
    var m = { id: id, hora: hhmm(c.hecho), tipo: tipo, categoria: cat, concepto: concepto, medio: medio, monto: monto, cliente: cliente ? cliente.nombre : "", estado: "Activo", quien: c.u.nombre, delSistema: false };
    if (cliente) m.clienteId = cliente.id;
    r.movimientos = [m].concat(r.movimientos || []);
    sumarMovimiento(r, m, 1);
    return m;
  }
  function sumarMovimiento(r, m, s) {
    var v = n0(m.monto) * s;
    if (m.tipo === "Ingreso") { if (m.categoria === "Abono") r.abonos = n0(r.abonos) + v; else r.entradas = n0(r.entradas) + v; }
    else r.salidas = n0(r.salidas) + v;
    if (m.medio !== "Fiado") sumarLista(r.esperado, "medio", m.medio, m.tipo === "Ingreso" ? v : -v);
  }
  /** Una factura en el resumen de su turno (s = 1 al cobrar, −1 al anular). */
  function sumarVenta(st, t, v, s) {
    var r = resumenMut(st, t);
    if (s > 0) r.facturas = n0(r.facturas) + 1; else { r.facturas = n0(r.facturas) - 1; r.anuladas = n0(r.anuladas) + 1; }
    r.ventas = n0(r.ventas) + s * n0(v.total); r.consumo = n0(r.consumo) + s * n0(v.consumo); r.descuentos = n0(r.descuentos) + s * n0(v.descuento);
    r.propinas = n0(r.propinas) + s * n0(v.propina); r.impuestos = n0(r.impuestos) + s * n0(v.impuestos);
    if (v.tipo !== "Parte" || n0(v.parte) === 1) r.personas = n0(r.personas) + s * n0(v.personas);
    if (n0(v.propina)) sumarLista(r.propinasPorMesero = r.propinasPorMesero || [], "mesero", v.mesero || "", s * n0(v.propina));
    (v.pagos || []).forEach(function (p) {
      sumarLista(r.porMedio = r.porMedio || [], "medio", p.medio, s * n0(p.monto));
      if (p.medio === "Fiado") r.fiado = n0(r.fiado) + s * n0(p.monto);
      else sumarLista(r.esperado, "medio", p.medio, s * n0(p.monto));
    });
  }
  function buscarMovimiento(st, id) {
    var r = st.real(id), x = null;
    st.todos("turno").forEach(function (t) { ((t.resumen && t.resumen.movimientos) || []).forEach(function (m) { if (!x && st.real(m.id) === r) x = { t: t, m: m }; }); });
    return x;
  }

  // ---- clientes y ventas ----
  function clienteJson(c) { var cupo = n0(c.cupo), s = n0(c.saldo); return { id: c.id, nombre: c.nombre, documento: c.documento || null, telefono: c.telefono || null, saldo: s, cupo: cupo, disponible: cupo > 0 ? Math.max(0, cupo - s) : null }; }
  function clienteMov(st, id, concepto, cargo, abono, c, venta) {
    var cl = st.mut("cliente", id); if (!cl) return;
    cl.saldo = n0(cl.saldo) + cargo - abono;
    cl.movimientos = [{ fecha: fmt(c.hecho), concepto: concepto, cargo: cargo, abono: abono, saldo: cl.saldo, venta: venta || 0 }].concat(cl.movimientos || []).slice(0, 60);
  }
  var EXTRA_VENTA = ["dia", "hora", "turnoId", "usuarioId", "cuentaId", "items", "_cobro", "_n"];
  function ventaJson(st, v) { var o = clon(v); EXTRA_VENTA.forEach(function (k) { delete o[k]; }); if (!o.negocio) o.negocio = clon(st.config().ticket || { nombre: st.config().negocio || "" }); return o; }
  function exigirVentaPropia(st, u, v) {
    if (permisos(u).admin) return;
    var t = st.get("turno", v.turnoId);
    if (!t || Number(t.usuarioId) !== Number(u.id)) throw prohibido("Esa factura es de otra caja: solo ves las de la tuya.");
  }
  function ventasDelDia(st, dia) { return st.todos("venta").filter(function (v) { return (v.dia || String(v.fecha || "").slice(0, 10)) === dia; }); }
  /** Lo último primero (como el PC por Id); las del celular, en el orden en que se cobraron (_n). */
  function ordenVentas(a, b) { var k = function (v) { return v._n ? 1e12 + v._n : n0(v.id); }; return String(b.fecha).localeCompare(String(a.fecha)) || k(b) - k(a); }

  /** VentasDatos.Preparar: lo que se cobraría (sin guardar). */
  function preparar(st, cuenta, d, cfg) {
    var tipo = d.tipo === "Platos" || d.tipo === "Parte" ? d.tipo : "Completa";
    var items = itemsDe(cuenta).filter(noAnulado), sinPagar = items.filter(function (i) { return cantSinPagar(i) > 0; });
    var pendiente = pendienteDe(cuenta), partesHechas = n0(cuenta.partesHechas);
    var v = { tipo: tipo, parte: 0, partes: 0, consumo: 0, descuento: 0, impuestos: 0, propina: 0, total: 0, lineas: [] };
    if (pendiente <= 0) throw err("Esa cuenta ya está pagada.");
    if (tipo === "Platos") {
      if (partesHechas > 0) throw err("Ya se pagaron partes iguales de esta cuenta: cobra el resto en partes o completo.");
      var pl = {};
      (Array.isArray(d.platos) ? d.platos : []).forEach(function (x) { var it = st.real(x && x.item), n = ent(x && x.cant); if (it && n > 0) pl[it] = (pl[it] || 0) + n; });
      if (!Object.keys(pl).length) throw err("Escoge qué platos paga.");
      Object.keys(pl).forEach(function (k) {
        var it = sinPagar.filter(function (i) { return String(st.real(i.id)) === k; })[0];
        if (!it) throw err("Uno de los platos escogidos ya se pagó o se quitó. Vuelve a abrir el cobro.");
        if (it.estado === "PorEnviar") throw err(it.nombre + " no se ha enviado a cocina: envíalo o quítalo antes de cobrar.");
        var n = Math.min(pl[k], cantSinPagar(it));
        v.lineas.push({ item: it.id, plato: it.plato, nombre: it.nombre, cant: n, precio: n0(it.precio), valor: n * n0(it.precio), impuesto: impDeItem(st, it) });
      });
      v.consumo = v.lineas.reduce(function (s, l) { return s + l.valor; }, 0);
      if (v.consumo >= pendiente) v.tipo = "Completa";
    } else {
      if (sinPagar.some(function (i) { return i.estado === "PorEnviar"; })) throw err("Hay platos sin enviar a cocina: envíalos o quítalos antes de cobrar.");
      var partes = Math.max(1, ent(d.partes));
      if (v.tipo === "Parte" && partes === 1) v.tipo = "Completa";
      v.consumo = v.tipo === "Parte" ? Math.round(pendiente / partes) : pendiente;
      if (v.tipo === "Parte") { v.parte = partesHechas + 1; v.partes = partesHechas + partes; }
      else if (partesHechas > 0) { v.tipo = "Parte"; v.parte = partesHechas + 1; v.partes = partesHechas + 1; }
      var base = sinPagar.reduce(function (s, i) { return s + cantSinPagar(i) * n0(i.precio); }, 0), f = base === 0 ? 0 : v.consumo / base;
      sinPagar.forEach(function (i) {
        var cs = cantSinPagar(i);
        v.lineas.push({ item: i.id, plato: i.plato, nombre: i.nombre, cant: f === 1 ? cs : r3(cs * f), precio: n0(i.precio), valor: Math.round(cs * n0(i.precio) * f), impuesto: impDeItem(st, i) });
      });
      var dif = v.consumo - v.lineas.reduce(function (s, l) { return s + l.valor; }, 0);
      if (dif && v.lineas.length) v.lineas.slice().sort(function (a, b) { return b.valor - a.valor; })[0].valor += dif;
    }
    var desc = leerPlata(d.descuento);
    if (desc > v.consumo) throw err("El descuento no puede pasar del valor a cobrar (" + plata(v.consumo) + ").");
    v.descuento = Math.round(desc);
    v.motivoDescuento = txt(d.motivoDescuento);
    var pct = n0(cfg.propinaPct != null ? cfg.propinaPct : 10);
    v.propinaSugerida = Math.round((v.consumo - v.descuento) * pct / 100 / 100) * 100;
    v.propina = d.propina === "sugerida" || bool(d.propinaSugerida) ? v.propinaSugerida : Math.round(leerPlata(d.propina));
    v.total = v.consumo - v.descuento + v.propina;
    var fd = v.consumo === 0 ? 0 : v.descuento / v.consumo, g = {};
    v.lineas.forEach(function (l) { var t = tarifa(l.impuesto); g[t] = (g[t] || 0) + l.valor; });
    v.impuestos = Object.keys(g).reduce(function (s, t) { t = Number(t); if (t <= 0) return s; var b = g[t] * (1 - fd); return s + Math.round(b - b / (1 + t)); }, 0);
    return v;
  }
  function preparadoJson(st, cuenta, v, cli, cfg) {
    return { cuenta: cuenta.id, titulo: cuenta.nombreMesa, mesero: cuenta.mesero, personas: n0(cuenta.personas), pendiente: pendienteDe(cuenta), pagado: pagadoDe(cuenta),
      partesHechas: n0(cuenta.partesHechas), porEnviar: sumaEstado(cuenta, ["PorEnviar"]), propinaPct: n0(cfg.propinaPct != null ? cfg.propinaPct : 10), propinaSugerida: v.propinaSugerida,
      cliente: cli ? clienteJson(cli) : null,
      venta: { tipo: v.tipo, parte: v.parte, partes: v.partes, consumo: v.consumo, descuento: v.descuento, impuestos: v.impuestos, propina: v.propina, total: v.total,
        lineas: v.lineas.map(function (l) { return { item: l.item, nombre: l.nombre, cant: l.cant, precio: l.precio, valor: l.valor }; }) },
      items: itemsDe(cuenta).filter(noAnulado).map(function (i) { var cs = i.pagado ? n0(i.cant) : cantSinPagar(i); return { id: i.id, nombre: i.nombre, cant: i.pagado ? n0(i.cant) : cs, precio: n0(i.precio), valor: (i.pagado ? n0(i.cant) : cs) * n0(i.precio), estado: i.estado, nota: i.nota || null, pagado: !!i.pagado || cs === 0 }; }),
      medios: medios(st) };
  }

  // ---- informe (suma de los items informe/<día> + lo cobrado en el celular que aún no llega) ----
  function informe(st, desde, hasta) {
    var r = { desde: desde, hasta: hasta, facturas: 0, anuladas: 0, cuentas: 0, personas: 0, consumo: 0, descuentos: 0, impuestos: 0, ventas: 0, propinas: 0, total: 0, fiado: 0,
      costo: 0, bruta: 0, gastos: 0, utilidad: 0, compras: 0, cuentaPromedio: 0, porPersona: 0, pctCosto: 0, porMedio: [], gastosCat: [], platos: [], porDia: [], meseros: [] };
    var NUM = ["facturas", "anuladas", "cuentas", "personas", "consumo", "descuentos", "impuestos", "ventas", "propinas", "total", "fiado", "costo", "bruta", "gastos", "utilidad", "compras"];
    var platos = {}, meseros = {}, horas = {};
    var d0 = fecha(desde), d1 = fecha(hasta);
    for (var d = new Date(d0.getTime()); d <= d1; d.setDate(d.getDate() + 1)) {
      var x = st.get("informe", diaDe(d)); if (!x) continue;
      NUM.forEach(function (k) { r[k] += n0(x[k]); });
      (x.porMedio || []).forEach(function (p) { sumarLista(r.porMedio, "medio", p.medio, n0(p.valor)); });
      (x.gastosCat || []).forEach(function (p) { sumarLista(r.gastosCat, "categoria", p.categoria, n0(p.valor)); });
      (x.platos || []).forEach(function (p) { var q = platos[p.nombre] = platos[p.nombre] || { nombre: p.nombre, categoria: p.categoria, cantidad: 0, valor: 0, costo: 0, utilidad: 0 }; q.cantidad += n0(p.cantidad); q.valor += n0(p.valor); q.costo += n0(p.costo); q.utilidad += n0(p.utilidad); });
      (x.porDia || []).forEach(function (p) { r.porDia.push(clon(p)); });
      (x.porHora || []).forEach(function (p) { horas[p.hora] = (horas[p.hora] || 0) + n0(p.valor); });
      (x.meseros || []).forEach(function (p) { var q = meseros[p.nombre] = meseros[p.nombre] || { nombre: p.nombre, cuentas: 0, personas: 0, valor: 0, propinas: 0, minutosMesa: 0, _m: 0 }; q.cuentas += n0(p.cuentas); q.personas += n0(p.personas); q.valor += n0(p.valor); q.propinas += n0(p.propinas); q._m += n0(p.minutosMesa) * n0(p.cuentas); });
    }
    // lo cobrado o anulado en los celulares que el PC todavía no tiene (aproximado: sin costo de insumos)
    var cobradas = st.todos("venta").filter(function (v) { return v._cobro && v.dia >= desde && v.dia <= hasta; });
    cobradas.forEach(function (v) {
      var s = v.estado === "Anulada" ? 0 : 1;
      if (!s) { r.anuladas++; return; }
      r.facturas++; r.consumo += n0(v.consumo); r.descuentos += n0(v.descuento); r.impuestos += n0(v.impuestos); r.propinas += n0(v.propina); r.total += n0(v.total);
      var neto = n0(v.consumo) - n0(v.descuento) - n0(v.impuestos); r.ventas += neto; r.bruta += neto; r.utilidad += neto;
      if (v.tipo !== "Parte" || n0(v.parte) === 1) { r.personas += n0(v.personas); r.cuentas++; }
      (v.pagos || []).forEach(function (p) { sumarLista(r.porMedio, "medio", p.medio, n0(p.monto)); if (p.medio === "Fiado") r.fiado += n0(p.monto); });
    });
    r.platos = Object.keys(platos).map(function (k) { return platos[k]; }).sort(function (a, b) { return b.valor - a.valor; }).slice(0, 15);
    var ph = {};
    Object.keys(horas).forEach(function (k) { ph[k] = horas[k]; });
    cobradas.forEach(function (v) { if (v.estado === "Anulada") return; var k = String(v.hora || "").slice(0, 2) + ":00"; if (k.length === 5) ph[k] = (ph[k] || 0) + n0(v.total); });
    r.porHora = Object.keys(ph).sort().map(function (k) { return { hora: k, valor: ph[k] }; });
    r.meseros = Object.keys(meseros).map(function (k) { var q = meseros[k]; q.minutosMesa = q.cuentas ? Math.round(q._m / q.cuentas) : 0; delete q._m; return q; }).sort(function (a, b) { return b.valor - a.valor; });
    r.porMedio.sort(function (a, b) { return b.valor - a.valor; }); r.gastosCat.sort(function (a, b) { return b.valor - a.valor; });
    r.cuentaPromedio = r.cuentas ? Math.round((r.consumo - r.descuentos) / r.cuentas) : 0;
    r.porPersona = r.personas ? Math.round((r.consumo - r.descuentos) / r.personas) : 0;
    r.pctCosto = r.ventas ? Math.round(r.costo * 1000 / r.ventas) / 10 : 0;
    return r;
  }

  // ===================== LECTURAS (las rutas que solo miran) =====================
  var LECTURAS = {
    "/api/version": function (st) { return { v: version(), hora: hhmm(ahora()) }; },
    "/api/yo": function (st, d, u) {
      var p = permisos(u), cfg = st.config();
      return { id: u.id, nombre: u.nombre, rol: u.rol, negocio: cfg.negocio || (SES && SES.negocio) || "",
        puede: { pedir: p.pedir, cobrar: p.cobrar, caja: p.caja, gastos: p.gastos, porFuera: p.porFuera, fiados: p.fiados, anular: p.anular, descuento: p.descuento, informe: p.informe, cocina: p.cocina },
        autorizar: p.autorizar, admins: p.autorizar ? clon(cfg.admins || []) : null, propinaPct: n0(cfg.propinaPct != null ? cfg.propinaPct : 10),
        medios: medios(st).slice(), mediosCaja: mediosCaja(st).slice(), categoriasGasto: (cfg.categoriasGasto || CAT_GASTO).slice(),
        categoriasSalida: (cfg.categoriasSalida || CAT_EGR).slice(), categoriasEntrada: (cfg.categoriasEntrada || CAT_ING).slice(), v: version() };
    },
    "/api/hoy": function (st, d, u) {
      var p = permisos(u), t = ahora(), r = { v: version(), hora: hhmm(t), nombre: u.nombre, rol: u.rol };
      var cuentas = (p.pedir || p.caja) ? cuentasAbiertas(st) : [];
      if (p.pedir) {
        var mias = cuentas.filter(function (c) { return Number(c.meseroId) === Number(u.id); }).map(function (c) { return { c: c, e: estadoJson(st, c, t) }; })
          .sort(function (a, b) { return b.e.listos - a.e.listos || (b.e.pidio - a.e.pidio) || String(a.c.abiertaA).localeCompare(String(b.c.abiertaA)); });
        var ls = listos(st, t, u).filter(function (a) { return a.mio; });
        r.mesero = { mesas: mias.map(function (x) { return x.e; }), listos: ls.reduce(function (s, a) { return s + a.Cantidad; }, 0),
          listosDetalle: ls.map(function (a) { return { item: a.ItemId, mesa: a.MesaId, nombreMesa: a.Mesa, plato: a.Plato, cant: a.Cantidad, min: a.min }; }),
          pidieronCuenta: mias.filter(function (x) { return x.e.pidio; }).length, porEnviar: mias.reduce(function (s, x) { return s + x.e.porEnviar; }, 0) };
      }
      if (p.caja) {
        var tu = turnoAbiertoDe(st, u.id), turno = null;
        if (tu) { var rs = tu.resumen || resumenVacio(tu.baseEfectivo); turno = { id: tu.id, caja: tu.caja, desde: String(tu.desde || "").slice(11), baseEfectivo: n0(tu.baseEfectivo), efectivoEsperado: efectivoEsperado(tu), ventas: n0(rs.ventas), facturas: n0(rs.facturas), propinas: n0(rs.propinas) }; }
        var por = cuentas.map(function (c) { return estadoJson(st, c, t); }).filter(function (e) { return e.pendiente > 0; });
        r.caja = { abierto: !!tu, turno: turno, porCobrar: por.length, valorPorCobrar: por.reduce(function (s, e) { return s + e.pendiente; }, 0),
          pidieronCuenta: cuentas.filter(function (c) { return c.pidio; }).sort(function (a, b) { return String(a.abiertaA).localeCompare(String(b.abiertaA)); }).map(function (c) { return estadoJson(st, c, t); }) };
      }
      if (p.informe) {
        var hoy = diaDe(t), ay = new Date(t.getTime()); ay.setDate(ay.getDate() - 1);
        var ayer = diaDe(ay), hora = hhmm(t);
        var vh = ventasDelDia(st, hoy).filter(function (v) { return v.estado === "Activa"; }), va = ventasDelDia(st, ayer).filter(function (v) { return v.estado === "Activa" && String(v.hora || String(v.fecha).slice(11)) <= hora; });
        var vend = function (l) { return l.reduce(function (s, v) { return s + n0(v.consumo) - n0(v.descuento); }, 0); };
        var ab = cuentasAbiertas(st).map(function (c) { return estadoJson(st, c, t); }), cm = resumenCocina(pendientesCocina(st, t));
        var vH = vend(vh), vA = vend(va);
        r.admin = { vendido: vH, facturas: vh.length, ayerMismaHora: vA, facturasAyer: va.length, cambioPct: vA === 0 ? null : Math.round((vH - vA) * 100 / vA),
          mesasAbiertas: ab.length, valorAbierto: ab.reduce(function (s, e) { return s + e.pendiente; }, 0), personas: ab.reduce(function (s, e) { return s + e.personas; }, 0),
          cocinaComandas: cm.n, cocinaPlatos: cm.platos, cocinaMasVieja: cm.vieja,
          turnos: turnosAbiertos(st).map(function (x) { var rs = x.resumen || {}; var f = fecha(x.desde); return { id: x.id, caja: x.caja, cajero: x.cajero, desde: f ? dos(f.getDate()) + "/" + dos(f.getMonth() + 1) + " " + hhmm(f) : "", efectivoEsperado: efectivoEsperado(x), ventas: n0(rs.ventas), facturas: n0(rs.facturas) }; }) };
      }
      if (p.cocina) { var cc = resumenCocina(pendientesCocina(st, t)); r.cocina = { comandas: cc.n, platos: cc.platos, masVieja: cc.vieja }; }
      return r;
    },
    "/api/mas-pedidos": function (st, d, u) {
      exigir(permisos(u).pedir, "Tu usuario no toma pedidos.");
      var dias = Math.max(1, Math.min(365, ent(d.dias) || 30)), n = Math.max(1, Math.min(40, ent(d.n) || 12));
      var mp = st.get("maspedidos", "todos") || { platos: [] }, l = [];
      (mp.platos || []).forEach(function (x) { if (l.length >= n) return; var p = st.get("plato", x.id); if (!activo(p)) return; var o = platoCarta(p); delete o.desc; o.veces = n0(x.veces); l.push(o); });
      return { dias: dias, platos: l };
    },
    "/api/mesas": function (st, d, u) {
      exigir(permisos(u).pedir, "Tu usuario no toma pedidos.");
      var t = ahora();
      return { v: version(), salones: st.todos("salon").sort(porOrden).map(function (s) { return { id: s.id, nombre: s.nombre }; }),
        mesas: st.todos("mesa").filter(activo).sort(function (a, b) {   // s.Orden, m.Orden, m.Id
          var sa = st.get("salon", a.salon) || {}, sb = st.get("salon", b.salon) || {};
          return (n0(sa.orden) - n0(sb.orden)) || (n0(a.orden) - n0(b.orden)) || porId(a, b);
        }).map(function (m) {
          var c = cuentaDeMesa(st, m.id), e = c ? estadoJson(st, c, t) : null;
          return { id: m.id, salon: m.salon, nombre: m.nombre, puestos: m.puestos, ocupada: !!c, total: e ? e.total : 0, mesero: c ? c.mesero : null, meseroId: c ? (c.meseroId || null) : null,
            personas: e ? e.personas : 0, min: e ? e.min : 0, porEnviar: e ? e.porEnviar : 0, enCocina: e ? e.enCocina : 0, listos: e ? e.listos : 0, pidio: !!(e && e.pidio), pagado: e ? e.pagado : 0 };
        }) };
    },
    "/api/carta": function (st, d, u) {
      exigir(permisos(u).pedir, "Tu usuario no toma pedidos.");
      return { categorias: st.todos("categoria").filter(activo).sort(porOrden).map(function (k) { return { id: k.id, nombre: k.nombre, color: k.color || "#0D9488", estacion: k.estacion }; }),
        platos: st.todos("plato").filter(activo).sort(function (a, b) {   // c.Orden, p.Nombre
          var ca = st.get("categoria", a.cat) || {}, cb = st.get("categoria", b.cat) || {};
          return (n0(ca.orden) - n0(cb.orden)) || porNombre(a, b) || porId(a, b);
        }).map(platoCarta) };
    },
    "/api/mesa": function (st, d, u) { exigir(permisos(u).pedir, "Tu usuario no toma pedidos."); return mesaJson(st, n0(d.id)); },
    "/api/mesa/repetir": function (st, d, u) {
      exigir(permisos(u).pedir, "Tu usuario no toma pedidos.");
      var c = cuentaDeMesa(st, d.mesa); if (!c) throw err("Esa mesa ya no tiene cuenta abierta (la cobraron o la liberaron).");
      var x = rondaARepetir(c, d);
      return { ronda: x.ronda, platos: x.items.map(function (i) { return { plato: i.plato, nombre: i.nombre, cant: i.cant, nota: i.nota || null }; }) };
    },
    "/api/listos": function (st, d, u) { exigir(permisos(u).pedir, "Tu usuario no toma pedidos."); return { listos: listos(st, ahora(), u) }; },
    "/api/cocina": function (st, d, u) {
      exigir(permisos(u).cocina, "Tu usuario no es de cocina.");
      return { v: version(), ahora: hhmm(ahora()), comandas: comandas(st, d.estacion === "Cocina" || d.estacion === "Bar" ? d.estacion : null, ahora()) };
    },
    "/api/cobros": function (st, d, u) {
      exigir(permisos(u).cobrar, SIN_CAJA);
      var t = ahora();
      return { v: version(), cuentas: cuentasAbiertas(st).map(function (c) { return { c: c, e: estadoJson(st, c, t) }; }).filter(function (x) { return x.e.pendiente > 0; })
        .sort(function (a, b) { return (b.e.pidio - a.e.pidio) || String(a.c.abiertaA).localeCompare(String(b.c.abiertaA)); }).map(function (x) { return x.e; }) };
    },
    "/api/cobro/preparar": function (st, d, u) {
      exigir(permisos(u).cobrar, SIN_CAJA);
      var cuenta = cuentaDe(st, d), cfg = st.config(), cli = n0(d.cliente) ? st.get("cliente", d.cliente) : null;
      return preparadoJson(st, cuenta, preparar(st, cuenta, d, cfg), cli, cfg);
    },
    "/api/ventas": function (st, d, u) {
      exigir(permisos(u).caja, SIN_CAJA);
      var tid = n0(d.turno), lista, adm = permisos(u).admin;
      if (adm && !tid) {
        var dia = /^\d{4}-\d{2}-\d{2}$/.test(String(d.dia || "")) ? d.dia : hoyTexto(), q = sinTildes(txt(d.q) || "");
        lista = ventasDelDia(st, dia).filter(function (v) { return !q || sinTildes([v.numero, v.mesa, v.cliente, v.mesero].join(" ")).indexOf(q) >= 0; });
      } else {
        var t = tid ? st.get("turno", tid) : turnoAbiertoDe(st, u.id);
        if (!t) return { turno: 0, ventas: [] };
        if (!adm && Number(t.usuarioId) !== Number(u.id)) throw prohibido("Solo ves las facturas de tu propia caja.");
        var rt = st.real(t.id);
        lista = st.todos("venta").filter(function (v) { return st.real(v.turnoId) === rt; });
      }
      return { turno: tid, ventas: lista.sort(ordenVentas).slice(0, 200).map(function (v) {
        return { id: v.id, numero: v.numero, hora: v.hora || String(v.fecha || "").slice(11), dia: v.dia || String(v.fecha || "").slice(0, 10), mesa: v.mesa, mesero: v.mesero, cajero: v.cajero, caja: v.caja,
          cliente: v.cliente || null, tipo: v.tipo, parte: n0(v.parte), partes: n0(v.partes), total: n0(v.total), propina: n0(v.propina), medios: v.medios, estado: v.estado, motivo: v.motivo || null };
      }) };
    },
    "/api/venta": function (st, d, u) {
      exigir(permisos(u).caja, SIN_CAJA);
      var v = st.get("venta", d.id); if (!v) throw err("Esa factura no existe.");
      exigirVentaPropia(st, u, v);
      return ventaJson(st, v);
    },
    "/api/cajas": function (st, d, u) { exigir(permisos(u).caja, SIN_CAJA); return cajasJson(st, u); },
    "/api/caja/resumen": function (st, d, u) { exigir(permisos(u).caja, SIN_CAJA); return resumenJson(st, turnoDe(st, d, u), u); },
    "/api/clientes": function (st, d, u) {
      exigir(permisos(u).fiados, SIN_CAJA);
      var q = sinTildes(txt(d.q) || ""), saldo = bool(d.saldo);
      return st.todos("cliente").filter(function (c) { return activo(c) && (!saldo || n0(c.saldo) !== 0) && (!q || sinTildes([c.nombre, c.documento, c.telefono].join(" ")).indexOf(q) >= 0); })
        .sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), "es"); }).slice(0, 80).map(clienteJson);
    },
    "/api/cliente": function (st, d, u) {
      exigir(permisos(u).fiados, SIN_CAJA);
      var c = st.get("cliente", d.id); if (!c) throw err("Ese cliente no existe.");
      return { cliente: clienteJson(c), movimientos: clon((c.movimientos || []).slice(0, 60)) };
    },
    "/api/gastos": function (st, d, u) {
      var p = permisos(u); exigir(p.gastos, SIN_CAJA);
      var hoy = hoyTexto(), l = st.todos("gasto").filter(function (g) { return g.dia === hoy; });
      if (!p.admin) { var mio = turnoAbiertoDe(st, u.id); l = mio ? l.filter(function (g) { return st.real(g.turnoId) === st.real(mio.id); }) : []; }
      return { categorias: (st.config().categoriasGasto || CAT_GASTO).slice(), medios: mediosCaja(st).slice(), porFuera: p.porFuera,
        hoy: l.sort(function (a, b) { return String(b.hora).localeCompare(String(a.hora)); }).map(function (g) { return { id: g.id, origen: g.origen, hora: g.hora, categoria: g.categoria, concepto: g.concepto, monto: n0(g.monto), medio: g.medio, estado: g.estado, quien: g.quien }; }) };
    },
    "/api/informe": function (st, d, u) {
      exigir(permisos(u).informe, "El informe solo lo ve el administrador.");
      var re = /^\d{4}-\d{2}-\d{2}$/, desde = re.test(String(d.desde || "")) ? d.desde : hoyTexto(), hasta = re.test(String(d.hasta || "")) ? d.hasta : desde;
      if (hasta < desde) { var x = desde; desde = hasta; hasta = x; }
      var f = fecha(hasta); f.setDate(f.getDate() - 400); if (desde < diaDe(f)) desde = diaDe(f);
      return informe(st, desde, hasta);
    }
  };
  function rondaARepetir(c, d) {
    var its = itemsDe(c).filter(noAnulado);
    var r = ent(d.ronda) > 0 ? ent(d.ronda) : its.reduce(function (m, i) { return Math.max(m, n0(i.ronda)); }, 0);
    return { ronda: r, items: r > 0 ? its.filter(function (i) { return n0(i.ronda) === r; }) : [] };
  }

  // ===================== EFECTOS (las rutas que escriben) =====================
  // Cada efecto valida PRIMERO (lanza con el mismo mensaje del PC) y después cambia el estado. Devuelve lo que respondería
  // la ruta del PC. Sirven igual para una op nueva (la respuesta va a la página) y para re-aplicar las que van en camino.
  function nu(d, k, c) { var x = d._nuevo && d._nuevo[k]; return x != null ? Number(x) : idDeRef(c.ref, k); }
  function pedirOk(c) { exigir(permisos(c.u).pedir, "Tu usuario no toma pedidos."); }
  /** CuentasDatos.AgregarPlato: se suma al mismo plato "Por enviar" (misma nota y precio); si no, renglón nuevo. */
  function agregarPlato(st, cuenta, plato, cant, nota, idNuevoItem) {
    nota = txt(nota);
    var ya = itemsDe(cuenta).filter(function (i) { return nota === null && !i.nota && i.estado === "PorEnviar" && Number(i.plato) === Number(plato.id) && n0(i.precio) === n0(plato.precio); })[0];
    if (ya) { ya.cant = n0(ya.cant) + cant; ya.valor = ya.cant * n0(ya.precio); st.alias(idNuevoItem, ya.id); return ya; }
    var cat = st.get("categoria", plato.cat);
    var it = { id: idNuevoItem, plato: plato.id, nombre: plato.nombre, cant: cant, precio: n0(plato.precio), valor: cant * n0(plato.precio), nota: nota, estado: "PorEnviar",
      ronda: 0, estacion: plato.estacion || (cat && cat.estacion) || "Cocina", pagado: false, cantPagada: 0, impuesto: plato.impuesto || "INC" };
    cuenta.items = itemsDe(cuenta).concat([it]);
    return it;
  }
  function cambiarEstado(i, estado, c) {
    if (["Enviado", "Preparando", "Listo", "Entregado"].indexOf(estado) < 0) throw err("Estado no válido: " + estado);
    if (!i || i.estado === "PorEnviar" || i.estado === "Anulado") throw err("Ese plato no ha salido a cocina o está anulado.");
    i.estado = estado;
    if (estado === "Listo") i.listoA = fmt(c.hecho);
    else if (estado === "Entregado") { i.entregadoA = fmt(c.hecho); if (!i.listoA) i.listoA = fmt(c.hecho); }
    else i.listoA = null;
  }
  /** El renglón (de cualquier cuenta) para la cocina. */
  function buscarItem(st, id) {
    var r = st.real(id), x = null;
    st.todos("cuenta").forEach(function (cu) { itemsDe(cu).forEach(function (i) { if (!x && st.real(i.id) === r) x = cu; }); });
    if (!x) return null;
    var cm = st.mut("cuenta", x.id);
    return itemDe(cm, id, st);
  }

  var EFECTOS = {
    "/api/mesa/agregar": function (st, d, c) {
      pedirOk(c);
      var mesaId = n0(d.mesa), plato = st.get("plato", d.plato);
      if (!activo(plato)) throw err("Ese plato ya no está en la carta.");
      var mesa = st.get("mesa", mesaId);
      var ab = cuentaDeMesa(st, mesaId), cuenta;
      if (!ab && !mesa) throw err("No existe esa mesa.");
      if (ab) { cuenta = st.mut("cuenta", ab.id); if (d._nuevo && d._nuevo.cuenta) st.alias(d._nuevo.cuenta, ab.id); }
      else {
        var id = nu(d, "cuenta", c);
        cuenta = st.poner("cuenta", id, { id: id, mesa: mesa.id, nombreMesa: mesa.nombre, salon: nombreSalon(st, mesa.salon), mesero: c.u.nombre, meseroId: c.u.id,
          personas: Math.max(1, ent(d.personas)), abierta: true, abiertaA: fmt(c.hecho), pidio: false, impuesto: 0, items: [], pagado: 0, partesHechas: 0, partes: 0 });
      }
      var itA = agregarPlato(st, cuenta, plato, Math.max(1, ent(d.cantidad)), d.nota, nu(d, "item", c));
      var rA = mesaJson(st, mesaId); rA.item = itA.id; return rA;
    },
    "/api/mesa/item": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa), i = itemDe(cuenta, d.item, st);
      if (!i) throw err("Ese plato no es de esta mesa.");
      if (i.estado !== "PorEnviar") throw err("Ese plato ya salió a cocina. Para cambiarlo, anúlalo y pide otro.");
      var n = ent(d.cantidad);
      if (n < 1) cuenta.items = itemsDe(cuenta).filter(function (x) { return x !== i; });
      else { i.cant = n; i.valor = n * n0(i.precio); i.nota = txt(d.nota); }
      return mesaJson(st, d.mesa);
    },
    "/api/mesa/anular": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa), i = itemDe(cuenta, d.item, st);
      if (!i) throw err("Ese plato no es de esta mesa.");
      if (!txt(d.motivo)) throw err("Escribe por qué se anula.");
      if (i.estado !== "Anulado") {
        if (i.pagado || n0(i.cantPagada) > 0) throw err("Ese plato ya se cobró. Para quitarlo hay que anular la factura en 💲 Caja.");
        if (pendienteDe(cuenta) - n0(i.cant) * n0(i.precio) < 0) throw err("Ya se cobró una parte de la cuenta y quitar ese plato dejaría la cuenta pagada de más. Anula primero la factura de esa parte.");
        if (i.estado === "PorEnviar") cuenta.items = itemsDe(cuenta).filter(function (x) { return x !== i; });
        else { i.estado = "Anulado"; i.motivo = txt(d.motivo); i.anuladoA = fmt(c.hecho); }
      }
      return mesaJson(st, d.mesa);
    },
    "/api/mesa/enviar": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa), ronda = itemsDe(cuenta).reduce(function (m, i) { return Math.max(m, n0(i.ronda)); }, 0) + 1, n = 0;
      itemsDe(cuenta).forEach(function (i) { if (i.estado === "PorEnviar") { i.estado = "Enviado"; i.ronda = ronda; i.enviadoA = fmt(c.hecho); n += n0(i.cant); } });
      var r = mesaJson(st, d.mesa); r.enviados = n; return r;
    },
    "/api/mesa/repetir": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa), x = rondaARepetir(cuenta, d);
      if (!x.items.length) throw err("Esta mesa todavía no ha mandado nada a cocina: no hay ronda para repetir.");
      var ids = (d._nuevo && Array.isArray(d._nuevo.items)) ? d._nuevo.items : [], faltan = [], agregados = 0;
      x.items.slice().forEach(function (i, k) {
        var p = st.get("plato", i.plato);
        if (!activo(p)) { faltan.push(i.nombre); return; }
        agregarPlato(st, cuenta, p, n0(i.cant), i.nota, ids[k] != null ? Number(ids[k]) : idDeRef(c.ref, "item" + k));
        agregados += n0(i.cant);
      });
      var r = mesaJson(st, d.mesa); r.agregados = agregados; r.noEstan = faltan; return r;
    },
    "/api/mesa/entregar": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa);
      if (n0(d.item)) {
        var i = itemDe(cuenta, d.item, st);
        if (!i || i.estado === "Anulado") throw err("Ese plato no es de esta mesa.");
        cambiarEstado(i, "Entregado", c);
      } else itemsDe(cuenta).forEach(function (i) { if (i.estado === "Listo") { i.estado = "Entregado"; i.entregadoA = fmt(c.hecho); } });
      return mesaJson(st, d.mesa);
    },
    "/api/mesa/datos": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa); cuenta.personas = Math.max(1, ent(d.personas));
      return mesaJson(st, d.mesa);
    },
    "/api/mesa/precuenta": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa); cuenta.pidio = true; cuenta.pidioA = fmt(c.hecho);
      return mesaJson(st, d.mesa);
    },
    "/api/mesa/liberar": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa);
      if (itemsDe(cuenta).some(function (i) { return noAnulado(i) && i.estado !== "PorEnviar"; })) throw err("La mesa ya tiene platos enviados a cocina: se cobra o se anulan los platos primero.");
      if (pagadoDe(cuenta) > 0) throw err("Esa cuenta ya tiene una parte cobrada: termina de cobrarla.");
      cuenta.items = itemsDe(cuenta).filter(function (i) { return i.estado !== "PorEnviar"; });
      cuenta.abierta = false; cuenta.estado = "Anulada";
      return { ok: true };
    },
    "/api/mesa/mover": function (st, d, c) {
      pedirOk(c);
      var cuenta = exigirCuentaDeMesa(st, d.mesa), dest = n0(d.destino), m = st.get("mesa", dest);
      if (!m) throw err("No existe esa mesa.");
      var otra = cuentaDeMesa(st, dest);
      if (d.modo === "juntar") {
        if (!otra) throw err("La mesa de destino está libre. Para eso usa \"Cambiar de mesa\".");
        if (st.real(otra.id) === st.real(cuenta.id)) throw err("Es la misma cuenta.");
        var o = st.mut("cuenta", otra.id);
        o.items = itemsDe(o).concat(itemsDe(cuenta));
        o.personas = n0(o.personas) + n0(cuenta.personas);
        o.pagado = n0(o.pagado) + n0(cuenta.pagado);
        cuenta.items = []; cuenta.abierta = false; cuenta.estado = "Anulada";
      } else {
        if (otra) throw err("La mesa de destino está ocupada. Para juntarlas usa \"Juntar con otra mesa\".");
        cuenta.mesa = m.id; cuenta.nombreMesa = m.nombre; cuenta.salon = nombreSalon(st, m.salon);
      }
      return mesaJson(st, dest);
    },
    "/api/cocina/estado": function (st, d, c) {
      exigir(permisos(c.u).cocina, "Tu usuario no es de cocina.");
      cambiarEstado(buscarItem(st, d.item), String(d.estado || ""), c);
      return { ok: true };
    },
    "/api/cocina/lista": function (st, d, c) {
      exigir(permisos(c.u).cocina, "Tu usuario no es de cocina.");
      var cu = st.get("cuenta", d.cuenta), n = 0;
      if (cu) {
        cu = st.mut("cuenta", cu.id);
        itemsDe(cu).forEach(function (i) { if (n0(i.ronda) === ent(d.ronda) && i.estacion === d.estacion && (i.estado === "Enviado" || i.estado === "Preparando")) { i.estado = "Listo"; i.listoA = fmt(c.hecho); n++; } });
      }
      return { n: n };
    },

    "/api/cobrar": function (st, d, c) {
      exigir(permisos(c.u).cobrar, SIN_CAJA);
      var cuenta0 = cuentaDe(st, d), t = turnoDe(st, d, c.u, c), cfg = st.config();
      // Otro celular agregó o quitó platos después de que esta persona vio la cuenta (como el PC con "esperado"/"vistos").
      if (!c.nueva && d.esperado != null) {
        var pe = pendienteDe(cuenta0), vio = leerPlata(d.esperado);
        // la misma regla de ApiLocal.AjustarCobroDesdeNube
        var CAMBIO = "La cuenta cambió en el PC: revisa y vuelve a cobrar.";
        if (Math.abs(pe - vio) >= 1) {
          if (pe < vio || (d.tipo || "Completa") !== "Completa") throw err(CAMBIO);
          var vivos = {}, pl = {}, orden = [], visto = 0;
          itemsDe(cuenta0).forEach(function (i) { if (noAnulado(i) && cantSinPagar(i) > 0) vivos[String(st.real(i.id))] = i; });
          (Array.isArray(d.vistos) ? d.vistos : []).forEach(function (x) {
            var it = n0(x && x.item), k = ent(x && x.cant);
            if (!it || k <= 0) return;
            var r = String(st.real(it)), i = vivos[r];
            if (!i) throw err(CAMBIO);
            if (pl[r] == null) { pl[r] = 0; orden.push(r); }
            pl[r] = Math.min(cantSinPagar(i), pl[r] + k);
          });
          if (!orden.length) throw err(CAMBIO);
          orden.forEach(function (r) { visto += pl[r] * n0(vivos[r].precio); });
          if (Math.abs(visto - vio) >= 1) throw err(CAMBIO);
          d = Object.assign({}, d, { tipo: "Platos", platos: orden.map(function (r) { return { item: vivos[r].id, cant: pl[r] }; }) });
        }
      }
      var v = preparar(st, cuenta0, d, cfg);
      if (v.descuento > 0) {
        if (!v.motivoDescuento) throw err("El descuento necesita un motivo (cortesía, cliente frecuente, demora…).");
        exigirAutoriza(st, d, c, "Un descuento de " + plata(v.descuento));
      }
      var pagos = (Array.isArray(d.pagos) ? d.pagos : []).map(function (p) { return { medio: txt(p && p.medio) || "Efectivo", monto: leerPlata(p && p.monto), referencia: txt(p && p.referencia) }; }).filter(function (p) { return p.monto > 0; });
      // el cobro de OTRA persona llega sin los pagos a un mesero o a la cocina (mesa.cel_op_para): solo importa que la mesa se cobró
      if (!pagos.length && t._ajeno && v.total > 0 && !Array.isArray(d.pagos)) pagos.push({ medio: "Efectivo", monto: v.total, referencia: null });
      if (!pagos.length && v.total > 0) throw err("Escoge cómo paga (efectivo, tarjeta, Nequi…).");
      if (v.total === 0 && !pagos.length) pagos.push({ medio: "Efectivo", monto: 0, referencia: null });
      pagos.forEach(function (p) { if (MEDIOS.indexOf(p.medio) < 0) throw err("Forma de pago no válida: " + p.medio); });
      var suma = pagos.reduce(function (s, p) { return s + p.monto; }, 0), efe = pagos.filter(function (p) { return p.medio === "Efectivo"; }).reduce(function (s, p) { return s + p.monto; }, 0);
      if (suma < v.total) throw err("Falta " + plata(v.total - suma) + " por pagar.");
      var cambio = suma - v.total;
      if (cambio > efe) throw err("Lo pagado se pasa en " + plata(cambio) + ". Solo el efectivo puede dar cambio.");
      var fiado = pagos.filter(function (p) { return p.medio === "Fiado"; }).reduce(function (s, p) { return s + p.monto; }, 0), cli = null;
      if (fiado > 0) {
        if (!n0(d.cliente)) throw err("Para fiar escoge el cliente.");
        cli = st.get("cliente", d.cliente);
        if (!cli) throw err("Ese cliente no existe.");
        var cupo = n0(cli.cupo), sal = n0(cli.saldo);
        if (cupo > 0 && sal + fiado > cupo) throw err(cli.nombre + " tiene cupo de " + plata(cupo) + " y ya debe " + plata(sal) + ": solo se le puede fiar " + plata(Math.max(0, cupo - sal)) + ".");
      } else if (n0(d.cliente)) cli = st.get("cliente", d.cliente);
      // ---- se guarda ----
      var vid = nu(d, "venta", c), numero = "C-" + (Math.abs(vid) % 10000), porDesc = cambio;
      var netos = pagos.map(function (p) { var m = p.monto; if (p.medio === "Efectivo" && porDesc > 0) { var x = Math.min(porDesc, m); m -= x; porDesc -= x; } return { medio: p.medio, monto: m, referencia: p.referencia }; });
      var cuenta = st.mut("cuenta", cuenta0.id), mediosT = [];
      netos.forEach(function (p) { if (mediosT.indexOf(p.medio) < 0) mediosT.push(p.medio); });
      var venta = { id: vid, numero: numero, fecha: fmt(c.hecho), mesa: cuenta.nombreMesa, personas: n0(cuenta.personas), mesero: cuenta.mesero, cajero: c.u.nombre, caja: t.caja,
        cliente: cli ? cli.nombre : null, clienteId: cli ? cli.id : 0, tipo: v.tipo, parte: v.tipo === "Parte" ? v.parte : 0, partes: v.tipo === "Parte" ? v.partes : 0,
        consumo: v.consumo, descuento: v.descuento, motivoDescuento: v.motivoDescuento, impuestos: v.impuestos, propina: v.propina, total: v.total, recibido: efe, cambio: cambio,
        estado: "Activa", motivo: null, medios: mediosT.join(" + "),
        lineas: v.lineas.filter(function (l) { return l.valor !== 0 || l.cant !== 0; }).map(function (l) { return { nombre: l.nombre, cant: l.cant, precio: l.precio, valor: l.valor, impuesto: l.impuesto }; }),
        pagos: netos, negocio: clon(cfg.ticket || { nombre: cfg.negocio || "" }),
        dia: diaDe(c.hecho), hora: hhmm(c.hecho), turnoId: t.id, usuarioId: t.usuarioId, cuentaId: cuenta.id, items: [], _cobro: true, _n: (st._n = (st._n || 0) + 1) };
      if (v.tipo === "Platos") v.lineas.forEach(function (l) {
        var i = itemDe(cuenta, l.item, st); if (!i) return;
        i.cantPagada = n0(i.cantPagada) + l.cant; if (i.cantPagada >= n0(i.cant)) i.pagado = true;
        venta.items.push({ item: i.id, cant: l.cant });
      });
      st.poner("venta", vid, venta);
      cuenta.pagado = n0(cuenta.pagado) + v.consumo;
      if (v.tipo === "Parte") { cuenta.partesHechas = n0(cuenta.partesHechas) + 1; cuenta.partes = v.partes; }
      if (fiado > 0) clienteMov(st, cli.id, "Fiado · factura " + numero + " · " + cuenta.nombreMesa, fiado, 0, c, vid);
      sumarVenta(st, t, venta, 1);
      var cerro = pendienteDe(cuenta) <= 0;
      if (cerro) { cuenta.abierta = false; cuenta.estado = "Cerrada"; cuenta.pidio = false; itemsDe(cuenta).forEach(function (i) { if (noAnulado(i)) { i.pagado = true; i.cantPagada = n0(i.cant); } }); }
      return { id: vid, numero: numero, total: v.total, cambio: cambio, cuenta: cuenta.id, mesa: cuenta.nombreMesa, cerrada: cerro, pendiente: cerro ? 0 : pendienteDe(cuenta),
        turno: t.id, caja: t.caja, venta: ventaJson(st, venta) };
    },
    "/api/venta/anular": function (st, d, c) {
      exigir(permisos(c.u).anular, SIN_CAJA);
      var v0 = st.get("venta", d.id);
      if (!v0) throw err("Esa factura no existe.");
      if (!txt(d.motivo)) throw err("Escribe por qué se anula la factura.");
      exigirVentaPropia(st, c.u, v0);
      exigirAutoriza(st, d, c, "Anular la factura " + v0.numero);
      if (v0.estado !== "Activa") throw err("Esa factura ya está anulada.");
      var t = st.get("turno", v0.turnoId);
      if (!t || t.abierto === false || t.abierto === "false") throw err("La factura " + v0.numero + " es de un turno que ya se cerró (" + (t ? t.caja + ", " + t.cajero : "") + "): su plata ya se entregó en el arqueo y no se puede anular.");
      var cu = st.get("cuenta", v0.cuentaId);
      if (cu && !abierta(cu) && n0(cu.mesa) > 0) { var otra = cuentaDeMesa(st, cu.mesa); if (otra && st.real(otra.id) !== st.real(cu.id)) throw err(v0.mesa + " ya está ocupada con otra cuenta. Cobra o pasa esa cuenta a otra mesa antes de anular esta factura."); }
      var v = st.mut("venta", v0.id);
      v.estado = "Anulada"; v.motivo = txt(d.motivo);
      sumarVenta(st, t, v, -1);
      var fiado = (v.pagos || []).filter(function (p) { return p.medio === "Fiado"; }).reduce(function (s, p) { return s + n0(p.monto); }, 0);
      if (fiado > 0 && v.clienteId) clienteMov(st, v.clienteId, "Anulada la factura " + v.numero, 0, fiado, c, v.id);
      var ab = false;
      if (cu) {
        cu = st.mut("cuenta", cu.id);
        cu.pagado = Math.max(0, n0(cu.pagado) - n0(v.consumo));
        if (v.tipo === "Parte") cu.partesHechas = Math.max(0, n0(cu.partesHechas) - 1);
        var porItem = {}; (v.items || []).forEach(function (x) { porItem[st.real(x.item)] = n0(x.cant); });
        var plat = Object.keys(porItem).length > 0;
        itemsDe(cu).forEach(function (i) {
          if (plat) { var k = porItem[st.real(i.id)]; if (k) { i.cantPagada = Math.max(0, n0(i.cantPagada) - k); i.pagado = i.cantPagada >= n0(i.cant) && n0(i.cant) > 0; } }
          else if (!abierta(cu) && noAnulado(i)) { i.pagado = false; i.cantPagada = 0; }
        });
        cu.abierta = true; cu.estado = "Abierta"; ab = true;
      }
      return { ok: true, cuentaAbierta: ab, cuenta: v.cuentaId || 0, mesa: v.mesa };
    },
    "/api/caja/abrir": function (st, d, c) {
      exigir(permisos(c.u).caja, SIN_CAJA);
      var ab = turnosOcupados(st), cajaId = n0(d.caja), base = leerPlataSigno(d.base);
      // re-aplicando (ApiLocal.CajaYaAbiertaDesdeNube): si mientras tanto ya tenía una abierta (o el admin, esa misma caja),
      // lo de este celular entra en esa y la base no se suma
      if (!c.nueva) {
        var ya = turnoAbiertoDe(st, c.u.id) || (permisos(c.u).admin && cajaId ? turnosAbiertos(st).filter(function (t) { return Number(t.cajaId) === Number(cajaId); })[0] : null);
        if (ya) { st.alias(nu(d, "turno", c), ya.id); return { turno: ya.id, cajas: cajasJson(st, c.u) }; }
      }
      if (!cajaId) {
        var libre = cajasConfig(st).filter(function (x) { return !ab.some(function (t) { return Number(t.cajaId) === Number(x.id); }); })[0];
        if (!libre) throw err("Todas las cajas están abiertas: escoge en cuál trabajas o que cierren una.");
        cajaId = libre.id;
      }
      if (base < 0) throw err("La base no puede ser negativa.");
      var caja = cajasConfig(st).filter(function (x) { return Number(x.id) === Number(cajaId); })[0];
      if (!caja) throw err("Esa caja no existe.");
      var quien = ab.filter(function (t) { return Number(t.cajaId) === Number(cajaId); })[0];
      if (quien) throw err(caja.nombre + " ya la tiene abierta " + quien.cajero + ". Escoge otra caja o que la cierre primero.");
      var mio = ab.filter(function (t) { return Number(t.usuarioId) === Number(c.u.id); })[0];
      if (mio) throw err("Ya tienes abierta " + mio.caja + ".");
      var id = nu(d, "turno", c);
      st.poner("turno", id, { id: id, cajaId: caja.id, caja: caja.nombre, cajero: c.u.nombre, usuarioId: c.u.id, desde: fmt(c.hecho), baseEfectivo: base, abierto: true, resumen: resumenVacio(base) });
      return { turno: id, cajas: cajasJson(st, c.u) };
    },
    "/api/caja/movimiento": function (st, d, c) {
      exigir(permisos(c.u).caja, SIN_CAJA);
      var t = turnoDe(st, d, c.u, c), entrada = bool(d.entrada), cats = entrada ? (st.config().categoriasEntrada || CAT_ING) : (st.config().categoriasSalida || CAT_EGR);
      var cat = cats.indexOf(d.categoria) >= 0 ? d.categoria : cats[0];
      exigirCajaPropia(c.u, t, c);
      var monto = leerPlata(d.monto), concepto = txt(d.concepto), medio = txt(d.medio) || "Efectivo";
      if (monto <= 0) throw err("Escribe el valor.");
      if (!concepto) throw err("Escribe el concepto (en qué se fue o de dónde vino la plata).");
      if (DE_CAJA.indexOf(medio) < 0) throw err("Escoge el medio.");
      var id = nu(d, "movimiento", c), m = movimiento(st, t, id, entrada ? "Ingreso" : "Egreso", cat, concepto, medio, monto, c, null);
      if (!entrada && (cat === "Gasto" || cat === "Propinas"))
        st.poner("gasto", "Caja-" + id, { id: id, origen: "Caja", hora: m.hora, categoria: cat === "Propinas" ? "Propinas pagadas" : "Salida de caja", concepto: concepto, monto: monto, medio: medio + " (caja)", estado: "Activo", quien: c.u.nombre, dia: diaDe(c.hecho), turnoId: t.id, usuarioId: t.usuarioId, movimiento: id });
      return { id: id, resumen: resumenJson(st, st.get("turno", t.id) || t, c.u) };
    },
    "/api/caja/movimiento/anular": function (st, d, c) {
      exigir(permisos(c.u).caja, SIN_CAJA);
      var x = buscarMovimiento(st, d.id);
      if (!x) throw err("Ese movimiento no existe.");
      exigirCajaPropia(c.u, x.t);
      if (!txt(d.motivo)) throw err("Escribe por qué se anula.");
      if (DEL_SISTEMA.indexOf(x.m.categoria) >= 0) throw err("Esa salida es de una " + (x.m.categoria === "Compra" ? "compra" : "pago a proveedor") + ": anúlala desde " + (x.m.categoria === "Compra" ? "🛒 Compras" : "🚚 Proveedores") + ".");
      if (x.t.abierto === false || x.t.abierto === "false") throw err("Ese turno ya se cerró: no se puede cambiar.");
      var r = resumenMut(st, x.t), m = r.movimientos.filter(function (y) { return st.real(y.id) === st.real(d.id); })[0];
      if (m.estado === "Activo") {
        m.estado = "Anulado"; sumarMovimiento(r, m, -1);
        if (m.categoria === "Abono" && m.clienteId) clienteMov(st, m.clienteId, "Abono anulado", n0(m.monto), 0, c, 0);
        st.todos("gasto").forEach(function (g) { var mv = n0(g.movimiento || g.movimientoId); if (mv && st.real(mv) === st.real(m.id)) { var gm = st.mutClave("gasto", g); if (gm) gm.estado = "Anulado"; } });
      }
      return { ok: true, resumen: resumenJson(st, st.get("turno", x.t.id), c.u) };
    },
    "/api/caja/cerrar": function (st, d, c) {
      exigir(permisos(c.u).caja, SIN_CAJA);
      var t = turnoDe(st, d, c.u);   // cerrar nunca se pasa a otra caja (como el PC)
      if (!permisos(c.u).admin && Number(t.usuarioId) !== Number(c.u.id)) throw err("Solo " + t.cajero + " o un administrador pueden cerrar este turno.");
      // por la nube nunca hay 409: se cierra con lo contado y el esperado que hay (el PC usa el suyo y avisa si difiere)
      var con = (d.contado && typeof d.contado === "object") ? d.contado : {}, r = resumenMut(st, t), dif = 0, arqueo = [];
      (r.esperado || []).forEach(function (e) {
        var cn = leerPlata(con[e.medio]), es = n0(e.valor);
        if (cn === 0 && es === 0) return;
        arqueo.push({ medio: e.medio, esperado: es, contado: cn, diferencia: cn - es }); dif += cn - es;
      });
      var tm = st.mut("turno", t.id); tm.abierto = false; tm.hasta = fmt(c.hecho);
      return { turno: t.id, diferencia: dif, arqueo: arqueo, cajas: cajasJson(st, c.u) };
    },
    "/api/abono": function (st, d, c) {
      exigir(permisos(c.u).fiados, SIN_CAJA);
      var t = turnoDe(st, d, c.u, c), medio = txt(d.medio) || "Efectivo";
      if (DE_CAJA.indexOf(medio) < 0) throw err("Escoge con qué abona (efectivo, tarjeta, Nequi…).");
      var cli = st.get("cliente", d.cliente);
      if (!cli) throw err("Ese cliente no existe.");
      var monto = leerPlata(d.monto);
      if (monto <= 0) throw err("Escribe cuánto abona.");
      if (monto > n0(cli.saldo)) throw err(cli.nombre + " debe " + plata(cli.saldo) + ": no puede abonar más que eso.");
      var id = nu(d, "movimiento", c), nota = txt(d.nota);
      movimiento(st, t, id, "Ingreso", "Abono", "Abono de " + cli.nombre + (nota ? " · " + nota : ""), medio, monto, c, cli);
      clienteMov(st, cli.id, "Abono " + medio, 0, monto, c, 0);
      var cl = st.get("cliente", cli.id);
      return { id: id, saldo: n0(cl.saldo), cliente: clienteJson(cl), turno: t.id, caja: t.caja };
    },
    "/api/gasto": function (st, d, c) {
      var p = permisos(c.u); exigir(p.gastos, SIN_CAJA);
      var cats = st.config().categoriasGasto || CAT_GASTO, cat = cats.indexOf(d.categoria) >= 0 ? d.categoria : "Otros";
      var medio = txt(d.medio) || "Efectivo", deLaCaja = d.deLaCaja == null || bool(d.deLaCaja), concepto = txt(d.concepto), monto = leerPlata(d.monto);
      var id = nu(d, "movimiento", c);
      var validar = function () {
        if (!concepto) throw err("Escribe en qué se fue la plata.");
        if (monto <= 0) throw err("Escribe el valor.");
        if (DE_CAJA.indexOf(medio) < 0) throw err("Escoge con qué se pagó.");
      };
      if (deLaCaja) {
        var t = turnoDe(st, d, c.u, c);
        exigirCajaPropia(c.u, t, c);
        validar();
        var m = movimiento(st, t, id, "Egreso", "Gasto", cat + ": " + concepto, medio, monto, c, null);
        st.poner("gasto", id, { id: id, origen: "Gasto", hora: m.hora, categoria: cat, concepto: concepto, monto: monto, medio: medio + " (caja)", estado: "Activo", quien: c.u.nombre, dia: diaDe(c.hecho), turnoId: t.id, usuarioId: t.usuarioId, movimiento: id });
        return { id: id, movimiento: id, turno: t.id, resumen: resumenJson(st, st.get("turno", t.id) || t, c.u) };
      }
      exigir(p.porFuera, "Solo el administrador registra gastos por fuera de la caja (banco o plata del dueño). Desde tu caja sí puedes.");
      validar();
      var dia = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || "")) ? d.fecha : diaDe(c.hecho);
      if (dia > diaDe(c.hecho)) throw err("La fecha no puede ser futura.");
      st.poner("gasto", id, { id: id, origen: "Gasto", hora: hhmm(c.hecho), categoria: cat, concepto: concepto, monto: monto, medio: medio + " (por fuera)", estado: "Activo", quien: c.u.nombre, dia: dia, turnoId: 0, usuarioId: c.u.id });
      return { id: id };
    }
  };

  // ===================== PEDIR =====================
  function partir(ruta, datos) {
    var i = ruta.indexOf("?"), d = Object.assign({}, datos || {});
    if (i >= 0) {
      ruta.slice(i + 1).split("&").forEach(function (p) {
        if (!p) return;
        var j = p.indexOf("="), k = decodeURIComponent(j < 0 ? p : p.slice(0, j)), v = j < 0 ? "" : decodeURIComponent(p.slice(j + 1).replace(/\+/g, " "));
        if (!(k in d)) d[k] = v;
      });
      ruta = ruta.slice(0, i);
    }
    return { ruta: ruta.replace(/\/+$/, ""), d: d };
  }

  /** Una ruta del PC. datos == null = GET (lee); con datos = POST (las de escribir crean una op). */
  function pedir(ruta, datos) {
    var post = datos != null;
    return Promise.resolve().then(function () {
      if (!CFG.negocio) throw err("Abre el enlace que te dio el negocio.");
      return iniciar();
    }).then(function () {
      var p = partir(String(ruta || ""), datos);
      ruta = p.ruta;
      if (ruta === "/api/personas") return personas(p.d);
      if (ruta === "/api/entrar") return entrar(p.d);
      if (ruta === "/api/salir") return salir();
      if (ruta === "/api/venta/imprimir") throw err(NO_PC, 400);
      if (!SES) throw err("Vuelve a entrar con tu PIN.", 401);
      var u = usuarioSesion();
      return esperarPrimeraCarga().then(function () {
        if (post && EFECTOS[ruta]) return nuevaOp(ruta, p.d, u);
        if (LECTURAS[ruta]) return clon(LECTURAS[ruta](estadoActual(), p.d, u));
        if (EFECTOS[ruta]) return nuevaOp(ruta, p.d, u);
        throw err("No existe", 404);
      });
    });
  }
  /** Quien tiene la sesión, con el rol que dice el item usuario/<id> (si el PC se lo cambió, manda ese). */
  function usuarioSesion() {
    var x = estadoActual().get("usuario", SES.id);
    if (x) return { id: SES.id, nombre: x.nombre || SES.nombre, rol: x.rol || SES.rol, esAdmin: bool(x.esAdmin) || x.rol === "Admin" };
    return { id: SES.id, nombre: SES.nombre, rol: SES.rol, esAdmin: !!SES.esAdmin };
  }

  /** La primera vez (sin nada guardado) espera a que lleguen los datos (máx. 25 s). */
  function esperarPrimeraCarga() {
    if (M.version > 0 || !SES || !SES.token) return Promise.resolve();
    return Promise.race([sincronizar(), new Promise(function (ok) { setTimeout(ok, 25000); })]);
  }

  function nuevaOp(ruta, d, u) {
    var datos = clon(d);
    delete datos._nuevo;
    var hecho = ahoraCorregida();
    var op = { ref: azarHex(12), ruta: ruta, datos: null, hecho: isoZona(hecho), creado: isoZona(new Date()), usuario_id: u.id };
    var st = derivar();
    datos = reemplazar(datos, st.mapa);
    // los ids que crea esta op (negativos, el PC los cambia por los reales)
    var n = {};
    if (ruta === "/api/mesa/agregar") { if (!cuentaDeMesa(st, datos.mesa)) n.cuenta = idNuevo(); n.item = idNuevo(); }
    else if (ruta === "/api/mesa/repetir") {
      var cu = cuentaDeMesa(st, datos.mesa), k = cu ? rondaARepetir(cu, datos).items.length : 0;
      if (k) { n.items = []; for (var i = 0; i < k; i++) n.items.push(idNuevo()); }
    }
    else if (ruta === "/api/caja/abrir") n.turno = idNuevo();
    else if (ruta === "/api/cobrar") n.venta = idNuevo();
    else if (ruta === "/api/caja/movimiento" || ruta === "/api/abono" || ruta === "/api/gasto") n.movimiento = idNuevo();
    if (Object.keys(n).length) datos._nuevo = n;
    // el cobro lleva lo que vio la persona: si otro celular agrega platos antes, el PC cobra solo estos
    if (ruta === "/api/cobrar") {
      try {
        var c0 = cuentaDe(st, datos);
        datos.esperado = pendienteDe(c0);
        // si la cuenta la abrió un pedido de este celular que el PC no alcanzó a registrar, el PC la busca por la mesa
        if (n0(datos.cuenta) < 0 && n0(c0.mesa) > 0 && datos.mesa == null) datos.mesa = c0.mesa;
        datos.vistos = itemsDe(c0).filter(function (x) { return noAnulado(x) && cantSinPagar(x) > 0 && x.estado !== "PorEnviar"; }).map(function (x) { return { item: x.id, cant: cantSinPagar(x) }; });
      } catch (e) {}
    }
    var resp = EFECTOS[ruta](st, datos, { u: u, hecho: hecho, ref: op.ref, op: op, nueva: true });   // lanza si no se puede (se entera ya)
    op.datos = datos;
    M.cola.push(op);
    M.contador++;
    EST = st;
    return guardarMeta().then(function () {
      var e = estado(); oyentes.slice().forEach(function (f) { try { f(e); } catch (x) {} });
      setTimeout(sincronizar, 0);
      return clon(resp);
    }, function () {
      M.cola = M.cola.filter(function (o) { return o.ref !== op.ref; });
      EST = null; avisar();
      throw err("No quedó registrado: " + errorGuardar + ". Libera espacio en el celular e intenta otra vez.");
    });
  }
  /** La hora del celular corregida con la de la nube (si el reloj del celular está mal, la venta no cae en otro día). */
  function ahoraCorregida() {
    var d = n0(M.desfase);
    return new Date(Date.now() + (Math.abs(d) > 2 * 60000 ? d : 0));
  }

  // ---- personas, entrar, salir ----
  function personasDeCache(para) {
    var st = estadoActual(), cfg = st.config();
    var roles = para === "cocina" ? ["Cocina", "Admin"] : ["Mesero", "Cajero", "Admin"];
    var l = st.todos("usuario").filter(function (u) { return u.activo !== false && u.activo !== "false" && (roles.indexOf(u.rol) >= 0 || (bool(u.esAdmin) && roles.indexOf("Admin") >= 0)); })
      .map(function (u) { return { id: Number(u.id), nombre: u.nombre, rol: u.rol, pin: u.pin === true || u.pin === "true" }; })
      .sort(function (a, b) { return ((a.rol === "Admin") - (b.rol === "Admin")) || String(a.nombre).localeCompare(String(b.nombre), "es"); });
    return { negocio: cfg.negocio || "", personas: l };
  }
  function personas(d) {
    var para = d && d.para === "cocina" ? "cocina" : "mesero";
    return llamar("personas", { negocio: CFG.negocio, para: para }).then(function (j) { LS.setItem("mn_personas_" + CFG.negocio + "_" + para, JSON.stringify(j)); return j; }, function (e) {
      if (!e.red) throw e;
      var c = personasDeCache(para);
      if (c.personas.length) return c;
      try { var g = JSON.parse(LS.getItem("mn_personas_" + CFG.negocio + "_" + para) || "null"); if (g) return g; } catch (x) {}
      throw err("Sin señal y este celular todavía no tiene los datos del negocio. Conéctate a internet una vez.");
    });
  }
  function esAdminDe(id, rol) {
    var u = estadoActual().get("usuario", id);
    return u ? (bool(u.esAdmin) || u.rol === "Admin") : rol === "Admin";
  }
  function entrar(d) {
    var id = Number(d.id), pin = String(d.pin || "");
    return llamar("entrar", { negocio: CFG.negocio, id: id, pin: pin }).then(function (j) {
      var esAdm = typeof j.esAdmin === "boolean" ? j.esAdmin : esAdminDe(j.id, j.rol);
      SES = { token: j.token, id: Number(j.id), nombre: j.nombre, rol: j.rol, esAdmin: esAdm, negocio: j.negocio, local: false };
      guardarSesion();
      recordarPin(id, pin, esAdm);
      return cambioDeUsuario(SES.id, esAdm, SES.rol).then(function () {
        guardarMetaSuave();
        sincronizar();
        return { token: "nube", id: SES.id, nombre: SES.nombre, rol: SES.rol, negocio: SES.negocio, pc: false };
      });
    }, function (e) {
      if (!e.red) throw err(e.message, e.status === 401 ? 401 : e.status);
      // sin señal (o la nube caída): con el PIN que ya se usó en ESTE celular
      var u = estadoActual().get("usuario", id);
      if (!u) return Promise.reject(err("Sin señal y este celular no conoce a esa persona. Conéctate a internet para entrar.", 401));
      if (u.activo === false || u.activo === "false") return Promise.reject(err("Esa persona ya no está activa en el negocio.", 401));
      var ult = fecha(M.ultima);
      if (!ult || Date.now() - ult.getTime() > SIN_SENAL_HORAS * 3600000)
        return Promise.reject(err("Sin señal, y este celular lleva más de " + Math.round(SIN_SENAL_HORAS / 24) + " días sin conectarse a la nube. Conéctate a internet para entrar.", 401));
      return verificarLocal(id, pin).then(function (ok) {
        if (!ok) throw err("Sin señal. Para entrar sin internet, entra primero una vez con señal en este celular" + (bool(u.esAdmin) || u.rol === "Admin" ? " (el administrador siempre entra con señal)." : "."), 401);
        var cfg = estadoActual().config(), esAdm = esAdminDe(id, u.rol);
        SES = { token: null, id: id, nombre: u.nombre || "", rol: u.rol || "", esAdmin: esAdm, negocio: cfg.negocio || "", local: true };
        pinMemoria = pin;
        guardarSesion();
        return cambioDeUsuario(id, esAdm, SES.rol).then(function () {
          guardarMetaSuave();
          return { token: "local", id: id, nombre: SES.nombre, rol: SES.rol, negocio: SES.negocio, pc: false };
        });
      });
    });
  }
  function salir() {
    var t = SES && SES.token;
    SES = null; pinMemoria = null; guardarSesion(); avisar();
    if (t) llamar("salir", { token: t }).catch(function () {});
    return Promise.resolve({ ok: true });
  }
  // Un verificador del PIN propio de ESTE celular (PBKDF2 "pin-cel:"+pin con sal al azar, 150.000 vueltas) para entrar sin
  // señal. Los intentos van DENTRO del mismo registro: 5 malos = 5 min, 8 = 30 min, 10 = se borra. El del administrador NO se guarda.
  function derivarPin(pin, sal, vueltas) {
    var s = G.crypto && G.crypto.subtle;
    if (!s) return Promise.resolve(null);
    var enc = new TextEncoder();
    return s.importKey("raw", enc.encode("pin-cel:" + pin), "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return s.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(sal), iterations: vueltas || PIN_VUELTAS }, k, 256);
    }).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); });
  }
  function claveVer(id) { return "mn_ver_" + CFG.negocio + "_" + id; }
  function leerVer(id) {
    var v = LS.getItem(claveVer(id));
    if (!v) return null;
    try { var o = JSON.parse(v); if (o && o.s && o.h) return o; } catch (e) {}
    return null;
  }
  var pinPendiente = Promise.resolve();
  function recordarPin(id, pin, esAdmin) {
    if (esAdmin) { LS.removeItem(claveVer(id)); return; }
    var sal = azarHex(16);
    pinPendiente = derivarPin(pin, sal, PIN_VUELTAS).then(function (h) { if (h) LS.setItem(claveVer(id), JSON.stringify({ s: sal, h: h, it: PIN_VUELTAS, n: 0, hasta: 0 })); }).catch(function () {});
  }
  function verificarLocal(id, pin) {
    var v = leerVer(id);
    if (!v) return Promise.resolve(false);
    if (v.n >= 5 && v.hasta > Date.now()) return Promise.reject(err("Demasiados intentos. Espera " + Math.max(1, Math.ceil((v.hasta - Date.now()) / 60000)) + " min.", 401));
    return derivarPin(pin, v.s, v.it || PIN_VUELTAS).then(function (h) {
      if (h && h === v.h) { if (v.n) { v.n = 0; v.hasta = 0; LS.setItem(claveVer(id), JSON.stringify(v)); } return true; }
      v.n = (v.n || 0) + 1;
      if (v.n >= 10) { LS.removeItem(claveVer(id)); throw err("Demasiados intentos: para entrar otra vez en este celular necesitas señal.", 401); }
      v.hasta = v.n >= 5 ? Date.now() + (v.n >= 8 ? 30 : 5) * 60000 : 0;
      LS.setItem(claveVer(id), JSON.stringify(v));
      throw err("PIN o clave incorrectos.", 401);
    });
  }

  // ===================== ESTADO PARA LA FRANJA =====================
  function estado() {
    var camino = opsEnCamino();
    var enCola = {}; M.cola.forEach(function (c) { enCola[c.ref] = 1; });
    var enviadas = camino.filter(function (o) { return !enCola[o.ref]; });
    var vistos = {}, errores = [];
    M.errores.forEach(function (x) {
      if (M.vistos[x.ref] || vistos[x.ref]) return;
      vistos[x.ref] = 1;
      errores.push({ ruta: x.ruta, error: x.error || "No se pudo", hecho: x.hecho, ref: x.ref, que: queEs(x), conflicto: false });
    });
    M.ops.forEach(function (o) {
      if (o.estado === "error" && M.misRefs[o.ref] && !M.vistos[o.ref] && !vistos[o.ref]) { vistos[o.ref] = 1; errores.push({ ruta: o.ruta, error: o.error || "No se pudo", hecho: o.hecho, ref: o.ref, que: queEs(o), conflicto: false }); }
    });
    var st = null; try { st = estadoActual(); } catch (e) { st = null; }
    var conf = (st && st.conflictos) || {};
    Object.keys(conf).forEach(function (r) {
      var x = conf[r];
      if (M.vistos[r] || vistos[r]) return;
      vistos[r] = 1;
      errores.push({ ruta: x.ruta, error: "Ya no cuadra en el celular: " + x.error, hecho: x.hecho, ref: r, que: queEs(x), conflicto: true });
    });
    var quien = SES ? SES.id : null, otros = {};
    M.cola.forEach(function (o) {
      if (quien != null && o.usuario_id === quien) return;
      var k = String(o.usuario_id), x = otros[k] || (otros[k] = { id: o.usuario_id, nombre: "", n: 0 });
      x.n++;
    });
    var deOtros = Object.keys(otros).map(function (k) { var x = otros[k]; var u = st ? st.get("usuario", x.id) : null; x.nombre = (u && u.nombre) || ("Usuario " + x.id); return x; });
    var mios = quien == null ? M.cola.length : M.cola.filter(function (o) { return o.usuario_id === quien; }).length;
    var avisos = [];
    (M.avisos || []).forEach(function (x) { if (!M.vistos[x.ref]) avisos.push({ ruta: x.ruta, avisos: x.avisos.slice(), hecho: x.hecho, ref: x.ref, que: queEs(x) }); });
    var conSenal = enLinea && (typeof G.navigator === "undefined" || G.navigator.onLine !== false);
    var desf = n0(M.desfase);
    return {
      sinEnviar: mios, deOtros: deOtros, enCamino: enviadas.length, errores: errores, avisos: avisos,
      pcVisto: M.pc && M.pc.visto ? M.pc.visto : null, ultimaSync: M.ultima, enLinea: conSenal,
      sesion: SES ? { id: SES.id, nombre: SES.nombre, local: !!SES.local, vencida: !!SES.vencida } : null,
      negocio: CFG.negocio, ultimoError: ultimoError, errorGuardar: errorGuardar, v: version(),
      relojMal: Math.abs(desf) > 5 * 60000 ? "La fecha y hora del celular están mal (" + (desf > 0 ? "atrasadas " : "adelantadas ") + tiempoTexto(Math.abs(desf)) + "). Revisa la hora del teléfono: lo que registres se guarda con la hora de la nube." : ""
    };
  }
  function tiempoTexto(ms) { var m = Math.round(ms / 60000); if (m < 60) return m + " min"; var h = Math.round(m / 60); if (h < 48) return h + " h"; return Math.round(h / 24) + " días"; }
  var NOMBRES = { "/api/mesa/agregar": "Plato", "/api/mesa/item": "Cambio de plato", "/api/mesa/anular": "Anular plato", "/api/mesa/enviar": "Enviar a cocina",
    "/api/mesa/repetir": "Repetir ronda", "/api/mesa/entregar": "Entregar", "/api/mesa/datos": "Personas de la mesa", "/api/mesa/precuenta": "Pedir la cuenta",
    "/api/mesa/liberar": "Liberar mesa", "/api/mesa/mover": "Pasar o juntar mesa", "/api/cocina/estado": "Cocina", "/api/cocina/lista": "Comanda lista",
    "/api/cobrar": "Cobro", "/api/venta/anular": "Anular factura", "/api/caja/abrir": "Abrir caja", "/api/caja/movimiento": "Entrada/salida de caja",
    "/api/caja/movimiento/anular": "Anular movimiento de caja", "/api/caja/cerrar": "Cerrar caja", "/api/abono": "Abono", "/api/gasto": "Gasto" };
  function queEs(o) {
    var d = o.datos || {}, t = NOMBRES[o.ruta] || o.ruta, st = null;
    try { st = estadoActual(); } catch (e) {}
    if (o.ruta === "/api/mesa/agregar" && st) { var p = st.get("plato", d.plato); t = (ent(d.cantidad) || 1) + "× " + (p ? p.nombre : "plato"); }
    if (/^\/api\/mesa\//.test(o.ruta) && st && d.mesa) { var m = st.get("mesa", d.mesa); if (m) t += " · " + m.nombre; }
    else if (/^\/api\/(abono|gasto|caja\/movimiento)$/.test(o.ruta)) t += " " + plata(leerPlata(d.monto));
    return t;
  }

  var reloj = null;
  function arrancarReloj() {
    if (reloj || typeof G.setInterval !== "function") return;
    reloj = G.setInterval(function () {
      var visible = !G.document || G.document.visibilityState !== "hidden";
      if (visible && SES) sincronizar();
    }, CADA_MS);
    if (reloj && reloj.unref) reloj.unref();
    if (G.addEventListener) {
      G.addEventListener("online", function () { enLinea = true; sincronizar(); });
      G.addEventListener("offline", function () { enLinea = false; avisar(); });
    }
    if (G.document && G.document.addEventListener)
      G.document.addEventListener("visibilitychange", function () { if (G.document.visibilityState === "visible" && SES) sincronizar(); });
  }

  var MotorNube = {
    config: CFG,
    negocio: function () { return CFG.negocio; },
    iniciar: iniciar,
    pedir: pedir,
    estado: estado,
    onCambio: function (fn) { oyentes.push(fn); return function () { oyentes = oyentes.filter(function (x) { return x !== fn; }); }; },
    sincronizar: sincronizar,
    descartarError: function (ref) { M.vistos[ref] = 1; M.errores = M.errores.filter(function (x) { return x.ref !== ref; });
      M.avisos = (M.avisos || []).filter(function (x) { return x.ref !== ref; }); guardarMetaSuave(); avisar(); },
    sesion: function () { return SES ? { id: SES.id, nombre: SES.nombre, rol: SES.rol, esAdmin: !!SES.esAdmin, local: !!SES.local } : null; },
    _interno: {
      plata: plata, leerPlata: leerPlata, fecha: fecha, fmt: fmt, sinTildes: sinTildes, idNuevo: idNuevo, rutasOp: RUTAS_OP,
      derivar: derivar, EFECTOS: EFECTOS, LECTURAS: LECTURAS, reemplazar: reemplazar, version: version,
      meta: function () { return M; }, items: function () { return ITEMS; }, almacen: ALM, ls: function () { return LS; },
      pinListo: function () { return pinPendiente; }
    }
  };
  G.MotorNube = MotorNube;
  if (typeof module !== "undefined" && module.exports) module.exports = MotorNube;
})(typeof window !== "undefined" ? window : globalThis);
