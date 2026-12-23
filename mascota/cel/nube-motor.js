/* MascotaFácil · MotorNube: la app del celular SIN el PC prendido (contrato: Nube/CELULAR-NUBE.md).
   La página (Web/celular.html) le pregunta a MotorNube.pedir(ruta, datos) en vez de hacer fetch('/api/...') al PC, y la
   respuesta tiene EXACTAMENTE la forma de la ruta de ApiLocal. Se arma con:
     1. los items que subió el PC (copia guardada en IndexedDB por negocio: sirve sin señal) y
     2. las operaciones (ops) que el PC todavía no aplicó (de todos los celulares, en orden) + las de este celular que no
        se han mandado, re-aplicadas encima con un efecto aproximado (el PC tiene la regla exacta y es la verdad).
   Lo que se registra aquí (cobrar, turnos, abonos…) se guarda en la cola y se manda apenas haya señal.
   API:  MotorNube.pedir(ruta, datos) → Promise (error = Error(mensaje), e.codigo = 401 si hay que volver a entrar)
         MotorNube.img(fotoId, lado) → URL (dataURL) o null
         MotorNube.estado() → {sinEnviar, enCamino, errores:[{ruta, error, hecho, ref}], pcVisto, ultimaSync, enLinea, sesion}
         MotorNube.onCambio(fn) → quitar();  MotorNube.sincronizar();  MotorNube.descartarError(ref);  MotorNube.negocio()
   Sin dependencias (ES2017). En Node (pruebas) usa memoria en vez de IndexedDB. */
