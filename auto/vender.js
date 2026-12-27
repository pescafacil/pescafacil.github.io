/* AutoFácil en el celular · VENDER (escoger → cobrar → tiquete) y el CATÁLOGO (con fotos, para mostrarle al cliente). */
(function () {
  "use strict";
  var A = window.App, M = window.Motor, N = window.LaNube, $ = A.$, esc = A.esc;

  // ===================== BUSCAR PRODUCTOS (igual en Vender, Catálogo, Compra y Contar) =====================
  // Se busca escribiendo la medida, el código o la marca; o tocando: Llantas → R15 → 185/65.
  var B = A.buscador = {};
  function bus(k) { return B[k] || (B[k] = { t: "", tipo: "", rin: 0, med: "", ver: 40 }); }
  function filtrados(k) {
    var b = bus(k), l = M.buscar(A.v.productos, b.t, b.tipo || null);
    if (k === "compra" || k === "contar") l = l.filter(function (p) { return p.s != null; });
    if (b.rin) l = l.filter(function (p) { return p.r === b.rin; });
    if (b.med) l = l.filter(function (p) { return p.me === b.med; });
    if (k === "vender" && !b.t && !b.tipo) {   // de entrada, lo que más se está vendiendo estos días
      var c = {}; Object.keys(A.v.dias).forEach(function (f) { A.v.dias[f].movs.forEach(function (m) { if (m.t === "venta" && !m.an) (m.ln || []).forEach(function (x) { c[x[0]] = (c[x[0]] || 0) + 1; }); }); });
      l = l.map(function (p, i) { return [p, c[p.i] || 0, i]; }).sort(function (x, y) { return y[1] - x[1] || x[2] - y[2]; }).map(function (x) { return x[0]; });
    }
    return l;
  }
  A.htmlBuscador = function (k, ph) {
    var b = bus(k);
    return '<div class="buscar"><input type="search" id="q-' + k + '" data-e="buscarProd" data-x="' + k + '" autocomplete="off" autocorrect="off" enterkeyhint="search" placeholder="' + (ph || "Medida, marca o código…") + '" value="' + esc(b.t) + '">' + (b.t ? '<button data-a="limpiarProd" data-x="' + k + '" aria-label="Borrar">✕</button>' : "") + '</div><div id="fil-' + k + '">' + filtros(k) + '</div><div id="res-' + k + '">' + resultados(k) + "</div>";
  };
  function chip(k, que, val, txt, on, cl) { return '<button class="chip ' + (cl || "") + (on ? " on" : "") + '" data-a="filProd" data-x="' + esc([k, que, val].join("|")) + '">' + esc(txt) + "</button>"; }
  function filtros(k) {
    var b = bus(k), h = '<div class="chips">' + chip(k, "tipo", "", "Todo", !b.tipo) + M.TIPOS.filter(function (t) { return t !== "Servicio" || k === "vender" || k === "catalogo"; }).map(function (t) { return chip(k, "tipo", t, M.ICONO_TIPO[t] + " " + { Llanta: "Llantas", Rin: "Rines", Lujo: "Lujos", Servicio: "Servicios" }[t], b.tipo === t); }).join("") + "</div>";
    if (b.tipo === "Llanta" || b.tipo === "Rin") {
      var r = {}, de = A.v.productos.filter(function (p) { return p.t === b.tipo; }); de.forEach(function (p) { if (p.r) r[p.r] = 1; });
      h += '<div class="chips">' + Object.keys(r).map(Number).sort(function (x, y) { return x - y; }).map(function (x) { return chip(k, "rin", x, "R" + String(x).replace(".", ","), b.rin === x, "med"); }).join("") + "</div>";
      if (b.rin && b.tipo === "Llanta") {
        var m = {}; de.forEach(function (p) { if (p.r === b.rin && p.me) m[p.me] = 1; }); var l = Object.keys(m).sort();
        if (l.length > 1) h += '<div class="chips">' + l.map(function (x) { return chip(k, "med", x, x.replace(/ R.*/, ""), b.med === x, "med"); }).join("") + "</div>";
      }
    }
    return h;
  }
  A.foto = function (p, cl) {
    var f = A.fotosAqui && A.fotosAqui[p.i] || (N.fotos[p.i] && p.fo ? N.fotos[p.i].datos : null);
    return f ? '<div class="f ' + (cl || "") + '"><img src="' + f + '" alt="" loading="lazy"></div>' : '<div class="f sin ' + (cl || "") + '">' + (M.ICONO_TIPO[p.t] || "📦") + "</div>";
  };
  A.hay = function (p) { if (p.s == null) return '<span class="hay" style="color:var(--az)">servicio</span>'; return p.s <= 0 ? '<span class="hay no">' + (p.s < 0 ? "en " + M.cant(p.s) : "agotado") + "</span>" : '<span class="hay' + (p.mi > 0 && p.s <= p.mi ? " poco" : "") + '">' + (p.s === 1 ? "queda 1" : "hay " + M.cant(p.s)) + "</span>"; };
  A.nombreCorto = function (p) { return [p.n && !p.me ? "" : p.n, p.ma, p.mo, p.ix].filter(Boolean).join(" ") || p.d; };
  function resultados(k) {
    var b = bus(k), l = filtrados(k), enC = {}; (A.venta && k === "vender" ? A.venta.lineas : k === "compra" && A.compra ? A.compra.lineas : []).forEach(function (x) { enC[x.producto_id] = (enC[x.producto_id] || 0) + x.cantidad; });
    if (!l.length) return '<div class="vacio"><b>🔍</b>No hay nada con eso.' + (A.puede("producto") && k !== "contar" ? '<br><br><button class="btn" data-a="nuevoProd" data-x="' + k + '">➕ Crear un producto nuevo</button>' : "") + "</div>";
    var may = k === "vender" && A.venta.mayorista;
    return '<div class="prods">' + l.slice(0, b.ver).map(function (p) {
      var c = enC[p.i] || enC["@" + p.pend];
      return '<button class="prod' + (c ? " en" : "") + '" data-a="tocarProd" data-x="' + k + "|" + p.i + '">' + A.foto(p) + (c ? '<span class="cu">' + M.cant(c) + "</span>" : "") + '<div class="x"><div class="me">' + esc(p.me || p.n || p.d) + '</div><div class="no">' + esc(p.me ? A.nombreCorto(p) : [p.ma, p.mo, p.ca].filter(Boolean).join(" ") || p.t) + "</div>" + A.hay(p) + '</div><div class="pr">' + (k === "compra" ? (A.dueno() && p.co ? "<small>costó " + M.plata(Math.round(p.co)) + "</small>" : "") : M.precio(p, may) ? M.plata(M.precio(p, may)) : "sin precio") + "</div></button>";
    }).join("") + "</div>" + (l.length > b.ver ? '<button class="btn" data-a="masProd" data-x="' + k + '" style="margin-top:10px">Ver más (' + (l.length - b.ver) + ")</button>" : "");
  }
  A.refrescarProd = function (k) { if ($("res-" + k)) { $("fil-" + k).innerHTML = filtros(k); $("res-" + k).innerHTML = resultados(k); } };
  A.escribe.buscarProd = function (t, i, k) { var b = bus(k); if (!b.t && t) { b.tipo = ""; b.rin = 0; b.med = ""; } b.t = t; b.ver = 40; A.refrescarProd(k); };
  A.acciones.limpiarProd = function (k) { bus(k).t = ""; A.pintar(); };
  A.acciones.masProd = function (k) { bus(k).ver += 60; A.refrescarProd(k); };
  A.acciones.filProd = function (x) {
    var p = x.split("|"), b = bus(p[0]); b.ver = 40;
    if (p[1] === "tipo") { b.tipo = p[2]; b.rin = 0; b.med = ""; } else if (p[1] === "rin") { b.rin = b.rin === +p[2] ? 0 : +p[2]; b.med = ""; } else b.med = b.med === p[2] ? "" : p[2];
    var y = {}; document.querySelectorAll("#fil-" + p[0] + " .chips").forEach(function (c, i) { y[i] = c.scrollLeft; });
    A.refrescarProd(p[0]);
    document.querySelectorAll("#fil-" + p[0] + " .chips").forEach(function (c, i) { c.scrollLeft = y[i] || 0; });
  };
  A.acciones.tocarProd = function (x) { var p = x.split("|"); ({ vender: agregar, catalogo: verProducto, compra: A.agregarCompra, contar: A.contarProd })[p[0]](p[1]); };

  // ===================== LA VENTA =====================
  function nueva() { return { paso: 1, lineas: [], cliente_id: null, mayorista: false, placa: "", nota: "", medio: "Efectivo", recibido: 0, partes: {}, reemplaza: null, corrige: "" }; }
  function clave() { return "af_venta_" + N.sesion().id + "_" + N.negocio; }
  A.alAbrir = function () { A.venta = nueva(); try { var g = JSON.parse(localStorage.getItem(clave()) || "null"); if (g && g.lineas && g.lineas.length) A.venta = Object.assign(nueva(), g); } catch (e) { } A.fotosAqui = {}; A.compra = null; };
  function guardar() { try { localStorage.setItem(clave(), JSON.stringify(A.venta)); } catch (e) { } }
  A.guardarVenta = guardar;
  function prod(id) { return M.producto(A.v, id); }
  function total() { return M.total(A.venta.lineas); }
  function limpiar() { A.venta = nueva(); guardar(); }

  function agregar(id) {
    var p = prod(id), v = A.venta; if (!p) return;
    var l = v.lineas.filter(function (x) { return String(x.producto_id) === String(p.i) && !x.descuento; })[0];
    if (l) l.cantidad = l.cantidad + 1; else v.lineas.push({ producto_id: p.i, nombre: p.d, cantidad: 1, precio: M.precio(p, v.mayorista), descuento: 0, aMano: false });
    guardar(); try { navigator.vibrate(15); } catch (e) { }
    A.refrescarProd("vender"); $("pieFijo").innerHTML = A.pies.vender(); 
    if (!M.precio(p, v.mayorista) && !l) editarLinea(v.lineas.length - 1);
  }

  A.TITULOS.vender = function () { return A.venta && A.venta.corrige ? "Corregir la " + A.venta.corrige : A.venta && A.venta.paso === 2 ? "Cobrar" : "¿Qué lleva?"; };
  A.pies.vender = function () {
    var v = A.venta; if (!v || !v.lineas.length) return "";
    if (v.paso === 2) return botonCobrar();
    var c = v.lineas.reduce(function (s, l) { return s + l.cantidad; }, 0);
    return '<button class="btn ver" data-a="aCobrar" style="display:flex;justify-content:space-between;align-items:center;font-size:19px"><span>🛒 ' + M.cant(c) + "</span><span>" + M.plata(total()) + "</span><span>Cobrar ›</span></button>";
  };
  A.pantallas.vender = function () {
    var v = A.venta; if (!v) return "";
    if (v.paso === 2 && !v.lineas.length) v.paso = 1;
    if (v.paso === 1) return (v.corrige ? '<div class="aviso info" style="margin:0 0 10px">✏️ Estás corrigiendo la venta <b>' + esc(v.corrige) + '</b>. <button class="chip" data-a="vaciar" style="margin-left:6px">Dejarla como estaba</button></div>' : "") + A.htmlBuscador("vender", "Escribe 1856515, marca o código…");
    return cobrar();
  };
  A.acciones.aCobrar = function () { A.venta.paso = 2; guardar(); A.pintar(); window.scrollTo(0, 0); };
  A.acciones.aEscoger = function () { A.venta.paso = 1; guardar(); A.pintar(); window.scrollTo(0, 0); };
  A.acciones.vaciar = function () { A.preguntar(A.venta.corrige ? "¿Dejar la venta como estaba?" : "¿Empezar de cero?", A.venta.corrige ? "No se cambia nada." : "Se quita todo lo que habías puesto.", "Sí", function () { limpiar(); A.cerrarTodo(); A.pintar(); }, "roj"); };

  function cobrar() {
    var v = A.venta, c = v.cliente_id ? M.cliente(A.v, v.cliente_id) : null, h = "";
    h += '<div class="card">' + v.lineas.map(function (l, i) {
      var p = prod(l.producto_id), falta = p && p.s != null && l.cantidad > p.s && !v.corrige;
      return '<div class="linea"><button class="m" data-a="linea" data-x="' + i + '"><b>' + esc(l.nombre) + "</b><small>" + M.plata(l.precio) + (l.descuento ? " · descuento " + M.plata(l.descuento) : "") + " · <u>cambiar</u></small>" + (falta ? '<small class="nar">⚠️ ' + (p.s <= 0 ? "no hay en bodega" : "solo hay " + M.cant(p.s)) + "</small>" : "") + '</button><span class="mas"><button data-a="menos" data-x="' + i + '" aria-label="Quitar uno">' + (l.cantidad <= 1 ? "🗑" : "−") + "</button><b>" + M.cant(l.cantidad) + '</b><button data-a="masUno" data-x="' + i + '" aria-label="Uno más">+</button></span></div>';
    }).join("") + '<div class="total"><span>Total</span><b>' + M.plata(total()) + '</b></div><button class="btn" data-a="aEscoger" style="margin-top:10px;min-height:46px;padding:9px">＋ Agregar algo más</button></div>';

    h += '<div class="card"><div class="partido"><button data-a="lista" data-x="0" class="' + (v.mayorista ? "" : "on") + '">Precio detal</button><button data-a="lista" data-x="1" class="' + (v.mayorista ? "on" : "") + '">Precio por mayor</button></div>';
    h += '<button class="fila" data-a="escogerCliente" data-x="venta" style="margin-top:8px"><span><b>👤 ' + (c ? esc(c.n) : "¿A nombre de quién?") + "</b><small>" + (c ? (c.s > 0 ? "debe " + M.plata(c.s) : "no debe nada") + (c.cu ? " · cupo " + M.plata(c.cu) : "") : "opcional · obligatorio si queda fiado") + "</small></span><b>" + (c ? "Cambiar" : "Escoger") + " ›</b></button>";
    h += '<input id="vPlaca" data-e="placa" placeholder="🚗 Placa del carro (opcional)" maxlength="10" autocapitalize="characters" value="' + esc(v.placa) + '"></div>';

    h += '<h2 class="t"><span>¿Cómo paga?</span></h2><div class="medios">' + M.MEDIOS.concat([M.CREDITO]).map(function (m) { return '<button data-a="medio" data-x="' + m + '" class="' + (v.medio === m ? "on" : "") + (m === M.CREDITO ? " fia" : "") + '"><i>' + M.ICONO[m] + "</i>" + (m === M.CREDITO ? "Fiado" : m) + "</button>"; }).join("") + '</div><button class="btn' + (v.medio === "Mixto" ? " osc" : "") + '" data-a="medio" data-x="Mixto" style="min-height:46px;padding:9px;margin-top:8px">🔀 Paga una parte y otra parte</button><div id="pago">' + pago() + "</div>";
    h += '<button class="btn" data-a="vaciar" style="margin-top:14px">🗑 Empezar de cero</button>';
    return h;
  }
  function pago() {
    var v = A.venta, t = total(), h = "";
    if (v.medio === "Efectivo") {
      var ops = [t]; [1000, 5000, 10000, 20000, 50000, 100000].forEach(function (b) { var x = Math.ceil(t / b) * b; if (x > t && ops.indexOf(x) < 0) ops.push(x); });
      h += '<div class="card"><b>¿Con cuánto paga?</b><div class="chips baja">' + ops.sort(function (a, b) { return a - b; }).slice(0, 5).map(function (o) { return '<button class="chip' + ((v.recibido || t) === o ? " on" : "") + '" data-a="recibe" data-x="' + o + '">' + (o === t ? "Completo" : M.plata(o)) + "</button>"; }).join("") + '</div><label class="c">Otro valor' + A.casillaPlata("vRec", v.recibido && ops.indexOf(v.recibido) < 0 ? v.recibido : 0, 'data-e="recibido"') + '</label><div id="vuelto">' + vuelto() + "</div></div>";
    } else if (v.medio === "Mixto") {
      h += '<div class="card"><b>Escribe cada parte</b><p class="gris chico" style="margin:4px 0">Toca "lo que falta" para completar.</p>' + M.MEDIOS.concat([M.CREDITO]).map(function (m) { return '<div class="fila" style="padding:5px 0"><span>' + M.ICONO[m] + " " + (m === M.CREDITO ? "Fiado" : m) + '</span><span style="display:flex;gap:6px;width:62%"><input id="mx-' + m + '" data-plata data-e="parte" data-x="' + m + '" inputmode="decimal" placeholder="0" style="text-align:right" value="' + (v.partes[m] ? M.ponerMiles(String(v.partes[m]).replace(".", ",")) : "") + '"><button class="chip" data-a="resto" data-x="' + m + '" style="border-radius:12px;padding:6px 9px;font-size:13px">lo que<br>falta</button></span></div>'; }).join("") + '<div id="faltaMx">' + faltaMx() + "</div></div>";
    } else if (v.medio === M.CREDITO) {
      var c = v.cliente_id && M.cliente(A.v, v.cliente_id);
      h += c ? '<div class="aviso">📒 ' + esc(c.n) + " queda debiendo <b>" + M.plata(debeAntes(c) + t) + "</b></div>" : '<button class="aviso" data-a="escogerCliente" data-x="venta">👤 Toca aquí para escoger a quién se le fía</button>';
    }
    return h;
  }
  /** Lo que debe hoy, sin contar la venta que se está corrigiendo (esa se anula). */
  function debeAntes(c) { var o = A.venta.reemplaza && M.mov(A.v, "V", A.venta.reemplaza); return M.r2(c.s - (o && !o.m.an && M.cliente(A.v, o.m.cid) === c ? o.m.cr || 0 : 0)); }
  function vuelto() { var v = A.venta, d = M.r2((v.recibido || total()) - total()); return d < 0 ? '<div class="vuelto falta">Faltan<b>' + M.plata(-d) + "</b></div>" : d > 0 ? '<div class="vuelto">Dale de vuelto<b>' + M.plata(d) + "</b></div>" : ""; }
  function sumaMx() { var p = A.venta.partes; return M.r2(Object.keys(p).reduce(function (s, k) { return s + (p[k] || 0); }, 0)); }
  function faltaMx() { var d = M.r2(total() - sumaMx()); return d > 0 ? '<div class="vuelto falta">Falta por repartir<b>' + M.plata(d) + "</b></div>" : d < 0 ? '<div class="vuelto falta">Se pasó por<b>' + M.plata(-d) + "</b></div>" : '<div class="vuelto">✓ Completo</div>'; }
  function botonCobrar() { var v = A.venta; return '<button class="btn ver" data-a="cobrar" style="font-size:20px;min-height:62px">' + (v.corrige ? "✓ Guardar la corrección" : v.medio === M.CREDITO ? "✓ Fiar " + M.plata(total()) : "✓ Cobrar " + M.plata(total())) + "</button>"; }
  function actualizarPago() { if ($("pago")) { $("pago").innerHTML = pago(); $("pieFijo").innerHTML = botonCobrar(); } guardar(); }

  A.escribe.placa = function (t) { A.venta.placa = t.toUpperCase(); guardar(); };
  A.escribe.recibido = function () { A.venta.recibido = A.valor("vRec"); guardar(); $("vuelto").innerHTML = vuelto(); };
  A.escribe.parte = function (t, i, m) { A.venta.partes[m] = M.leerPlata(i.value); guardar(); $("faltaMx").innerHTML = faltaMx(); };
  A.acciones.resto = function (m) { var p = A.venta.partes; p[m] = 0; p[m] = Math.max(0, M.r2(total() - sumaMx())); actualizarPago(); };
  A.acciones.recibe = function (x) { A.venta.recibido = +x === total() ? 0 : +x; actualizarPago(); };
  A.acciones.medio = function (m) { var v = A.venta; v.medio = m; v.recibido = 0; if (m === "Mixto") v.partes = {}; guardar(); var y = window.scrollY; A.pintar(); window.scrollTo(0, y); if (m === M.CREDITO && !v.cliente_id) A.acciones.escogerCliente("venta"); };
  A.acciones.menos = function (i) { var l = A.venta.lineas[i]; if (l.cantidad <= 1) A.venta.lineas.splice(i, 1); else l.cantidad = M.r2(l.cantidad - 1); if (l.descuento > M.bruto(l)) l.descuento = 0; cambioLineas(); };
  A.acciones.masUno = function (i) { A.venta.lineas[i].cantidad += 1; cambioLineas(); };
  function cambioLineas() { A.venta.recibido = 0; guardar(); var y = window.scrollY; A.pintar(); window.scrollTo(0, y); }
  A.acciones.lista = function (x) { ponerLista(x === "1"); cambioLineas(); };
  function ponerLista(m) { var v = A.venta; v.mayorista = m; v.lineas.forEach(function (l) { var p = prod(l.producto_id); if (p && !l.aMano) l.precio = M.precio(p, m); }); }
  A.acciones.linea = function (i) { editarLinea(+i); };
  function editarLinea(i) {
    var l = A.venta.lineas[i], h = A.hoja(esc(l.nombre), '<div class="casillas"><label class="c">Cantidad<input id="lCan" data-num inputmode="decimal" value="' + M.cant(l.cantidad).replace(/\./g, "") + '"></label><label class="c">Precio de cada uno' + A.casillaPlata("lPre", l.precio) + '</label><label class="c todo">Descuento a toda la línea' + A.casillaPlata("lDes", l.descuento) + "</label></div>", '<button class="btn pri" id="lOk">Listo</button>');
    h.querySelector("#lOk").onclick = function () {
      var c = M.leerCant($("lCan").value), p = A.valor("lPre"), d = A.valor("lDes");
      if (c <= 0) return A.aviso("La cantidad tiene que ser mayor que cero", true);
      if (d > M.r2(c * p)) return A.aviso("El descuento es más grande que lo que vale", true);
      if (p !== l.precio) l.aMano = true; l.cantidad = c; l.precio = p; l.descuento = d; A.cerrar(); cambioLineas();
    };
  }

  A.acciones.cobrar = function (x, b) {
    var v = A.venta, t = total(), c = v.cliente_id ? M.cliente(A.v, v.cliente_id) : null, pagos;
    if (!v.lineas.length) return A.aviso("Escoge al menos un producto", true);
    if (v.medio === "Mixto") { if (sumaMx() !== t) return A.aviso("Las partes no dan el total: revisa lo que falta", true); pagos = M.MEDIOS.concat([M.CREDITO]).filter(function (m) { return v.partes[m] > 0; }).map(function (m) { return { medio: m, monto: v.partes[m] }; }); if (!pagos.length) pagos = [{ medio: "Efectivo", monto: 0 }]; }
    else { if (v.medio === "Efectivo" && v.recibido && v.recibido < t) return A.aviso("Lo que entrega no alcanza", true); pagos = [{ medio: v.medio, monto: t }]; }
    var fia = pagos.reduce(function (s, p) { return s + (p.medio === M.CREDITO ? p.monto : 0); }, 0);
    if (fia > 0) {
      if (!c) { A.aviso("Para fiar escoge el cliente"); return A.acciones.escogerCliente("venta"); }
      if (c.cu > 0 && debeAntes(c) + fia > c.cu) return A.aviso(c.n + " tiene cupo de " + M.plata(c.cu) + " y ya debe " + M.plata(debeAntes(c)) + ": no le alcanza para fiar esto", true);
    }
    b.disabled = true;
    var vuelta = v.medio === "Efectivo" && v.recibido > t ? M.r2(v.recibido - t) : 0;
    A.registrar("venta", { cliente_id: v.cliente_id, mayorista: v.mayorista, placa: v.placa.trim(), nota: v.nota, recibido: v.recibido || 0, reemplaza: v.reemplaza, pagos: pagos,
      lineas: v.lineas.map(function (l) { return { producto_id: l.producto_id, cantidad: l.cantidad, precio: l.precio, descuento: l.descuento || 0 }; }) }).then(function (ref) {
      A.ultimaVenta = { k: "@" + ref, m: A.buscarMov("@" + ref) };
      var corr = v.corrige; limpiar(); bus("vender").t = ""; bus("vender").tipo = ""; A.pantalla = "hoy"; A.dia = A.hoy(); A.pintar(); window.scrollTo(0, 0);
      A.hoja(corr ? "Corregida" : "¡Vendido!", '<div class="listo"><div class="ch">✅</div><div class="n">' + M.plata(t) + "</div>" + (vuelta ? '<div class="vuelto">Dale de vuelto<b>' + M.plata(vuelta) + "</b></div>" : "") + (fia ? '<div class="aviso">📒 ' + esc(c.n) + " queda debiendo <b>" + M.plata((M.cliente(A.v, c.i) || c).s) + "</b></div>" : "") + (N.senal ? "" : '<p class="gris">📶 Quedó guardada en el celular: se manda sola cuando haya señal.</p>') + "</div>",
        '<button class="btn wa" data-a="tiquete" data-x="@' + ref + '">🧾 Mandar o imprimir el tiquete</button><button class="btn pri" data-a="otraVenta">＋ Otra venta</button><button class="btn" data-a="cerrar">Listo</button>');
    }, function () { b.disabled = false; });
  };
  A.acciones.otraVenta = function () { A.ir("vender"); };

  /** Trae una venta al carrito para corregirla (queda en su mismo día; la original se anula sola). */
  function cargar(m) {
    var v = nueva(); v.paso = 2; v.cliente_id = m.cid || null; v.mayorista = !!m.m; v.placa = m.pl || ""; v.nota = m.no || "";
    v.lineas = (m.ln || []).map(function (l) { return { producto_id: l[0], nombre: l[1], cantidad: l[2], precio: l[3], descuento: l[4] || 0, aMano: true }; });
    var pg = m.pg || []; if (pg.length > 1) { v.medio = "Mixto"; pg.forEach(function (p) { v.partes[p[0]] = (v.partes[p[0]] || 0) + p[1]; }); } else if (pg.length) v.medio = pg[0][0];
    return v;
  }
  function traer(v) { var si = function () { A.venta = v; guardar(); A.ir("vender"); }; if (A.venta.lineas.length) A.preguntar("Tienes otra venta empezada", "Si sigues, se quita lo que habías puesto.", "Seguir", si); else si(); }
  A.acciones.corregirVenta = function (k) { var m = A.buscarMov(k), v = cargar(m); v.reemplaza = m.id; v.corrige = m.n; A.cerrarTodo(); traer(v); };
  A.acciones.rehacerVenta = function (ref) {
    var o = N.ops().filter(function (x) { return x.ref === ref; })[0]; if (!o) return; var d = o.datos, v = nueva(), orig = d.reemplaza && M.mov(A.v, "V", d.reemplaza);
    v.paso = 2; v.cliente_id = d.cliente_id && M.cliente(A.v, d.cliente_id) ? d.cliente_id : null; v.mayorista = d.mayorista; v.placa = d.placa || ""; if (orig && !orig.m.an) { v.reemplaza = d.reemplaza; v.corrige = orig.m.n; }
    v.lineas = (d.lineas || []).filter(function (l) { return prod(l.producto_id); }).map(function (l) { return { producto_id: l.producto_id, nombre: prod(l.producto_id).d, cantidad: l.cantidad, precio: l.precio, descuento: l.descuento || 0, aMano: true }; });
    N.olvidarError(ref); A.cerrarTodo(); traer(v);
  };

  A.acciones.tiquete = function (k) {
    var m = A.buscarMov(k) || (A.ultimaVenta && A.ultimaVenta.k === k ? A.ultimaVenta.m : null); if (!m) return A.aviso("Ese tiquete ya está en el computador: pídelo allá.", true); var cf = A.v.config, c = m.cid ? M.cliente(A.v, m.cid) : null, ef = (m.pg || []).filter(function (p) { return p[0] === "Efectivo"; })[0];
    window.TiqueteCel.mostrar({ numero: m.n, provisional: !!m.pend, fecha: m.f, cajero: m.q, cliente: m.cli, documento: m.doc, telefono: c && c.tel, placa: m.pl, total: m.to, nota: m.no, estado: m.an ? "Anulada" : "", motivo: m.mo,
      lineas: (m.ln || []).map(function (l) { return { nombre: l[1], cantidad: l[2], precio: l[3], descuento: l[4] || 0, valor: M.r2(M.r2(l[2] * l[3]) - (l[4] || 0)) }; }),
      pagos: (m.pg || []).map(function (p) { return { medio: p[0], monto: p[1] }; }), recibido: m.re || 0, cambio: ef && m.re > ef[1] ? M.r2(m.re - ef[1]) : 0, fiado: m.cr || 0, saldo: c && m.cr ? c.s : null },
      { negocio: cf.negocio, nit: cf.nit, direccion: cf.dir, telefono: cf.tel, titulo: cf.titulo, pie: cf.pie });
  };

  // ===================== CATÁLOGO =====================
  A.pantallas.catalogo = function () { return A.htmlBuscador("catalogo") + (A.puede("producto") ? '<button class="btn" data-a="nuevoProd" data-x="catalogo" style="margin-top:12px">➕ Producto nuevo</button>' : ""); };
  function verProducto(id) {
    var p = prod(id); if (!p) return; var x = ' data-x="' + p.i + '"', h = A.foto(p, "foto1").replace('<img ', '<img class="foto1" ');
    if (/class="f sin/.test(h)) h = "";
    h += '<div class="debe"><div class="n nar">' + (p.p1 ? M.plata(p.p1) : "sin precio") + "</div>" + (p.p2 ? '<div class="gris">por mayor ' + M.plata(p.p2) + "</div>" : "") + A.hay(p) + "</div>";
    var f = [["Código", p.c], ["Medida", p.me], ["Marca", p.ma], ["Modelo", p.mo], ["Índice", p.ix], ["Para", p.ve], ["Acabado", p.ac], ["Categoría", p.ca]];
    if (A.dueno() && p.s != null) { f.push(["Costo", p.co ? M.plata(p.co) : "sin costo"]); if (p.co && p.p1) f.push(["Te deja (detal)", M.plata(p.p1 - p.co) + " · " + Math.round((p.p1 - p.co) * 100 / p.p1) + " %"]); }
    if (p.mi) f.push(["Avisar cuando queden", M.cant(p.mi)]);
    h += '<div class="card" style="padding:0">' + f.filter(function (y) { return y[1]; }).map(function (y) { return '<div class="fila"><span class="gris">' + y[0] + "</span><b>" + esc(y[1]) + "</b></div>"; }).join("") + "</div>" + (p.fotoPend || p.pend ? '<div class="aviso">⏳ Los cambios de este producto van en camino al computador.</div>' : "");
    A.hoja(esc(p.d), h, '<button class="btn pri" data-a="vitrina"' + x + '>🙋 Mostrar al cliente</button><div class="btns" style="margin-top:9px">' + (A.puede("venta") ? '<button class="btn ver" data-a="venderEste"' + x + ">🛒 Vender</button>" : "") + (A.puede("producto") ? '<button class="btn" data-a="tomarFoto"' + x + ">📷 Foto</button>" + '<button class="btn" data-a="editarProd"' + x + ">✏️ Precio y datos</button>" + (p.s != null ? '<button class="btn" data-a="contarEste"' + x + ">🔢 Contar</button>" : "") : "") + "</div>");
  }
  A.acciones.verProd = verProducto;
  A.acciones.contarEste = function (id) { A.cerrar(); A.contarProd(id); };
  A.acciones.venderEste = function (id) { A.cerrarTodo(); if (A.venta.paso === 2 && !A.venta.corrige) A.venta.paso = 1; A.ir("vender"); agregar(id); A.aviso("Agregado a la venta"); };
  /** Pantalla para voltear el celular hacia el cliente: foto grande y precio. Se pasa al siguiente deslizando. */
  A.acciones.vitrina = function (id) {
    A.cerrarTodo(); var l = filtrados("catalogo"), i = Math.max(0, l.findIndex(function (p) { return String(p.i) === String(id); })), d = document.createElement("div"); d.className = "vitrina";
    if (!l.length) l = [prod(id)];
    function pinta() { var p = l[i]; d.innerHTML = '<button class="x" data-a="cerrar" aria-label="Cerrar">✕</button>' + A.foto(p).replace(" sin", "").replace(' loading="lazy"', "") + '<div class="t"><div class="me">' + esc(p.me || p.n || p.d) + '</div><div class="gris" style="font-size:18px">' + esc(A.nombreCorto(p)) + '</div><div class="pr">' + (p.p1 ? M.plata(p.p1) : "Pregunte el precio") + "</div>" + (p.s == null ? "" : p.s > 0 ? '<b class="pos">✓ Disponible</b>' : '<b class="nar">Por encargo</b>') + (l.length > 1 ? '<div class="btns"><button class="btn" id="vAnt">‹ Anterior</button><button class="btn" id="vSig">Siguiente ›</button></div>' : "") + "</div>"; if (l.length > 1) { d.querySelector("#vAnt").onclick = function () { mueve(-1); }; d.querySelector("#vSig").onclick = function () { mueve(1); }; } }
    function mueve(n) { i = (i + n + l.length) % l.length; pinta(); }
    var x0 = null; d.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true }); d.addEventListener("touchend", function (e) { if (x0 == null) return; var dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60 && l.length > 1) mueve(dx < 0 ? 1 : -1); });
    pinta(); A.capa(d);
  };

  // ---------- fotos ----------
  function reducir(archivo) {
    return new Promise(function (ok, mal) {
      var u = URL.createObjectURL(archivo), i = new Image();
      i.onload = function () { var k = Math.min(1, 1100 / Math.max(i.width, i.height)), c = document.createElement("canvas"); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); var q = 0.8, d = c.toDataURL("image/jpeg", q); while (d.length > 600000 && q > 0.35) { q -= 0.12; d = c.toDataURL("image/jpeg", q); } ok(d); };
      i.onerror = function () { URL.revokeObjectURL(u); mal(new Error("Esa foto no se pudo abrir")); }; i.src = u;
    });
  }
  A.pedirFoto = function (camara) {
    return new Promise(function (ok, mal) { var f = document.createElement("input"); f.type = "file"; f.accept = "image/*"; if (camara) f.setAttribute("capture", "environment"); f.style.display = "none"; document.body.appendChild(f); f.onchange = function () { var a = f.files[0]; f.remove(); if (a) reducir(a).then(ok, mal); }; f.click(); });
  };
  A.acciones.tomarFoto = function (id) {
    var h = A.hoja("📷 Foto del producto", '<p>La foto nueva queda de primera en el catálogo.</p>', '<button class="btn pri" id="fC">📷 Tomarla ahora</button><button class="btn" id="fG">🖼️ Escogerla de la galería</button>');
    function va(cam) { A.pedirFoto(cam).then(function (d) { A.cerrarTodo(); A.fotosAqui[prod(id).i] = d; return A.registrar("foto", { producto_id: prod(id).i, foto: d }, "Foto guardada").then(function () { A.pintar(); }); }).catch(function (e) { A.aviso(e.message, true); }); }
    h.querySelector("#fC").onclick = function () { va(true); }; h.querySelector("#fG").onclick = function () { va(false); };
  };

  // ---------- producto nuevo / corregir ----------
  A.acciones.nuevoProd = function (k) { formProducto(null, k); };
  A.acciones.editarProd = function (id) { A.cerrar(); formProducto(prod(id)); };
  function formProducto(p, desde) {
    var e = p ? Object.assign({}, p) : { t: "Llanta" }, foto = null, b = desde && bus(desde), med = b && M.leerMedida(b.t);
    if (!p && b) { if (b.tipo) e.t = b.tipo; if (med) { e.t = "Llanta"; e.an = med.ancho; e.pe = med.perfil; e.r = med.rin; } else if (b.t && e.t !== "Llanta") e.n = b.t; if (b.rin) e.r = b.rin; }
    function num(x) { return x ? String(x).replace(".", ",") : ""; }
    function cas(id, t, v, op) { return '<label class="c' + (op && op.todo ? " todo" : "") + '">' + t + '<input id="' + id + '" value="' + esc(v || "") + '" autocomplete="off" ' + (op && op.num ? 'data-num inputmode="decimal"' : "") + (op && op.ph ? ' placeholder="' + op.ph + '"' : "") + "></label>"; }
    function cuerpo() {
      var h = p ? "" : '<div class="medios" style="grid-template-columns:repeat(4,1fr)">' + M.TIPOS.map(function (t) { return '<button data-t="' + t + '" class="' + (e.t === t ? "on" : "") + '"><i>' + M.ICONO_TIPO[t] + "</i>" + t + "</button>"; }).join("") + "</div>";
      if (e.t === "Llanta") h += '<div class="casillas tres">' + cas("pAn", "Ancho", num(e.an), { num: 1, ph: "185" }) + cas("pPe", "Perfil", num(e.pe), { num: 1, ph: "65" }) + cas("pR", "Rin", num(e.r), { num: 1, ph: "15" }) + "</div>";
      if (e.t === "Rin") h += '<div class="casillas tres">' + cas("pR", "Rin", num(e.r), { num: 1, ph: "15" }) + cas("pAr", "Ancho", num(e.ar), { num: 1, ph: "7" }) + cas("pBa", "Huecos", e.ba, { ph: "4X100" }) + "</div>";
      if (e.t === "Lujo" || e.t === "Servicio" || e.n) h += cas("pN", "Nombre", e.n, { ph: e.t === "Servicio" ? "Alineación" : "Tapetes universales" });
      if (e.t !== "Servicio") h += '<div class="casillas">' + cas("pMa", "Marca", e.ma) + cas("pMo", e.t === "Rin" ? "Modelo o color" : "Modelo", e.mo) + "</div>";
      h += '<div class="casillas"><label class="c">Precio detal' + A.casillaPlata("pP1", e.p1) + '</label><label class="c">Precio por mayor' + A.casillaPlata("pP2", e.p2) + "</label></div>";
      if (e.t !== "Servicio") h += '<div class="casillas">' + (p ? "" : cas("pSt", "¿Cuántos hay?", num(e.s), { num: 1, ph: "0" }) + (A.dueno() ? '<label class="c">¿Cuánto te costó?' + A.casillaPlata("pCo", e.co) + "</label>" : "")) + cas("pMi", "Avísame cuando queden", num(e.mi), { num: 1, ph: "4" }) + "</div>";
      if (!p) h += '<button class="btn" id="pFo" style="margin-top:14px">' + (foto ? "✓ Foto lista · cambiar" : "📷 Ponerle foto") + "</button>" + (foto ? '<img class="foto1" style="margin-top:10px" src="' + foto + '">' : "");
      return h;
    }
    function leer() { var g = function (i) { return $(i) ? $(i).value.trim() : null; }, n = function (i) { return $(i) ? M.leerCant($(i).value) : null; }; [["pAn", "an", 1], ["pPe", "pe", 1], ["pR", "r", 1], ["pAr", "ar", 1], ["pBa", "ba"], ["pN", "n"], ["pMa", "ma"], ["pMo", "mo"], ["pSt", "s", 1], ["pMi", "mi", 1]].forEach(function (c) { if ($(c[0])) e[c[1]] = c[2] ? n(c[0]) : g(c[0]); }); e.p1 = A.valor("pP1"); e.p2 = A.valor("pP2"); if ($("pCo")) e.co = A.valor("pCo"); }
    var h = A.hoja(p ? "✏️ " + esc(p.d) : "➕ Producto nuevo", "", '<button class="btn pri" id="pOk">Guardar</button>');
    function pinta() {
      A.cambiarHoja(h, cuerpo());
      Array.prototype.forEach.call(h.querySelectorAll("[data-t]"), function (x) { x.onclick = function () { leer(); e.t = x.getAttribute("data-t"); pinta(); }; });
      var f = h.querySelector("#pFo"); if (f) f.onclick = function () { leer(); A.pedirFoto(false).then(function (d) { foto = d; pinta(); }).catch(function (x) { A.aviso(x.message, true); }); };
    }
    pinta();
    h.querySelector("#pOk").onclick = function () {
      leer(); var mal = e.t === "Llanta" && (!e.r || e.r > 30) ? "Escribe el rin de la llanta (13, 15, 17,5…)" : e.t === "Llanta" && e.an && (e.an < 80 || e.an > 450) ? "El ancho va en milímetros (185, 265…)" : e.t === "Llanta" && !e.an && !e.n ? "Escribe el ancho de la llanta (185)" : e.t === "Llanta" && e.pe > 100 ? "El perfil va de 25 a 95" : e.t === "Rin" && (!e.r || e.r > 30) ? "Escribe el diámetro del rin" : e.t === "Rin" && e.ar > 20 ? "El ancho del rin va en pulgadas (6, 7, 8,5…)" : (e.t === "Lujo" || e.t === "Servicio") && !e.n ? "Escribe el nombre" : e.p2 > 0 && e.p1 > 0 && e.p2 > e.p1 ? "El precio por mayor no puede ser más alto que el detal" : "";
      if (mal) return A.aviso(mal, true);
      var d = { nombre: e.n || "", marca: e.ma || "", modelo: e.mo || "", detal: e.p1, mayor: e.p2, minimo: e.mi || 0, ancho: Math.round(e.an || 0), perfil: Math.round(e.pe || 0), rin: e.r || 0, ancho_rin: e.ar || 0, barrenacion: e.ba || "" };
      if (p) { d.producto_id = p.i; var campo = { nombre: "n", marca: "ma", modelo: "mo", detal: "p1", mayor: "p2", minimo: "mi", ancho: "an", perfil: "pe", rin: "r", ancho_rin: "ar", barrenacion: "ba" }; Object.keys(campo).forEach(function (k) { if ((p[campo[k]] || (typeof d[k] === "number" ? 0 : "")) === d[k]) delete d[k]; }); if (Object.keys(d).length === 1) { A.cerrar(); return; } }
      else { d.tipo = e.t; d.stock = e.t === "Servicio" ? 0 : e.s || 0; d.costo = e.co || 0; }
      this.disabled = true;
      A.registrar("producto", d, p ? "Producto corregido" : "Producto creado").then(function (ref) {
        A.cerrar(); if (p) return A.pintar();
        if (foto) { A.fotosAqui["@" + ref] = foto; A.registrar("foto", { producto_id: "@" + ref, foto: foto }).catch(function () { }); }
        if (desde === "vender") { bus("vender").t = ""; agregar("@" + ref); } else if (desde === "compra") { bus("compra").t = ""; A.agregarCompra("@" + ref); }
        A.pintar();
      }).catch(function () { });
    };
  }
  A.formProducto = formProducto;
})();
