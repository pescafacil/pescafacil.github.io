// Sección "VentasCaja" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// Lo que tiene el PC y le faltaba al celular: ventas de cualquier día o por rango con buscador (detalle, tiquete, anular),
// en la caja el resumen completo, anular una entrada o salida y los cierres anteriores con su arqueo, y en Vender los baños
// que siguen abiertos de la mascota (paga antes), buscar el cliente por el nombre de la mascota, el cupo de fiado y abrir la
// caja sin salir del cobro. Rutas /api/vc/* (PC: Utilidades/Red/ApiLocal.VentasCaja.cs; items vc_*: Utilidades/NubeCel.VentasCaja.cs).
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  var DIAS_NUBE = 62;                                   // lo que sube el PC (vc_dia y vc_turno)
  var SISTEMA = ["Abono", "Gasto", "Compra", "Pago a proveedor"];   // CajaDatos.CategoriasDelSistema
  var MAX_FILAS = 300;                                  // ApiLocal.VcMaxFilas

  // =====================================================================================
  // MODO NUBE: lo mismo que contesta el PC, armado con los items y las ops en camino
  // =====================================================================================
  if (G.MotorNube) G.MotorNube.extender(function (x) {
    var h = x.h, n0 = h.n0, err = h.err;
    function hoy() { return h.diaDe(new Date()); }
    function masDias(dia, n) { var d = h.fecha(dia); d.setDate(d.getDate() + n); return h.diaDe(d); }
    /** Como ApiLocal.VcRango: sin DESDE = hoy + atras; sin HASTA = hoy (o DESDE si es más adelante); al revés se voltean. */
    function rango(d, atras) {
      var desde = d.desde && h.fecha(d.desde) ? h.diaTexto(d.desde) : masDias(hoy(), atras);
      var hasta = d.hasta && h.fecha(d.hasta) ? h.diaTexto(d.hasta) : (desde > hoy() ? desde : hoy());
      if (hasta < desde) { var t = desde; desde = hasta; hasta = t; }
      if ((h.fecha(hasta) - h.fecha(desde)) / 86400000 > 366.5) throw err("Escoge máximo un año.");
      return { desde: desde, hasta: hasta, incompleto: desde < masDias(hoy(), -(DIAS_NUBE - 1)) };
    }
    function abierto(t) { return !!t && (t.abierto === true || t.abierto === "true"); }
    function fechaLarga(s) { var f = h.fecha(s); return f ? h.ddMMyyyy(f) + " " + h.hhmm(f) : ""; }

    /** Todas las ventas que se conocen: las de 7 días (con lo que va en camino) y las de vc_dia (días de antes). */
    function ventas(st) {
      var l = st.todos("venta"), ya = {};
      l.forEach(function (v) { ya[String(v.id)] = 1; });
      st.todos("vc_dia").forEach(function (dia) {
        (dia.ventas || []).forEach(function (v) { if (!ya[String(v.id)]) { ya[String(v.id)] = 1; l.push(v); } });
      });
      return l;
    }
    function venta(st, id) {
      var v = st.get("venta", id); if (v) return v;
      var r = st.real(id), res = null;
      st.todos("vc_dia").forEach(function (dia) { (dia.ventas || []).forEach(function (x2) { if (Number(x2.id) === Number(r)) res = x2; }); });
      return res;
    }
    function fechaVenta(v) { return h.fecha(v.fechaIso || v.fecha); }

    /** Un turno de caja: el "turnocaja" (abiertos y cerrados hoy, con lo que va en camino) o el "vc_turno" (cerrados, con arqueo). */
    function turnoCaja(st, id) {
      var tc = st.get("turnocaja", id), vt = st.get("vc_turno", id);
      if (tc && (abierto(tc) || !vt || st.camino["turnocaja/" + st.real(id)])) return { t: tc, vt: vt, vivo: true };
      return vt ? { t: vt, vt: vt, vivo: false } : null;
    }
    function turnosTodos(st) {
      var l = [], ya = {};
      st.todos("turnocaja").concat(st.todos("vc_turno")).forEach(function (t) {
        var o = turnoCaja(st, t.id);
        if (o && !ya[String(o.t.id)]) { ya[String(o.t.id)] = 1; l.push(o); }
      });
      return l;
    }

    x.LECTURAS["/api/vc/ventas"] = function (st, d) {
      var r = rango(d, 0), q = String(d.q || "").trim(), b = h.sinTildes(q);
      var l = ventas(st).filter(function (v) {
        var dia = h.diaTexto(v.fechaIso || v.fecha);
        if (dia < r.desde || dia > r.hasta) return false;
        return !q || String(v.numero).toLowerCase() === q.toLowerCase() || h.sinTildes(v.cliente).indexOf(b) >= 0 || h.sinTildes(v.mascota).indexOf(b) >= 0;
      }).sort(function (a, b2) { return (fechaVenta(b2) - fechaVenta(a)) || (Number(b2.id) - Number(a.id)); });
      var act = l.filter(function (v) { return v.estado === "Activa"; });
      return {
        desde: r.desde, hasta: r.hasta, q: q, facturas: act.length, total: act.reduce(function (s, v) { return s + n0(v.total); }, 0),
        anuladas: l.length - act.length, hay: l.length, incompleto: r.incompleto,
        ventas: l.slice(0, MAX_FILAS).map(function (v) {
          var f = fechaVenta(v);
          return { id: v.id, numero: v.numero, dia: f ? h.diaDe(f) : "", hora: v.hora || (f ? h.hhmm(f) : ""), cliente: v.cliente, mascota: v.mascota, total: n0(v.total),
            medios: v.medios || "", estado: v.estado, cajero: v.cajero, motivo: v.motivo, enCamino: !!st.camino["venta/" + st.real(v.id)] };
        })
      };
    };

    x.LECTURAS["/api/vc/venta"] = function (st, d) {
      var v = venta(st, n0(d.id));
      if (!v) throw err("Esa venta no existe.");
      var tc = st.get("turnocaja", v.turnoCajaId);
      var fiado = n0(v.fiado) || (v.pagos || []).filter(function (p) { return p.medio === "Fiado"; }).reduce(function (s, p) { return s + n0(p.monto); }, 0);
      var du = fiado > 0 && v.duenoId ? st.get("dueno", v.duenoId) : null;
      return {
        id: v.id, numero: v.numero, fecha: v.fecha && /\//.test(v.fecha) ? v.fecha : fechaLarga(v.fechaIso || v.fecha),
        cliente: v.cliente, documento: v.documento || "", telefono: v.telefono || "", mascota: v.mascota, cajero: v.cajero, caja: v.caja,
        subtotal: n0(v.subtotal), descuento: n0(v.descuento), total: n0(v.total), recibido: n0(v.recibido), cambio: n0(v.cambio), nota: v.nota, estado: v.estado, motivo: v.motivo,
        lineas: (v.lineas || []).map(function (l) { return { nombre: l.nombre, cantidad: n0(l.cantidad), precio: n0(l.precio), valor: n0(l.valor) }; }),
        pagos: (v.pagos || []).map(function (p) { return { medio: p.medio, monto: n0(p.monto) }; }),
        fiado: fiado, saldo: du ? n0(du.saldo) : null,
        duenoId: n0(v.duenoId), mascotaId: n0(v.mascotaId), turnoCajaId: n0(v.turnoCajaId), turnoAbierto: abierto(tc),
        provisional: !!v.provisional || !!st.camino["venta/" + st.real(v.id)]
      };
    };

    x.LECTURAS["/api/vc/turnos"] = function (st, d, u) {
      var r = rango(d, -30);
      var l = turnosTodos(st).filter(function (o) { var dia = h.diaTexto(o.t.apertura); return dia >= r.desde && dia <= r.hasta; })
        .sort(function (a, b) { return (h.fecha(b.t.apertura) - h.fecha(a.t.apertura)) || (Number(b.t.id) - Number(a.t.id)); });
      return {
        desde: r.desde, hasta: r.hasta, incompleto: r.incompleto,
        turnos: l.map(function (o) {
          var t = o.t;
          return { id: t.id, caja: t.caja, cajero: t.cajero, abrio: fechaLarga(t.apertura), cerro: t.cierre ? fechaLarga(t.cierre) : "", abierto: abierto(t),
            baseEfectivo: n0(t.base), ventas: n0((t.resumen || {}).ventas), diferencia: n0(t.diferencia), mio: Number(t.usuarioId) === u.id,
            enCamino: !!st.camino["turnocaja/" + st.real(t.id)] };
        })
      };
    };

    x.LECTURAS["/api/vc/turno"] = function (st, d, u) {
      var o = turnoCaja(st, n0(d.id));
      if (!o) throw err("Ese turno de caja no existe.");
      var t = o.t, r = t.resumen || {}, ab = abierto(t), mio = Number(t.usuarioId) === u.id, puede = ab && (mio || u.esAdmin);
      var arqueo = (o.vt && !o.vivo ? o.vt.arqueo || [] : []).map(function (a) { return { medio: a.medio, esperado: n0(a.esperado), contado: n0(a.contado), diferencia: n0(a.contado) - n0(a.esperado) }; });
      if (!ab && o.vivo && !arqueo.length)   // se cerró hoy (o en un celular) y el PC aún no sube su arqueo: lo contado lo sabe el PC
        arqueo = (r.esperado || []).filter(function (e) { return e.medio !== "Fiado" && n0(e.valor) !== 0; }).map(function (e) { return { medio: e.medio, esperado: n0(e.valor), contado: null, diferencia: null }; });
      var lista = o.vivo
        ? st.todos("venta").filter(function (v) { return Number(st.real(v.turnoCajaId)) === Number(st.real(t.id)); })
          .sort(function (a, b) { return (fechaVenta(b) - fechaVenta(a)) || (Number(b.id) - Number(a.id)); })
          .map(function (v) { var f = fechaVenta(v); return { id: v.id, numero: v.numero, hora: f ? h.ddMM(f) + " " + h.hhmm(f) : "", cliente: v.cliente, mascota: v.mascota, total: n0(v.total), medios: v.medios || "", estado: v.estado }; })
        : (t.lista || []).map(function (v) { var w = st.get("venta", v.id); return w ? Object.assign({}, v, { estado: w.estado }) : v; });
      return {
        turno: { id: t.id, caja: t.caja, cajero: t.cajero, abrio: fechaLarga(t.apertura), cerro: t.cierre ? fechaLarga(t.cierre) : "", abierto: ab, baseEfectivo: n0(t.base),
          diferencia: n0(t.diferencia), nota: t.nota || "", mio: mio },
        facturas: n0(r.facturas), anuladas: n0(r.anuladas), ventas: n0(r.ventas), servicios: n0(r.servicios), productos: n0(r.productos), descuentos: n0(r.descuentos),
        fiado: n0(r.fiado), abonos: n0(r.abonos), ingresos: n0(r.ingresos), egresos: n0(r.egresos),
        porMedio: (r.porMedio || []).filter(function (m) { return n0(m.valor) !== 0; }).map(function (m) { return { medio: m.medio, valor: n0(m.valor) }; }),
        esperado: (r.esperado || []).filter(function (m) { return m.medio !== "Fiado"; }).map(function (m) { return { medio: m.medio, valor: n0(m.valor) }; }),
        arqueo: arqueo,
        movimientos: (t.movimientos || []).map(function (m) {
          return { id: m.id, hora: m.hora, tipo: m.tipo, categoria: m.categoria, concepto: m.concepto, medio: m.medio, monto: n0(m.monto), dueno: m.dueno, estado: m.estado, quien: m.quien,
            anulable: puede && m.estado === "Activo" && SISTEMA.indexOf(m.categoria) < 0 && Number(m.id) > 0 };
        }),
        lista: lista, puedeCerrar: puede, puedeAnular: puede, enCamino: !!st.camino["turnocaja/" + st.real(t.id)]
      };
    };

    x.LECTURAS["/api/vc/vender"] = function (st, d, u) {
      var r = x.LECTURAS["/api/vender"](st, d, u);
      var m = n0(d.mascota) ? st.get("mascota", n0(d.mascota)) : null;
      if (r.mascota) r.mascota.alerta = (m && m.alerta) || "";
      r.banos.forEach(function (b) { var t = st.get("turno", b.id); b.adelantado = false; b.estado = h.nombreEstado(t ? t.estado : (b.pendiente ? "Entregada" : "Lista")); });
      if (m) st.todos("turno").filter(function (t) {
        return Number(st.real(t.mascotaId)) === Number(st.real(m.id)) && h.esAbierto(t.estado) && t.estado !== "Lista" && !n0(t.ventaId) && !r.banos.some(function (b) { return Number(b.id) === Number(t.id); });
      }).forEach(function (t) {
        var f = h.fecha(t.fecha) || new Date();
        r.banos.push({ id: t.id, mascota: t.mascota, mascotaId: t.mascotaId, dueno: t.dueno, duenoId: t.duenoId, total: typeof t.total === "number" ? t.total : h.leerPlata(t.total),
          servicios: t.servicios || "", pendiente: false, dia: h.ddMM(f), foto: n0(t.foto), adelantado: true, estado: h.nombreEstado(t.estado) });
      });
      return r;
    };

    x.LECTURAS["/api/vc/clientes"] = function (st, d) {
      var q = String(d.q || ""), f = h.sinTildes(q).trim(), dig = h.digitos(q), por = {};
      var l = st.todos("dueno").filter(function (x2) {
        if (x2.activo === false) return false;
        if (!f) return true;
        return h.sinTildes(x2.nombre).indexOf(f) >= 0 || (dig.length >= 3 && (h.digitos(x2.telefono).indexOf(dig) >= 0 || h.digitos(x2.telefono2).indexOf(dig) >= 0 || h.digitos(x2.documento).indexOf(dig) >= 0));
      });
      l.forEach(function (x2) { por[String(x2.id)] = 1; });
      if (f) st.todos("mascota").forEach(function (m) {
        if (m.activo === false || m.activo === "false" || h.sinTildes(m.nombre).indexOf(f) < 0 || por[String(m.duenoId)]) return;
        var du = st.get("dueno", m.duenoId); if (du && du.activo !== false) { por[String(m.duenoId)] = 1; l.push(du); }
      });
      return l.sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), "es", { sensitivity: "base" }); }).slice(0, 30).map(function (x2) {
        return { id: x2.id, nombre: x2.nombre, telefono: x2.telefono || "", saldo: n0(x2.saldo), cupo: n0(x2.cupo),
          mascotas: st.todos("mascota").filter(function (m) { return Number(m.duenoId) === Number(x2.id) && m.activo !== false && m.activo !== "false"; })
            .map(function (m) { return { id: m.id, nombre: m.nombre, especie: m.especie, tamano: m.tamano || null }; }) };
      });
    };

    /** Anular una entrada o salida suelta (CajaDatos.AnularMovimiento): el turno abierto, no los del sistema, su cajero o un admin. */
    x.EFECTOS["/api/vc/caja/anular"] = function (st, d, c) {
      var id = n0(d.id), motivo = String(d.motivo || "").trim();
      if (!motivo) throw err("Escribe por qué se anula.");
      var donde = null;
      st.todos("turnocaja").forEach(function (t) { (t.movimientos || []).forEach(function (m, i) { if (Number(m.id) === id) donde = { t: t, i: i, m: m }; }); });
      if (!donde) st.todos("vc_turno").forEach(function (t) { (t.movimientos || []).forEach(function (m, i) { if (Number(m.id) === id) donde = { t: t, i: i, m: m, viejo: true }; }); });
      if (!donde) throw err(id < 0 ? "Ese movimiento todavía no llega al computador: anúlalo cuando el PC lo registre." : "Esa plata es de un turno de caja que ya se cerró: no se puede devolver a la caja.");
      var m = donde.m, t = donde.t;
      // mismo orden de revisiones que el PC (ApiLocal.VentasCaja + CajaDatos.AnularMovimiento)
      if (abierto(t)) {
        if (m.estado !== "Activo") throw err("Ese movimiento ya está anulado.");
        if (Number(t.usuarioId) !== c.u.id && !c.u.esAdmin) throw err("Esa caja la abrió " + t.cajero + ": solo esa persona o un administrador pueden anular sus movimientos.");
      }
      if (SISTEMA.indexOf(m.categoria) >= 0)
        throw err("Ese movimiento es de " + (m.categoria === "Abono" ? "un abono: anúlalo en 📒 Cartera" : m.categoria === "Gasto" ? "un gasto: anúlalo en 💸 Gastos" : "una compra o pago: anúlalo en 🛍️ Compras") + ".");
      if (!abierto(t)) throw err("Esa plata es de un turno de caja que ya se cerró: no se puede devolver a la caja.");
      var tm = st.mut("turnocaja", t.id), mm = tm.movimientos[donde.i] = Object.assign({}, tm.movimientos[donde.i], { estado: "Anulado", motivo: motivo });
      var r = tm.resumen = tm.resumen || {}, monto = n0(mm.monto), entra = mm.tipo === "Ingreso";
      r.esperado = r.esperado || [];
      if (entra) r.ingresos = n0(r.ingresos) - monto; else r.egresos = n0(r.egresos) - monto;
      h.sumar(r.esperado, mm.medio, entra ? -monto : monto);
      return { ok: true };
    };
  });

  // =====================================================================================
  // PANTALLAS (solo en el navegador)
  // =====================================================================================
  if (typeof document === "undefined" || !G.CelMenu || !G.api) return;
  var api = G.api, hoja = G.hoja, pantalla = G.pantalla, toast = G.toast, esc = G.esc, plata = G.plata, q = G.q, todos = G.todos, vibrar = G.vibrar;
  // ---- Pestañas de una pantalla: Caja (Ahora · Cierres) y Ventas (Del día · Todo) ----
  // Las dejan cel-vc.js y cel-tr.js (el mismo código en los dos: la primera que cargue lo arma). Cualquier pantalla las pinta con
  // window.CelPestanas.html('caja' | 'ventas', claveActiva); un toque abre la otra con la MISMA cabecera (no suma a la ←).
  // Una pestaña cuya sección no cargó no sale.
  (function pestanasComunes(W) {
    if (typeof document === "undefined" || !document.head) return;
    if (!document.getElementById("mc-pestanas")) {
      var st = document.createElement("style"); st.id = "mc-pestanas";
      st.textContent = ".pestanas{display:flex;gap:4px;background:var(--borde);border-radius:12px;padding:4px;margin:6px 0 8px}" +
        ".pestanas button{flex:1;min-height:44px;border-radius:9px;font-weight:700;font-size:15px;color:var(--gris);background:none;padding:4px 6px;min-width:0}" +
        ".pestanas button.on{background:#fff;color:var(--pri2);box-shadow:0 1px 3px rgba(0,0,0,.15)}" +
        ".pest-linea{font-size:13px;color:var(--gris);margin:0 4px 6px}" +
        ".fila-b{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.fila-b>.btn{flex:1 1 140px;width:auto;font-size:15px;padding:12px 10px;min-height:48px}";
      document.head.appendChild(st);
    }
    if (W.CelPestanas) return;
    var P = W.CelPestanas = {
      caja: [{ k: "ahora", texto: "💰 Ahora", fn: "pantallaCaja", arg: [] }, { k: "cierres", texto: "📚 Cierres", fn: "pantallaCierresCaja", arg: [30] }],
      ventas: [{ k: "dia", texto: "🧾 Del día", fn: "pantallaVentas", arg: [] }, { k: "todo", texto: "📋 Todo", fn: "pantallaTransacciones", arg: [] }],
      linea: { ventas: "Del día = las facturas · Todo = ventas, abonos, gastos y movimientos de caja" },
      html: function (grupo, activa) {
        var l = (P[grupo] || []).filter(function (p) { return p.k === activa || typeof W[p.fn] === "function"; });
        if (l.length < 2) return "";
        return '<div class="pestanas" role="tablist">' + l.map(function (p) {
          return '<button role="tab" data-pest="' + grupo + ':' + p.k + '"' + (p.k === activa ? ' class="on" aria-selected="true"' : '') + '>' + p.texto + '</button>'; }).join("") + '</div>' +
          (P.linea[grupo] ? '<div class="pest-linea">' + P.linea[grupo] + '</div>' : '');
      },
      abrir: function (grupo, k) {
        var p = (P[grupo] || []).filter(function (y) { return y.k === k; })[0];
        if (p && typeof W[p.fn] === "function") W[p.fn].apply(W, p.arg);
      }
    };
    document.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest("[data-pest]");
      if (!b || b.classList.contains("on")) return;
      var x = String(b.dataset.pest).split(":");
      P.abrir(x[0], x[1]);
    });
  })(typeof window !== "undefined" ? window : globalThis);
  function iconoMedio(m) { return (G.ICONO_MEDIO && G.ICONO_MEDIO[m]) || ""; }
  function diaISO(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function mover(dia, n) { var d = new Date(dia + "T12:00"); d.setDate(d.getDate() + n); return diaISO(d); }
  var DSEM = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"], MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function diaBonito(dia) {
    if (dia === G.hoyISO(0)) return "Hoy";
    if (dia === G.hoyISO(-1)) return "Ayer";
    var d = new Date(dia + "T12:00"); return DSEM[d.getDay()] + " " + d.getDate() + " " + MES[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
  }
  function difTexto(d) { return d === 0 ? "✅ Cuadró" : d > 0 ? "Sobraron " + plata(d) : "Faltaron " + plata(-d); }
  function difColor(d) { return d === 0 ? "var(--verde)" : d > 0 ? "var(--pri)" : "var(--rojo)"; }
  /** Pide el motivo en una hoja (en vez de prompt, que en el celular se ve feo). */
  function pedirTexto(titulo, explica, ph, boton, alListo) {
    var v = hoja('<h2>' + titulo + '</h2>' + (explica ? '<div class="nota" style="color:var(--gris)">' + explica + '</div>' : '') +
      '<label>¿POR QUÉ?</label><input id="pt" placeholder="' + esc(ph || "") + '"><button class="btn b-pri" id="ok" style="margin-top:14px;background:var(--rojo)">' + boton + '</button>');
    var i = q(v, "#pt"); i.focus();
    q(v, "#ok").onclick = function () { var t = i.value.trim(); if (!t) { toast("Escribe por qué", true); return; } var b = this; b.disabled = true; alListo(t, v, function () { b.disabled = false; }); };
  }

  // ---------------------------------- VENTAS ----------------------------------
  var VR = { desde: "", hasta: "", q: "", modo: "dia" };
  G.pantallaVentas = function (dia) {
    if (dia) { VR.modo = "dia"; VR.desde = VR.hasta = dia; }
    if (!VR.desde) { VR.desde = VR.hasta = G.hoyISO(0); }
    var unDia = VR.modo === "dia";
    var chips = [["dia", "Un día"], ["7", "7 días"], ["mes", "Este mes"], ["pasado", "Mes pasado"], ["rango", "📅 Del… al…"]];
    pantalla("Ventas", "Las facturas", (G.CelPestanas ? G.CelPestanas.html("ventas", "dia") : "") +
      '<div class="chips">' + chips.map(function (c) { return '<button class="chip' + (VR.modo === c[0] ? " on" : "") + '" data-m="' + c[0] + '">' + c[1] + '</button>'; }).join("") + '</div>' +
      (unDia ? '<div class="chips" style="align-items:center"><button class="chip" id="va" aria-label="Día anterior">◀</button><button class="chip" id="vh">Hoy</button><button class="chip" id="vs" aria-label="Día siguiente">▶</button><input type="date" id="vd" value="' + VR.desde + '" class="fecha" style="min-width:0;max-width:100%"></div>'
        : '<div class="chips" style="align-items:center"><input type="date" id="vde" value="' + VR.desde + '" class="fecha" style="min-width:0;max-width:44%"> al <input type="date" id="vha" value="' + VR.hasta + '" class="fecha" style="min-width:0;max-width:44%"></div>') +
      '<input class="buscar" id="vq" placeholder="🔍 N° de venta, cliente o mascota" value="' + esc(VR.q) + '">' +
      '<div id="vt" class="nota"></div><div id="vl"><div class="vacio">Cargando…</div></div>', function () { G.pantallaVentas(); });
    todos(document, "[data-m]", function (b) {
      b.onclick = function () {
        var m = b.dataset.m, h0 = G.hoyISO(0); VR.modo = m;
        if (m === "dia") VR.desde = VR.hasta = h0;
        else if (m === "7") { VR.desde = G.hoyISO(-6); VR.hasta = h0; }
        else if (m === "mes") { VR.desde = h0.slice(0, 8) + "01"; VR.hasta = h0; }
        else if (m === "pasado") { var d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); VR.desde = diaISO(d); d.setMonth(d.getMonth() + 1); d.setDate(0); VR.hasta = diaISO(d); }
        G.pantallaVentas();
      };
    });
    if (unDia) {
      document.getElementById("va").onclick = function () { G.pantallaVentas(mover(VR.desde, -1)); };
      document.getElementById("vs").onclick = function () { G.pantallaVentas(mover(VR.desde, 1)); };
      document.getElementById("vh").onclick = function () { G.pantallaVentas(G.hoyISO(0)); };
      document.getElementById("vd").onchange = function () { if (this.value) G.pantallaVentas(this.value); };
    } else {
      var cambio = function () { var a = document.getElementById("vde").value, b = document.getElementById("vha").value; if (!a || !b) return; VR.modo = "rango"; VR.desde = a; VR.hasta = b; G.pantallaVentas(); };
      document.getElementById("vde").onchange = cambio; document.getElementById("vha").onchange = cambio;
    }
    var t = null;
    document.getElementById("vq").oninput = function () { var s = this.value.trim(); clearTimeout(t); t = setTimeout(function () { VR.q = s; cargarVentas(); }, 300); };
    cargarVentas();
  };
  function cargarVentas() {
    api("/api/vc/ventas", { desde: VR.desde, hasta: VR.hasta, q: VR.q }).then(function (r) {
      var vt = document.getElementById("vt"), vl = document.getElementById("vl"); if (!vt || !vl) return;
      vt.innerHTML = '<span style="color:var(--osc)">' + r.facturas + ' ventas · <b>' + plata(r.total) + '</b>' + (r.anuladas ? ' · ' + r.anuladas + ' anuladas' : '') + '</span>' +
        (r.hay > r.ventas.length ? '<br><small class="gris">Se ven las ' + r.ventas.length + ' más nuevas de ' + r.hay + ': busca o escoge menos días.</small>' : '') +
        (r.incompleto ? '<br><small style="color:var(--ambar)">Sin el computador solo se ven los últimos ' + DIAS_NUBE + ' días.</small>' : '');
      var grupos = [], ult = null;
      r.ventas.forEach(function (x) { if (!ult || ult.dia !== x.dia) grupos.push(ult = { dia: x.dia, l: [], tot: 0 }); ult.l.push(x); if (x.estado === "Activa") ult.tot += x.total; });
      var variosDias = r.desde !== r.hasta;
      vl.innerHTML = r.ventas.length ? grupos.map(function (g) {
        return (variosDias ? '<div class="titulo">' + esc(diaBonito(g.dia)) + ' · ' + plata(g.tot) + '</div>' : '') + '<div class="lista">' + g.l.map(function (x) {
          return '<button class="item' + (x.estado !== "Activa" ? " anulado" : "") + '" data-v="' + x.id + '"><div class="n"><b>No. ' + esc(x.numero) + ' · ' + esc(x.cliente || "Mostrador") + '</b><small>' + x.hora +
            (x.mascota ? ' · ' + esc(x.mascota) : '') + ' · ' + esc(x.medios || "") + ' · ' + esc(x.cajero || "") + '</small>' +
            (x.estado !== "Activa" ? '<small class="rojo">ANULADA · ' + esc(x.motivo || "") + '</small>' : '') + (x.enCamino ? '<small style="color:var(--ambar)">⏳ en camino al PC</small>' : '') +
            '</div><div class="v">' + plata(x.total) + '</div></button>'; }).join("") + '</div>';
      }).join("") : '<div class="vacio">' + (VR.q ? 'No hay ventas con eso.' : 'No hubo ventas ' + (variosDias ? 'en esos días.' : 'este día.')) + '</div>';
      todos(vl, "[data-v]", function (b) { b.onclick = function () { G.hojaVenta(+b.dataset.v); }; });
    }, function (e) { toast(e.message, true); });
  }

  /** El detalle de una venta: tiquete (imprimir, WhatsApp) y anular. alCambiar = qué recargar después de anular. */
  G.hojaVenta = function (id, alCambiar) {
    api("/api/vc/venta", { id: id }).then(function (x) {
      var anulable = x.estado === "Activa" && x.turnoAbierto;
      var v = hoja('<h2>🧾 Venta No. ' + esc(x.numero) + '</h2><small class="gris">' + esc(x.fecha) + ' · ' + esc(x.caja || "") + ' · ' + esc(x.cajero || "") + '</small>' +
        (x.provisional ? '<div class="nota" style="color:var(--ambar)">⏳ En camino al computador (el número es provisional).</div>' : '') +
        '<div class="linea"><span>Cliente</span><b>' + esc(x.cliente || "Mostrador") + (x.mascota ? ' · ' + esc(x.mascota) : '') + '</b></div>' +
        x.lineas.map(function (l) { return '<div class="linea"><span>' + esc(l.nombre) + (l.cantidad !== 1 ? ' × ' + G.cant(l.cantidad) : '') + '</span><b>' + plata(l.valor) + '</b></div>'; }).join("") +
        (x.descuento > 0 ? '<div class="linea"><span>Descuento</span><b>-' + plata(x.descuento) + '</b></div>' : '') +
        '<div class="linea total"><span>TOTAL</span><b>' + plata(x.total) + '</b></div>' +
        x.pagos.filter(function (p) { return p.monto > 0 || x.pagos.length === 1; }).map(function (p) { return '<div class="linea"><span>' + iconoMedio(p.medio) + ' ' + (p.medio === "Fiado" ? "Fiado (a su cuenta)" : esc(p.medio)) + '</span><b>' + plata(p.monto) + '</b></div>'; }).join("") +
        (x.cambio > 0 ? '<div class="linea"><span>Cambio</span><b>' + plata(x.cambio) + '</b></div>' : '') +
        (x.fiado > 0 && x.saldo != null ? '<div class="linea"><span>📒 Debe hoy</span><b class="rojo">' + plata(x.saldo) + '</b></div>' : '') +
        (x.nota ? '<div class="nota">📝 ' + esc(x.nota) + '</div>' : '') +
        '<button class="btn b-pri" id="tiq" style="margin-top:12px">🧾 Tiquete: imprimir o mandar por WhatsApp</button>' +
        (x.estado !== "Activa" ? '<div class="aviso">🚫 ANULADA · ' + esc(x.motivo || "") + '</div>'
          : anulable ? '<button class="btn b-neu" id="anu" style="margin-top:8px;color:var(--rojo)">🚫 Anular esta venta</button>'
          : '<div class="nota" style="color:var(--gris)">No se puede anular: su caja ya se cerró (la plata se entregó en el arqueo).</div>'));
      q(v, "#tiq").onclick = function () { G.mostrarTiquete(x); };
      var a = q(v, "#anu"); if (a) a.onclick = function () {
        v.remove();
        pedirTexto("🚫 Anular venta No. " + esc(x.numero), "Vuelven los productos al inventario, la plata sale de la caja, el fiado se le quita al cliente y los baños quedan otra vez por cobrar.",
          "Se cobró mal, el cliente devolvió…", "🚫 Anular", function (motivo, h2, listo) {
            api("/api/venta/anular", { id: x.id, motivo: motivo }).then(function () {
              h2.remove(); vibrar(); toast("✔ Venta anulada");
              if (alCambiar) alCambiar(); else if (document.getElementById("vl")) cargarVentas();
            }, function (e) { listo(); toast(e.message, true); });
          });
      };
    }, function (e) { toast(e.message, true); });
  };

  // ---------------------------------- CAJA ----------------------------------
  G.pantallaCaja = function () {
    pantalla("Caja", "Ahora", (G.CelPestanas ? G.CelPestanas.html("caja", "ahora") : "") + '<div id="cj"><div class="vacio">Cargando…</div></div>' +
      (G.CelPestanas ? '' : '<button class="btn b-neu" id="ant" style="margin-top:14px">📚 Cierres de caja anteriores</button>'), function () { G.pantallaCaja(); });
    var ant = document.getElementById("ant"); if (ant) ant.onclick = function () { G.pantallaCierresCaja(30); };
    api("/api/cajas", {}).then(function (c) {
      var z = document.getElementById("cj"); if (!z) return;
      var admin = typeof G.soyAdmin === "function" && G.soyAdmin();
      var abrir = (c.mio || !c.libres.length) ? '' : '<div class="card"><h3>🔓 Abrir mi caja</h3><div class="nota" style="color:var(--gris)">La BASE es la plata que hay en el cajón para dar cambio.</div><label class="mini">CAJA</label><select id="cCaja">' +
        c.libres.map(function (x) { return '<option value="' + x.id + '">' + esc(x.nombre) + '</option>'; }).join("") +
        '</select><label class="mini">BASE EN EFECTIVO</label>' + G.campoPlata("cBase", 0) + '<button class="btn b-pri" id="cAbrir" style="margin-top:10px">🔓 Abrir</button></div>';
      if (!c.abiertos.length) { z.innerHTML = abrir || '<div class="vacio">No hay cajas.</div>'; G.enlazarAbrir(); return; }
      // al administrador, con cajas ya abiertas, abrir la suya va plegado (casi siempre viene a mirar, no a abrir)
      if (abrir && admin) abrir = '<details class="card" style="margin-top:12px"><summary style="min-height:44px;display:flex;align-items:center;font-weight:700;color:var(--pri2);cursor:pointer">🔓 Abrir otra caja</summary>' +
        abrir.replace('<div class="card"><h3>🔓 Abrir mi caja</h3>', '<div>') + '</details>';
      G.CJ.turno = G.turnoElegido(c) || c.abiertos[0].id;
      z.innerHTML = (admin && c.abiertos.length > 1 ? '<div id="cjTodas"></div>' : '') +
        (c.abiertos.length > 1 ? '<div class="chips">' + c.abiertos.map(function (t) { return '<button class="chip' + (t.id === G.CJ.turno ? " on" : "") + '" data-tc="' + t.id + '">' + esc(t.caja) + ' · ' + (t.mio ? "yo" : esc(t.cajero)) + '</button>'; }).join("") + '</div>' : '') +
        '<div id="res"><div class="vacio">Cargando…</div></div>' + abrir;
      todos(z, "[data-tc]", function (b) { b.onclick = function () { localStorage.setItem("mc_turno", b.dataset.tc); G.pantallaCaja(); }; });
      G.enlazarAbrir(); G.cargarResumenCaja();
      if (admin && c.abiertos.length > 1) totalCajas(c.abiertos);
    }, function (e) { toast(e.message, true); });
  };
  /** Al administrador: lo que debe haber en TODAS las cajas abiertas, sumado por medio de pago (una lectura por caja). */
  function totalCajas(abiertos) {
    Promise.all(abiertos.map(function (t) { return api("/api/vc/turno", { id: t.id }).catch(function () { return null; }); })).then(function (rs) {
      var z = document.getElementById("cjTodas"); if (!z) return;
      var ok = rs.filter(function (r) { return r && r.esperado; }), porMedio = {}, orden = [], ventas = 0;
      if (!ok.length) return;
      ok.forEach(function (r) {
        ventas += +r.ventas || 0;
        r.esperado.forEach(function (e) { if (e.medio === "Fiado") return; if (porMedio[e.medio] == null) { porMedio[e.medio] = 0; orden.push(e.medio); } porMedio[e.medio] += +e.valor || 0; });
      });
      var total = orden.reduce(function (s, m) { return s + porMedio[m]; }, 0);
      z.innerHTML = '<div class="card"><h3>Todas las cajas abiertas (' + ok.length + ')</h3>' +
        '<div class="kpis"><div><small>DEBE HABER</small><b>' + plata(total) + '</b></div><div><small>VENDIDO</small><b>' + plata(ventas) + '</b></div></div>' +
        orden.filter(function (m) { return porMedio[m] !== 0 || m === "Efectivo"; }).map(function (m) {
          return '<div class="linea"><span>' + iconoMedio(m) + ' ' + esc(m) + '</span><b>' + plata(porMedio[m]) + '</b></div>'; }).join("") +
        (ok.length < abiertos.length ? '<small class="gris">No se pudo leer ' + (abiertos.length - ok.length) + ' de las cajas.</small>' : '') + '</div>' +
        '<div class="titulo">CADA CAJA</div>';
    });
  }

  /** El turno abierto escogido: lo vendido, cómo pagaron, lo que debe haber, entradas y salidas (con anular) y sus facturas. */
  G.cargarResumenCaja = function () {
    api("/api/vc/turno", { id: G.CJ.turno }).then(function (r) {
      var z = document.getElementById("res"); if (!z) return;
      z.innerHTML = '<div class="card"><h3>' + esc(r.turno.caja) + ' · ' + esc(r.turno.cajero) + '</h3><small class="gris">Abierta ' + esc(r.turno.abrio) + ' · base ' + plata(r.turno.baseEfectivo) + '</small>' +
        resumenHtml(r) + '</div>' +
        '<div class="botones3"><button class="btn b-neu" id="ent">➕ Entrada</button><button class="btn b-neu" id="sal">➖ Salida</button>' + (r.puedeCerrar ? '<button class="btn b-pri" id="cer">🔒 Cerrar</button>' : '') + '</div>' +
        '<div class="titulo">ENTRADAS Y SALIDAS</div>' + movimientosHtml(r) +
        (r.lista.length ? '<button class="btn b-neu" id="fac" style="margin-top:10px">🧾 Las ' + r.lista.length + ' facturas de este turno</button>' : '');
      document.getElementById("ent").onclick = function () { G.hojaMovimiento(true); };
      document.getElementById("sal").onclick = function () { G.hojaMovimiento(false); };
      var c = document.getElementById("cer"); if (c) c.onclick = function () { G.hojaCerrar(r); };
      var f = document.getElementById("fac"); if (f) f.onclick = function () { hojaFacturas(r, G.cargarResumenCaja); };
      enlazarAnular(z, r, G.cargarResumenCaja);
    }, function (e) { toast(e.message, true); });
  };

  function resumenHtml(r) {
    var lin = function (a, b, cls) { return '<div class="linea"><span>' + a + '</span><b' + (cls ? ' class="' + cls + '"' : '') + '>' + b + '</b></div>'; };
    return '<div class="kpis"><div><small>VENDIDO</small><b>' + plata(r.ventas) + '</b><small>' + r.facturas + ' facturas' + (r.anuladas ? ' · ' + r.anuladas + ' anul.' : '') + '</small></div>' +
      '<div><small>FIADO</small><b>' + plata(r.fiado) + '</b></div><div><small>ABONOS</small><b>' + plata(r.abonos) + '</b></div><div><small>SALIDAS</small><b>' + plata(r.egresos) + '</b></div></div>' +
      '<h4>LO VENDIDO</h4>' + lin("✂️ Servicios", plata(r.servicios)) + lin("🛍️ Productos", plata(r.productos)) + (r.descuentos > 0 ? lin("Descuentos", "-" + plata(r.descuentos)) : '') +
      (r.porMedio.length ? '<h4>CÓMO PAGARON</h4>' + r.porMedio.map(function (m) { return lin(iconoMedio(m.medio) + ' ' + esc(m.medio), plata(m.valor), m.medio === "Fiado" ? "rojo" : ""); }).join("") : '') +
      '<h4>OTRAS</h4>' + lin("Base", plata(r.turno.baseEfectivo)) + lin("📒 Abonos recibidos", plata(r.abonos)) + lin("➕ Entradas", plata(r.ingresos)) + lin("➖ Salidas", plata(-r.egresos), "rojo") +
      '<h4>DEBE HABER</h4>' + r.esperado.filter(function (e) { return e.valor !== 0 || e.medio === "Efectivo"; }).map(function (e) { return lin(iconoMedio(e.medio) + ' ' + esc(e.medio), plata(e.valor)); }).join("");
  }
  function movimientosHtml(r) {
    return r.movimientos.length ? r.movimientos.slice().reverse().map(function (m) {
      return '<div class="hist' + (m.estado !== "Activo" ? " anulado" : "") + '"><div class="n"><b>' + esc(m.categoria) + (m.dueno ? ' · ' + esc(m.dueno) : '') + '</b><small>' + m.hora + ' · ' + esc(m.concepto || "") + ' · ' + esc(m.medio) +
        (m.quien ? ' · ' + esc(m.quien) : '') + (m.estado !== "Activo" ? ' · ANULADO' : '') + '</small>' + (m.anulable ? '<small><button class="link" data-anu="' + m.id + '" style="color:var(--rojo)">🚫 Anular</button></small>' : '') +
        '</div><div class="v ' + (m.tipo === "Egreso" ? "rojo" : "") + '">' + (m.tipo === "Egreso" ? "-" : "") + plata(m.monto) + '</div></div>';
    }).join("") : '<div class="vacio">Sin entradas ni salidas.</div>';
  }
  function enlazarAnular(z, r, alCambiar) {
    todos(z, "[data-anu]", function (b) {
      b.onclick = function () {
        var m = r.movimientos.filter(function (x) { return x.id === +b.dataset.anu; })[0]; if (!m) return;
        pedirTexto("🚫 Anular " + esc(m.categoria) + " de " + plata(m.monto), esc(m.concepto || "") + " · " + esc(m.medio), "Se registró mal, era otro valor…", "🚫 Anular", function (motivo, v, listo) {
          api("/api/vc/caja/anular", { id: m.id, motivo: motivo }).then(function () { v.remove(); vibrar(); toast("✔ Anulado"); alCambiar(); }, function (e) { listo(); toast(e.message, true); });
        });
      };
    });
  }
  function hojaFacturas(r, alCambiar) {
    var v = hoja('<h2>🧾 Facturas · ' + esc(r.turno.caja) + '</h2><small class="gris">' + esc(r.turno.cajero) + ' · ' + esc(r.turno.abrio) + '</small><div class="lista">' + r.lista.map(function (x) {
      return '<button class="item' + (x.estado !== "Activa" ? " anulado" : "") + '" data-v="' + x.id + '"><div class="n"><b>No. ' + esc(x.numero) + ' · ' + esc(x.cliente || "Mostrador") + '</b><small>' + esc(x.hora) +
        (x.mascota ? ' · ' + esc(x.mascota) : '') + ' · ' + esc(x.medios) + (x.estado !== "Activa" ? ' · ANULADA' : '') + '</small></div><div class="v">' + plata(x.total) + '</div></button>'; }).join("") + '</div>');
    todos(v, "[data-v]", function (b) { b.onclick = function () { v.remove(); G.hojaVenta(+b.dataset.v, alCambiar); }; });
  }

  // ------------------------- CIERRES DE CAJA ANTERIORES -------------------------
  function pantallaCierres(dias) {
    pantalla("Caja", "Cierres", (G.CelPestanas ? G.CelPestanas.html("caja", "cierres") : "") + '<div class="chips">' + [[7, "7 días"], [30, "30 días"], [60, "60 días"]].map(function (c) { return '<button class="chip' + (c[0] === dias ? " on" : "") + '" data-d="' + c[0] + '">' + c[1] + '</button>'; }).join("") +
      '</div><div id="tn" class="nota"></div><div id="tl" class="lista"><div class="vacio">Cargando…</div></div>', function () { G.pantallaCierresCaja(dias); });
    todos(document, "[data-d]", function (b) { b.onclick = function () { G.pantallaCierresCaja(+b.dataset.d); }; });
    api("/api/vc/turnos", { desde: G.hoyISO(-(dias - 1)), hasta: G.hoyISO(0) }).then(function (r) {
      var tl = document.getElementById("tl"); if (!tl) return;
      var cerr = r.turnos.filter(function (t) { return !t.abierto; }), faltan = 0, sobran = 0;
      cerr.forEach(function (t) { if (t.diferencia < 0) faltan += -t.diferencia; else sobran += t.diferencia; });
      document.getElementById("tn").innerHTML = '<span style="color:var(--osc)">' + cerr.length + ' cierres' + (faltan ? ' · faltaron <b class="rojo">' + plata(faltan) + '</b>' : '') + (sobran ? ' · sobraron <b>' + plata(sobran) + '</b>' : '') + '</span>' +
        (r.incompleto ? '<br><small style="color:var(--ambar)">Sin el computador solo se ven los últimos ' + DIAS_NUBE + ' días.</small>' : '');
      tl.innerHTML = r.turnos.length ? r.turnos.map(function (t) {
        return '<button class="item" data-t="' + t.id + '"><div class="n"><b>' + esc(t.caja) + ' · ' + esc(t.cajero) + (t.mio ? ' (yo)' : '') + '</b><small>Abrió ' + esc(t.abrio) + (t.cerro ? ' · cerró ' + esc(t.cerro.slice(-5)) : '') + '</small>' +
          '<small style="color:' + (t.abierto ? 'var(--verde)' : difColor(t.diferencia)) + ';font-weight:700">' + (t.abierto ? '🟢 Abierta' : difTexto(t.diferencia)) + (t.enCamino ? ' · ⏳ en camino' : '') + '</small></div><div class="v">' + plata(t.ventas) + '<small>vendido</small></div></button>'; }).join("")
        : '<div class="vacio">No hubo turnos de caja en esos días.</div>';
      todos(tl, "[data-t]", function (b) { b.onclick = function () { hojaTurnoCaja(+b.dataset.t, function () { G.pantallaCierresCaja(dias); }); }; });
    }, function (e) { toast(e.message, true); });
  }
  G.pantallaCierresCaja = pantallaCierres;

  function textoCierre(r) {
    var t = r.turno, l = ["*" + t.caja + " · " + t.cajero + "*", "Abrió " + t.abrio + (t.cerro ? " · cerró " + t.cerro : " · sigue abierta"),
      "Vendido: " + plata(r.ventas) + " (" + r.facturas + " facturas)", "Servicios " + plata(r.servicios) + " · Productos " + plata(r.productos)];
    r.porMedio.forEach(function (m) { l.push(m.medio + ": " + plata(m.valor)); });
    l.push("Base " + plata(t.baseEfectivo) + " · Abonos " + plata(r.abonos) + " · Entradas " + plata(r.ingresos) + " · Salidas " + plata(r.egresos));
    if (r.arqueo.length) { l.push("— Arqueo —"); r.arqueo.forEach(function (a) { l.push(a.medio + ": debía " + plata(a.esperado) + (a.contado == null ? "" : ", contó " + plata(a.contado))); }); }
    if (!t.abierto) l.push(difTexto(t.diferencia));
    if (t.nota) l.push("Nota: " + t.nota);
    return l.join("\n");
  }
  function hojaTurnoCaja(id, alCambiar) {
    api("/api/vc/turno", { id: id }).then(function (r) {
      var t = r.turno;
      var v = hoja('<h2>' + (t.abierto ? '🟢 ' : '🔒 ') + esc(t.caja) + ' · ' + esc(t.cajero) + '</h2><small class="gris">Abrió ' + esc(t.abrio) + (t.cerro ? ' · cerró ' + esc(t.cerro) : ' · sigue abierta') + '</small>' +
        (r.enCamino ? '<div class="nota" style="color:var(--ambar)">⏳ Hay cambios en camino al computador.</div>' : '') +
        (!t.abierto ? '<div class="estado ' + (t.diferencia === 0 ? "bien" : "mal") + '" style="margin-top:10px">' + difTexto(t.diferencia) + '</div>' : '') +
        (r.arqueo.length ? '<h3 style="margin-top:12px">Arqueo</h3><div class="linea"><small class="gris">MEDIO</small><small class="gris">DEBÍA · CONTÓ</small></div>' + r.arqueo.map(function (a) {
          return '<div class="linea"><span>' + iconoMedio(a.medio) + ' ' + esc(a.medio) + '</span><b>' + plata(a.esperado) + ' · ' + (a.contado == null ? '⏳' : plata(a.contado)) +
            (a.diferencia ? ' <small style="color:' + difColor(a.diferencia) + '">(' + (a.diferencia > 0 ? "+" : "") + plata(a.diferencia) + ')</small>' : '') + '</b></div>'; }).join("") : '') +
        (t.nota ? '<div class="nota">📝 ' + esc(t.nota) + '</div>' : '') +
        '<div class="card" style="margin-top:10px">' + resumenHtml(r) + '</div>' +
        '<h3 style="margin-top:12px">Entradas y salidas</h3><div id="mv">' + movimientosHtml(r) + '</div>' +
        (r.lista.length ? '<button class="btn b-neu" id="fac" style="margin-top:10px">🧾 Sus ' + r.lista.length + ' facturas</button>' : '') +
        '<button class="btn b-pri" id="com" style="margin-top:8px">📤 Compartir el cierre</button>');
      var f = q(v, "#fac"); if (f) f.onclick = function () { v.remove(); hojaFacturas(r, alCambiar); };
      enlazarAnular(v, r, function () { v.remove(); if (alCambiar) alCambiar(); });
      q(v, "#com").onclick = function () {
        var txt = textoCierre(r);
        if (navigator.share) navigator.share({ text: txt }).catch(function () {});
        else window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank");
      };
    }, function (e) { toast(e.message, true); });
  }
  G.hojaTurnoCaja = hojaTurnoCaja;

  // ---------------------------------- VENDER ----------------------------------
  /** Como el de celular.html, pero con /api/vc/vender: también los baños de la mascota que siguen abiertos (paga antes). */
  G.cargarVender = function (pedido) {
    G.cargando("Cargando…");
    api("/api/vc/vender", pedido).then(function (j) {
      G.cargando();
      var V = G.V; if (!V) return;
      V.datos = j; V.turno = G.turnoElegido(j.cajas);
      if (j.mascota) V.mascota = { id: j.mascota.id, nombre: j.mascota.nombre };
      if (j.dueno) V.cliente = j.dueno;
      if (j.mascota && !V.lineas.length && j.servicios.length && !j.banos.some(function (b) { return b.mascotaId === j.mascota.id; })) V.pesta = "servicios";
      G.pintarVender();
      if (j.mascota && j.mascota.alerta) toast("⚠️ " + j.mascota.nombre + ": " + j.mascota.alerta);
    }, function (e) { G.cargando(); toast(e.message, true); });
  };
  var pintarCatalogoBase = G.pintarCatalogo;
  G.pintarCatalogo = function () {
    var V = G.V, c = document.getElementById("catalogo");
    if (!V || !c || V.pesta !== "banos") { pintarCatalogoBase(); return; }
    var j = V.datos;
    c.innerHTML = j.banos.length ? '<div class="lista">' + j.banos.map(function (b) {
      var ya = V.lineas.some(function (l) { return l.turno === b.id; });
      return '<button class="item' + (b.pendiente ? " pend" : "") + (ya ? " ya" : "") + '" data-b="' + b.id + '"><div class="n"><b>' + esc(b.mascota) + '</b><small>' + esc(b.dueno || "") + ' · ' + esc(b.servicios) + '</small><small>' +
        (b.pendiente ? '⏳ Entregada sin pagar · ' + esc(b.dia) : b.adelantado ? '🛁 ' + esc(b.estado || "En el baño") + ' · paga antes' : '✅ Lista para recoger') + '</small></div><div class="v">' + plata(b.total) + (ya ? '<small>en la cuenta</small>' : '') + '</div></button>'; }).join("") + '</div>'
      : '<div class="vacio">No hay baños listos ni pendientes de pago.' + (V.mascota ? '' : '<br>Escoge la mascota arriba para cobrarle uno que sigue en el baño.') + '</div>';
    todos(c, "[data-b]", function (x) {
      x.onclick = function () {
        var b = j.banos.filter(function (y) { return y.id === +x.dataset.b; })[0];
        if (V.lineas.some(function (l) { return l.turno === b.id; })) { toast("Ese baño ya está en la cuenta"); return; }
        if (V.cliente && b.duenoId && V.cliente.id !== b.duenoId && V.lineas.length) { toast("Ese baño es de " + b.dueno + " y la cuenta es de " + V.cliente.nombre + ". Cobra esta cuenta primero.", true); return; }
        // la línea del baño es la del armazón (ponerBano): la misma que manda /api/cobrar desde siempre
        if (typeof G.ponerBano === "function") { if (!G.ponerBano(b)) { toast("Ese baño ya está en la cuenta"); return; } }
        else {
          V.lineas.push({ turno: b.id, nombre: "🛁 " + b.mascota + " · " + b.servicios, cantidad: 1, precio: b.total, fija: true });
          if ((!V.cliente || V.cliente.id !== b.duenoId) && b.duenoId) { V.cliente = { id: b.duenoId, nombre: b.dueno, saldo: 0 }; V.mascota = { id: b.mascotaId, nombre: b.mascota }; G.refrescarCliente(); }
        }
        vibrar(); G.pintarVender();
      };
    });
  };

  /** ¿A quién? Por el nombre o teléfono del dueño, o por el nombre de la mascota. Se puede vender al dueño sin escoger mascota. */
  G.hojaCliente = function () {
    var V = G.V;
    var v = hoja('<h2>👤 ¿A quién se le vende?</h2><input class="buscar" id="bc" placeholder="🔍 Dueño, teléfono o mascota"><div id="lc" class="lista"></div>' +
      '<div class="nota" style="color:var(--gris)">Toca el nombre para venderle al dueño, o la mascota para sus precios.</div>' +
      '<button class="btn b-neu" id="sin" style="margin-top:10px">Sin cliente (mostrador)</button>');
    var bc = q(v, "#bc"), t = null;
    var pintar = function (lista) {
      q(v, "#lc").innerHTML = lista.length ? lista.map(function (c) {
        return '<div class="item col"><button class="n" data-c="' + c.id + '" data-m="0"><b>' + esc(c.nombre) + '</b><small>' + esc(c.telefono || "") + (c.saldo > 0 ? ' · debe ' + plata(c.saldo) : c.saldo < 0 ? ' · a favor ' + plata(-c.saldo) : '') + (c.cupo > 0 ? ' · cupo ' + plata(c.cupo) : '') + '</small></button>' +
          '<div class="mascotas">' + c.mascotas.map(function (m) { return '<button class="chip" data-c="' + c.id + '" data-m="' + m.id + '">' + G.emoji(m.especie) + ' ' + esc(m.nombre) + '</button>'; }).join("") + '</div></div>'; }).join("")
        : '<div class="vacio">' + (bc.value.trim().length < 2 ? 'Escribe para buscar.' : 'No hay nadie con eso.') + '</div>';
      todos(q(v, "#lc"), "[data-c]", function (b) {
        b.onclick = function () {
          var c = lista.filter(function (x) { return x.id === +b.dataset.c; })[0];
          var m = c.mascotas.filter(function (x) { return x.id === +b.dataset.m; })[0];
          if (V.cliente && V.cliente.id !== c.id && V.lineas.some(function (l) { return l.turno; })) { toast("En la cuenta hay un baño de " + V.cliente.nombre + ". Cóbralo primero o quítalo para cambiar de cliente.", true); return; }
          V.cliente = { id: c.id, nombre: c.nombre, saldo: c.saldo, cupo: c.cupo, telefono: c.telefono }; V.mascota = m ? { id: m.id, nombre: m.nombre } : null;
          v.remove();
          if (m) G.cargarVender({ mascota: m.id }); else G.cargarVender({ dueno: c.id });
        };
      });
    };
    bc.oninput = function () { clearTimeout(t); t = setTimeout(function () { var s = bc.value.trim(); if (s.length < 2) { pintar([]); return; } api("/api/vc/clientes", { q: s }).then(pintar, function (e) { toast(e.message, true); }); }, 250); };
    q(v, "#sin").onclick = function () {
      if (V.lineas.some(function (l) { return l.turno; })) { toast("En la cuenta hay un baño: cóbralo al dueño o quítalo de la cuenta.", true); return; }
      V.cliente = null; V.mascota = null; v.remove(); G.cargarVender({});
    };
    bc.focus(); pintar([]);
  };

  /** Si no hay caja abierta, se abre aquí mismo (con la base) y se sigue cobrando. */
  function abrirCajaYSeguir(seguir) {
    api("/api/cajas", {}).then(function (c) {
      if (c.abiertos.length) { seguir(c); return; }
      if (!c.libres.length) { toast("No hay cajas para abrir.", true); return; }
      var v = hoja('<h2>💰 Primero abre la caja</h2><div class="nota" style="color:var(--gris)">No hay ninguna caja abierta. La BASE es la plata que hay en el cajón para dar cambio.</div><label>CAJA</label><select id="cc">' +
        c.libres.map(function (x) { return '<option value="' + x.id + '">' + esc(x.nombre) + '</option>'; }).join("") + '</select><label>BASE EN EFECTIVO</label>' + G.campoPlata("cb", 0) +
        '<button class="btn b-pri" id="ok" style="margin-top:14px">🔓 Abrir y cobrar</button>');
      G.enlazarPlata(q(v, "#cb"));
      q(v, "#ok").onclick = function () {
        var b = this; b.disabled = true;
        api("/api/caja/abrir", { caja: +q(v, "#cc").value, base: String(G.num(q(v, "#cb").value)) }).then(function (r) {
          localStorage.setItem("mc_turno", r.turno); v.remove(); toast("✔ Caja abierta"); seguir(r.cajas);
        }, function (e) { b.disabled = false; toast(e.message, true); });
      };
    }, function (e) { toast(e.message, true); });
  }
  var hojaCobrarBase = G.hojaCobrar;
  G.hojaCobrar = function () {
    var V = G.V, args = arguments, yo = this;
    if (!V || !V.lineas.length) { toast("La cuenta está vacía", true); return; }
    var seguir = function (cajas) {
      V.datos.cajas = cajas; V.turno = G.turnoElegido(cajas);
      hojaCobrarBase.apply(yo, args);   // la hoja de cobro del armazón (con sus medios, mixto y "varios medios"), con lo que le pasen
      // lo que debe y el cupo de fiado, como el cuadro de cobrar del PC
      var hs = document.querySelectorAll(".velo .hoja h2"), h2 = hs[hs.length - 1];
      if (h2 && V.cliente && V.cliente.id) {
        var cli = V.cliente, n = document.createElement("div"); n.className = "nota";
        var libre = cli.cupo > 0 ? Math.max(0, cli.cupo - (cli.saldo || 0)) : null;
        n.innerHTML = '👤 ' + esc(cli.nombre) + (cli.saldo > 0 ? ' · <span class="debe">debe ' + plata(cli.saldo) + '</span>' : cli.saldo < 0 ? ' · <span class="afavor">a favor ' + plata(-cli.saldo) + '</span>' : '') +
          (libre != null ? '<br><small class="gris">Cupo ' + plata(cli.cupo) + ': se le puede fiar hasta ' + plata(libre) + '</small>' : '');
        h2.parentNode.insertBefore(n, h2.nextSibling);
      }
    };
    if (V.datos && V.datos.cajas && V.datos.cajas.abiertos.length) seguir(V.datos.cajas);
    else if (typeof G.hojaAbrirCaja === "function") G.hojaAbrirCaja(seguir);   // la del armazón: abre aquí mismo sin perder la cuenta
    else abrirCajaYSeguir(seguir);
  };

  G.CelMenu.push({ k: "caja", icono: "💰", texto: "Caja", linea: "Abrir, entradas, salidas, cerrar y los cierres", grupo: "plata", orden: 10, abrir: function () { G.pantallaCaja(); } });
  G.CelMenu.push({ k: "ventas", icono: "🧾", texto: "Ventas", linea: "Las facturas del día y todo el movimiento", grupo: "plata", orden: 20, abrir: function () { G.pantallaVentas(""); } });
  // Cierres de caja es la pestaña "Cierres" de Caja: no sale en Más (irA("cierres") sí la abre).
  G.CelMenu.push({ k: "cierres", icono: "📚", texto: "Cierres de caja", dentroDe: "caja", abrir: function () { G.pantallaCierresCaja(30); } });
})();
