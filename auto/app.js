/* AutoFácil en el celular · EL CASCO: entrar, la barra de abajo, las hojas, Hoy, el estado de lo que va en camino y Más. */
(function () {
  "use strict";
  var M = window.Motor, N = window.LaNube;
  var A = window.App = { v: null, dia: null, pantalla: "hoy", arg: null, pantallas: {}, acciones: {}, escribe: {}, pies: {} };
  var $ = A.$ = function (id) { return document.getElementById(id); };
  var esc = A.esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  A.hoy = function () { return M.diaDe(M.horaLocal(new Date())); };
  A.mover = function (f, n) { var d = new Date(f + "T12:00:00"); d.setDate(d.getDate() + n); return M.diaDe(M.horaLocal(d)); };
  var DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  A.fecha = function (s) { if (!s) return ""; s = s.slice(0, 10); var h = A.hoy(); if (s === h) return "Hoy"; if (s === A.mover(h, -1)) return "Ayer"; var d = new Date(s + "T12:00:00"); return DIAS[d.getDay()] + " " + d.getDate() + " " + MESES[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); };
  A.hora = function (f) { var h = +String(f).slice(11, 13), m = String(f).slice(14, 16); return (h % 12 || 12) + ":" + m + (h < 12 ? " am" : " pm"); };
  A.hace = function (t) { var m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? "hace un momento" : m < 60 ? "hace " + m + " min" : m < 1440 ? "hace " + Math.round(m / 60) + " h" : "hace " + Math.round(m / 1440) + (m < 2160 ? " día" : " días"); };

  // ===================== QUIÉN ES =====================
  A.yo = function () { return (N.datos && N.datos.yo) || { dueno: false, todo: false, permisos: [], nombre: "" }; };
  A.dueno = function () { return !!A.yo().dueno; };
  A.puede = function () { var y = A.yo(); return y.todo || Array.prototype.some.call(arguments, function (p) { return (y.permisos || []).indexOf(p) >= 0; }); };

  // ===================== HOJAS (se cierran con ✕, tocando afuera o con "atrás") =====================
  var hojas = [];
  A.hoja = function (titulo, cuerpo, pie, alCerrar) {
    var v = document.createElement("div"); v.className = "velo"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", titulo);
    v.innerHTML = '<div class="hoja"><div class="cab"><h2>' + titulo + '</h2><button data-a="cerrar" aria-label="Cerrar">✕</button></div><div class="cu">' + cuerpo + '</div><div class="pie">' + (pie || "") + "</div></div>";
    v.addEventListener("click", function (e) { if (e.target === v) A.cerrar(); });
    $("hojas").appendChild(v); hojas.push({ el: v, alCerrar: alCerrar }); document.body.style.overflow = "hidden";
    return v;
  };
  A.cambiarHoja = function (v, cuerpo, pie) { var cu = v.querySelector(".cu"), y = cu.scrollTop; cu.innerHTML = cuerpo; if (pie != null) v.querySelector(".pie").innerHTML = pie; cu.scrollTop = y; };
  A.cerrar = function () { var h = hojas.pop(); if (!h) return false; h.el.remove(); if (!hojas.length) document.body.style.overflow = ""; if (h.alCerrar) h.alCerrar(); return true; };
  A.cerrarTodo = function () { while (hojas.length) A.cerrar(); };
  A.acciones.cerrar = function () { A.cerrar(); };
  A.capa = function (el) { $("hojas").appendChild(el); hojas.push({ el: el }); document.body.style.overflow = "hidden"; };

  var reloj = null;
  A.aviso = function (t, mal) { $("tostada").innerHTML = "<div" + (mal ? ' class="mal"' : "") + ">" + esc(t) + "</div>"; clearTimeout(reloj); reloj = setTimeout(function () { $("tostada").innerHTML = ""; }, mal ? 6000 : 3200); };
  /** ¿Seguro? con palabras claras en el botón. */
  A.preguntar = function (titulo, texto, boton, si, clase) {
    var h = A.hoja(esc(titulo), '<p style="font-size:17px">' + texto + "</p>", '<button class="btn ' + (clase || "pri") + '" id="pSi">' + esc(boton) + '</button><button class="btn" data-a="cerrar">No, volver</button>');
    h.querySelector("#pSi").onclick = function () { A.cerrar(); si(); };
  };
  A.preguntarMotivo = function (titulo, texto, opciones, boton, si) {
    var h = A.hoja(esc(titulo), '<p>' + texto + '</p><div class="chips baja">' + opciones.map(function (o) { return '<button class="chip" data-m="' + esc(o) + '">' + esc(o) + "</button>"; }).join("") + '</div><label class="c">O escribe por qué<input id="mTxt" maxlength="120"></label>', '<button class="btn roj" id="mSi">' + esc(boton) + "</button>");
    Array.prototype.forEach.call(h.querySelectorAll("[data-m]"), function (b) { b.onclick = function () { h.querySelector("#mTxt").value = b.getAttribute("data-m"); Array.prototype.forEach.call(h.querySelectorAll("[data-m]"), function (x) { x.classList.toggle("on", x === b); }); }; });
    h.querySelector("#mSi").onclick = function () { var t = h.querySelector("#mTxt").value.trim(); if (!t) return A.aviso("Toca un motivo o escríbelo", true); A.cerrar(); si(t); };
  };

  // ===================== NAVEGAR =====================
  var atras = [];
  A.ir = function (p, arg, sinHistoria) {
    A.cerrarTodo();
    if (!sinHistoria && (p !== A.pantalla || arg !== A.arg)) atras.push([A.pantalla, A.arg]);
    if (A.enNav(p)) atras = p === "hoy" ? [] : [["hoy", null]];
    A.pantalla = p; A.arg = arg == null ? null : arg; A.pintar(); window.scrollTo(0, 0);
  };
  A.enNav = function (p) { return ["hoy", "catalogo", "vender", "cartera", "mas"].indexOf(p) >= 0; };
  A.volver = function () { var x = atras.pop(); if (!x) x = ["hoy", null]; A.cerrarTodo(); A.pantalla = x[0]; A.arg = x[1]; A.pintar(); window.scrollTo(0, 0); };
  A.acciones.ir = function (x) { A.ir(x); };
  A.acciones.volver = function () { A.volver(); };
  // "Atrás" del celular: cierra la hoja, vuelve de pantalla y solo sale de la app desde Hoy.
  function guardia() { history.pushState({ af: 1 }, ""); }
  window.addEventListener("popstate", function () {
    var t = document.querySelector(".tqc-cfgvelo") || document.querySelector(".tqc-velo"), b = t && t.querySelector("#tqcListo, #tqcCerrar");   // el tiquete va encima de todo
    if (b) { b.click(); guardia(); return; }
    if (A.cerrar()) guardia(); else if (A.pantalla !== "hoy" && !$("app").classList.contains("oculto")) { A.volver(); guardia(); }
  });

  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-a]") : null; if (!b || b.disabled) return;
    var f = A.acciones[b.getAttribute("data-a")]; if (f) f(b.getAttribute("data-x"), b, e);
  });
  // Casillas: data-plata pone los puntos de mil mientras se escribe; data-e avisa cada letra.
  document.addEventListener("input", function (e) {
    var i = e.target;
    if (i.hasAttribute("data-plata")) {
      var antes = i.value, cur = i.selectionStart, der = antes.slice(cur).replace(/\D/g, "").length, n = M.ponerMiles(antes.replace(/\./g, function (p, pos) { return pos === antes.length - 1 && e.data === "." && antes.indexOf(",") < 0 ? "," : ""; }));
      if (n !== antes) { i.value = n; var pos = n.length, c = 0; while (pos > 0 && c < der) { pos--; if (/\d/.test(n[pos])) c++; } try { i.setSelectionRange(pos, pos); } catch (x) { } }
    }
    var f = A.escribe[i.getAttribute("data-e")]; if (f) f(i.value, i, i.getAttribute("data-x"));
  });
  document.addEventListener("focusin", function (e) { if (e.target.matches && e.target.matches("input[data-plata], input[data-num]")) setTimeout(function () { try { e.target.select(); } catch (x) { } }, 30); });
  A.casillaPlata = function (id, valor, extra) { return '<input id="' + id + '" data-plata inputmode="decimal" autocomplete="off" placeholder="$ 0" value="' + (valor ? M.ponerMiles(String(M.r2(valor)).replace(".", ",")) : "") + '" ' + (extra || "") + ">"; };
  A.valor = function (id) { var i = $(id); return i ? M.leerPlata(i.value) : 0; };

  // ===================== PINTAR =====================
  A.recalcular = function () { A.v = M.vista(N.partes(), N.ops()); };
  A.listo = function () { return !!(N.datos && N.datos.partes.catalogo); };
  var NAV = [["hoy", "🏠", "Hoy"], ["catalogo", "🛞", "Catálogo"], ["vender", "＋", "VENDER"], ["cartera", "📒", "Cartera"], ["mas", "☰", "Más"]];
  A.TITULOS = { hoy: "", catalogo: "Catálogo", vender: "Vender", cartera: "Quién me debe", mas: "Más" };

  A.pintar = function (soloDatos) {
    if (!A.dia) A.dia = A.hoy();
    if (soloDatos) {     // llegaron datos: no se mueve nada debajo de los dedos
      pintarCab(); pintarNav();
      var f = document.activeElement;
      if (f && /INPUT|SELECT|TEXTAREA/.test(f.tagName) && $("main").contains(f)) { A.porPintar = true; return; }
    }
    A.porPintar = false;
    var P = A.listo() ? A.pantallas[A.pantalla] : (["mas", "resumen", "accesos"].indexOf(A.pantalla) >= 0 ? A.pantallas[A.pantalla] : esperando), y = window.scrollY;
    pintarCab(); pintarNav();
    var lado = soloDatos ? Array.prototype.map.call(document.querySelectorAll("#main .chips"), function (c) { return c.scrollLeft; }) : [];
    $("main").innerHTML = P ? P(A.arg) : "";
    if (lado.some(Boolean)) document.querySelectorAll("#main .chips").forEach(function (c, i) { c.scrollLeft = lado[i] || 0; });
    $("pieFijo").innerHTML = A.listo() && A.pies[A.pantalla] ? A.pies[A.pantalla]() : "";
    if (soloDatos) window.scrollTo(0, y);
  };
  setInterval(function () { if (A.porPintar) A.pintar(true); }, 1500);

  function pintarCab() {
    var raiz = A.enNav(A.pantalla), t = A.TITULOS[A.pantalla]; if (typeof t === "function") t = t(A.arg);
    $("cab").innerHTML = (raiz ? "" : '<button class="volver" data-a="volver" aria-label="Volver">‹</button>') + "<h1>" + esc(t || (N.datos && N.datos.partes.config && N.datos.partes.config.d.negocio) || N.nombre || "AutoFácil") + "</h1>" + pastilla();
  }
  function pintarNav() {
    var deV = A.venta && A.venta.lineas.length, l = NAV.filter(function (n) { return n[0] === "vender" ? A.puede("venta") : n[0] === "cartera" ? A.puede("ver_cartera", "abono") : true; });
    $("nav").innerHTML = l.map(function (n) { return '<button data-a="nav" data-x="' + n[0] + '" class="' + (A.pantalla === n[0] ? "on" : "") + (n[0] === "vender" ? " grande" : "") + '"><i>' + n[1] + "</i>" + n[2] + (n[0] === "vender" && deV ? '<span class="globo">' + deV + "</span>" : "") + "</button>"; }).join("");
  }
  A.acciones.nav = function (x) { if (x === "vender" && A.pantalla !== "vender" && A.venta) A.venta.paso = 1; A.ir(x); };

  // ===================== EN QUÉ VA TODO =====================
  function estado() {
    var o = N.ops(), pend = o.filter(function (x) { return x.estado === "pendiente"; }).length, aqui = N.sinMandar(), err = N.errores().length + N.avisos().length;
    var pc = N.datos && N.datos.pc, viejo = !pc || Date.now() - (N.datos.desfase || 0) - new Date(pc.visto).getTime() > 3 * 60000;
    return { pend: pend, aqui: aqui, err: err, pc: pc, pcApagado: viejo, visto: pc ? new Date(pc.visto).getTime() + (N.datos.desfase || 0) : 0 };
  }
  function pastilla() {
    if (!N.datos) return "";
    var e = estado(), c = "", t = "✓ Al día";
    if (e.err) { t = "⚠️ " + e.err + " por revisar"; c = " mal"; }
    else if (N.error && N.error.sinSesion) { t = "🔑 Entrar"; c = " mal"; }
    else if (N.senal && N.error) { t = "⚠️ No se está mandando"; c = " mal"; }
    else if (!N.senal) { t = "📶 Sin señal" + (e.aqui ? " · " + e.aqui : ""); c = " espera"; }
    else if (e.pend) { t = "⏳ " + e.pend + " en camino"; c = " espera"; }
    else if (e.pcApagado) t = "💤 PC apagado";
    return '<button class="estado' + c + '" data-a="estado">' + t + "</button>";
  }
  var NOMBRES = { venta: "🧾 Venta", anular_venta: "🚫 Anular venta", abono: "💰 Abono", anular_abono: "🚫 Anular abono", caja: "💸 Caja", anular_caja: "🚫 Anular movimiento", compra: "📥 Compra", anular_compra: "🚫 Anular compra", pago: "🚚 Pago a proveedor", anular_pago: "🚫 Anular pago", cliente: "👤 Cliente", saldo: "✏️ Ajuste de cuenta", proveedor: "🏭 Proveedor", producto: "🛞 Producto", conteo: "📦 Conteo", foto: "📷 Foto", cierre: "🧮 Cierre de caja" };
  function deQue(o) {
    var d = o.datos || {}, v = A.v, n = NOMBRES[o.tipo] || o.tipo, x = "";
    if (o.tipo === "venta") x = M.plata(M.total(d.lineas || [])) + (d.cliente_id && M.cliente(v, d.cliente_id) ? " · " + M.cliente(v, d.cliente_id).n : "");
    else if (o.tipo === "abono" || o.tipo === "saldo") x = (M.cliente(v, d.cliente_id) || { n: "" }).n + (d.monto ? " · " + M.plata(d.monto) : "");
    else if (o.tipo === "pago" || o.tipo === "compra") x = (M.proveedor(v, d.proveedor_id) || { n: "" }).n + (d.monto ? " · " + M.plata(d.monto) : "");
    else if (o.tipo === "caja") { n = d.categoria === "Entrada" ? "💵 Entrada" : d.categoria === "Retiro" ? "👛 Retiro" : "💸 Gasto"; x = d.concepto + " · " + M.plata(d.monto); }
    else if (d.nombre) x = d.nombre; else if (d.producto_id && M.producto(v, d.producto_id)) x = M.producto(v, d.producto_id).d;
    return [n, x];
  }
  A.acciones.estado = function () {
    if (N.error && N.error.sinSesion && !estado().err) return pedirEntrar("Vuelve a entrar para seguir mandando lo tuyo: no se ha perdido nada.");
    var e = estado(), malo = N.senal && N.error, h = malo ? '<div class="aviso mal"><b>No se está mandando:</b> ' + esc(N.error.message) + "<br>Lo que registres queda guardado en este celular, pero no llega al negocio hasta que se arregle.</div>" : "", errs = N.errores(), pend = N.ops().filter(function (o) { return o.estado === "pendiente"; });
    errs.forEach(function (o) {
      var q = deQue(o); h += '<div class="aviso mal"><b>No se pudo: ' + q[0] + "</b> " + esc(q[1]) + "<br>" + esc(o.error || "") + '<div class="btns">' + (o.tipo === "venta" ? '<button class="btn" data-a="rehacerVenta" data-x="' + o.ref + '">✏️ Rehacerla</button>' : "") + '<button class="btn' + (o.tipo === "venta" ? "" : " todo") + '" data-a="olvidar" data-x="' + o.ref + '">Entendido</button></div></div>';
    });
    var avs = N.avisos();
    avs.forEach(function (o) { var q = deQue(o); h += '<div class="aviso"><b>Quedó, pero mira esto: ' + q[0] + "</b> " + esc(q[1]) + "<br>" + esc(o.resultado.aviso) + '<div class="btns"><button class="btn todo" data-a="olvidar" data-x="' + o.ref + '">Entendido</button></div></div>'; });
    h += '<div class="card" style="padding:4px 0">' +
      paso(true, "Este celular", N.senal ? "con señal" : "SIN señal: sigue trabajando, todo queda guardado aquí" + (e.aqui ? " (" + e.aqui + ")" : "")) +
      paso(N.senal && !malo, "La nube", malo ? "respondió que no: mira el aviso de arriba" : N.senal ? "recibe todo al instante" : "se manda solo cuando vuelva la señal") +
      paso(!e.pcApagado, "El computador del negocio", !e.pc ? "todavía no se ha conectado" : e.pcApagado ? "apagado o sin internet (se vio " + A.hace(e.visto) + "). Registra solo lo tuyo cuando lo prendan" : "prendido y registrando") + "</div>";
    if (pend.length) {
      h += '<h2 class="t"><span>⏳ En camino al computador (' + pend.length + ")</span></h2>";
      pend.slice().reverse().slice(0, 60).forEach(function (o) { var q = deQue(o); h += '<div class="fila"><span>' + q[0] + "<small>" + esc(q[1]) + " · " + A.fecha(M.horaLocal(o.hecho)) + " " + A.hora(M.horaLocal(o.hecho)) + (o.mio === false ? " · " + esc(o.quien) : "") + "</small></span><b class=\"chico\">" + (o.enCola ? "📶 aquí" : "☁️ en la nube") + "</b></div>"; });
      h += '<p class="gris chico">Todo esto <b>ya cuenta</b> en tus números de aquí. No tienes que volver a hacerlo.</p>';
    } else if (!errs.length && !avs.length) h += '<div class="aviso bien">✓ No hay nada pendiente: todo quedó en el computador.</div>';
    A.hoja("¿Cómo va todo?", h, '<button class="btn" data-a="refrescar">🔄 Revisar otra vez</button>');
  };
  function paso(ok, t, s) { return '<div class="fila"><span><b>' + (ok ? "🟢 " : "🟠 ") + t + "</b><small>" + esc(s) + "</small></span></div>"; }
  A.acciones.refrescar = function () { A.cerrar(); A.aviso("Revisando…"); N.sincronizar().then(function () { A.acciones.estado(); }); };
  A.acciones.olvidar = function (ref) { N.olvidarError(ref); A.cerrar(); if (N.errores().length + N.avisos().length) A.acciones.estado(); };

  /** Guarda en el celular y sigue: la señal y el computador no importan. Devuelve la referencia. */
  A.registrar = function (tipo, datos, dicho) {
    return N.registrar(tipo, datos).then(function (ref) { if (dicho) A.aviso("✓ " + dicho); return ref; }, function (e) { A.aviso(e.message, true); throw e; });
  };

  // ===================== HOY =====================
  function esperando() {
    if (N.datos && N.datos.leido) return '<div class="vacio"><b>💻</b>El computador del negocio todavía no ha mandado los datos.<br><br>En AutoFácil del computador (versión 0.3.0 o más nueva): <b style="font-size:16px;margin:6px 0">⚙️ Configuración → La app del celular</b> y prende las dos casillas.</div>' + (A.dueno() ? '<button class="btn" data-a="ir" data-x="resumen">📈 Ver el resumen</button>' : "");
    return '<div class="vacio"><b>⏳</b>' + (N.senal ? "Trayendo tu negocio…" : "Sin señal. La primera vez se necesita internet; después abre sin él.") + "</div>";
  }
  A.navDias = function () {
    return '<div class="dias"><button data-a="dia" data-x="-1" aria-label="Día anterior">◀</button><div class="d">' + A.fecha(A.dia) + '</div><button data-a="dia" data-x="1" aria-label="Día siguiente"' + (A.dia >= A.hoy() ? " disabled style=\"opacity:.3\"" : "") + ">▶</button>" + (A.dia !== A.hoy() ? '<button data-a="dia" data-x="0" style="padding:0 12px">HOY</button>' : "") + "</div>";
  };
  A.acciones.dia = function (x) {
    var n = x === "0" ? A.hoy() : A.mover(A.dia, +x); if (n > A.hoy()) return;
    if (n < A.mover(A.hoy(), -7)) { A.aviso("Aquí se ven los últimos 8 días. Para más atrás: Más → Resumen."); return; }
    A.dia = n; A.pintar();
  };

  var filtro = "todo";
  A.pantallas.hoy = function () {
    var v = A.v, d = A.dia, r = M.resumen(v, d), hoy = d === A.hoy(), h = "", movs = (v.dias[d] || { movs: [] }).movs.slice().sort(function (a, b) { return a.f < b.f ? 1 : -1; });
    var ve = A.puede("ver_trans");
    N.errores().slice(0, 1).forEach(function () { h += '<button class="aviso mal" data-a="estado" style="margin:0 0 10px">⚠️ Hay algo que el computador no pudo registrar. Toca para ver qué hacer.</button>'; });
    if (ve) {
      h += A.navDias();
      h += '<div class="vendido"><div class="e">' + (hoy ? "Vendido hoy" : "Vendido") + '</div><div class="n">' + M.plata(r.ventas) + '</div><div class="q">' + (r.n === 1 ? "1 venta" : r.n + " ventas") + (r.unidades ? " · " + M.cant(r.unidades) + (r.unidades === 1 ? " unidad" : " unidades") : "") + (A.dueno() && r.ventas ? " · te quedan " + M.corto(r.utilidad) : "") + "</div></div>";
      h += '<div class="mini"><div class="t-contado">Contado<b>' + M.corto(r.contado) + '</b></div><div class="t-credito">Fiado<b>' + M.corto(r.credito) + '</b></div><div class="t-abono">Abonos<b>' + M.corto(r.abonos) + '</b></div><div class="t-gasto">Salió<b>' + M.corto(r.salidas) + "</b></div></div>";
    }
    var at = [];
    if (A.puede("abono")) at.push(["abonar", "💰", "Abonar"]);
    if (A.puede("gasto")) at.push(["gasto", "💸", "Gasto"]);
    if (A.puede("ingreso")) at.push(["compra", "📥", "Compra"]);
    if (A.dueno()) at.push(["pagar", "🚚", "Pagar prov."]);
    if (A.puede("cierre_caja", "ver_caja") && at.length < 4) at.push(["irCaja", "🧮", "Caja"]);
    if (at.length) h += '<div class="atajos" style="grid-template-columns:repeat(' + at.length + ',1fr)">' + at.map(function (a) { return '<button class="atajo" data-a="' + a[0] + '"><i>' + a[1] + "</i>" + a[2] + "</button>"; }).join("") + "</div>";
    if (hoy && A.puede("cierre_caja") && v.dias[d] && v.dias[d].caja && !v.dias[d].caja.cierre && new Date().getHours() >= 17 && movs.length) h += '<button class="aviso info" data-a="ir" data-x="cierre">🧮 ¿Ya terminaste por hoy? Toca para cerrar la caja.</button>';
    var bajos = v.productos.filter(function (p) { return p.s != null && p.mi > 0 && p.s <= p.mi; }).length;
    if (hoy && bajos && A.puede("ver_inv")) h += '<button class="aviso" data-a="ir" data-x="bajos">📦 ' + (bajos === 1 ? "1 producto se está acabando" : bajos + " productos se están acabando") + ". Toca para ver qué pedir.</button>";
    if (ve) {
      var G = { todo: "Todo", venta: "Ventas", fiado: "Fiado", abono: "Abonos", sale: "Salidas" };
      h += '<div class="chips" style="margin-top:14px">' + Object.keys(G).map(function (k) { return '<button class="chip' + (filtro === k ? " on" : "") + '" data-a="filtro" data-x="' + k + '">' + G[k] + "</button>"; }).join("") + "</div>";
      var l = movs.filter(function (m) { return filtro === "todo" || (filtro === "venta" && m.t === "venta") || (filtro === "fiado" && m.cr > 0) || (filtro === "abono" && (m.t === "abono" || m.t === "entrada")) || (filtro === "sale" && ["gasto", "retiro", "compra", "pago"].indexOf(m.t) >= 0); });
      h += l.length ? l.map(A.filaMov).join("") : '<div class="vacio"><b>🌤️</b>' + (movs.length ? "Nada de esto " + (hoy ? "hoy" : "ese día") + "." : hoy ? "Todavía no hay nada hoy.<br>Toca <b style=\"display:inline;font-size:inherit\">＋ VENDER</b> para empezar." : "No hubo movimiento ese día.") + "</div>";
    }
    return h;
  };
  A.acciones.filtro = function (x) { filtro = x; A.pintar(); };
  A.acciones.irCaja = function () { A.ir("caja"); };

  // ===================== UN MOVIMIENTO =====================
  function resumenLineas(ln) { return (ln || []).map(function (l) { return (l[2] !== 1 ? M.cant(l[2]) + " × " : "") + l[1]; }).join(", "); }
  function mediosTxt(m) { return (m.pg || []).map(function (p) { return p[0] === M.CREDITO ? "fiado" : p[0]; }).join(" + "); }
  A.tipoMov = function (m) {
    if (m.t === "venta") return m.cr > 0 ? ["credito", "📒", "Venta fiada"] : ["contado", "💵", "Venta"];
    return { abono: ["abono", "💰", "Abono"], gasto: ["gasto", "💸", "Gasto"], entrada: ["entrada", "📈", "Entrada de plata"], retiro: ["retiro", "👛", "Retiro"], compra: ["compra", "📥", "Compra"], pago: ["pago", "🚚", "Pago a proveedor"] }[m.t] || ["nulo", "•", m.t];
  };
  A.filaMov = function (m) {
    var t = A.tipoMov(m), tit, sub = [A.hora(m.f)], sale = ["gasto", "retiro", "compra", "pago"].indexOf(m.t) >= 0;
    if (m.t === "venta") { tit = m.cli && m.cli !== "CONSUMIDOR FINAL" ? m.cli : resumenLineas(m.ln); if (tit === m.cli) sub.push(resumenLineas(m.ln)); if (m.pl) sub.push("🚗 " + m.pl); sub.push(mediosTxt(m)); }
    else if (m.t === "abono") { tit = "Abono de " + m.cli; sub.push(m.me); if (m.de) sub.push(m.de); }
    else if (m.t === "compra") { tit = "Compra a " + (m.pr || "?"); sub.push(m.fo === "Credito" ? "a crédito" : m.fo === "Caja" ? "de la caja (" + m.me + ")" : "pagada por fuera"); sub.push(resumenLineas(m.ln)); }
    else if (m.t === "pago") { tit = "Pago a " + m.pr; sub.push(m.me === M.FUERA ? "por fuera de la caja" : m.me); }
    else { tit = m.de || t[2]; sub.push(t[2].toLowerCase()); sub.push(m.me); }
    return '<button class="mov t-' + (m.an ? "nulo" : t[0]) + (m.an ? " nulo" : "") + (m.pend || m.pendAn ? " pend" : "") + '" data-a="mov" data-x="' + esc(m.k) + '"><i>' + (m.an ? "🚫" : t[1]) + '</i><span class="m"><b>' + esc(tit) + "</b><small>" + esc(sub.filter(Boolean).join(" · ")) + '</small></span><span class="v">' + (sale ? "−" : "") + M.plata(m.to) + (m.an ? "<small>anulada</small>" : m.pend || m.pendAn ? "<small>⏳ en camino</small>" : "") + "</span></button>";
  };
  A.buscarMov = function (k) { var r = null; Object.keys(A.v.dias).some(function (f) { return A.v.dias[f].movs.some(function (m) { if (m.k === k || A.v.refs[k] && m.k.slice(1) === String(A.v.refs[k]) && m.t === "venta") { r = m; return true; } return false; }); }); return r; };

  A.acciones.mov = function (k) {
    var m = A.buscarMov(k); if (!m) return A.aviso("Ese movimiento es de hace más de 8 días: búscalo en el computador.");
    var t = A.tipoMov(m), h = "", b = "", f = function (a, c, s, cl) { return '<div class="fila"><span>' + a + (s ? "<small>" + s + "</small>" : "") + '</span><b class="' + (cl || "") + '">' + c + "</b></div>"; };
    h += '<div class="debe"><div class="gris">' + A.fecha(m.f) + ", " + A.hora(m.f) + (m.n ? " · N° " + esc(m.n) : "") + '</div><div class="n"' + (m.an ? ' style="text-decoration:line-through"' : "") + ">" + M.plata(m.to) + "</div></div>";
    if (m.an) h += '<div class="aviso mal">🚫 Anulado' + (m.mo ? ": " + esc(m.mo) : "") + "</div>";
    if (m.pend) h += '<div class="aviso">⏳ Ya cuenta aquí. El computador le pone su número cuando lo registre.</div>'; else if (m.pendAn) h += '<div class="aviso">⏳ El cambio va en camino al computador.</div>';
    h += '<div class="card" style="padding:0">';
    if (m.cli) h += f("Cliente", esc(m.cli)); if (m.pr) h += f("Proveedor", esc(m.pr)); if (m.pl) h += f("Placa", esc(m.pl)); if (m.fa) h += f("Factura", esc(m.fa));
    (m.ln || []).forEach(function (l) { h += f(esc(l[1]), M.plata(M.r2(l[2] * l[3]) - (m.t === "venta" ? l[4] || 0 : 0)), M.cant(l[2]) + " × " + M.plata(l[3]) + (m.t === "venta" && l[4] ? " − " + M.plata(l[4]) + " de descuento" : "")); });
    (m.pg || []).forEach(function (p) { h += f((M.ICONO[p[0]] || "") + " " + (p[0] === M.CREDITO ? "Fiado" : esc(p[0])), M.plata(p[1])); });
    if (m.t !== "venta" && m.me) h += f("Medio", m.me === M.FUERA ? "Por fuera de la caja" : esc(m.me)); if (m.t === "compra") h += f("Cómo se pagó", m.fo === "Credito" ? "A crédito" : m.fo === "Caja" ? "De la caja" : "Por fuera");
    if (m.de || m.no) h += f("Nota", '<span style="white-space:normal">' + esc(m.de || m.no) + "</span>"); if (m.q) h += f("Lo registró", esc(m.q));
    if (A.dueno() && m.t === "venta" && !m.an && A.v.util[m.k] != null) h += f("Te queda", M.plata(A.v.util[m.k]), "", A.v.util[m.k] >= 0 ? "pos" : "neg");
    h += "</div>";
    var x = ' data-x="' + esc(m.k) + '"';
    if (m.t === "venta") b += '<button class="btn wa todo" data-a="tiquete"' + x + ">🧾 Ver y mandar el tiquete</button>";
    if (!m.an) {
      if (m.t === "venta" && A.dueno()) b += '<button class="btn" data-a="corregirVenta"' + x + ">✏️ Corregir</button>";
      if (m.pend && (m.mio || A.dueno()) && !m.bajada) b += '<button class="btn roj' + (m.t === "venta" && A.dueno() ? "" : " todo") + '" data-a="quitarMov"' + x + ">🗑 Quitar</button>";
      else if (A.dueno()) b += '<button class="btn roj' + (m.t === "venta" ? "" : " todo") + '" data-a="anularMov"' + x + ">🚫 Anular</button>";
    }
    A.hoja(t[1] + " " + (m.corrige ? "Corrección de la " + esc(m.corrige) : esc(t[2])), h, b ? '<div class="btns" style="margin:0">' + b + "</div>" : "");
  };
  A.acciones.quitarMov = function (k) {
    var m = A.buscarMov(k);
    A.preguntar("¿Quitar esto?", "Todavía no ha llegado al computador: se borra como si no se hubiera hecho.", "Sí, quitarlo", function () {
      N.quitar(m.pend).then(function (r) { if (r === "ok") { A.cerrarTodo(); A.aviso("✓ Quitado"); } else if (r === "ya") { A.aviso("El computador ya lo tiene: ahora se anula normal."); N.sincronizar(); A.cerrarTodo(); } else A.aviso(r, true); },
        function (e) { A.aviso(e.sinSenal ? "Esto ya había salido hacia la nube: para quitarlo se necesita señal." : e.message, true); });
    }, "roj");
  };
  A.acciones.anularMov = function (k) {
    var m = A.buscarMov(k), t = { venta: ["anular_venta", "venta_id", "La mercancía vuelve a la bodega y la plata sale de la caja" + (m.cr ? " (y se le quita la deuda al cliente)" : "") + "."], abono: ["anular_abono", "movimiento_id", "Le vuelve a quedar la deuda al cliente."], compra: ["anular_compra", "compra_id", "La mercancía sale de la bodega y se le quita la deuda al proveedor."], pago: ["anular_pago", "pago_id", "Le vuelves a deber esa plata al proveedor."] }[m.t] || ["anular_caja", "movimiento_id", "Se quita de la caja de ese día."];
    A.preguntarMotivo("¿Por qué se anula?", t[2], m.t === "venta" ? ["Se devolvió", "Me equivoqué", "Quedó repetida", "No pagó"] : ["Me equivoqué", "Quedó repetido", "No fue"], "🚫 Anular " + M.plata(m.to), function (mo) {
      var d = { motivo: mo }; d[t[1]] = m.id; A.cerrarTodo(); A.registrar(t[0], d, "Anulado").catch(function () { });
    });
  };

  // ===================== MÁS =====================
  A.pantallas.mas = function () {
    var l = [];
    if (A.puede("ver_caja", "cierre_caja")) l.push(["ir", "caja", "🧮", "Caja y cierre"]);
    if (A.puede("ingreso")) l.push(["compra", "", "📥", "Compra nueva"]);
    if (A.puede("ver_prov")) l.push(["ir", "proveedores", "🚚", "Proveedores"]);
    if (A.puede("ver_inv")) l.push(["ir", "bajos", "📦", "Qué pedir"]);
    if (A.puede("producto")) l.push(["ir", "contar", "🔢", "Contar bodega"]);
    if (A.puede("ver_cartera", "cliente")) l.push(["ir", "clientes", "👥", "Clientes"]);
    if (A.dueno()) { l.push(["ir", "resumen", "📈", "Resumen"]); l.push(["ir", "accesos", "🔐", "Mi gente"]); }
    if (!A.listo()) l = l.filter(function (x) { return x[1] === "resumen" || x[1] === "accesos"; });
    l.push(["impresora", "", "🖨️", "Impresora"]); l.push(["ayuda", "", "❓", "¿Cómo se usa?"]);
    var h = '<div class="menu">' + l.map(function (x) { return '<button data-a="' + x[0] + '" data-x="' + x[1] + '"><i>' + x[2] + "</i>" + x[3] + "</button>"; }).join("") + "</div>";
    if (pideInstalar) h += '<button class="aviso info" data-a="instalar">📲 Pon AutoFácil en la pantalla de inicio: abre como una app, hasta sin señal.</button>';
    else if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) h += '<div class="aviso info">📲 En iPhone: toca Compartir y luego "Agregar a inicio" para tenerla como app.</div>';
    h += '<div class="card"><div class="fila"><span><b>' + esc(A.yo().nombre || "") + "</b><small>" + esc((N.sesion() || {}).correo || "") + " · " + (A.dueno() ? "Dueño" : "Acceso de empleado") + "</small></span></div>" +
      (A.negocios && A.negocios.length > 1 ? '<label class="c">Negocio<select id="cNeg">' + A.negocios.map(function (n) { return '<option value="' + esc(n.id) + '"' + (n.id === N.negocio ? " selected" : "") + ">" + esc(n.nombre) + "</option>"; }).join("") + "</select></label>" : "") +
      '<button class="btn" data-a="salir" style="margin-top:12px">Salir de esta cuenta</button></div>';
    return h;
  };
  document.addEventListener("change", function (e) { if (e.target.id === "cNeg") { var n = A.negocios.filter(function (x) { return x.id === e.target.value; })[0]; if (n) usar(n); } });
  A.acciones.impresora = function () { window.TiqueteCel.impresora(); };
  A.acciones.salir = function () {
    var n = N.sinMandar();
    A.preguntar("¿Salir?", n ? "Tienes <b>" + n + "</b> cosa(s) guardadas aquí que todavía no se han mandado. Se mandan cuando vuelvas a entrar con esta misma cuenta en este celular." : "Para volver a entrar necesitas tu correo y tu contraseña.", "Salir", function () { N.salir().then(function () { location.reload(); }); }, "roj");
  };
  A.acciones.ayuda = function () {
    var p = [["＋", "Para vender", "Toca VENDER, toca lo que lleva y toca Cobrar. El vuelto sale solo y el tiquete se manda por WhatsApp."], ["🛞", "Para encontrar una llanta", "Escribe la medida pegada (1856515) o toca el rin y luego la medida."], ["📒", "Para cobrar lo fiado", "En Cartera salen primero los que llevan más días. Toca uno: abonar o recordarle por WhatsApp."], ["🙋", "Para mostrarle al cliente", "En Catálogo toca el producto y \"Mostrar al cliente\": foto grande y precio, sin costos."], ["📶", "Sin señal o con el PC apagado", "Trabaja igual. Todo queda guardado y se manda solo. Arriba a la derecha dice cómo va."], ["✏️", "Si te equivocas", "En Hoy toca el movimiento: lo puedes quitar, corregir o anular."]];
    A.hoja("Así de fácil", p.map(function (x) { return '<div class="linea"><span style="font-size:28px;width:40px;text-align:center">' + x[0] + '</span><span class="m"><b>' + x[1] + "</b><small>" + x[2] + "</small></span></div>"; }).join(""), '<button class="btn pri" data-a="cerrar">¡Listo, a trabajar!</button>');
  };
  var pideInstalar = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); pideInstalar = e; if (A.pantalla === "mas" && N.datos) A.pintar(true); });
  A.acciones.instalar = function () { if (pideInstalar) { pideInstalar.prompt(); pideInstalar = null; A.pintar(); } };

  // ===================== ARRANCAR =====================
  function pedirEntrar(m) { $("app").classList.add("oculto"); $("entrar").classList.remove("oculto"); A.cerrarTodo(); if (m) { $("errEntrar").textContent = m; $("errEntrar").classList.remove("oculto"); } var s = N.sesion(); if (s && s.correo) $("correo").value = s.correo; }
  $("bEntrar").onclick = function () {
    var b = this; if (b.disabled) return; b.disabled = true; b.textContent = "Entrando…"; $("errEntrar").classList.add("oculto");
    N.entrar($("correo").value.trim(), $("clave").value).then(function () { $("clave").value = ""; N.error = null; return arrancar(); }).catch(function (e) { $("errEntrar").textContent = e.sinSenal ? "Sin señal: para entrar la primera vez se necesita internet." : e.message; $("errEntrar").classList.remove("oculto"); })
      .then(function () { b.disabled = false; b.textContent = "Entrar"; });
  };
  $("clave").onkeydown = function (e) { if (e.key === "Enter") $("bEntrar").click(); };

  function arrancar() {
    if (!N.sesion()) { pedirEntrar(); return Promise.resolve(); }
    $("entrar").classList.add("oculto"); $("app").classList.remove("oculto");
    var ultimo = localStorage.getItem("af_negocio");
    return N.negociosGuardados().then(function (l) {
      if (!l) { $("main").innerHTML = '<div class="vacio"><b>🛞</b>Trayendo tu negocio…</div>'; return deLaNube(ultimo); }
      // Ya se conoce: abre de una con lo que hay en el celular y la lista se refresca por detrás.
      A.negocios = l; N.negocios().then(function (n) { A.negocios = n; }, function () { });
      return usar(l.filter(function (n) { return n.id === ultimo; })[0] || l[0]);
    });
  }
  function deLaNube(ultimo) {
    return N.negocios().then(function (l) {
      A.negocios = l;
      if (!l.length) { $("main").innerHTML = '<div class="vacio"><b>🔑</b>Esta cuenta todavía no tiene un negocio de AutoFácil.<br>Revisa que el correo sea el correcto.</div><button class="btn" data-a="salir">Entrar con otra cuenta</button>'; return; }
      return usar(l.filter(function (n) { return n.id === ultimo; })[0] || l[0]);
    }, function (e) { if (e.sinSesion) { pedirEntrar(e.message); return; } $("main").innerHTML = '<div class="vacio"><b>📶</b>' + (e.sinSenal ? "Sin señal. La primera vez se necesita internet." : esc(e.message)) + '</div><button class="btn pri" data-a="otraVez">🔄 Intentar otra vez</button>'; });
  }
  A.acciones.otraVez = function () { arrancar(); };
  function usar(n) {
    return N.abrir(n).then(function () {
      A.recalcular(); if (A.alAbrir) A.alAbrir(); A.dia = A.hoy(); A.pantalla = "hoy"; atras = []; A.pintar(); guardia();
      if (!localStorage.getItem("af_ayuda")) { localStorage.setItem("af_ayuda", "1"); A.acciones.ayuda(); }
      return N.sincronizar();
    });
  }
  var erroresAntes = 0;
  N.alCambiar = function () {
    if (!N.datos) return;
    A.recalcular(); A.pintar(true);
    var e = N.errores().length; if (e > erroresAntes) A.aviso("⚠️ Algo no se pudo registrar: toca arriba a la derecha", true); erroresAntes = e;
    if (N.error && N.error.sinSesion && !N.datos.partes.catalogo) pedirEntrar(N.error.message);
  };
  // Con la app a la vista: cada 5 s si hay algo en camino, cada 20 s si no. Al volver la señal o a la app, de una vez.
  var ultima = 0;
  setInterval(function () { if (document.hidden || !N.datos) return; var cada = N.ops().some(function (o) { return o.estado === "pendiente"; }) ? 5000 : 20000; if (Date.now() - ultima >= cada) { ultima = Date.now(); N.sincronizar(); } }, 1000);
  window.addEventListener("online", function () { N.sincronizar(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && N.datos) { if (A.dia && A.dia !== A.hoy() && A.diaVisto !== A.hoy() && A.dia === A.diaVisto) A.dia = A.hoy(); A.diaVisto = A.hoy(); N.sincronizar(); } });
  A.diaVisto = A.hoy();

  // La versión nueva de la página se baja entera por detrás y entra cuando esta ya cargó: nunca mitad vieja y mitad nueva.
  if ("serviceWorker" in navigator) window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js").then(function (r) {
      function dale() { if (r.waiting && navigator.serviceWorker.controller) r.waiting.postMessage("entra"); }
      dale();
      r.addEventListener("updatefound", function () { var n = r.installing; if (n) n.addEventListener("statechange", function () { if (n.state === "installed") dale(); }); });
    }).catch(function () { });
  });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });
  window.addEventListener("DOMContentLoaded", arrancar);
})();
