// Sección "Cartera" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// Lo mismo que 📒 Cartera del PC (VistaCartera): quién debe (con filtros), estado de cuenta con el saldo corrido, abonar
// (con recibo por WhatsApp), anular un abono, cupo, ajustar el saldo y cobrar por WhatsApp.
// Rutas (ApiLocal.Cartera.cs): /api/car/deudores, /api/car/cuenta, /api/car/anular-abono, /api/car/cupo, /api/car/saldo.
// El abono es /api/abono (el de siempre). En modo nube: items car_cuenta/<dueño> (NubeCel.Cartera.cs) + deudor/dueno.
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  var ICONO = { Efectivo: "💵", Tarjeta: "💳", Nequi: "📱", Daviplata: "📲", Transferencia: "🏦", Fiado: "📒" };

  // ===================== MODO NUBE (sin el PC) =====================
  if (G.MotorNube) G.MotorNube.extender(function (x) {
    var h = x.h, n0 = h.n0, err = h.err;

    function r2(v) { return Math.round(n0(v) * 100) / 100; }
    function plataConSigno(v) { if (typeof v === "number") return v; var t = String(v == null ? "" : v).trim(); return (/^-/.test(t) ? -1 : 1) * h.leerPlata(t); }
    function abierto(tc) { return !!tc && (tc.abierto === true || tc.abierto === "true"); }
    function hoyIso() { return h.diaDe(new Date()) + "T00:00:00"; }

    /** La cuenta del dueño (car_cuenta) para cambiarla; si no estaba (no debía), se arma de su item dueno. */
    function cuentaMut(st, duenoId) {
      var c = st.mut("car_cuenta", duenoId);
      if (c) { if (!c.movimientos) c.movimientos = []; return c; }
      var du = st.get("dueno", duenoId); if (!du) return null;
      return st.poner("car_cuenta", st.real(duenoId), { id: du.id, nombre: du.nombre, telefono: du.telefono || "", saldo: n0(du.saldo), cupo: n0(du.cupo),
        ultimoAbono: null, desde: null, movimientos: [] });
    }
    function deudorMut(st, duenoId) {
      var d = st.mut("deudor", duenoId);
      if (d) return d;
      var du = st.get("dueno", duenoId); if (!du) return null;
      return st.poner("deudor", st.real(duenoId), { id: du.id, nombre: du.nombre, telefono: du.telefono || "", debe: 0, banos: 0, turnos: 0, total: 0, dias: 0, cupo: n0(du.cupo) });
    }
    /** Como Deudor.DiasSinAbonar: desde el último abono o, si no hay, desde que empezó a deber. */
    function diasDe(c, porDefecto) {
      if (!c) return n0(porDefecto);
      var f = h.fecha(c.ultimoAbono || c.desde);
      if (!f) return 0;
      var a = new Date(); a.setHours(0, 0, 0, 0);
      var b = new Date(f.getFullYear(), f.getMonth(), f.getDate());
      return Math.round((a - b) / 86400000);
    }
    /** El mismo mensaje de ApiLocal.CarMensaje. */
    function mensaje(st, nombre, total, banos, turnos) {
      return "Hola " + String(nombre || "").split(" ")[0] + ", te saludamos de " + (st.config().negocio || "") + ". 🐾 Te recordamos que tienes un saldo pendiente de " + h.plata(total) +
        (banos > 0 ? " (incluye " + turnos + " baño(s) por pagar)" : "") + ". ¡Muchas gracias!";
    }
    /** Dónde está el abono (en la cuenta de qué dueño). */
    function buscarAbono(st, movId) {
      var r = null;
      if (!(movId > 0)) return null;
      st.todos("car_cuenta").some(function (c) {
        return (c.movimientos || []).some(function (m) { if (m.tipo === "Abono" && n0(m.movimientoId) === movId) { r = { c: c, m: m }; return true; } return false; });
      });
      return r;
    }

    x.LECTURAS["/api/car/deudores"] = function (st) {
      var l = st.todos("deudor").filter(function (d) { return n0(d.total) !== 0; }).sort(function (a, b) { return n0(b.total) - n0(a.total); }).map(function (d) {
        var c = st.get("car_cuenta", d.id);
        var debe = n0(d.debe), banos = n0(d.banos), turnos = n0(d.turnos), total = n0(d.total), cupo = n0(d.cupo);
        return { id: Number(d.id), nombre: d.nombre, telefono: d.telefono || "", debe: debe, banos: banos, turnos: turnos, total: total, dias: diasDe(c, d.dias), cupo: cupo,
          ultimoAbono: c ? c.ultimoAbono || null : null, desde: c ? c.desde || null : null, pasaCupo: cupo > 0 && debe > cupo,
          wa: h.numeroWa(d.telefono), mensaje: mensaje(st, d.nombre, total, banos, turnos) };
      });
      var s = function (k) { return l.reduce(function (a, d) { return a + d[k]; }, 0); };
      return { deudores: l, cantidad: l.length, total: s("total"), fiado: s("debe"), banos: s("banos") };
    };

    x.LECTURAS["/api/car/cuenta"] = function (st, d) {
      var du = st.get("dueno", n0(d.dueno));
      if (!du) throw err("Ese cliente no existe.");
      var c = st.get("car_cuenta", du.id), de = st.get("deudor", du.id);
      var l = h.clon(c ? c.movimientos || [] : []);
      l.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });   // estable, como OrderBy
      var explicado = r2(l.reduce(function (s, m) { return s + n0(m.cargo) - n0(m.abono); }, 0)), saldo = n0(du.saldo);
      if (r2(saldo) !== explicado)
        l.unshift({ fecha: l.length ? l[0].fecha : hoyIso(), tipo: "Saldo anterior", detalle: "Lo que venía debiendo", cargo: r2(saldo - explicado), abono: 0, ventaId: 0, movimientoId: 0 });
      var corrido = 0;
      var movs = l.map(function (m) {
        corrido = r2(corrido + n0(m.cargo) - n0(m.abono));
        var mov = n0(m.movimientoId);
        return { fecha: m.fecha, tipo: m.tipo, detalle: m.detalle, cargo: n0(m.cargo), abono: n0(m.abono), saldo: corrido, ventaId: n0(m.ventaId), movimientoId: mov,
          anulable: m.tipo === "Abono" && mov > 0 && abierto(st.get("turnocaja", m.turnoCaja)), enCamino: !!m.enCamino };
      }).reverse();
      var banos = de ? n0(de.banos) : 0, turnos = de ? n0(de.turnos) : 0;
      return { dueno: { id: Number(du.id), nombre: du.nombre, telefono: du.telefono || "", saldo: saldo, cupo: n0(du.cupo) }, banos: banos, turnos: turnos, total: saldo + banos,
        wa: h.numeroWa(du.telefono), mensaje: mensaje(st, du.nombre, saldo + banos, banos, turnos), movimientos: movs };
    };

    // ---- CarteraDatos.AnularAbono: vuelve a deber y la plata sale del turno de caja (que tiene que seguir abierto) ----
    x.EFECTOS["/api/car/anular-abono"] = function (st, d, c) {
      var motivo = String(d.motivo || "").trim();
      if (!motivo) throw err("Escribe por qué se anula.");
      var movId = n0(d.movimiento), a = buscarAbono(st, movId);
      if (!a) throw err("Ese abono no existe.");
      var tc = st.get("turnocaja", a.m.turnoCaja), tf = st.get("tr_fila", "ab-" + movId);
      var mc = tc ? (tc.movimientos || []).filter(function (m) { return n0(m.id) === movId; })[0] : null;
      // quien no es administrador: solo lo suyo o lo de su propio turno de caja (ApiLocal.ExigirAnular)
      h.exigirAnular(st, c && c.u, "Ese abono", { quien: mc && mc.quien, turno: a.m.turnoCaja, tr: "ab-" + movId });
      // ya anulado por otro lado (🧾 Transacciones o el PC): no se anula dos veces
      if ((tf && tf.anulada) || (tc && (tc.movimientos || []).some(function (m) { return n0(m.id) === movId && m.estado === "Anulado"; })))
        throw err("Ese abono ya está anulado.");
      if (!abierto(tc)) throw err("Esa plata es de un turno de caja que ya se cerró: no se puede devolver a la caja.");
      var monto = n0(a.m.abono), duenoId = a.c.id;
      var cm = st.mut("car_cuenta", duenoId);
      cm.movimientos = (cm.movimientos || []).filter(function (m) { return !(m.tipo === "Abono" && n0(m.movimientoId) === movId); });
      var dm = st.mut("dueno", duenoId), saldo = n0(cm.saldo) + monto;
      if (dm) { dm.saldo = n0(dm.saldo) + monto; saldo = dm.saldo; }
      cm.saldo = saldo;
      // el último abono pasa a ser el anterior que sigue activo (CarteraDatos lee MAX(fecha) de los abonos activos)
      var ult = (cm.movimientos || []).filter(function (m) { return m.tipo === "Abono" && m.fecha; }).map(function (m) { return String(m.fecha); }).sort().pop() || null;
      cm.ultimoAbono = ult;
      var de = deudorMut(st, duenoId);
      if (de) { de.debe = n0(de.debe) + monto; de.total = n0(de.debe) + n0(de.banos); if ("ultimoAbono" in de) de.ultimoAbono = ult; }
      var tm = st.mut("turnocaja", tc.id);
      if (tm && tm.resumen) {
        tm.resumen.abonos = n0(tm.resumen.abonos) - monto;
        var medio = a.m.medio || String(a.m.detalle || "").split(" · ")[0].split(" ")[1] || "Efectivo";
        if (tm.resumen.esperado) h.sumar(tm.resumen.esperado, medio, -monto);
      }
      ((tm && tm.movimientos) || []).forEach(function (m) { if (n0(m.id) === movId) { m.estado = "Anulado"; m.motivo = motivo; } });
      var dia = h.diaTexto(a.m.fecha), inf = dia ? st.mut("informe", dia) : null;
      if (inf) inf.abonos = n0(inf.abonos) - monto;
      if (tf) { var fm = st.mut("tr_fila", "ab-" + movId); fm.anulada = true; fm.estado = "Anulado"; fm.motivo = motivo; fm.puedeAnular = false; }   // y en 🧾 Transacciones
      return { saldo: saldo };
    };

    // ---- CarteraDatos.FijarCupo (0 = sin límite) ----
    x.EFECTOS["/api/car/cupo"] = function (st, d) {
      var du = st.get("dueno", n0(d.dueno));
      if (!du) throw err("Ese cliente no existe.");
      var cupo = h.leerPlata(d.cupo);
      st.mut("dueno", du.id).cupo = cupo;
      var de = st.mut("deudor", du.id); if (de) de.cupo = cupo;
      var cm = st.mut("car_cuenta", du.id); if (cm) cm.cupo = cupo;
      return { cupo: cupo };
    };

    // ---- CarteraDatos.AjustarSaldo (el estado de cuenta pone la diferencia como "Saldo anterior") ----
    x.EFECTOS["/api/car/saldo"] = function (st, d) {
      var motivo = String(d.motivo || "").trim();
      if (!motivo) throw err("Escribe el motivo (lo que ya debía, una corrección…).");
      var du = st.get("dueno", n0(d.dueno));
      if (!du) throw err("Ese cliente no existe.");
      // con saldoAntes (lo que la persona VIO), se aplica la DIFERENCIA (como el PC): si mientras tanto entró un abono u
      // otro fiado, no se pisa. Sin saldoAntes (un celular viejo), queda el saldo escrito.
      var nuevo = h.leerPlata(d.saldo);
      if (d.saldoAntes != null && d.saldoAntes !== "") nuevo = r2(n0(du.saldo) + nuevo - plataConSigno(d.saldoAntes));
      st.mut("dueno", du.id).saldo = nuevo;
      var de = deudorMut(st, du.id); if (de) { de.debe = nuevo; de.total = nuevo + n0(de.banos); }
      var cm = cuentaMut(st, du.id); if (cm) cm.saldo = nuevo;
      return { saldo: nuevo };
    };

    // ---- lo que hacen otras rutas del celular también va al estado de cuenta (abono, fiado, anular factura) ----
    var abonar = x.EFECTOS["/api/abono"];
    if (abonar) x.EFECTOS["/api/abono"] = function (st, d, c) {
      var r = abonar(st, d, c);
      var du = st.get("dueno", n0(d.dueno));
      var cm = du ? cuentaMut(st, du.id) : null;
      if (cm) {
        var medio = d.medio || "Efectivo", nota = String(d.nota || "").trim(), monto = h.leerPlata(d.monto);
        cm.movimientos.push({ fecha: h.iso(c.hecho), tipo: "Abono", detalle: (ICONO[medio] || "•") + " " + medio + " · Abono de " + du.nombre + (nota ? " · " + nota : ""),
          cargo: 0, abono: monto, ventaId: 0, movimientoId: 0, turnoCaja: 0, medio: medio, enCamino: true });
        cm.ultimoAbono = h.iso(c.hecho); cm.saldo = n0(du.saldo);
      }
      return r;
    };
    var cobrar = x.EFECTOS["/api/cobrar"];
    if (cobrar) x.EFECTOS["/api/cobrar"] = function (st, d, c) {
      var r = cobrar(st, d, c);
      if (r && n0(r.fiado) > 0) {
        var v = st.get("venta", r.id);
        var cm = v && v.duenoId ? cuentaMut(st, v.duenoId) : null;
        if (cm) {
          cm.movimientos.push({ fecha: v.fechaIso || h.iso(c.hecho), tipo: "Fiado", detalle: "Factura " + v.numero + " · " + (v.lineas || []).map(function (l) { return l.nombre; }).join(", "),
            cargo: n0(r.fiado), abono: 0, ventaId: Number(v.id), movimientoId: 0, turnoCaja: 0, enCamino: true });
          if (!cm.desde) cm.desde = v.fechaIso || h.iso(c.hecho);
          var du = st.get("dueno", v.duenoId); if (du) cm.saldo = n0(du.saldo);
        }
      }
      return r;
    };
    var anularVenta = x.EFECTOS["/api/venta/anular"];
    if (anularVenta) x.EFECTOS["/api/venta/anular"] = function (st, d, c) {
      var v = st.get("venta", n0(d.id));
      var r = anularVenta(st, d, c);
      if (v && n0(v.fiado) > 0 && v.duenoId) {
        var cm = st.mut("car_cuenta", v.duenoId);
        if (cm) {
          cm.movimientos = (cm.movimientos || []).filter(function (m) { return !(m.tipo === "Fiado" && Number(st.real(m.ventaId)) === Number(st.real(v.id))); });
          var du = st.get("dueno", v.duenoId); if (du) cm.saldo = n0(du.saldo);
        }
      }
      return r;
    };
  });

  // ===================== PANTALLAS =====================
  if (typeof document === "undefined" || typeof G.pantalla !== "function") return;

  var F = { filtro: "todos", orden: "dias", buscar: "" };   // de entrada: primero el que lleva más días sin abonar
  var FILTROS = [["todos", "Todos"], ["fiado", "📒 Fiado"], ["banos", "🛁 Baños sin pagar"], ["d15", "⏰ +15 días"], ["d30", "🔴 +30 días"], ["cupo", "⚠️ Pasados del cupo"], ["favor", "💚 A favor"]];
  var ORDENES = [["total", "Más debe"], ["dias", "Más días"], ["nombre", "A–Z"]];
  var ROJO = 'style="background:var(--rojo);color:#fff"';

  function sinTildes(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
  function dos(n) { return ("0" + n).slice(-2); }
  function ahoraIso() { var d = new Date(); return d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate()) + "T" + dos(d.getHours()) + ":" + dos(d.getMinutes()) + ":00"; }
  function fechaTexto(isoF) {
    var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(String(isoF || ""));
    if (!m) return "";
    var hh = +m[4], h12 = hh % 12 === 0 ? 12 : hh % 12;
    return m[3] + "/" + m[2] + "/" + m[1].slice(2) + " " + h12 + ":" + m[5] + (hh < 12 ? " a. m." : " p. m.");
  }
  function negocio() {
    var e = (S.yo && S.yo.empresa) || (G.MotorNube && G.MotorNube.empresa ? G.MotorNube.empresa() : null);
    return (e && e.negocio) || (S.yo && S.yo.negocio) || "MascotaFácil";
  }
  function copiar(texto, aviso) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(texto).then(function () { toast(aviso || "Mensaje copiado"); }, function () { prompt("Copia el mensaje:", texto); }); return; }
    } catch (e) {}
    prompt("Copia el mensaje:", texto);
  }
  /** WhatsApp: con su número abre el chat; sin número, deja escoger a quién (o lo copia). */
  function mandarWa(wa, texto) {
    if (wa) { G.open("https://wa.me/" + wa + "?text=" + encodeURIComponent(texto), "_blank"); return; }
    if (navigator.share) { navigator.share({ text: texto }).catch(function () {}); return; }
    copiar(texto, "No tiene un celular válido: el mensaje quedó copiado.");
  }

  function pasa(x, f) {
    if (f === "fiado") return x.debe > 0;
    if (f === "banos") return x.banos > 0;
    if (f === "d15") return x.total > 0 && x.dias > 15;
    if (f === "d30") return x.total > 0 && x.dias > 30;
    if (f === "cupo") return x.pasaCupo;
    if (f === "favor") return x.total < 0 || x.debe < 0;
    return true;
  }

  // ---------- QUIÉN DEBE ----------
  G.pantallaCartera = function () {
    pantalla("Cartera", "Quién debe y cuánto", '<div id="ct" class="card" style="margin-top:4px;text-align:center">Cargando…</div>' +
      '<input class="buscar" id="bq" type="search" autocomplete="off" placeholder="🔍 Buscar cliente o teléfono" value="' + esc(F.buscar) + '">' +
      '<div class="chips">' + FILTROS.map(function (f) { return '<button class="chip' + (F.filtro === f[0] ? " on" : "") + '" data-f="' + f[0] + '">' + f[1] + '</button>'; }).join("") + '</div>' +
      '<div class="chips" style="padding-top:4px">' + ORDENES.map(function (o) { return '<button class="chip' + (F.orden === o[0] ? " on" : "") + '" data-o="' + o[0] + '">↕ ' + o[1] + '</button>'; }).join("") + '</div>' +
      '<div id="cn" class="nota"></div><div id="lc" class="lista"><div class="vacio">Cargando…</div></div>', function () { G.pantallaCartera(); });
    api("/api/car/deudores", {}).then(function (r) {
      var ct = document.getElementById("ct"); if (!ct) return;
      ct.innerHTML = '<small class="gris">' + r.cantidad + ' cliente' + (r.cantidad === 1 ? ' debe' : 's deben') + '</small><div style="font-size:30px;font-weight:800;color:' + (r.total > 0 ? 'var(--rojo)' : 'var(--osc)') + '">' + plata(r.total) + '</div><small class="gris">fiado ' + plata(r.fiado) + ' · baños sin pagar ' + plata(r.banos) + '</small>';
      var pintar = function () {
        var b = sinTildes(F.buscar.trim()), dig = b.replace(/\D/g, "");
        var l = r.deudores.filter(function (x) {
          return pasa(x, F.filtro) && (!b || sinTildes(x.nombre).indexOf(b) >= 0 || (dig.length >= 3 && String(x.telefono || "").replace(/\D/g, "").indexOf(dig) >= 0));
        });
        l.sort(function (a, c) { return F.orden === "dias" ? c.dias - a.dias : F.orden === "nombre" ? (sinTildes(a.nombre) < sinTildes(c.nombre) ? -1 : 1) : c.total - a.total; });
        var suma = l.reduce(function (s, x) { return s + x.total; }, 0);
        document.getElementById("cn").innerHTML = l.length !== r.deudores.length ? '<span style="color:var(--osc)">' + l.length + ' en la lista · ' + plata(suma) + '</span>' : '';
        document.getElementById("lc").innerHTML = l.length ? l.map(function (x) {
          var det = [];
          if (x.debe > 0) det.push("fiado " + plata(x.debe)); else if (x.debe < 0) det.push("a favor " + plata(-x.debe));
          if (x.banos > 0) det.push(x.turnos + " baño(s) sin pagar " + plata(x.banos));
          var dias = x.total > 0 ? '<small class="' + (x.dias > 30 ? "rojo" : "") + '"' + (x.dias > 15 && x.dias <= 30 ? ' style="color:var(--ambar)"' : '') + '>' +
            (x.ultimoAbono ? (x.dias === 0 ? "abonó hoy" : x.dias === 1 ? "abonó ayer" : x.dias + " días sin abonar") :
             x.desde ? (x.dias === 0 ? "debe desde hoy, sin abonos" : x.dias + " días debiendo, sin abonos") : "sin abonos") + '</small>' : '';
          return '<button class="item" data-d="' + x.id + '"><div class="n"><b>' + esc(x.nombre) + '</b><small>' + esc(det.join(" · ")) + '</small>' + dias +
            (x.pasaCupo ? '<small class="rojo">⚠️ pasó el cupo de ' + plata(x.cupo) + '</small>' : '') + '</div><div class="v"' + (x.total < 0 ? ' style="color:var(--verde)"' : '') + '>' +
            (x.total < 0 ? "a favor " + plata(-x.total) : plata(x.total)) + '</div></button>';
        }).join("") : '<div class="vacio">' + (r.deudores.length ? "Nadie con ese filtro." : "Nadie debe. 🎉") + '</div>';
        todos(document, "[data-d]", function (bt) { bt.onclick = function () { pantallaCuenta(+bt.dataset.d); }; });
      };
      document.getElementById("bq").oninput = function () { F.buscar = this.value; pintar(); };
      todos(document, "[data-f]", function (bt) { bt.onclick = function () { F.filtro = bt.dataset.f; todos(document, "[data-f]", function (y) { y.classList.toggle("on", y === bt); }); pintar(); }; });
      todos(document, "[data-o]", function (bt) { bt.onclick = function () { F.orden = bt.dataset.o; todos(document, "[data-o]", function (y) { y.classList.toggle("on", y === bt); }); pintar(); }; });
      pintar();
    }, function (e) { var lc = document.getElementById("lc"); if (lc) lc.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; toast(e.message, true); });
  };

  // ---------- ESTADO DE CUENTA DE UN CLIENTE ----------
  function pantallaCuenta(id) {
    pantalla("Estado de cuenta", "Cargando…", '<div id="cc"><div class="vacio">Cargando…</div></div>', function () { G.pantallaCuentaCartera(id); });
    document.getElementById("atras").onclick = G.pantallaCartera;
    api("/api/car/cuenta", { dueno: id }).then(function (r) {
      var cc = document.getElementById("cc"); if (!cc) return;
      var du = r.dueno, h1 = document.querySelector("header h1");
      var sb = h1 && h1.querySelector(".sub"); if (sb) sb.textContent = du.nombre + " · " + (du.telefono || "sin teléfono");
      var lin = function (t, v, cls) { return '<div class="linea"><span>' + t + '</span><b' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</b></div>'; };
      var cupoTxt = du.cupo > 0 ? plata(du.cupo) + (du.saldo < du.cupo ? " · le quedan " + plata(du.cupo - du.saldo) : " · ⚠️ ya no se le puede fiar") : "Sin límite";
      cc.innerHTML = '<div class="ficha" style="padding:12px">' +
        lin(du.saldo < 0 ? "A favor" : "Fiado", plata(Math.abs(du.saldo)), du.saldo > 0 ? "rojo" : "") +
        (r.banos > 0 ? lin("Baños sin pagar (" + r.turnos + ")", plata(r.banos), "rojo") : "") +
        lin("<b>TOTAL</b>", '<span style="font-size:20px">' + plata(r.total) + '</span>') +
        lin("Cupo para fiar", cupoTxt, du.cupo > 0 && du.saldo >= du.cupo ? "rojo" : "") + '</div>' +
        '<h3 style="margin:12px 0 0;overflow-wrap:anywhere">👤 ' + esc(du.nombre) + '</h3>' +
        '<div class="acciones">' +
        (du.saldo > 0 ? '<button class="btn b-verde" id="cAb">💰 Abonar</button>' : '') +
        (r.banos > 0 ? '<button class="btn ' + (du.saldo > 0 ? 'b-neu' : 'b-verde') + '" id="cBa">💵 Cobrar los baños (' + r.turnos + ')</button>' : '') +
        (r.total > 0 && r.wa ? '<button class="btn b-neu" id="cWa">💬 Cobrar por WhatsApp</button>' : '') +
        '<div class="fila-b" style="margin-top:0"><button class="btn b-neu" id="cCu">🎚️ Cupo</button><button class="btn b-neu" id="cSa">✏️ Ajustar saldo</button></div></div>' +
        '<div class="titulo">MOVIMIENTOS (lo último arriba)</div>' +
        (r.movimientos.length ? r.movimientos.map(function (m, i) {
          var ico = m.tipo === "Fiado" ? "📒" : m.tipo === "Abono" ? "💰" : "📌";
          var valor = m.cargo > 0 ? '<span class="rojo">+' + plata(m.cargo) + '</span>' : m.abono > 0 ? '<span style="color:var(--verde)">-' + plata(m.abono) + '</span>' :
            m.cargo < 0 ? '<span style="color:var(--verde)">' + plata(m.cargo) + '</span>' : plata(0);
          var toca = (m.tipo === "Fiado" && m.ventaId) || m.tipo === "Abono";
          return '<div class="hist"' + (toca ? ' data-m="' + i + '" style="cursor:pointer"' : '') + '><div style="font-size:22px">' + ico + '</div><div class="n"><b>' + esc(m.tipo) +
            (m.enCamino ? ' <small class="gris">⏳ en camino</small>' : '') + (toca ? ' <small class="gris">›</small>' : '') + '</b><small style="display:block">' + esc(m.tipo === "Saldo anterior" ? fechaTexto(m.fecha).split(" ")[0] : fechaTexto(m.fecha)) + '</small><small style="display:block">' + esc(m.detalle) + '</small></div>' +
            '<div style="text-align:right"><div class="v">' + valor + '</div><small class="gris">saldo ' + plata(m.saldo) + '</small></div></div>';
        }).join("") : '<div class="vacio">Sin movimientos.</div>');
      var on = function (sel, f) { var b = document.getElementById(sel); if (b) b.onclick = f; };
      on("cAb", function () { hojaAbonar(r); });
      on("cBa", function () { pantallaVender({ dueno: du.id }); });
      on("cWa", function () { mandarWa(r.wa, r.mensaje); });
      on("cCu", function () { hojaCupo(r); });
      on("cSa", function () { hojaSaldo(r); });
      todos(document, "[data-m]", function (el) { el.onclick = function () { tocarMovimiento(r, r.movimientos[+el.dataset.m]); }; });
    }, function (e) { var cc = document.getElementById("cc"); if (cc) cc.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; toast(e.message, true); });
  }
  G.pantallaCuentaCartera = pantallaCuenta;

  function textoRecibo(nombre, m) {
    var medio = String(m.detalle || "").split(" · ")[0];
    return "🐾 " + negocio() + "\n*RECIBO DE ABONO*" + (m.movimientoId > 0 ? " No. " + m.movimientoId : "") + "\nCliente: " + nombre + "\nFecha: " + fechaTexto(m.fecha) +
      "\nDebía: " + plata(m.saldo + m.abono) + "\nAbonó (" + medio + "): " + plata(m.abono) + "\n" + (m.saldo <= 0 ? "*PAZ Y SALVO*" : "*Queda debiendo: " + plata(m.saldo) + "*") + "\n¡Muchas gracias!";
  }

  function tocarMovimiento(r, m) {
    if (!m) return;
    if (m.tipo === "Fiado") { if (m.ventaId) verTiquete(m.ventaId); return; }
    var v = hoja('<h2>💰 Abono ' + plata(m.abono) + '</h2><div class="linea"><span>Fecha</span><b>' + esc(fechaTexto(m.fecha)) + '</b></div>' +
      '<div class="linea"><span>Cómo</span><b>' + esc(String(m.detalle || "").split(" · ")[0]) + '</b></div><div class="linea"><span>Quedó debiendo</span><b>' + plata(m.saldo) + '</b></div>' +
      '<div class="acciones"><button class="btn b-neu" id="mRe">📤 Mandar el recibo por WhatsApp</button>' +
      (m.anulable ? '<label>¿POR QUÉ SE ANULA?</label><input id="mMo" placeholder="Ej.: se registró dos veces"><button class="btn" ' + ROJO + ' id="mAn">🚫 Anular este abono</button>'
        : '<div class="nota" style="color:var(--gris)">' + (m.enCamino ? "⏳ Este abono todavía no llega al computador: para anularlo espera a que llegue." : "Este abono ya no se puede anular: su plata es de un turno de caja que ya se cerró.") + '</div>') +
      '</div>');
    q(v, "#mRe").onclick = function () { mandarWa(r.wa, textoRecibo(r.dueno.nombre, m)); };
    var an = q(v, "#mAn");
    if (an) an.onclick = function () {
      var mot = q(v, "#mMo").value.trim();
      if (!mot) { toast("Escribe por qué se anula.", true); return; }
      if (!confirm("Vuelve a deber " + plata(m.abono) + " y la plata sale de la caja. ¿Anular el abono?")) return;
      api("/api/car/anular-abono", { movimiento: m.movimientoId, motivo: mot }).then(function (x) {
        v.remove(); vibrar(); toast("✔ Abono anulado · ahora debe " + plata(x.saldo)); pantallaCuenta(r.dueno.id);
      }, function (e) { toast(e.message, true); });
    };
  }

  function hojaAbonar(r) {
    var du = r.dueno;
    var v = hoja('<h2>💰 Abono de ' + esc(du.nombre) + '</h2><div class="linea"><span>Debe de fiado</span><b>' + plata(du.saldo) + '</b></div>' +
      '<div class="fila"><div><label>ABONA</label>' + campoPlata("mon", 0) + '</div><div><label>CÓMO</label><select id="med">' + MEDIOS_CAJA.map(function (m) { return '<option>' + m + '</option>'; }).join("") + '</select></div></div>' +
      '<button class="todo ancho" id="todo">💯 Todo lo fiado (' + plata(du.saldo) + ')</button><label>NOTA</label><input id="nota" placeholder="Opcional">' +
      '<div class="nota" id="queda"></div><button class="btn b-verde" id="ok" style="margin-top:12px">✅ Registrar abono</button>' +
      (r.banos > 0 ? '<div class="nota" style="color:var(--gris)">Los baños sin pagar (' + plata(r.banos) + ') se cobran en 💵 Cobrar.</div>' : ''));
    var mon = q(v, "#mon"), queda = q(v, "#queda");
    var ver = function (n) {
      queda.textContent = n > 0 ? (n > du.saldo ? "⚠️ Es más de lo que debe" : n === du.saldo ? "Queda a PAZ Y SALVO 🎉" : "Queda debiendo " + plata(du.saldo - n)) : "";
      queda.style.color = n > du.saldo ? "var(--rojo)" : "";
    };
    enlazarPlata(mon, ver);
    q(v, "#todo").onclick = function () { mon.value = plata(du.saldo); ver(du.saldo); };
    q(v, "#ok").onclick = function () {
      var monto = num(mon.value), medio = q(v, "#med").value, nota = q(v, "#nota").value;
      if (!monto) { toast("Escribe cuánto abona.", true); return; }
      api("/api/cajas", {}).then(function (c) {
        var t = turnoElegido(c); if (!t) throw new Error(c.abiertos.length ? "Escoge la caja en 💰 Caja" : "Primero abre la caja");
        return api("/api/abono", { turno: t, dueno: du.id, monto: String(monto), medio: medio, nota: nota });
      }).then(function (x) {
        v.remove(); vibrar();
        var m = { fecha: ahoraIso(), detalle: (ICONO[medio] || "•") + " " + medio, abono: monto, saldo: x.saldo, movimientoId: 0 };
        pantallaCuenta(du.id);
        var h2 = hoja('<h2>✔ Abono registrado</h2><div class="estado bien">' + (x.saldo <= 0 ? "PAZ Y SALVO 🎉" : "Queda debiendo " + plata(x.saldo)) + '</div>' +
          '<div class="acciones"><button class="btn b-neu" id="rRe">📤 Mandar el recibo por WhatsApp</button><button class="btn b-pri" id="rOk">Listo</button></div>');
        q(h2, "#rRe").onclick = function () { mandarWa(r.wa, textoRecibo(du.nombre, m)); };
        q(h2, "#rOk").onclick = function () { h2.remove(); };
      }, function (e) { toast(e.message, true); });
    };
  }

  function hojaCupo(r) {
    var du = r.dueno;
    var v = hoja('<h2>🎚️ Cupo de ' + esc(du.nombre) + '</h2><div class="nota" style="color:var(--gris)">¿Hasta cuánto se le puede fiar? Si ya debe eso, no se le fía más.</div>' +
      '<label>CUPO</label>' + campoPlata("cup", du.cupo, "$0 = sin límite") + '<button class="todo ancho" id="sin">♾️ Sin límite</button>' +
      '<button class="btn b-pri" id="ok" style="margin-top:12px">💾 Guardar cupo</button>');
    var cup = q(v, "#cup"); enlazarPlata(cup);
    q(v, "#sin").onclick = function () { cup.value = ""; };
    q(v, "#ok").onclick = function () {
      api("/api/car/cupo", { dueno: du.id, cupo: String(num(cup.value)) }).then(function (x) {
        v.remove(); vibrar(); toast(x.cupo > 0 ? "✔ Cupo " + plata(x.cupo) : "✔ Sin límite para fiar"); pantallaCuenta(du.id);
      }, function (e) { toast(e.message, true); });
    };
  }

  function hojaSaldo(r) {
    var du = r.dueno;
    var v = hoja('<h2>✏️ Saldo de ' + esc(du.nombre) + '</h2><div class="nota" style="color:var(--gris)">¿Cuánto debe en total el fiado? (lo que venía debiendo antes del sistema o una corrección). Queda en la auditoría.</div>' +
      '<label>DEBE EN TOTAL</label>' + campoPlata("sal", Math.max(0, du.saldo)) + '<label>MOTIVO</label><input id="mot" placeholder="Ej.: lo que debía en el cuaderno">' +
      '<div class="nota" id="dif"></div><button class="btn b-pri" id="ok" style="margin-top:12px">💾 Guardar saldo</button>');
    var sal = q(v, "#sal"), dif = q(v, "#dif");
    enlazarPlata(sal, function (n) { var d = n - du.saldo; dif.textContent = d ? (d > 0 ? "Sube " + plata(d) : "Baja " + plata(-d)) : ""; });
    q(v, "#ok").onclick = function () {
      if (!sal.value.trim() && du.saldo !== 0) { toast("Escribe cuánto debe ($0 si queda a paz y salvo).", true); return; }
      api("/api/car/saldo", { dueno: du.id, saldo: String(num(sal.value)), saldoAntes: String(du.saldo), motivo: q(v, "#mot").value }).then(function (x) {
        v.remove(); vibrar(); toast("✔ Ahora debe " + plata(x.saldo)); pantallaCuenta(du.id);
      }, function (e) { toast(e.message, true); });
    };
  }
})();