(function (G) {
  "use strict";

  // ===================== CONFIGURACIÓN =====================
  // Las mismas de Utilidades/Nube.cs (Proyecto y LlavePublica). ?nube=<url> la cambia (pruebas con la nube simulada).
  var PROYECTO = "https://phrsccoipcgjxlqlctjl.supabase.co";
  var ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBocnNjY29pcGNnanhscWxjdGpsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIyMDUyNjEsImV4cCI6MjEwNzc4MTI2MX0.KfNT_coWocg1GG6PaVP79kSYve-9rbI5l-_xs9DzSE4";
  var FUNCION = "/functions/v1/mascota-cel";
  var CADA_MS = 20000;
  var TIEMPO_MS = 15000;                   // una petición que no responde en 15 s se da por "sin señal" (no frena la sincronización)
  var LOTE_BYTES = 1.5 * 1024 * 1024;      // la cola se manda en tandas de máx. 1,5 MB (y 200 ops)
  var OP_MAX_BYTES = 2 * 1024 * 1024;      // una op de más de 2 MB la rechaza la nube
  var FOTO_MAX = 1.5 * 1024 * 1024;        // una foto (dataURL) de más de 1,5 MB no se acepta
  var RX_FOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/;
  var PIN_VUELTAS = 150000;                // PBKDF2 del verificador del PIN para entrar sin señal (≥ 100.000)
  var SIN_SENAL_HORAS = 72;                // sin señal solo se entra si la última sincronización buena es de hace menos de esto
  var SOLO_ADMIN = ["informe", "gi_mes", "gi_dia", "com_costos"];   // y todo "adm_*" (la nube no se los da a quien no es admin)

  var MEDIOS = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia", "Fiado"];
  var DE_CAJA = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia"];
  var ICONO = { Efectivo: "💵", Tarjeta: "💳", Nequi: "📱", Daviplata: "📲", Transferencia: "🏦", Fiado: "📒" };
  var TAMANOS = ["Pequeño", "Mediano", "Grande", "Gigante"];
  var CAT_ING = ["Ingreso", "Base adicional"], CAT_EGR = ["Gasto", "Retiro", "Otra salida"];
  var CAT_GASTO = ["Arriendo", "Servicios públicos", "Nómina", "Insumos del baño", "Veterinaria", "Aseo", "Transporte", "Publicidad", "Mantenimiento", "Impuestos", "Otros"];
  var TIPOS_AT = ["Baño", "Peluquería", "Baño + corte", "Consulta", "Vacuna", "Desparasitación", "Producto", "Guardería", "Otro"];
  var MSG_LISTA = "Hola {dueño} 👋 {mascota} ya está lista para recoger 🐾. Te esperamos en {negocio}.";
  var MSG_CITA = "Hola {dueño} 👋 te recordamos la cita de {mascota} el {dia} a las {hora} en {negocio} ({servicios}) 🐾.";
  var RUTAS_OP = ["/api/turno/paso", "/api/turno/devolver", "/api/turno/avisado", "/api/turno/nuevo", "/api/atencion",
    "/api/mascota/nueva", "/api/foto/guardar", "/api/caja/abrir", "/api/caja/movimiento", "/api/caja/cerrar", "/api/cobrar",
    "/api/venta/anular", "/api/abono", "/api/gasto"];
  var ABIERTOS = ["Agendado", "EnEspera", "Banando", "Lista"];
  var NO_SEPUDO_PC = "Eso solo funciona con el computador prendido.";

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
  function err(m, codigo) { var e = new Error(m); if (codigo) e.codigo = codigo; return e; }
  function clon(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  /** Una foto que se puede pegar en <img src>: SOLO "data:image/(jpeg|png|webp);base64,…" de máx. 1,5 MB. Cualquier otra
      cosa (una op de otro celular con comillas, un enlace, javascript:…) se ignora: sin foto. */
  function fotoValida(s) { return typeof s === "string" && s.length <= FOTO_MAX && RX_FOTO.test(s); }
  function soloAdmin(tipo) { return SOLO_ADMIN.indexOf(tipo) >= 0 || String(tipo).indexOf("adm_") === 0; }
  function sinTildes(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
  function digitos(s) { return String(s == null ? "" : s).replace(/\D/g, ""); }
  function n0(v) { v = Number(v); return isFinite(v) ? v : 0; }
  function miles(e) { return String(e).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  /** Como Plata.Texto: "$12.500", "-$10.000", "$12.500,50". */
  function plata(v) {
    v = n0(v);
    if (v < 0) return "-" + plata(-v);
    var ent = Math.floor(v), dec = Math.round((v - ent) * 100);
    if (dec === 100) { ent++; dec = 0; }
    return "$" + miles(ent) + (dec ? "," + ("0" + dec).slice(-2) : "");
  }
  /** Como Plata.Leer: el punto es de miles y la coma el decimal; un solo punto con 1 o 2 cifras al final es decimal. */
  function leerPlata(t) {
    if (t == null) return 0;
    if (typeof t === "number") return Math.abs(t);
    var s = String(t).replace(/[^\d,.]/g, ""), ent = s, dec = "";
    var coma = s.lastIndexOf(","), punto = s.lastIndexOf(".");
    if (coma >= 0) { ent = s.slice(0, coma); dec = s.slice(coma + 1); }
    else if (punto >= 0 && s.indexOf(".") === punto && s.length - punto - 1 >= 1 && s.length - punto - 1 <= 2) { ent = s.slice(0, punto); dec = s.slice(punto + 1); }
    ent = ent.replace(/\D/g, ""); dec = dec.replace(/\D/g, "").slice(0, 2);
    return Number((ent || "0") + (dec ? "." + dec : "")) || 0;
  }
  /** Como Cantidad.Leer (kilos): coma o punto decimal. */
  function leerCantidad(t) {
    if (t == null || String(t).trim() === "") return 0;
    if (typeof t === "number") return t;
    var s = String(t).trim().replace(/ /g, ""), coma = s.lastIndexOf(","), punto = s.lastIndexOf(".");
    if (coma >= 0 && punto >= 0) s = coma > punto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (coma >= 0) s = s.replace(",", ".");
    else if (punto >= 0 && s.split(".").length > 2) s = s.replace(/\./g, "");
    var v = Number(s);
    return isFinite(v) ? v : 0;
  }
  function cantTexto(v) { v = Math.round(n0(v) * 1000) / 1000; var p = String(Math.abs(v)).split("."); return (v < 0 ? "-" : "") + miles(p[0]) + (p[1] ? "," + p[1] : ""); }
  function cantLinea(t) { if (t == null || String(t).trim() === "") return 1; var c = Number(String(t).replace(",", ".")); return isFinite(c) && c > 0 ? c : 1; }

  function dos(n) { return ("0" + n).slice(-2); }
  function diaDe(d) { return d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate()); }
  function iso(d) { return d ? diaDe(d) + "T" + dos(d.getHours()) + ":" + dos(d.getMinutes()) + ":" + dos(d.getSeconds()) : null; }
  function isoZona(d) { var o = -d.getTimezoneOffset(), s = o >= 0 ? "+" : "-"; o = Math.abs(o); return iso(d) + s + dos(Math.floor(o / 60)) + ":" + dos(o % 60); }
  /** ISO con o sin zona (sin zona = hora local), "yyyy-MM-dd" o "dd/MM/yyyy HH:mm". */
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
  function diaTexto(s) { var d = fecha(s); return d ? diaDe(d) : ""; }
  function ddMM(d) { return dos(d.getDate()) + "/" + dos(d.getMonth() + 1); }
  function ddMMyyyy(d) { return ddMM(d) + "/" + d.getFullYear(); }
  function ddMMyy(d) { return ddMM(d) + "/" + String(d.getFullYear()).slice(-2); }
  function hhmm(d) { return dos(d.getHours()) + ":" + dos(d.getMinutes()); }
  function hmmtt(d) { var h = d.getHours(), h12 = h % 12 === 0 ? 12 : h % 12; return h12 + ":" + dos(d.getMinutes()) + (h < 12 ? " a. m." : " p. m."); }
  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  /** Como TurnosDatos.Tiempo: "ahora", "25 min", "1 h 05 min". */
  function tiempo(desde, ahora) {
    var d = fecha(desde); if (!d) return "";
    var m = Math.floor((ahora - d) / 60000);
    if (m < 1) return "ahora";
    if (m < 60) return m + " min";
    return Math.floor(m / 60) + " h " + dos(m % 60) + " min";
  }
  function azarHex(n) {
    var s = "";
    try { var b = new Uint8Array(n); G.crypto.getRandomValues(b); for (var i = 0; i < n; i++) s += ("0" + b[i].toString(16)).slice(-2); return s; }
    catch (e) { while (s.length < n * 2) s += Math.floor(Math.random() * 16).toString(16); return s; }
  }
  /** Un id NUEVO (negativo, al azar) para lo que se crea en el celular: el PC lo cambia por el real. */
  function idNuevo() { return -(1000000 + Math.floor(Math.random() * 900000000)); }
  /** El id de la foto de una op (no viaja en _nuevo: es solo para verla aquí). Igual en todos los celulares. */
  function idFotoDeOp(ref) { var h = 0; ref = String(ref); for (var i = 0; i < ref.length; i++) h = (h * 31 + ref.charCodeAt(i)) % 800000000; return -(1000000000 + h); }
  function nombreEstado(e) {
    return { Agendado: "Con cita", EnEspera: "En espera", Banando: "Bañándose", Lista: "Lista para recoger", Entregada: "Entregada", Cancelada: "Cancelada", NoVino: "No vino" }[e] || e;
  }
  function esAbierto(e) { return ABIERTOS.indexOf(e) >= 0; }
  function tTotal(t) { return typeof t.total === "number" ? t.total : leerPlata(t.total); }
  function medioTexto(m) { return m === "PorFuera" ? "🏦 Por fuera" : (ICONO[m] || "•") + " " + m + " (caja)"; }
  function sumar(lista, medio, v) {
    var x = null;
    for (var i = 0; i < lista.length; i++) if (lista[i].medio === medio) x = lista[i];
    if (!x) { x = { medio: medio, valor: 0 }; lista.push(x); }
    x.valor = n0(x.valor) + v;
  }
  function primerNombre(s) { s = String(s || "").trim(); var i = s.indexOf(" "); return i > 0 ? s.slice(0, i) : s; }
  function numeroWa(tel) {
    var d = digitos(tel);
    if (d.length === 10 && d[0] === "3") return "57" + d;
    if (d.length === 12 && d.indexOf("57") === 0) return d;
    if (d.length >= 11 && d.length <= 15) return d;
    return null;
  }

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
        var r = G.indexedDB.open("mascotafacil-nube", 1);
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
  var capturas = {};            // id → {foto (dataURL), huella (Float32Array|null), hora}
  var huellasCache = {};        // clave foto → Float32Array
  var huellasOp = {};           // ref → Float32Array (fotos de ops pendientes)
  var oyentes = [];
  var enLinea = true, ultimoError = "", errorGuardar = "";
  var pinMemoria = null;        // solo mientras dura una sesión sin señal (para pedir el token cuando vuelva)

  /** El meta: version (items) y versionOp (ops) hasta donde se bajó; epoca de la nube (si cambia, la copia se borra);
      ops por id; cola = lo hecho aquí que no se ha mandado (cada op con su usuario_id: solo se manda con la sesión de
      ESE usuario); errores = lo que no se pudo (rechazado por la nube o por el PC), guardado hasta "Entendido";
      cacheUsuario = de quién es la copia de los items (otro usuario = se vuelve a bajar todo); desfase = hora de la nube − la
      del celular. */
  function metaVacia() { return { version: 0, versionOp: 0, epoca: null, ops: [], pc: null, ultima: null, mandadas: [], cola: [], misRefs: {}, vistos: {}, errores: [],
    avisos: [], contador: 0, cacheUsuario: null, recargar: false, desfase: 0 }; }
  function pre() { return CFG.negocio + "|"; }
  /** Guarda el meta. Si falla (sin espacio…), el error se ve en la franja y la promesa falla (quien la necesita, decide). */
  function guardarMeta() {
    return ALM.poner([[pre() + "meta", M]]).then(function () { if (errorGuardar) { errorGuardar = ""; } }, function (e) { malGuardado(e); throw e; });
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
    listo = Promise.all([ALM.leer(pre() + "meta"), ALM.todos(pre() + "i|")]).then(function (r) {
      M = Object.assign(metaVacia(), r[0] || {});
      ITEMS = {};
      r[1].forEach(function (p) {
        var k = p[0].slice(pre().length + 2), i = k.indexOf("/");
        var tipo = k.slice(0, i), c = k.slice(i + 1);
        (ITEMS[tipo] = ITEMS[tipo] || {})[c] = p[1];
      });
      if (!Array.isArray(M.errores)) M.errores = [];
      if (!Array.isArray(M.avisos)) M.avisos = [];
    }).catch(function (e) { malGuardado(e); }).then(function () {
      // que el navegador no borre la cola si le falta espacio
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
    ITEMS = {}; huellasCache = {}; EST = null;
    M.version = 0; M.versionOp = 0; M.ops = [];
    return claves;
  }
  /** Lo que NO debe ver quien no es admin (si la copia la bajó un admin en este mismo celular). */
  function filtrarCachePara(id, esAdmin) {
    if (esAdmin) return Promise.resolve();
    var claves = [];
    Object.keys(ITEMS).forEach(function (t) {
      Object.keys(ITEMS[t]).forEach(function (c) {
        var d = ITEMS[t][c];
        if (soloAdmin(t) || (t === "tr_fila" && !(d && Number(d.usuarioId) === Number(id)))) { delete ITEMS[t][c]; claves.push(claveItem(t, c)); }
      });
    });
    EST = null;
    return claves.length ? ALM.borrar(claves).catch(malGuardado) : Promise.resolve();
  }
  /** Entra otra persona en este celular: su copia de los items se vuelve a bajar entera (la nube le da solo lo suyo). */
  function cambioDeUsuario(id, esAdmin) {
    if (M.cacheUsuario != null && Number(M.cacheUsuario) === Number(id)) return Promise.resolve();
    if (M.version > 0 || Object.keys(ITEMS).length) M.recargar = true;   // copia de otro (o de antes de esto): se baja otra vez
    else M.cacheUsuario = id;
    return filtrarCachePara(id, esAdmin);
  }

  // ===================== LA NUBE =====================
  function sinSenal(m) { enLinea = false; var e = err(m || "Sin señal: no hay internet en este momento.", 0); e.red = true; return e; }
  /** Una llamada a la Edge Function. Con tiempo límite (15 s, más si lleva mucho peso): una petición colgada por mala señal
      no frena la sincronización. Sin red, tiempo agotado, 5xx o una respuesta que no es JSON = "sin señal" (e.red). */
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
      }, function (e) { if (e.codigo === 401) { pinMemoria = null; } throw e; });
    return paso.then(function () {
      if (!SES || !SES.token) return;
      return enviarCola().then(traerDatos);
    }).catch(function (e) {
      if (e.codigo === 401 && SES) { SES.token = null; SES.vencida = true; guardarSesion(); }
      throw e;
    });
  }

  /** Guarda un error para mostrarlo hasta que la persona toque "Entendido" (no se pierde aunque la nube ya no lo traiga). */
  function guardarError(o, motivo) {
    if (!o || !o.ref || M.vistos[o.ref]) return;
    var ya = M.errores.filter(function (x) { return x.ref === o.ref; })[0];
    var d = clon(o.datos || {}); if (d && typeof d === "object") delete d.foto;
    var x = { ref: o.ref, ruta: o.ruta, error: motivo || o.error || "No se pudo", hecho: o.hecho, usuario_id: o.usuario_id, datos: d, visto: isoZona(new Date()) };
    if (ya) { ya.error = x.error; return; }
    M.errores.push(x);
  }

  /** Lo que el PC registró pero con un aviso (la caja ya estaba cerrada y entró en otra, la foto no servía, la caja ya estaba
      abierta…): se guarda para mostrarlo hasta "Entendido", como los errores. */
  function avisosDe(o) {
    var a = o && o.resultado && o.resultado.avisos;
    if (typeof a === "string") a = [a];
    return Array.isArray(a) ? a.filter(function (x) { return x != null && String(x).trim() !== ""; }).map(String) : [];
  }
  function guardarAviso(o) {
    var a = avisosDe(o);
    if (!o || !o.ref || !a.length || M.vistos[o.ref]) return;
    if (M.avisos.some(function (x) { return x.ref === o.ref; })) return;
    var d = clon(o.datos || {}); if (d && typeof d === "object") delete d.foto;
    M.avisos.push({ ref: o.ref, ruta: o.ruta, avisos: a, hecho: o.hecho, usuario_id: o.usuario_id, datos: d, visto: isoZona(new Date()) });
  }

  /** Manda la cola de la persona que tiene la sesión (lo de otra persona se queda hasta que ella entre aquí con señal), en
      tandas de máx. 1,5 MB / 200 ops. Lo que la nube rechaza sale como error con su motivo. */
  function enviarCola() {
    if (!SES || !SES.token) return Promise.resolve();
    var mias = M.cola.filter(function (o) { return o.usuario_id === SES.id; });
    if (!mias.length) return Promise.resolve();
    var lote = [], peso = 0, quitar = {};
    for (var i = 0; i < mias.length && lote.length < 200; i++) {
      var o = mias[i], uno = { ref: o.ref, ruta: o.ruta, datos: o.datos, hecho: o.hecho, creado: o.creado || o.hecho }, n = JSON.stringify(uno).length;
      if (n > OP_MAX_BYTES) { guardarError(o, "Es muy pesado para mandarlo (más de 2 MB). Hazlo otra vez con una foto más pequeña."); quitar[o.ref] = 1; continue; }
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
      antes(); EST = null;
      return guardarMeta().then(function () { if (avanzo) return enviarCola(); });
    });
  }

  /** Cada op del celular por id (la nube manda solo las que cambiaron desde desde_op). Las ya resueltas se olvidan a los 3 días. */
  function juntarOps(nuevas, incremental) {
    var porId = {};
    if (incremental) M.ops.forEach(function (o) { porId[o.id] = o; });
    (nuevas || []).forEach(function (o) { if (o && o.id != null) porId[o.id] = o; });
    var hace3d = Date.now() - 3 * 86400000;
    M.ops = Object.keys(porId).map(function (k) { return porId[k]; }).filter(function (o) {
      if (o.estado === "pendiente") return true;
      var f = fecha(o.aplicado || o.hecho); return !f || f.getTime() > hace3d;
    }).sort(function (a, b) { return a.id - b.id; });
  }

  function traerDatos() {
    var cambios = {}, borrar = {}, epocaVista = false;
    var prep = Promise.resolve();
    if (M.recargar) {   // entró otra persona en este celular: la copia se baja otra vez entera (la nube le da solo lo suyo)
      var cl = vaciarItems();
      M.recargar = false; M.cacheUsuario = SES.id;
      prep = ALM.cambiar([[pre() + "meta", M]], cl).catch(function (e) { malGuardado(e); throw e; });
    }
    function pagina() {
      var t0 = Date.now();
      return llamar("datos", { token: SES.token, desde: M.version, desde_op: M.versionOp || 0 }).then(function (r) {
        // la nube se vació o cambió (el PC subió todo otra vez, se apagó y prendió…): se borra la copia y se baja desde 0
        if (r.epoca != null) {
          var ep = Number(r.epoca);
          if (M.epoca != null && ep !== Number(M.epoca) && !epocaVista) {
            epocaVista = true;
            var cl = vaciarItems(); cambios = {}; borrar = {};
            M.epoca = ep;
            return ALM.cambiar([[pre() + "meta", M]], cl).catch(function (e) { malGuardado(e); throw e; }).then(pagina);
          }
          M.epoca = ep;
        }
        epocaVista = true;
        if (typeof r.esAdmin === "boolean" && SES && SES.esAdmin !== r.esAdmin) { SES.esAdmin = r.esAdmin; guardarSesion(); }
        (r.items || []).forEach(function (it) {
          var tipo = String(it.tipo), c = String(it.clave), k = claveItem(tipo, c);
          var mapa = ITEMS[tipo] = ITEMS[tipo] || {};
          if (it.borrado || it.datos == null) { delete mapa[c]; delete cambios[k]; borrar[k] = 1; }
          else { mapa[c] = it.datos; delete borrar[k]; cambios[k] = it.datos; }
          if (tipo === "foto") delete huellasCache[c];
        });
        M.version = Number(r.version) || M.version;
        var incremental = r.version_op != null;
        juntarOps(r.ops, incremental);
        if (incremental) M.versionOp = Math.max(Number(M.versionOp) || 0, Number(r.version_op) || 0);
        M.pc = r.pc || null;
        M.ahoraNube = r.ahora || null;
        var an = fecha(r.ahora);
        if (an) M.desfase = an.getTime() - Math.round((t0 + Date.now()) / 2);
        if (r.mas) return pagina();
      });
    }
    return prep.then(pagina).then(function () {
      // lo mandado que ya aparece en la nube deja de ser "mandado"; lo muy viejo se olvida
      var enNube = {};
      M.ops.forEach(function (o) {
        enNube[o.ref] = 1;
        if (o.estado === "error" && M.misRefs[o.ref]) guardarError(o, o.error);   // se guarda: la nube lo deja de mandar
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
      EST = null;
      // items y meta (con la versión nueva) en UNA transacción: o quedan los dos o ninguno
      var pares = Object.keys(cambios).map(function (k) { return [k, cambios[k]]; });
      pares.push([pre() + "meta", M]);
      return ALM.cambiar(pares, Object.keys(borrar)).then(function () { errorGuardar = ""; }, function (e) {
        malGuardado(e);
        M.version = 0; M.versionOp = 0;   // no quedó guardado: la próxima vez se baja otra vez todo
        throw err(errorGuardar);
      });
    });
  }

  // ===================== EL ESTADO (items + ops re-aplicadas) =====================
  function Estado() {
    this.t = {};
    this.propios = {};
    this.mapa = {};       // negativo → real (de las ops ya aplicadas)
    this.fallidos = {};   // negativos cuyas ops salieron mal
    this.fotosOp = {};    // id foto local → {foto, ref, mascota}
    this.camino = {};     // tipo/clave tocados por ops en camino
    this.conflictos = {}; // ref → {ref, ruta, error, hecho, usuario_id, datos}: ops de ESTE celular que ya no se pueden re-aplicar
  }
  Estado.prototype.real = function (id) {
    var n = Number(id);
    if (typeof id === "string" && !/^-?\d+$/.test(id)) return id;   // claves que no son números (informe/yyyy-MM-dd)
    if (!isFinite(n) || n === 0) return n;
    var v = this.mapa[String(n)];
    return v != null ? Number(v) : n;
  };
  Estado.prototype.mapaDe = function (tipo) { return this.t[tipo] || (this.t[tipo] = {}); };
  Estado.prototype.get = function (tipo, id) { var m = this.t[tipo]; if (!m) return null; return m[String(this.real(id))] || m[String(id)] || null; };
  Estado.prototype.todos = function (tipo) { var m = this.t[tipo] || {}; return Object.keys(m).map(function (k) { return m[k]; }); };
  Estado.prototype.mut = function (tipo, id) {
    var k = String(this.real(id)), m = this.mapaDe(tipo);
    if (!m[k]) return null;
    var pk = tipo + "/" + k;
    if (!this.propios[pk]) { m[k] = clon(m[k]); this.propios[pk] = 1; }
    this.camino[pk] = 1;
    return m[k];
  };
  Estado.prototype.poner = function (tipo, id, datos) { var k = String(id); this.mapaDe(tipo)[k] = datos; this.propios[tipo + "/" + k] = 1; this.camino[tipo + "/" + k] = 1; return datos; };
  Estado.prototype.config = function () { return (this.t.config && this.t.config.negocio) || {}; };

  /** Cambia cada entero negativo conocido (ids que ya creó el PC) por su real. */
  function reemplazar(v, mapa) {
    if (Array.isArray(v)) return v.map(function (x) { return reemplazar(x, mapa); });
    if (v && typeof v === "object") { var o = {}; Object.keys(v).forEach(function (k) { o[k] = k === "_nuevo" ? v[k] : reemplazar(v[k], mapa); }); return o; }
    if (typeof v === "number" && v < 0 && mapa[String(v)] != null) return Number(mapa[String(v)]);
    if (typeof v === "string" && /^-\d{3,}$/.test(v) && mapa[v] != null) return String(mapa[v]);
    return v;
  }

  /** Las ops que todavía no están en los items, en orden: las pendientes de la nube, lo mandado que aún no se ve y la cola. */
  function opsEnCamino() {
    var vistas = {}, l = [];
    M.ops.filter(function (o) { return o.estado === "pendiente"; }).sort(function (a, b) { return a.id - b.id; })
      .forEach(function (o) { vistas[o.ref] = 1; l.push(o); });
    M.mandadas.forEach(function (o) { if (!vistas[o.ref]) { vistas[o.ref] = 1; l.push(o); } });
    M.cola.forEach(function (o) { if (!vistas[o.ref]) l.push(o); });
    return l;
  }

  function usuarioDe(st, id) {
    var u = st.get("usuario", id);
    if (u) return { id: Number(u.id), nombre: u.nombre, rol: u.rol, esAdmin: !!u.esAdmin || u.rol === "Admin" };
    if (SES && SES.id === Number(id)) return { id: SES.id, nombre: SES.nombre, rol: SES.rol, esAdmin: !!SES.esAdmin };
    return { id: Number(id) || 0, nombre: "", rol: "", esAdmin: false };
  }

  function derivar() {
    var st = new Estado();
    Object.keys(ITEMS).forEach(function (tipo) { st.t[tipo] = Object.assign({}, ITEMS[tipo]); });
    M.ops.forEach(function (o) {
      var nu = o.resultado && o.resultado.nuevos;
      if (o.estado === "aplicada" && nu) Object.keys(nu).forEach(function (k) { st.mapa[k] = nu[k]; });
      if (o.estado === "error" && o.datos && o.datos._nuevo) Object.keys(o.datos._nuevo).forEach(function (k) { st.fallidos[String(o.datos._nuevo[k])] = 1; });
    });
    opsEnCamino().forEach(function (o) {
      var f = EFECTOS[o.ruta];
      if (!f) return;
      try { f(st, reemplazar(o.datos || {}, st.mapa), ctxDe(st, o)); }
      catch (e) {
        // ya no cuadra (p. ej. otro celular cobró ese mismo baño primero): si es de ESTE celular, NO desaparece en silencio
        if (esMia(o)) st.conflictos[o.ref] = { ref: o.ref, ruta: o.ruta, error: (e && e.message) || 'No se pudo', hecho: o.hecho, usuario_id: o.usuario_id, datos: o.datos };
      }
    });
    return st;
  }
  function esMia(o) {
    if (M.misRefs[o.ref]) return true;
    return M.cola.some(function (c) { return c.ref === o.ref; }) || M.mandadas.some(function (c) { return c.ref === o.ref; });
  }
  function ctxDe(st, o) {
    return { u: usuarioDe(st, o.usuario_id), hecho: fecha(o.hecho) || new Date(), ref: o.ref, op: o };
  }
  function estadoActual() { if (!EST) EST = derivar(); return EST; }

  // ===================== PIEZAS DE LAS RESPUESTAS =====================
  function tarjeta(st, m, pct, foto) {
    return { id: m.id, nombre: m.nombre, especie: m.especie, desc: m.desc || "", dueno: m.dueno || "", tel: m.tel || "", alerta: m.alerta || "", pct: pct, foto: fotoQueSeVe(st, foto, m) };
  }
  /** Una foto que de verdad se puede mostrar (con mini o local); si no, la principal de la mascota. */
  function fotoQueSeVe(st, foto, m) {
    if (foto && urlFoto(st, foto)) return foto;
    if (m && m.foto && urlFoto(st, m.foto)) return m.foto;
    return 0;
  }
  function urlFoto(st, id) {
    id = Number(id); if (!id) return null;
    var l = st.fotosOp[String(id)];
    if (l && l.foto && fotoValida(l.foto)) return l.foto;     // la foto de una op (puede venir de OTRO celular): solo si es una imagen
    var f = st.get("foto", id);
    if (f && f.mini) { var u = /^data:/.test(f.mini) ? f.mini : "data:image/jpeg;base64," + f.mini; return fotoValida(u) ? u : null; }
    return null;
  }
  function descripcion(m) { return [m.especie, m.raza, m.color].filter(function (x) { return x; }).join(" · "); }
  function busca(m) { return sinTildes([m.nombre, m.dueno, m.raza, m.tel, m.tel2].filter(function (x) { return x; }).join(" ")); }
  function activa(m) { return m && m.activo !== false && m.activo !== "false"; }

  function turnoDeHoy(st, mascotaId, ahora) {
    var hoy = diaDe(ahora);
    var t = st.todos("turno").filter(function (x) {
      if (Number(x.mascotaId) !== Number(mascotaId) || !esAbierto(x.estado)) return false;
      var d = diaTexto(x.fecha);
      return d === hoy || (d < hoy && x.estado !== "Agendado");
    })[0];
    return t ? { id: t.id, estado: nombreEstado(t.estado), servicios: t.servicios || "" } : null;
  }

  function fichaBase(st, m) {
    var otras = st.todos("mascota").filter(function (x) { return Number(x.duenoId) === Number(m.duenoId) && Number(x.id) !== Number(m.id) && activa(x); }).map(function (x) { return x.nombre; });
    return { id: m.id, nombre: m.nombre, especie: m.especie, desc: m.desc || descripcion(m), sexo: m.sexo || "", peso: "", alerta: m.alerta || "", nota: m.nota || "",
      dueno: m.dueno || "", tel: m.tel || "", otras: otras, visitas: 0, total: plata(0), ultima: "", ultimos: [], historial: [], fotos: m.foto ? [m.foto] : [],
      tamano: m.tamano || "", tipos: st.config().tiposAtencion || TIPOS_AT, duenoId: m.duenoId };
  }
  function fichaJson(st, id) {
    var m = st.get("mascota", id);
    if (!m) throw err("Esa mascota no existe.");
    var f = clon(m.ficha || fichaBase(st, m));
    f.id = m.id; f.nombre = m.nombre; f.alerta = m.alerta || ""; f.tamano = m.tamano || f.tamano || "";
    f.tipos = f.tipos || st.config().tiposAtencion || TIPOS_AT;
    f.fotos = (f.fotos || []).filter(function (x) { return urlFoto(st, x); });
    f.turno = turnoDeHoy(st, m.id, new Date());
    return f;
  }
  /** Una ficha para cambiarle algo (atención, foto, entrega del baño). Si la mascota no tiene ficha, se le arma. */
  function fichaMut(st, mascotaId) {
    var m = st.mut("mascota", mascotaId);
    if (!m) return null;
    if (!m.ficha) m.ficha = fichaBase(st, m);
    m.ficha.historial = m.ficha.historial || []; m.ficha.ultimos = m.ficha.ultimos || [];
    return m.ficha;
  }
  function alHistorial(st, mascotaId, hecho, tipo, detalle, valor, peso, atendio) {
    var f = fichaMut(st, mascotaId); if (!f) return;
    var hoyTxt = ddMMyyyy(hecho);
    f.historial.unshift({ fecha: hoyTxt, tipo: tipo, detalle: detalle || "", valor: plata(valor), peso: peso > 0 ? cantTexto(peso) + " kg" : "", atendio: atendio || "" });
    if (f.historial.length > 40) f.historial.length = 40;
    if (f.ultima !== hoyTxt) { f.visitas = n0(f.visitas) + 1; f.ultima = hoyTxt; }
    f.total = plata(leerPlata(f.total) + n0(valor));
    f.ultimos = [{ tipo: tipo, valor: plata(valor), fecha: ddMMyy(hecho) }].concat(f.ultimos.filter(function (u) { return u.tipo !== tipo; })).slice(0, 8);
    if (peso > 0) f.peso = cantTexto(peso) + " kg";
  }

  function waDe(st, t, estado) {
    if (estado === "Lista" && t.waLista) return t.waLista;
    if (estado === "Agendado" && t.waCita) return t.waCita;
    var d = st.get("dueno", t.duenoId), tel = t.telefono || (d && d.telefono) || "";
    var n = numeroWa(tel); if (!n) return null;
    var cfg = st.config(), cita = estado === "Agendado";
    var f = fecha(t.fecha) || new Date(), hoy = new Date(), man = new Date(); man.setDate(man.getDate() + 1);
    var dia = diaDe(f) === diaDe(hoy) ? "hoy" : diaDe(f) === diaDe(man) ? "mañana" : DIAS[f.getDay()] + " " + f.getDate() + " de " + MESES[f.getMonth()];
    var msg = (cita ? (cfg.msgCita || MSG_CITA) : (cfg.msgLista || MSG_LISTA))
      .replace(/\{dueño\}|\{dueno\}/g, primerNombre(t.dueno)).replace(/\{mascota\}/g, t.mascota || "").replace(/\{negocio\}/g, cfg.negocio || "")
      .replace(/\{servicios\}/g, t.servicios || "").replace(/\{dia\}/g, dia)
      .replace(/\{hora\}/g, hmmtt(f).replace("a. m.", "a.m.").replace("p. m.", "p.m.")).replace(/\{total\}/g, plata(tTotal(t)));
    return "https://wa.me/" + n + "?text=" + encodeURIComponent(msg);
  }

  function turnoJson(st, t, ahora) {
    var e = t.estado, f = fecha(t.fecha) || ahora;
    var paso = { Agendado: "✔ Llegó", EnEspera: "🛁 Empezar", Banando: "✅ Lista", Lista: "🏠 Entregar" }[e] || "";
    var info;
    switch (e) {
      case "Agendado": info = "🕑 Cita " + hmmtt(f); break;
      case "EnEspera": info = "⏳ Esperando " + tiempo(t.llegoA || t.fecha, ahora); break;
      case "Banando": info = "🛁 " + (t.encargado ? t.encargado + " · " : "") + tiempo(t.inicioA, ahora); break;
      case "Lista": info = "✅ Lista hace " + tiempo(t.listaA, ahora) + (t.avisadoA ? " · 💬 avisado" : " · sin avisar"); break;
      case "Entregada": info = "🏠 Entregada " + hmmtt(fecha(t.entregadaA) || f); break;
      case "Cancelada": info = "🚫 Cancelada" + (t.motivo ? ": " + t.motivo : ""); break;
      default: info = "❌ No vino";
    }
    var abierto = esAbierto(e);
    if (diaDe(f) < diaDe(ahora) && abierto) info = "📅 del " + ddMM(f) + " · " + info;
    var avisar = e === "Lista" || e === "Agendado";
    var m = st.get("mascota", t.mascotaId);
    return {
      id: t.id, estado: e, nombreEstado: nombreEstado(e), mascotaId: t.mascotaId, mascota: t.mascota, especie: t.especie, dueno: t.dueno,
      alerta: t.alerta || "", foto: fotoQueSeVe(st, t.foto, m), servicios: t.servicios || "", nota: t.nota || "", total: plata(tTotal(t)), info: info, paso: paso,
      abierto: abierto, whatsapp: avisar ? waDe(st, t, e) : null, avisado: !!t.avisadoA, enCamino: !!st.camino["turno/" + t.id]
    };
  }

  function preciosDe(st, m) {
    if (m && m.precios) return m.precios;
    return st.config().preciosSinMascota || st.todos("servicio").map(function (s) { return { id: s.id, nombre: s.nombre, precio: n0(s.m), especial: false }; });
  }
  function precioTam(s, tam) { return tam === "Pequeño" ? n0(s.p) : tam === "Grande" ? n0(s.g) : tam === "Gigante" ? n0(s.xg) : n0(s.m); }

  // ---- caja ----
  function cajasDelNegocio(st) {
    var c = st.config().cajas;
    if (c && c.length) return c;
    var vistos = {}, l = [];
    st.todos("turnocaja").forEach(function (t) { if (!vistos[t.cajaId]) { vistos[t.cajaId] = 1; l.push({ id: t.cajaId, nombre: t.caja }); } });
    return l;
  }
  function abiertos(st) {
    var orden = cajasDelNegocio(st).map(function (c) { return Number(c.id); });
    return st.todos("turnocaja").filter(function (t) { return t.abierto === true || t.abierto === "true"; })
      .sort(function (a, b) { return orden.indexOf(Number(a.cajaId)) - orden.indexOf(Number(b.cajaId)); });
  }
  function tcJson(t, u) {
    var a = fecha(t.apertura);
    return { id: t.id, caja: t.caja, cajero: t.cajero, desde: a ? ddMM(a) + " " + hhmm(a) : "", baseEfectivo: n0(t.base), mio: Number(t.usuarioId) === u.id };
  }
  function cajasJson(st, u) {
    var ab = abiertos(st), mio = ab.filter(function (t) { return Number(t.usuarioId) === u.id; })[0];
    return {
      abiertos: ab.map(function (t) { return tcJson(t, u); }),
      libres: cajasDelNegocio(st).filter(function (c) { return !ab.some(function (t) { return Number(t.cajaId) === Number(c.id); }); }).map(function (c) { return { id: c.id, nombre: c.nombre }; }),
      mio: mio ? mio.id : 0,
      sugerido: mio ? mio.id : ab.length === 1 ? ab[0].id : 0
    };
  }
  /** Como ApiLocal.TurnoDe: el turno de caja del pedido, o el propio, o el único abierto. */
  function turnoDe(st, d, u) {
    var id = st.real(n0(d.turno)), ab = abiertos(st), t;
    if (id) t = ab.filter(function (x) { return Number(x.id) === id; })[0];
    else t = ab.filter(function (x) { return Number(x.usuarioId) === u.id; })[0] || (ab.length === 1 ? ab[0] : null);
    if (!t) {
      if (id) throw err("Esa caja ya se cerró: escoge otra o abre la tuya.");
      throw err(ab.length === 0 ? "No hay ninguna caja abierta. Ábrela en 💰 Caja (con la base en efectivo)." : "Escoge en qué caja va.");
    }
    return t;
  }
  /** Como ApiLocal.ExigirAnular: quien no es administrador solo anula lo que registró él (usuarioId o su nombre en "quien") o lo
      que está en su propio turno de caja. o = {usuarioId, quien, turno, tr: clave de la tr_fila de donde completar lo que falte}.
      Si no se sabe nada de quién es, se deja (el PC decide al aplicarlo). */
  function exigirAnular(st, u, que, o) {
    if (!u) throw err("No se sabe quién lo pide.");
    if (u.esAdmin) return;
    o = o || {};
    var uid = n0(o.usuarioId), quien = String(o.quien || "").trim(), tid = n0(o.turno);
    var f = o.tr ? st.get("tr_fila", o.tr) : null;
    if (f) { if (!uid) uid = n0(f.usuarioId); if (!quien) quien = String(f.quien || "").trim(); if (!tid) tid = n0(f.turnoCaja); }
    if (uid && uid === Number(u.id)) return;
    if (!uid && quien && quien === u.nombre) return;
    var tc = tid ? (st.get("turnocaja", tid) || st.get("vc_turno", tid)) : null;
    if (tc && Number(tc.usuarioId) === Number(u.id)) return;
    if (tc) throw err(que + " es de la caja de " + tc.cajero + ": solo esa persona o un administrador lo pueden anular.");
    if (uid || quien) throw err(que + " lo registró otra persona: solo esa persona o un administrador lo pueden anular.");
  }
  /** Como ApiLocal.ExigirCajaPropia: la plata que SALE de una caja, quien no es administrador solo la saca de SU caja. */
  function exigirCajaPropia(u, t) {
    if (!u) throw err("No se sabe quién lo pide.");
    if (u.esAdmin || !t || Number(t.usuarioId) === Number(u.id)) return;
    throw err("Esa caja la abrió " + t.cajero + ": la plata solo puede salir de tu caja. Abre la tuya o pídeselo a un administrador.");
  }
  function resumenVacio(base) {
    return { facturas: 0, anuladas: 0, ventas: 0, servicios: 0, productos: 0, descuentos: 0, fiado: 0, abonos: 0, ingresos: 0, egresos: 0,
      porMedio: MEDIOS.map(function (m) { return { medio: m, valor: 0 }; }), esperado: DE_CAJA.map(function (m) { return { medio: m, valor: m === "Efectivo" ? n0(base) : 0 }; }) };
  }
  function tcMut(st, id) {
    var t = st.mut("turnocaja", id); if (!t) return null;
    t.resumen = t.resumen || resumenVacio(t.base);
    t.resumen.porMedio = t.resumen.porMedio || []; t.resumen.esperado = t.resumen.esperado || [];
    t.movimientos = t.movimientos || [];
    return t;
  }
  function informeMut(st, dia) {
    var i = st.mut("informe", dia);
    if (!i) i = st.poner("informe", dia, { desde: dia, hasta: dia, facturas: 0, ventas: 0, servicios: 0, productos: 0, descuentos: 0, costo: 0, bruta: 0, gastos: 0,
      utilidad: 0, compras: 0, fiado: 0, abonos: 0, mascotas: 0, porMedio: [], topServicios: [], topProductos: [], gastosCat: [], porDia: [] });
    ["porMedio", "topServicios", "topProductos", "gastosCat", "porDia"].forEach(function (k) { i[k] = i[k] || []; });
    return i;
  }
  function sumarTop(lista, nombre, cant, valor) {
    var x = lista.filter(function (y) { return y.nombre === nombre; })[0];
    if (!x) { x = { nombre: nombre, cantidad: 0, valor: 0 }; lista.push(x); }
    x.cantidad = n0(x.cantidad) + cant; x.valor = n0(x.valor) + valor;
    lista.sort(function (a, b) { return b.valor - a.valor; });
  }
  function deudorMut(st, duenoId) {
    var d = st.mut("deudor", duenoId);
    if (!d) {
      var du = st.get("dueno", duenoId); if (!du) return null;
      d = st.poner("deudor", st.real(duenoId), { id: du.id, nombre: du.nombre, telefono: du.telefono || "", debe: 0, banos: 0, turnos: 0, total: 0, dias: 0, cupo: n0(du.cupo) });
    }
    return d;
  }
  function deudorSumar(st, duenoId, debe, banos, turnos) {
    var d = deudorMut(st, duenoId); if (!d) return;
    d.debe = n0(d.debe) + debe; d.banos = n0(d.banos) + banos; d.turnos = n0(d.turnos) + turnos; d.total = d.debe + d.banos;
  }

  // ===================== LECTURAS (las rutas que solo miran) =====================
  var LECTURAS = {
    "/api/buscar": function (st, d) {
      var f = sinTildes(d.q || "").trim(), dig = digitos(d.q);
      return { mascotas: st.todos("mascota").filter(function (m) {
        if (!activa(m)) return false;
        if (!f) return true;
        var b = m.busca || busca(m);
        return b.indexOf(f) >= 0 || (dig.length >= 3 && digitos(b).indexOf(dig) >= 0);
      }).sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), "es"); }).slice(0, 30)
        .map(function (m) { return tarjeta(st, m, -1, m.foto); }) };
    },
    "/api/mascota": function (st, d) { return fichaJson(st, n0(d.id)); },
    "/api/dueno": function (st, d) {
      var dn = duenoPorTel(st, d.tel);
      return dn ? { existe: true, nombre: dn.nombre, mascotas: st.todos("mascota").filter(function (m) { return Number(m.duenoId) === Number(dn.id) && activa(m); }).map(function (m) { return m.nombre; }) } : { existe: false };
    },
    "/api/turnos": function (st, d) {
      var ahora = new Date(), hoy = diaDe(ahora), dia = (d.dia && fecha(d.dia)) ? diaTexto(d.dia) : hoy;
      var l = st.todos("turno").filter(function (t) {
        var td = diaTexto(t.fecha);
        return td === dia || (dia === hoy && td < dia && ["EnEspera", "Banando", "Lista"].indexOf(t.estado) >= 0);
      }).sort(function (a, b) { var x = String(a.fecha).localeCompare(String(b.fecha)); return x || (a.id - b.id); });
      var ent = l.filter(function (t) { return t.estado === "Entregada"; });
      var fd = fecha(dia);
      return {
        dia: dia, hoy: dia === hoy, titulo: dia === hoy ? "Hoy" : DIAS[fd.getDay()] + " " + ddMM(fd),
        resumen: l.filter(function (t) { return t.estado !== "Cancelada" && t.estado !== "NoVino"; }).length + " turnos · " + ent.length + " entregados por " + plata(ent.reduce(function (s, t) { return s + tTotal(t); }, 0)),
        turnos: l.map(function (t) { return turnoJson(st, t, ahora); })
      };
    },
    "/api/servicios": function (st, d) {
      var m = st.get("mascota", n0(d.mascota));
      if (!m) throw err("Esa mascota no existe.");
      return {
        tamano: m.tamano || "", tamanos: st.config().tamanos || TAMANOS,
        servicios: preciosDe(st, m).map(function (s) { return { id: s.id, nombre: s.nombre, precio: n0(s.precio), especial: !!s.especial }; }),
        porTamano: st.todos("servicio").map(function (s) { return { id: s.id, p: n0(s.p), m: n0(s.m), g: n0(s.g), xg: n0(s.xg) }; })
      };
    },
    "/api/cajas": function (st, d, u) { return cajasJson(st, u); },
    "/api/caja/resumen": function (st, d, u) {
      var t = turnoDe(st, d, u), r = t.resumen || resumenVacio(t.base);
      return {
        turno: tcJson(t, u), facturas: n0(r.facturas), anuladas: n0(r.anuladas), ventas: n0(r.ventas), servicios: n0(r.servicios), productos: n0(r.productos),
        descuentos: n0(r.descuentos), fiado: n0(r.fiado), abonos: n0(r.abonos), ingresos: n0(r.ingresos), egresos: n0(r.egresos),
        porMedio: clon(r.porMedio || []), esperado: clon((r.esperado || []).filter(function (x) { return x.medio !== "Fiado"; })),
        movimientos: (t.movimientos || []).slice(0, 40).map(function (m) {
          return { id: m.id, hora: m.hora, tipo: m.tipo, categoria: m.categoria, concepto: m.concepto, medio: m.medio, monto: n0(m.monto), dueno: m.dueno, estado: m.estado, quien: m.quien };
        }),
        puedeCerrar: Number(t.usuarioId) === u.id || u.esAdmin
      };
    },
    "/api/vender": function (st, d, u) {
      var m = n0(d.mascota) ? st.get("mascota", n0(d.mascota)) : null;
      var duenoId = m ? m.duenoId : (n0(d.dueno) || null);
      var dueno = duenoId ? st.get("dueno", duenoId) : null;
      var ahora = new Date(), hoy = diaDe(ahora);
      var banos = st.todos("turno").filter(function (t) {
        var td = diaTexto(t.fecha);
        return t.estado === "Lista" && !n0(t.ventaId) && (td === hoy || td < hoy);
      }).sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)); });
      st.todos("turno").filter(function (t) { return t.estado === "Entregada" && t.porCobrar && !n0(t.ventaId); })
        .sort(function (a, b) { return String(a.entregadaA || "").localeCompare(String(b.entregadaA || "")); })
        .forEach(function (t) { if (banos.indexOf(t) < 0) banos.push(t); });
      return {
        mascota: m ? { id: m.id, nombre: m.nombre, tamano: m.tamano || null, dueno: m.duenoId } : null,
        dueno: dueno ? { id: dueno.id, nombre: dueno.nombre, saldo: n0(dueno.saldo), cupo: n0(dueno.cupo), telefono: dueno.telefono || "" } : null,
        banos: banos.map(function (t) {
          var f = fecha(t.entregadaA) || fecha(t.fecha) || ahora;
          return { id: t.id, mascota: t.mascota, mascotaId: t.mascotaId, dueno: t.dueno, duenoId: t.duenoId, total: tTotal(t), servicios: t.servicios || "",
            pendiente: t.estado === "Entregada" && !!t.porCobrar, dia: ddMM(f), foto: fotoQueSeVe(st, t.foto, st.get("mascota", t.mascotaId)) };
        }),
        servicios: preciosDe(st, m).map(function (s) { return { id: s.id, nombre: s.nombre, precio: n0(s.precio), especial: !!s.especial }; }),
        medios: st.config().medios || MEDIOS,
        cajas: cajasJson(st, u)
      };
    },
    "/api/productos": function (st, d) {
      var q = String(d.q || "").trim(), b = sinTildes(q);
      return st.todos("producto").filter(function (p) {
        if (p.activo === false) return false;
        return !q || sinTildes(p.nombre).indexOf(b) >= 0 || sinTildes(p.categoria).indexOf(b) >= 0 || String(p.codigo || "").toLowerCase() === q.toLowerCase();
      }).sort(function (a, b2) { return String(a.categoria || "").localeCompare(String(b2.categoria || ""), "es") || String(a.nombre).localeCompare(String(b2.nombre), "es"); })
        .slice(0, 60).map(function (p) { return { id: p.id, codigo: p.codigo, nombre: p.nombre, categoria: p.categoria, precio: n0(p.precio), stock: n0(p.stock), minimo: n0(p.minimo), bajo: !!p.bajo }; });
    },
    "/api/clientes": function (st, d) {
      var f = sinTildes(d.q || "").trim(), dig = digitos(d.q);
      return st.todos("dueno").filter(function (x) {
        if (x.activo === false) return false;
        if (!f) return true;
        return sinTildes(x.nombre).indexOf(f) >= 0 || (dig.length >= 3 && (digitos(x.telefono).indexOf(dig) >= 0 || digitos(x.telefono2).indexOf(dig) >= 0 || digitos(x.documento).indexOf(dig) >= 0));
      }).sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), "es"); }).slice(0, 30).map(function (x) {
        return { id: x.id, nombre: x.nombre, telefono: x.telefono || "", saldo: n0(x.saldo),
          mascotas: st.todos("mascota").filter(function (m) { return Number(m.duenoId) === Number(x.id) && activa(m); }).map(function (m) { return { id: m.id, nombre: m.nombre, especie: m.especie, tamano: m.tamano || null }; }) };
      });
    },
    "/api/ventas": function (st, d) {
      var dia = (d.dia && fecha(d.dia)) ? diaTexto(d.dia) : diaDe(new Date());
      var q = String(d.q || "").trim(), b = sinTildes(q);
      return st.todos("venta").filter(function (v) {
        if (diaTexto(v.fechaIso || v.fecha) !== dia) return false;
        return !q || String(v.numero).toLowerCase() === q.toLowerCase() || sinTildes(v.cliente).indexOf(b) >= 0 || sinTildes(v.mascota).indexOf(b) >= 0;
      }).sort(function (a, b2) { return (fecha(b2.fechaIso || b2.fecha) - fecha(a.fechaIso || a.fecha)) || (b2.id - a.id); }).map(function (v) {
        return { id: v.id, numero: v.numero, hora: v.hora || hhmm(fecha(v.fechaIso || v.fecha)), cliente: v.cliente, mascota: v.mascota, total: n0(v.total),
          medios: v.medios || "", estado: v.estado, cajero: v.cajero, motivo: v.motivo, enCamino: !!st.camino["venta/" + v.id] };
      });
    },
    "/api/venta": function (st, d) {
      var v = st.get("venta", n0(d.id));
      if (!v) throw err("Esa venta no existe.");
      return {
        id: v.id, numero: v.numero, fecha: v.fecha && /\//.test(v.fecha) ? v.fecha : (function (f) { return f ? ddMMyyyy(f) + " " + hhmm(f) : ""; })(fecha(v.fechaIso || v.fecha)),
        cliente: v.cliente, mascota: v.mascota, cajero: v.cajero, caja: v.caja, subtotal: n0(v.subtotal), descuento: n0(v.descuento), total: n0(v.total),
        recibido: n0(v.recibido), cambio: n0(v.cambio), nota: v.nota, estado: v.estado, motivo: v.motivo,
        lineas: (v.lineas || []).map(function (l) { return { nombre: l.nombre, cantidad: n0(l.cantidad), precio: n0(l.precio), valor: n0(l.valor) }; }),
        pagos: (v.pagos || []).map(function (p) { return { medio: p.medio, monto: n0(p.monto) }; }),
        fiado: n0(v.fiado), saldo: v.saldo, provisional: !!v.provisional || !!st.camino["venta/" + v.id]
      };
    },
    "/api/cartera": function (st) {
      return st.todos("deudor").filter(function (x) { return n0(x.total) !== 0; }).sort(function (a, b) { return n0(b.total) - n0(a.total); }).map(function (x) {
        return { id: x.id, nombre: x.nombre, telefono: x.telefono, debe: n0(x.debe), banos: n0(x.banos), turnos: n0(x.turnos), total: n0(x.total), dias: n0(x.dias), cupo: n0(x.cupo) };
      });
    },
    "/api/gastos": function (st) {
      var hoy = diaDe(new Date());
      return {
        categorias: st.config().catGasto || CAT_GASTO,
        hoy: st.todos("gasto").filter(function (g) { return diaTexto(g.fecha) === hoy; })
          .sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)) || (b.id - a.id); })
          .map(function (g) { return { id: g.id, hora: g.hora, categoria: g.categoria, concepto: g.concepto, monto: n0(g.monto), medio: g.medioTexto || medioTexto(g.medio), estado: g.estado }; })
      };
    },
    "/api/informe": function (st, d, u) {
      if (!u.esAdmin) throw err("El informe solo lo ve el administrador.");
      var desde = (d.desde && fecha(d.desde)) ? diaTexto(d.desde) : diaDe(new Date());
      var hasta = (d.hasta && fecha(d.hasta)) ? diaTexto(d.hasta) : desde;
      var r = { desde: desde, hasta: hasta, facturas: 0, ventas: 0, servicios: 0, productos: 0, descuentos: 0, costo: 0, bruta: 0, gastos: 0, utilidad: 0, compras: 0,
        fiado: 0, abonos: 0, mascotas: 0, porMedio: [], topServicios: [], topProductos: [], gastosCat: [], porDia: [] };
      var f = fecha(desde), h = fecha(hasta);
      for (var x = new Date(f); x <= h; x.setDate(x.getDate() + 1)) {
        var i = st.get("informe", diaDe(x)); if (!i) continue;
        ["facturas", "ventas", "servicios", "productos", "descuentos", "costo", "bruta", "gastos", "utilidad", "compras", "fiado", "abonos", "mascotas"].forEach(function (k) { r[k] += n0(i[k]); });
        (i.porMedio || []).forEach(function (m) { sumar(r.porMedio, m.medio, n0(m.valor)); });
        (i.topServicios || []).forEach(function (s) { sumarTop(r.topServicios, s.nombre, n0(s.cantidad), n0(s.valor)); });
        (i.topProductos || []).forEach(function (s) { sumarTop(r.topProductos, s.nombre, n0(s.cantidad), n0(s.valor)); });
        (i.gastosCat || []).forEach(function (g) {
          var y = r.gastosCat.filter(function (z) { return z.categoria === g.categoria; })[0];
          if (!y) r.gastosCat.push(y = { categoria: g.categoria, valor: 0 });
          y.valor += n0(g.valor);
        });
        if (n0(i.ventas) !== 0) r.porDia.push({ dia: ddMM(x), valor: n0(i.ventas) });
      }
      r.porMedio = r.porMedio.filter(function (m) { return m.valor !== 0; });
      r.topServicios = r.topServicios.slice(0, 8); r.topProductos = r.topProductos.slice(0, 8);
      r.gastosCat.sort(function (a, b) { return b.valor - a.valor; });
      return r;
    }
  };

  function duenoPorTel(st, tel) {
    var dig = digitos(tel);
    if (dig.length < 7) return null;
    return st.todos("dueno").filter(function (x) { return x.activo !== false && (digitos(x.telefono) === dig || digitos(x.telefono2) === dig); })[0] || null;
  }

  // ===================== EFECTOS (las rutas que escriben) =====================
  // Cada efecto valida PRIMERO (lanza con el mismo mensaje del PC) y después cambia el estado. Devuelve lo que
  // respondería la ruta del PC. Sirven igual para una op nueva (la respuesta va a la página) y para re-aplicar.
  // Lo que crea cada ruta de las secciones (ids negativos en datos._nuevo): { "/api/inv/producto/nuevo": ["producto"] }
  var NUEVOS = {};
  var EFECTOS = {
    "/api/turno/paso": function (st, d, c) {
      var t = st.get("turno", n0(d.id));
      if (!t) throw err("Ese turno no existe.");
      if (t.estado !== d.estado) throw err("Alguien ya movió este turno: ahora está \"" + nombreEstado(t.estado).toLowerCase() + "\".");
      var nuevo = { Agendado: "EnEspera", EnEspera: "Banando", Banando: "Lista", Lista: "Entregada" }[t.estado];
      if (!nuevo) throw err("El turno está " + nombreEstado(t.estado).toLowerCase() + ": no sigue a otro paso.");
      t = st.mut("turno", t.id);
      var h = iso(c.hecho), antes = t.estado;
      t.estado = nuevo; t.nombreEstado = nombreEstado(nuevo); t.abierto = esAbierto(nuevo);
      if (nuevo === "EnEspera") t.llegoA = h;
      else if (nuevo === "Banando") { t.inicioA = h; if (!t.encargado) { t.encargado = c.u.nombre; t.encargadoId = c.u.id; } }
      else if (nuevo === "Lista") t.listaA = h;
      else if (nuevo === "Entregada" && antes === "Lista") {
        t.entregadaA = h;
        var pagado = n0(t.ventaId) !== 0 || tTotal(t) === 0;
        t.pago = pagado ? "Pagado" : "Pendiente"; t.porCobrar = !pagado;
        if (!pagado) deudorSumar(st, t.duenoId, 0, tTotal(t), 1);
        entregarAlHistorial(st, t, c);
      }
      return turnoJson(st, t, new Date());
    },
    "/api/turno/devolver": function (st, d, c) {
      var t = st.get("turno", n0(d.id));
      if (!t) throw err("Ese turno no existe.");
      var conCita = t.conCita != null ? !!t.conCita : !(t.llegoA && t.llegoA === t.fecha);
      var nuevo;
      switch (t.estado) {
        case "EnEspera": if (!conCita) throw err("Llegó sin cita: no hay paso de antes. Si no se va a atender, cancélalo."); nuevo = "Agendado"; break;
        case "Banando": nuevo = "EnEspera"; break;
        case "Lista": nuevo = "Banando"; break;
        case "Entregada": nuevo = "Lista"; break;
        case "Cancelada": case "NoVino": nuevo = conCita ? "Agendado" : "EnEspera"; break;
        default: throw err("Ese turno no tiene paso de antes.");
      }
      t = st.mut("turno", t.id);
      var antes = t.estado;
      t.estado = nuevo; t.nombreEstado = nombreEstado(nuevo); t.abierto = esAbierto(nuevo);
      if (nuevo === "Agendado") t.llegoA = null;
      if (nuevo === "EnEspera" && antes === "Banando") t.inicioA = null;
      if (nuevo === "Banando") { t.listaA = null; t.avisadoA = null; }
      if (nuevo === "Lista" && antes === "Entregada") {
        t.entregadaA = null;
        if (t.porCobrar) deudorSumar(st, t.duenoId, 0, -tTotal(t), -1);
        t.porCobrar = false; t.pago = n0(t.ventaId) !== 0 ? "Pagado" : null;
      }
      if (antes === "Cancelada" || antes === "NoVino") t.motivo = "";
      return turnoJson(st, t, new Date());
    },
    "/api/turno/avisado": function (st, d, c) {
      var t = st.get("turno", n0(d.id));
      if (!t) throw err("Ese turno no existe.");
      t = st.mut("turno", t.id);
      t.avisadoA = iso(c.hecho);
      return turnoJson(st, t, new Date());
    },
    "/api/turno/nuevo": function (st, d, c) {
      var m = st.get("mascota", n0(d.mascota));
      if (!m || !activa(m)) throw err("Esa mascota no existe.");
      var tam = d.tamano || "", tamanos = st.config().tamanos || TAMANOS;
      var cambiaTam = tam && tamanos.indexOf(tam) >= 0 && tam !== m.tamano;
      var tamFinal = cambiaTam ? tam : m.tamano;
      var precios = {};
      preciosDe(st, m).forEach(function (s) {
        var p = { id: s.id, nombre: s.nombre, precio: n0(s.precio), especial: !!s.especial };
        if (cambiaTam && !p.especial) { var sv = st.get("servicio", s.id); if (sv) p.precio = precioTam(sv, tamFinal); }
        precios[String(s.id)] = p;
      });
      var lista = [];
      (d.servicios || []).forEach(function (s) {
        var ts = precios[String(n0(s.id))];
        if (!ts) throw err("Ese servicio ya no existe: vuelve a abrir el turno.");
        var precio = leerPlata(s.precio);
        lista.push({ id: ts.id, nombre: ts.nombre, precio: precio, especial: ts.especial && precio === ts.precio });
      });
      if (!lista.length) throw err("Escoge al menos un servicio.");
      lista.forEach(function (s) { if (!String(s.nombre || "").trim()) throw err("Hay un servicio sin nombre."); });
      var cita = d.cita === "1" || d.cita === "True" || d.cita === true || d.cita === "true";
      var f = c.hecho;
      if (cita) {
        var fd = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || "")) ? fecha(d.fecha) : null;
        var hm = /^(\d{1,2}):(\d{2})/.exec(String(d.hora || ""));
        if (!fd || !hm) throw err("Escoge el día y la hora de la cita.");
        f = new Date(fd.getFullYear(), fd.getMonth(), fd.getDate(), +hm[1], +hm[2]);
        if (f < new Date(c.hecho.getTime() - 30 * 60000)) throw err("Esa hora ya pasó. Si la mascota ya está aquí, escoge \"Llegó ahora\".");
      }
      var dia = diaDe(f);
      var otro = st.todos("turno").filter(function (x) { return Number(x.mascotaId) === Number(m.id) && esAbierto(x.estado) && diaTexto(x.fecha) === dia; })[0];
      if (otro) throw err(m.nombre + " ya tiene un turno ese día (turno #" + otro.id + "). Corrígelo en vez de crear otro.");
      if (cambiaTam) {
        var mm = st.mut("mascota", m.id);
        mm.tamano = tam; if (mm.ficha) mm.ficha.tamano = tam;
        mm.precios = Object.keys(precios).map(function (k) { return precios[k]; });
        m = mm;
      }
      var id = d._nuevo && d._nuevo.turno ? d._nuevo.turno : idNuevo();
      var total = lista.reduce(function (s, x) { return s + x.precio; }, 0);
      var du = st.get("dueno", m.duenoId);
      var t = st.poner("turno", id, {
        id: id, estado: cita ? "Agendado" : "EnEspera", nombreEstado: nombreEstado(cita ? "Agendado" : "EnEspera"), mascotaId: m.id, mascota: m.nombre, especie: m.especie,
        raza: m.raza || "", tamano: m.tamano || "", dueno: m.dueno, duenoId: m.duenoId, telefono: (du && du.telefono) || m.tel || "", alerta: m.alerta || "", foto: m.foto || 0,
        servicios: lista.map(function (s) { return s.nombre; }).join(" + "), nota: String(d.nota || "").trim(), total: total, ventaId: 0, pago: null, porCobrar: false,
        conCita: cita, fecha: iso(f), llegoA: cita ? null : iso(c.hecho), inicioA: null, listaA: null, entregadaA: null, avisadoA: null, encargadoId: 0, encargado: "",
        motivo: "", abierto: true, waLista: null, waCita: null, serviciosLista: lista,
        lineas: lista.map(function (s) { return { tipo: "Servicio", nombre: s.nombre + " · " + m.nombre, cantidad: 1, precio: s.precio, servicioId: s.id, mascotaId: m.id }; })
      });
      return turnoJson(st, t, new Date());
    },
    "/api/atencion": function (st, d, c) {
      var id = n0(d.mascota);
      if (!st.get("mascota", id)) throw err("Esa mascota no existe.");
      var tipo = String(d.tipo || "").trim(), valor = leerPlata(d.valor), peso = leerCantidad(d.peso);
      if (!tipo) throw err("Escoge qué se le hizo.");
      if (peso < 0 || peso > 200) throw err("Revisa el peso (en kilos).");
      alHistorial(st, id, c.hecho, tipo, String(d.detalle || "").trim(), valor, peso, c.u.nombre);
      return fichaJson(st, id);
    },
    "/api/mascota/nueva": function (st, d, c) {
      var nombre = String(d.nombre || "").trim(), tel = String(d.telefono || ""), dig = digitos(tel);
      var dueno = duenoPorTel(st, tel);
      if (!dueno) {
        if (!String(d.dueno || "").trim()) throw err("Escribe el nombre del dueño.");
        if (dig.length > 0 && dig.length < 7) throw err("El teléfono parece incompleto.");
      }
      if (!nombre) throw err("Escribe el nombre de la mascota.");
      if (dueno) {
        var igual = st.todos("mascota").filter(function (x) { return Number(x.duenoId) === Number(dueno.id) && activa(x) && sinTildes(x.nombre) === sinTildes(nombre); })[0];
        if (igual) throw err(dueno.nombre + " ya tiene una mascota llamada " + igual.nombre + ".");
      }
      var nu = d._nuevo || {};
      if (!dueno) {
        var did = nu.dueno || idNuevo();
        dueno = st.poner("dueno", did, { id: did, nombre: String(d.dueno).trim(), telefono: tel.trim(), telefono2: "", saldo: 0, cupo: 0 });
      }
      var mid = nu.mascota || idNuevo();
      var fid = c.ref && fotoValida(d.foto) ? idFotoDeOp(c.ref) : 0;
      if (fid) st.fotosOp[String(fid)] = { foto: d.foto, ref: c.ref, mascota: mid };
      var m = { id: mid, nombre: nombre, especie: d.especie || "Perro", raza: String(d.raza || "").trim(), color: String(d.color || "").trim(), tamano: "", sexo: "",
        alerta: String(d.alerta || "").trim(), nota: "", duenoId: dueno.id, dueno: dueno.nombre, tel: dueno.telefono || "", foto: fid };
      m.desc = descripcion(m); m.busca = busca(m);
      m.precios = clon(st.config().preciosSinMascota || []);
      st.poner("mascota", mid, m);
      m.ficha = fichaBase(st, m);
      return fichaJson(st, mid);
    },
    "/api/foto/guardar": function (st, d, c) {
      var id = n0(d.mascota);
      if (!st.get("mascota", id)) throw err("Esa mascota no existe.");
      if (!d.foto) throw err("Esa foto ya venció: tómala otra vez.");
      if (!fotoValida(d.foto)) throw err("Esa foto no sirve: tómala otra vez.");
      var fid = idFotoDeOp(c.ref || azarHex(6));
      st.fotosOp[String(fid)] = { foto: d.foto, ref: c.ref, mascota: st.real(id) };
      var m = st.mut("mascota", id);
      if (!m.foto || !urlFoto(st, m.foto)) m.foto = fid;
      var f = fichaMut(st, id);
      f.fotos = [fid].concat(f.fotos || []);
      return fichaJson(st, id);
    },
    "/api/caja/abrir": function (st, d, c) {
      var cajas = cajasDelNegocio(st), cajaId = st.real(n0(d.caja));
      if (!cajaId && cajas.length) cajaId = Number(cajas[0].id);
      var base = leerPlata(d.base);
      var caja = cajas.filter(function (x) { return Number(x.id) === cajaId; })[0];
      if (!caja) throw err("Esa caja no existe.");
      var ab = abiertos(st);
      var quien = ab.filter(function (t) { return Number(t.cajaId) === cajaId; })[0];
      if (quien) throw err(caja.nombre + " ya la tiene abierta " + quien.cajero + ". Que la cierre primero.");
      var otra = ab.filter(function (t) { return Number(t.usuarioId) === c.u.id; })[0];
      if (otra) throw err("Ya tienes abierta " + otra.caja + ".");
      var id = d._nuevo && d._nuevo.turnoCaja ? d._nuevo.turnoCaja : idNuevo();
      st.poner("turnocaja", id, { id: id, cajaId: cajaId, caja: caja.nombre, cajero: c.u.nombre, usuarioId: c.u.id, apertura: iso(c.hecho), cierre: null, base: base,
        abierto: true, diferencia: 0, resumen: resumenVacio(base), movimientos: [] });
      return { turno: id, cajas: cajasJson(st, c.u) };
    },
    "/api/caja/movimiento": function (st, d, c) {
      var t = turnoDe(st, d, c.u);
      var entrada = d.entrada === "1" || d.entrada === "True" || d.entrada === true || d.entrada === "true";
      var cats = entrada ? (st.config().catIngreso || CAT_ING) : (st.config().catEgreso || CAT_EGR);
      var cat = cats.indexOf(d.categoria) >= 0 ? d.categoria : cats[0];
      var monto = leerPlata(d.monto), medio = d.medio || "Efectivo", concepto = String(d.concepto || "").trim();
      if (monto <= 0) throw err("Escribe el valor.");
      if (!concepto) throw err("Escribe el concepto.");
      if (DE_CAJA.indexOf(medio) < 0) throw err("Escoge el medio.");
      if (!entrada) exigirCajaPropia(c.u, t);   // la plata solo sale de la caja propia (o la saca un administrador)
      movimiento(st, t.id, entrada ? "Ingreso" : "Egreso", cat, concepto, medio, monto, "", c);
      return { ok: true };
    },
    "/api/caja/cerrar": function (st, d, c) {
      var t = turnoDe(st, d, c.u);
      if (Number(t.usuarioId) !== c.u.id && !c.u.esAdmin) throw err("Solo " + t.cajero + " o un administrador pueden cerrar este turno.");
      // lo que la persona VIO que debía haber (como el PC): si la caja cambió desde que contó, no se cierra
      if (d.esperado && typeof d.esperado === "object") {
        ((t.resumen || resumenVacio(t.base)).esperado || []).forEach(function (x) {
          var vv = d.esperado[x.medio], antes = typeof vv === "number" ? vv : /^\s*-?\d+(\.\d+)?\s*$/.test(String(vv == null ? "0" : vv)) ? Number(vv) : leerPlata(vv);
          if (Math.abs(antes - n0(x.valor)) >= 1)
            throw err("La caja cambió desde que contaste (" + x.medio + ": viste " + plata(antes) + ", ahora debe haber " + plata(n0(x.valor)) + "). Ciérrala otra vez.");
        });
      }
      var contado = d.contado || {}, dif = 0;
      ((t.resumen || resumenVacio(t.base)).esperado || []).forEach(function (x) {
        if (x.medio === "Fiado") return;
        var cc = leerPlata(contado[x.medio]);
        if (n0(x.valor) === 0 && cc === 0) return;
        dif += cc - n0(x.valor);
      });
      var tm = st.mut("turnocaja", t.id);
      tm.abierto = false; tm.cierre = iso(c.hecho); tm.diferencia = dif; tm.nota = String(d.nota || "").trim();
      return { diferencia: dif, cajas: cajasJson(st, c.u) };
    },
    "/api/cobrar": function (st, d, c) {
      var tc = turnoDe(st, d, c.u);
      var mascotaId = st.real(n0(d.mascota)) || null, duenoId = st.real(n0(d.dueno)) || null;
      var descuento = leerPlata(d.descuento), lineas = [], turnos = [];
      (d.lineas || []).forEach(function (l) {
        var turno = st.real(n0(l.turno));
        if (turno) {
          if (turnos.indexOf(turno) >= 0) return;
          var tb = st.get("turno", turno);
          if (!tb) throw err("Ese baño ya no existe: vuelve a abrir Vender.");
          turnos.push(Number(tb.id));
          var ls = tb.lineas && tb.lineas.length ? tb.lineas : (tb.serviciosLista || []).map(function (s) { return { tipo: "Servicio", nombre: s.nombre + " · " + tb.mascota, cantidad: 1, precio: s.precio, servicioId: s.id, mascotaId: tb.mascotaId }; });
          ls.forEach(function (x) { lineas.push({ tipo: "Servicio", nombre: x.nombre, cantidad: n0(x.cantidad) || 1, precio: n0(x.precio), servicioId: x.servicioId || null, turnoId: Number(tb.id), mascotaId: x.mascotaId || tb.mascotaId }); });
          if (!duenoId) duenoId = Number(tb.duenoId) || null;
          return;
        }
        var tipo = l.tipo === "Producto" ? "Producto" : "Servicio";
        var ln = { tipo: tipo, nombre: String(l.nombre || "").trim(), cantidad: cantLinea(l.cantidad), precio: leerPlata(l.precio), mascotaId: mascotaId, turnoId: null };
        if (tipo === "Producto") {
          var p = st.get("producto", n0(l.producto));
          if (!p) throw err(ln.nombre + ": ese producto ya no existe.");
          ln.productoId = Number(p.id); ln.nombre = p.nombre;
        } else if (n0(l.servicio)) ln.servicioId = n0(l.servicio);
        lineas.push(ln);
      });
      // VentasDatos.Cobrar
      if (!lineas.length) throw err("Agrega lo que se va a cobrar (un servicio o un producto).");
      lineas.forEach(function (l) {
        if (!l.nombre) throw err("Hay un renglón sin nombre.");
        l.valor = Math.round(l.cantidad * l.precio * 100) / 100;
      });
      var subtotal = lineas.reduce(function (s, l) { return s + l.valor; }, 0);
      if (descuento > subtotal) throw err("El descuento no puede pasar del valor (" + plata(subtotal) + ").");
      var total = subtotal - descuento;
      var pagos = (d.pagos || []).map(function (p) { return { medio: p.medio, monto: leerPlata(p.monto) }; }).filter(function (p) { return p.monto > 0; });
      if (total === 0 && !pagos.length) pagos.push({ medio: "Efectivo", monto: 0 });
      pagos.forEach(function (p) { if (MEDIOS.indexOf(p.medio) < 0) throw err("Forma de pago no válida: " + p.medio); });
      var suma = pagos.reduce(function (s, p) { return s + p.monto; }, 0);
      var efectivo = pagos.filter(function (p) { return p.medio === "Efectivo"; }).reduce(function (s, p) { return s + p.monto; }, 0);
      if (suma < total) throw err("Falta " + plata(total - suma) + " por pagar.");
      var cambio = suma - total;
      if (cambio > efectivo) throw err("Lo pagado se pasa en " + plata(cambio) + ". Solo el efectivo puede dar cambio.");
      var fiado = pagos.filter(function (p) { return p.medio === "Fiado"; }).reduce(function (s, p) { return s + p.monto; }, 0);
      if (!duenoId && mascotaId) { var mm = st.get("mascota", mascotaId); if (mm) duenoId = Number(mm.duenoId); }
      if (fiado > 0 && !duenoId) throw err("Para fiar escoge el cliente (el dueño).");
      var dueno = duenoId ? st.get("dueno", duenoId) : null;
      if (fiado > 0) {
        if (!dueno) throw err("Ese cliente no existe.");
        var cupo = n0(dueno.cupo), saldo = n0(dueno.saldo);
        if (cupo > 0 && saldo + fiado > cupo)
          throw err(dueno.nombre + " tiene cupo de " + plata(cupo) + " y ya debe " + plata(saldo) + ": solo se le puede fiar " + plata(Math.max(0, cupo - saldo)) + ".");
      }
      turnos.forEach(function (id) {
        var t = st.get("turno", id);
        if (n0(t.ventaId) !== 0) throw err("El turno #" + id + " ya se cobró (venta #" + t.ventaId + ").");
        if (t.estado === "Cancelada" || t.estado === "NoVino") throw err("El turno #" + id + " está " + nombreEstado(t.estado).toLowerCase() + ": no se cobra.");
      });
      // ---- efectos ----
      var vid = d._nuevo && d._nuevo.venta ? d._nuevo.venta : idNuevo();
      var numero = "C-" + (Math.abs(vid) % 10000);
      var h = c.hecho, hecho = iso(h);
      var porDescontar = cambio, pagosNetos = pagos.map(function (p) {
        var monto = p.monto;
        if (p.medio === "Efectivo" && porDescontar > 0) { var x = Math.min(porDescontar, monto); monto -= x; porDescontar -= x; }
        return { medio: p.medio, monto: monto };
      });
      var serv = lineas.filter(function (l) { return l.tipo === "Servicio"; }).reduce(function (s, l) { return s + l.valor; }, 0);
      var prod = subtotal - serv;
      lineas.filter(function (l) { return l.tipo === "Producto"; }).forEach(function (l) {
        var p = st.mut("producto", l.productoId);
        p.stock = n0(p.stock) - l.cantidad; p.bajo = n0(p.minimo) > 0 ? p.stock <= n0(p.minimo) : p.stock <= 0 && p.bajo;
      });
      turnos.forEach(function (id) {
        var t = st.mut("turno", id);
        if (t.estado === "Lista") {
          t.estado = "Entregada"; t.nombreEstado = nombreEstado("Entregada"); t.abierto = false; t.entregadaA = hecho;
          entregarAlHistorial(st, t, c, numero);
        } else if (t.porCobrar) deudorSumar(st, t.duenoId, 0, -tTotal(t), -1);
        t.pago = "Pagado"; t.porCobrar = false; t.ventaId = vid;
      });
      var mascota = mascotaId ? st.get("mascota", mascotaId) : null;
      lineas.forEach(function (l) {
        if (l.mascotaId && !l.turnoId)
          alHistorial(st, l.mascotaId, h, l.tipo === "Producto" ? "Producto" : l.nombre,
            (l.tipo === "Producto" ? l.nombre + (l.cantidad !== 1 ? " × " + cantTexto(l.cantidad) : "") + " · " : "") + "Venta " + numero, l.valor, 0, c.u.nombre);
      });
      var saldoDespues = dueno ? n0(dueno.saldo) : null;
      if (fiado > 0) {
        var dm = st.mut("dueno", duenoId); dm.saldo = n0(dm.saldo) + fiado; saldoDespues = dm.saldo;
        deudorSumar(st, duenoId, fiado, 0, 0);
      }
      var t2 = tcMut(st, tc.id), r = t2.resumen;
      r.facturas = n0(r.facturas) + 1; r.ventas = n0(r.ventas) + total; r.descuentos = n0(r.descuentos) + descuento;
      r.servicios = n0(r.servicios) + serv; r.productos = n0(r.productos) + prod; r.fiado = n0(r.fiado) + fiado;
      pagosNetos.forEach(function (p) { sumar(r.porMedio, p.medio, p.monto); if (p.medio !== "Fiado") sumar(r.esperado, p.medio, p.monto); });
      var inf = informeMut(st, diaDe(h));
      inf.facturas += 1; inf.ventas += total; inf.servicios += serv; inf.productos += prod; inf.descuentos += descuento; inf.fiado += fiado;
      inf.bruta += total; inf.utilidad += total;
      pagosNetos.forEach(function (p) { sumar(inf.porMedio, p.medio, p.monto); });
      lineas.forEach(function (l) { sumarTop(l.tipo === "Producto" ? inf.topProductos : inf.topServicios, l.tipo === "Producto" ? l.nombre : l.nombre.split(" · ")[0], l.cantidad, l.valor); });
      st.poner("venta", vid, {
        id: vid, numero: numero, fecha: ddMMyyyy(h) + " " + hhmm(h), fechaIso: hecho, hora: hhmm(h), cliente: dueno ? dueno.nombre : null, mascota: mascota ? mascota.nombre : null,
        cajero: c.u.nombre, caja: tc.caja, subtotal: subtotal, descuento: descuento, total: total, recibido: efectivo, cambio: cambio, nota: String(d.nota || "").trim() || null,
        estado: "Activa", motivo: null,
        lineas: lineas.map(function (l) { return { nombre: l.nombre, cantidad: l.cantidad, precio: l.precio, valor: l.valor, tipo: l.tipo, productoId: l.productoId || null, servicioId: l.servicioId || null, turnoId: l.turnoId || null, mascotaId: l.mascotaId || null }; }),
        pagos: pagosNetos, medios: pagosNetos.map(function (p) { return p.medio; }).join(" + "), duenoId: duenoId, mascotaId: mascotaId, turnoCajaId: tc.id,
        fiado: fiado, saldo: saldoDespues, turnos: turnos, provisional: true
      });
      return { id: vid, numero: numero, total: total, cambio: cambio, fiado: fiado };
    },
    "/api/venta/anular": function (st, d, c) {
      var v = st.get("venta", n0(d.id));
      var motivo = String(d.motivo || "").trim();
      if (!motivo) throw err("Escribe por qué se anula la factura.");
      if (!v) throw err("Esa factura no existe.");
      exigirAnular(st, c.u, "Esa venta", { usuarioId: v.usuarioId, quien: v.cajero, turno: v.turnoCajaId, tr: "ve-" + st.real(v.id) });
      if (v.estado !== "Activa") throw err("Esa factura ya está anulada.");
      var tc = st.get("turnocaja", v.turnoCajaId);
      if (!tc || !(tc.abierto === true || tc.abierto === "true"))
        throw err("La factura " + v.numero + " es de un turno de caja que ya se cerró (" + (tc ? tc.caja + ", " + tc.cajero : "") + "): su plata ya se entregó en el arqueo y no se puede anular.");
      var vm = st.mut("venta", v.id);
      vm.estado = "Anulada"; vm.motivo = motivo;
      var serv = 0, prod = 0;
      (vm.lineas || []).forEach(function (l) {
        var p = l.productoId ? st.get("producto", l.productoId) : (l.tipo === "Producto" || l.tipo == null ? st.todos("producto").filter(function (x) { return x.nombre === l.nombre; })[0] : null);
        if (p && (l.tipo === "Producto" || l.productoId || l.tipo == null)) { var pm = st.mut("producto", p.id); pm.stock = n0(pm.stock) + n0(l.cantidad); prod += n0(l.valor); }
        else serv += n0(l.valor);
      });
      (vm.turnos || []).forEach(function (id) {
        var t = st.get("turno", id);
        if (!t || Number(st.real(t.ventaId)) !== Number(v.id)) return;
        t = st.mut("turno", id);
        t.ventaId = 0;
        if (t.estado === "Entregada") { t.pago = "Pendiente"; t.porCobrar = tTotal(t) > 0; if (t.porCobrar) deudorSumar(st, t.duenoId, 0, tTotal(t), 1); }
        else { t.pago = null; t.porCobrar = false; }
      });
      var fiado = n0(vm.fiado);
      if (fiado > 0 && vm.duenoId) { var dm = st.mut("dueno", vm.duenoId); if (dm) dm.saldo = n0(dm.saldo) - fiado; deudorSumar(st, vm.duenoId, -fiado, 0, 0); }
      var t2 = tcMut(st, tc.id), r = t2.resumen;
      r.facturas = n0(r.facturas) - 1; r.anuladas = n0(r.anuladas) + 1; r.ventas = n0(r.ventas) - n0(vm.total); r.descuentos = n0(r.descuentos) - n0(vm.descuento);
      r.servicios = n0(r.servicios) - serv; r.productos = n0(r.productos) - prod; r.fiado = n0(r.fiado) - fiado;
      (vm.pagos || []).forEach(function (p) { sumar(r.porMedio, p.medio, -n0(p.monto)); if (p.medio !== "Fiado") sumar(r.esperado, p.medio, -n0(p.monto)); });
      var f = fecha(vm.fechaIso || vm.fecha);
      if (f) {
        var inf = informeMut(st, diaDe(f));
        inf.facturas -= 1; inf.ventas -= n0(vm.total); inf.servicios -= serv; inf.productos -= prod; inf.descuentos -= n0(vm.descuento); inf.fiado -= fiado;
        inf.bruta -= n0(vm.total); inf.utilidad -= n0(vm.total);
        (vm.pagos || []).forEach(function (p) { sumar(inf.porMedio, p.medio, -n0(p.monto)); });
      }
      return { ok: true };
    },
    "/api/abono": function (st, d, c) {
      var t = turnoDe(st, d, c.u);
      var monto = leerPlata(d.monto), medio = d.medio || "Efectivo", duenoId = n0(d.dueno);
      if (monto <= 0) throw err("Escribe cuánto abona.");
      if (DE_CAJA.indexOf(medio) < 0) throw err("Escoge cómo paga.");
      var du = st.get("dueno", duenoId);
      if (!du) throw err("Ese cliente no existe.");
      if (monto > n0(du.saldo)) {
        var banos = st.todos("turno").some(function (x) { return Number(st.real(x.duenoId)) === Number(du.id) && x.estado === "Entregada" && x.porCobrar; });
        throw err(du.nombre + " debe " + plata(n0(du.saldo)) + ": no puede abonar más de eso." + (banos ? " Los baños pendientes de pago se cobran en 💲 Vender." : ""));
      }
      var nota = String(d.nota || "").trim();
      movimiento(st, t.id, "Ingreso", "Abono", "Abono de " + du.nombre + (nota ? " · " + nota : ""), medio, monto, du.nombre, c);
      var dm = st.mut("dueno", du.id); dm.saldo = n0(dm.saldo) - monto;
      deudorSumar(st, du.id, -monto, 0, 0);
      var de = st.get("deudor", du.id); if (de) st.mut("deudor", du.id).dias = 0;
      var inf = informeMut(st, diaDe(c.hecho)); inf.abonos += monto;
      return { saldo: dm.saldo };
    },
    "/api/gasto": function (st, d, c) {
      var medio = d.medio || "Efectivo", cats = st.config().catGasto || CAT_GASTO;
      var cat = cats.indexOf(d.categoria) >= 0 ? d.categoria : "Otros";
      var t = medio === "PorFuera" ? null : turnoDe(st, d, c.u);
      var concepto = String(d.concepto || "").trim(), monto = leerPlata(d.monto);
      if (!concepto) throw err("Escribe en qué se gastó.");
      if (monto <= 0) throw err("Escribe el valor.");
      if (medio !== "PorFuera" && DE_CAJA.indexOf(medio) < 0) throw err("Escoge de dónde sale la plata.");
      if (t) exigirCajaPropia(c.u, t);
      var id = idNuevo();
      st.poner("gasto", id, { id: id, fecha: iso(c.hecho), hora: hhmm(c.hecho), categoria: cat, concepto: concepto, monto: monto, medio: medio, medioTexto: medioTexto(medio), estado: "Activo",
        usuario: c.u.nombre, usuarioId: c.u.id, turnoCaja: t ? t.id : 0, mov: 0 });
      if (t) st.get("gasto", id).mov = movimiento(st, t.id, "Egreso", "Gasto", cat + " · " + concepto, medio, monto, "", c);
      var inf = informeMut(st, diaDe(c.hecho));
      inf.gastos += monto; inf.utilidad -= monto;
      var g = inf.gastosCat.filter(function (x) { return x.categoria === cat; })[0];
      if (!g) inf.gastosCat.push(g = { categoria: cat, valor: 0 });
      g.valor = n0(g.valor) + monto;
      return { ok: true };
    }
  };

  function movimiento(st, tcId, tipo, cat, concepto, medio, monto, dueno, c) {
    var t = tcMut(st, tcId), r = t.resumen, entra = tipo === "Ingreso";
    if (cat === "Abono") r.abonos = n0(r.abonos) + monto;
    else if (entra) r.ingresos = n0(r.ingresos) + monto;
    else r.egresos = n0(r.egresos) + monto;
    sumar(r.esperado, medio, entra ? monto : -monto);
    var id = idNuevo();
    t.movimientos.unshift({ id: id, hora: hhmm(c.hecho), fecha: iso(c.hecho), tipo: tipo, categoria: cat, concepto: concepto, medio: medio, monto: monto,
      dueno: dueno || "", estado: "Activo", quien: c.u.nombre });
    return id;
  }

  function entregarAlHistorial(st, t, c, numero) {
    var ls = t.lineas && t.lineas.length ? t.lineas : [{ nombre: t.servicios, precio: tTotal(t) }];
    ls.forEach(function (l) {
      var nom = String(l.nombre || "").split(" · ")[0];
      alHistorial(st, t.mascotaId, c.hecho, nom, numero ? "Venta " + numero : "", n0(l.precio) * (n0(l.cantidad) || 1), 0, t.encargado || c.u.nombre);
    });
  }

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

  function pedir(ruta, datos) {
    return Promise.resolve().then(function () {
      if (!CFG.negocio) throw err("Abre el enlace que te dio el negocio.");
      return iniciar();
    }).then(function () {
      var p = partir(String(ruta || ""), datos);
      ruta = p.ruta;
      if (ruta === "/api/personas") return personas();
      if (ruta === "/api/entrar") return entrar(p.d);
      if (ruta === "/api/salir") return salir();
      if (ruta === "/api/alpc") throw err(NO_SEPUDO_PC);
      if (!SES) throw err("Vuelve a entrar con tu PIN.", 401);
      var u = { id: SES.id, nombre: SES.nombre, rol: SES.rol, esAdmin: !!SES.esAdmin };
      return esperarPrimeraCarga().then(function () {
        if (ruta === "/api/reconocer") return reconocer(p.d);
        if (LECTURAS[ruta]) return clon(LECTURAS[ruta](estadoActual(), p.d, u));
        if (EFECTOS[ruta]) return nuevaOp(ruta, p.d, u);
        throw err("No existe", 404);
      });
    });
  }

  /** La primera vez (sin nada guardado) espera a que lleguen los datos (máx. 25 s). */
  function esperarPrimeraCarga() {
    if (M.version > 0 || !SES || !SES.token) return Promise.resolve();
    return Promise.race([sincronizar(), new Promise(function (ok) { setTimeout(ok, 25000); })]);
  }

  function nuevaOp(ruta, d, u) {
    var datos = clon(d);
    var hecho = ahoraCorregida();
    var op = { ref: azarHex(12), ruta: ruta, datos: null, hecho: isoZona(hecho), creado: isoZona(new Date()), usuario_id: u.id };
    // la foto tomada viaja en la op (no hay "captura" en el PC)
    var huella = null;
    if (ruta === "/api/foto/guardar" || ruta === "/api/mascota/nueva") {
      var cap = datos.captura ? capturas[datos.captura] : null;
      delete datos.captura;
      if (cap) { datos.foto = cap.foto; huella = cap.huella; }
      else if (ruta === "/api/foto/guardar") throw err("Esa foto ya venció: tómala otra vez.");
    }
    var nu = {};
    if (ruta === "/api/mascota/nueva") { nu.mascota = idNuevo(); nu.dueno = idNuevo(); }
    else if (ruta === "/api/turno/nuevo") nu.turno = idNuevo();
    else if (ruta === "/api/cobrar") nu.venta = idNuevo();
    else if (ruta === "/api/caja/abrir") nu.turnoCaja = idNuevo();
    (NUEVOS[ruta] || []).forEach(function (k) { nu[k] = idNuevo(); });
    if ((ruta === "/api/foto/guardar" || ruta === "/api/mascota/nueva") && datos.foto) nu.foto = idFotoDeOp(op.ref);
    if (Object.keys(nu).length) datos._nuevo = nu;
    var st = derivar();
    datos = reemplazar(datos, st.mapa);
    var resp = EFECTOS[ruta](st, datos, { u: u, hecho: hecho, ref: op.ref, op: op });   // lanza si no se puede (el usuario se entera ya)
    op.datos = datos;
    if (huella) huellasOp[op.ref] = huella;
    M.cola.push(op);
    EST = st;
    return guardarMeta().then(function () {
      var e = estado(); oyentes.slice().forEach(function (f) { try { f(e); } catch (x) {} });
      setTimeout(sincronizar, 0);
      return clon(resp);
    }, function () {
      // no quedó guardado en el celular: se deshace (que la persona no crea que quedó)
      M.cola = M.cola.filter(function (o) { return o.ref !== op.ref; });
      delete huellasOp[op.ref];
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
  function personasDeCache() {
    var st = estadoActual(), cfg = st.config();
    var l = st.todos("usuario").filter(function (u) { return u.activo !== false && u.activo !== "false"; })
      .map(function (u) { return { id: Number(u.id), nombre: u.nombre, rol: u.rol, pin: u.pin === true || u.pin === "true" }; })
      .sort(function (a, b) { return ((a.rol === "Admin") - (b.rol === "Admin")) || String(a.nombre).localeCompare(String(b.nombre), "es"); });
    return { negocio: cfg.negocio || "", personas: l };
  }
  function personas() {
    return llamar("personas", { negocio: CFG.negocio }).then(function (j) { LS.setItem("mn_personas_" + CFG.negocio, JSON.stringify(j)); return j; }, function (e) {
      if (!e.red) throw e;
      var c = personasDeCache();
      if (c.personas.length) return c;
      try { var g = JSON.parse(LS.getItem("mn_personas_" + CFG.negocio) || "null"); if (g) return g; } catch (x) {}
      throw err("Sin señal y este celular todavía no tiene los datos del negocio. Conéctate a internet una vez.");
    });
  }
  function esAdminDe(id, rol) {
    var u = estadoActual().get("usuario", id);
    return u ? (!!u.esAdmin || u.rol === "Admin") : rol === "Admin";
  }
  function empresa() { var c = estadoActual().config() || {}; return c.empresa || { negocio: c.negocio || (SES && SES.negocio) || "" }; }
  function entrar(d) {
    var id = Number(d.id), pin = String(d.pin || "");
    return llamar("entrar", { negocio: CFG.negocio, id: id, pin: pin }).then(function (j) {
      var esAdm = typeof j.esAdmin === "boolean" ? j.esAdmin : esAdminDe(j.id, j.rol);
      SES = { token: j.token, id: Number(j.id), nombre: j.nombre, rol: j.rol, esAdmin: esAdm, negocio: j.negocio, local: false };
      guardarSesion();
      recordarPin(id, pin, esAdm);
      return cambioDeUsuario(SES.id, esAdm).then(function () {
        guardarMetaSuave();
        sincronizar();
        return { token: "nube", id: SES.id, nombre: SES.nombre, rol: SES.rol, negocio: SES.negocio, pc: false, empresa: empresa() };
      });
    }, function (e) {
      if (!e.red) throw err(e.message, e.codigo === 401 ? 401 : e.codigo);
      // sin señal (o la nube caída): con el PIN que ya se usó en ESTE celular
      var u = estadoActual().get("usuario", id);
      if (!u) return Promise.reject(err("Sin señal y este celular no conoce a esa persona. Conéctate a internet para entrar.", 401));
      if (u.activo === false || u.activo === "false") return Promise.reject(err("Esa persona ya no está activa en el negocio.", 401));
      var ult = fecha(M.ultima);
      if (!ult || Date.now() - ult.getTime() > SIN_SENAL_HORAS * 3600000)
        return Promise.reject(err("Sin señal, y este celular lleva más de " + Math.round(SIN_SENAL_HORAS / 24) + " días sin conectarse a la nube. Conéctate a internet para entrar.", 401));
      return verificarLocal(id, pin).then(function (ok) {
        if (!ok) throw err("Sin señal. Para entrar sin internet, entra primero una vez con señal en este celular" + (u.esAdmin || u.rol === "Admin" ? " (el administrador siempre entra con señal)." : "."), 401);
        var cfg = estadoActual().config();
        var esAdm = esAdminDe(id, u.rol);
        SES = { token: null, id: id, nombre: u.nombre || "", rol: u.rol || "", esAdmin: esAdm, negocio: cfg.negocio || "", local: true };
        pinMemoria = pin;
        guardarSesion();
        return cambioDeUsuario(id, esAdm).then(function () {
          guardarMetaSuave();
          return { token: "local", id: id, nombre: SES.nombre, rol: SES.rol, negocio: SES.negocio, pc: false, empresa: empresa() };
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
  // Un verificador del PIN propio de ESTE celular (PBKDF2 con sal al azar, 150.000 vueltas), para poder entrar sin señal.
  // El contador de intentos va DENTRO del mismo registro: borrarlo borra también el verificador. A los 10 malos se borra
  // (hay que entrar con señal). El del administrador NO se guarda (su PIN también sirve en el PC).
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
    var p = String(v).split("$");   // el de antes: "sal$huella" (100.000 vueltas)
    return p.length === 2 ? { s: p[0], h: p[1], it: 100000, n: 0, hasta: 0 } : null;
  }
  function recordarPin(id, pin, esAdmin) {
    LS.removeItem("mn_fallo_" + CFG.negocio + "_" + id);
    if (esAdmin) { LS.removeItem(claveVer(id)); return; }
    var sal = azarHex(16);
    derivarPin(pin, sal, PIN_VUELTAS).then(function (h) { if (h) LS.setItem(claveVer(id), JSON.stringify({ s: sal, h: h, it: PIN_VUELTAS, n: 0, hasta: 0 })); }).catch(function () {});
  }
  function verificarLocal(id, pin) {
    var v = leerVer(id);
    if (!v) return Promise.resolve(false);
    if (v.n >= 5 && v.hasta > Date.now()) return Promise.reject(err("Demasiados intentos. Espera " + Math.max(1, Math.ceil((v.hasta - Date.now()) / 60000)) + " min.", 401));
    return derivarPin(pin, v.s, v.it || 100000).then(function (h) {
      if (h && h === v.h) { if (v.n) { v.n = 0; v.hasta = 0; LS.setItem(claveVer(id), JSON.stringify(v)); } return true; }
      v.n = (v.n || 0) + 1;
      if (v.n >= 10) { LS.removeItem(claveVer(id)); throw err("Demasiados intentos: para entrar otra vez en este celular necesitas señal.", 401); }
      v.hasta = v.n >= 5 ? Date.now() + (v.n >= 8 ? 30 : 5) * 60000 : 0;
      LS.setItem(claveVer(id), JSON.stringify(v));
      throw err("PIN o clave incorrectos.", 401);
    });
  }

  // ---- reconocer por foto ----
  function reconocer(d) {
    var IA = G.IaCel;
    if (!d.foto) return Promise.reject(err("No llegó la foto."));
    if (!fotoValida(d.foto)) return Promise.reject(err("Esa foto no sirve (o pesa más de 1,5 MB): tómala otra vez."));
    if (!IA || !IA.huella) return Promise.reject(err("La búsqueda por foto necesita bajar la inteligencia artificial (24 MB) una vez: conéctate a internet (mejor con WiFi) y vuelve a intentar. Mientras tanto, búscala por nombre, dueño o teléfono."));
    return Promise.resolve(IA.huella(d.foto)).catch(function (e) {
      throw err("La búsqueda por foto necesita bajar la inteligencia artificial (24 MB) una vez: conéctate a internet (mejor con WiFi) y vuelve a intentar. " + (e && e.message ? "(" + e.message + ")" : ""));
    }).then(function (h) {
      var id = azarHex(8);
      var ya = Object.keys(capturas).sort(function (a, b) { return capturas[a].hora - capturas[b].hora; });
      ya.forEach(function (k) { if (capturas[k].hora < Date.now() - 30 * 60000) delete capturas[k]; });
      while (Object.keys(capturas).length >= 60) delete capturas[Object.keys(capturas)[0]];
      capturas[id] = { foto: d.foto, huella: h, hora: Date.now() };
      return huellasDeOps().then(function () {
        var st = estadoActual(), mejor = {};
        function comparar(mascota, v, foto) {
          if (!v || v.length !== h.length) return;
          var s = 0; for (var i = 0; i < h.length; i++) s += h[i] * v[i];
          var k = String(st.real(mascota));
          if (!mejor[k] || s > mejor[k].c) mejor[k] = { c: s, foto: foto };
        }
        var tm = ITEMS.foto || {};
        Object.keys(tm).forEach(function (k) {
          var f = tm[k];
          if (!huellasCache[k]) { try { huellasCache[k] = IA.decodificar(f); } catch (e) { huellasCache[k] = null; } }
          comparar(f.mascota, huellasCache[k], Number(k));
        });
        Object.keys(st.fotosOp).forEach(function (fid) {
          var x = st.fotosOp[fid];
          comparar(x.mascota, huellasOp[x.ref], Number(fid));
        });
        var esp = d.especie === "Perro" || d.especie === "Gato" || d.especie === "Otro" ? d.especie : null;
        var lista = [];
        Object.keys(mejor).sort(function (a, b) { return mejor[b].c - mejor[a].c; }).forEach(function (k) {
          if (lista.length >= 5) return;
          var m = st.get("mascota", k);
          if (!m || !activa(m)) return;
          if (esp && m.especie !== esp) return;
          lista.push(tarjeta(st, m, Math.round(IA.porcentaje ? IA.porcentaje(mejor[k].c) : Math.max(0, Math.min(1, (mejor[k].c - 0.4) / 0.5)) * 100), mejor[k].foto));
        });
        return { captura: id, pc: false, motor: "IA en el celular", mascotas: lista };
      });
    });
  }
  /** Las fotos de mascotas nuevas o guardadas que vienen de OTROS celulares (aún sin el PC): se les saca la huella una vez. */
  function huellasDeOps() {
    var IA = G.IaCel, st = estadoActual(), faltan = [];
    Object.keys(st.fotosOp).forEach(function (fid) { var x = st.fotosOp[fid]; if (x.ref && !huellasOp[x.ref] && fotoValida(x.foto)) faltan.push(x); });
    return faltan.slice(0, 10).reduce(function (p, x) {
      return p.then(function () { return Promise.resolve(IA.huella(x.foto)).then(function (h) { huellasOp[x.ref] = h; }, function () {}); });
    }, Promise.resolve());
  }

  // ===================== IMÁGENES Y ESTADO =====================
  function img(fotoId) {
    if (!fotoId) return null;
    try { return urlFoto(estadoActual(), fotoId); } catch (e) { return null; }
  }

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
    M.ops.forEach(function (o) {   // (por si acaso: un error del PC de una op de aquí que todavía no se copió)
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
    // lo que hizo OTRA persona en este celular y no se ha mandado (se manda cuando ella vuelva a entrar aquí con señal)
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
    M.ops.forEach(function (o) {   // (por si acaso: una op aplicada con aviso que todavía no se copió)
      if (o.estado === "aplicada" && M.misRefs[o.ref] && !M.vistos[o.ref] && avisosDe(o).length && !avisos.some(function (x) { return x.ref === o.ref; }))
        avisos.push({ ruta: o.ruta, avisos: avisosDe(o), hecho: o.hecho, ref: o.ref, que: queEs(o) });
    });
    var conSenal = enLinea && (typeof G.navigator === "undefined" || G.navigator.onLine !== false);
    var desf = n0(M.desfase);
    return {
      sinEnviar: mios, deOtros: deOtros, enCamino: enviadas.length, errores: errores, avisos: avisos,
      pcVisto: M.pc && M.pc.visto ? M.pc.visto : null, ultimaSync: M.ultima, enLinea: conSenal,
      sesion: SES ? { id: SES.id, nombre: SES.nombre, local: !!SES.local, vencida: !!SES.vencida } : null,
      negocio: CFG.negocio, ultimoError: ultimoError, errorGuardar: errorGuardar,
      relojMal: Math.abs(desf) > 5 * 60000 ? "La fecha y hora del celular están mal (" + (desf > 0 ? "atrasadas " : "adelantadas ") + tiempoTexto(Math.abs(desf)) + "). Revisa la hora del teléfono: lo que registres se guarda con la hora de la nube." : ""
    };
  }
  function tiempoTexto(ms) { var m = Math.round(ms / 60000); if (m < 60) return m + " min"; var h = Math.round(m / 60); if (h < 48) return h + " h"; return Math.round(h / 24) + " días"; }
  var NOMBRES = { "/api/turno/paso": "Paso de turno", "/api/turno/devolver": "Deshacer paso", "/api/turno/avisado": "Aviso por WhatsApp", "/api/turno/nuevo": "Turno nuevo",
    "/api/atencion": "Atención", "/api/mascota/nueva": "Mascota nueva", "/api/foto/guardar": "Foto", "/api/caja/abrir": "Abrir caja", "/api/caja/movimiento": "Entrada/salida de caja",
    "/api/caja/cerrar": "Cerrar caja", "/api/cobrar": "Cobro", "/api/venta/anular": "Anular venta", "/api/abono": "Abono", "/api/gasto": "Gasto",
    "/api/tr/anular": "Anular",
    "/api/adm/servicio/editar": "Cambio de servicio", "/api/adm/servicio/mover": "Orden de servicios", "/api/adm/servicio/nuevo": "Servicio nuevo",
    "/api/adm/usuario/editar": "Cambio de usuario", "/api/adm/usuario/nuevo": "Usuario nuevo",
    "/api/car/anular-abono": "Anular abono", "/api/car/cupo": "Cupo", "/api/car/saldo": "Ajuste de saldo",
    "/api/com/compra/anular": "Anular compra", "/api/com/compra/nueva": "Compra", "/api/com/pagar": "Pago a proveedor", "/api/com/pago/anular": "Anular pago",
    "/api/com/producto/nuevo": "Producto nuevo", "/api/com/proveedor/guardar": "Proveedor",
    "/api/gi/gasto": "Gasto", "/api/gi/gasto/anular": "Anular gasto",
    "/api/inv/conteo": "Conteo de inventario", "/api/inv/editar": "Cambio de producto", "/api/inv/merma": "Merma", "/api/inv/nuevo": "Producto nuevo",
    "/api/mas/atencion": "Atención", "/api/mas/atencion/anular": "Anular atención", "/api/mas/dueno/guardar": "Dueño", "/api/mas/foto/principal": "Foto principal",
    "/api/mas/foto/quitar": "Quitar foto", "/api/mas/foto/subir": "Foto", "/api/mas/mascota/cambiar-dueno": "Cambio de dueño", "/api/mas/mascota/guardar": "Mascota",
    "/api/mas/precios/guardar": "Precios especiales",
    "/api/tur/cancelar": "Cancelar turno", "/api/tur/devolver": "Deshacer paso", "/api/tur/editar": "Corregir turno", "/api/tur/novino": "No vino",
    "/api/tur/nuevo": "Dar turno", "/api/tur/paso": "Paso de turno", "/api/tur/reprogramar": "Cambiar la hora del turno",
    "/api/vc/caja/anular": "Anular movimiento de caja" };   // las secciones agregan los suyos con MotorNube.extender (x.NOMBRES)
  function queEs(o) {
    var d = o.datos || {}, t = NOMBRES[o.ruta] || o.ruta;
    if (o.ruta === "/api/mascota/nueva") t += ": " + (d.nombre || "");
    else if (/^\/api\/(abono|gasto|gi\/gasto|com\/pagar)$/.test(o.ruta)) t += " " + plata(leerPlata(d.monto));
    else if (d.nombre && /(guardar|nuevo)$/.test(o.ruta)) t += ": " + d.nombre;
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
    img: img,
    estado: estado,
    empresa: function () { return empresa(); },
    /** Las secciones (Web/cel-*.js) agregan sus rutas: fn({LECTURAS, EFECTOS, NUEVOS, h}) — LECTURAS[ruta](st, d, u) → respuesta;
        EFECTOS[ruta](st, d, c{u, hecho, ref, op}) → respuesta (y cambia st con st.mut/poner); NUEVOS[ruta] = ["clave", …]. */
    extender: function (fn) {
      fn({ LECTURAS: LECTURAS, EFECTOS: EFECTOS, NUEVOS: NUEVOS, NOMBRES: NOMBRES, h: {
        err: err, clon: clon, sinTildes: sinTildes, digitos: digitos, n0: n0, plata: plata, leerPlata: leerPlata, leerCantidad: leerCantidad,
        cantTexto: cantTexto, diaDe: diaDe, iso: iso, fecha: fecha, diaTexto: diaTexto, ddMM: ddMM, ddMMyyyy: ddMMyyyy, ddMMyy: ddMMyy, hhmm: hhmm,
        hmmtt: hmmtt, tiempo: tiempo, idNuevo: idNuevo, nombreEstado: nombreEstado, esAbierto: esAbierto, medioTexto: medioTexto, sumar: sumar,
        primerNombre: primerNombre, numeroWa: numeroWa, tarjeta: tarjeta, urlFoto: urlFoto, fotoValida: fotoValida, estadoActual: estadoActual,
        exigirAnular: exigirAnular, exigirCajaPropia: exigirCajaPropia } });
      EST = null;
    },
    onCambio: function (fn) { oyentes.push(fn); return function () { oyentes = oyentes.filter(function (x) { return x !== fn; }); }; },
    sincronizar: sincronizar,
    descartarError: function (ref) { M.vistos[ref] = 1; M.errores = M.errores.filter(function (x) { return x.ref !== ref; });
      M.avisos = (M.avisos || []).filter(function (x) { return x.ref !== ref; }); guardarMetaSuave(); avisar(); },
    descartarAviso: function (ref) { return MotorNube.descartarError(ref); },
    sesion: function () { return SES ? { id: SES.id, nombre: SES.nombre, rol: SES.rol, esAdmin: !!SES.esAdmin, local: !!SES.local } : null; },
    _interno: {
      plata: plata, leerPlata: leerPlata, leerCantidad: leerCantidad, fecha: fecha, iso: iso, tiempo: tiempo, sinTildes: sinTildes,
      derivar: derivar, EFECTOS: EFECTOS, LECTURAS: LECTURAS, reemplazar: reemplazar, idFotoDeOp: idFotoDeOp,
      meta: function () { return M; }, items: function () { return ITEMS; }, almacen: ALM, ls: function () { return LS; }, fotoValida: fotoValida
    }
  };
  G.MotorNube = MotorNube;
  if (typeof module !== "undefined" && module.exports) module.exports = MotorNube;
})(typeof window !== "undefined" ? window : globalThis);
