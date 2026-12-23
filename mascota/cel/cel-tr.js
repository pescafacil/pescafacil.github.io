// Sección "🧾 Transacciones del día" en el celular (como Inicio → Transacciones de PescaFácil).
// En UNA lista todo lo que pasó en el día (o en un rango): ventas, abonos, gastos, entradas y salidas de caja, aperturas y
// cierres, compras y pagos a proveedores y baños entregados sin pagar. Quien no es administrador ve solo LO SUYO.
// PC (WiFi): /api/tr/lista {desde, hasta} y /api/tr/anular {tipo, id, motivo} (Utilidades/Red/ApiLocal.Transacciones.cs).
// Sin el PC (MotorNube): la misma respuesta armada con los items "tr_fila" (los sube NubeCel.Transacciones.cs), "venta",
// "turno" y "turnocaja", más lo que va en camino (ops que el PC todavía no aplicó), marcado "⏳ en camino".
(function () {
  "use strict";

  var PREFIJO = { Venta: "ve-", Abono: "ab-", Gasto: "ga-", Entrada: "mv-", Salida: "mv-", Compra: "co-", Pago: "pa-" };
  var DIAS_NUBE = 7, MAX_DIAS = 31;

  // ===================================================================================================
  //                                 MODO NUBE (sin el PC prendido)
  // ===================================================================================================
  if (window.MotorNube) MotorNube.extender(function (x) {
    var h = x.h, n0 = h.n0;
    var CAT_GASTO = ["Arriendo", "Servicios públicos", "Nómina", "Insumos del baño", "Veterinaria", "Aseo", "Transporte", "Publicidad", "Mantenimiento", "Impuestos", "Otros"];
    var CAT_ING = ["Ingreso", "Base adicional"], CAT_EGR = ["Gasto", "Retiro", "Otra salida"];
    var DE_CAJA = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia"];
    var SISTEMA = ["Abono", "Gasto", "Compra", "Pago a proveedor"];

    function abiertoTc(tc) { return !!tc && (tc.abierto === true || tc.abierto === "true"); }
    function trMedio(m) { return m === "PorFuera" ? "Por fuera" : (m || ""); }

    /** La misma fila de ApiLocal.TrFila (todas las claves). */
    function fila(k, tipo, id, fecha, titulo, detalle, monto, signo, medio, efectivo, quien, estado, anulada, motivo, puede, turnoCaja) {
      return { k: k, tipo: tipo, id: id, fecha: fecha, titulo: titulo || "", detalle: detalle || "", monto: monto, signo: signo, medio: medio || "", pagos: [],
        efectivo: efectivo, quien: quien || "", estado: estado || "", anulada: !!anulada, motivo: motivo || "", puedeAnular: !!puede, turnoCaja: turnoCaja || 0,
        duenoId: 0, numero: "", cliente: "", mascota: "", caja: "", diferencia: 0, enCamino: false };
    }

    function filaVenta(st, v) {
      var tc = st.get("turnocaja", v.turnoCajaId), activa = v.estado === "Activa", medios = [], efectivo = 0;
      (v.pagos || []).forEach(function (p) {
        if (n0(p.monto) > 0 && medios.indexOf(p.medio) < 0) medios.push(p.medio);
        if (p.medio === "Efectivo") efectivo += n0(p.monto);
      });
      var f = fila("ve-" + v.id, "Venta", v.id, v.fechaIso || h.iso(h.fecha(v.fecha)), "Venta No. " + v.numero,
        (v.cliente || "Mostrador") + (v.mascota ? " · " + v.mascota : ""), n0(v.total), 1, medios.join(" + "), efectivo, v.cajero, v.estado, !activa, v.motivo,
        activa && abiertoTc(tc), n0(v.turnoCajaId));
      f.pagos = (v.pagos || []).filter(function (p) { return n0(p.monto) !== 0; }).map(function (p) { return { medio: p.medio, monto: n0(p.monto) }; });
      f.numero = String(v.numero || ""); f.cliente = v.cliente || ""; f.mascota = v.mascota || ""; f.caja = v.caja || ""; f.duenoId = n0(v.duenoId);
      f.enCamino = !!st.camino["venta/" + v.id];
      return f;
    }

    /** Las ops que el PC todavía no aplicó (igual que el motor: pendientes de la nube, lo mandado y la cola). */
    function opsEnCamino() {
      var M = window.MotorNube._interno.meta(), vistas = {}, l = [];
      (M.ops || []).filter(function (o) { return o.estado === "pendiente"; }).sort(function (a, b) { return a.id - b.id; })
        .forEach(function (o) { vistas[o.ref] = 1; l.push(o); });
      (M.mandadas || []).forEach(function (o) { if (!vistas[o.ref]) { vistas[o.ref] = 1; l.push(o); } });
      (M.cola || []).forEach(function (o) { if (!vistas[o.ref]) l.push(o); });
      return l;
    }

    function nombreDe(st, uid, u) {
      var us = st.get("usuario", uid);
      if (us) return us.nombre;
      return u && Number(uid) === u.id ? u.nombre : "";
    }

    /** Lo que va en camino como filas (lo nuevo: abonos, gastos, entradas/salidas, aperturas y cierres; las ventas salen de sus items). */
    function filasEnCamino(st, u, dentro, porK) {
      var l = [], I = window.MotorNube._interno, cfg = st.config();
      opsEnCamino().forEach(function (o) {
        var d = h.clon(I.reemplazar(o.datos || {}, st.mapa)), hecho = h.fecha(o.hecho) || new Date(), fe = h.iso(hecho);
        // un gasto de 💸 Gastos con la fecha de otro día: el PC lo deja ese día a las 12:00
        if (o.ruta === "/api/gi/gasto" && d.fecha && h.fecha(d.fecha) && h.diaTexto(d.fecha) !== h.diaDe(hecho)) fe = h.diaTexto(d.fecha) + "T12:00:00";
        var quien = nombreDe(st, o.usuario_id, u), k = "op-" + o.ref, f = null;
        if (!n0(d.turno) && o.ruta !== "/api/caja/cerrar") {   // sin caja escogida: la abierta de quien lo hizo (como turnoDe del motor)
          var ab = st.todos("turnocaja").filter(abiertoTc), mio = ab.filter(function (t) { return Number(t.usuarioId) === Number(o.usuario_id); })[0];
          d.turno = mio ? mio.id : ab.length === 1 ? ab[0].id : 0;
        }
        // anulaciones hechas desde otras pantallas (las de esta sección ya cambiaron su item)
        var anula = o.ruta === "/api/car/anular-abono" ? "ab-" + n0(d.movimiento) : o.ruta === "/api/com/compra/anular" ? "co-" + n0(d.id) :
          o.ruta === "/api/com/pago/anular" ? "pa-" + n0(d.id) : o.ruta === "/api/gi/gasto/anular" ? "ga-" + n0(d.id) : null;
        if (anula) {
          var a = porK[anula];
          if (a) { a.anulada = true; a.estado = a.tipo === "Compra" ? "Anulada" : "Anulado"; a.motivo = String(d.motivo || "").trim(); a.puedeAnular = false; a.enCamino = true; }
          return;
        }
        if (!dentro(fe)) return;
        if (o.ruta === "/api/abono") {
          var du = st.get("dueno", n0(d.dueno)), monto = h.leerPlata(d.monto), medio = d.medio || "Efectivo", nota = String(d.nota || "").trim();
          if (!du || monto <= 0) return;
          f = fila(k, "Abono", 0, fe, "Abono · " + du.nombre, "Abono de " + du.nombre + (nota ? " · " + nota : ""), monto, 1, medio, medio === "Efectivo" ? monto : 0,
            quien, "Activo", false, "", false, n0(d.turno));
          f.duenoId = n0(du.id); f.cliente = du.nombre;
        } else if (o.ruta === "/api/gasto" || o.ruta === "/api/gi/gasto") {
          var cats = cfg.catGasto || CAT_GASTO, cat = cats.indexOf(d.categoria) >= 0 ? d.categoria : "Otros";
          var mg = h.leerPlata(d.monto), med = d.medio || "Efectivo", con = String(d.concepto || "").trim();
          if (mg <= 0 || !con) return;
          f = fila(k, "Gasto", 0, fe, "Gasto · " + cat, con, mg, -1, trMedio(med), med === "Efectivo" ? -mg : 0, quien, "Activo", false, "", false,
            med === "PorFuera" ? 0 : n0(d.turno));
          // un gasto de 💸 Gastos que también se anuló mientras va en camino
          var gn = d._nuevo && d._nuevo.gasto ? (st.get("gi_gasto", d._nuevo.gasto) || st.get("gasto", d._nuevo.gasto)) : null;
          if (gn && gn.estado === "Anulado") { f.anulada = true; f.estado = "Anulado"; f.motivo = gn.motivo || ""; }
        } else if (o.ruta === "/api/caja/movimiento") {
          var entra = d.entrada === "1" || d.entrada === "True" || d.entrada === true || d.entrada === "true";
          var cs = entra ? (cfg.catIngreso || CAT_ING) : (cfg.catEgreso || CAT_EGR), ca = cs.indexOf(d.categoria) >= 0 ? d.categoria : cs[0];
          var mm = h.leerPlata(d.monto), me = d.medio || "Efectivo";
          if (mm <= 0) return;
          f = fila(k, entra ? "Entrada" : "Salida", 0, fe, ca, String(d.concepto || "").trim(), mm, entra ? 1 : -1, me, me === "Efectivo" ? (entra ? mm : -mm) : 0,
            quien, "Activo", false, "", false, n0(d.turno));
        } else if (o.ruta === "/api/caja/abrir") {
          var id = d._nuevo && d._nuevo.turnoCaja, tc = id ? st.get("turnocaja", id) : null;
          if (!tc) return;
          f = fila(k, "Apertura", 0, fe, "Abrió " + tc.caja, "Base en efectivo", n0(tc.base), 0, "", 0, quien, "Activo", false, "", false, n0(tc.id));
          f.caja = tc.caja;
        } else if (o.ruta === "/api/caja/cerrar") {
          var tcc = n0(d.turno) ? st.get("turnocaja", n0(d.turno)) : st.todos("turnocaja").filter(function (t) { return !abiertoTc(t) && t.cierre === fe; })[0];
          if (!tcc || abiertoTc(tcc)) return;
          f = fila(k, "Cierre", 0, fe, "Cerró " + tcc.caja, String(d.nota || "").trim(), 0, 0, "", 0, quien, "Activo", false, "", false, n0(tcc.id));
          f.caja = tcc.caja; f.diferencia = n0(tcc.diferencia);
        }
        if (f) {
          if (f.turnoCaja && !f.caja) { var t2 = st.get("turnocaja", f.turnoCaja); if (t2) f.caja = t2.caja; }
          f.enCamino = true;
          l.push(f);
        }
      });
      return l;
    }

    function ordenar(l) {
      return l.sort(function (a, b) {
        if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
        return a.k === b.k ? 0 : a.k < b.k ? 1 : -1;
      });
    }

    x.LECTURAS["/api/tr/lista"] = function (st, d, u) {
      var hoy = h.diaDe(new Date());
      var desde = d.desde && h.fecha(d.desde) ? h.diaTexto(d.desde) : hoy;
      var hasta = d.hasta && h.fecha(d.hasta) ? h.diaTexto(d.hasta) : desde;
      if (hasta < desde) { var z = desde; desde = hasta; hasta = z; }
      var fh = h.fecha(hasta), fd = h.fecha(desde);
      if (Math.round((fh - fd) / 86400000) >= MAX_DIAS) { fd = new Date(fh); fd.setDate(fd.getDate() - (MAX_DIAS - 1)); desde = h.diaDe(fd); }
      var dentro = function (iso) { var dd = h.diaTexto(iso); return dd >= desde && dd <= hasta; };
      var l = [], porK = {};
      st.todos("tr_fila").forEach(function (f0) {
        if (!f0 || f0.tipo === "Venta" || f0.tipo === "PorCobrar" || !dentro(f0.fecha)) return;
        var f = h.clon(f0);
        if (f.turnoCaja) { var tc = st.get("turnocaja", f.turnoCaja); if (tc && !abiertoTc(tc)) f.puedeAnular = false; }
        if (f.anulada) f.puedeAnular = false;
        f.enCamino = !!st.camino["tr_fila/" + f.k];
        l.push(f); porK[f.k] = f;
      });
      st.todos("venta").forEach(function (v) { if (v && dentro(v.fechaIso || h.iso(h.fecha(v.fecha)))) { var f = filaVenta(st, v); l.push(f); porK[f.k] = f; } });
      st.todos("turno").forEach(function (t) {
        if (!t || t.estado !== "Entregada" || !t.porCobrar || !t.entregadaA || !dentro(t.entregadaA)) return;
        var f = fila("bp-" + t.id, "PorCobrar", n0(t.id), t.entregadaA, "Baño por cobrar · " + t.mascota, (t.dueno || "") + " · " + (t.servicios || ""),
          typeof t.total === "number" ? t.total : h.leerPlata(t.total), 0, "Por cobrar", 0, t.encargado || "", "Pendiente", false, "", false, 0);
        f.cliente = t.dueno || ""; f.mascota = t.mascota || ""; f.duenoId = n0(t.duenoId); f.enCamino = !!st.camino["turno/" + t.id];
        l.push(f);
      });
      l = l.concat(filasEnCamino(st, u, dentro, porK));
      if (!u.esAdmin) l = l.filter(function (f) { return f.quien === u.nombre; });
      var limite = new Date(); limite.setDate(limite.getDate() - (DIAS_NUBE - 1));
      return { desde: desde, hasta: hasta, todos: !!u.esAdmin, yo: u.nombre,
        aviso: desde < h.diaDe(limite) ? "Sin el computador solo se ven los últimos " + DIAS_NUBE + " días." : null, filas: ordenar(l) };
    };

    /** ¿Ese abono ya se anuló por otro lado (📒 Cartera)? El movimiento del turno de caja quedó Anulado. */
    function abonoYaAnulado(st, f, movId) {
      var tc = f.turnoCaja ? st.get("turnocaja", f.turnoCaja) : null;
      return !!tc && (tc.movimientos || []).some(function (m) { return Number(m.id) === Number(movId) && m.estado === "Anulado"; });
    }
    /** El abono anulado aquí también sale del estado de cuenta (car_cuenta), como si se hubiera anulado en 📒 Cartera. */
    function quitarDeCartera(st, duenoId, movId, monto) {
      var cuentas = duenoId ? [st.get("car_cuenta", duenoId)] : st.todos("car_cuenta");
      cuentas.forEach(function (c0) {
        if (!c0 || !(c0.movimientos || []).some(function (m) { return m.tipo === "Abono" && n0(m.movimientoId) === Number(movId); })) return;
        var cm = st.mut("car_cuenta", c0.id);
        cm.movimientos = (cm.movimientos || []).filter(function (m) { return !(m.tipo === "Abono" && n0(m.movimientoId) === Number(movId)); });
        var du = st.get("dueno", c0.id);
        cm.saldo = du ? n0(du.saldo) : n0(cm.saldo) + n0(monto);
        // el último abono pasa a ser el anterior que sigue activo (como CarteraDatos: MAX(fecha) de los activos)
        cm.ultimoAbono = (cm.movimientos || []).filter(function (m) { return m.tipo === "Abono" && m.fecha; }).map(function (m) { return String(m.fecha); }).sort().pop() || null;
        var de = st.get("deudor", c0.id);
        if (de && "ultimoAbono" in de) st.mut("deudor", c0.id).ultimoAbono = cm.ultimoAbono;
      });
    }

    /** Anular desde la lista (el PC usa la función de la pantalla de cada cosa). Efecto aproximado en la caja y la cartera. */
    x.EFECTOS["/api/tr/anular"] = function (st, d, c) {
      var tipo = String(d.tipo || ""), id = st.real(n0(d.id)), motivo = String(d.motivo || "").trim();
      if (tipo === "Venta") return x.EFECTOS["/api/venta/anular"](st, { id: id, motivo: motivo }, c);
      if (!PREFIJO[tipo]) throw h.err("Eso no se anula desde aquí.");
      if (!motivo) throw h.err("Escribe por qué se anula.");
      var k = PREFIJO[tipo] + id, f = st.get("tr_fila", k);
      var YA = { Abono: "Ese abono ya está anulado.", Gasto: "Ese gasto ya está anulado.", Compra: "Esa compra ya está anulada.", Pago: "Ese pago ya está anulado." };
      // Gasto, compra y pago: lo anula la sección dueña (💸 Gastos / 🛍️ Compras), así las dos pantallas ven lo mismo y no se anula dos veces
      var duena = null;
      if (tipo === "Gasto" && x.EFECTOS["/api/gi/gasto/anular"] && (st.get("gi_gasto", id) || st.get("gasto", id))) duena = "/api/gi/gasto/anular";
      else if (tipo === "Compra" && x.EFECTOS["/api/com/compra/anular"] && st.get("com_compra", id)) duena = "/api/com/compra/anular";
      else if (tipo === "Pago" && x.EFECTOS["/api/com/pago/anular"] && pagoEnCuenta(st, id)) duena = "/api/com/pago/anular";
      if (duena) {
        if (f && f.anulada) throw h.err(YA[tipo]);
        x.EFECTOS[duena](st, { id: id, motivo: motivo }, c);
        marcarFila(st, k, tipo, motivo);
        return { ok: true };
      }
      if (!f) throw h.err("No encuentro ese registro (o es de hace más de " + DIAS_NUBE + " días): anúlalo con el computador prendido.");
      // quien no es administrador: solo lo suyo o lo de su propio turno de caja (ApiLocal.ExigirAnular)
      h.exigirAnular(st, c.u, { Abono: "Ese abono", Gasto: "Ese gasto", Compra: "Esa compra", Pago: "Ese pago" }[tipo] || "Ese movimiento",
        { usuarioId: f.usuarioId, quien: f.quien, turno: f.turnoCaja });
      if (f.anulada || (tipo === "Abono" && abonoYaAnulado(st, f, id))) throw h.err(YA[tipo] || "Eso ya está anulado.");
      var gYa = tipo === "Gasto" ? (st.get("gi_gasto", id) || st.get("gasto", id)) : tipo === "Compra" ? st.get("com_compra", id) : null;
      if (gYa && gYa.estado && gYa.estado !== "Activo" && gYa.estado !== "Activa") throw h.err(YA[tipo]);
      if ((tipo === "Entrada" || tipo === "Salida") && SISTEMA.indexOf(f.titulo) >= 0)
        throw h.err("Ese movimiento es de " + (f.titulo === "Abono" ? "un abono: anúlalo en 📒 Cartera" : f.titulo === "Gasto" ? "un gasto: anúlalo en 💸 Gastos" : "una compra o pago: anúlalo en 🛍️ Compras") + ".");
      var tc = f.turnoCaja ? st.get("turnocaja", f.turnoCaja) : null;
      if (f.turnoCaja && ((tc && !abiertoTc(tc)) || (!tc && !f.puedeAnular)))
        throw h.err("Esa plata es de un turno de caja que ya se cerró: no se puede devolver a la caja.");
      // ---- efectos ----
      var fm = st.mut("tr_fila", k);
      fm.anulada = true; fm.estado = tipo === "Compra" ? "Anulada" : "Anulado"; fm.motivo = motivo; fm.puedeAnular = false;
      var monto = n0(f.monto), medio = f.medio, dia = h.diaTexto(f.fecha);
      if (tc && DE_CAJA.indexOf(medio) >= 0) {
        var t = st.mut("turnocaja", tc.id);
        t.resumen = t.resumen || { esperado: [], porMedio: [] }; t.resumen.esperado = t.resumen.esperado || [];
        var r = t.resumen, entra = tipo === "Abono" || tipo === "Entrada";
        if (tipo === "Abono") r.abonos = n0(r.abonos) - monto;
        else if (tipo === "Entrada") r.ingresos = n0(r.ingresos) - monto;
        else r.egresos = n0(r.egresos) - monto;
        h.sumar(r.esperado, medio, entra ? -monto : monto);
        (t.movimientos || []).forEach(function (m) { if ((tipo === "Abono" || tipo === "Entrada" || tipo === "Salida") && Number(m.id) === Number(id)) m.estado = "Anulado"; });
      }
      var inf = st.get("informe", dia) ? st.mut("informe", dia) : null;
      if (tipo === "Abono" && f.duenoId) {
        var dm = st.mut("dueno", f.duenoId);
        if (dm) dm.saldo = n0(dm.saldo) + monto;
        var de = st.get("deudor", f.duenoId) ? st.mut("deudor", f.duenoId) : null;
        if (de) { de.debe = n0(de.debe) + monto; de.total = n0(de.debe) + n0(de.banos); }
        else if (dm) st.poner("deudor", f.duenoId, { id: dm.id, nombre: dm.nombre, telefono: dm.telefono || "", debe: monto, banos: 0, turnos: 0, total: monto, dias: 0, cupo: n0(dm.cupo) });
        if (inf) inf.abonos = n0(inf.abonos) - monto;
      }
      if (tipo === "Abono") quitarDeCartera(st, f.duenoId, id, monto);
      if (tipo === "Gasto") {
        var g = st.get("gasto", id) ? st.mut("gasto", id) : null;
        if (g) g.estado = "Anulado";
        var gg = st.get("gi_gasto", id) ? st.mut("gi_gasto", id) : null;
        if (gg) { gg.estado = "Anulado"; gg.motivo = motivo; gg.puedeAnular = false; gg.porQueNo = "Ya está anulado."; }
        if (inf) {
          inf.gastos = n0(inf.gastos) - monto; inf.utilidad = n0(inf.utilidad) + monto;
          var cat = String(f.titulo || "").replace(/^Gasto · /, "");
          (inf.gastosCat || []).forEach(function (gc) { if (gc.categoria === cat) gc.valor = n0(gc.valor) - monto; });
        }
      }
      if (tipo === "Compra" && inf) inf.compras = n0(inf.compras) - monto;
      if (tipo === "Compra" && st.get("com_compra", id)) { var cc = st.mut("com_compra", id); cc.estado = "Anulada"; cc.motivo = motivo; }
      return { ok: true };
    };
    /** ¿Ese pago está en el estado de cuenta de algún proveedor (com_proveedor)? */
    function pagoEnCuenta(st, id) {
      return st.todos("com_proveedor").some(function (p) { return (p.cuenta || []).some(function (m) { return m.tipo === "Pago" && n0(m.pagoId) && Number(st.real(m.pagoId)) === Number(st.real(id)); }); });
    }
    /** La fila de 🧾 Transacciones también queda anulada (si se ve aquí). */
    function marcarFila(st, k, tipo, motivo) {
      if (!st.get("tr_fila", k)) return;
      var fm = st.mut("tr_fila", k);
      fm.anulada = true; fm.estado = tipo === "Compra" ? "Anulada" : "Anulado"; fm.motivo = motivo; fm.puedeAnular = false;
    }
  });

  // ===================================================================================================
  //                                         LA PANTALLA
  // ===================================================================================================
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
  var TR = { desde: "", hasta: "", rango: false, tipo: "todo", medio: "", quien: "", q: "", datos: null, reloj: null, quitar: null };
  var TIPOS = [
    ["todo", "Todo"], ["ventas", "💲 Ventas"], ["abonos", "💰 Abonos"], ["gastos", "💸 Gastos"], ["caja", "🗃️ Caja"],
    ["compras", "🛍️ Compras y pagos"], ["cobrar", "⏳ Por cobrar"], ["anuladas", "🚫 Anuladas"]
  ];
  var ICONO = { Venta: "💲", Abono: "💰", Gasto: "💸", Entrada: "➕", Salida: "➖", Apertura: "🔓", Cierre: "🔒", Compra: "🛍️", Pago: "🚚", PorCobrar: "⏳" };
  var NOMBRE = { Venta: "Venta", Abono: "Abono", Gasto: "Gasto", Entrada: "Entrada de caja", Salida: "Salida de caja", Apertura: "Apertura de caja",
    Cierre: "Cierre de caja", Compra: "Compra", Pago: "Pago a proveedor", PorCobrar: "Baño entregado sin pagar" };

  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function mover(dia, n) { var d = new Date(dia + "T12:00"); d.setDate(d.getDate() + n); return iso(d); }
  function sinT(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
  function hora(f) { return String(f || "").slice(11, 16); }
  function nombreDia(dia) {
    var hoy = iso(new Date());
    if (dia === hoy) return "Hoy";
    if (dia === mover(hoy, -1)) return "Ayer";
    var d = new Date(dia + "T12:00");
    return ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][d.getDay()] + " " + dia.slice(8, 10) + "/" + dia.slice(5, 7);
  }
  function icMedio(m) { return (window.ICONO_MEDIO && window.ICONO_MEDIO[m]) || ""; }
  function enPantalla() { return !!document.getElementById("trLista"); }
  function dias() { return Math.round((new Date(TR.hasta + "T12:00") - new Date(TR.desde + "T12:00")) / 86400000) + 1; }

  function pasaTipo(f) {
    switch (TR.tipo) {
      case "ventas": return f.tipo === "Venta" && !f.anulada;
      case "abonos": return f.tipo === "Abono" && !f.anulada;
      case "gastos": return f.tipo === "Gasto" && !f.anulada;
      case "caja": return ["Entrada", "Salida", "Apertura", "Cierre"].indexOf(f.tipo) >= 0 && !f.anulada;
      case "compras": return (f.tipo === "Compra" || f.tipo === "Pago") && !f.anulada;
      case "cobrar": return f.tipo === "PorCobrar";
      case "anuladas": return !!f.anulada;
      default: return true;
    }
  }
  function pasaMedio(f) {
    if (!TR.medio) return true;
    if (f.tipo === "Venta") return (f.pagos || []).some(function (p) { return p.medio === TR.medio; });
    return f.medio === TR.medio || (TR.medio === "PorFuera" && f.medio === "Por fuera");
  }
  function pasaBuscar(f) {
    if (!TR.q) return true;
    var b = sinT(TR.q);
    return [f.titulo, f.detalle, f.cliente, f.mascota, f.numero, f.quien, f.caja, f.medio].some(function (t) { return sinT(t).indexOf(b) >= 0; });
  }
  function filtradas() {
    var l = (TR.datos && TR.datos.filas) || [];
    return l.filter(function (f) { return pasaTipo(f) && pasaMedio(f) && (!TR.quien || f.quien === TR.quien) && pasaBuscar(f); });
  }

  /** Los totales de lo que se ve (sin lo anulado). */
  function totales(l) {
    var t = { vendido: 0, ventas: 0, porMedio: {}, abonos: 0, gastos: 0, compras: 0, pagos: 0, entradas: 0, salidas: 0, efectivo: 0, cobrar: 0, nCobrar: 0, diferencia: 0, cierres: 0 };
    l.forEach(function (f) {
      if (f.anulada) return;
      var m = +f.monto || 0;
      t.efectivo += +f.efectivo || 0;
      if (f.tipo === "Venta") { t.vendido += m; t.ventas++; (f.pagos || []).forEach(function (p) { t.porMedio[p.medio] = (t.porMedio[p.medio] || 0) + (+p.monto || 0); }); }
      else if (f.tipo === "Abono") t.abonos += m;
      else if (f.tipo === "Gasto") t.gastos += m;
      else if (f.tipo === "Compra") t.compras += m;
      else if (f.tipo === "Pago") t.pagos += m;
      else if (f.tipo === "Entrada") t.entradas += m;
      else if (f.tipo === "Salida") t.salidas += m;
      else if (f.tipo === "PorCobrar") { t.cobrar += m; t.nCobrar++; }
      else if (f.tipo === "Cierre") { t.diferencia += +f.diferencia || 0; t.cierres++; }
    });
    return t;
  }

  function pantallaTransacciones() {
    if (!TR.desde) TR.desde = TR.hasta = iso(new Date());
    var admin = typeof soyAdmin === "function" && soyAdmin();
    var esHoy = TR.desde === TR.hasta && TR.desde === iso(new Date());
    pantalla("Ventas", admin ? "Todo lo del negocio" : "Todo · solo lo tuyo",
      (window.CelPestanas ? window.CelPestanas.html("ventas", "todo") : "") +
      '<div class="chips" style="align-items:center">' +
        '<button class="chip" id="trAnt" aria-label="Antes">◀</button><button class="chip' + (esHoy ? " on" : "") + '" id="trHoy">Hoy</button>' +
        '<button class="chip" id="trSig" aria-label="Después">▶</button>' +
        (TR.rango ? '' : '<input type="date" id="trDia" class="fecha" style="min-width:0;max-width:100%" value="' + TR.desde + '">') +
        '<button class="chip' + (TR.rango ? " on" : "") + '" id="trRango">📅 Rango</button></div>' +
      (TR.rango ? '<div class="fila" style="margin-top:6px"><div style="min-width:0"><span class="mini">DESDE</span><input type="date" id="trDesde" class="buscar" style="margin:0" value="' + TR.desde + '"></div>' +
        '<div style="min-width:0"><span class="mini">HASTA</span><input type="date" id="trHasta" class="buscar" style="margin:0" value="' + TR.hasta + '"></div></div>' : '') +
      '<div id="trAviso"></div><div id="trKpis"></div>' +
      '<div class="chips" id="trTipos">' + TIPOS.map(function (x) { return '<button class="chip' + (TR.tipo === x[0] ? " on" : "") + '" data-trt="' + x[0] + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      '<div class="fila" style="margin-top:4px"><select id="trMedio" class="buscar" style="margin:0;min-width:0"></select>' + (admin ? '<select id="trQuien" class="buscar" style="margin:0;min-width:0"></select>' : '') + '</div>' +
      '<input class="buscar" id="trQ" type="search" autocomplete="off" placeholder="🔍 Cliente, mascota, número, concepto…" value="' + esc(TR.q) + '">' +
      '<div id="trCuenta" class="nota" style="color:var(--gris)"></div><div id="trLista" class="lista"><div class="vacio">Cargando…</div></div>', function () { window.pantallaTransacciones(); });
    var ir = function (desde, hasta) { TR.desde = desde; TR.hasta = hasta || desde; pantallaTransacciones(); };
    document.getElementById("trAnt").onclick = function () { var n = TR.rango ? -dias() : -1; ir(mover(TR.desde, n), mover(TR.hasta, n)); };
    document.getElementById("trSig").onclick = function () { var n = TR.rango ? dias() : 1; ir(mover(TR.desde, n), mover(TR.hasta, n)); };
    document.getElementById("trHoy").onclick = function () { TR.rango = false; ir(iso(new Date())); };
    document.getElementById("trRango").onclick = function () {
      TR.rango = !TR.rango;
      if (TR.rango && TR.desde === TR.hasta) TR.desde = mover(TR.hasta, -6);
      if (!TR.rango) TR.desde = TR.hasta;
      pantallaTransacciones();
    };
    var dd = document.getElementById("trDia"); if (dd) dd.onchange = function () { if (this.value) ir(this.value); };
    var de = document.getElementById("trDesde"), ha = document.getElementById("trHasta");
    if (de) de.onchange = function () { if (this.value) { TR.desde = this.value; if (TR.hasta < TR.desde) TR.hasta = TR.desde; pantallaTransacciones(); } };
    if (ha) ha.onchange = function () { if (this.value) { TR.hasta = this.value; if (TR.desde > TR.hasta) TR.desde = TR.hasta; pantallaTransacciones(); } };
    todos(document, "[data-trt]", function (b) { b.onclick = function () { TR.tipo = b.dataset.trt; todos(document, "[data-trt]", function (c) { c.classList.toggle("on", c === b); }); pintar(); }; });
    var t = null;
    document.getElementById("trQ").oninput = function () { var s = this.value; clearTimeout(t); t = setTimeout(function () { TR.q = s.trim(); pintar(); }, 200); };
    document.getElementById("trMedio").onchange = function () { TR.medio = this.value; pintar(); };
    var qs = document.getElementById("trQuien"); if (qs) qs.onchange = function () { TR.quien = this.value; pintar(); };
    vigilar();
    cargar();
  }

  function cargar() {
    api("/api/tr/lista", { desde: TR.desde, hasta: TR.hasta }).then(function (j) {
      if (!enPantalla()) return;
      TR.datos = j;
      if (j.desde !== TR.desde || j.hasta !== TR.hasta) { TR.desde = j.desde; TR.hasta = j.hasta; var a = document.getElementById("trDesde"); if (a) a.value = j.desde; }
      if (!j.todos) TR.quien = "";
      pintar();
    }, function (e) {
      var l = document.getElementById("trLista"); if (l) l.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>';
    });
  }

  function opciones(sel, lista, valor, todosTexto) {
    if (!sel) return;
    if (valor && !lista.some(function (x) { return x[0] === valor; })) lista.push([valor, valor]);
    sel.innerHTML = '<option value="">' + todosTexto + '</option>' + lista.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === valor ? " selected" : "") + '>' + esc(x[1]) + '</option>'; }).join("");
  }

  function pintar() {
    if (!enPantalla() || !TR.datos) return;
    var j = TR.datos, todasF = j.filas || [];
    // opciones de medio y de quién (de lo que hay)
    var medios = [];
    todasF.forEach(function (f) {
      if (f.tipo === "Venta") (f.pagos || []).forEach(function (p) { if (medios.indexOf(p.medio) < 0) medios.push(p.medio); });
      else if (f.medio && f.medio !== "Por cobrar" && f.medio !== "Crédito") { var m = f.medio === "Por fuera" ? "PorFuera" : f.medio; if (medios.indexOf(m) < 0) medios.push(m); }
    });
    opciones(document.getElementById("trMedio"), medios.map(function (m) { return [m, (icMedio(m) ? icMedio(m) + " " : "") + (m === "PorFuera" ? "Por fuera" : m)]; }), TR.medio, "💳 Todos los medios");
    var quienes = [];
    todasF.forEach(function (f) { if (f.quien && quienes.indexOf(f.quien) < 0) quienes.push(f.quien); });
    quienes.sort(function (a, b) { return a.localeCompare(b, "es"); });
    opciones(document.getElementById("trQuien"), quienes.map(function (x) { return [x, "👤 " + x]; }), TR.quien, "👤 Todos");

    document.getElementById("trAviso").innerHTML = j.aviso ? '<div class="aviso">' + esc(j.aviso) + '</div>' : '';
    var l = filtradas(), t = totales(l), unDia = j.desde === j.hasta;
    var pm = Object.keys(t.porMedio).filter(function (m) { return t.porMedio[m]; }).map(function (m) {
      return '<span class="chip" style="padding:5px 10px;font-size:13px">' + icMedio(m) + ' ' + esc(m) + ' <b>' + plata(t.porMedio[m]) + '</b></span>'; }).join("");
    var kp = function (tit, val, sub, cls) { return '<div' + (cls ? ' class="' + cls + '"' : '') + '><small>' + tit + '</small><b>' + val + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'; };
    document.getElementById("trKpis").innerHTML = '<div class="kpis grandes">' +
      kp("VENDIDO", plata(t.vendido), t.ventas + (t.ventas === 1 ? " venta" : " ventas")) +
      kp("💵 EFECTIVO NETO", plata(t.efectivo), "entró − salió en efectivo", t.efectivo < 0 ? "mal" : "bien") +
      kp("ABONOS", plata(t.abonos), "") + kp("GASTOS", plata(t.gastos), "") +
      kp("COMPRAS Y PAGOS", plata(t.compras + t.pagos), t.compras && t.pagos ? "compras " + plata(t.compras) + " · pagos " + plata(t.pagos) : "") +
      kp("ENTRADAS − SALIDAS", plata(t.entradas - t.salidas), "+" + plata(t.entradas) + " / −" + plata(t.salidas)) +
      (t.nCobrar ? kp("⏳ BAÑOS POR COBRAR", plata(t.cobrar), t.nCobrar + " sin pagar", "mal") : "") +
      (t.cierres ? kp("DIFERENCIA EN CIERRES", plata(t.diferencia), t.cierres + (t.cierres === 1 ? " cierre" : " cierres"), t.diferencia < 0 ? "mal" : "bien") : "") +
      '</div>' + (pm ? '<div class="chips" style="padding-top:8px">' + pm + '</div>' : '');
    document.getElementById("trCuenta").textContent = l.length + (l.length === 1 ? " registro" : " registros") + (l.length !== todasF.length ? " de " + todasF.length : "");
    var html = "", ultimoDia = "";
    l.forEach(function (f, i) {
      var dia = String(f.fecha).slice(0, 10);
      if (!unDia && dia !== ultimoDia) { html += '<div class="titulo">' + esc(nombreDia(dia).toUpperCase()) + '</div>'; ultimoDia = dia; }
      html += filaHtml(f, i);
    });
    var lista = document.getElementById("trLista");
    lista.innerHTML = html || '<div class="vacio">' + (todasF.length ? "Nada con esos filtros." : "No hubo movimiento " + (unDia ? "este día." : "en esas fechas.")) + '</div>';
    todos(lista, "[data-tri]", function (b) { b.onclick = function () { abrir(l[+b.dataset.tri]); }; });
  }

  function filaHtml(f, i) {
    var cierre = f.tipo === "Cierre";
    var signo = cierre ? (f.diferencia < 0 ? -1 : f.diferencia > 0 ? 1 : 0) : f.signo;
    var valor = cierre ? (f.diferencia === 0 ? "✅ Cuadró" : (f.diferencia > 0 ? "+" : "") + plata(f.diferencia))
      : (f.signo < 0 ? "−" : f.signo > 0 ? "+" : "") + plata(f.monto);
    var estilo = f.anulada ? "color:var(--gris)" : signo > 0 ? "color:var(--verde)" : signo < 0 ? "color:var(--rojo)" : "color:var(--gris)";
    var sub = [hora(f.fecha)];
    if (f.medio && f.tipo !== "Apertura" && !cierre) sub.push(f.tipo === "Venta" ? f.medio : (icMedio(f.medio === "Por fuera" ? "PorFuera" : f.medio) + " " + f.medio).trim());
    if (TR.datos && TR.datos.todos && f.quien) sub.push("👤 " + f.quien);
    if (f.caja && (f.tipo === "Apertura" || cierre)) sub.push(f.caja);
    return '<button class="item' + (f.anulada ? " anulado" : (f.enCamino || f.tipo === "PorCobrar") ? " pend" : "") + '" data-tri="' + i + '">' +
      '<div style="font-size:22px">' + (ICONO[f.tipo] || "•") + '</div>' +
      '<div class="n"><b>' + esc(f.titulo) + '</b>' + (f.detalle ? '<small>' + esc(f.detalle) + '</small>' : '') +
      '<small>' + sub.map(esc).join(" · ") + (f.enCamino ? ' · ⏳ en camino' : '') + '</small>' +
      (f.anulada ? '<small class="rojo">ANULAD' + (f.tipo === "Venta" || f.tipo === "Compra" ? "A" : "O") + (f.motivo ? ' · ' + esc(f.motivo) : '') + '</small>' : '') + '</div>' +
      '<div class="v" style="' + estilo + '">' + valor + '</div></button>';
  }

  // ---------- detalle ----------
  function abrir(f) {
    if (!f) return;
    if (f.tipo === "Venta") return abrirVenta(f);
    var linea = function (a, b) { return b === "" || b == null ? "" : '<div class="linea"><span>' + a + '</span><b>' + esc(b) + '</b></div>'; };
    var dia = String(f.fecha).slice(0, 10);
    var html = '<h2>' + (ICONO[f.tipo] || "") + ' ' + esc(NOMBRE[f.tipo] || f.tipo) + '</h2><small class="gris">' + esc(nombreDia(dia)) + ' · ' + hora(f.fecha) + '</small>' +
      linea("Qué", f.titulo) + linea("Detalle", f.detalle) +
      (f.tipo === "Cierre" ? linea("Diferencia", f.diferencia === 0 ? "Cuadró exacto" : (f.diferencia > 0 ? "Sobró " : "Faltó ") + plata(Math.abs(f.diferencia)))
        : linea(f.tipo === "Apertura" ? "Base" : "Valor", plata(f.monto))) +
      (f.tipo !== "Apertura" && f.tipo !== "Cierre" ? linea("Medio", f.medio) : "") + linea("Caja", f.caja) + linea("Quién", f.quien) +
      (f.enCamino ? '<div class="aviso">⏳ En camino: el computador todavía no lo ha registrado.</div>' : '') +
      (f.anulada ? '<div class="aviso">ANULAD' + (f.tipo === "Compra" ? "A" : "O") + (f.motivo ? ' · ' + esc(f.motivo) : '') + '</div>' : '') +
      (f.tipo === "PorCobrar" ? '<button class="btn b-verde" id="trCob" style="margin-top:12px">💵 Cobrarlo</button>' : '') +
      (f.puedeAnular && f.id ? '<button class="btn b-neu" id="trAnu" style="margin-top:8px;color:var(--rojo)">🚫 Anular</button>' : '') +
      (!f.anulada && !f.puedeAnular && PREFIJO[f.tipo] && f.id && f.turnoCaja && !f.enCamino ? '<div class="gris" style="font-size:13px;margin-top:10px">Ya no se puede anular: su turno de caja se cerró.</div>' : '') +
      '<button class="btn b-neu" id="trCer" style="margin-top:8px">Cerrar</button>';
    var v = hoja(html);
    q(v, "#trCer").onclick = function () { v.remove(); };
    var cb = q(v, "#trCob"); if (cb) cb.onclick = function () { v.remove(); if (typeof pantallaVender === "function") pantallaVender({}); };
    var an = q(v, "#trAnu"); if (an) an.onclick = function () { anular(f, v); };
  }

  function anular(f, v) {
    var m = prompt("¿Por qué se anula " + (NOMBRE[f.tipo] || "esto").toLowerCase() + " de " + plata(f.monto) + "?");
    if (!m || !m.trim()) return;
    api("/api/tr/anular", { tipo: f.tipo, id: f.id, motivo: m.trim() }).then(function () {
      if (v) v.remove();
      vibrar(); toast("✔ Anulado");
      if (enPantalla()) cargar();
    }, function (e) { toast(e.message, true); });
  }

  function abrirVenta(f) {
    api("/api/venta", { id: f.id }).then(function (x) {
      var v = hoja('<h2>💲 Venta No. ' + esc(x.numero) + '</h2><small class="gris">' + esc(x.fecha) + ' · ' + esc(x.caja || "") + ' · ' + esc(x.cajero || "") + '</small>' +
        '<div class="linea"><span>Cliente</span><b>' + esc(x.cliente || "Mostrador") + (x.mascota ? ' · ' + esc(x.mascota) : '') + '</b></div>' +
        (x.lineas || []).map(function (l) { return '<div class="linea"><span>' + esc(l.nombre) + (l.cantidad !== 1 ? ' × ' + cant(l.cantidad) : '') + '</span><b>' + plata(l.valor) + '</b></div>'; }).join("") +
        (x.descuento > 0 ? '<div class="linea"><span>Descuento</span><b>-' + plata(x.descuento) + '</b></div>' : '') +
        '<div class="linea total"><span>TOTAL</span><b>' + plata(x.total) + '</b></div>' +
        (x.pagos || []).map(function (p) { return '<div class="linea"><span>' + icMedio(p.medio) + ' ' + esc(p.medio) + '</span><b>' + plata(p.monto) + '</b></div>'; }).join("") +
        (x.cambio > 0 ? '<div class="linea"><span>Cambio</span><b>' + plata(x.cambio) + '</b></div>' : '') +
        (x.nota ? '<div class="linea"><span>Nota</span><b>' + esc(x.nota) + '</b></div>' : '') +
        (f.enCamino || x.provisional ? '<div class="aviso">⏳ En camino: el número es provisional hasta que el computador la registre.</div>' : '') +
        '<button class="btn b-neu" id="trTiq" style="margin-top:12px">🧾 Tiquete</button>' +
        (x.estado === "Activa" ? (f.puedeAnular ? '<button class="btn b-neu" id="trAnu" style="margin-top:8px;color:var(--rojo)">🚫 Anular esta venta</button>'
          : '<div class="gris" style="font-size:13px;margin-top:10px">Ya no se puede anular: su turno de caja se cerró.</div>')
          : '<div class="aviso">ANULADA · ' + esc(x.motivo || "") + '</div>') +
        '<button class="btn b-neu" id="trCer" style="margin-top:8px">Cerrar</button>');
      q(v, "#trTiq").onclick = function () { if (typeof mostrarTiquete === "function") mostrarTiquete(x); };
      q(v, "#trCer").onclick = function () { v.remove(); };
      var a = q(v, "#trAnu"); if (a) a.onclick = function () {
        var m = prompt("¿Por qué se anula la venta No. " + x.numero + "?"); if (!m || !m.trim()) return;
        api("/api/venta/anular", { id: x.id, motivo: m.trim() }).then(function () { v.remove(); vibrar(); toast("✔ Venta anulada"); if (enPantalla()) cargar(); }, function (e) { toast(e.message, true); });
      };
    }, function (e) { toast(e.message, true); });
  }

  // ---------- refrescar sola (con el WiFi cada 30 s; sin el PC, cuando el motor cambia) ----------
  function vigilar() {
    var nubeOn = typeof MODO_NUBE !== "undefined" && MODO_NUBE && window.MotorNube;
    if (TR.reloj) clearInterval(TR.reloj);
    TR.reloj = null;
    if (!nubeOn)
      TR.reloj = setInterval(function () {
        if (!enPantalla()) { clearInterval(TR.reloj); TR.reloj = null; return; }
        if (!document.querySelector(".velo") && document.visibilityState !== "hidden") cargar();
      }, 30000);
    else if (!TR.quitar)
      TR.quitar = MotorNube.onCambio(function () { if (enPantalla() && !document.querySelector(".velo")) cargar(); });
  }

  window.pantallaTransacciones = pantallaTransacciones;
  window.CelMenu = window.CelMenu || [];
  // Es la pestaña "Todo" de Ventas: no sale en Más (irA("transacciones") sí la abre).
  window.CelMenu.push({ k: "transacciones", icono: "🧾", texto: "Transacciones", linea: "Ventas, abonos, gastos y movimientos de caja", dentroDe: "ventas", soloAdmin: false, abrir: function () { window.pantallaTransacciones(); } });
  // para las pruebas (Node): los totales y los filtros de la pantalla
  window.TrCel = {
    totales: totales,
    filtrar: function (datos, f) { var a = TR; TR = Object.assign({}, a, f || {}, { datos: datos }); try { return filtradas(); } finally { TR = a; } }
  };
})();
