/* AutoFácil en el celular · EL MOTOR (sin pantalla: se prueba con node, Pruebas/web/probar-motor.js).
   Con las PARTES que subió el computador (catálogo, existencias, clientes, cada día con su caja…) y los PEDIDOS que
   todavía no ha registrado (los de la nube y los que este celular tiene sin mandar) arma la VISTA: cómo está el
   negocio AHORA. Así la app sirve completa con el computador apagado y hasta sin señal; cuando el computador
   registra, manda lo suyo (él es la verdad) y lo de aquí deja de contarse "en camino". */
(function (global) {
  "use strict";
  var M = {};
  M.MEDIOS = ["Efectivo", "Nequi", "Daviplata", "Transferencia", "Tarjeta"];
  M.CREDITO = "Crédito"; M.FUERA = "PorFuera";
  M.ICONO = { Efectivo: "💵", Nequi: "📱", Daviplata: "📲", Transferencia: "🏦", Tarjeta: "💳", "Crédito": "📒", PorFuera: "🏠" };
  M.TIPOS = ["Llanta", "Rin", "Lujo", "Servicio"];
  M.ICONO_TIPO = { Llanta: "⚫", Rin: "⚙️", Lujo: "✨", Servicio: "🔧" };
  M.BILLETES = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50];

  // ===================== NÚMEROS (siempre en formato colombiano) =====================
  function r2(v) { return Math.round((Number(v) || 0) * 100 + (v < 0 ? -1e-7 : 1e-7)) / 100; }
  function r3(v) { return Math.round((Number(v) || 0) * 1000) / 1000; }
  function miles(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  M.r2 = r2;
  M.plata = function (v) {
    v = r2(v); var neg = v < 0; v = Math.abs(v); var c = Math.round(v * 100), e = Math.floor(c / 100), d = c % 100;
    return (neg ? "-$" : "$") + miles(e) + (d ? "," + (d < 10 ? "0" : "") + d : "");
  };
  M.corto = function (v) {
    v = Number(v) || 0; var a = Math.abs(v), s = v < 0 ? "-" : "";
    return a >= 1e6 ? s + "$" + String(Math.round(a / 1e4) / 100).replace(".", ",") + " M" : M.plata(Math.round(v));
  };
  M.cant = function (v) { v = r3(v); var p = String(Math.abs(v)).split("."); return (v < 0 ? "-" : "") + miles(p[0]) + (p[1] ? "," + p[1] : ""); };
  /** Plata escrita a la colombiana: el punto es de miles y la COMA el decimal ("12.500,50"). */
  M.leerPlata = function (t) {
    t = String(t == null ? "" : t).replace(/[^\d.,]/g, "");
    if (!t) return 0;
    var coma = t.lastIndexOf(","), punto = t.lastIndexOf("."), ent = t, dec = "";
    if (coma >= 0) { ent = t.slice(0, coma); dec = t.slice(coma + 1); }
    else if (punto >= 0 && t.indexOf(".") === punto && t.length - punto - 1 >= 1 && t.length - punto - 1 <= 2) { ent = t.slice(0, punto); dec = t.slice(punto + 1); }
    return Number((ent.replace(/\D/g, "") || "0") + "." + (dec.replace(/\D/g, "").slice(0, 2) || "0"));
  };
  /** Los puntos de mil mientras se escribe. */
  M.ponerMiles = function (t) {
    t = String(t || "").replace(/[^\d,]/g, "");
    var i = t.indexOf(","), ent = i < 0 ? t : t.slice(0, i), dec = i < 0 ? null : t.slice(i + 1).replace(/,/g, "").slice(0, 2);
    ent = ent.replace(/^0+(?=\d)/, "");
    return miles(ent) + (dec === null ? "" : (ent ? "" : "0") + "," + dec);
  };
  /** Cantidades y medidas: coma o punto como decimal (1,5 = 1.5). */
  M.leerCant = function (t) {
    t = String(t == null ? "" : t).replace(/[^\d.,-]/g, "");
    var c = t.lastIndexOf(","), p = t.lastIndexOf(".");
    if (c >= 0 && p >= 0) t = c > p ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
    else if (c >= 0) t = t.replace(",", ".");
    else if (p >= 0 && t.split(".").length > 2) t = t.replace(/\./g, "");
    var v = parseFloat(t); return isFinite(v) ? r3(v) : 0;
  };
  M.sinTildes = function (s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); };
  /** El número del comprobante mientras el computador le pone el suyo: el mismo siempre, con o sin señal. */
  M.provisional = function (ref) { return "C-" + String(ref).slice(-4).toUpperCase(); };
  M.diaDe = function (f) { return String(f).slice(0, 10); };

  // ===================== BÚSQUEDA (la misma del programa: por medida, código, marca…) =====================
  function compacta(s) { return s.replace(/[^\p{L}\p{N}.]/gu, "").replace(/^\.+|\.+$/g, ""); }
  function numTxt(v) { return String(r3(v)); }
  M.leerMedida = function (t) {
    var m = /^(\d{3})\s*[\/\s-]?\s*(\d{2})\s*(?:Z?R|-|\s)?\s*(\d{2}(?:\.\d)?)$/.exec(String(t || "").trim().toUpperCase().replace(/,/g, "."));
    return m ? { ancho: +m[1], perfil: +m[2], rin: +m[3] } : null;
  };
  function palabras(t) {
    var m = M.leerMedida(t);
    if (m) return [m.ancho + "" + m.perfil + "r" + numTxt(m.rin)];
    return M.sinTildes(t).split(/[ \t,;]+/).map(function (w) { return compacta(w); }).filter(Boolean);
  }
  function tokens(p) {
    if (p._tok) return p._tok;
    var l = [];
    [p.c, p.d, p.n, p.ma, p.mo, p.ve, p.ba, p.ac, p.ca, p.ix, p.t].forEach(function (x) {
      M.sinTildes(x).split(/[ \t\/\-,()]+/).forEach(function (w) { w = compacta(w); if (w) l.push(w); });
    });
    var r = p.r ? numTxt(p.r) : "";
    if (p.t === "Llanta" && p.an) {
      var ap = p.an + "" + (p.pe || ""); l.push("" + p.an, ap);
      if (r) l.push(ap + r, ap + "r" + r, "r" + r);
    }
    if (p.t === "Rin" && r) { l.push("r" + r, r); if (p.ar) l.push(r + "x" + numTxt(p.ar), "r" + r + "x" + numTxt(p.ar)); }
    p._tok = l; p._junto = l.join(" ");
    return l;
  }
  function coincide(p, ps) {
    var tk = tokens(p);
    return ps.every(function (w) {
      if (/^r\d{2}(\.\d)?$/.test(w)) return p.r > 0 && w === "r" + numTxt(p.r);
      return tk.some(function (t) { return t.indexOf(w) === 0; }) || (w.length >= 4 && p._junto.indexOf(w) >= 0);
    });
  }
  M.buscar = function (lista, texto, tipo) {
    var ps = palabras(texto), t = String(texto || "").trim().toLowerCase();
    return lista.filter(function (p) { return (!tipo || p.t === tipo) && coincide(p, ps); }).sort(function (a, b) {
      var x = String(a.c || "").toLowerCase() === t ? 0 : 1, y = String(b.c || "").toLowerCase() === t ? 0 : 1;
      return x - y || M.TIPOS.indexOf(a.t) - M.TIPOS.indexOf(b.t) || (a.r || 0) - (b.r || 0) || (a.an || 0) - (b.an || 0) || (a.pe || 0) - (b.pe || 0) || String(a.d).localeCompare(String(b.d));
    });
  };
  M.buscarNombre = function (lista, texto) {
    var ps = M.sinTildes(texto).split(/\s+/).filter(Boolean);
    return lista.filter(function (c) { var h = M.sinTildes([c.n, c.doc, c.nit, c.tel].join(" ")); return ps.every(function (w) { return h.indexOf(w) >= 0; }); });
  };

  /** "LLANTA 185/65 R15 MICHELIN PRIMACY 4 88H": como la arma el programa. */
  M.describir = function (p) {
    if (String(p.n || "").trim()) return String(p.n).trim().toUpperCase();
    var me = M.medida(p), x = p.t === "Llanta" ? ["LLANTA " + me, p.ma, p.mo, p.ix] : p.t === "Rin" ? ["RIN " + me, p.ma, p.mo, p.ac] : [p.ma, p.mo];
    return x.filter(function (s) { return String(s || "").trim(); }).join(" ").toUpperCase();
  };
  M.medida = function (p) {
    if (p.t === "Llanta" && p.an) return p.an + (p.pe ? "/" + p.pe : "") + (p.r ? " R" + numTxt(p.r) : "");
    if (p.t === "Rin" && p.r) return "R" + numTxt(p.r) + (p.ar ? " x " + numTxt(p.ar) : "") + (p.ba ? " · " + p.ba : "");
    return "";
  };
  M.precio = function (p, mayor) { return mayor && p.p2 > 0 ? p.p2 : (p.p1 || 0); };
  M.bruto = function (l) { return r2(l.cantidad * l.precio); };
  M.total = function (ls) { return r2(ls.reduce(function (s, l) { return s + M.bruto(l) - (Number(l.descuento) || 0); }, 0)); };

  // ===================== LA VISTA =====================
  function cajaVacia(base) {
    var med = {}; M.MEDIOS.forEach(function (m) { med[m] = [m === "Efectivo" ? base : 0, 0, 0, 0, 0]; });
    return { base: base, fiado: 0, gastos: 0, compras: 0, pagos: 0, retiros: 0, med: med };
  }
  function copia(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  /** partes = {clave: datos} · ops = pedidos en orden (los de la nube y después los de la cola de este celular). */
  M.vista = function (partes, ops) {
    partes = partes || {};
    var v = { config: partes.config || {}, prod: {}, cli: {}, prov: {}, dias: {}, cuentasC: copia(partes.cuentas_c) || {}, cuentasP: copia(partes.cuentas_p) || {}, pend: 0, refs: {}, util: {}, conCostos: !!partes.costos };
    var st = partes.stock || {}, co = partes.costos || {};
    (partes.catalogo || []).forEach(function (p) { var x = Object.assign({}, p); x.s = p.t === "Servicio" ? null : (st[p.i] || 0); x.co = co[p.i] || 0; v.prod[p.i] = x; });
    (partes.clientes || []).forEach(function (c) { v.cli[c.i] = Object.assign({ s: 0, cu: 0 }, c); });
    (partes.proveedores || []).forEach(function (c) { v.prov[c.i] = Object.assign({ s: 0 }, c); });
    Object.keys(partes).forEach(function (k) {
      if (k.indexOf("dia:") === 0) { var d = copia(partes[k]); v.dias[k.slice(4)] = { movs: d.movs || [], caja: d.caja || null }; }
      if (k.indexOf("util:") === 0) Object.assign(v.util, partes[k]);
    });
    v.cierres = {}; (partes.cierres || []).forEach(function (c) { v.cierres[c.fecha] = c.base || 0; });
    Object.keys(v.dias).forEach(function (f) { var c = v.dias[f].caja; if (c && c.cierre) v.cierres[f] = c.cierre.base || 0; });
    (ops || []).forEach(function (o) { if (o.estado === "aplicada" && o.resultado && o.resultado.id) v.refs["@" + o.ref] = o.resultado.id; });
    (ops || []).forEach(function (o) {
      if (o.estado && o.estado !== "pendiente") return;
      var f = EFECTOS[o.tipo];
      if (!f) return;
      v.pend++;
      try { f(v, o.datos || {}, { ref: o.ref, id: o.id, f: M.horaLocal(o.hecho), q: o.quien || "", dia: M.diaDe(M.horaLocal(o.hecho)), enCola: !!o.enCola, bajada: !!o.bajada, mio: o.mio !== false }); }
      catch (e) { if (global.console) console.warn("efecto " + o.tipo, e); }
    });
    v.productos = Object.keys(v.prod).map(function (k) { return v.prod[k]; });
    v.clientes = Object.keys(v.cli).map(function (k) { return v.cli[k]; }).sort(porNombre);
    v.proveedores = Object.keys(v.prov).map(function (k) { return v.prov[k]; }).sort(porNombre);
    return v;
  };
  function porNombre(a, b) { return String(a.n).localeCompare(String(b.n)); }

  /** ISO con zona → "yyyy-MM-ddTHH:mm:ss" del reloj de aquí. */
  M.horaLocal = function (h) {
    var d = h instanceof Date ? h : new Date(h); if (isNaN(d)) d = new Date();
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  };

  /** El día (si el computador no lo ha subido se arma con la base del último cierre). */
  M.dia = function (v, f) {
    if (!v.dias[f]) v.dias[f] = { movs: [], caja: null };
    if (!v.dias[f].caja) v.dias[f].caja = cajaVacia(M.baseAyer(v, f));
    return v.dias[f];
  };
  M.baseAyer = function (v, f) {
    var k = Object.keys(v.cierres).filter(function (x) { return x < f; }).sort().pop();
    return k ? v.cierres[k] : 0;
  };
  function real(v, id) { return typeof id === "string" && id.charAt(0) === "@" && v.refs[id] ? v.refs[id] : id; }
  function de(mapa, v, id) { return mapa[real(v, id)] || null; }
  M.producto = function (v, id) { return de(v.prod, v, id); };
  M.cliente = function (v, id) { return de(v.cli, v, id); };
  M.proveedor = function (v, id) { return de(v.prov, v, id); };
  /** El movimiento de una venta/abono/compra…: por su letra y su Id del computador, o por "@ref" si va en camino. */
  M.mov = function (v, letra, id) {
    id = real(v, id); var k = typeof id === "string" && id.charAt(0) === "@" ? id : letra + id, r = null;
    Object.keys(v.dias).some(function (f) { return v.dias[f].movs.some(function (m) { if (m.k === k) { r = { m: m, dia: f }; return true; } return false; }); });
    return r;
  };
  function mover(v, dia, medio, col, monto) { var c = M.dia(v, dia).caja, a = c.med[medio]; if (a) a[col] = r2(a[col] + monto); }
  function cuenta(mapa, id, fila) { (mapa[id] = mapa[id] || []).unshift(fila); }
  function quitarCuenta(mapa, id, que, mid) { if (mapa[id]) mapa[id] = mapa[id].filter(function (x) { return !(x[1] === que && x[5] === mid); }); }
  function meter(v, x, m) { m.k = "@" + x.ref; m.id = "@" + x.ref; m.f = m.f || x.f; m.q = x.q; m.pend = x.ref; m.mio = x.mio; m.cola = x.enCola; m.bajada = x.bajada; M.dia(v, M.diaDe(m.f)).movs.unshift(m); return m; }

  function efectoVenta(v, m, dia, s) {     // s = 1 la venta, -1 anularla
    (m.pg || []).forEach(function (p) {
      if (p[0] === M.CREDITO) {
        var c = de(v.cli, v, m.cid); if (c) c.s = r2(c.s + s * p[1]);
        var cj = M.dia(v, dia).caja; cj.fiado = r2(cj.fiado + s * p[1]);
      } else mover(v, dia, p[0], 1, s * p[1]);
    });
    (m.ln || []).forEach(function (l) { var p = de(v.prod, v, l[0]); if (p && p.s != null) p.s = r3(p.s - s * l[2]); });
  }
  function anularVenta(v, id, motivo, ref) {
    var x = M.mov(v, "V", id); if (!x || x.m.an) return;
    efectoVenta(v, x.m, x.dia, -1);
    if (x.m.cr) quitarCuenta(v.cuentasC, real(v, x.m.cid), "venta", x.m.id);
    x.m.an = true; x.m.mo = motivo; x.m.pendAn = ref; delete v.util[x.m.k];
  }
  function anular(v, letra, id, motivo, ref, alReves) {
    var x = M.mov(v, letra, id); if (!x || x.m.an) return;
    alReves(x.m, x.dia); x.m.an = true; x.m.mo = motivo; x.m.pendAn = ref;
  }
  function salida(v, dia, m, campo, s) { if (m.me && m.me !== M.FUERA) { mover(v, dia, m.me, 4, s * m.to); var c = M.dia(v, dia).caja; c[campo] = r2(c[campo] + s * m.to); } }
  function efectoCompra(v, m, dia, s) {
    (m.ln || []).forEach(function (l) { var p = de(v.prod, v, l[0]); if (p && p.s != null) { if (s > 0 && l[3]) p.co = p.s > 0 && p.co ? r2((p.s * p.co + l[2] * l[3]) / (p.s + l[2])) : l[3]; p.s = r3(p.s + s * l[2]); } });
    if (m.fo === "Credito") { var pr = de(v.prov, v, m.pid); if (pr) pr.s = r2(pr.s + s * m.to); }
    else if (m.fo === "Caja") salida(v, dia, m, "compras", s);
  }

  var EFECTOS = {
    venta: function (v, d, x) {
      var orig = d.reemplaza ? M.mov(v, "V", d.reemplaza) : null, f = orig ? orig.m.f : x.f, c = d.cliente_id ? de(v.cli, v, d.cliente_id) : null;
      if (orig) anularVenta(v, d.reemplaza, "Corregida desde el celular", x.ref);
      var ln = (d.lineas || []).map(function (l) { var p = de(v.prod, v, l.producto_id) || {}; return [l.producto_id, p.d || l.nombre || "?", l.cantidad, l.precio, l.descuento || 0, p.t === "Servicio" ? 1 : 0]; });
      var pg = (d.pagos || []).map(function (p) { return [p.medio, p.monto]; }), to = M.total(d.lineas || []);
      var m = meter(v, x, { f: f, t: "venta", n: M.provisional(x.ref), cli: c ? c.n : "CONSUMIDOR FINAL", doc: c ? c.doc : "", cid: d.cliente_id || 0, pl: d.placa, to: to, m: d.mayorista, re: d.recibido, no: d.nota, pg: pg, ln: ln,
        cr: r2(pg.reduce(function (s, p) { return s + (p[0] === M.CREDITO ? p[1] : 0); }, 0)), corrige: orig ? orig.m.n : null });
      efectoVenta(v, m, M.diaDe(f), 1);
      if (m.cr) cuenta(v.cuentasC, real(v, d.cliente_id), [f, "venta", "⏳ " + m.n, m.cr, 0, m.id]);
      if (v.conCostos) v.util[m.k] = r2(to - ln.reduce(function (s, l) { var p = de(v.prod, v, l[0]); return s + (l[5] || !p ? 0 : r2(l[2] * (p.co || 0))); }, 0));
    },
    anular_venta: function (v, d, x) { anularVenta(v, d.venta_id, d.motivo, x.ref); },
    abono: function (v, d, x) {
      var c = de(v.cli, v, d.cliente_id), m = meter(v, x, { t: "abono", de: d.nota || "", cli: c ? c.n : "?", cid: d.cliente_id, me: d.medio, to: d.monto });
      mover(v, x.dia, d.medio, 2, d.monto);
      if (c) { c.s = r2(c.s - d.monto); c.ab = x.dia; }
      cuenta(v.cuentasC, real(v, d.cliente_id), [x.f, "abono", "⏳ " + d.medio + (d.nota ? " · " + d.nota : ""), 0, d.monto, m.id]);
    },
    anular_abono: function (v, d, x) {
      anular(v, "M", d.movimiento_id, d.motivo, x.ref, function (m, dia) {
        mover(v, dia, m.me, 2, -m.to); var c = de(v.cli, v, m.cid); if (c) c.s = r2(c.s + m.to);
        quitarCuenta(v.cuentasC, real(v, m.cid), "abono", m.id);
      });
    },
    caja: function (v, d, x) {
      var t = String(d.categoria || "").toLowerCase();
      meter(v, x, { t: t, de: d.concepto, me: d.medio, to: d.monto });
      if (t === "entrada") mover(v, x.dia, d.medio, 3, d.monto);
      else { mover(v, x.dia, d.medio, 4, d.monto); var c = M.dia(v, x.dia).caja, k = t === "retiro" ? "retiros" : "gastos"; c[k] = r2(c[k] + d.monto); }
    },
    anular_caja: function (v, d, x) {
      anular(v, "M", d.movimiento_id, d.motivo, x.ref, function (m, dia) {
        if (m.t === "entrada") mover(v, dia, m.me, 3, -m.to);
        else { mover(v, dia, m.me, 4, -m.to); var c = M.dia(v, dia).caja, k = m.t === "retiro" ? "retiros" : "gastos"; c[k] = r2(c[k] - m.to); }
      });
    },
    compra: function (v, d, x) {
      var p = de(v.prov, v, d.proveedor_id), ln = (d.lineas || []).map(function (l) { var q = de(v.prod, v, l.producto_id) || {}; return [l.producto_id, (q.c ? q.c + " · " : "") + (q.d || "?"), l.cantidad, l.costo]; });
      var to = r2(ln.reduce(function (s, l) { return s + r2(l[2] * l[3]); }, 0));
      var m = meter(v, x, { t: "compra", pr: p ? p.n : "?", pid: d.proveedor_id, fa: d.factura, fo: d.forma, me: d.forma === "Caja" ? d.medio : null, no: d.nota, to: to, ln: ln });
      efectoCompra(v, m, x.dia, 1);
      if (d.forma === "Credito") cuenta(v.cuentasP, real(v, d.proveedor_id), [x.f, "compra", "⏳ Compra" + (d.factura ? " · fact. " + d.factura : ""), to, 0, m.id]);
    },
    anular_compra: function (v, d, x) {
      anular(v, "C", d.compra_id, d.motivo, x.ref, function (m, dia) { efectoCompra(v, m, dia, -1); quitarCuenta(v.cuentasP, real(v, m.pid), "compra", m.id); });
    },
    pago: function (v, d, x) {
      var p = de(v.prov, v, d.proveedor_id), m = meter(v, x, { t: "pago", pr: p ? p.n : "?", pid: d.proveedor_id, me: d.medio, to: d.monto, no: d.nota });
      if (p) { p.s = r2(p.s - d.monto); p.up = x.dia; }
      salida(v, x.dia, m, "pagos", 1);
      cuenta(v.cuentasP, real(v, d.proveedor_id), [x.f, "pago", "⏳ " + (d.medio === M.FUERA ? "Por fuera de la caja" : d.medio), 0, d.monto, m.id]);
    },
    anular_pago: function (v, d, x) {
      anular(v, "P", d.pago_id, d.motivo, x.ref, function (m, dia) {
        var p = de(v.prov, v, m.pid); if (p) p.s = r2(p.s + m.to); salida(v, dia, m, "pagos", -1); quitarCuenta(v.cuentasP, real(v, m.pid), "pago", m.id);
      });
    },
    cliente: function (v, d, x) {
      var c = d.cliente_id ? de(v.cli, v, d.cliente_id) : null;
      if (!c) { c = { i: "@" + x.ref, s: 0, cu: 0, nuevo: true }; v.cli[c.i] = c; }
      if (d.nombre != null) c.n = String(d.nombre).trim().toUpperCase();
      if (d.documento != null) c.doc = d.documento; if (d.telefono != null) c.tel = d.telefono; if (d.direccion != null) c.dir = d.direccion;
      if (d.mayorista != null) c.m = !!d.mayorista; if (d.cupo != null) c.cu = d.cupo; c.pend = x.ref;
    },
    saldo: function (v, d, x) {
      var c = de(v.cli, v, d.cliente_id), dif = r2(d.nuevo - d.antes); if (!c) return;
      c.s = r2(c.s + dif); cuenta(v.cuentasC, real(v, d.cliente_id), [x.f, "ajuste", "⏳ " + (d.motivo || ""), dif > 0 ? dif : 0, dif < 0 ? -dif : 0, 0]);
    },
    proveedor: function (v, d, x) {
      var c = d.proveedor_id ? de(v.prov, v, d.proveedor_id) : null;
      if (!c) { c = { i: "@" + x.ref, s: 0, nuevo: true }; v.prov[c.i] = c; }
      if (d.nombre != null) c.n = String(d.nombre).trim().toUpperCase(); if (d.nit != null) c.nit = d.nit; if (d.telefono != null) c.tel = d.telefono; c.pend = x.ref;
    },
    producto: function (v, d, x) {
      var p = d.producto_id ? de(v.prod, v, d.producto_id) : null;
      if (!p) { p = { i: "@" + x.ref, t: d.tipo, c: d.codigo || "nuevo", s: d.tipo === "Servicio" ? null : (d.stock || 0), co: d.costo || 0, nuevo: true }; v.prod[p.i] = p; }
      var campos = { nombre: "n", marca: "ma", modelo: "mo", ancho: "an", perfil: "pe", rin: "r", indice: "ix", vehiculo: "ve", ancho_rin: "ar", barrenacion: "ba", acabado: "ac", categoria: "ca", detal: "p1", mayor: "p2", minimo: "mi" };
      Object.keys(campos).forEach(function (k) { if (d[k] != null) p[campos[k]] = d[k]; });
      p.d = M.describir(p); p.me = M.medida(p); p.pend = x.ref; delete p._tok;
    },
    conteo: function (v, d, x) { var p = de(v.prod, v, d.producto_id); if (p) { p.s = r3((p.s || 0) + d.contado - d.esperado); p.pend = x.ref; } },
    foto: function (v, d, x) { var p = de(v.prod, v, d.producto_id); if (p) { p.fotoPend = x.ref; } },
    cierre: function (v, d, x) {
      var c = M.dia(v, x.dia).caja, con = {}, esp = {}, dif = 0, ef = 0;
      Object.keys(d.billetes || {}).forEach(function (b) { ef += Number(b) * Number(d.billetes[b]); });
      M.MEDIOS.forEach(function (m) { esp[m] = M.esperado(c, m); con[m] = m === "Efectivo" ? ef : Number((d.contado || {})[m]) || 0; dif += con[m] - esp[m]; });
      c.cierre = { dif: r2(dif), ef: ef, base: d.base || 0, ent: r2(ef - (d.base || 0)), q: x.q, no: d.nota, h: x.f, bil: d.billetes || {}, con: con, esp: esp, pend: x.ref };
      v.cierres[x.dia] = d.base || 0;
      // la base del día siguiente (y de los que sigan hasta el próximo cierre) es la que se dejó aquí
      Object.keys(v.dias).filter(function (f) { return f > x.dia; }).forEach(function (f) {
        var cj = v.dias[f].caja, b = M.baseAyer(v, f); if (cj) { cj.base = b; cj.med.Efectivo[0] = b; }
      });
    }
  };
  M.EFECTOS = EFECTOS;

  M.esperado = function (caja, medio) { var a = caja.med[medio] || [0, 0, 0, 0, 0]; return r2(a[0] + a[1] + a[2] + a[3] - a[4]); };

  /** Lo que se ve arriba en Hoy. */
  M.resumen = function (v, f) {
    var d = v.dias[f] || { movs: [] }, r = { ventas: 0, contado: 0, credito: 0, n: 0, anuladas: 0, abonos: 0, salidas: 0, entradas: 0, utilidad: 0, unidades: 0, neto: 0, enCamino: 0 };
    d.movs.forEach(function (m) {
      if (m.pend || m.pendAn) r.enCamino++;
      if (m.an) { if (m.t === "venta") r.anuladas++; return; }
      if (m.t === "venta") {
        r.n++; r.ventas += m.to; r.credito += m.cr || 0; r.contado += m.to - (m.cr || 0); r.utilidad += v.util[m.k] || 0;
        (m.ln || []).forEach(function (l) { if (!l[5]) r.unidades += l[2]; });
      } else if (m.t === "abono") r.abonos += m.to;
      else if (m.t === "entrada") r.entradas += m.to;
      else if (m.t === "gasto" || m.t === "retiro" || ((m.t === "compra" || m.t === "pago") && m.me && m.me !== M.FUERA)) r.salidas += m.to;
    });
    ["ventas", "contado", "credito", "abonos", "salidas", "entradas", "utilidad"].forEach(function (k) { r[k] = r2(r[k]); });
    r.unidades = r3(r.unidades); r.neto = r2(r.contado + r.abonos + r.entradas - r.salidas);
    return r;
  };

  /** El estado de cuenta con el saldo de cada renglón, contado hacia atrás desde lo que debe hoy (lo más nuevo arriba). */
  M.estadoCuenta = function (filas, saldoHoy) {
    var s = r2(saldoHoy);
    var l = (filas || []).slice().sort(function (a, b) { return a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0; }).map(function (x) { var o = { f: x[0], t: x[1], de: x[2], cargo: x[3] || 0, abono: x[4] || 0, id: x[5], saldo: s }; s = r2(s - o.cargo + o.abono); return o; });
    if (Math.abs(s) >= 0.01) l.push({ f: "", t: "anterior", de: "Lo que ya venía", cargo: s > 0 ? s : 0, abono: s < 0 ? -s : 0, saldo: s });
    return l;
  };
  M.diasSin = function (c, hoy) { return c.s > 0 && c.ab ? Math.max(0, Math.round((new Date(hoy + "T12:00:00") - new Date(c.ab + "T12:00:00")) / 864e5)) : null; };

  global.Motor = M;
  if (typeof module !== "undefined" && module.exports) module.exports = M;
})(typeof window !== "undefined" ? window : globalThis);
