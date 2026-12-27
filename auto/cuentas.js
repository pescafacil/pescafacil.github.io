/* AutoFácil en el celular · LAS CUENTAS: cartera y clientes, gastos, compras, proveedores, caja y cierre, bodega, resumen y la gente. */
(function () {
  "use strict";
  var A = window.App, M = window.Motor, N = window.LaNube, $ = A.$, esc = A.esc;
  function medios(sel, accion, fuera) { return '<div class="medios">' + M.MEDIOS.concat(fuera ? [M.FUERA] : []).map(function (m) { return '<button data-a="' + accion + '" data-x="' + m + '" class="' + (sel === m ? "on" : "") + '"><i>' + M.ICONO[m] + "</i>" + (m === M.FUERA ? "Por fuera" : m) + "</button>"; }).join("") + "</div>"; }
  /** Una hoja con un valor grande y de qué medio: abonar, gasto, pagar… */
  function hojaPlata(op) {
    var e = { medio: op.medio || "Efectivo" };
    var h = A.hoja(op.titulo, (op.arriba || "") + '<label class="c">' + (op.rotulo || "¿Cuánto?") + A.casillaPlata("hV", 0, 'class="plata" data-e="hojaPlata"') + '</label><div id="hR">' + (op.rapidos ? op.rapidos() : "") + '</div><div id="hQ" class="centro" style="font-weight:700;margin-top:8px"></div>' + (op.antesMedio || "") +
      '<h2 class="t"><span>' + (op.rotuloMedio || "¿Cómo?") + '</span></h2><div id="hM">' + medios(e.medio, "hojaMedio", op.fuera) + "</div>" + (op.abajo || ""), '<button class="btn ' + (op.clase || "ver") + '" id="hOk">' + op.boton + "</button>");
    A.escribe.hojaPlata = function () { if (op.queda) $("hQ").innerHTML = op.queda(A.valor("hV")); };
    A.acciones.hojaMedio = function (m) { e.medio = m; $("hM").innerHTML = medios(m, "hojaMedio", op.fuera); };
    A.acciones.hojaPoner = function (x) { $("hV").value = M.ponerMiles(String(x).replace(".", ",")); A.escribe.hojaPlata(); };
    if (op.alAbrir) op.alAbrir(e, h);
    h.querySelector("#hOk").onclick = function () {
      var v = A.valor("hV"), b = this; if (v <= 0) { A.aviso("Escribe cuánto", true); $("hV").focus(); return; }
      var mal = op.revisar && op.revisar(v, e); if (mal) return A.aviso(mal, true);
      b.disabled = true; op.si(v, e).then(function () { }, function () { b.disabled = false; });
    };
    return h;
  }

  // ===================== CARTERA =====================
  function dias(c) { var d = M.diasSin(c, A.hoy()); return d == null ? (c.s > 0 ? "no ha abonado" : "") : d === 0 ? "abonó hoy" : d === 1 ? "1 día sin abonar" : d + " días sin abonar"; }
  function color(c) { if (c.s <= 0) return ""; var d = M.diasSin(c, A.hoy()); return d == null || d >= 30 ? "rojo" : d >= 15 ? "ama" : "verde"; }
  var qCar = "", qCli = "", qProv = "";
  function persona(c, a) { return '<button class="pers ' + color(c) + '" data-a="' + a + '" data-x="' + c.i + '"><span class="m"><b>' + esc(c.n) + (c.m ? " 🏪" : "") + "</b><small>" + (c.s > 0 ? dias(c) + (c.cu ? " · cupo " + M.plata(c.cu) : "") : c.s < 0 ? "tiene saldo a favor" : esc(c.tel || "")) + "</small></span><b class=\"" + (c.s < 0 ? "pos" : "") + '">' + (c.s ? M.plata(Math.abs(c.s)) : "") + "</b></button>"; }
  A.pantallas.cartera = function () {
    var deu = A.v.clientes.filter(function (c) { return c.s > 0; }), t = deu.reduce(function (s, c) { return s + c.s; }, 0), viejos = deu.filter(function (c) { return color(c) === "rojo"; }).length;
    return '<div class="card debe">' + (A.puede("ver_cartera") ? '<div class="gris">Me deben</div><div class="n">' + M.plata(t) + "</div>" : "") + '<div class="gris">' + (deu.length === 1 ? "1 cliente" : deu.length + " clientes") + (viejos ? ' · <b class="neg">' + viejos + " con más de 30 días</b>" : "") + "</div>" + (A.puede("abono") && deu.length ? '<button class="btn ver" data-a="abonar" style="margin-top:12px">💰 Registrar un abono</button>' : "") + "</div>" +
      '<div class="buscar" style="margin-top:12px"><input type="search" data-e="buscaCar" placeholder="Buscar cliente…" value="' + esc(qCar) + '" autocomplete="off"></div><div id="lCar">' + listaCar() + "</div>";
  };
  function listaCar() {
    var l = qCar ? M.buscarNombre(A.v.clientes, qCar) : A.v.clientes.filter(function (c) { return c.s > 0; });
    l = l.slice().sort(function (a, b) { var x = M.diasSin(a, A.hoy()), y = M.diasSin(b, A.hoy()); return (b.s > 0) - (a.s > 0) || (y == null ? 9999 : y) - (x == null ? 9999 : x) || b.s - a.s; });
    return l.length ? l.slice(0, 80).map(function (c) { return persona(c, "cliente"); }).join("") : '<div class="vacio"><b>🎉</b>' + (qCar ? "No hay nadie con ese nombre." : "Nadie te debe nada.") + "</div>";
  }
  A.escribe.buscaCar = function (t) { qCar = t; $("lCar").innerHTML = listaCar(); };
  A.acciones.cliente = function (id) { A.ir("cliente", id); };
  A.TITULOS.cliente = function (id) { var c = M.cliente(A.v, id); return c ? c.n : "Cliente"; };
  function wa(tel) { tel = String(tel || "").replace(/\D/g, ""); return tel.length < 10 ? "" : (tel.length === 10 ? "57" : "") + tel; }
  function cuenta(filas, saldo, que) {
    var l = M.estadoCuenta(filas, saldo); if (!l.length) return '<div class="vacio">Sin movimientos todavía.</div>';
    var n = { venta: "📒 Llevó", abono: "💰 Abonó", ajuste: "✏️ Ajuste", compra: "📥 Compra", pago: "🚚 Pago", anterior: "◂ Venía debiendo" };
    return '<div class="card" style="padding:2px 14px">' + l.map(function (x) {
      var k = x.id ? (typeof x.id === "string" ? x.id : { venta: "V", abono: "M", compra: "C", pago: "P" }[x.t] + x.id) : "", ver = k && A.buscarMov(k);
      return "<" + (ver ? 'button data-a="mov" data-x="' + k + '"' : "div") + ' class="fila"><span>' + (x.t === "anterior" && que ? "◂ Ya se le debía" : n[x.t] || x.t) + "<small>" + (x.f ? A.fecha(x.f) + " · " : "") + esc(x.de) + '</small></span><span class="der"><b class="' + (x.abono ? "pos" : "") + '">' + (x.abono ? "−" + M.plata(x.abono) : M.plata(x.cargo)) + "</b><small>queda " + M.plata(x.saldo) + "</small></span></" + (ver ? "button" : "div") + ">";
    }).join("") + "</div>";
  }
  A.pantallas.cliente = function (id) {
    var c = M.cliente(A.v, id); if (!c) return '<div class="vacio">Ese cliente ya no está.</div>';
    var x = ' data-x="' + c.i + '"', w = wa(c.tel), h = '<div class="card debe"><div class="gris">' + (c.s < 0 ? "Tiene a favor" : "Debe") + '</div><div class="n ' + (c.s > 0 ? "" : "pos") + '">' + M.plata(Math.abs(c.s)) + '</div><div class="gris">' + [c.s > 0 ? dias(c) : "", c.cu ? "cupo " + M.plata(c.cu) : "", c.m ? "precio por mayor" : ""].filter(Boolean).join(" · ") + "</div>" + (c.pend ? '<div class="aviso">⏳ En camino al computador</div>' : "");
    h += '<div class="btns">' + (A.puede("abono") && c.s > 0 ? '<button class="btn ver" data-a="abonarA"' + x + ">💰 Abonar</button>" : "") + (c.s > 0 && A.puede("ver_cartera", "abono") ? '<button class="btn wa" data-a="cobrarWa"' + x + ">💬 Cobrarle</button>" : "") + (A.puede("venta") ? '<button class="btn" data-a="venderA"' + x + ">🛒 Venderle</button>" : "") + (A.puede("cliente") ? '<button class="btn" data-a="editarCli"' + x + ">✏️ Datos</button>" : "") + (A.dueno() ? '<button class="btn" data-a="ajustarCli"' + x + ">⚖️ Corregir lo que debe</button>" : "") + (w ? '<a class="btn centro" style="text-decoration:none" href="tel:+' + w + '">📞 Llamar</a>' : "") + "</div></div>";
    if (A.puede("ver_cartera", "abono")) h += '<h2 class="t"><span>Su cuenta</span></h2>' + cuenta(A.v.cuentasC[c.i], c.s);
    return h;
  };
  A.acciones.cobrarWa = function (id) {
    var c = M.cliente(A.v, id), t = "Hola, " + nombre(c.n) + ". Le saludamos de " + A.v.config.negocio + ". Le recordamos que tiene un saldo pendiente de " + M.plata(c.s) + ". ¡Muchas gracias!";
    window.open("https://wa.me/" + wa(c.tel) + "?text=" + encodeURIComponent(t), "_blank", "noopener"); if (!wa(c.tel)) A.aviso("Ese cliente no tiene celular guardado: escógelo en WhatsApp");
  };
  function nombre(n) { return String(n).toLowerCase().replace(/(^|\s)\S/g, function (x) { return x.toUpperCase(); }); }
  A.acciones.venderA = function (id) { ponerCliente(M.cliente(A.v, id)); A.venta.paso = 1; A.ir("vender"); };
  A.acciones.abonar = function () { A.escoger("💰 ¿Quién abona?", A.v.clientes.filter(function (c) { return c.s > 0; }), function (c) { A.acciones.abonarA(c.i); }, { vacio: "Nadie te debe nada. 🎉", ordenar: true }); };
  A.acciones.abonarA = function (id) {
    var c = M.cliente(A.v, id), mitad = Math.round(c.s / 2 / 1000) * 1000;
    hojaPlata({ titulo: "💰 Abono de " + esc(c.n), arriba: '<div class="debe"><span class="gris">Debe</span><div class="n">' + M.plata(c.s) + "</div></div>", rotulo: "¿Cuánto abona?", rotuloMedio: "¿Cómo paga?", boton: "✓ Registrar el abono",
      rapidos: function () { return '<div class="chips baja" style="justify-content:center"><button class="chip" data-a="hojaPoner" data-x="' + c.s + '">💯 Todo</button>' + (mitad > 0 && mitad < c.s ? '<button class="chip" data-a="hojaPoner" data-x="' + mitad + '">La mitad</button>' : "") + "</div>"; },
      queda: function (v) { return !v ? "" : v < c.s ? 'Queda debiendo <span class="nar">' + M.plata(c.s - v) + "</span>" : v === M.r2(c.s) ? '<span class="pos">✓ Queda en paz y salvo</span>' : '<span class="pos">Le quedan a favor ' + M.plata(v - c.s) + "</span>"; },
      si: function (v, e) { return A.registrar("abono", { cliente_id: c.i, monto: v, medio: e.medio, nota: "" }).then(function (ref) {
        A.cerrarTodo(); A.pintar(); var q = M.cliente(A.v, c.i) || c, w = "Recibimos su abono de " + M.plata(v) + " (" + e.medio + "). " + (q.s > 0 ? "Su saldo pendiente es " + M.plata(q.s) : "Queda a paz y salvo") + ". Gracias, " + A.v.config.negocio + ".";
        A.hoja("Abono registrado", '<div class="listo"><div class="ch">✅</div><div class="n">' + M.plata(v) + "</div><p>" + esc(c.n) + " " + (q.s > 0 ? "queda debiendo <b>" + M.plata(q.s) + "</b>" : "<b>queda en paz y salvo</b>") + "</p></div>", '<a class="btn wa centro" style="display:block;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/' + wa(c.tel) + "?text=" + encodeURIComponent(w) + '">💬 Mandarle el recibo</a><button class="btn" data-a="cerrar" style="margin-top:9px">Listo</button>');
      }); } });
  };
  A.acciones.ajustarCli = function (id) {
    var c = M.cliente(A.v, id), h = A.hoja("⚖️ Corregir lo que debe", '<p>Hoy dice que <b>' + esc(c.n) + "</b> debe <b>" + M.plata(c.s) + '</b>. Úsalo solo si la cuenta venía mal (no es un abono).</p><label class="c">¿Cuánto debe de verdad?' + A.casillaPlata("aV", 0, 'class="plata"') + '</label><label class="c">¿Por qué?<input id="aM" placeholder="Traía una deuda del cuaderno"></label>', '<button class="btn pri" id="aOk">Guardar</button>');
    h.querySelector("#aOk").onclick = function () { var m = $("aM").value.trim(), v = A.valor("aV"); if ($("aV").value === "") return A.aviso("Escribe cuánto debe (0 si no debe nada)", true); if (!m) return A.aviso("Escribe por qué se corrige", true); if (v === c.s) return A.cerrar(); this.disabled = true; A.registrar("saldo", { cliente_id: c.i, antes: c.s, nuevo: v, motivo: m }, "Cuenta corregida").then(function () { A.cerrar(); A.pintar(); }, function () { }); };
  };

  // ---------- escoger a alguien (con lo que debe, y crear si no está) ----------
  A.escoger = function (titulo, lista, si, op) {
    op = op || {}; var q = "", h = A.hoja(titulo, '<div class="buscar"><input type="search" data-e="escBusca" placeholder="Nombre, cédula o celular…" autocomplete="off"></div>' + (op.arriba || "") + '<div id="escL"></div>');
    function pinta() {
      var l = q ? M.buscarNombre(lista, q) : lista.slice(); l.sort(function (a, b) { return op.ordenar && !q ? b.s - a.s : String(a.n).localeCompare(String(b.n)); });
      $("escL").innerHTML = (l.length ? l.slice(0, 50).map(function (c) { return op.prov ? filaProv(c, "escEste") : persona(c, "escEste"); }).join("") : '<div class="vacio">' + (q ? "No está con ese nombre." : op.vacio || "Todavía no hay ninguno.") + "</div>") + (op.crear ? '<button class="btn pri" data-a="escNuevo" style="margin-top:10px">➕ ' + op.crear + (q ? ' "' + esc(q) + '"' : "") + "</button>" : "");
    }
    A.escribe.escBusca = function (t) { q = t; pinta(); };
    A.acciones.escEste = function (i) { var c = lista.filter(function (x) { return String(x.i) === String(i); })[0]; A.cerrar(); si(c); };
    A.acciones.escNuevo = function () { A.cerrar(); op.alCrear(q); };
    pinta();
  };
  function ponerCliente(c) { var v = A.venta; v.cliente_id = c ? c.i : null; if (c && !!c.m !== v.mayorista) { v.mayorista = !!c.m; v.lineas.forEach(function (l) { var p = M.producto(A.v, l.producto_id); if (p && !l.aMano) l.precio = M.precio(p, v.mayorista); }); v.recibido = 0; } A.guardarVenta(); }
  A.acciones.escogerCliente = function () {
    A.escoger("👤 ¿A nombre de quién?", A.v.clientes, function (c) { ponerCliente(c); A.pintar(); }, { crear: "Crear cliente", alCrear: function (q) { formPersona(null, q, function (id) { ponerCliente(M.cliente(A.v, id)); A.pintar(); }); }, arriba: A.venta.cliente_id ? '<button class="btn" data-a="sinCliente" style="margin-top:10px">Sin nombre (consumidor final)</button>' : "" });
  };
  A.acciones.sinCliente = function () { A.cerrar(); ponerCliente(null); if (A.venta.medio === M.CREDITO) A.venta.medio = "Efectivo"; A.pintar(); };
  A.acciones.editarCli = function (id) { formPersona(M.cliente(A.v, id)); };
  A.acciones.nuevoCli = function () { formPersona(null, "", function (id) { A.ir("cliente", id); }); };
  function formPersona(c, q, listo) {
    var n = c ? c.n : /^\d+$/.test(q || "") ? "" : q || "", may = c ? !!c.m : false;
    var h = A.hoja(c ? "✏️ " + esc(c.n) : "➕ Cliente nuevo", '<label class="c">Nombre<input id="cN" value="' + esc(n) + '" autocomplete="off"></label><div class="casillas"><label class="c">Celular<input id="cT" inputmode="tel" value="' + esc(c ? c.tel : "") + '"></label><label class="c">Cédula o NIT<input id="cD" inputmode="numeric" value="' + esc(c ? c.doc : /^\d+$/.test(q || "") ? q : "") + '"></label></div><label class="c">Dirección<input id="cR" value="' + esc(c ? c.dir : "") + '"></label>' +
      '<div class="partido" id="cM"><button data-m="0" class="' + (may ? "" : "on") + '">Precio detal</button><button data-m="1" class="' + (may ? "on" : "") + '">Por mayor (taller)</button></div>' + (A.dueno() ? '<label class="c">¿Hasta cuánto se le fía? (vacío = sin límite)' + A.casillaPlata("cC", c ? c.cu : 0) + "</label>" : ""), '<button class="btn pri" id="cOk">Guardar</button>');
    Array.prototype.forEach.call(h.querySelectorAll("[data-m]"), function (b) { b.onclick = function () { may = b.getAttribute("data-m") === "1"; Array.prototype.forEach.call(h.querySelectorAll("[data-m]"), function (x) { x.classList.toggle("on", x === b); }); }; });
    h.querySelector("#cOk").onclick = function () {
      var d = { nombre: $("cN").value.trim(), telefono: $("cT").value.trim(), documento: $("cD").value.trim(), direccion: $("cR").value.trim(), mayorista: may }; if (!d.nombre) return A.aviso("Escribe el nombre", true);
      var ya = d.documento && A.v.clientes.filter(function (x) { return x.doc === d.documento && x !== c; })[0]; if (ya) return A.aviso("Esa cédula ya la tiene " + ya.n, true);
      if ($("cC") && A.valor("cC") !== (c ? c.cu : 0)) d.cupo = A.valor("cC"); if (c) d.cliente_id = c.i; this.disabled = true;
      A.registrar("cliente", d, c ? "Datos guardados" : "Cliente creado").then(function (ref) { A.cerrar(); if (listo) listo("@" + ref); else A.pintar(); }, function () { });
    };
  }
  A.TITULOS.clientes = "Clientes";
  A.pantallas.clientes = function () { return '<div class="buscar"><input type="search" data-e="buscaCli" placeholder="Nombre, cédula o celular…" value="' + esc(qCli) + '" autocomplete="off"></div>' + (A.puede("cliente") ? '<button class="btn" data-a="nuevoCli" style="margin-top:10px">➕ Cliente nuevo</button>' : "") + '<div id="lCli">' + listaCli() + "</div>"; };
  function listaCli() { var l = qCli ? M.buscarNombre(A.v.clientes, qCli) : A.v.clientes; return l.slice(0, 100).map(function (c) { return persona(c, "cliente"); }).join("") || '<div class="vacio">No hay nadie con ese nombre.</div>'; }
  A.escribe.buscaCli = function (t) { qCli = t; $("lCli").innerHTML = listaCli(); };

  // ===================== GASTO / ENTRADA / RETIRO =====================
  A.acciones.gasto = function () {
    var cat = "Gasto", sug = { Gasto: ["Almuerzos", "Gasolina", "Domicilio", "Servicios", "Papelería", "Ayudante"], Entrada: ["Base extra", "Cambio de billetes", "Préstamo"], Retiro: ["Retiro del dueño", "Consignación"] };
    function conceptos() { return '<div class="chips baja">' + sug[cat].map(function (s) { return '<button class="chip" data-a="gConc" data-x="' + s + '">' + s + "</button>"; }).join("") + "</div>"; }
    function tipos() { return ["Gasto", "Entrada", "Retiro"].map(function (t) { return '<button data-a="gTipo" data-x="' + t + '" class="' + (cat === t ? "on" : "") + '">' + { Gasto: "💸 Gasto", Entrada: "📈 Entró plata", Retiro: "👛 Retiro" }[t] + "</button>"; }).join(""); }
    hojaPlata({ titulo: "Caja", arriba: '<div class="partido tres" id="gT" style="margin-top:0">' + tipos() + "</div>", antesMedio: '<label class="c"><span id="gQ">¿En qué se gastó?</span><input id="gC" maxlength="100" autocomplete="off" placeholder="Toca uno o escríbelo"></label><div id="gS">' + conceptos() + "</div>", rotuloMedio: "¿De dónde sale?", boton: "✓ Guardar", clase: "pri",
      alAbrir: function (e, h) { A.acciones.gConc = function (x) { $("gC").value = x; }; A.acciones.gTipo = function (t) { cat = t; $("gT").innerHTML = tipos(); $("gS").innerHTML = conceptos(); $("gQ").textContent = t === "Gasto" ? "¿En qué se gastó?" : t === "Entrada" ? "¿De qué es la plata?" : "¿Para qué se saca?"; h.querySelector("#hM").previousElementSibling.firstChild.textContent = t === "Entrada" ? "¿A dónde entra?" : "¿De dónde sale?"; }; },
      revisar: function () { return $("gC").value.trim() ? "" : "Escribe qué fue"; },
      si: function (v, e) { return A.registrar("caja", { categoria: cat, concepto: $("gC").value.trim(), medio: e.medio, monto: v }, { Gasto: "Gasto", Entrada: "Entrada", Retiro: "Retiro" }[cat] + " de " + M.plata(v)).then(function () { A.cerrar(); A.pintar(); }); } });
  };

  // ===================== PROVEEDORES =====================
  function filaProv(p, a) { return '<button class="pers ' + (p.s > 0 ? "ama" : "") + '" data-a="' + a + '" data-x="' + p.i + '"><span class="m"><b>' + esc(p.n) + "</b><small>" + (p.s > 0 ? "le debo" + (p.up ? " · último pago " + A.fecha(p.up).toLowerCase() : "") : p.s < 0 ? "tengo a favor" : "al día") + "</small></span><b>" + (p.s ? M.plata(Math.abs(p.s)) : "") + "</b></button>"; }
  A.TITULOS.proveedores = "A quién le debo";
  A.pantallas.proveedores = function () {
    var t = A.v.proveedores.reduce(function (s, p) { return s + Math.max(0, p.s); }, 0);
    return '<div class="card debe"><div class="gris">Les debo</div><div class="n">' + M.plata(t) + '</div><div class="btns">' + (A.dueno() ? '<button class="btn ver" data-a="pagar">🚚 Pagar</button>' : "") + (A.puede("ingreso") ? '<button class="btn" data-a="compra">📥 Compra</button><button class="btn todo" data-a="nuevoProv">➕ Proveedor nuevo</button>' : "") + '</div></div><div class="buscar" style="margin-top:12px"><input type="search" data-e="buscaProv" placeholder="Buscar proveedor…" value="' + esc(qProv) + '"></div><div id="lProv">' + listaProv() + "</div>";
  };
  function listaProv() { var l = (qProv ? M.buscarNombre(A.v.proveedores, qProv) : A.v.proveedores.slice()).sort(function (a, b) { return b.s - a.s; }); return l.map(function (p) { return filaProv(p, "proveedor"); }).join("") || '<div class="vacio">No hay ninguno.</div>'; }
  A.escribe.buscaProv = function (t) { qProv = t; $("lProv").innerHTML = listaProv(); };
  A.acciones.proveedor = function (id) { A.ir("proveedor", id); };
  A.TITULOS.proveedor = function (id) { var p = M.proveedor(A.v, id); return p ? p.n : "Proveedor"; };
  A.pantallas.proveedor = function (id) {
    var p = M.proveedor(A.v, id); if (!p) return ""; var x = ' data-x="' + p.i + '"', w = wa(p.tel);
    return '<div class="card debe"><div class="gris">' + (p.s < 0 ? "Tengo a favor" : "Le debo") + '</div><div class="n">' + M.plata(Math.abs(p.s)) + '</div><div class="btns">' + (A.dueno() ? '<button class="btn ver" data-a="pagarA"' + x + ">🚚 Pagarle</button>" : "") + (A.puede("ingreso") ? '<button class="btn" data-a="compraA"' + x + '>📥 Comprarle</button><button class="btn" data-a="editarProv"' + x + ">✏️ Datos</button>" : "") + (w ? '<a class="btn centro" style="text-decoration:none" href="tel:+' + w + '">📞 Llamar</a>' : "") + '</div></div><h2 class="t"><span>Su cuenta</span></h2>' + cuenta(A.v.cuentasP[p.i], p.s, true);
  };
  A.acciones.pagar = function () { A.escoger("🚚 ¿A quién le pagas?", A.v.proveedores, function (p) { A.acciones.pagarA(p.i); }, { prov: true, ordenar: true }); };
  A.acciones.pagarA = function (id) {
    var p = M.proveedor(A.v, id);
    hojaPlata({ titulo: "🚚 Pago a " + esc(p.n), arriba: '<div class="debe"><span class="gris">Le debo</span><div class="n">' + M.plata(p.s) + "</div></div>", rotulo: "¿Cuánto le pagas?", rotuloMedio: "¿De dónde sale?", fuera: true, boton: "✓ Registrar el pago",
      rapidos: function () { return p.s > 0 ? '<div class="chips baja" style="justify-content:center"><button class="chip" data-a="hojaPoner" data-x="' + p.s + '">💯 Todo</button></div>' : ""; }, queda: function (v) { return !v ? "" : v < p.s ? 'Le quedo debiendo <span class="nar">' + M.plata(p.s - v) + "</span>" : v === M.r2(p.s) ? '<span class="pos">✓ Quedamos en paz</span>' : '<span class="pos">Me quedan a favor ' + M.plata(v - p.s) + "</span>"; },
      abajo: '<p class="gris chico">"Por fuera" = no sale de la caja del negocio (consignaste de tu cuenta, por ejemplo).</p><label class="c">Nota (opcional)<input id="pgN" maxlength="100"></label>',
      si: function (v, e) { return A.registrar("pago", { proveedor_id: p.i, monto: v, medio: e.medio, nota: $("pgN").value.trim() }, "Pago de " + M.plata(v) + " a " + p.n).then(function () { A.cerrar(); A.pintar(); }); } });
  };
  A.acciones.nuevoProv = function () { formProv(null, "", function (id) { A.ir("proveedor", id); }); };
  A.acciones.editarProv = function (id) { formProv(M.proveedor(A.v, id)); };
  function formProv(p, q, listo) {
    var h = A.hoja(p ? "✏️ " + esc(p.n) : "➕ Proveedor nuevo", '<label class="c">Nombre<input id="rN" value="' + esc(p ? p.n : q) + '" autocomplete="off"></label><div class="casillas"><label class="c">Celular<input id="rT" inputmode="tel" value="' + esc(p ? p.tel : "") + '"></label><label class="c">NIT<input id="rD" value="' + esc(p ? p.nit : "") + '"></label></div>', '<button class="btn pri" id="rOk">Guardar</button>');
    h.querySelector("#rOk").onclick = function () { var d = { nombre: $("rN").value.trim(), telefono: $("rT").value.trim(), nit: $("rD").value.trim() }; if (!d.nombre) return A.aviso("Escribe el nombre", true); if (p) d.proveedor_id = p.i; this.disabled = true; A.registrar("proveedor", d, "Guardado").then(function (ref) { A.cerrar(); if (listo) listo("@" + ref); else A.pintar(); }, function () { }); };
  }

  // ===================== COMPRA (llegó mercancía) =====================
  A.acciones.compra = function () { if (!A.compra) A.compra = { proveedor_id: null, factura: "", forma: "Credito", medio: "Efectivo", lineas: [] }; if (!A.compra.proveedor_id) escogerProv(function () { A.ir("compra"); }); else A.ir("compra"); };
  A.acciones.compraA = function (id) { A.compra = { proveedor_id: id, factura: "", forma: "Credito", medio: "Efectivo", lineas: A.compra ? A.compra.lineas : [] }; A.ir("compra"); };
  function escogerProv(sigue) { A.escoger("📥 ¿A quién le compraste?", A.v.proveedores, function (p) { A.compra.proveedor_id = p.i; sigue(); }, { prov: true, crear: "Crear proveedor", alCrear: function (q) { formProv(null, q, function (id) { A.compra.proveedor_id = id; sigue(); }); } }); }
  A.acciones.cambiaProv = function () { escogerProv(function () { A.pintar(); }); };
  A.TITULOS.compra = "Llegó mercancía";
  function totalCompra() { return M.r2(A.compra.lineas.reduce(function (s, l) { return s + M.r2(l.cantidad * l.costo); }, 0)); }
  A.pantallas.compra = function () {
    var c = A.compra; if (!c) return ""; var p = M.proveedor(A.v, c.proveedor_id), h = "";
    h += '<div class="card"><button class="fila" data-a="cambiaProv"><span><b>🏭 ' + esc(p ? p.n : "Escoge el proveedor") + "</b><small>" + (p && p.s > 0 ? "le debo " + M.plata(p.s) : "") + '</small></span><b>Cambiar ›</b></button><input id="coF" data-e="compraFac" placeholder="N° de la factura (opcional)" value="' + esc(c.factura) + '"></div>';
    if (c.lineas.length) h += '<div class="card">' + c.lineas.map(function (l, i) { return '<div class="linea"><button class="m" data-a="lineaCompra" data-x="' + i + '"><b>' + esc(l.nombre) + "</b><small>" + M.cant(l.cantidad) + " × " + M.plata(l.costo) + " · <u>cambiar</u></small></button><b>" + M.plata(M.r2(l.cantidad * l.costo)) + '</b><span class="mas"><button data-a="quitarCompra" data-x="' + i + '" aria-label="Quitar">🗑</button></span></div>'; }).join("") + '<div class="total"><span>Total</span><b>' + M.plata(totalCompra()) + "</b></div></div>" +
      '<h2 class="t"><span>¿Cómo se pagó?</span></h2><div class="medios">' + [["Credito", "📒", "Queda debiendo"], ["Caja", "💵", "De la caja"], ["PorFuera", "🏠", "Por fuera"]].map(function (f) { return '<button data-a="formaCompra" data-x="' + f[0] + '" class="' + (c.forma === f[0] ? "on" : "") + '"><i>' + f[1] + "</i>" + f[2] + "</button>"; }).join("") + "</div>" + (c.forma === "Caja" ? medios(c.medio, "medioCompra") : "") + '<button class="btn ver" data-a="guardarCompra" style="margin-top:14px;font-size:19px">✓ Guardar la compra · ' + M.plata(totalCompra()) + "</button>";
    h += '<h2 class="t"><span>' + (c.lineas.length ? "¿Algo más?" : "¿Qué llegó?") + "</span></h2>" + A.htmlBuscador("compra", "Medida, marca o código…");
    return h;
  };
  A.escribe.compraFac = function (t) { A.compra.factura = t; };
  A.acciones.formaCompra = function (f) { A.compra.forma = f; var y = window.scrollY; A.pintar(); window.scrollTo(0, y); };
  A.acciones.medioCompra = function (m) { A.compra.medio = m; var y = window.scrollY; A.pintar(); window.scrollTo(0, y); };
  A.acciones.quitarCompra = function (i) { A.compra.lineas.splice(i, 1); A.pintar(); };
  A.agregarCompra = function (id) { var p = M.producto(A.v, id); if (!p || p.s == null) return; pedirCompra({ producto_id: p.i, nombre: p.d, cantidad: 0, costo: A.dueno() ? p.co || 0 : 0 }, -1); };
  A.acciones.lineaCompra = function (i) { pedirCompra(A.compra.lineas[i], +i); };
  function pedirCompra(l, i) {
    var h = A.hoja("📥 " + esc(l.nombre), '<div class="casillas"><label class="c">¿Cuántas llegaron?<input id="kC" class="plata" data-num inputmode="decimal" value="' + (l.cantidad ? M.cant(l.cantidad).replace(/\./g, "") : "") + '" placeholder="0"></label><label class="c">Costo de cada una' + A.casillaPlata("kV", l.costo, 'class="plata"') + "</label></div>", '<button class="btn pri" id="kOk">' + (i < 0 ? "＋ Agregar" : "Listo") + "</button>");
    setTimeout(function () { if ($("kC")) $("kC").focus(); }, 60);
    h.querySelector("#kOk").onclick = function () { var c = M.leerCant($("kC").value), v = A.valor("kV"); if (c <= 0) return A.aviso("Escribe cuántas llegaron", true); if (v <= 0) return A.aviso("Escribe cuánto costó cada una", true); l.cantidad = c; l.costo = v; if (i < 0) A.compra.lineas.push(l); A.cerrar(); A.buscador.compra && (A.buscador.compra.t = ""); A.pintar(); window.scrollTo(0, 0); };
  }
  A.acciones.guardarCompra = function (x, b) {
    var c = A.compra; if (!c.proveedor_id) return A.acciones.cambiaProv(); b.disabled = true; var t = totalCompra();
    A.registrar("compra", { proveedor_id: c.proveedor_id, factura: c.factura.trim(), forma: c.forma, medio: c.forma === "Caja" ? c.medio : "", nota: "", lineas: c.lineas.map(function (l) { return { producto_id: l.producto_id, cantidad: l.cantidad, costo: l.costo }; }) }, "Compra de " + M.plata(t) + " guardada").then(function () { A.compra = null; A.ir("hoy"); }, function () { b.disabled = false; });
  };

  // ===================== CAJA Y CIERRE =====================
  A.TITULOS.caja = "Caja"; A.TITULOS.cierre = "Cerrar la caja";
  A.pantallas.caja = function () {
    var c = JSON.parse(JSON.stringify(M.dia(A.v, A.dia).caja)), h = A.navDias(), ce = c.cierre, t = 0;
    h += '<div class="card"><h2 class="t" style="margin-top:0"><span>Lo que debe haber' + (A.dia === A.hoy() ? " ahora" : "") + "</span></h2>" + M.MEDIOS.map(function (m) { var a = c.med[m], e = M.esperado(c, m); t += e; if (!a.some(Boolean) && m !== "Efectivo") return ""; return '<div class="fila"><span>' + M.ICONO[m] + " <b>" + m + "</b><small>" + [a[0] ? "base " + M.plata(a[0]) : "", a[1] ? "ventas " + M.plata(a[1]) : "", a[2] ? "abonos " + M.plata(a[2]) : "", a[3] ? "entradas " + M.plata(a[3]) : "", a[4] ? "salió " + M.plata(a[4]) : ""].filter(Boolean).join(" · ") + '</small></span><b class="' + (e < 0 ? "neg" : "") + '">' + M.plata(e) + "</b></div>"; }).join("") + '<div class="total"><span>En total</span><b>' + M.plata(t) + "</b></div></div>";
    if (c.fiado) h += '<div class="aviso">📒 Además se fiaron ' + M.plata(c.fiado) + " (no están en la caja).</div>";
    var s = [["💸 Gastos", c.gastos], ["📥 Compras de la caja", c.compras], ["🚚 Pagos a proveedores", c.pagos], ["👛 Retiros", c.retiros]].filter(function (x) { return x[1]; });
    if (s.length) h += '<div class="card"><b>Por dónde salió la plata</b>' + s.map(function (x) { return '<div class="fila"><span>' + x[0] + "</span><b>" + M.plata(x[1]) + "</b></div>"; }).join("") + "</div>";
    if (ce) h += '<div class="aviso ' + (ce.dif === 0 ? "bien" : "mal") + '"><b>' + (ce.pend ? "⏳ " : "") + "Caja cerrada" + (ce.q ? " por " + esc(ce.q) : "") + ": " + cuadre(ce.dif) + "</b><br>Efectivo contado " + M.plata(ce.ef) + " · base para mañana " + M.plata(ce.base) + " · a entregar " + M.plata(ce.ent) + (ce.no ? "<br>“" + esc(ce.no) + "”" : "") + "</div>";
    if (A.puede("cierre_caja") && A.dia === A.hoy()) h += '<button class="btn ' + (ce ? "" : "ver") + '" data-a="ir" data-x="cierre" style="margin-top:12px">🧮 ' + (ce ? "Volver a contar y cerrar" : "Contar y cerrar la caja") + "</button>";
    if (A.puede("gasto") && A.dia === A.hoy()) h += '<button class="btn" data-a="gasto">💸 Gasto, entrada o retiro</button>';
    return h;
  };
  function cuadre(d) { return !d ? "✓ cuadra exacto" : d > 0 ? "sobran " + M.plata(d) : "faltan " + M.plata(-d); }
  var ci = null;
  A.pantallas.cierre = function () {
    A.dia = A.hoy(); var c = M.dia(A.v, A.dia).caja, k = "af_cierre_" + N.sesion().id + "_" + N.negocio + A.dia;
    if (!ci || ci.k !== k) { try { ci = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { } if (!ci) ci = { bil: c.cierre ? Object.assign({}, c.cierre.bil) : {}, con: {}, base: c.cierre ? c.cierre.base : c.base || 0, nota: "", contando: true }; ci.k = k; }
    var otros = M.MEDIOS.filter(function (m) { return m !== "Efectivo" && (M.esperado(c, m) || ci.con[m]); });
    return '<div class="card"><b>1. Cuenta los billetes del cajón</b><div style="margin-top:6px">' + M.BILLETES.map(function (b) { return '<div class="bill"><span>' + M.plata(b) + '</span><input inputmode="numeric" data-num data-e="bil" data-x="' + b + '" value="' + (ci.bil[b] || "") + '" placeholder="0" aria-label="Cuántos de ' + b + '"><b id="b' + b + '">' + (ci.bil[b] ? M.plata(ci.bil[b] * b) : "") + "</b></div>"; }).join("") + "</div></div>" +
      (otros.length ? '<div class="card"><b>2. Revisa las aplicaciones y el datáfono</b><p class="gris chico" style="margin:4px 0">Mira en cada app cuánto entró hoy. Si está bien, toca ✓.</p>' + otros.map(function (m) { return '<div class="fila"><span>' + M.ICONO[m] + " " + m + "<small>debe haber " + M.plata(M.esperado(c, m)) + '</small></span><span style="display:flex;gap:6px;width:54%"><input id="cx' + m + '" data-plata data-e="cont" data-x="' + m + '" inputmode="decimal" placeholder="0" style="text-align:right" value="' + (ci.con[m] != null ? M.ponerMiles(String(ci.con[m]).replace(".", ",")) : "") + '"><button class="chip" data-a="contOk" data-x="' + m + '" style="border-radius:12px">✓</button></span></div>'; }).join("") + "</div>" : "") +
      '<div class="card"><b>' + (otros.length ? 3 : 2) + '. ¿Cuánto dejas de base para mañana?</b><div style="margin-top:8px">' + A.casillaPlata("cBase", ci.base, 'data-e="cBase"') + '</div><label class="c">Nota (opcional)<input id="cNota" data-e="cNota" value="' + esc(ci.nota) + '" maxlength="200"></label></div><div id="cRes">' + resCierre() + '</div><button class="btn ver" data-a="cerrarCaja" style="margin-top:12px;font-size:19px">✓ Cerrar la caja</button>';
  };
  A.pies.cierre = function () { if (!ci) return ""; var ef = contado(), e = M.esperado(M.dia(A.v, A.hoy()).caja, "Efectivo"), d = M.r2(ef - e); return '<div class="llevas' + (ef && !d ? " ok" : "") + '"><span>Efectivo que llevas<b>' + M.plata(ef) + "</b></span><span>" + (!d ? "✓ cuadra" : d < 0 ? "faltan" : "sobran") + "<b>" + (d ? M.plata(Math.abs(d)) : "exacto") + "</b></span></div>"; };
  function contado() { return M.BILLETES.reduce(function (s, b) { return s + b * (ci.bil[b] || 0); }, 0); }
  function difCierre() { var c = M.dia(A.v, A.hoy()).caja; return M.r2(M.MEDIOS.reduce(function (s, m) { return s + (m === "Efectivo" ? contado() : ci.con[m] || 0) - M.esperado(c, m); }, 0)); }
  function resCierre() {
    var c = M.dia(A.v, A.hoy()).caja, ef = contado(), d = difCierre(); if (A.pantalla === "cierre" && $("cRes")) $("pieFijo").innerHTML = A.pies.cierre();
    try { localStorage.setItem(ci.k, JSON.stringify(ci)); } catch (e) { }
    return '<div class="card"><div class="fila"><span>Efectivo contado<small>debe haber ' + M.plata(M.esperado(c, "Efectivo")) + "</small></span><b>" + M.plata(ef) + '</b></div><div class="fila"><span>Para entregar o guardar<small>lo contado menos la base</small></span><b>' + M.plata(Math.max(0, ef - ci.base)) + '</b></div></div><div class="vuelto' + (d < 0 ? " falta" : "") + '">' + (d === 0 ? "✓ La caja" : d > 0 ? "Sobran" : "Faltan") + "<b>" + (d === 0 ? "cuadra" : M.plata(Math.abs(d))) + "</b></div>";
  }
  A.escribe.bil = function (t, i, b) { ci.bil[b] = Math.max(0, parseInt(t.replace(/\D/g, "") || "0", 10)); $("b" + b).textContent = ci.bil[b] ? M.plata(ci.bil[b] * b) : ""; $("cRes").innerHTML = resCierre(); };
  A.escribe.cont = function (t, i, m) { ci.con[m] = M.leerPlata(i.value); $("cRes").innerHTML = resCierre(); };
  A.acciones.contOk = function (m) { var v = M.esperado(M.dia(A.v, A.hoy()).caja, m); ci.con[m] = v; $("cx" + m).value = M.ponerMiles(String(v).replace(".", ",")); $("cRes").innerHTML = resCierre(); };
  A.escribe.cBase = function () { ci.base = A.valor("cBase"); $("cRes").innerHTML = resCierre(); };
  A.escribe.cNota = function (t) { ci.nota = t; resCierre(); };
  A.acciones.cerrarCaja = function () {
    var ef = contado(), d = difCierre(); if (ci.base > ef) return A.aviso("La base para mañana es más que el efectivo que contaste", true);
    A.preguntar("¿Cerrar la caja?", d === 0 ? "La caja <b class=\"pos\">cuadra exacto</b>." : (d > 0 ? "Sobran" : "Faltan") + ' <b class="neg">' + M.plata(Math.abs(d)) + "</b>. Si quieres, vuelve y cuenta otra vez.", "Sí, cerrar", function () {
      var bil = {}; Object.keys(ci.bil).forEach(function (b) { if (ci.bil[b] > 0) bil[b] = ci.bil[b]; }); var con = {}; M.MEDIOS.forEach(function (m) { if (m !== "Efectivo") con[m] = ci.con[m] || 0; });
      A.registrar("cierre", { billetes: bil, contado: con, base: ci.base, nota: ci.nota }, "Caja cerrada").then(function () { localStorage.removeItem(ci.k); ci = null; A.ir("caja"); }, function () { });
    }, "ver");
  };

  // ===================== BODEGA =====================
  A.TITULOS.bajos = "Qué pedir"; A.TITULOS.contar = "Contar la bodega";
  A.pantallas.bajos = function () {
    var l = A.v.productos.filter(function (p) { return p.s != null && (p.s < 0 || (p.mi > 0 && p.s <= p.mi)); }).sort(function (a, b) { return a.s - a.mi - (b.s - b.mi); }), h = "";
    if (A.dueno()) { var co = 0, ve = 0, un = 0; A.v.productos.forEach(function (p) { if (p.s > 0) { un += p.s; co += p.s * (p.co || 0); ve += p.s * (p.p1 || 0); } }); h += '<div class="mini" style="grid-template-columns:1fr 1fr;margin:0 0 10px"><div class="t-compra">La bodega costó<b>' + M.corto(co) + '</b></div><div class="t-contado">Vendida serían<b>' + M.corto(ve) + "</b></div></div>"; }
    if (!l.length) return h + '<div class="vacio"><b>👌</b>Nada se está acabando.</div>';
    var txt = "Pedido de " + A.v.config.negocio + ":\n" + l.map(function (p) { return "• " + p.d + " (quedan " + M.cant(p.s) + ")"; }).join("\n");
    return h + '<a class="btn wa centro" style="display:block;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(txt) + '">💬 Mandar el pedido por WhatsApp</a><div class="card">' + l.map(function (p) { return '<button class="fila" data-a="verProd" data-x="' + p.i + '"><span><b>' + esc(p.d) + "</b><small>" + (p.mi ? "avisar en " + M.cant(p.mi) : "se vendió sin registrar la compra") + '</small></span><b class="' + (p.s <= 0 ? "neg" : "nar") + '">' + (p.s === 0 ? "agotado" : M.cant(p.s)) + "</b></button>"; }).join("") + "</div>";
  };
  A.pantallas.contar = function () { return '<div class="aviso info" style="margin:0 0 10px">Cuenta en la bodega y toca cada producto para poner cuántos hay de verdad.</div>' + A.htmlBuscador("contar"); };
  A.contarProd = function (id) {
    var p = M.producto(A.v, id), h = A.hoja("🔢 " + esc(p.d), '<p class="centro">Según el sistema hay <b>' + M.cant(p.s) + '</b></p><label class="c centro">¿Cuántos hay de verdad?<input id="nC" class="plata" data-num inputmode="decimal" placeholder="0"></label><div class="chips baja" style="justify-content:center"><button class="chip" data-a="cuentaIgual" data-x="' + p.s + '">✓ Está bien: ' + M.cant(p.s) + "</button></div>", '<button class="btn pri" id="nOk">Guardar</button>');
    A.acciones.cuentaIgual = function () { A.cerrar(); A.aviso("✓ " + p.d + " está bien"); }; setTimeout(function () { if ($("nC")) $("nC").focus(); }, 60);
    h.querySelector("#nOk").onclick = function () { var t = $("nC").value.trim(); if (t === "") return A.aviso("Escribe cuántos hay (0 si no queda)", true); var c = Math.max(0, M.leerCant(t)); if (c === p.s) return A.acciones.cuentaIgual(); this.disabled = true; A.registrar("conteo", { producto_id: p.i, contado: c, esperado: p.s, motivo: "Conteo desde el celular" }, "Quedan " + M.cant(c)).then(function () { A.cerrar(); if ($("res-contar")) A.refrescarProd("contar"); else A.pintar(); }, function () { }); };
  };

  // ===================== RESUMEN (del mes, lo calcula el computador) =====================
  var res = null, resDia = null;
  A.TITULOS.resumen = "Resumen";
  A.pantallas.resumen = function () { if (!resDia) resDia = A.hoy(); if (!res || res.dia !== resDia || res.neg !== N.negocio) { traer(); return '<div class="vacio"><b>⏳</b>Trayendo el resumen…</div>'; } return res.error ? '<div class="vacio"><b>📶</b>' + esc(res.error) + '</div><button class="btn" data-a="resOtra">🔄 Intentar otra vez</button>' : pintaRes(res.d); };
  function traer() { var d = resDia, n = N.negocio; N.resumen(d).then(function (r) { res = { dia: d, neg: n, d: r }; }, function (e) { res = { dia: d, neg: n, error: e.sinSenal ? "Sin señal: este día no se había visto antes en este celular." : e.message }; }).then(function () { if (A.pantalla === "resumen") A.pintar(); }); }
  A.acciones.resOtra = function () { res = null; A.pintar(); };
  A.acciones.resDia = function (x) { resDia = x.length > 3 ? x : A.mover(resDia, +x); if (resDia > A.hoy()) resDia = A.hoy(); A.pintar(); };
  A.acciones.resMes = function (x) { var d = new Date(resDia.slice(0, 8) + "01T12:00:00"); d.setMonth(d.getMonth() + (+x)); var u = M.diaDe(M.horaLocal(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12))); resDia = u > A.hoy() ? A.hoy() : u; A.pintar(); };
  function filas(t, l) { return l.length ? '<div class="card"><b>' + t + "</b>" + l.map(function (x) { return '<div class="fila"><span>' + esc(x[0]) + (x[2] ? "<small>" + esc(x[2]) + "</small>" : "") + '</span><b class="' + (x[3] || "") + '">' + x[1] + "</b></div>"; }).join("") + "</div>" : ""; }
  function pintaRes(r) {
    var mes = r.mes || [], d = r.dia, tv = 0, tu = 0, tf = 0, max = 0, con = 0, h, MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][+resDia.slice(5, 7) - 1];
    mes.forEach(function (x) { tv += x.ventas || 0; tu += x.utilidad || 0; tf += x.facturas || 0; if (x.ventas > 0) con++; max = Math.max(max, x.ventas || 0); });
    h = '<div class="dias"><button data-a="resMes" data-x="-1" aria-label="Mes anterior">◀</button><div class="d">' + MES + " " + resDia.slice(0, 4) + '</div><button data-a="resMes" data-x="1" aria-label="Mes siguiente"' + (resDia.slice(0, 7) >= A.hoy().slice(0, 7) ? ' disabled style="opacity:.3"' : "") + ">▶</button></div>";
    h += '<div class="vendido"><div class="e">Vendido en ' + MES + '</div><div class="n">' + M.plata(tv) + '</div><div class="q">' + tf + " ventas · te quedaron " + M.corto(tu) + (tv ? " (" + Math.round(tu * 100 / tv) + " %)" : "") + (con ? "<br>promedio " + M.corto(tv / con) + " por día" : "") + "</div></div>";
    if (mes.length) h += '<div class="card"><b>Día por día</b><p class="gris chico" style="margin:2px 0 6px">Toca una barra para ver ese día</p><div class="barras">' + mes.map(function (x) { return '<button data-a="resDia" data-x="' + x.fecha + '" class="' + (x.fecha === resDia ? "on" : "") + '" aria-label="' + A.fecha(x.fecha) + ": " + M.plata(x.ventas) + '" style="height:' + (max ? Math.max(3, x.ventas * 100 / max) : 3) + '%"></button>'; }).join("") + '</div><div class="ejes">' + mes.map(function (x, i) { return "<span>" + (i % 5 === 0 ? +x.fecha.slice(8) : "") + "</span>"; }).join("") + "</div></div>";
    h += '<h2 class="t"><span>' + A.fecha(resDia) + "</span></h2>";
    if (!d) return h + '<div class="vacio">No hay datos de este día.</div>';
    h += '<div class="mini"><div class="t-contado">Vendido<b>' + M.corto(d.ventas) + '</b></div><div class="t-abono">Te quedó<b>' + M.corto(d.utilidad) + '</b></div><div class="t-credito">Promedio<b>' + M.corto(d.ticket) + '</b></div><div class="t-compra">Compras<b>' + M.corto(d.compras) + "</b></div></div>";
    h += filas("¿Cuánto quedó?", [["Mercancía", M.plata(d.productos)], ["Servicios del taller", M.plata(d.servicios)], ["Lo que costó la mercancía", "−" + M.plata(d.costo), "", "neg"], ["Te quedó", M.plata(d.utilidad), "", d.utilidad >= 0 ? "pos" : "neg"]]);
    h += filas("Lo que más se vendió", (d.top || []).map(function (p) { return [p.n, M.plata(p.v), M.cant(p.c) + (p.t === "Servicio" ? " servicios" : " unidades · deja " + M.plata(p.u))]; }));
    h += filas("Cómo pagaron", Object.keys(d.por_medio || {}).map(function (k) { return [k, M.plata(d.por_medio[k])]; }));
    h += filas("Quién vendió", (d.vendedores || []).map(function (m) { return [m.n, M.plata(m.v), m.ventas + " ventas"]; }));
    h += filas("🛡️ Anulaciones y ajustes", (d.control || []).map(function (n) { return [n.tipo + " · " + n.detalle, M.plata(n.v), n.hora + (n.quien ? " · " + n.quien : "") + (n.motivo ? " · “" + n.motivo + "”" : ""), /anulad|faltaron/.test(n.tipo) ? "neg" : ""]; }));
    return h;
  }

  // ===================== MI GENTE (accesos de los empleados) =====================
  var PUEDE = [["venta", "Vender"], ["ver_trans", "Ver las ventas del día"], ["abono", "Recibir abonos"], ["ver_cartera", "Ver quién debe"], ["cliente", "Crear clientes"], ["gasto", "Anotar gastos"], ["ver_caja", "Ver la caja"], ["cierre_caja", "Cerrar la caja"], ["ver_inv", "Ver qué se está acabando"], ["producto", "Productos, fotos y conteo"], ["ingreso", "Registrar compras"], ["ver_prov", "Ver lo que se debe"]];
  var PLANT = { "🛒 Vendedor": ["venta", "ver_trans", "abono", "cliente"], "💵 Cajero": ["venta", "ver_trans", "abono", "ver_cartera", "cliente", "gasto", "ver_caja", "cierre_caja"], "📦 Bodega": ["ver_inv", "producto", "ingreso"], "👀 Solo mirar": ["ver_trans", "ver_cartera", "ver_caja", "ver_inv"] };
  var gente = null;
  A.TITULOS.accesos = "Mi gente";
  A.pantallas.accesos = function () {
    if (!gente || gente.neg !== N.negocio) { var n = N.negocio; N.funcion("cuentas", { accion: "listar", negocio_id: n }).then(function (r) { gente = { neg: n, l: r.accesos || [] }; }, function (e) { gente = { neg: n, l: [], error: e.sinSenal ? "Para esto sí se necesita señal." : e.message }; }).then(function () { if (A.pantalla === "accesos") A.pintar(); }); return '<div class="vacio"><b>⏳</b>Trayendo…</div>'; }
    if (gente.error) { var t = gente.error; gente = null; return '<div class="vacio"><b>📶</b>' + esc(t) + '</div><button class="btn" data-a="ir" data-x="accesos">🔄 Intentar otra vez</button>'; }
    var e = gente.l.filter(function (x) { return x.rol !== "dueno"; });
    return '<div class="aviso info" style="margin:0 0 6px">Cada empleado entra en su celular con su propio correo y solo ve lo que tú marques. Nunca ve costos ni ganancias.</div>' + (e.length ? e.map(function (x) { return '<button class="pers verde" data-a="acceso" data-x="' + esc(x.user_id) + '"><span class="m"><b>' + esc(x.nombre || x.correo) + "</b><small>" + esc(x.correo) + "<br>" + esc((x.permisos || []).map(function (p) { var q = PUEDE.filter(function (y) { return y[0] === p; })[0]; return q ? q[1].toLowerCase() : ""; }).filter(Boolean).join(", ")) + "</small></span><b>›</b></button>"; }).join("") : '<div class="vacio"><b>👷</b>Todavía no le has dado acceso a nadie.</div>') + '<button class="btn pri" data-a="acceso" style="margin-top:12px">➕ Darle acceso a alguien</button>';
  };
  A.acciones.acceso = function (id) {
    var x = id && gente.l.filter(function (y) { return y.user_id === id; })[0], per = x ? (x.permisos || []).slice() : PLANT["🛒 Vendedor"].slice();
    function cajas() { return '<div class="chips baja">' + PUEDE.map(function (p) { var s = per.indexOf(p[0]) >= 0; return '<button class="chip' + (s ? " on" : "") + '" data-a="acPer" data-x="' + p[0] + '">' + (s ? "✓ " : "") + p[1] + "</button>"; }).join("") + "</div>"; }
    var h = A.hoja(x ? "✏️ " + esc(x.nombre || x.correo) : "➕ Acceso nuevo", '<label class="c">Nombre<input id="gN" value="' + esc(x ? x.nombre : "") + '"></label>' + (x ? "" : '<label class="c">Correo<input id="gE" type="email" inputmode="email" autocomplete="off"></label>') + '<label class="c">' + (x ? "Contraseña nueva (vacío = la misma)" : "Contraseña (mínimo 6)") + '<input id="gK" autocomplete="new-password"></label><h2 class="t"><span>¿Qué hace en el negocio?</span></h2><div class="chips baja">' + Object.keys(PLANT).map(function (k) { return '<button class="chip" data-a="acPla" data-x="' + k + '">' + k + "</button>"; }).join("") + '</div><h2 class="t"><span>Puede…</span></h2><div id="gP">' + cajas() + "</div>", '<button class="btn pri" id="gOk">Guardar</button>' + (x ? '<button class="btn roj" id="gQuita">🚫 Quitarle el acceso</button>' : ""));
    A.acciones.acPer = function (p) { var i = per.indexOf(p); if (i >= 0) per.splice(i, 1); else per.push(p); $("gP").innerHTML = cajas(); };
    A.acciones.acPla = function (k) { per = PLANT[k].slice(); $("gP").innerHTML = cajas(); };
    function manda(d, dicho, b) { b.disabled = true; d.negocio_id = N.negocio; return N.funcion("cuentas", d).then(function (r) { gente = null; A.cerrarTodo(); A.pintar(); A.aviso("✓ " + dicho); return r; }, function (e) { b.disabled = false; A.aviso(e.sinSenal ? "Para esto sí se necesita señal" : e.message, true); throw e; }); }
    h.querySelector("#gOk").onclick = function () {
      var n = $("gN").value.trim(), k = $("gK").value, e = $("gE") ? $("gE").value.trim().toLowerCase() : ""; if (!n) return A.aviso("Escribe el nombre", true); if (!x && !/^\S+@\S+\.\S+$/.test(e)) return A.aviso("Escribe bien el correo", true); if ((!x || k) && k.length < 6) return A.aviso("La contraseña necesita mínimo 6 letras o números", true);
      if (x) { var d = { accion: "cambiar", user_id: x.user_id, nombre: n, permisos: per }; if (k) d.clave = k; manda(d, "Guardado", this).catch(function () { }); return; }
      manda({ accion: "crear", correo: e, clave: k, nombre: n, permisos: per }, "Acceso creado", this).then(function (r) {
        var t = "Hola, " + n + ". Ya puedes entrar a AutoFácil de " + A.v.config.negocio + " desde tu celular:\n" + location.href.split("#")[0].split("?")[0] + "\nCorreo: " + e + (r.existia ? "\n(con la contraseña que ya usas)" : "\nContraseña: " + k);
        A.hoja("✅ Mándale esto", '<pre style="white-space:pre-wrap;font:inherit;background:var(--f);padding:12px;border-radius:12px">' + esc(t) + "</pre>", '<a class="btn wa centro" style="display:block;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(t) + '">💬 Mandar por WhatsApp</a>');
      }, function () { });
    };
    var q = h.querySelector("#gQuita"); if (q) q.onclick = function () { A.preguntar("¿Quitarle el acceso?", esc(x.nombre || x.correo) + " ya no podrá entrar. Lo que registró se queda.", "Sí, quitar", function () { manda({ accion: "quitar", user_id: x.user_id }, "Ya no puede entrar", q).catch(function () { }); }, "roj"); };
  };
})();
