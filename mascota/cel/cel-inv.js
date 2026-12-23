// Sección "Inventario" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// Lo mismo que 📦 Productos e inventario del PC (VistaInventario + ProductosDatos): la lista con existencias, el resumen
// (inventario al costo, por pedir, en negativo), producto nuevo y editar (código, nombre, categoría, precio, costo, mínimo,
// activo), 🔢 conteo (ajuste), 🗑️ merma / uso con su motivo, el kardex de cada producto y los movimientos recientes.
// Rutas: /api/inv/productos, /api/inv/producto, /api/inv/movimientos (lecturas) y /api/inv/nuevo, /api/inv/editar,
// /api/inv/conteo, /api/inv/merma (escrituras = ops del celular sin el PC). Responden igual por el WiFi (ApiLocal.Inventario.cs)
// y en la nube (abajo, MotorNube.extender) con los items inv_producto, inv_kardex e inv_config.
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  var MOVS = 40;   // los últimos movimientos que se ven de un producto (ApiLocal.InvMovsPorProducto)

  // ===================== MOTOR DE LA NUBE =====================
  if (G.MotorNube) G.MotorNube.extender(function (x) {
    var h = x.h, n0 = h.n0, err = h.err, sinTildes = h.sinTildes;

    function cmp(a, b) { a = a == null ? "" : String(a); b = b == null ? "" : String(b); return a < b ? -1 : a > b ? 1 : 0; }   // como ORDER BY de SQLite
    function activo(v) { return !(v === false || v === "false" || v === 0); }
    function base(st) {
      var l = st.todos("inv_producto");
      if (l.length) return l;
      // un PC que todavía no sube inv_producto: lo de la venta (solo activos, sin costo)
      return st.todos("producto").map(function (p) { return { id: p.id, codigo: p.codigo, nombre: p.nombre, categoria: p.categoria, precio: p.precio, costo: 0, stock: p.stock, minimo: p.minimo, activo: true }; });
    }
    /** El producto como lo responde el PC (InvProductoJson). La existencia sale del item "producto" si lo hay (lo mueve el cobro). */
    function prodJson(st, inv) {
      var pv = st.get("producto", inv.id);
      var stock = pv ? n0(pv.stock) : n0(inv.stock), minimo = n0(inv.minimo);
      return { id: Number(inv.id), codigo: inv.codigo || "", nombre: inv.nombre, categoria: inv.categoria || "", precio: n0(inv.precio), costo: n0(inv.costo),
        stock: stock, minimo: minimo, bajo: minimo > 0 && stock <= minimo, activo: activo(inv.activo) };
    }
    function invDe(st, id) {
      var inv = st.get("inv_producto", id);
      if (inv) return inv;
      var p = st.get("producto", id);
      return p ? { id: p.id, codigo: p.codigo, nombre: p.nombre, categoria: p.categoria, precio: p.precio, costo: 0, stock: p.stock, minimo: p.minimo, activo: true } : null;
    }
    function obtener(st, d) {
      var id = n0(d.id), inv = id ? invDe(st, id) : null;
      if (!inv) throw err("Ese producto no existe.");
      return prodJson(st, inv);
    }
    function categorias(st) {
      var c = st.get("inv_config", "categorias"), l = (c && c.categorias || []).slice();
      base(st).forEach(function (p) {
        var k = String(p.categoria || "").trim();
        if (k && !l.some(function (y) { return String(y).toLowerCase() === k.toLowerCase(); })) l.push(k);
      });
      return l;
    }
    function movimientos(st, id) { var k = st.get("inv_kardex", id); return k && k.movimientos ? k.movimientos : []; }

    /** Deja el producto como quedó en el PC: inv_producto con todo y el item "producto" (el de la venta) si está activo. */
    function guardarEn(st, p) {
      var inv = st.mut("inv_producto", p.id) || st.poner("inv_producto", p.id, {});
      ["id", "codigo", "nombre", "categoria", "precio", "costo", "stock", "minimo", "activo"].forEach(function (k) { inv[k] = p[k]; });
      var pv = st.mut("producto", p.id);
      if (p.activo) {
        if (!pv) pv = st.poner("producto", p.id, {});
        pv.id = p.id; pv.codigo = p.codigo || null; pv.nombre = p.nombre; pv.categoria = p.categoria || null; pv.precio = p.precio;
        pv.stock = p.stock; pv.minimo = p.minimo; pv.bajo = p.minimo > 0 && p.stock <= p.minimo; pv.activo = true;
      } else if (pv) pv.activo = false;
    }
    /** Un renglón del kardex que todavía no aplica el PC (camino = true), al comienzo como en el PC (Id DESC). */
    function anotar(st, p, tipo, cantidad, detalle, c) {
      var k = st.mut("inv_kardex", p.id) || st.poner("inv_kardex", p.id, { productoId: p.id, movimientos: [] });
      k.movimientos = [{ id: 0, productoId: p.id, producto: p.nombre, fecha: h.iso(c.hecho), tipo: tipo, cantidad: cantidad, costo: n0(p.costo),
        saldo: p.stock, detalle: detalle, usuario: c.u.nombre || "", camino: true }].concat(k.movimientos || []).slice(0, MOVS);
    }
    function validar(st, p) {
      if (!String(p.nombre || "").trim()) throw err("Escribe el nombre del producto.");
      if (p.precio < 0 || p.costo < 0 || p.minimo < 0) throw err("El precio, el costo y el mínimo no pueden ser negativos.");
      p.nombre = String(p.nombre).trim();
      p.codigo = String(p.codigo == null ? "" : p.codigo).trim();
      p.categoria = String(p.categoria == null ? "" : p.categoria).trim();
      var otros = base(st).filter(function (y) { return Number(st.real(y.id)) !== Number(st.real(p.id)); });
      if (otros.some(function (y) { return String(y.nombre).toLowerCase() === p.nombre.toLowerCase(); })) throw err("Ya hay un producto que se llama " + p.nombre + ".");
      if (p.codigo) { var o = otros.filter(function (y) { return String(y.codigo || "") === p.codigo; })[0]; if (o) throw err("El código " + p.codigo + " ya lo tiene " + o.nombre + "."); }
    }

    x.LECTURAS["/api/inv/productos"] = function (st, d) {
      var bajos = d.bajos === true || d.bajos === "true" || d.bajos === "1", inactivos = d.inactivos === true || d.inactivos === "true" || d.inactivos === "1";
      var todos = base(st).map(function (p) { return prodJson(st, p); })
        .sort(function (a, b) { return cmp(a.categoria, b.categoria) || cmp(a.nombre, b.nombre); });
      var q = String(d.q || "").trim(), b = sinTildes(q);
      var l = todos.filter(function (p) {
        if (!inactivos && !p.activo) return false;
        if (q && !(sinTildes(p.nombre).indexOf(b) >= 0 || sinTildes(p.categoria).indexOf(b) >= 0 || String(p.codigo).toLowerCase() === q.toLowerCase())) return false;
        return !bajos || p.bajo;
      });
      var act = todos.filter(function (p) { return p.activo; }), valor = 0;
      act.forEach(function (p) { if (p.stock > 0) valor += p.stock * p.costo; });
      return {
        productos: l,
        resumen: { cantidad: act.length, valor: Math.round(valor * 100) / 100, bajos: act.filter(function (p) { return p.bajo; }).length, negativos: act.filter(function (p) { return p.stock < 0; }).length },
        categorias: categorias(st)
      };
    };
    x.LECTURAS["/api/inv/producto"] = function (st, d) {
      var p = obtener(st, d);
      return { producto: p, movimientos: movimientos(st, p.id).slice(0, MOVS), categorias: categorias(st) };
    };
    x.LECTURAS["/api/inv/movimientos"] = function (st, d) {
      var dias = Math.max(1, Math.min(31, n0(d.dias) || 7)), desde = new Date(); desde.setHours(0, 0, 0, 0); desde.setDate(desde.getDate() + 1 - dias);
      var dd = h.diaDe(desde), l = [];
      st.todos("inv_kardex").forEach(function (k) { (k.movimientos || []).forEach(function (m) { if (String(m.fecha || "").slice(0, 10) >= dd) l.push(m); }); });
      l.sort(function (a, b) {
        if (!!a.camino !== !!b.camino) return a.camino ? -1 : 1;
        return a.camino ? cmp(b.fecha, a.fecha) : n0(b.id) - n0(a.id);
      });
      return { dias: dias, movimientos: l.slice(0, 200) };
    };

    x.NUEVOS["/api/inv/nuevo"] = ["producto"];
    x.EFECTOS["/api/inv/nuevo"] = function (st, d, c) {
      var id = d._nuevo && d._nuevo.producto ? Number(d._nuevo.producto) : h.idNuevo();
      var p = { id: id, codigo: d.codigo, nombre: d.nombre, categoria: d.categoria, precio: h.leerPlata(d.precio), costo: h.leerPlata(d.costo),
        minimo: h.leerCantidad(d.minimo), stock: h.leerCantidad(d.stock), activo: true };
      validar(st, p);
      guardarEn(st, p);
      if (p.stock !== 0) anotar(st, p, "INICIAL", p.stock, "Existencia inicial", c);
      return prodJson(st, st.get("inv_producto", id));
    };
    x.EFECTOS["/api/inv/editar"] = function (st, d) {
      var p = obtener(st, d);
      if ("nombre" in d) p.nombre = d.nombre;
      if ("codigo" in d) p.codigo = d.codigo;
      if ("categoria" in d) p.categoria = d.categoria;
      if ("precio" in d) p.precio = h.leerPlata(d.precio);
      if ("costo" in d) p.costo = h.leerPlata(d.costo);
      if ("minimo" in d) p.minimo = h.leerCantidad(d.minimo);
      if (d.activo != null) p.activo = d.activo === true || d.activo === "true" || d.activo === "1";
      validar(st, p);
      guardarEn(st, p);
      return prodJson(st, st.get("inv_producto", p.id));
    };
    x.EFECTOS["/api/inv/conteo"] = function (st, d, c) {
      var p = obtener(st, d);
      if (d.contado == null || String(d.contado).trim() === "") throw err("Escribe cuántos contaste.");
      var contado = h.leerCantidad(d.contado);
      if (contado < 0) throw err("Lo contado no puede ser negativo.");
      // Con "esperado" (lo que se veía al contar) va la DIFERENCIA sobre la existencia de ahora, igual que el PC:
      // si entre el conteo y su aplicación se vendió o compró algo, eso no se borra.
      var conEsperado = d.esperado != null && String(d.esperado).trim() !== "";
      var dif = Math.round((contado - (conEsperado ? h.leerCantidad(d.esperado) : p.stock)) * 1000) / 1000;
      if (dif !== 0) {
        p.stock = Math.round((p.stock + dif) * 1000) / 1000;
        guardarEn(st, p);
        var m = String(d.motivo || "").trim();
        anotar(st, p, "AJUSTE", dif, "Conteo" + (m ? ": " + m : ""), c);
      }
      return { diferencia: dif, valor: Math.round(Math.abs(dif) * p.costo), producto: prodJson(st, invDe(st, p.id)) };
    };
    x.EFECTOS["/api/inv/merma"] = function (st, d, c) {
      var p = obtener(st, d), n = h.leerCantidad(d.cantidad), m = String(d.motivo || "").trim();
      if (n <= 0) throw err("Escribe cuánto salió.");
      if (!m) throw err("Escribe el motivo (se venció, se usó en el baño…).");
      p.stock = Math.round((p.stock - n) * 1000) / 1000;
      guardarEn(st, p);
      anotar(st, p, "MERMA", -n, m, c);
      return { cantidad: n, valor: Math.round(n * p.costo), producto: prodJson(st, invDe(st, p.id)) };
    };
  });

  // ===================== PANTALLAS =====================
  if (typeof document === "undefined") return;

  var TIPOS = { INICIAL: "📦 Inicial", COMPRA: "🛍️ Compra", VENTA: "💲 Venta", AJUSTE: "🔢 Conteo", MERMA: "🗑️ Merma / uso", ANULA_VENTA: "↩️ Venta anulada", ANULA_COMPRA: "↩️ Compra anulada" };
  var F = { q: "", bajos: false, inactivos: false };

  var CATS = [];   // las categorías que trajo la última lista (para el producto nuevo)
  /** Como Cantidad.Texto: "1.500", "2,5". */
  function canti(n) { n = Math.round((+n || 0) * 1000) / 1000; var p = String(Math.abs(n)).split("."); return (n < 0 ? "-" : "") + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (p[1] ? "," + p[1] : ""); }
  /** Como Cantidad.Leer: coma o punto decimal; "1.500" (puntos de a 3) son miles. */
  function leerCant(t) {
    var s = String(t == null ? "" : t).trim().replace(/ /g, ""), coma = s.lastIndexOf(","), punto = s.lastIndexOf(".");
    if (!s) return 0;
    if (coma >= 0 && punto >= 0) s = coma > punto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (coma >= 0) s = s.replace(",", ".");
    else if (punto >= 0 && s.split(".").length > 2) s = s.replace(/\./g, "");
    var v = Number(s); return isFinite(v) ? v : 0;
  }
  function cuando(iso) {
    var d = new Date(String(iso || "").replace(" ", "T")); if (isNaN(d)) return "";
    var hh = d.getHours(), h12 = hh % 12 === 0 ? 12 : hh % 12;
    return ("0" + d.getDate()).slice(-2) + "/" + ("0" + (d.getMonth() + 1)).slice(-2) + "/" + String(d.getFullYear()).slice(-2) + " " + h12 + ":" + ("0" + d.getMinutes()).slice(-2) + (hh < 12 ? " a. m." : " p. m.");
  }
  function margen(precio, costo) {
    precio = +precio || 0; costo = +costo || 0;
    if (precio <= 0) return "";
    var g = precio - costo, pct = Math.round(g / precio * 1000) / 10;
    return '<span class="' + (g < 0 ? "rojo" : "") + '" style="' + (g < 0 ? "" : "color:var(--verde)") + '">Gana ' + plata(g) + ' por unidad (' + String(pct).replace(".", ",") + ' %)</span>';
  }
  function stockHtml(p) {
    var st = p.stock < 0 ? 'class="rojo"' : p.bajo ? 'style="color:#b45309"' : '';
    return '<span ' + st + '>' + canti(p.stock) + ' und</span>';
  }
  function movHtml(m, conProducto) {
    var c = +m.cantidad || 0;
    return '<div class="hist"><div class="n"><b>' + esc(TIPOS[m.tipo] || m.tipo) + (conProducto ? ' · ' + esc(m.producto) : '') + (m.camino ? ' <small class="gris">⏳ en camino</small>' : '') + '</b>' +
      '<small>' + cuando(m.fecha) + (m.usuario ? ' · ' + esc(m.usuario) : '') + (m.detalle ? ' · ' + esc(m.detalle) : '') + '</small></div>' +
      '<div class="v" style="text-align:right"><span style="color:' + (c < 0 ? "var(--rojo)" : "var(--verde)") + '">' + (c > 0 ? "+" : "") + canti(c) + '</span><small class="gris" style="display:block;font-weight:400">queda ' + canti(m.saldo) + '</small></div></div>';
  }

  // ---------- la lista ----------
  G.pantallaProductos = function () {
    pantalla("Productos", "Existencias, conteos y mermas",
      '<div id="ik" class="kpis"></div>' +
      '<input class="buscar" id="iq" type="search" autocomplete="off" placeholder="🔍 Nombre, categoría o código" value="' + esc(F.q) + '">' +
      '<div class="chips"><button class="chip" id="ib">⚠️ Por pedir</button><button class="chip" id="ii">Ver inactivos</button><button class="chip" id="im">📜 Movimientos</button></div>' +
      '<div id="ipe"></div><div class="lista" id="il"><div class="vacio">Cargando…</div></div><div style="height:76px"></div>' +
      '<button class="fab" id="inu">➕ Producto nuevo</button>', function () { G.pantallaProductos(); });
    var t = null;
    var pintarChips = function () { document.getElementById("ib").className = "chip" + (F.bajos ? " on" : ""); document.getElementById("ii").className = "chip" + (F.inactivos ? " on" : ""); };
    var cargar = function () {
      api("/api/inv/productos", { q: F.q, bajos: F.bajos, inactivos: F.inactivos }).then(function (r) {
        var il = document.getElementById("il"); if (!il) return;
        var s = r.resumen; CATS = r.categorias || [];
        document.getElementById("ik").innerHTML = '<div><small>PRODUCTOS</small><b>' + s.cantidad + '</b></div><div><small>INVENTARIO AL COSTO</small><b>' + plata(s.valor) + '</b></div>' +
          '<div class="' + (s.bajos ? "mal" : "") + '" id="kb" style="cursor:pointer"><small>⚠️ POR PEDIR</small><b>' + s.bajos + '</b></div><div class="' + (s.negativos ? "mal" : "") + '"><small>EN NEGATIVO</small><b>' + s.negativos + '</b></div>';
        document.getElementById("kb").onclick = function () { F.bajos = !F.bajos; pintarChips(); cargar(); };
        var pe = document.getElementById("ipe");
        pe.innerHTML = F.bajos && r.productos.length ? '<button class="btn b-neu" id="iwa" style="margin-top:8px">💬 Mandar la lista para pedir por WhatsApp</button>' : '';
        if (F.bajos && r.productos.length) document.getElementById("iwa").onclick = function () { compartirPedido(r.productos); };
        il.innerHTML = r.productos.length ? r.productos.map(function (p) {
          return '<button class="item" data-ip="' + p.id + '" style="' + (p.activo ? "" : "opacity:.55") + '"><div class="n"><b>' + esc(p.nombre) + (p.activo ? '' : ' · inactivo') + '</b><small>' +
            [p.codigo, p.categoria, p.minimo ? "mínimo " + canti(p.minimo) : ""].filter(function (z) { return z; }).map(esc).join(" · ") + '</small></div>' +
            '<div class="v">' + stockHtml(p) + '<small>' + plata(p.precio) + '</small></div></button>'; }).join("")
          : '<div class="vacio">' + (F.bajos ? "No hay productos por pedir. 👍" : "No hay productos con eso.") + '</div>';
        todos(il, "[data-ip]", function (b) { b.onclick = function () { hojaProducto(+b.dataset.ip); }; });
      }, function (e) { toast(e.message, true); });
    };
    pintarChips();
    document.getElementById("iq").oninput = function () { F.q = this.value.trim(); clearTimeout(t); t = setTimeout(cargar, 250); };
    document.getElementById("ib").onclick = function () { F.bajos = !F.bajos; pintarChips(); cargar(); };
    document.getElementById("ii").onclick = function () { F.inactivos = !F.inactivos; pintarChips(); cargar(); };
    document.getElementById("im").onclick = function () { pantallaMovimientos(7); };
    document.getElementById("inu").onclick = function () { hojaEditar(null, CATS); };
    cargar();
  };

  function compartirPedido(l) {
    var txt = "📦 Productos para pedir:\n" + l.map(function (p) { return "• " + p.nombre + (p.codigo ? " (" + p.codigo + ")" : "") + ": hay " + canti(p.stock) + ", mínimo " + canti(p.minimo); }).join("\n");
    if (navigator.share) navigator.share({ text: txt }).catch(function () {});
    else location.href = "https://wa.me/?text=" + encodeURIComponent(txt);
  }

  // ---------- un producto ----------
  function hojaProducto(id) {
    api("/api/inv/producto", { id: id }).then(function (r) {
      var p = r.producto;
      var v = hoja('<h2>📦 ' + esc(p.nombre) + '</h2><small class="gris">' + [p.codigo ? "Código " + p.codigo : "", p.categoria].filter(function (z) { return z; }).map(esc).join(" · ") + (p.activo ? '' : ' · <b class="rojo">INACTIVO</b>') + '</small>' +
        '<div class="kpis"><div><small>HAY</small><b>' + stockHtml(p) + '</b></div><div><small>MÍNIMO (avisar)</small><b>' + (p.minimo ? canti(p.minimo) : "—") + '</b></div>' +
        '<div><small>PRECIO DE VENTA</small><b>' + plata(p.precio) + '</b></div><div><small>COSTO</small><b>' + plata(p.costo) + '</b></div></div>' +
        '<div class="nota">' + margen(p.precio, p.costo) + '</div>' +
        (p.stock < 0 ? '<div class="aviso">Está en negativo: se vendió más de lo que había registrado. Registra la compra o haz un conteo.</div>' : p.bajo ? '<div class="aviso">⚠️ Quedan pocos: hay que pedir.</div>' : '') +
        '<div class="botones3"><button class="btn b-neu" id="pe">✏️ Editar</button><button class="btn b-neu" id="pc">🔢 Conteo</button><button class="btn b-neu" id="pm">🗑️ Merma / uso</button></div>' +
        '<div class="titulo">📜 MOVIMIENTOS (KARDEX)</div>' +
        (r.movimientos.length ? r.movimientos.map(function (m) { return movHtml(m, false); }).join("") : '<div class="vacio">Sin movimientos en el último año.</div>'));
      q(v, "#pe").onclick = function () { v.remove(); hojaEditar(p, r.categorias); };
      q(v, "#pc").onclick = function () { v.remove(); hojaConteo(p); };
      q(v, "#pm").onclick = function () { v.remove(); hojaMerma(p); };
    }, function (e) { toast(e.message, true); });
  }

  // ---------- nuevo / editar ----------
  function campoNum(id, valor, ph) { return '<input id="' + id + '" inputmode="decimal" autocomplete="off" placeholder="' + (ph || "0") + '" value="' + (valor ? canti(valor) : "") + '">'; }
  function hojaEditar(p, cats) {
    var nuevo = !p;
    p = p || { codigo: "", nombre: "", categoria: "", precio: 0, costo: 0, minimo: 0, stock: 0, activo: true };
    var v = hoja('<h2>' + (nuevo ? "➕ Producto nuevo" : "✏️ " + esc(p.nombre)) + '</h2>' +
      '<label>NOMBRE</label><input id="en" value="' + esc(p.nombre) + '" placeholder="Champú antipulgas 500 ml">' +
      '<div class="fila"><div><label>CÓDIGO / BARRAS</label><input id="ec" value="' + esc(p.codigo) + '" placeholder="Opcional"></div>' +
      '<div><label>CATEGORÍA</label><input id="ek" list="ekl" value="' + esc(p.categoria) + '" placeholder="Escoge o escribe"><datalist id="ekl">' + (cats || []).map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + '</datalist></div></div>' +
      '<div class="fila"><div><label>PRECIO DE VENTA</label>' + campoPlata("ep", p.precio) + '</div><div><label>COSTO</label>' + campoPlata("eco", p.costo) + '</div></div>' +
      '<div class="nota" id="emg"></div>' +
      '<div class="fila"><div><label>MÍNIMO (avisar)</label>' + campoNum("emi", p.minimo) + '</div>' +
      (nuevo ? '<div><label>EXISTENCIA INICIAL</label>' + campoNum("est", 0) + '</div></div>'
             : '<div><label>HAY</label><input value="' + canti(p.stock) + '" disabled></div></div><small class="gris">Para cambiar lo que hay usa 🔢 Conteo.</small>' +
               '<label style="display:flex;gap:10px;align-items:center;font-size:16px;color:var(--osc);font-weight:600;margin-top:12px"><input type="checkbox" id="eac" style="width:24px;height:24px"' + (p.activo ? " checked" : "") + '> Activo (se vende)</label>') +
      '<button class="btn b-pri" id="eok" style="margin-top:14px">Guardar</button>');
    // el precio y el costo se mandan tal cual estaban si no se tocaron (el costo promedio puede tener centavos)
    var tocado = {};
    var leer = function (id, orig) { return tocado[id] ? String(num(q(v, "#" + id).value)) : String(orig || 0); };
    var calc = function () { q(v, "#emg").innerHTML = margen(+leer("ep", p.precio), +leer("eco", p.costo)); };
    ["ep", "eco"].forEach(function (id) { enlazarPlata(q(v, "#" + id), function () { tocado[id] = 1; calc(); }); });
    calc();
    q(v, "#eok").onclick = function () {
      var b = this;
      var d = { nombre: q(v, "#en").value, codigo: q(v, "#ec").value, categoria: q(v, "#ek").value, precio: leer("ep", p.precio), costo: leer("eco", p.costo), minimo: q(v, "#emi").value };
      if (nuevo) d.stock = q(v, "#est").value; else { d.id = p.id; d.activo = q(v, "#eac").checked; }
      b.disabled = true;
      api(nuevo ? "/api/inv/nuevo" : "/api/inv/editar", d).then(function (r) {
        vibrar(); toast(nuevo ? "✔ Producto creado" : "✔ Guardado"); v.remove();
        if (document.getElementById("il")) G.pantallaProductos();
        hojaProducto(r.id);
      }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  }

  // ---------- conteo y merma ----------
  function hojaConteo(p) {
    var v = hoja('<h2>🔢 Conteo de ' + esc(p.nombre) + '</h2><div class="aviso" style="background:var(--pricl);color:var(--pri2)">El sistema dice que hay <b>' + canti(p.stock) + '</b>. ¿Cuántos contaste?</div>' +
      '<label>CONTASTE</label><input id="cc" inputmode="decimal" autocomplete="off" style="font-size:24px;text-align:center"><div class="nota" id="cd"></div>' +
      '<label>MOTIVO (opcional)</label><input id="cm" placeholder="Conteo del mes, se encontró en bodega…">' +
      '<button class="btn b-pri" id="cok" style="margin-top:14px">Guardar conteo</button>');
    var cc = q(v, "#cc");
    cc.oninput = function () {
      var t = cc.value.trim(), dif = t === "" ? null : Math.round((leerCant(t) - p.stock) * 1000) / 1000;
      q(v, "#cd").innerHTML = dif == null ? "" : dif === 0 ? "Cuadra ✔" : '<span class="' + (dif < 0 ? "rojo" : "") + '">' + (dif > 0 ? "Sobran " : "Faltan ") + canti(Math.abs(dif)) + ' (' + plata(Math.abs(dif) * p.costo) + ' al costo)</span>';
    };
    setTimeout(function () { cc.focus(); }, 50);
    q(v, "#cok").onclick = function () {
      var b = this; b.disabled = true;
      api("/api/inv/conteo", { id: p.id, contado: cc.value, esperado: String(p.stock), motivo: q(v, "#cm").value }).then(function (r) {
        vibrar(); v.remove();
        toast(r.diferencia === 0 ? "✔ Cuadra: no cambió nada" : (r.diferencia > 0 ? "✔ Sobraban " : "✔ Faltaban ") + canti(Math.abs(r.diferencia)) + " (" + plata(r.valor) + " al costo)");
        if (document.getElementById("il")) G.pantallaProductos();
        hojaProducto(p.id);
      }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  }
  function hojaMerma(p) {
    var v = hoja('<h2>🗑️ Merma o uso de ' + esc(p.nombre) + '</h2><small class="gris">Lo que se venció, se dañó o se usó en el negocio (champú del baño…). Sale del inventario sin venderse. Hay ' + canti(p.stock) + '.</small>' +
      '<label>CUÁNTOS SALIERON</label><input id="mc" inputmode="decimal" autocomplete="off" style="font-size:24px;text-align:center"><div class="nota" id="mv"></div>' +
      '<label>MOTIVO</label><input id="mm" placeholder="Se venció, se usó en el baño…">' +
      '<div class="chips">' + ["Se venció", "Se dañó", "Se usó en el baño", "Se usó en la peluquería"].map(function (m) { return '<button class="chip" data-mm="' + esc(m) + '">' + esc(m) + '</button>'; }).join("") + '</div>' +
      '<button class="btn b-pri" id="mok" style="margin-top:10px;background:#ea580c">Registrar</button>');
    todos(v, "[data-mm]", function (b) { b.onclick = function () { q(v, "#mm").value = b.dataset.mm; }; });
    q(v, "#mc").oninput = function () { var n = leerCant(this.value); q(v, "#mv").innerHTML = n > 0 ? '<span class="rojo">Se pierden ' + plata(n * p.costo) + ' al costo · quedan ' + canti(p.stock - n) + '</span>' : ""; };
    setTimeout(function () { q(v, "#mc").focus(); }, 50);
    q(v, "#mok").onclick = function () {
      var b = this; b.disabled = true;
      api("/api/inv/merma", { id: p.id, cantidad: q(v, "#mc").value, motivo: q(v, "#mm").value }).then(function (r) {
        vibrar(); v.remove(); toast("✔ Registrado: salen " + canti(r.cantidad) + " (" + plata(r.valor) + ")");
        if (document.getElementById("il")) G.pantallaProductos();
        hojaProducto(p.id);
      }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  }

  // ---------- movimientos de todos ----------
  function pantallaMovimientos(dias) {
    pantalla("Movimientos del inventario", "De todos los productos",
      '<div class="chips">' + [[1, "Hoy"], [7, "7 días"], [31, "Un mes"]].map(function (x) { return '<button class="chip' + (x[0] === dias ? " on" : "") + '" data-d="' + x[0] + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      '<div id="ml"><div class="vacio">Cargando…</div></div>', function () { pantallaMovimientos(dias); });
    document.getElementById("atras").onclick = function () { G.pantallaProductos(); };
    todos(document, "[data-d]", function (b) { b.onclick = function () { pantallaMovimientos(+b.dataset.d); }; });
    api("/api/inv/movimientos", { dias: dias }).then(function (r) {
      var ml = document.getElementById("ml"); if (!ml) return;
      ml.innerHTML = r.movimientos.length ? r.movimientos.map(function (m) { return '<div data-mp="' + m.productoId + '">' + movHtml(m, true) + '</div>'; }).join("") : '<div class="vacio">Sin movimientos en estos días.</div>';
      todos(ml, "[data-mp]", function (b) { b.onclick = function () { hojaProducto(+b.dataset.mp); }; });
    }, function (e) { toast(e.message, true); });
  }
})();
