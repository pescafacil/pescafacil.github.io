// Sección "Compras" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// 🛍️ Compras y proveedores = lo mismo que VistaCompras / FrmCompra del PC (ComprasDatos): proveedores (crear, editar, lo que
// se les debe y su estado de cuenta), registrar una compra (sube la existencia y promedia el costo; a crédito, de la caja o
// por fuera), pagar a un proveedor (de la caja o por fuera), anular compras y pagos, y el historial.
// Rutas del PC: Utilidades/Red/ApiLocal.Compras.cs. Items para el modo nube: Utilidades/NubeCel.Compras.cs
// (com_proveedor/<id>, com_compra/<id> de 62 días, com_costos/todos).
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;

  // =====================================================================================================
  //  MODO NUBE: lo que responde el celular sin el PC (misma forma que ApiLocal.Compras.cs)
  // =====================================================================================================
  if (G.MotorNube && G.MotorNube.extender) G.MotorNube.extender(function (x) {
    var h = x.h, err = h.err, n0 = h.n0, plata = h.plata, sinTildes = h.sinTildes;
    var DE_CAJA = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia"];
    var ICONO = { Efectivo: "💵", Tarjeta: "💳", Nequi: "📱", Daviplata: "📲", Transferencia: "🏦" };
    var MEDIOS = ["Efectivo", "Tarjeta", "Nequi", "Daviplata", "Transferencia", "Fiado"];

    function dos(n) { return ("0" + n).slice(-2); }
    function ddMMyyHHmm(f) { return f ? h.ddMMyy(f) + " " + h.hhmm(f) : ""; }
    function formaTexto(forma, medio) { return forma === "Credito" ? "📒 A crédito" : forma === "Caja" ? "💲 De la caja (" + medio + ")" : "🏦 Por fuera"; }
    function proveedorJson(p) { return { id: p.id, nombre: p.nombre, nit: p.nit || "", telefono: p.telefono || "", contacto: p.contacto || "", saldo: n0(p.saldo) }; }
    function compraJson(c) {
      return { id: c.id, fecha: c.fecha, fechaIso: c.fechaIso, proveedor: c.proveedor || "", proveedorId: c.proveedorId || 0, factura: c.factura || "", forma: c.forma,
        medio: c.medio || "", formaTexto: c.formaTexto || formaTexto(c.forma, c.medio), total: n0(c.total), estado: c.estado, motivo: c.motivo || "" };
    }
    function texto(v) { return String(v == null ? "" : v).trim(); }
    function limpio(v) { return texto(v); }

    /** Como ApiLocal.TurnoDe: el turno de caja del pedido, o el propio, o el único abierto. */
    function abiertos(st) { return st.todos("turnocaja").filter(function (t) { return t.abierto === true || t.abierto === "true"; }); }
    function turnoDe(st, d, u) {
      var id = st.real(n0(d.turno)), ab = abiertos(st), t;
      if (id) t = ab.filter(function (y) { return Number(y.id) === Number(id); })[0];
      else t = ab.filter(function (y) { return Number(y.usuarioId) === u.id; })[0] || (ab.length === 1 ? ab[0] : null);
      if (!t) {
        if (id) throw err("Esa caja ya se cerró: escoge otra o abre la tuya.");
        throw err(ab.length === 0 ? "No hay ninguna caja abierta. Ábrela en 💰 Caja (con la base en efectivo)." : "Escoge en qué caja va.");
      }
      return t;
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
    /** Una salida de la caja (compra o pago a proveedor): como CajaDatos.InsertarMovimiento. Devuelve el id del movimiento. */
    function salida(st, tcId, cat, concepto, medio, monto, c) {
      var t = tcMut(st, tcId), r = t.resumen, id = h.idNuevo();
      r.egresos = n0(r.egresos) + monto;
      h.sumar(r.esperado, medio, -monto);
      t.movimientos.unshift({ id: id, hora: h.hhmm(c.hecho), fecha: h.iso(c.hecho), tipo: "Egreso", categoria: cat, concepto: concepto, medio: medio, monto: monto,
        dueno: "", estado: "Activo", quien: c.u.nombre });
      return id;
    }
    /** Como CajaDatos.AnularMovimiento: la plata vuelve a la caja solo si su turno sigue abierto. */
    function devolverACaja(st, tcId, movId, medio, monto) {
      var t0 = st.get("turnocaja", tcId);
      if (!t0 || !(t0.abierto === true || t0.abierto === "true")) throw err("Esa plata es de un turno de caja que ya se cerró: no se puede devolver a la caja.");
      var t = tcMut(st, tcId), r = t.resumen;
      r.egresos = n0(r.egresos) - monto;
      h.sumar(r.esperado, medio, monto);
      t.movimientos.forEach(function (m) { if (movId && Number(st.real(m.id)) === Number(st.real(movId))) m.estado = "Anulado"; });
    }
    function informeMut(st, dia) {
      var i = st.mut("informe", dia);
      if (!i) i = st.poner("informe", dia, { desde: dia, hasta: dia, facturas: 0, ventas: 0, servicios: 0, productos: 0, descuentos: 0, costo: 0, bruta: 0, gastos: 0,
        utilidad: 0, compras: 0, fiado: 0, abonos: 0, mascotas: 0, porMedio: [], topServicios: [], topProductos: [], gastosCat: [], porDia: [] });
      return i;
    }
    /** El estado de cuenta va de lo más nuevo a lo más viejo; el saldo corrido sale hacia atrás desde el saldo actual. */
    function recalcular(p) {
      p.cuenta = (p.cuenta || []).sort(function (a, b) { return String(b.fechaIso).localeCompare(String(a.fechaIso)); }).slice(0, 80);
      var s = n0(p.saldo);
      p.cuenta.forEach(function (m) { m.saldo = s; s -= n0(m.cargo) - n0(m.abono); });
    }
    /** La fila de 🧾 Transacciones de lo que se anuló aquí también queda anulada (así allá no se anula otra vez). */
    function marcarTr(st, k, estado, motivo) {
      if (!st.get("tr_fila", k)) return;
      var fm = st.mut("tr_fila", k);
      fm.anulada = true; fm.estado = estado; fm.motivo = motivo; fm.puedeAnular = false;
    }
    function provMut(st, id) { var p = st.mut("com_proveedor", id); if (p) p.cuenta = p.cuenta || []; return p; }
    function costos(st) { return st.mut("com_costos", "todos") || st.poner("com_costos", "todos", {}); }
    function costoDe(st, id) { var c = st.get("com_costos", "todos") || {}; return n0(c[String(st.real(id))] != null ? c[String(st.real(id))] : c[String(id)]); }
    function moverStock(st, prodId, cant, costo) {
      var p = st.mut("producto", prodId); if (!p) return;
      var stock = n0(p.stock), nuevo = stock + cant;
      if (costo != null && cant > 0 && costo > 0) {
        var cs = costos(st), k = String(st.real(prodId)), actual = n0(cs[k]);
        cs[k] = stock > 0 ? Math.round((stock * actual + cant * costo) / nuevo * 100) / 100 : costo;
      }
      p.stock = nuevo;
      p.bajo = n0(p.minimo) > 0 && nuevo <= n0(p.minimo);
    }

    // ---------------- LECTURAS ----------------
    x.LECTURAS["/api/com/proveedores"] = function (st, d) {
      var q = texto(d.q), b = sinTildes(q);
      var l = st.todos("com_proveedor").filter(function (p) {
        return !q || sinTildes(p.nombre).indexOf(b) >= 0 || String(p.nit || "").indexOf(q) >= 0;
      }).sort(function (a, b2) { return (n0(b2.saldo) - n0(a.saldo)) || String(a.nombre).localeCompare(String(b2.nombre), "es"); });
      return { proveedores: l.map(proveedorJson), debo: l.reduce(function (s, p) { return s + n0(p.saldo); }, 0) };
    };
    x.LECTURAS["/api/com/proveedor"] = function (st, d) {
      var p = st.get("com_proveedor", n0(d.id));
      if (!p) throw err("Ese proveedor no existe.");
      var j = proveedorJson(p); j.cuenta = (p.cuenta || []).map(function (m) { return Object.assign({}, m); });
      return j;
    };
    x.LECTURAS["/api/com/productos"] = function (st, d) {
      var q = texto(d.q), b = sinTildes(q);
      return st.todos("producto").filter(function (p) {
        if (p.activo === false) return false;
        return !q || sinTildes(p.nombre).indexOf(b) >= 0 || sinTildes(p.categoria).indexOf(b) >= 0 || String(p.codigo || "").toLowerCase() === q.toLowerCase();
      }).sort(function (a, b2) { return String(a.categoria || "").localeCompare(String(b2.categoria || ""), "es") || String(a.nombre).localeCompare(String(b2.nombre), "es"); })
        .slice(0, 60).map(function (p) { return { id: p.id, codigo: p.codigo || "", nombre: p.nombre, categoria: p.categoria || "", stock: n0(p.stock), costo: costoDe(st, p.id) }; });
    };
    /** En el mismo segundo, lo hecho en el celular (id negativo) es lo más nuevo. */
    function nuevoPrimero(id) { id = n0(id); return id < 0 ? 1e12 - id : id; }
    function diaDeTexto(s, def) { return /^\d{4}-\d{2}-\d{2}/.test(String(s || "")) ? String(s).slice(0, 10) : def; }
    x.LECTURAS["/api/com/compras"] = function (st, d) {
      var hoy = h.diaDe(new Date()), desde = diaDeTexto(d.desde, hoy.slice(0, 8) + "01"), hasta = diaDeTexto(d.hasta, hoy);
      if (hasta < desde) { var t = desde; desde = hasta; hasta = t; }
      var prov = n0(d.proveedor) ? Number(st.real(n0(d.proveedor))) : 0;
      var l = st.todos("com_compra").filter(function (c) {
        var dia = String(c.fechaIso || "").slice(0, 10);
        return dia >= desde && dia <= hasta && (!prov || Number(st.real(c.proveedorId)) === prov);
      }).sort(function (a, b) { return String(b.fechaIso).localeCompare(String(a.fechaIso)) || (nuevoPrimero(b.id) - nuevoPrimero(a.id)); });
      var act = l.filter(function (c) { return c.estado === "Activa"; });
      var suma = function (f) { return act.filter(function (c) { return !f || c.forma === f; }).reduce(function (s, c) { return s + n0(c.total); }, 0); };
      return { desde: desde, hasta: hasta, compras: l.map(compraJson),
        resumen: { n: act.length, total: suma(null), credito: suma("Credito"), caja: suma("Caja"), fuera: suma("PorFuera") } };
    };
    x.LECTURAS["/api/com/compra"] = function (st, d) {
      var c = st.get("com_compra", n0(d.id));
      if (!c) throw err("Esa compra no existe.");
      var j = compraJson(c);
      j.nota = c.nota || ""; j.turnoCaja = c.turnoCaja || 0; j.movimiento = c.movimiento || 0;
      j.lineas = (c.lineas || []).map(function (l) { return { productoId: l.productoId, producto: l.producto, cantidad: n0(l.cantidad), costo: n0(l.costo), valor: n0(l.valor) }; });
      if (c.provisional) j.provisional = true;
      return j;
    };

    // ---------------- EFECTOS (escrituras) ----------------
    x.NUEVOS["/api/com/proveedor/guardar"] = ["proveedor"];
    x.NUEVOS["/api/com/producto/nuevo"] = ["producto"];
    x.NUEVOS["/api/com/compra/nueva"] = ["compra"];
    x.NUEVOS["/api/com/pagar"] = ["pago"];

    x.EFECTOS["/api/com/proveedor/guardar"] = function (st, d, c) {
      var nombre = texto(d.nombre);
      if (!nombre) throw err("Escribe el nombre del proveedor.");
      var id = n0(d.id) ? Number(st.real(n0(d.id))) : 0;
      var otro = st.todos("com_proveedor").filter(function (p) { return Number(st.real(p.id)) !== id && String(p.nombre).toLowerCase() === nombre.toLowerCase(); })[0];
      if (otro) throw err("Ya hay un proveedor que se llama " + nombre + ".");
      if (id) {
        var p = provMut(st, id);
        if (!p) throw err("Ese proveedor no existe.");
        var antes = p.nombre;
        p.nombre = nombre; p.nit = limpio(d.nit); p.telefono = limpio(d.telefono); p.contacto = limpio(d.contacto);
        if (antes !== nombre) st.todos("com_compra").forEach(function (cp) { if (Number(st.real(cp.proveedorId)) === id) st.mut("com_compra", cp.id).proveedor = nombre; });
        return { proveedor: p.id, id: p.id, nombre: nombre };
      }
      var nid = d._nuevo && d._nuevo.proveedor ? d._nuevo.proveedor : h.idNuevo();
      st.poner("com_proveedor", nid, { id: nid, nombre: nombre, nit: limpio(d.nit), telefono: limpio(d.telefono), contacto: limpio(d.contacto), saldo: 0, cuenta: [] });
      return { proveedor: nid, id: nid, nombre: nombre };
    };

    x.EFECTOS["/api/com/producto/nuevo"] = function (st, d, c) {
      var nombre = texto(d.nombre);
      if (!nombre) throw err("Escribe el nombre del producto.");
      if (st.todos("producto").some(function (p) { return String(p.nombre).toLowerCase() === nombre.toLowerCase(); })) throw err("Ya hay un producto que se llama " + nombre + ".");
      var nid = d._nuevo && d._nuevo.producto ? d._nuevo.producto : h.idNuevo();
      st.poner("producto", nid, { id: nid, codigo: null, nombre: nombre, categoria: null, precio: 0, stock: 0, minimo: 0, bajo: false });
      costos(st)[String(nid)] = 0;
      return { producto: nid, id: nid, codigo: "", nombre: nombre, categoria: "", stock: 0, costo: 0 };
    };

    x.EFECTOS["/api/com/compra/nueva"] = function (st, d, c) {
      var forma = d.forma;
      if (forma !== "Credito" && forma !== "Caja" && forma !== "PorFuera") throw err("Escoge cómo se pagó.");
      var hoy = h.diaDe(c.hecho), dia = diaDeTexto(d.fecha, hoy);
      var provId = n0(d.proveedor) ? Number(st.real(n0(d.proveedor))) : 0;
      var prov = provId ? st.get("com_proveedor", provId) : null;
      if (provId && !prov) throw err("Ese proveedor no existe.");
      var lineas = (d.lineas || []).map(function (l) {
        var p = st.get("producto", n0(l.producto));
        if (!p) throw err((l.nombre || "Un producto") + ": ese producto ya no existe.");
        var cant = h.leerCantidad(l.cantidad), costo = h.leerPlata(l.costo);
        var valor = l.costo == null && l.valor != null ? h.leerPlata(l.valor) : Math.round(cant * costo);
        return { productoId: p.id, producto: p.nombre, cantidad: cant, valor: valor, costo: cant === 0 ? 0 : Math.round(valor / cant * 100) / 100 };
      });
      // las mismas reglas de ComprasDatos.Registrar
      if (!lineas.length) throw err("Agrega los productos de la factura.");
      lineas.forEach(function (l) {
        if (l.cantidad <= 0) throw err(l.producto + ": la cantidad tiene que ser mayor que cero.");
        if (l.valor < 0) throw err(l.producto + ": el valor no puede ser negativo.");
      });
      var medio = forma === "Caja" ? (d.medio || "Efectivo") : "";
      if (forma === "Credito" && !prov) throw err("Para dejarla a crédito escoge el proveedor.");
      if (forma === "Caja" && DE_CAJA.indexOf(medio) < 0) throw err("Escoge de qué medio de la caja sale.");
      if (dia > hoy) throw err("La fecha no puede ser futura.");
      var t = forma === "Caja" ? turnoDe(st, d, c.u) : null;
      if (t) h.exigirCajaPropia(c.u, t);   // la plata solo sale de la caja propia (o la saca un administrador)
      var total = lineas.reduce(function (s, l) { return s + l.valor; }, 0);
      var id = d._nuevo && d._nuevo.compra ? d._nuevo.compra : h.idNuevo();
      var fecha = dia === hoy ? c.hecho : new Date(dia + "T12:00:00");
      var factura = texto(d.factura);
      var mov = 0;
      if (t) mov = salida(st, t.id, "Compra", "Compra" + (prov ? " a " + prov.nombre : "") + (factura ? " · factura " + factura : ""), medio, total, c);
      lineas.forEach(function (l) { moverStock(st, l.productoId, l.cantidad, l.costo); });
      st.poner("com_compra", id, { id: id, fecha: ddMMyyHHmm(fecha), fechaIso: h.iso(fecha), proveedor: prov ? prov.nombre : "", proveedorId: prov ? prov.id : 0, factura: factura,
        forma: forma, medio: medio, formaTexto: formaTexto(forma, medio), total: total, estado: "Activa", motivo: "", nota: texto(d.nota), turnoCaja: t ? t.id : 0,
        movimiento: mov, lineas: lineas, provisional: true, usuarioId: c.u.id, usuario: c.u.nombre });
      var saldo = prov ? n0(prov.saldo) : 0;
      if (forma === "Credito") {
        var pm = provMut(st, prov.id);
        pm.saldo = n0(pm.saldo) + total; saldo = pm.saldo;
        pm.cuenta.unshift({ fecha: h.ddMMyy(fecha), fechaIso: h.iso(fecha), tipo: "Compra", detalle: "Compra ⏳" + (factura ? " · factura " + factura : ""), cargo: total, abono: 0, saldo: 0,
          pagoId: 0, medio: "", turnoCaja: 0, movimiento: 0, compraId: id });
        recalcular(pm);
      }
      informeMut(st, h.diaDe(fecha)).compras += total;
      return { compra: id, id: id, total: total, saldo: saldo };
    };

    x.EFECTOS["/api/com/compra/anular"] = function (st, d, c) {
      var motivo = texto(d.motivo);
      if (!motivo) throw err("Escribe por qué se anula.");
      var cp = st.get("com_compra", n0(d.id));
      if (!cp) throw err("Esa compra no existe.");
      var kTr = "co-" + st.real(cp.id), fila = st.get("tr_fila", kTr);
      // quien no es administrador: solo lo suyo o lo de su propio turno de caja (ApiLocal.ExigirAnular)
      h.exigirAnular(st, c && c.u, "Esa compra", { usuarioId: cp.usuarioId, quien: cp.usuario, turno: cp.turnoCaja, tr: kTr });
      // ya anulada aquí o en 🧾 Transacciones: no se anula dos veces
      if (cp.estado !== "Activa" || (fila && fila.anulada)) throw err("Esa compra ya está anulada.");
      if (n0(cp.turnoCaja)) devolverACaja(st, cp.turnoCaja, cp.movimiento, cp.medio, n0(cp.total));
      var cm = st.mut("com_compra", cp.id);
      cm.estado = "Anulada"; cm.motivo = motivo;
      (cm.lineas || []).forEach(function (l) { moverStock(st, l.productoId, -n0(l.cantidad), null); });
      var saldo = 0, provId = n0(cm.proveedorId) ? Number(st.real(cm.proveedorId)) : 0;
      if (provId) {
        var pm = provMut(st, provId);
        if (pm) {
          if (cm.forma === "Credito") {
            pm.saldo = n0(pm.saldo) - n0(cm.total);
            var real = Number(st.real(cm.id));
            pm.cuenta = pm.cuenta.filter(function (m) {
              if (m.tipo !== "Compra") return true;
              if (m.compraId != null) return Number(st.real(m.compraId)) !== real;
              return !new RegExp("^Compra #" + real + "( |$)").test(String(m.detalle || ""));
            });
            recalcular(pm);
          }
          saldo = n0(pm.saldo);
        }
      }
      var f = h.fecha(cm.fechaIso);
      if (f) { var inf = st.get("informe", h.diaDe(f)); if (inf) st.mut("informe", h.diaDe(f)).compras -= n0(cm.total); }
      marcarTr(st, kTr, "Anulada", motivo);
      return { ok: true, saldo: saldo };
    };

    x.EFECTOS["/api/com/pagar"] = function (st, d, c) {
      var medio = d.medio || "Efectivo";
      var p = st.get("com_proveedor", n0(d.proveedor));
      if (!p) throw err("Ese proveedor no existe.");
      var monto = h.leerPlata(d.monto);
      if (monto <= 0) throw err("Escribe cuánto se le paga.");
      if (monto > n0(p.saldo)) throw err("A " + p.nombre + " se le deben " + plata(n0(p.saldo)) + ": no se le puede pagar más.");
      if (medio !== "PorFuera" && DE_CAJA.indexOf(medio) < 0) throw err("Escoge de dónde sale la plata.");
      var t = medio === "PorFuera" ? null : turnoDe(st, d, c.u);
      if (t) h.exigirCajaPropia(c.u, t);
      var nota = texto(d.nota), id = d._nuevo && d._nuevo.pago ? d._nuevo.pago : h.idNuevo(), mov = 0;
      if (t) mov = salida(st, t.id, "Pago a proveedor", "Pago a " + p.nombre + (nota ? " · " + nota : ""), medio, monto, c);
      var pm = provMut(st, p.id);
      pm.saldo = n0(pm.saldo) - monto;
      pm.cuenta.unshift({ fecha: h.ddMMyy(c.hecho), fechaIso: h.iso(c.hecho), tipo: "Pago",
        detalle: (medio === "PorFuera" ? "🏦 Por fuera" : (ICONO[medio] || "") + " " + medio) + (nota ? " · " + nota : ""), cargo: 0, abono: monto, saldo: 0,
        pagoId: id, medio: medio, turnoCaja: t ? t.id : 0, movimiento: mov, usuarioId: c.u.id, quien: c.u.nombre });
      recalcular(pm);
      return { pago: id, id: id, saldo: pm.saldo };
    };

    x.EFECTOS["/api/com/pago/anular"] = function (st, d, c) {
      var motivo = texto(d.motivo);
      if (!motivo) throw err("Escribe por qué se anula.");
      var id = Number(st.real(n0(d.id))), prov = null, mov = null;
      st.todos("com_proveedor").forEach(function (p) {
        (p.cuenta || []).forEach(function (m) { if (!prov && m.tipo === "Pago" && n0(m.pagoId) && Number(st.real(m.pagoId)) === id) { prov = p; mov = m; } });
      });
      if (!prov) throw err("Ese pago no existe (o ya está anulado).");
      var kTr = "pa-" + id, fila = st.get("tr_fila", kTr);
      h.exigirAnular(st, c && c.u, "Ese pago", { usuarioId: mov.usuarioId, quien: mov.quien, turno: mov.turnoCaja, tr: kTr });
      if (fila && fila.anulada) throw err("Ese pago ya está anulado.");   // ya se anuló en 🧾 Transacciones
      if (n0(mov.turnoCaja)) devolverACaja(st, mov.turnoCaja, mov.movimiento, mov.medio, n0(mov.abono));
      var pm = provMut(st, prov.id);
      pm.saldo = n0(pm.saldo) + n0(mov.abono);
      pm.cuenta = pm.cuenta.filter(function (m) { return !(m.tipo === "Pago" && Number(st.real(m.pagoId)) === id); });
      recalcular(pm);
      marcarTr(st, kTr, "Anulado", motivo);
      return { ok: true, saldo: pm.saldo };
    };
  });

  // =====================================================================================================
  //  PANTALLAS (las dos maneras: WiFi del local y nube; la pantalla no sabe en cuál está)
  // =====================================================================================================
  if (typeof document === "undefined") return;

  var CO = { tab: "compras", rango: "mes" };
  var FORMA_TXT = { Credito: "📒 A crédito", Caja: "💲 De la caja", PorFuera: "🏦 Por fuera" };

  function diaISO(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function rangoDe(r) {
    var hoy = new Date();
    if (r === "hoy") return [diaISO(hoy), diaISO(hoy)];
    if (r === "7") { var d7 = new Date(); d7.setDate(d7.getDate() - 6); return [diaISO(d7), diaISO(hoy)]; }
    if (r === "pasado") { var a = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1), b = new Date(hoy.getFullYear(), hoy.getMonth(), 0); return [diaISO(a), diaISO(b)]; }
    return [diaISO(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), diaISO(hoy)];
  }
  function cantNum(t) { var s = String(t == null ? "" : t).trim().replace(/\s/g, ""); if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", "."); var v = Number(s); return isFinite(v) ? v : 0; }
  function atras(f) { var b = document.getElementById("atras"); if (b) b.onclick = f; }
  function cajaParaPagar(medio) {
    if (medio === "PorFuera") return Promise.resolve(0);
    return api("/api/cajas", {}).then(function (c) {
      var t = turnoElegido(c);
      if (!t) throw new Error(c.abiertos.length ? "Escoge la caja en 💰 Caja" : "Primero abre la caja (o márcalo por fuera)");
      return t;
    });
  }
  function opcionesMedio(conFuera) {
    return MEDIOS_CAJA.map(function (m) { return '<option value="' + m + '">' + (ICONO_MEDIO[m] || "") + ' ' + m + '</option>'; }).join("") +
      (conFuera ? '<option value="PorFuera">🏦 Por fuera (banco, el dueño)</option>' : '');
  }

  // ---------------- PANTALLA PRINCIPAL ----------------
  function pantallaCompras(tab) {
    if (tab) CO.tab = tab;
    pantalla("Compras", "Mercancía y proveedores",
      '<div class="pestanas" role="tablist"><button role="tab" data-tab="compras"' + (CO.tab === "compras" ? ' class="on"' : '') + '>🛒 Compras</button>' +
      '<button role="tab" data-tab="prov"' + (CO.tab === "prov" ? ' class="on"' : '') + '>🚚 Proveedores</button></div><div id="cz"><div class="vacio">Cargando…</div></div>' +
      '<div style="height:76px"></div><button class="fab" id="cnu">➕ Registrar una compra</button>', function () { pantallaCompras(); });
    document.getElementById("cnu").onclick = function () { pantallaNuevaCompra({}); };
    todos(document, "[data-tab]", function (b) { b.onclick = function () { pantallaCompras(b.dataset.tab); }; });
    if (CO.tab === "prov") pintarProveedores(); else pintarCompras();
  }

  function pintarCompras() {
    var z = document.getElementById("cz"), r = rangoDe(CO.rango);
    z.innerHTML = '<div class="chips">' + [["hoy", "Hoy"], ["7", "7 días"], ["mes", "Este mes"], ["pasado", "Mes pasado"]].map(function (x) {
      return '<button class="chip' + (CO.rango === x[0] ? " on" : "") + '" data-r="' + x[0] + '">' + x[1] + '</button>'; }).join("") + '</div><div id="cn" class="nota"></div><div id="cl" class="lista"><div class="vacio">Cargando…</div></div>';
    todos(z, "[data-r]", function (b) { b.onclick = function () { CO.rango = b.dataset.r; pintarCompras(); }; });
    api("/api/com/compras", { desde: r[0], hasta: r[1] }).then(function (res) {
      var n = document.getElementById("cn"), l = document.getElementById("cl"); if (!l) return;
      var s = res.resumen;
      n.innerHTML = '<span style="color:var(--osc)">' + s.n + ' compras · <b>' + plata(s.total) + '</b></span><br><small>📒 a crédito ' + plata(s.credito) + ' · 💲 de la caja ' + plata(s.caja) + ' · 🏦 por fuera ' + plata(s.fuera) + '</small>';
      l.innerHTML = res.compras.length ? res.compras.map(itemCompra).join("") : '<div class="vacio">No hubo compras en esos días.</div>';
      todos(l, "[data-c]", function (b) { b.onclick = function () { hojaCompra(+b.dataset.c, pintarCompras); }; });
    }, function (e) { toast(e.message, true); });
  }
  function itemCompra(c) {
    return '<button class="item' + (c.estado !== "Activa" ? " anulado" : "") + '" data-c="' + c.id + '"><div class="n"><b>' + esc(c.proveedor || "Sin proveedor") + '</b><small>' + esc(c.fecha) +
      (c.factura ? ' · factura ' + esc(c.factura) : '') + ' · ' + esc(c.formaTexto) + (c.id < 0 ? ' · ⏳' : '') + '</small>' +
      (c.estado !== "Activa" ? '<small class="rojo">ANULADA · ' + esc(c.motivo || "") + '</small>' : '') + '</div><div class="v">' + plata(c.total) + '</div></button>';
  }

  function hojaCompra(id, alVolver) {
    api("/api/com/compra", { id: id }).then(function (c) {
      var v = hoja('<h2>🛒 Compra ' + (c.id > 0 ? 'No. ' + c.id : '⏳ en camino') + '</h2><small class="gris">' + esc(c.fecha) + (c.factura ? ' · factura ' + esc(c.factura) : '') + '</small>' +
        '<div class="linea"><span>Proveedor</span><b>' + esc(c.proveedor || "Sin proveedor") + '</b></div><div class="linea"><span>Pago</span><b>' + esc(c.formaTexto) + '</b></div>' +
        c.lineas.map(function (l) { return '<div class="linea"><span>' + esc(l.producto) + ' × ' + cant(l.cantidad) + ' a ' + plata(l.costo) + '</span><b>' + plata(l.valor) + '</b></div>'; }).join("") +
        '<div class="linea total"><span>TOTAL</span><b>' + plata(c.total) + '</b></div>' + (c.nota ? '<div class="nota">📝 ' + esc(c.nota) + '</div>' : '') +
        (c.estado === "Activa" ? '<button class="btn b-neu" id="anu" style="margin-top:12px;color:var(--rojo)">🚫 Anular esta compra</button>' : '<div class="aviso">🚫 ANULADA · ' + esc(c.motivo || "") + '</div>'));
      var a = q(v, "#anu"); if (a) a.onclick = function () {
        var que = "Sale la mercancía del inventario" + (c.forma === "Credito" ? " y se le baja la deuda al proveedor" : c.forma === "Caja" ? " y la plata vuelve a la caja" : "") + ".";
        var m = prompt(que + "\n¿Por qué se anula la compra?"); if (!m) return;
        api("/api/com/compra/anular", { id: c.id, motivo: m }).then(function () { v.remove(); vibrar(); toast("✔ Compra anulada"); if (alVolver) alVolver(); }, function (e) { toast(e.message, true); });
      };
    }, function (e) { toast(e.message, true); });
  }

  // ---------------- PROVEEDORES ----------------
  function pintarProveedores() {
    var z = document.getElementById("cz");
    z.innerHTML = '<div id="pn" class="nota"></div><button class="btn b-neu" id="pnu" style="margin-top:6px">➕ Proveedor nuevo</button>' +
      '<input class="buscar" id="pq" placeholder="🔍 Buscar proveedor"><div id="pl" class="lista"><div class="vacio">Cargando…</div></div>';
    document.getElementById("pnu").onclick = function () { hojaProveedor(null, function () { pantallaCompras("prov"); }); };
    api("/api/com/proveedores", {}).then(function (r) {
      document.getElementById("pn").innerHTML = '<span style="color:var(--osc)">' + r.proveedores.length + ' proveedores · le debo <b class="' + (r.debo > 0 ? "rojo" : "") + '">' + plata(r.debo) + '</b></span>';
      var pintar = function (f) {
        var l = r.proveedores.filter(function (p) { return !f || (p.nombre + " " + p.nit).toLowerCase().indexOf(f) >= 0; });
        var pl = document.getElementById("pl"); if (!pl) return;
        pl.innerHTML = l.length ? l.map(function (p) {
          return '<button class="item" data-p="' + p.id + '"><div class="n"><b>' + esc(p.nombre) + '</b><small>' + [p.nit ? "NIT " + esc(p.nit) : "", esc(p.telefono), esc(p.contacto)].filter(function (s) { return s; }).join(" · ") +
            '</small></div><div class="v"><span class="' + (p.saldo > 0 ? "rojo" : "") + '">' + plata(p.saldo) + '</span><small>' + (p.saldo > 0 ? "le debo" : "al día") + '</small></div></button>'; }).join("")
          : '<div class="vacio">' + (r.proveedores.length ? "No hay proveedores con eso." : "Todavía no hay proveedores.") + '</div>';
        todos(pl, "[data-p]", function (b) { b.onclick = function () { pantallaProveedor(+b.dataset.p); }; });
      };
      document.getElementById("pq").oninput = function () { pintar(this.value.trim().toLowerCase()); };
      pintar("");
    }, function (e) { toast(e.message, true); });
  }

  function hojaProveedor(p, listo) {
    p = p || {};
    var v = hoja('<h2>' + (p.id ? "✏️ " + esc(p.nombre) : "🚚 Proveedor nuevo") + '</h2><label>NOMBRE</label><input id="pnom" value="' + esc(p.nombre || "") + '">' +
      '<div class="fila"><div><label>NIT / C.C.</label><input id="pnit" inputmode="numeric" value="' + esc(p.nit || "") + '"></div><div><label>TELÉFONO</label><input id="ptel" inputmode="tel" value="' + esc(p.telefono || "") + '"></div></div>' +
      '<label>CONTACTO</label><input id="pcon" placeholder="Opcional: con quién se habla" value="' + esc(p.contacto || "") + '"><button class="btn b-pri" id="pok" style="margin-top:14px">💾 Guardar</button>');
    if (!p.id) q(v, "#pnom").focus();
    q(v, "#pok").onclick = function () {
      api("/api/com/proveedor/guardar", { id: p.id || 0, nombre: q(v, "#pnom").value, nit: q(v, "#pnit").value, telefono: q(v, "#ptel").value, contacto: q(v, "#pcon").value })
        .then(function (r) { v.remove(); vibrar(); toast("✔ Proveedor guardado"); if (listo) listo(r); }, function (e) { toast(e.message, true); });
    };
  }

  function pantallaProveedor(id) {
    pantalla("Proveedor", "", '<div id="pz"><div class="vacio">Cargando…</div></div>', function () { pantallaProveedor(id); });
    atras(function () { pantallaCompras("prov"); });
    api("/api/com/proveedor", { id: id }).then(function (p) {
      var tel = String(p.telefono || "").replace(/\D/g, ""); if (tel.length === 10) tel = "57" + tel;
      var z = document.getElementById("pz"); if (!z) return;
      z.innerHTML = '<div class="card"><h3>' + esc(p.nombre) + '</h3><small class="gris">' + [p.nit ? "NIT " + esc(p.nit) : "", esc(p.telefono), esc(p.contacto)].filter(function (s) { return s; }).join(" · ") + '</small>' +
        '<div class="grande" style="color:' + (p.saldo > 0 ? "var(--rojo)" : "var(--verde)") + '">' + plata(p.saldo) + '</div><div style="text-align:center;margin-top:-6px" class="gris">' + (p.saldo > 0 ? "le debo" : "estoy al día") + '</div>' +
        '<div class="fila-b">' + (p.saldo > 0 ? '<button class="btn b-verde" id="ppa">💵 Pagar</button>' : '') + '<button class="btn ' + (p.saldo > 0 ? 'b-neu' : 'b-verde') + '" id="pco">🛒 Compra</button><button class="btn b-neu" id="ped">✏️ Editar</button></div>' +
        (tel.length >= 10 ? '<a class="btn b-neu" style="margin-top:8px;display:block;text-align:center;text-decoration:none" target="_blank" href="https://wa.me/' + tel + '">💬 WhatsApp</a>' : '') + '</div>' +
        '<div class="titulo">ESTADO DE CUENTA</div>' + (p.cuenta.length ? p.cuenta.map(function (m, i) {
          var pago = m.tipo === "Pago" && m.pagoId;
          return '<div class="hist"' + (pago ? ' data-pg="' + i + '" style="cursor:pointer"' : '') + '><div class="n"><b>' + (m.tipo === "Pago" ? "💵 Pago" : "🛒 Compra") + '</b><small>' + esc(m.fecha) + ' · ' + esc(m.detalle) + (pago ? ' · toca para anular' : '') + '</small></div>' +
            '<div class="v" style="text-align:right">' + (m.cargo ? '<span class="rojo">+' + plata(m.cargo) + '</span>' : '<span style="color:var(--verde)">-' + plata(m.abono) + '</span>') + '<small style="display:block;font-weight:600">saldo ' + plata(m.saldo) + '</small></div></div>'; }).join("")
          : '<div class="vacio">Sin compras a crédito ni pagos.</div>') +
        '<div class="titulo">COMPRAS DE LOS ÚLTIMOS 2 MESES</div><div id="pcl" class="lista"><div class="vacio">Cargando…</div></div>';
      var b;
      if ((b = document.getElementById("ppa"))) b.onclick = function () { hojaPagar(p, function () { pantallaProveedor(id); }); };
      document.getElementById("pco").onclick = function () { pantallaNuevaCompra({ proveedor: p.id }); };
      document.getElementById("ped").onclick = function () { hojaProveedor(p, function () { pantallaProveedor(id); }); };
      todos(z, "[data-pg]", function (x) { x.onclick = function () {
        var m = p.cuenta[+x.dataset.pg];
        var mot = prompt("Anular el pago de " + plata(m.abono) + " (" + m.fecha + "). Se le vuelve a deber" + (m.turnoCaja ? " y la plata vuelve a la caja" : "") + ".\n¿Por qué se anula?"); if (!mot) return;
        api("/api/com/pago/anular", { id: m.pagoId, motivo: mot }).then(function (r) { vibrar(); toast("✔ Pago anulado · le debo " + plata(r.saldo)); pantallaProveedor(id); }, function (e) { toast(e.message, true); });
      }; });
      var d60 = new Date(); d60.setDate(d60.getDate() - 61);
      api("/api/com/compras", { desde: diaISO(d60), hasta: diaISO(new Date()), proveedor: p.id }).then(function (r) {
        var l = document.getElementById("pcl"); if (!l) return;
        l.innerHTML = r.compras.length ? r.compras.map(itemCompra).join("") : '<div class="vacio">Sin compras en estos dos meses.</div>';
        todos(l, "[data-c]", function (x) { x.onclick = function () { hojaCompra(+x.dataset.c, function () { pantallaProveedor(id); }); }; });
      }, function () {});
    }, function (e) { toast(e.message, true); });
  }

  function hojaPagar(p, listo) {
    var v = hoja('<h2>💵 Pago a ' + esc(p.nombre) + '</h2><div class="aviso" style="background:var(--rcl);color:var(--rojo)">Se le deben ' + plata(p.saldo) + '</div>' +
      '<div class="fila"><div><label>VALOR</label>' + campoPlata("pmo", 0) + '</div><div><label>SALE DE</label><select id="pme">' + opcionesMedio(true) + '</select></div></div>' +
      '<button class="todo ancho" id="pto">💯 Todo (' + plata(p.saldo) + ')</button><label>NOTA</label><input id="pno" placeholder="Opcional"><button class="btn b-verde" id="pok" style="margin-top:12px">✅ Registrar pago</button>');
    var mo = q(v, "#pmo"); enlazarPlata(mo);
    q(v, "#pto").onclick = function () { mo.value = plata(p.saldo); };
    q(v, "#pok").onclick = function () {
      var medio = q(v, "#pme").value;
      cajaParaPagar(medio).then(function (t) {
        return api("/api/com/pagar", { turno: t, proveedor: p.id, monto: String(num(mo.value)), medio: medio, nota: q(v, "#pno").value });
      }).then(function (r) { v.remove(); vibrar(); toast("✔ Pago registrado · le debo " + plata(r.saldo)); if (listo) listo(r); }, function (e) { toast(e.message, true); });
    };
  }

  // ---------------- NUEVA COMPRA (como FrmCompra) ----------------
  var C = null;
  function pantallaNuevaCompra(pre) {
    C = { proveedor: pre.proveedor || 0, lineas: [], forma: "Credito", medio: "Efectivo", provs: [], prod: [] };
    pantalla("Nueva compra", "Sube el inventario",
      '<div class="card"><label class="mini">PROVEEDOR</label><select id="ncp"><option value="0">(sin proveedor)</option></select><button class="link" id="ncpn">➕ Proveedor nuevo</button>' +
      '<div class="fila"><div><label class="mini">FACTURA N°</label><input id="ncf" placeholder="Opcional"></div><div><label class="mini">FECHA</label><input type="date" id="ncd" class="fecha" value="' + diaISO(new Date()) + '" max="' + diaISO(new Date()) + '"></div></div></div>' +
      '<div class="titulo">PRODUCTOS DE LA FACTURA</div><div id="ncc"></div>' +
      '<input class="buscar" id="ncq" placeholder="🔍 Agregar producto (nombre o código)"><div id="ncl" class="lista"></div><button class="link" id="ncpr">➕ Producto nuevo</button>' +
      '<div class="card"><div class="linea total"><span>TOTAL</span><b id="nct">$0</b></div><label class="mini">¿CÓMO SE PAGÓ?</label><div class="chips" id="ncfo"></div><div id="ncme"></div>' +
      '<label class="mini">NOTA</label><input id="ncn" placeholder="Opcional"></div><button class="btn b-verde" id="ncok" style="margin-top:12px">💾 Guardar compra</button>', function () { pantallaNuevaCompra(pre); });
    // Con productos anotados, salir pregunta: S.alSalir lo revisa el armazón en la ← de la pantalla Y en el atrás de Android
    // (se borra solo al cambiar de pantalla). La ← propia solo corre cuando la pila no sabe a dónde volver: pregunta igual.
    S.alSalir = salirDeCompra;
    atras(function () { if (salirDeCompra() === false) return; pantallaCompras(); });
    var sel = document.getElementById("ncp");
    var cargarProvs = function (elegir) {
      return api("/api/com/proveedores", {}).then(function (r) {
        C.provs = r.proveedores.slice().sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), "es"); });
        if (elegir) C.proveedor = elegir;
        sel.innerHTML = '<option value="0">(sin proveedor)</option>' + C.provs.map(function (p) {
          return '<option value="' + p.id + '"' + (Number(p.id) === Number(C.proveedor) ? " selected" : "") + '>' + esc(p.nombre) + (p.saldo > 0 ? ' · le debo ' + plata(p.saldo) : '') + '</option>'; }).join("");
      }, function (e) { toast(e.message, true); });
    };
    sel.onchange = function () { C.proveedor = +sel.value; };
    document.getElementById("ncpn").onclick = function () { hojaProveedor(null, function (r) { cargarProvs(r.proveedor); }); };
    cargarProvs();
    var t = null, qi = document.getElementById("ncq");
    qi.oninput = function () { var s = qi.value.trim(); clearTimeout(t); t = setTimeout(function () { buscarProductos(s); }, 250); };
    qi.onkeydown = function (e) { if (e.key === "Enter" && C.prod.length) { e.preventDefault(); hojaLinea(C.prod[0], null); } };
    document.getElementById("ncpr").onclick = function () {
      var n = prompt("Nombre del producto nuevo (el precio, la categoría y el código se le ponen después en 📦 Productos):", qi.value.trim()); if (!n) return;
      api("/api/com/producto/nuevo", { nombre: n }).then(function (p) { toast("✔ Producto creado"); hojaLinea(p, null); }, function (e) { toast(e.message, true); });
    };
    pintarForma(); pintarLineas();
    document.getElementById("ncok").onclick = guardarCompra;
  }
  function buscarProductos(s) {
    var l = document.getElementById("ncl"); if (!l) return;
    if (!s) { C.prod = []; l.innerHTML = ""; return; }
    api("/api/com/productos", { q: s }).then(function (r) {
      C.prod = r; if (!document.getElementById("ncl")) return;
      l.innerHTML = r.length ? r.slice(0, 8).map(function (p, i) {
        return '<button class="item" data-np="' + i + '"><div class="n"><b>' + esc(p.nombre) + '</b><small>' + esc(p.codigo || "") + (p.categoria ? ' · ' + esc(p.categoria) : '') + ' · hay ' + cant(p.stock) + '</small></div><div class="v"><small>costo</small>' + plata(p.costo) + '</div></button>'; }).join("")
        : '<div class="vacio">No hay productos con eso. Puedes crearlo con ➕ Producto nuevo.</div>';
      todos(l, "[data-np]", function (b) { b.onclick = function () { hojaLinea(C.prod[+b.dataset.np], null); }; });
    }, function (e) { toast(e.message, true); });
  }
  /** Cantidad y costo de un renglón (nuevo o ya en la factura). */
  function hojaLinea(p, idx) {
    var l = idx != null ? C.lineas[idx] : { producto: p.id, nombre: p.nombre, cantidad: 1, costo: p.costo || 0 };
    var v = hoja('<h2>📦 ' + esc(l.nombre) + '</h2><div class="fila"><div><label>CANTIDAD</label><input id="lca" inputmode="decimal" value="' + String(l.cantidad).replace(".", ",") + '"></div>' +
      '<div><label>COSTO UNIT.</label>' + campoPlata("lco", l.costo) + '</div></div><div class="linea total"><span>VALOR</span><b id="lva"></b></div>' +
      '<button class="btn b-pri" id="lok" style="margin-top:12px">' + (idx != null ? "Listo" : "➕ Agregar a la factura") + '</button>' + (idx != null ? '<button class="btn b-neu" id="lqu" style="margin-top:8px;color:var(--rojo)">✕ Quitar</button>' : ''));
    var ca = q(v, "#lca"), co = q(v, "#lco"), va = q(v, "#lva");
    var calc = function () { va.textContent = plata(Math.round(cantNum(ca.value) * num(co.value))); };
    enlazarPlata(co, calc); ca.oninput = calc; calc();
    ca.focus(); ca.select();
    q(v, "#lok").onclick = function () {
      var c = cantNum(ca.value);
      if (c <= 0) { toast("La cantidad tiene que ser mayor que cero", true); return; }
      l.cantidad = c; l.costo = num(co.value);
      if (idx == null) { var ya = C.lineas.filter(function (x) { return x.producto === l.producto; })[0]; if (ya) { ya.cantidad += l.cantidad; ya.costo = l.costo; } else C.lineas.push(l); }
      v.remove(); vibrar(); pintarLineas();
      var qi = document.getElementById("ncq"); if (qi) { qi.value = ""; buscarProductos(""); }
    };
    var qu = q(v, "#lqu"); if (qu) qu.onclick = function () { C.lineas.splice(idx, 1); v.remove(); pintarLineas(); };
  }
  function totalCompra() { return C.lineas.reduce(function (s, l) { return s + Math.round(l.cantidad * l.costo); }, 0); }
  function pintarLineas() {
    var c = document.getElementById("ncc"); if (!c) return;
    c.innerHTML = C.lineas.length ? C.lineas.map(function (l, i) {
      return '<div class="renglon" data-li="' + i + '"><div class="n"><b>' + esc(l.nombre) + '</b><small>' + cant(l.cantidad) + ' × ' + plata(l.costo) + ' ✏️</small></div><div class="v">' + plata(Math.round(l.cantidad * l.costo)) + '</div></div>'; }).join("")
      : '<div class="vacio">Busca abajo los productos que llegaron y escribe cuántos y a cuánto.</div>';
    todos(c, "[data-li]", function (b) { b.onclick = function () { hojaLinea(null, +b.dataset.li); }; });
    document.getElementById("nct").textContent = plata(totalCompra());
  }
  function pintarForma() {
    var f = document.getElementById("ncfo"); if (!f) return;
    f.innerHTML = ["Credito", "Caja", "PorFuera"].map(function (k) { return '<button class="chip' + (C.forma === k ? " on" : "") + '" data-fo="' + k + '">' + FORMA_TXT[k] + '</button>'; }).join("");
    todos(f, "[data-fo]", function (b) { b.onclick = function () { C.forma = b.dataset.fo; pintarForma(); }; });
    var m = document.getElementById("ncme");
    if (C.forma === "Caja") {
      m.innerHTML = '<label class="mini">SALE DE</label><select id="ncmed">' + opcionesMedio(false) + '</select>';
      var s = document.getElementById("ncmed"); s.value = C.medio; s.onchange = function () { C.medio = s.value; };
    } else m.innerHTML = '<div class="nota">' + (C.forma === "Credito" ? "Queda debiéndosele al proveedor." : "La pagó el dueño o el banco: no toca la caja ni la deuda.") + '</div>';
  }
  function guardarCompra() {
    if (!C.lineas.length) { toast("Agrega los productos de la factura", true); return; }
    if (C.forma === "Credito" && !C.proveedor) { toast("Para dejarla a crédito escoge el proveedor", true); return; }
    var b = document.getElementById("ncok"); b.disabled = true;
    var datos = { proveedor: C.proveedor || 0, factura: document.getElementById("ncf").value, fecha: document.getElementById("ncd").value || diaISO(new Date()),
      forma: C.forma, medio: C.forma === "Caja" ? C.medio : null, nota: document.getElementById("ncn").value,
      lineas: C.lineas.map(function (l) { return { producto: l.producto, nombre: l.nombre, cantidad: String(l.cantidad), costo: String(l.costo) }; }) };
    (C.forma === "Caja" ? cajaParaPagar(C.medio) : Promise.resolve(0)).then(function (t) {
      datos.turno = t; return api("/api/com/compra/nueva", datos);
    }).then(function (r) {
      vibrar(); toast("✔ Compra guardada · " + plata(r.total) + (C.forma === "Credito" ? " · le debo " + plata(r.saldo) : ""));
      var prov = C.proveedor; C = null;
      // la compra ya quedó: que ← no vuelva a abrir un formulario de compra vacío
      if (G.S && G.S.pila && G.S.pila.length) G.S.actual = G.S.pila.pop();
      if (prov) pantallaProveedor(prov); else pantallaCompras("compras");
    }, function (e) { b.disabled = false; toast(e.message, true); });
  }

  G.pantallaCompras = pantallaCompras;
  G.pantallaNuevaCompra = pantallaNuevaCompra;
  /** ¿Se puede salir de Nueva compra? false = se queda (tiene productos y la persona dijo que no). */
  function salirDeCompra() {
    if (!document.getElementById("ncok") || !C || !C.lineas || !C.lineas.length) return true;
    if (confirm("¿Salir sin guardar la compra?")) { C.lineas = []; return true; }
    return false;
  }
  (G.CelMenu = G.CelMenu || []).push({ k: "compras", icono: "🛍️", texto: "Compras", linea: "Mercancía y proveedores", grupo: "inventario", orden: 20, soloAdmin: false, abrir: function () { pantallaCompras(); } });
})();
