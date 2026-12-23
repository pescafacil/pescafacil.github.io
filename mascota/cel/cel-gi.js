// Sección "GastosInformes" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// 💸 Gastos: ver por día / semana / mes / rango y por categoría, registrar (de la caja o por fuera, también de otro día) y anular.
// 📊 Informe (solo el administrador): el día, la semana, el mes o un rango con todo lo de la pantalla de Informes del PC,
// comparado con el período anterior. Rutas: /api/gi/gastos, /api/gi/gasto, /api/gi/gasto/anular, /api/gi/informe.
(function () {
  "use strict";
  var VENTANA = 62;   // días de informe y gastos que el PC deja en la nube

  // ======================= MODO NUBE (el PC apagado) =======================
  if (window.MotorNube) MotorNube.extender(function (x) {
    var h = x.h, n0 = h.n0, err = h.err;
    var DE_CAJA = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia"];
    var MEDIOS = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia", "Fiado"];
    var CAT_GASTO = ["Arriendo", "Servicios públicos", "Nómina", "Insumos del baño", "Veterinaria", "Aseo", "Transporte", "Publicidad", "Mantenimiento", "Impuestos", "Otros"];

    function hoyD() { return h.diaDe(new Date()); }
    function mas(dia, n) { var d = h.fecha(dia); d.setDate(d.getDate() + n); return h.diaDe(d); }
    function entre(a, b) { return Math.round((h.fecha(b) - h.fecha(a)) / 86400000); }
    function finDeMes(dia) { var d = h.fecha(dia); return h.diaDe(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
    function abierto(t) { return t && (t.abierto === true || t.abierto === "true"); }
    function abiertos(st) { return st.todos("turnocaja").filter(abierto); }

    /** Igual que RangoGi del PC. */
    function rango(d, desdeFabrica) {
      var hayDesde = !!(d.desde && h.fecha(d.desde));
      var desde = hayDesde ? h.diaTexto(d.desde) : desdeFabrica;
      var hasta = d.hasta && h.fecha(d.hasta) ? h.diaTexto(d.hasta) : (hayDesde ? desde : hoyD());
      if (hasta < desde) { var t = desde; desde = hasta; hasta = t; }
      if (entre(desde, hasta) > 731) throw err("Escoge un rango de máximo dos años.");
      return { desde: desde, hasta: hasta };
    }
    function turnoDe(st, d, u) {
      var id = st.real(n0(d.turno)), ab = abiertos(st), t;
      if (id) t = ab.filter(function (y) { return Number(y.id) === id; })[0];
      else t = ab.filter(function (y) { return Number(y.usuarioId) === u.id; })[0] || (ab.length === 1 ? ab[0] : null);
      if (!t) {
        if (id) throw err("Esa caja ya se cerró: escoge otra o abre la tuya.");
        throw err(ab.length === 0 ? "No hay ninguna caja abierta. Ábrela en 💰 Caja (con la base en efectivo)." : "Escoge en qué caja va.");
      }
      return t;
    }
    function tcMut(st, id) {
      var t = st.mut("turnocaja", id); if (!t) return null;
      t.resumen = t.resumen || { abonos: 0, ingresos: 0, egresos: 0, porMedio: [], esperado: [] };
      t.resumen.esperado = t.resumen.esperado || []; t.movimientos = t.movimientos || [];
      return t;
    }
    function informeMut(st, dia) {
      var i = st.mut("informe", dia);
      if (!i) i = st.poner("informe", dia, { desde: dia, hasta: dia, facturas: 0, ventas: 0, servicios: 0, productos: 0, descuentos: 0, costo: 0, bruta: 0, gastos: 0,
        utilidad: 0, compras: 0, fiado: 0, abonos: 0, mascotas: 0, porMedio: [], topServicios: [], topProductos: [], gastosCat: [], porDia: [] });
      ["porMedio", "topServicios", "topProductos", "gastosCat", "porDia"].forEach(function (k) { i[k] = i[k] || []; });
      return i;
    }
    function gastoAlInforme(st, dia, cat, monto) {
      var inf = informeMut(st, dia);
      inf.gastos = n0(inf.gastos) + monto; inf.utilidad = n0(inf.utilidad) - monto;
      var g = inf.gastosCat.filter(function (y) { return y.categoria === cat; })[0];
      if (!g) inf.gastosCat.push(g = { categoria: cat, valor: 0 });
      g.valor = n0(g.valor) + monto;
      inf.gastosCat = inf.gastosCat.filter(function (y) { return Math.abs(n0(y.valor)) > 0.004; });
      inf.gastosCat.sort(function (a, b) { return n0(b.valor) - n0(a.valor); });
    }

    /** Un gasto con la forma de GastoGi del PC (de un item gi_gasto o de un item gasto de los de antes). */
    function forma(st, g, gi) {
      var f = h.fecha(g.fecha) || new Date(), activo = g.estado === "Activo";
      var tc = n0(g.turnoCaja), cerrado = false;
      if (tc) { var t = st.get("turnocaja", tc); cerrado = t ? !abierto(t) : (gi && g.puedeAnular === false && activo); }
      return {
        id: Number(g.id), fecha: h.diaDe(f), dia: h.ddMMyy(f), hora: g.hora || h.hhmm(f), categoria: g.categoria, concepto: g.concepto || "", monto: n0(g.monto),
        medio: g.medio, medioTexto: g.medioTexto || h.medioTexto(g.medio), estado: g.estado, motivo: g.motivo || "", usuario: g.usuario || "",
        turnoCaja: tc, mov: n0(g.mov), puedeAnular: activo && !cerrado,
        porQueNo: !activo ? "Ya está anulado." : cerrado ? "Salió de un turno de caja que ya se cerró: no se puede devolver a la caja." : ""
      };
    }
    function todosLosGastos(st) {
      var ya = {}, l = [];
      st.todos("gi_gasto").forEach(function (g) { ya[String(st.real(g.id))] = 1; l.push(forma(st, g, true)); });
      st.todos("gasto").forEach(function (g) { if (!ya[String(st.real(g.id))]) l.push(forma(st, g, false)); });
      return l;
    }
    function orden(a, b) {
      var ka = a.fecha + " " + a.hora, kb = b.fecha + " " + b.hora;
      if (ka !== kb) return ka < kb ? 1 : -1;
      var ia = a.id < 0 ? 1e12 - a.id : a.id, ib = b.id < 0 ? 1e12 - b.id : b.id;   // los del celular son los más nuevos
      return ib - ia;
    }

    x.LECTURAS["/api/gi/gastos"] = function (st, d) {
      var hoy = hoyD(), r = rango(d, hoy.slice(0, 8) + "01"), cat = d.categoria ? String(d.categoria) : "";
      var lista = todosLosGastos(st).filter(function (g) { return g.fecha >= r.desde && g.fecha <= r.hasta; }).sort(orden);
      var act = lista.filter(function (g) { return g.estado === "Activo"; });
      var filtro = cat ? lista.filter(function (g) { return String(g.categoria).toLowerCase() === cat.toLowerCase(); }) : lista;
      var fact = filtro.filter(function (g) { return g.estado === "Activo"; });
      var cats = (st.config().catGasto || CAT_GASTO).slice();
      act.forEach(function (g) { if (cats.indexOf(g.categoria) < 0) cats.push(g.categoria); });
      var suma = function (l) { return l.reduce(function (s, g) { return s + g.monto; }, 0); };
      var pc = {};
      act.forEach(function (g) { var y = pc[g.categoria] || (pc[g.categoria] = { categoria: g.categoria, valor: 0, n: 0 }); y.valor += g.monto; y.n++; });
      return {
        desde: r.desde, hasta: r.hasta, categoria: cat, categorias: cats, medios: DE_CAJA, hoy: hoy,
        total: suma(fact), deCaja: suma(fact.filter(function (g) { return g.medio !== "PorFuera"; })), porFuera: suma(fact.filter(function (g) { return g.medio === "PorFuera"; })),
        cuantos: fact.length, anulados: filtro.length - fact.length, totalPeriodo: suma(act),
        porCategoria: Object.keys(pc).map(function (k) { return pc[k]; }).sort(function (a, b) { return (b.valor - a.valor) || (a.categoria < b.categoria ? -1 : a.categoria > b.categoria ? 1 : 0); }),
        gastos: filtro,
        aviso: r.desde < mas(hoy, 1 - VENTANA) ? "Con el computador apagado solo se ven los gastos de los últimos " + VENTANA + " días." : null
      };
    };

    x.NUEVOS["/api/gi/gasto"] = ["gasto"];
    x.EFECTOS["/api/gi/gasto"] = function (st, d, c) {
      var medio = d.medio || "Efectivo", cat = String(d.categoria || "").trim().slice(0, 40);
      var concepto = String(d.concepto || "").trim(), monto = h.leerPlata(d.monto);
      var hoy = h.diaDe(c.hecho), dia = d.fecha && h.fecha(d.fecha) ? h.diaTexto(d.fecha) : hoy, otro = dia !== hoy, t = null;
      if (medio !== "PorFuera") {
        if (otro) throw err("Un gasto de otro día no puede salir de la caja de hoy: márcalo \"por fuera\".");
        if (DE_CAJA.indexOf(medio) < 0) throw err("Escoge de dónde sale la plata.");
        t = turnoDe(st, d, c.u);
        h.exigirCajaPropia(c.u, t);   // la plata solo sale de la caja propia (o la saca un administrador)
      }
      if (!cat) throw err("Escoge la categoría.");
      if (!concepto) throw err("Escribe en qué se gastó.");
      if (monto <= 0) throw err("Escribe el valor.");
      if (dia > hoy) throw err("La fecha no puede ser futura.");
      var id = (d._nuevo && d._nuevo.gasto) || h.idNuevo(), mov = 0;
      var fechaIso = otro ? dia + "T12:00:00" : h.iso(c.hecho), hora = otro ? "12:00" : h.hhmm(c.hecho);
      if (t) {
        var tm = tcMut(st, t.id), r = tm.resumen;
        mov = h.idNuevo();
        r.egresos = n0(r.egresos) + monto;
        h.sumar(r.esperado, medio, -monto);
        tm.movimientos.unshift({ id: mov, hora: hora, fecha: fechaIso, tipo: "Egreso", categoria: "Gasto", concepto: cat + " · " + concepto, medio: medio, monto: monto,
          dueno: "", estado: "Activo", quien: c.u.nombre });
      }
      st.poner("gi_gasto", id, { id: id, fecha: fechaIso, hora: hora, categoria: cat, concepto: concepto, monto: monto, medio: medio, medioTexto: h.medioTexto(medio),
        estado: "Activo", motivo: "", usuario: c.u.nombre, usuarioId: c.u.id, turnoCaja: t ? t.id : 0, mov: mov, puedeAnular: true, porQueNo: "" });
      st.poner("gasto", id, { id: id, fecha: fechaIso, hora: hora, categoria: cat, concepto: concepto, monto: monto, medio: medio, medioTexto: h.medioTexto(medio), estado: "Activo",
        usuario: c.u.nombre, usuarioId: c.u.id, turnoCaja: t ? t.id : 0, mov: mov });
      gastoAlInforme(st, dia, cat, monto);
      return { gasto: id, ok: true };
    };

    x.EFECTOS["/api/gi/gasto/anular"] = function (st, d, c) {
      var motivo = String(d.motivo || "").trim();
      if (!motivo) throw err("Escribe por qué se anula.");
      var id = n0(d.id);
      var g = st.get("gi_gasto", id) ? st.mut("gi_gasto", id) : null, viejo = st.get("gasto", id) ? st.mut("gasto", id) : null, base = g || viejo;
      if (!base) throw err("Ese gasto no existe.");
      var kTr = "ga-" + st.real(id), fila = st.get("tr_fila", kTr);
      // quien no es administrador: solo lo suyo o lo de su propio turno de caja (ApiLocal.ExigirAnular)
      h.exigirAnular(st, c && c.u, "Ese gasto", { usuarioId: base.usuarioId || (viejo && viejo.usuarioId), quien: base.usuario || (viejo && viejo.usuario),
        turno: base.turnoCaja || (viejo && viejo.turnoCaja), tr: kTr });
      // ya anulado aquí o en 🧾 Transacciones: no se anula dos veces
      if (base.estado !== "Activo" || (viejo && viejo.estado !== "Activo") || (fila && fila.anulada)) throw err("Ese gasto ya está anulado.");
      var f = forma(st, base, !!g);
      if (!f.puedeAnular) throw err("Esa plata es de un turno de caja que ya se cerró: no se puede devolver a la caja.");
      // la plata vuelve a su caja
      var tm = null, mv = null;
      if (f.turnoCaja) {
        tm = tcMut(st, f.turnoCaja);
        if (tm) mv = tm.movimientos.filter(function (m) { return f.mov && Number(m.id) === Number(st.real(f.mov)); })[0] || null;
      } else if (f.medio !== "PorFuera") {
        // un gasto de los de antes (sin su caja): se busca el movimiento en las cajas abiertas
        abiertos(st).some(function (t) {
          var m = (t.movimientos || []).filter(function (y) { return y.estado === "Activo" && y.categoria === "Gasto" && y.concepto === f.categoria + " · " + f.concepto && n0(y.monto) === f.monto; })[0];
          if (m) { tm = tcMut(st, t.id); mv = tm.movimientos.filter(function (y) { return Number(y.id) === Number(m.id); })[0]; return true; }
          return false;
        });
      }
      if (tm && (mv || f.turnoCaja)) {
        tm.resumen.egresos = n0(tm.resumen.egresos) - f.monto;
        h.sumar(tm.resumen.esperado, f.medio, f.monto);
        if (mv) mv.estado = "Anulado";
      }
      if (g) { g.estado = "Anulado"; g.motivo = motivo; g.puedeAnular = false; g.porQueNo = "Ya está anulado."; }
      if (viejo) viejo.estado = "Anulado";
      if (fila) { var fm = st.mut("tr_fila", kTr); fm.anulada = true; fm.estado = "Anulado"; fm.motivo = motivo; fm.puedeAnular = false; }   // y en 🧾 Transacciones
      gastoAlInforme(st, f.fecha, f.categoria, -f.monto);
      return { ok: true, id: id };
    };

    // ---------- el informe de un rango, con lo que hay en la nube ----------
    function sumarLista(l, clave, nombre, cant, valor) {
      var y = l.filter(function (z) { return z[clave] === nombre; })[0];
      if (!y) { y = {}; y[clave] = nombre; if (cant != null) y.cantidad = 0; y.valor = 0; l.push(y); }
      if (cant != null) y.cantidad = n0(y.cantidad) + n0(cant);
      y.valor = n0(y.valor) + n0(valor);
    }
    var CLAVES = ["facturas", "ventas", "servicios", "productos", "descuentos", "costo", "bruta", "gastos", "utilidad", "compras", "fiado", "abonos"];
    function informe(st, desde, hasta) {
      var hoy = hoyD(), ini = mas(hoy, 1 - VENTANA), falta = false, set = {}, extra = 0, mesesUsados = {};
      var r = { desde: desde, hasta: hasta, dias: entre(desde, hasta) + 1, facturas: 0, ventas: 0, servicios: 0, productos: 0, descuentos: 0, costo: 0, bruta: 0, gastos: 0,
        utilidad: 0, compras: 0, fiado: 0, abonos: 0, mascotas: 0, ticket: 0, porMedio: [], topServicios: [], topProductos: [], gastosCat: [], porDia: [], aviso: null };
      function numeros(i) {
        CLAVES.forEach(function (k) { r[k] += n0(i[k]); });
        (i.porMedio || []).forEach(function (m) { sumarLista(r.porMedio, "medio", m.medio, null, m.valor); });
        (i.gastosCat || []).forEach(function (g) { sumarLista(r.gastosCat, "categoria", g.categoria, null, g.valor); });
      }
      function tops(lista, delDia, delInforme) {
        var m = {};
        (delDia || []).forEach(function (s) { m[s.nombre] = s; });
        (delInforme || []).forEach(function (s) { if (!m[s.nombre] || n0(s.valor) > n0(m[s.nombre].valor)) m[s.nombre] = s; });   // lo del celular en camino
        Object.keys(m).forEach(function (k) { sumarLista(lista, "nombre", k, m[k].cantidad, m[k].valor); });
      }
      for (var dia = desde; dia <= hasta; dia = mas(dia, 1)) {
        var mes = dia.slice(0, 7), ini1 = mes + "-01", fin1 = finDeMes(dia);
        if (mesesUsados[mes]) continue;
        if (ini1 >= desde && fin1 <= hasta && ini1 < ini && fin1 < hoy) {
          // un mes completo que (al menos en parte) ya salió de los 62 días: su informe mensual
          mesesUsados[mes] = 1;
          var im = st.get("gi_mes", mes);
          if (!im) { if (entre(ini1, hoy) > 14 * 31) falta = true; continue; }
          numeros(im);
          (im.topServicios || []).forEach(function (s) { sumarLista(r.topServicios, "nombre", s.nombre, s.cantidad, s.valor); });
          (im.topProductos || []).forEach(function (s) { sumarLista(r.topProductos, "nombre", s.nombre, s.cantidad, s.valor); });
          (im.porDia || []).forEach(function (p) { r.porDia.push({ fecha: p.fecha, dia: p.dia, valor: n0(p.valor) }); });
          extra += n0(im.mascotas);
          continue;
        }
        if (dia < ini) { falta = true; continue; }
        var i = st.get("informe", dia), gd = st.get("gi_dia", dia);
        if (i) {
          numeros(i);
          if (n0(i.ventas) !== 0) r.porDia.push({ fecha: dia, dia: h.ddMM(h.fecha(dia)), valor: n0(i.ventas) });
        }
        tops(r.topServicios, gd && gd.servicios, i && i.topServicios);
        tops(r.topProductos, gd && gd.productos, i && i.topProductos);
        var ids = (gd && gd.mascotas) || [];
        ids.forEach(function (m) { set[String(m)] = 1; });
        extra += Math.max(0, n0(i && i.mascotas) - ids.length);
      }
      r.mascotas = Object.keys(set).length + extra;
      r.ticket = r.facturas ? Math.round(r.ventas / r.facturas) : 0;
      r.porMedio = MEDIOS.map(function (m) { return r.porMedio.filter(function (y) { return y.medio === m; })[0]; })
        .concat(r.porMedio.filter(function (y) { return MEDIOS.indexOf(y.medio) < 0; }))
        .filter(function (y) { return y && Math.abs(y.valor) > 0.004; });
      var porValor = function (a, b) { return n0(b.valor) - n0(a.valor); };
      r.topServicios = r.topServicios.sort(porValor).slice(0, 14);
      r.topProductos = r.topProductos.sort(porValor).slice(0, 14);
      r.gastosCat = r.gastosCat.filter(function (y) { return Math.abs(y.valor) > 0.004; }).sort(porValor);
      r.porDia.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });
      if (falta) r.aviso = "Con el computador apagado solo se ven los últimos " + VENTANA + " días y los meses completos de antes: para este rango abre el informe en el computador.";
      return r;
    }
    /** Igual que PeriodoAnteriorGi del PC. */
    function anterior(desde, hasta) {
      if (desde.slice(8) === "01" && desde.slice(0, 7) === hasta.slice(0, 7)) {
        var d = h.fecha(desde), a = h.diaDe(new Date(d.getFullYear(), d.getMonth() - 1, 1)), finAnt = mas(desde, -1);
        var b = mas(hasta, 1).slice(8) === "01" ? finAnt : mas(a, Number(hasta.slice(8)) - 1);
        if (b > finAnt) b = finAnt;
        return { desde: a, hasta: b };
      }
      var n = entre(desde, hasta) + 1;
      return { desde: mas(desde, -n), hasta: mas(desde, -1) };
    }
    x.LECTURAS["/api/gi/informe"] = function (st, d, u) {
      if (!u.esAdmin) throw err("El informe solo lo ve el administrador.");
      var r = rango(d, hoyD()), res = informe(st, r.desde, r.hasta), p = anterior(r.desde, r.hasta), ra = informe(st, p.desde, p.hasta);
      res.anterior = { desde: p.desde, hasta: p.hasta, ventas: ra.ventas, gastos: ra.gastos, utilidad: ra.utilidad, facturas: ra.facturas, mascotas: ra.mascotas };
      return res;
    };
  });

  // ======================= PANTALLAS =======================
  if (typeof document === "undefined" || typeof window.pantalla !== "function") return;

  (function estilos() {
    var s = document.createElement("style");
    s.textContent = ".gi-fechas{display:flex;gap:6px;align-items:center;margin:8px 0;flex-wrap:wrap}.gi-fechas input{flex:1;min-width:130px}" +
      ".gi-barra{height:6px;border-radius:9px;background:var(--fondo);margin:3px 0 2px;overflow:hidden}.gi-barra i{display:block;height:100%;background:var(--pri);border-radius:9px}" +
      ".gi-barra.r i{background:var(--rojo)}.gi-barra.v i{background:var(--verde)}.gi-cmp{display:block;font-size:11px;font-weight:700;margin-top:2px}" +
      ".gi-cmp.sube{color:var(--verde)}.gi-cmp.baja{color:var(--rojo)}.gi-l{padding:6px 0;border-bottom:1px solid var(--fondo)}.gi-l .linea{border:0;padding:0}" +
      ".gi-boton{width:100%;text-align:left;background:none;border:0;padding:0;font:inherit;color:inherit}.gi-rango{font-weight:700;color:var(--osc);margin:4px 2px 8px}";
    document.head.appendChild(s);
  })();

  var DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function aFecha(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
  function aDia(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function corto(s) { var d = aFecha(s); return DIAS[d.getDay()] + " " + d.getDate() + " " + MESES[d.getMonth()]; }
  function textoRango(a, b) { return a === b ? corto(a) : "Del " + corto(a) + " al " + corto(b); }
  function rangoDe(k) {
    var hoy = new Date(), H = aDia(hoy);
    if (k === "hoy") return { desde: H, hasta: H };
    if (k === "ayer") { var y = hoyISO(-1); return { desde: y, hasta: y }; }
    if (k === "semana") { var d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return { desde: aDia(d), hasta: H }; }
    if (k === "7") return { desde: hoyISO(-6), hasta: H };
    if (k === "mes") return { desde: H.slice(0, 8) + "01", hasta: H };
    if (k === "mesant") { var a = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1), b = new Date(hoy.getFullYear(), hoy.getMonth(), 0); return { desde: aDia(a), hasta: aDia(b) }; }
    return null;
  }
  function presetDe(r) {
    var ks = ["hoy", "ayer", "semana", "mes", "mesant"];
    for (var i = 0; i < ks.length; i++) { var x = rangoDe(ks[i]); if (x.desde === r.desde && x.hasta === r.hasta) return ks[i]; }
    return "";
  }
  /** Chips Hoy / Ayer / Semana / Mes / Mes anterior + DEL … AL …; alCambiar({desde, hasta}). */
  function barraRango(r, alCambiar) {
    var on = presetDe(r);
    var html = '<div class="chips">' + [["hoy", "Hoy"], ["ayer", "Ayer"], ["semana", "Esta semana"], ["mes", "Este mes"], ["mesant", "Mes anterior"]].map(function (c) {
      return '<button class="chip' + (c[0] === on ? " on" : "") + '" data-girango="' + c[0] + '">' + c[1] + '</button>'; }).join("") + '</div>' +
      '<div class="gi-fechas"><span class="mini">DEL</span><input type="date" class="fecha" id="giDe" value="' + r.desde + '" max="' + hoyISO(0) + '"><span class="mini">AL</span>' +
      '<input type="date" class="fecha" id="giA" value="' + r.hasta + '" max="' + hoyISO(0) + '"></div>';
    setTimeout(function () {
      todos(document, "[data-girango]", function (b) { b.onclick = function () { alCambiar(rangoDe(b.dataset.girango)); }; });
      var de = document.getElementById("giDe"), a = document.getElementById("giA");
      if (de) de.onchange = function () { if (!de.value) return; alCambiar({ desde: de.value, hasta: a.value && a.value >= de.value ? a.value : de.value }); };
      if (a) a.onchange = function () { if (!a.value) return; alCambiar({ desde: de.value && de.value <= a.value ? de.value : a.value, hasta: a.value }); };
    }, 0);
    return html;
  }
  function barra(valor, max, clase) {
    var p = max > 0 ? Math.max(2, Math.min(100, Math.round(Math.abs(valor) / max * 100))) : 0;
    return '<div class="gi-barra' + (clase ? " " + clase : "") + '"><i style="width:' + p + '%"></i></div>';
  }
  function maximo(l) { return l.reduce(function (m, y) { return Math.max(m, Math.abs(+y.valor || 0)); }, 0); }

  // ---------------------------------------------------------------- 💸 GASTOS
  var GG = { desde: "", hasta: "", cat: "" };
  window.pantallaGastos = function (opc) {
    opc = opc || {};
    if (opc.desde) { GG.desde = opc.desde; GG.hasta = opc.hasta || opc.desde; }
    if (opc.categoria !== undefined) GG.cat = opc.categoria || "";
    if (!GG.desde) { var r0 = rangoDe("hoy"); GG.desde = r0.desde; GG.hasta = r0.hasta; }
    var r = { desde: GG.desde, hasta: GG.hasta };
    pantalla("Gastos", "De la caja o por fuera", barraRango(r, function (x) { window.pantallaGastos({ desde: x.desde, hasta: x.hasta }); }) + '<div id="giZ"><div class="vacio">Cargando…</div></div>' +
      '<div style="height:76px"></div><button class="fab" id="giNuevo">➕ Gasto</button>', function () { window.pantallaGastos(); });
    document.getElementById("giNuevo").onclick = function () { hojaNuevoGasto(); };
    api("/api/gi/gastos", { desde: r.desde, hasta: r.hasta, categoria: GG.cat }).then(function (g) {
      var z = document.getElementById("giZ"); if (!z) return;
      var html = (g.aviso ? '<div class="aviso">☁️ ' + esc(g.aviso) + '</div>' : '') + '<div class="gi-rango">' + textoRango(g.desde, g.hasta) + '</div>' +
        '<div class="kpis grandes"><div class="mal"><small>' + (g.categoria ? esc(g.categoria).toUpperCase() : "TOTAL GASTOS") + '</small><b>' + plata(g.total) + '</b><small>' + g.cuantos + (g.cuantos === 1 ? " gasto" : " gastos") + (g.anulados ? " · " + g.anulados + " anulado" + (g.anulados === 1 ? "" : "s") : "") + '</small></div>' +
        '<div><small>DE LA CAJA</small><b>' + plata(g.deCaja) + '</b><small>por fuera ' + plata(g.porFuera) + '</small></div></div>';
      if (g.porCategoria.length) {
        var mx = maximo(g.porCategoria);
        html += '<div class="titulo">POR CATEGORÍA · toca una para ver solo esa</div><div class="chips"><button class="chip' + (!g.categoria ? " on" : "") + '" data-gicat="">Todas · ' + plata(g.totalPeriodo) + '</button>' +
          g.porCategoria.map(function (c) { return '<button class="chip' + (c.categoria === g.categoria ? " on" : "") + '" data-gicat="' + esc(c.categoria) + '">' + esc(c.categoria) + ' · ' + plata(c.valor) + '</button>'; }).join("") + '</div>';
        if (!g.categoria && g.porCategoria.length > 1)
          html += '<div class="card">' + g.porCategoria.map(function (c) {
            return '<div class="gi-l"><div class="linea"><span>' + esc(c.categoria) + ' <small class="gris">×' + c.n + '</small></span><b>' + plata(c.valor) + '</b></div>' + barra(c.valor, mx, "r") + '</div>'; }).join("") + '</div>';
      }
      html += '<div class="titulo">' + (g.categoria ? esc(g.categoria).toUpperCase() : "LOS GASTOS") + '</div>';
      html += g.gastos.length ? '<div class="lista">' + g.gastos.map(function (x, i) {
        return '<button class="item' + (x.estado !== "Activo" ? " anulado" : "") + '" data-gi="' + i + '"><div class="n"><b>' + esc(x.concepto || x.categoria) + '</b><small>' +
          (g.desde === g.hasta ? "" : x.dia + " · ") + x.hora + ' · ' + esc(x.categoria) + ' · ' + esc(x.medioTexto) + (x.usuario ? ' · ' + esc(x.usuario) : '') + '</small>' +
          (x.estado !== "Activo" ? '<small class="rojo">ANULADO' + (x.motivo ? ' · ' + esc(x.motivo) : '') + '</small>' : '') + (x.id < 0 ? '<small class="gris">⏳ en camino al computador</small>' : '') +
          '</div><div class="v">' + plata(x.monto) + '</div></button>'; }).join("") + '</div>'
        : '<div class="vacio">' + (g.categoria ? "No hay gastos de " + esc(g.categoria) + " en estas fechas." : "No hay gastos en estas fechas.") + '</div>';
      z.innerHTML = html;
      todos(z, "[data-gicat]", function (b) { b.onclick = function () { window.pantallaGastos({ categoria: b.dataset.gicat }); }; });
      todos(z, "[data-gi]", function (b) { b.onclick = function () { hojaGasto(g.gastos[+b.dataset.gi]); }; });
    }, function (e) { var z = document.getElementById("giZ"); if (z) z.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; toast(e.message, true); });
  };

  function hojaGasto(x) {
    var v = hoja('<h2>💸 ' + esc(x.concepto || x.categoria) + '</h2><small class="gris">' + x.dia + ' · ' + x.hora + (x.usuario ? ' · ' + esc(x.usuario) : '') + '</small>' +
      '<div class="linea"><span>Categoría</span><b>' + esc(x.categoria) + '</b></div>' +
      '<div class="linea"><span>Salió de</span><b>' + esc(x.medioTexto) + '</b></div>' +
      '<div class="linea total"><span>VALOR</span><b>' + plata(x.monto) + '</b></div>' +
      (x.estado !== "Activo" ? '<div class="aviso">ANULADO' + (x.motivo ? ' · ' + esc(x.motivo) : '') + '</div>'
        : x.puedeAnular ? '<label class="mini" style="margin-top:12px">¿POR QUÉ SE ANULA?</label><input id="giMot" placeholder="Se registró dos veces, valor equivocado…">' +
          '<button class="btn b-neu" id="giAnu" style="margin-top:8px;color:var(--rojo)">🚫 Anular este gasto</button>' +
          (x.medio !== "PorFuera" ? '<small class="gris">La plata vuelve a la caja de donde salió.</small>' : '')
        : '<div class="aviso">' + esc(x.porQueNo || "Este gasto no se puede anular.") + '</div>') +
      '<button class="btn b-neu" id="giCer" style="margin-top:8px">Cerrar</button>');
    q(v, "#giCer").onclick = function () { v.remove(); };
    var a = q(v, "#giAnu");
    if (a) a.onclick = function () {
      var m = q(v, "#giMot").value.trim();
      if (!m) { toast("Escribe por qué se anula.", true); q(v, "#giMot").focus(); return; }
      a.disabled = true;
      api("/api/gi/gasto/anular", { id: x.id, motivo: m }).then(function () { v.remove(); vibrar(); toast("✔ Gasto anulado"); window.pantallaGastos(); },
        function (e) { a.disabled = false; toast(e.message, true); });
    };
  }

  function hojaNuevoGasto() {
    var cats = ["Arriendo", "Servicios públicos", "Nómina", "Insumos del baño", "Veterinaria", "Aseo", "Transporte", "Publicidad", "Mantenimiento", "Impuestos", "Otros"];
    var ultMedio = localStorage.getItem("gi_medio") || "Efectivo";
    var v = hoja('<h2>💸 Registrar un gasto</h2>' +
      '<label class="mini">CATEGORÍA</label><select id="gnC">' + cats.map(function (c) { return '<option' + (c === GG.cat ? " selected" : "") + '>' + esc(c) + '</option>'; }).join("") + '<option value="__otra">Otra…</option></select>' +
      '<input id="gnO" class="oculto" placeholder="¿Cuál categoría?" maxlength="40">' +
      '<label class="mini">EN QUÉ SE GASTÓ</label><input id="gnK" placeholder="Champú, toallas, domicilio, arriendo de diciembre…">' +
      '<div class="fila"><div><label class="mini">VALOR</label>' + campoPlata("gnM", 0) + '</div><div><label class="mini">FECHA</label><input type="date" id="gnF" value="' + hoyISO(0) + '" max="' + hoyISO(0) + '"></div></div>' +
      '<label class="mini">SALE DE</label><select id="gnMed">' + MEDIOS_CAJA.map(function (m) { return '<option value="' + m + '"' + (m === ultMedio ? " selected" : "") + '>' + (ICONO_MEDIO[m] || "") + ' ' + m + ' (caja)</option>'; }).join("") +
      '<option value="PorFuera"' + (ultMedio === "PorFuera" ? " selected" : "") + '>🏦 Por fuera (banco, el dueño)</option></select>' +
      '<div id="gnCaja"></div><small class="gris" id="gnAyu">De la caja = sale del turno abierto y cuenta en el arqueo. Un gasto de otro día va "por fuera".</small>' +
      '<button class="btn b-pri" id="gnOk" style="margin-top:12px">Guardar gasto</button>');
    var selC = q(v, "#gnC"), otra = q(v, "#gnO"), med = q(v, "#gnMed"), fe = q(v, "#gnF"), cajas = null;
    enlazarPlata(q(v, "#gnM"));
    selC.onchange = function () { otra.className = selC.value === "__otra" ? "" : "oculto"; if (selC.value === "__otra") otra.focus(); };
    var pintarCaja = function () {
      var otroDia = fe.value && fe.value !== hoyISO(0);
      if (otroDia) med.value = "PorFuera";
      med.disabled = !!otroDia;
      var z = q(v, "#gnCaja");
      if (med.value === "PorFuera") { z.innerHTML = ""; return; }
      if (!cajas) { z.innerHTML = '<small class="gris">Buscando la caja…</small>'; return; }
      z.innerHTML = selectorCaja(cajas, turnoElegido(cajas)).replace("Se cobra en", "Sale de");
      enlazarCaja();
    };
    med.onchange = function () { localStorage.setItem("gi_medio", med.value); pintarCaja(); };
    fe.onchange = pintarCaja;
    api("/api/cajas", {}).then(function (c) { cajas = c; pintarCaja(); }, function () { cajas = { abiertos: [], libres: [], sugerido: 0 }; pintarCaja(); });
    pintarCaja();
    q(v, "#gnOk").onclick = function () {
      var b = this, cat = selC.value === "__otra" ? otra.value.trim() : selC.value;
      var datos = { categoria: cat, concepto: q(v, "#gnK").value.trim(), monto: String(num(q(v, "#gnM").value)), medio: med.value, fecha: fe.value || hoyISO(0) };
      if (!cat) { toast("Escribe la categoría.", true); return; }
      if (!datos.concepto) { toast("Escribe en qué se gastó.", true); return; }
      if (!+datos.monto) { toast("Escribe el valor.", true); return; }
      if (med.value !== "PorFuera") {
        if (!cajas || !cajas.abiertos.length) { toast("No hay ninguna caja abierta: ábrela en 💰 Caja o márcalo por fuera.", true); return; }
        var s = q(v, "#selCaja"); datos.turno = s ? +s.value : turnoElegido(cajas);
      }
      b.disabled = true;
      api("/api/gi/gasto", datos).then(function () {
        v.remove(); vibrar(); toast("✔ Gasto guardado");
        var dia = datos.fecha;
        if (dia < GG.desde || dia > GG.hasta) { GG.desde = dia; GG.hasta = dia; }
        window.pantallaGastos();
      }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  }

  // ---------------------------------------------------------------- 📊 INFORME (admin)
  var GI = null;
  function comparar(ahora, antes, alReves) {
    if (!antes) return '<span class="gi-cmp gris">antes $0</span>';
    var p = Math.round((ahora - antes) / Math.abs(antes) * 100), sube = p >= 0, bien = alReves ? !sube : sube;
    return '<span class="gi-cmp ' + (p === 0 ? "gris" : bien ? "sube" : "baja") + '">' + (p === 0 ? "=" : sube ? "▲ " + p : "▼ " + (-p)) + ' % · antes ' + plata(antes) + '</span>';
  }
  window.pantallaInforme = function (r) {
    if (!soyAdmin()) { toast("El informe solo lo ve el administrador.", true); return; }
    if (typeof r === "string") r = rangoDe(r) || rangoDe("hoy");
    r = r || GI || rangoDe("hoy");
    GI = r;
    pantalla("Informe", "Cómo va el negocio", barraRango(r, function (x) { window.pantallaInforme(x); }) + '<div id="iz"><div class="vacio">Cargando…</div></div>', function () { window.pantallaInforme(r); });
    api("/api/gi/informe", { desde: r.desde, hasta: r.hasta }).then(function (x) {
      var iz = document.getElementById("iz"); if (!iz) return;
      var an = x.anterior || null;
      var lista = function (t, l, f, pie) { return l.length ? '<div class="card"><h3>' + t + '</h3>' + l.map(f).join("") + (pie || "") + '</div>' : ''; };
      var mxS = maximo(x.topServicios), mxP = maximo(x.topProductos), mxG = maximo(x.gastosCat), mxD = maximo(x.porDia);
      var totPagos = x.porMedio.reduce(function (s, m) { return s + m.valor; }, 0);
      var html = (x.aviso ? '<div class="aviso">☁️ ' + esc(x.aviso) + '</div>' : '') +
        '<div class="gi-rango">' + textoRango(x.desde, x.hasta) + (an ? ' <small class="gris">· comparado con ' + textoRango(an.desde, an.hasta).replace(/^Del /, "del ") + '</small>' : '') + '</div>' +
        '<div class="kpis grandes">' +
        '<div><small>VENDIDO</small><b>' + plata(x.ventas) + '</b><small>' + x.facturas + (x.facturas === 1 ? " factura" : " facturas") + (x.ticket ? " · promedio " + plata(x.ticket) : "") + '</small>' + (an ? comparar(x.ventas, an.ventas) : '') + '</div>' +
        '<div class="' + (x.utilidad < 0 ? "mal" : "bien") + '"><small>UTILIDAD</small><b>' + plata(x.utilidad) + '</b><small>vendido − costo − gastos</small>' + (an ? comparar(x.utilidad, an.utilidad) : '') + '</div>' +
        '<div><small>GASTOS</small><b>' + plata(x.gastos) + '</b><small>' + x.gastosCat.length + (x.gastosCat.length === 1 ? " categoría" : " categorías") + '</small>' + (an ? comparar(x.gastos, an.gastos, true) : '') + '</div>' +
        '<div><small>MASCOTAS ATENDIDAS</small><b>' + x.mascotas + '</b><small>con factura</small>' + (an ? '<span class="gi-cmp gris">antes ' + an.mascotas + '</span>' : '') + '</div></div>' +
        '<div class="card"><h3>¿Cuánto quedó?</h3>' +
        '<div class="linea"><span>✂️ Servicios</span><b>' + plata(x.servicios) + '</b></div>' +
        '<div class="linea"><span>🛍️ Productos</span><b>' + plata(x.productos) + '</b></div>' +
        (x.descuentos ? '<div class="linea"><span>Descuentos</span><b>-' + plata(x.descuentos) + '</b></div>' : '') +
        '<div class="linea total"><span>Vendido</span><b>' + plata(x.ventas) + '</b></div>' +
        '<div class="linea"><span>Costo de los productos</span><b>' + menos(x.costo) + '</b></div>' +
        '<div class="linea total"><span>Utilidad bruta</span><b>' + plata(x.bruta) + '</b></div>' +
        '<div class="linea"><span>💸 Gastos</span><b>' + menos(x.gastos) + '</b></div>' +
        '<div class="linea total"><span>UTILIDAD</span><b class="' + (x.utilidad < 0 ? "rojo" : "") + '">' + plata(x.utilidad) + '</b></div></div>' +
        '<div class="card"><h3>Plata que no es venta</h3>' +
        '<div class="linea"><span>📒 Fiado en el período</span><b>' + plata(x.fiado) + '</b></div>' +
        '<div class="linea"><span>Abonos recibidos</span><b>' + plata(x.abonos) + '</b></div>' +
        '<div class="linea"><span>🛒 Compras de mercancía</span><b>' + plata(x.compras) + '</b></div></div>' +
        lista("💳 Cómo pagaron", x.porMedio, function (m) {
          var p = totPagos ? Math.round(m.valor / totPagos * 100) : 0;
          return '<div class="gi-l"><div class="linea"><span>' + (ICONO_MEDIO[m.medio] || "") + ' ' + esc(m.medio) + ' <small class="gris">' + p + ' %</small></span><b>' + plata(m.valor) + '</b></div>' + barra(m.valor, totPagos, m.medio === "Fiado" ? "r" : "") + '</div>'; }) +
        lista("✂️ Servicios que más se hicieron", x.topServicios, function (s) {
          return '<div class="gi-l"><div class="linea"><span>' + esc(s.nombre) + ' <small class="gris">×' + cant(s.cantidad) + '</small></span><b>' + plata(s.valor) + '</b></div>' + barra(s.valor, mxS) + '</div>'; }) +
        lista("🛍️ Productos que más se vendieron", x.topProductos, function (s) {
          return '<div class="gi-l"><div class="linea"><span>' + esc(s.nombre) + ' <small class="gris">×' + cant(s.cantidad) + '</small></span><b>' + plata(s.valor) + '</b></div>' + barra(s.valor, mxP, "v") + '</div>'; }) +
        lista("💸 Gastos por categoría", x.gastosCat, function (g, i) {
          return '<button class="gi-boton gi-l" data-gicat="' + i + '"><div class="linea"><span>' + esc(g.categoria) + '</span><b>' + plata(g.valor) + ' ›</b></div>' + barra(g.valor, mxG, "r") + '</button>'; },
          '<button class="btn b-neu" id="giVerG" style="margin-top:10px">Ver los gastos uno por uno</button>') +
        (x.porDia.length > 1 ? lista("📅 Vendido día por día · toca un día", x.porDia.slice().reverse(), function (d) {
          return '<button class="gi-boton gi-l" data-gidia="' + d.fecha + '"><div class="linea"><span>' + corto(d.fecha) + '</span><b>' + plata(d.valor) + '</b></div>' + barra(d.valor, mxD) + '</button>'; }) : '');
      if (!x.facturas && !x.gastos && !x.compras && !x.abonos) html += '<div class="vacio">No hubo movimiento en estas fechas.</div>';
      iz.innerHTML = html;
      todos(iz, "[data-gicat]", function (b) { b.onclick = function () { window.pantallaGastos({ desde: x.desde, hasta: x.hasta, categoria: x.gastosCat[+b.dataset.gicat].categoria }); }; });
      todos(iz, "[data-gidia]", function (b) { b.onclick = function () { window.pantallaInforme({ desde: b.dataset.gidia, hasta: b.dataset.gidia }); }; });
      var vg = document.getElementById("giVerG"); if (vg) vg.onclick = function () { window.pantallaGastos({ desde: x.desde, hasta: x.hasta, categoria: "" }); };
    }, function (e) { var iz = document.getElementById("iz"); if (iz) iz.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; toast(e.message, true); });
  };
})();
