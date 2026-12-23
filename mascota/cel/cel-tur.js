// Sección "Turnos" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// Lo mismo que 🛁 Baño y turnos del PC (VistaTurnos + DlgTurno): el tablero de cualquier día y la semana, dar turno sin cita
// o agendar una cita (día, hora, quién la atiende, servicios con su precio por tamaño o especial, nota), corregir un turno,
// reprogramar una cita (también una que "no vino" o se canceló), cancelar con motivo, "no vino", deshacer un paso,
// entregar cobrando o dejando el baño por cobrar, y recordar por WhatsApp las citas de mañana.
// Rutas: /api/tur/dia, /api/tur/semana, /api/tur/opciones, /api/tur/recordatorios (lecturas) y /api/tur/nuevo,
// /api/tur/editar, /api/tur/reprogramar, /api/tur/cancelar, /api/tur/novino, /api/tur/paso, /api/tur/devolver
// (escrituras = ops del celular sin el PC). Responden igual por el WiFi (ApiLocal.Turnos.cs) y en la nube (abajo,
// MotorNube.extender) con los items "turno" de siempre y tur_turno (los días de más atrás y de más adelante, NubeCel.Turnos.cs).
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

  // ===================== MOTOR DE LA NUBE =====================
  if (G.MotorNube && G.MotorNube.extender) G.MotorNube.extender(function (x) {
    var h = x.h, n0 = h.n0, err = h.err, fecha = h.fecha, diaDe = h.diaDe, diaTexto = h.diaTexto, iso = h.iso, plata = h.plata;
    var ABIERTOS_ANTES = ["EnEspera", "Banando", "Lista"];

    function siTxt(v) { return v === true || v === 1 || v === "1" || v === "True" || v === "true"; }
    function tTotal(t) { return typeof t.total === "number" ? t.total : h.leerPlata(t.total); }
    function conCitaDe(t) { return t.conCita != null ? siTxt(t.conCita) : !(t.llegoA && t.llegoA === t.fecha); }
    function diaValido(s) { s = String(s || "").trim().slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) && fecha(s) ? s : null; }
    function masDias(dia, n) { var f = fecha(dia); f.setDate(f.getDate() + n); return diaDe(f); }
    /** Como ApiLocal.TurTitulo. */
    function titulo(dia, ahora) {
      var hoy = diaDe(ahora);
      if (dia === hoy) return "Hoy";
      if (dia === masDias(hoy, 1)) return "Mañana";
      if (dia === masDias(hoy, -1)) return "Ayer";
      var f = fecha(dia);
      return DIAS[f.getDay()] + " " + h.ddMM(f);
    }

    /** Todos los turnos que se conocen: los de siempre ("turno") y los de más días (tur_turno). Si está en los dos, manda "turno". */
    function todosT(st) {
      var vistos = {}, l = [];
      st.todos("turno").forEach(function (t) { vistos[String(t.id)] = 1; l.push(t); });
      st.todos("tur_turno").forEach(function (t) { if (!vistos[String(st.real(t.id))] && !vistos[String(t.id)]) l.push(t); });
      return l;
    }
    function getT(st, id) { return st.get("turno", id) || st.get("tur_turno", id); }
    /** El turno para cambiarlo: si es de tur_turno pasa a "turno" (así lo ven también el cobro, la ficha y los pasos de siempre). */
    function mutT(st, id) {
      if (st.get("turno", id)) return st.mut("turno", id);
      var t = st.get("tur_turno", id);
      return t ? st.poner("turno", String(t.id), h.clon(t)) : null;
    }
    function obtener(st, d) { var t = getT(st, n0(d.id)); if (!t) throw err("Ese turno no existe."); return t; }
    function ordenar(l) {
      return l.sort(function (a, b) { var p = String(iso(fecha(a.fecha))).localeCompare(String(iso(fecha(b.fecha)))); return p || (Number(a.id) - Number(b.id)); });
    }

    /** El turno del tablero tal como lo arma el motor (/api/turnos), para un turno suelto de cualquier día. */
    function baseJson(st, t) {
      var vista = Object.create(st);
      vista.todos = function (tipo) { return tipo === "turno" ? [t] : st.todos(tipo); };
      var r = x.LECTURAS["/api/turnos"](vista, { dia: diaTexto(t.fecha) });
      return r.turnos.filter(function (y) { return Number(y.id) === Number(t.id); })[0] || r.turnos[0];
    }
    /** Como ApiLocal.TurJson: el del tablero + lo que hace falta para corregirlo y qué se le puede hacer. */
    function turJson(st, t, ahora) {
      var j = baseJson(st, t), e = t.estado, f = fecha(t.fecha) || ahora, cita = conCitaDe(t), abierto = h.esAbierto(e), venta = n0(t.ventaId);
      j.conCita = cita;
      j.fecha = iso(f); j.dia = diaDe(f); j.hora = h.hhmm(f);
      j.encargadoId = n0(t.encargadoId); j.encargado = t.encargado || "";
      j.motivo = t.motivo || ""; j.ventaId = venta; j.porCobrar = siTxt(t.porCobrar); j.pagado = t.pago === "Pagado";
      j.duenoId = n0(t.duenoId);
      j.puede = {
        editar: abierto && venta === 0,
        cancelar: abierto && e !== "Lista" && venta === 0,
        novino: e === "Agendado" && diaDe(f) <= diaDe(ahora),
        devolver: e === "Banando" || e === "Lista" || e === "Entregada" || e === "Cancelada" || e === "NoVino" || (e === "EnEspera" && cita),
        reprogramar: cita && venta === 0 && (e === "Agendado" || e === "NoVino" || e === "Cancelada"),
        cobrar: venta === 0 && (abierto || j.porCobrar) && tTotal(t) > 0
      };
      return j;
    }

    // ---- servicios y precios (los mismos de DlgTurno) ----
    function precioTam(s, tam) { return tam === "Pequeño" ? n0(s.p) : tam === "Grande" ? n0(s.g) : tam === "Gigante" ? n0(s.xg) : n0(s.m); }
    /** Los servicios activos en el orden del PC (el de la lista de servicios si cel-adm la tiene; si no, por nombre). */
    function servicios(st) {
      var orden = function (s) { var a = st.get("adm_servicio", s.id); return a && a.orden != null ? n0(a.orden) : 0; };
      return st.todos("servicio").slice().sort(function (a, b) { return (orden(a) - orden(b)) || String(a.nombre).localeCompare(String(b.nombre), "es"); });
    }
    function especialesDe(m) {
      var e = {};
      (m && m.precios || []).forEach(function (p) { if (p.especial === true || p.especial === "true") e[String(p.id)] = n0(p.precio); });
      return e;
    }
    function tamanos(st) { return st.config().tamanos || ["Pequeño", "Mediano", "Grande", "Gigante"]; }
    function tamanoDe(st, d, m) { var t = String(d.tamano || ""); return t && tamanos(st).indexOf(t) >= 0 ? t : (m.tamano || ""); }
    /** Como ApiLocal.TurServicios. */
    function leerServicios(st, d, m, tam, editar) {
      var todos = {}; st.todos("servicio").forEach(function (s) { todos[String(s.id)] = s; });
      var esp = especialesDe(m), marcar = siTxt(d.especiales), lista = [];
      (d.servicios || []).forEach(function (s) {
        var id = n0(s.id), precio = h.leerPlata(s.precio), sv = todos[String(id)];
        if (!sv) {
          var ya = editar ? (editar.serviciosLista || []).filter(function (y) { return n0(y.id) === id && (id !== 0 || y.nombre === s.nombre); })[0] : null;
          if (!ya) throw err("Ese servicio ya no existe: vuelve a abrir el turno.");
          lista.push({ id: n0(ya.id), nombre: ya.nombre, precio: precio, especial: !!ya.especial && precio === n0(ya.precio) });
          return;
        }
        var tiene = esp[String(id)] != null, sugerido = tiene ? esp[String(id)] : precioTam(sv, tam);
        lista.push({ id: Number(sv.id), nombre: sv.nombre, precio: precio, especial: marcar ? precio !== precioTam(sv, tam) : (tiene && precio === sugerido) });
      });
      if (!lista.length) throw err("Escoge al menos un servicio.");
      var vistos = {};
      lista.forEach(function (s) { if (s.id > 0) { if (vistos[s.id]) throw err("Hay un servicio dos veces."); vistos[s.id] = 1; } });
      lista.forEach(function (s) { if (s.precio < 0) throw err("El precio de " + s.nombre + " no puede ser negativo."); });
      return lista;
    }
    /** Como ApiLocal.TurFechaHora. */
    function fechaHora(d) {
      var dia = diaValido(d.fecha), txt = String(d.hora == null ? "" : d.hora).trim().replace(".", ":");
      var hm = /^(\d{1,2})(?::(\d{1,2}))?/.exec(txt);
      if (!dia || !hm || +hm[1] > 23 || +(hm[2] || 0) > 59) throw err("Escoge el día y la hora de la cita.");
      var f = fecha(dia);
      return new Date(f.getFullYear(), f.getMonth(), f.getDate(), +hm[1], +(hm[2] || 0));
    }
    function encargadoDe(st, d) {
      var id = n0(d.encargado);
      if (id <= 0) return { id: 0, nombre: "" };
      var u = st.get("usuario", id);
      if (!u || u.activo === false || u.activo === "false") throw err("Esa persona ya no está activa: escoge otra.");
      return { id: Number(u.id), nombre: u.nombre };
    }
    function otroEseDia(st, t, dia) {
      var otro = todosT(st).filter(function (y) { return Number(y.mascotaId) === Number(t.mascotaId) && Number(y.id) !== Number(t.id) && h.esAbierto(y.estado) && diaTexto(y.fecha) === dia; })[0];
      if (otro) throw err(t.mascota + " ya tiene un turno ese día (turno #" + otro.id + "). Corrígelo en vez de mover este.");
    }
    /** El tamaño escogido y los precios especiales quedan en la mascota (como GuardarMascota + GuardarEspeciales del PC). */
    function guardarEnMascota(st, m, tam, lista, conEspeciales) {
      var cambiaTam = tam && tam !== (m.tamano || "") && tamanos(st).indexOf(tam) >= 0;
      if (!cambiaTam && !conEspeciales) return m;
      var mm = st.mut("mascota", m.id);
      if (cambiaTam) { mm.tamano = tam; if (mm.ficha) mm.ficha.tamano = tam; }
      var esp = especialesDe(mm), porId = {};
      servicios(st).forEach(function (s) { porId[String(s.id)] = s; });
      if (conEspeciales) lista.forEach(function (s) {
        var sv = porId[String(s.id)]; if (!sv) return;
        if (s.precio === precioTam(sv, mm.tamano)) delete esp[String(s.id)]; else esp[String(s.id)] = s.precio;
      });
      mm.precios = servicios(st).map(function (s) {
        var e = esp[String(s.id)] != null;
        return { id: Number(s.id), nombre: s.nombre, precio: e ? esp[String(s.id)] : precioTam(s, mm.tamano), especial: e };
      });
      return mm;
    }
    function ponerServicios(t, lista, m) {
      t.serviciosLista = lista;
      t.servicios = lista.map(function (s) { return s.nombre; }).join(" + ");
      t.total = lista.reduce(function (a, s) { return a + s.precio; }, 0);
      t.lineas = lista.map(function (s) { return { tipo: "Servicio", nombre: s.nombre + " · " + (m ? m.nombre : t.mascota), cantidad: 1, precio: s.precio, servicioId: s.id || null, mascotaId: t.mascotaId }; });
      t.waLista = null; t.waCita = null;   // el mensaje lleva los servicios, el total y la hora: que se vuelva a armar
    }

    // ---- lecturas ----
    x.LECTURAS["/api/tur/dia"] = function (st, d) {
      var ahora = new Date(), hoy = diaDe(ahora), dia = diaValido(d.dia) || hoy;
      var l = ordenar(todosT(st).filter(function (t) {
        var td = diaTexto(t.fecha);
        return td === dia || (dia === hoy && td < dia && ABIERTOS_ANTES.indexOf(t.estado) >= 0);
      }));
      var ent = l.filter(function (t) { return t.estado === "Entregada"; });
      return {
        dia: dia, hoy: dia === hoy, titulo: titulo(dia, ahora),
        resumen: l.filter(function (t) { return t.estado !== "Cancelada" && t.estado !== "NoVino"; }).length + " turnos · " + ent.length + " entregados por " + plata(ent.reduce(function (s, t) { return s + tTotal(t); }, 0)),
        turnos: l.map(function (t) { return turJson(st, t, ahora); })
      };
    };
    x.LECTURAS["/api/tur/semana"] = function (st, d) {
      var ahora = new Date(), hoy = diaDe(ahora), desde = diaValido(d.desde) || hoy, todos = todosT(st), dias = [];
      for (var i = 0; i < 7; i++) {
        var dia = masDias(desde, i);
        var l = ordenar(todos.filter(function (t) { return diaTexto(t.fecha) === dia; }));
        var act = l.filter(function (t) { return t.estado !== "Cancelada" && t.estado !== "NoVino"; });
        dias.push({
          dia: dia, titulo: titulo(dia, ahora), hoy: dia === hoy, turnos: act.length, citas: l.filter(function (t) { return t.estado === "Agendado"; }).length,
          total: plata(act.reduce(function (s, t) { return s + tTotal(t); }, 0)),
          lista: l.map(function (t) {
            return { id: t.id, hora: h.hhmm(fecha(t.fecha)), mascota: t.mascota, especie: t.especie, dueno: t.dueno, estado: t.estado, nombreEstado: h.nombreEstado(t.estado),
              servicios: t.servicios || "", total: plata(tTotal(t)), conCita: conCitaDe(t) };
          })
        });
      }
      return { desde: desde, dias: dias };
    };
    x.LECTURAS["/api/tur/opciones"] = function (st, d) {
      var ahora = new Date(), t = null;
      if (n0(d.turno)) { t = getT(st, n0(d.turno)); if (!t) throw err("Ese turno no existe."); }
      var m = st.get("mascota", t ? t.mascotaId : n0(d.mascota));
      if (!m) throw err("Esa mascota no existe.");
      var esp = especialesDe(m), lista = servicios(st).map(function (s) {
        var e = esp[String(s.id)] != null;
        return { id: Number(s.id), nombre: s.nombre, p: n0(s.p), m: n0(s.m), g: n0(s.g), xg: n0(s.xg), especial: e, precioEspecial: e ? esp[String(s.id)] : 0 };
      });
      if (t) (t.serviciosLista || []).forEach(function (s) {
        if (!lista.some(function (y) { return y.id === n0(s.id); }))
          lista.push({ id: n0(s.id), nombre: s.nombre, p: n0(s.precio), m: n0(s.precio), g: n0(s.precio), xg: n0(s.precio), especial: false, precioEspecial: 0 });
      });
      var enc = st.todos("usuario").filter(function (u) { return u.activo !== false && u.activo !== "false"; })
        .sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), "es"); }).map(function (u) { return { id: Number(u.id), nombre: u.nombre }; });
      // media hora después de ahora, redondeado a la media hora, entre las 7 y las 19 (ApiLocal.TurHoraSugerida)
      var hs = new Date(ahora.getTime() + 30 * 60000), r = new Date(hs.getFullYear(), hs.getMonth(), hs.getDate(), hs.getHours(), hs.getMinutes() < 30 ? 30 : 60);
      if (diaDe(r) > diaDe(ahora) || r.getHours() > 19) r = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 19, 0);
      if (r.getHours() < 7) r.setHours(7, 0);
      return {
        mascota: { id: m.id, nombre: m.nombre, especie: m.especie, tamano: m.tamano || "", alerta: m.alerta || "", dueno: m.dueno || "", desc: m.desc || "", foto: m.foto || 0 },
        tamanos: tamanos(st), servicios: lista, encargados: enc,
        turno: t ? turJson(st, t, ahora) : null,
        turnoServicios: t ? (t.serviciosLista || []).map(function (s) { return { id: n0(s.id), nombre: s.nombre, precio: n0(s.precio) }; }) : null,
        hoy: diaDe(ahora), horaSugerida: h.hhmm(r)
      };
    };
    x.LECTURAS["/api/tur/recordatorios"] = function (st, d) {
      var ahora = new Date(), man = masDias(diaDe(ahora), 1), dia = diaValido(d.dia) || man;
      var l = ordenar(todosT(st).filter(function (t) { return t.estado === "Agendado" && diaTexto(t.fecha) === dia; }));
      return {
        dia: dia, titulo: titulo(dia, ahora), manana: dia === man,
        citas: l.map(function (t) {
          var j = baseJson(st, t), wa = j.whatsapp || null, msg = "";
          if (wa) { var k = wa.indexOf("?text="); try { msg = k >= 0 ? decodeURIComponent(wa.slice(k + 6)) : ""; } catch (e) { msg = ""; } }
          return { id: t.id, hora: h.hhmm(fecha(t.fecha)), mascota: t.mascota, especie: t.especie, dueno: t.dueno, telefono: t.telefono || "", servicios: t.servicios || "",
            foto: j.foto, whatsapp: wa, mensaje: msg };
        })
      };
    };

    // ---- escrituras (ops) ----
    x.NUEVOS["/api/tur/nuevo"] = ["turno"];
    x.EFECTOS["/api/tur/nuevo"] = function (st, d, c) {
      var m = st.get("mascota", n0(d.mascota));
      if (!m || m.activo === false || m.activo === "false") throw err("Esa mascota no existe o está inactiva.");
      var tam = tamanoDe(st, d, m), cita = siTxt(d.cita), lista = leerServicios(st, d, m, tam, null), f = c.hecho;
      if (cita) {
        f = fechaHora(d);
        if (f < new Date(c.hecho.getTime() - 30 * 60000)) throw err("Esa hora ya pasó. Si la mascota ya está aquí, escoge \"Llegó ahora\".");
      }
      var enc = encargadoDe(st, d);
      if (cita && diaDe(f) < diaDe(c.hecho)) throw err("La cita no puede quedar en un día que ya pasó.");
      var dia = diaDe(f);
      var otro = todosT(st).filter(function (y) { return Number(y.mascotaId) === Number(m.id) && h.esAbierto(y.estado) && diaTexto(y.fecha) === dia; })[0];
      if (otro) throw err(m.nombre + " ya tiene un turno ese día (turno #" + otro.id + "). Corrígelo en vez de crear otro.");
      m = guardarEnMascota(st, m, tam, lista, siTxt(d.especiales));
      var id = d._nuevo && d._nuevo.turno ? d._nuevo.turno : h.idNuevo();
      var du = st.get("dueno", m.duenoId);
      var t = st.poner("turno", id, {
        id: id, estado: cita ? "Agendado" : "EnEspera", nombreEstado: h.nombreEstado(cita ? "Agendado" : "EnEspera"), mascotaId: m.id, mascota: m.nombre, especie: m.especie,
        raza: m.raza || "", tamano: m.tamano || "", dueno: m.dueno, duenoId: m.duenoId, telefono: (du && du.telefono) || m.tel || "", alerta: m.alerta || "", foto: m.foto || 0,
        nota: String(d.nota || "").trim(), ventaId: 0, pago: null, porCobrar: false, conCita: cita, fecha: iso(f), llegoA: cita ? null : iso(c.hecho), inicioA: null,
        listaA: null, entregadaA: null, avisadoA: null, encargadoId: enc.id, encargado: enc.nombre, motivo: "", abierto: true
      });
      ponerServicios(t, lista, m);
      return turJson(st, t, new Date());
    };
    x.EFECTOS["/api/tur/editar"] = function (st, d, c) {
      var t = obtener(st, d), m = st.get("mascota", t.mascotaId);
      if (!m) throw err("Esa mascota no existe.");
      if (!h.esAbierto(t.estado)) throw err("El turno ya está " + h.nombreEstado(t.estado).toLowerCase() + ": no se corrige." + (t.estado === "Entregada" ? " Devuélvelo a \"lista\" si hay que cambiar algo." : ""));
      if (n0(t.ventaId) > 0) throw err("Ese turno ya se cobró (venta #" + t.ventaId + "): para cambiar precios o servicios anula primero la factura.");
      var tam = tamanoDe(st, d, m), lista = leerServicios(st, d, m, tam, t), f = fecha(t.fecha);
      if (conCitaDe(t) && t.estado === "Agendado" && String(d.fecha || "") !== "") {
        f = fechaHora(d);
        if (diaDe(f) < diaDe(c.hecho)) throw err("La cita no puede quedar en un día que ya pasó.");
        if (diaDe(f) !== diaTexto(t.fecha)) otroEseDia(st, t, diaDe(f));
      }
      var enc = encargadoDe(st, d);
      m = guardarEnMascota(st, m, tam, lista, siTxt(d.especiales));
      t = mutT(st, t.id);
      t.fecha = iso(f); t.encargadoId = enc.id; t.encargado = enc.nombre; t.nota = String(d.nota || "").trim(); t.tamano = m.tamano || "";
      ponerServicios(t, lista, m);
      return turJson(st, t, new Date());
    };
    x.EFECTOS["/api/tur/reprogramar"] = function (st, d, c) {
      var t = obtener(st, d);
      if (!conCitaDe(t)) throw err("Este turno llegó sin cita: no se reprograma.");
      if (n0(t.ventaId) > 0) throw err("Ese turno ya se cobró (venta #" + t.ventaId + "): anula primero la factura en 🧾 Ventas.");
      if (["Agendado", "NoVino", "Cancelada"].indexOf(t.estado) < 0) throw err("La mascota ya llegó (" + h.nombreEstado(t.estado).toLowerCase() + "): ya no se reprograma.");
      var f = fechaHora(d);
      if (diaDe(f) < diaDe(c.hecho)) throw err("La cita no puede quedar en un día que ya pasó.");
      if (f < new Date(c.hecho.getTime() - 30 * 60000)) throw err("Esa hora ya pasó: escoge una más tarde.");
      otroEseDia(st, t, diaDe(f));
      t = mutT(st, t.id);
      if (t.estado !== "Agendado") { t.estado = "Agendado"; t.nombreEstado = h.nombreEstado("Agendado"); t.abierto = true; t.llegoA = null; t.motivo = ""; }
      t.fecha = iso(f); t.waCita = null; t.waLista = null;
      return turJson(st, t, new Date());
    };
    x.EFECTOS["/api/tur/cancelar"] = function (st, d, c) {
      var t = obtener(st, d), motivo = String(d.motivo || "").trim();
      if (!motivo) throw err("Escribe por qué se cancela.");
      if (!h.esAbierto(t.estado)) throw err("El turno ya está " + h.nombreEstado(t.estado).toLowerCase() + ".");
      if (t.estado === "Lista") throw err("La mascota ya está lista: entrégala o devuélvela al paso de antes.");
      if (n0(t.ventaId) > 0) throw err("Ese turno ya se cobró (venta #" + t.ventaId + "): anula primero la factura en 🧾 Ventas.");
      t = mutT(st, t.id);
      t.estado = "Cancelada"; t.nombreEstado = h.nombreEstado("Cancelada"); t.abierto = false; t.motivo = motivo;
      return turJson(st, t, new Date());
    };
    x.EFECTOS["/api/tur/novino"] = function (st, d, c) {
      var t = obtener(st, d);
      if (t.estado !== "Agendado") throw err("Solo una cita que no ha llegado puede quedar como \"No vino\".");
      if (diaTexto(t.fecha) > diaDe(c.hecho)) throw err("La cita todavía no ha llegado: si no viene, cancélala.");
      t = mutT(st, t.id);
      t.estado = "NoVino"; t.nombreEstado = h.nombreEstado("NoVino"); t.abierto = false; t.motivo = "";
      return turJson(st, t, new Date());
    };
    x.EFECTOS["/api/tur/paso"] = function (st, d, c) {
      var t = obtener(st, d);
      if (t.estado !== d.estado) throw err("Alguien ya movió este turno: ahora está \"" + h.nombreEstado(t.estado).toLowerCase() + "\".");
      mutT(st, t.id);
      x.EFECTOS["/api/turno/paso"](st, { id: t.id, estado: d.estado }, c);
      return turJson(st, st.get("turno", t.id), new Date());
    };
    x.EFECTOS["/api/tur/devolver"] = function (st, d, c) {
      var t = obtener(st, d);
      mutT(st, t.id);
      x.EFECTOS["/api/turno/devolver"](st, { id: t.id }, c);
      return turJson(st, st.get("turno", t.id), new Date());
    };
  });

  // ===================== PANTALLAS =====================
  if (!G.document || typeof G.api !== "function" || !G.S) return;
  var S = G.S;
  var COL = [["Agendado", "📅 Con cita", "#2563eb"], ["EnEspera", "⏳ En espera", "#d97706"], ["Banando", "🛁 Bañándose", "#7c3aed"],
             ["Lista", "✅ Listas para recoger", "#16a34a"], ["Entregada", "🏠 Entregadas", "#64748b"]];
  var COLOR_CERRADO = { Entregada: "#64748b", Cancelada: "#dc2626", NoVino: "#94a3b8" };
  var MOTIVOS = ["El dueño avisó que no viene", "Cambió de día", "Se enfermó", "Se registró por error"];
  var reloj = null;
  function api(r, d) { return G.api(r, d); }
  function esc(s) { return G.esc(s); }
  function hoyISO(n) { return G.hoyISO(n); }
  function sumarDias(dia, n) { var f = new Date(dia + "T12:00"); f.setDate(f.getDate() + n); return f.getFullYear() + "-" + ("0" + (f.getMonth() + 1)).slice(-2) + "-" + ("0" + f.getDate()).slice(-2); }
  function foto(t) { var u = G.imgSrc(t.foto, 120); return u ? '<img src="' + esc(u) + '" style="width:54px;height:54px;border-radius:10px;object-fit:cover;flex:none">' : '<div style="font-size:34px;flex:none">' + G.emoji(t.especie) + '</div>'; }
  function colorDe(e) { if (COLOR_CERRADO[e]) return COLOR_CERRADO[e]; var c = COL.filter(function (x) { return x[0] === e; })[0]; return c ? c[2] : "#64748b"; }
  function diaBonito(dia) {
    if (!dia) return "";
    if (dia === hoyISO(0)) return "hoy"; if (dia === hoyISO(1)) return "mañana"; if (dia === hoyISO(-1)) return "ayer";
    var f = new Date(dia + "T12:00"); return DIAS[f.getDay()] + " " + ("0" + f.getDate()).slice(-2) + "/" + ("0" + (f.getMonth() + 1)).slice(-2);
  }
  function horas(sel) {
    var l = [];
    for (var hh = 7; hh <= 20; hh++) for (var mm = 0; mm < 60; mm += 30) { if (hh === 20 && mm) break; l.push(("0" + hh).slice(-2) + ":" + ("0" + mm).slice(-2)); }
    if (sel && l.indexOf(sel) < 0) { l.push(sel); l.sort(); }
    return l.map(function (x) { return '<option' + (x === sel ? " selected" : "") + '>' + x + '</option>'; }).join("");
  }
  function diaActual() { return S.turnosDia || hoyISO(0); }
  /** Abre el tablero en ese día (hoy = ""). */
  function abrirDia(dia) { S.turnosDia = !dia || dia === hoyISO(0) ? "" : dia; pantallaTurnos(S.turnosDia || null); }
  function refrescar() { if (document.getElementById("tablero")) cargarTurnos(); else if (document.getElementById("semana")) cargarSemana(); else if (document.getElementById("recs")) cargarRec(); }

  // ---- el tablero del día ----
  /** Reemplaza al de celular.html: ◀ Hoy ▶, escoger un día, la semana, dar turno o agendar cita y recordar las de mañana. */
  function pantallaTurnos(dia) {
    G.apagarCamara();
    S.turnosDia = dia || S.turnosDia || "";
    if (reloj) clearInterval(reloj);
    reloj = setInterval(function () { if (document.getElementById("tablero")) { if (!document.querySelector(".velo")) cargarTurnos(); } else { clearInterval(reloj); reloj = null; } }, 20000);
    G.app.innerHTML = G.cabecera("🛁 Baño y turnos", "", true) + '<main>' +
      '<div class="chips" style="align-items:center;flex-wrap:wrap"><button class="chip" id="dAntes">◀</button><button class="chip" id="dHoy">Hoy</button><button class="chip" id="dDesp">▶</button>' +
      '<input type="date" id="dFecha" style="width:auto;flex:none;padding:6px 8px"><button class="chip" id="dSemana">🗓️ Semana</button></div>' +
      '<div style="font-weight:800;font-size:20px;margin:6px 0 0" id="tDia"></div><div class="nota" id="tRes" style="color:var(--gris)"></div>' +
      '<div class="fila" style="margin:10px 0"><button class="btn b-verde" id="tSin">➕ Llegó sin cita</button><button class="btn b-pri" id="tCita" style="background:#2563eb">📅 Agendar cita</button></div>' +
      '<button class="btn b-neu" id="tRecordar" style="margin-bottom:10px">💬 Recordar las citas de mañana</button>' +
      '<div id="tablero"><div class="vacio">Cargando…</div></div></main>';
    document.getElementById("atras").onclick = G.inicio;
    var ir = function (d) { S.turnosDia = d === hoyISO(0) ? "" : d; cargarTurnos(); };
    document.getElementById("dAntes").onclick = function () { ir(sumarDias(diaActual(), -1)); };
    document.getElementById("dDesp").onclick = function () { ir(sumarDias(diaActual(), 1)); };
    document.getElementById("dHoy").onclick = function () { ir(hoyISO(0)); };
    document.getElementById("dFecha").onchange = function () { if (this.value) ir(this.value); };
    document.getElementById("dSemana").onclick = function () { pantallaSemana(diaActual()); };
    document.getElementById("tSin").onclick = function () { buscarMascota(false); };
    document.getElementById("tCita").onclick = function () { buscarMascota(true); };
    document.getElementById("tRecordar").onclick = function () { pantallaRecordar(""); };
    cargarTurnos();
  }

  function cargarTurnos() {
    api("/api/tur/dia" + (S.turnosDia ? "?dia=" + S.turnosDia : "")).then(function (j) {
      var tb = document.getElementById("tablero"); if (!tb) return;
      S.turnosDia = j.hoy ? "" : j.dia;
      document.getElementById("tDia").textContent = (j.hoy ? "📍 " : "📅 ") + j.titulo.charAt(0).toUpperCase() + j.titulo.slice(1);
      document.getElementById("tRes").textContent = j.resumen;
      var df = document.getElementById("dFecha"); if (df && document.activeElement !== df) df.value = j.dia;
      var bh = document.getElementById("dHoy"); if (bh) bh.classList.toggle("on", !!j.hoy);
      var html = "";
      COL.forEach(function (c) {
        var l = j.turnos.filter(function (t) { return c[0] === "Entregada" ? !t.abierto : t.estado === c[0]; });
        if (!l.length && (c[0] === "Entregada" || !j.hoy)) return;
        html += '<div class="titulo" style="color:' + c[2] + '">' + (c[0] === "Entregada" ? "🏠 Entregadas y cerradas" : c[1]) + ' (' + l.length + ')</div>';
        if (!l.length) { html += '<div class="vacio" style="padding:8px">—</div>'; return; }
        l.forEach(function (t) {
          var col = t.abierto ? c[2] : colorDe(t.estado);
          html += '<div class="hist turno" data-id="' + t.id + '" style="border-left:5px solid ' + col + ';align-items:center' + (t.abierto ? '' : ';opacity:.7') + '">' + foto(t) +
            '<div class="n"><b>' + (t.conCita && t.estado === "Agendado" ? '🕑 ' + esc(t.hora) + ' · ' : '') + (t.alerta ? '⚠️ ' : '') + esc(t.mascota) + (t.enCamino ? ' ⏳' : '') + '</b><small>👤 ' + esc(t.dueno) +
            (t.encargado ? ' · ✂️ ' + esc(t.encargado) : '') + '</small><br><small>' + esc(t.servicios) + (t.nota ? ' · 📝 ' + esc(t.nota) : '') + '</small><br><small style="color:' + col + ';font-weight:700">' + esc(t.info) + '</small>' +
            (t.porCobrar ? '<br><small style="color:var(--rojo);font-weight:700">💲 Pendiente de pago</small>' : '') +
            (t.alerta ? '<br><small style="color:var(--rojo);font-weight:700">⚠️ ' + esc(t.alerta) + '</small>' : '') + '</div>' +
            '<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end"><div class="v">' + esc(t.total) + '</div>' +
            (t.paso ? '<button class="chip paso" data-id="' + t.id + '" style="background:' + c[2] + ';color:#fff;border-color:' + c[2] + '">' + esc(t.paso) + '</button>' : '') +
            (t.whatsapp ? '<a class="chip wa" data-id="' + t.id + '" data-lista="' + (t.estado === "Lista" ? 1 : 0) + '" href="' + esc(t.whatsapp) + '" target="_blank" rel="noopener" style="background:#25d366;color:#fff;border-color:#25d366;text-decoration:none">💬 ' + (t.estado === "Lista" ? (t.avisado ? "Avisar otra vez" : "Avisar") : (recordado(t.id) ? "✔ Recordado" : "Recordar")) + '</a>' : '') +
            '</div></div>';
        });
      });
      tb.innerHTML = html || '<div class="vacio">No hay turnos este día.<br>Toca "📅 Agendar cita" para dar una.</div>';
      var porId = {}; j.turnos.forEach(function (t) { porId[t.id] = t; });
      G.todos(tb, ".paso", function (b) { b.onclick = function (e) { e.stopPropagation(); darPaso(porId[+b.dataset.id], b); }; });
      G.todos(tb, ".wa", function (a) {
        a.onclick = function (e) { e.stopPropagation(); if (a.dataset.lista === "1") api("/api/turno/avisado", { id: +a.dataset.id }).then(cargarTurnos).catch(function () {}); else { marcarRecordado(+a.dataset.id); setTimeout(cargarTurnos, 300); } };
      });
      G.todos(tb, ".turno", function (c) { c.onclick = function () { var t = porId[+c.dataset.id]; if (t) menuTurno(t); }; });
    }, function (e) { var tb = document.getElementById("tablero"); if (tb) tb.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }

  /** El paso siguiente. Al entregar sin pagar pregunta: cobrar ya o entregar y queda por cobrar. */
  function darPaso(t, b) {
    if (!t) return;
    var hacer = function () {
      if (b) b.disabled = true;
      api("/api/tur/paso", { id: t.id, estado: t.estado }).then(function (r) {
        G.vibrar(); G.toast(r.mascota + ": " + r.nombreEstado.toLowerCase());
        refrescar();
        if (r.estado === "Lista" && r.whatsapp && confirm(r.mascota + " ya está lista. ¿Le avisas al dueño por WhatsApp?")) { window.open(r.whatsapp, "_blank"); api("/api/turno/avisado", { id: r.id }).then(refrescar).catch(function () {}); }
      }, function (er) { G.toast(er.message, true); refrescar(); });
    };
    if (t.estado !== "Lista") { hacer(); return; }
    if (t.ventaId || t.pagado || !(t.puede && t.puede.cobrar)) { if (confirm("¿Entregar a " + t.mascota + "? Lo cobrado queda en su historial.")) hacer(); return; }
    var v = G.hoja('<h2>🏠 Entregar a ' + esc(t.mascota) + '</h2><div class="nota" style="color:var(--gris)">' + esc(t.servicios) + ' · <b>' + esc(t.total) + '</b></div><div class="acciones">' +
      '<button class="btn b-verde" id="eCobrar">💵 Cobrar ahora</button><button class="btn b-neu" id="eFiar">⏳ Entregar y queda pendiente de pago</button>' +
      '<button class="btn b-neu" id="eNo">Todavía no</button></div>');
    G.q(v, "#eCobrar").onclick = function () { v.remove(); G.pantallaVender({ mascota: t.mascotaId }); };
    G.q(v, "#eFiar").onclick = function () { v.remove(); hacer(); };
    G.q(v, "#eNo").onclick = function () { v.remove(); };
  }

  /** Todo lo que se le puede hacer a un turno (reemplaza al menú de celular.html). */
  function menuTurno(t) {
    var p = t.puede || {};
    var cuando = t.conCita ? (t.estado === "Agendado" ? "Cita " : "Tenía cita ") + diaBonito(t.dia) + " " + t.hora : "Llegó sin cita · " + diaBonito(t.dia);
    var v = G.hoja('<h2>' + G.emoji(t.especie) + ' ' + esc(t.mascota) + ' · ' + esc(t.nombreEstado) + '</h2>' +
      '<div class="nota" style="color:var(--gris)">👤 ' + esc(t.dueno) + ' · ' + esc(cuando) + (t.encargado ? ' · ✂️ ' + esc(t.encargado) : '') + '</div>' +
      '<div class="nota">' + esc(t.servicios) + ' · <b>' + esc(t.total) + '</b>' + (t.nota ? '<br>📝 ' + esc(t.nota) : '') + (t.motivo ? '<br>🚫 ' + esc(t.motivo) : '') + '</div>' +
      (t.alerta ? '<div class="aviso">⚠️ ' + esc(t.alerta) + '</div>' : '') +
      '<div class="acciones">' +
      (t.paso ? '<button class="btn b-pri" id="mPaso" style="background:' + colorDe(t.estado) + '">' + esc(t.paso) + '</button>' : '') +
      (p.cobrar ? '<button class="btn b-verde" id="mCobrar">💲 Cobrar' + (t.porCobrar ? ' lo que quedó debiendo' : '') + '</button>' : '') +
      (t.whatsapp ? '<a class="btn" id="mWa" href="' + esc(t.whatsapp) + '" target="_blank" rel="noopener" style="text-align:center;text-decoration:none;background:#25d366;color:#fff">💬 ' + (t.estado === "Lista" ? "Avisar que ya está lista" : "Recordarle la cita por WhatsApp") + '</a>' : '') +
      (p.editar ? '<button class="btn b-neu" id="mEditar">✏️ Corregir (servicios, precios, hora, quién lo atiende)</button>' : '') +
      (p.reprogramar ? '<button class="btn b-neu" id="mRepro">📅 ' + (t.estado === "Agendado" ? "Cambiar el día o la hora" : "Darle otra cita") + '</button>' : '') +
      (p.novino ? '<button class="btn b-neu" id="mNoVino">❌ No vino</button>' : '') +
      (p.cancelar ? '<button class="btn b-neu" id="mCancelar" style="color:var(--rojo)">🚫 Cancelar el turno</button>' : '') +
      (p.devolver ? '<button class="btn b-neu" id="mAtras">↩️ ' + (t.estado === "Entregada" ? "Deshacer la entrega" : t.abierto ? "Devolver al paso de antes" : "Volver a abrir el turno") + '</button>' : '') +
      '<button class="btn b-neu" id="mFicha">🐾 Ver la ficha y el historial</button></div>');
    var on = function (id, f) { var b = G.q(v, id); if (b) b.onclick = f; };
    on("#mPaso", function () { v.remove(); darPaso(t, null); });
    on("#mCobrar", function () { v.remove(); G.pantallaVender({ mascota: t.mascotaId }); });
    on("#mWa", function () { v.remove(); if (t.estado === "Lista") api("/api/turno/avisado", { id: t.id }).then(refrescar).catch(function () {}); else { marcarRecordado(t.id); setTimeout(refrescar, 300); } });
    on("#mEditar", function () { v.remove(); hojaTurno({ turno: t.id }); });
    on("#mRepro", function () { v.remove(); hojaReprogramar(t); });
    on("#mNoVino", function () {
      if (!confirm("¿" + t.mascota + " no vino a la cita?")) return;
      api("/api/tur/novino", { id: t.id }).then(function () { v.remove(); G.toast("Quedó como \"no vino\""); refrescar(); }, function (e) { G.toast(e.message, true); });
    });
    on("#mCancelar", function () { v.remove(); hojaCancelar(t); });
    on("#mAtras", function () {
      if (t.estado === "Entregada" && !confirm("¿Deshacer la entrega? Lo cobrado sale de su historial.")) return;
      api("/api/tur/devolver", { id: t.id }).then(function () { v.remove(); G.toast("Listo"); refrescar(); }, function (e) { G.toast(e.message, true); });
    });
    on("#mFicha", function () { v.remove(); G.abrirFicha(t.mascotaId); });
  }

  function hojaCancelar(t) {
    var v = G.hoja('<h2>🚫 Cancelar el turno de ' + esc(t.mascota) + '</h2><label>¿POR QUÉ?</label><div class="chips" style="flex-wrap:wrap">' +
      MOTIVOS.map(function (m) { return '<button class="chip mot">' + esc(m) + '</button>'; }).join("") + '</div>' +
      '<input id="motivo" placeholder="Escribe el motivo" maxlength="120"><div class="acciones"><button class="btn b-pri" id="ok" style="background:var(--rojo)">🚫 Cancelar el turno</button></div>');
    G.todos(v, ".mot", function (b) { b.onclick = function () { G.q(v, "#motivo").value = b.textContent; }; });
    G.q(v, "#ok").onclick = function () {
      var m = G.q(v, "#motivo").value.trim();
      if (!m) { G.toast("Escribe por qué se cancela", true); return; }
      api("/api/tur/cancelar", { id: t.id, motivo: m }).then(function () { v.remove(); G.toast("Turno cancelado"); refrescar(); }, function (e) { G.toast(e.message, true); });
    };
  }

  function hojaReprogramar(t) {
    var dia = t.dia && t.dia >= hoyISO(0) && t.estado === "Agendado" ? t.dia : hoyISO(1);
    var v = G.hoja('<h2>📅 Otra cita para ' + esc(t.mascota) + '</h2><div class="nota" style="color:var(--gris)">' + esc(t.servicios) + ' · ' + esc(t.total) + '</div>' +
      '<div class="fila"><div><label>DÍA</label><input id="rDia" type="date" value="' + dia + '" min="' + hoyISO(0) + '"></div><div><label>HORA</label><select id="rHora">' + horas(t.hora || "09:00") + '</select></div></div>' +
      '<div class="acciones"><button class="btn b-pri" id="ok" style="background:#2563eb">📅 Guardar la cita</button></div>');
    G.q(v, "#ok").onclick = function () {
      api("/api/tur/reprogramar", { id: t.id, fecha: G.q(v, "#rDia").value, hora: G.q(v, "#rHora").value }).then(function (r) {
        v.remove(); G.vibrar(); G.toast("✔ Cita " + diaBonito(r.dia) + " " + r.hora);
        if (r.whatsapp && confirm("¿Le avisas al dueño de la nueva cita por WhatsApp?")) { window.open(r.whatsapp, "_blank"); marcarRecordado(r.id); }
        abrirDia(r.dia);
      }, function (e) { G.toast(e.message, true); });
    };
  }

  /** Buscar la mascota para un turno nuevo (desde el tablero). */
  function buscarMascota(cita) {
    var v = G.hoja('<h2>' + (cita ? "📅 Agendar cita" : "➕ Llegó sin cita") + '</h2><label>¿PARA QUIÉN? (nombre, dueño o teléfono)</label><input id="bq" placeholder="Firulais, Laura, 300…" autocomplete="off"><div id="bl" style="margin-top:8px"></div>');
    var inp = G.q(v, "#bq"), cuenta = 0, tm = null;
    var buscar = function () {
      var n = ++cuenta, txt = inp.value.trim();
      if (!txt) { G.q(v, "#bl").innerHTML = '<div class="vacio">Escribe para buscar.</div>'; return; }
      api("/api/buscar?q=" + encodeURIComponent(txt)).then(function (j) {
        if (n !== cuenta) return;
        var l = (j.mascotas || []).slice(0, 15);
        G.q(v, "#bl").innerHTML = l.length ? l.map(function (m) {
          return '<div class="hist bm" data-id="' + m.id + '" style="align-items:center">' + foto(m) + '<div class="n"><b>' + (m.alerta ? '⚠️ ' : '') + esc(m.nombre) + '</b><small>👤 ' + esc(m.dueno) + (m.desc ? ' · ' + esc(m.desc) : '') + '</small></div></div>';
        }).join("") : '<div class="vacio">No aparece. Regístrala primero con la cámara (🔍 Reconocer).</div>';
        G.todos(v, ".bm", function (b) { b.onclick = function () { v.remove(); hojaTurno({ mascota: +b.dataset.id, cita: cita, dia: S.turnosDia || "" }); }; });
      }, function (e) { G.toast(e.message, true); });
    };
    inp.oninput = function () { clearTimeout(tm); tm = setTimeout(buscar, 250); };
    buscar(); setTimeout(function () { inp.focus(); }, 50);
  }

  /**
   * Dar turno / agendar cita / corregir un turno (como DlgTurno). opc: {mascota, cita, dia} o {turno}.
   * Sin opc (desde la ficha, "Dar turno de baño") es para la mascota de la ficha.
   */
  function hojaTurno(opc) {
    opc = opc && typeof opc === "object" && (opc.mascota || opc.turno) ? opc : { mascota: S.ficha ? S.ficha.id : 0 };
    api("/api/tur/opciones?" + (opc.turno ? "turno=" + opc.turno : "mascota=" + opc.mascota)).then(function (o) {
      var t = o.turno, editar = !!t, m = o.mascota;
      var conCita = editar ? t.conCita : !!opc.cita, verFecha = editar ? (t.conCita && t.estado === "Agendado") : true;
      var dia = editar ? t.dia : (opc.dia && opc.dia >= o.hoy ? opc.dia : (conCita ? sumarDias(o.hoy, 1) : o.hoy));
      var hora = editar ? t.hora : (dia === o.hoy ? o.horaSugerida : "09:00");
      var marcados = {}; (o.turnoServicios || []).forEach(function (s) { marcados[s.id] = s.precio; });
      var v = G.hoja('<h2>' + (editar ? "✏️ Corregir el turno de " : "🛁 Turno para ") + esc(m.nombre) + '</h2>' +
        (m.alerta ? '<div class="aviso">⚠️ ' + esc(m.alerta) + '</div>' : '') +
        '<div class="fila"><div><label>TAMAÑO</label><select id="tam"><option value="">(sin tamaño)</option>' + o.tamanos.map(function (x) { return '<option' + (x === m.tamano ? " selected" : "") + '>' + esc(x) + '</option>'; }).join("") + '</select></div>' +
        (editar ? '' : '<div><label>¿CUÁNDO?</label><select id="cuando"><option value="0"' + (conCita ? '' : ' selected') + '>Llegó ahora</option><option value="1"' + (conCita ? ' selected' : '') + '>Con cita</option></select></div>') + '</div>' +
        '<div class="fila' + (verFecha && conCita ? '' : ' oculto') + '" id="cita"><div><label>DÍA</label><input id="cDia" type="date" value="' + dia + '" min="' + o.hoy + '"></div><div><label>HORA</label><select id="cHora">' + horas(hora) + '</select></div></div>' +
        '<label>¿QUIÉN LO ATIENDE?</label><select id="enc"><option value="0">(el que lo empiece)</option>' + o.encargados.map(function (u) { return '<option value="' + u.id + '"' + (editar && t.encargadoId === u.id ? " selected" : "") + '>' + esc(u.nombre) + '</option>'; }).join("") + '</select>' +
        '<label>SERVICIOS</label><div id="servs"></div>' +
        '<label style="display:flex;gap:8px;align-items:center;font-weight:600;margin-top:6px"><input type="checkbox" id="esp" style="width:22px;height:22px;flex:none"> ⭐ Que los precios cambiados queden como precio especial de ' + esc(m.nombre) + '</label>' +
        '<label>NOTA</label><input id="nota" placeholder="Corte tipo cachorro, moño…" value="' + esc(editar ? t.nota : "") + '">' +
        '<div style="font-size:22px;font-weight:800;color:var(--pri2);margin:12px 0" id="tot"></div>' +
        '<button class="btn b-verde" id="ok"></button>');
      var tamSel = G.q(v, "#tam");
      var precioDe = function (s) { if (s.especial) return s.precioEspecial; var tam = tamSel.value; return tam === "Pequeño" ? s.p : tam === "Grande" ? s.g : tam === "Gigante" ? s.xg : s.m; };
      var esCita = function () { return editar ? conCita : G.q(v, "#cuando").value === "1"; };
      var textoBoton = function () { G.q(v, "#ok").textContent = editar ? "💾 Guardar los cambios" : esCita() ? "📅 Agendar cita" : "✅ Dar turno"; };
      var total = function () {
        var s = 0;
        G.todos(v, ".sChk", function (c) { if (c.checked) s += G.num(G.q(v, '.sPre[data-id="' + c.dataset.id + '"]').value); });
        G.q(v, "#tot").textContent = "Total " + G.plata(s);
      };
      var pintar = function (primera) {
        var antes = {};
        if (!primera) G.todos(v, ".sChk", function (c) { var pr = G.q(v, '.sPre[data-id="' + c.dataset.id + '"]'); antes[c.dataset.id] = { chk: c.checked, tocado: pr.dataset.tocado === "1", valor: pr.value }; });
        G.q(v, "#servs").innerHTML = o.servicios.map(function (s) {
          var a = antes[s.id], ya = primera && marcados[s.id] != null, chk = primera ? ya : !!(a && a.chk), tocado = ya || !!(a && a.tocado);
          var valor = ya ? marcados[s.id] : (a && a.tocado ? G.num(a.valor) : precioDe(s));
          return '<div class="hist" style="align-items:center;margin-bottom:6px"><input type="checkbox" class="sChk" data-id="' + s.id + '"' + (chk ? " checked" : "") + ' style="width:26px;height:26px;flex:none">' +
            '<div class="n"><b>' + esc(s.nombre) + '</b><small>' + (s.especial ? "⭐ precio especial" : "precio " + (tamSel.value || "mediano").toLowerCase()) + '</small></div>' +
            '<input class="sPre" data-id="' + s.id + '"' + (tocado ? ' data-tocado="1"' : '') + ' inputmode="numeric" value="' + G.plata(valor) + '" style="width:120px;text-align:right"></div>';
        }).join("");
        G.todos(v, ".sChk", function (c) { c.onchange = total; });
        G.todos(v, ".sPre", function (x) {
          x.oninput = function () { var n = G.num(x.value); x.value = n ? G.plata(n) : ""; x.dataset.tocado = "1"; G.q(v, '.sChk[data-id="' + x.dataset.id + '"]').checked = true; total(); };
        });
        total();
      };
      tamSel.onchange = function () { pintar(false); };
      var cu = G.q(v, "#cuando");
      if (cu) cu.onchange = function () {
        G.q(v, "#cita").classList.toggle("oculto", !esCita());
        if (esCita() && G.q(v, "#cDia").value === o.hoy && !opc.dia) G.q(v, "#cDia").value = sumarDias(o.hoy, 1);
        textoBoton();
      };
      pintar(true); textoBoton();
      G.q(v, "#ok").onclick = function () {
        var servicios = [], b = this;
        G.todos(v, ".sChk", function (c) { if (c.checked) servicios.push({ id: +c.dataset.id, precio: String(G.num(G.q(v, '.sPre[data-id="' + c.dataset.id + '"]').value)) }); });
        if (!servicios.length) { G.toast("Escoge al menos un servicio", true); return; }
        var datos = { mascota: m.id, tamano: tamSel.value, servicios: servicios, encargado: +G.q(v, "#enc").value, nota: G.q(v, "#nota").value,
          especiales: G.q(v, "#esp").checked ? "1" : "0" };
        if (editar) { datos.id = t.id; if (verFecha) { datos.fecha = G.q(v, "#cDia").value; datos.hora = G.q(v, "#cHora").value; } }
        else { datos.cita = esCita() ? "1" : "0"; datos.fecha = G.q(v, "#cDia").value; datos.hora = G.q(v, "#cHora").value; }
        b.disabled = true;
        api(editar ? "/api/tur/editar" : "/api/tur/nuevo", datos).then(function (r) {
          v.remove(); G.vibrar(); G.toast("✔ " + r.mascota + ": " + (editar ? "turno corregido" : r.nombreEstado.toLowerCase() + (r.conCita ? " · " + diaBonito(r.dia) + " " + r.hora : "")));
          abrirDia(r.conCita ? r.dia : "");
        }, function (e) { b.disabled = false; G.toast(e.message, true); });
      };
    }, function (e) { G.toast(e.message, true); });
  }

  // ---- la semana ----
  function pantallaSemana(desde) {
    G.apagarCamara();
    S.turnosSemana = desde || S.turnosSemana || hoyISO(0);
    G.app.innerHTML = G.cabecera("🗓️ Turnos de la semana", "", true) + '<main><div class="chips" style="align-items:center"><button class="chip" id="sAntes">◀ Antes</button>' +
      '<button class="chip" id="sHoy">Desde hoy</button><button class="chip" id="sDesp">Después ▶</button></div><div id="semana"><div class="vacio">Cargando…</div></div></main>';
    document.getElementById("atras").onclick = function () { pantallaTurnos(S.turnosDia || null); };
    document.getElementById("sAntes").onclick = function () { S.turnosSemana = sumarDias(S.turnosSemana, -7); cargarSemana(); };
    document.getElementById("sDesp").onclick = function () { S.turnosSemana = sumarDias(S.turnosSemana, 7); cargarSemana(); };
    document.getElementById("sHoy").onclick = function () { S.turnosSemana = hoyISO(0); cargarSemana(); };
    cargarSemana();
  }
  function cargarSemana() {
    api("/api/tur/semana?desde=" + S.turnosSemana).then(function (j) {
      var el = document.getElementById("semana"); if (!el) return;
      el.innerHTML = j.dias.map(function (d) {
        return '<div class="card dia" data-dia="' + d.dia + '" style="margin-bottom:10px;padding:12px;' + (d.hoy ? 'border:2px solid #2563eb' : '') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:18px">' + esc(d.titulo.charAt(0).toUpperCase() + d.titulo.slice(1)) + '</b>' +
          '<span style="color:var(--gris)">' + (d.turnos ? d.turnos + (d.turnos === 1 ? " turno" : " turnos") + ' · ' + esc(d.total) : "Libre") + '</span></div>' +
          d.lista.map(function (t) {
            return '<div class="hist" style="margin:6px 0 0;padding:8px;border-left:4px solid ' + colorDe(t.estado) + (t.estado === "Cancelada" || t.estado === "NoVino" ? ';opacity:.6' : '') + '">' +
              '<div class="n"><b>' + (t.conCita ? '🕑 ' + esc(t.hora) + ' · ' : '') + G.emoji(t.especie) + ' ' + esc(t.mascota) + '</b><small>' + esc(t.nombreEstado) + ' · ' + esc(t.servicios) + '</small></div><div class="v">' + esc(t.total) + '</div></div>';
          }).join("") + '</div>';
      }).join("");
      G.todos(el, ".dia", function (c) { c.onclick = function () { abrirDia(c.dataset.dia); }; });
    }, function (e) { var el = document.getElementById("semana"); if (el) el.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }

  // ---- recordar citas por WhatsApp (lo "ya recordado" se anota solo en este celular) ----
  var CLAVE_REC = "mc_tur_recordado";
  function leerRec() { try { return JSON.parse(localStorage.getItem(CLAVE_REC) || "{}") || {}; } catch (e) { return {}; } }
  function recordado(id) { return !!leerRec()[id]; }
  function marcarRecordado(id) {
    var r = leerRec(), lim = Date.now() - 20 * 86400000;
    Object.keys(r).forEach(function (k) { if (r[k] < lim) delete r[k]; });
    r[id] = Date.now();
    try { localStorage.setItem(CLAVE_REC, JSON.stringify(r)); } catch (e) {}
  }
  function pantallaRecordar(dia) {
    G.apagarCamara();
    S.turnosRec = dia || "";
    G.app.innerHTML = G.cabecera("💬 Recordar citas", "", true) + '<main><div class="chips" style="align-items:center"><button class="chip" id="rAntes">◀</button>' +
      '<button class="chip" id="rMan">Mañana</button><button class="chip" id="rDesp">▶</button></div><div style="font-weight:800;font-size:20px;margin:6px 0" id="rDia"></div>' +
      '<div class="nota" style="color:var(--gris)">Toca "💬 Recordar" en cada una: se abre WhatsApp con el mensaje listo para mandar.</div><div id="recs"><div class="vacio">Cargando…</div></div></main>';
    document.getElementById("atras").onclick = function () { pantallaTurnos(S.turnosDia || null); };
    var mover = function (n) { S.turnosRec = sumarDias(S.turnosRec || hoyISO(1), n); cargarRec(); };
    document.getElementById("rAntes").onclick = function () { mover(-1); };
    document.getElementById("rDesp").onclick = function () { mover(1); };
    document.getElementById("rMan").onclick = function () { S.turnosRec = ""; cargarRec(); };
    cargarRec();
  }
  function cargarRec() {
    api("/api/tur/recordatorios" + (S.turnosRec ? "?dia=" + S.turnosRec : "")).then(function (j) {
      var el = document.getElementById("recs"); if (!el) return;
      S.turnosRec = j.manana ? "" : j.dia;
      document.getElementById("rDia").textContent = "Citas de " + j.titulo.toLowerCase() + " (" + j.citas.length + ")";
      var bm = document.getElementById("rMan"); if (bm) bm.classList.toggle("on", !!j.manana);
      var falta = j.citas.filter(function (c) { return c.whatsapp && !recordado(c.id); }).length;
      el.innerHTML = (j.citas.length ? '<div class="nota">' + (falta ? "Faltan " + falta + " por recordar." : "✔ Ya les recordaste a todos.") + '</div>' +
        j.citas.map(function (c) {
          var ya = recordado(c.id);
          return '<div class="hist" style="align-items:center' + (ya ? ';opacity:.7' : '') + '">' + foto(c) + '<div class="n"><b>🕑 ' + esc(c.hora) + ' · ' + esc(c.mascota) + '</b><small>👤 ' + esc(c.dueno) +
            (c.telefono ? ' · ' + esc(c.telefono) : '') + '</small><br><small>' + esc(c.servicios) + '</small></div>' +
            (c.whatsapp ? '<a class="chip wr" data-id="' + c.id + '" href="' + esc(c.whatsapp) + '" target="_blank" rel="noopener" style="' + (ya ? 'background:#fff;color:#16a34a;border-color:#16a34a' : 'background:#25d366;color:#fff;border-color:#25d366') + ';text-decoration:none">' + (ya ? '✔ Recordado' : '💬 Recordar') + '</a>'
              : '<small style="color:var(--rojo)">Sin celular</small>') + '</div>';
        }).join("") : '<div class="vacio">No hay citas ese día.</div>');
      G.todos(el, ".wr", function (a) { a.onclick = function () { marcarRecordado(+a.dataset.id); setTimeout(cargarRec, 300); }; });
    }, function (e) { var el = document.getElementById("recs"); if (el) el.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }

  // reemplaza las del tablero de celular.html (las llaman irA("turnos"), la ficha y el aviso de cambios del motor)
  G.pantallaTurnos = pantallaTurnos;
  G.cargarTurnos = refrescar;
  G.menuTurno = menuTurno;
  G.hojaTurno = hojaTurno;
  if (G.CelMenu) {
    G.CelMenu.push({ k: "tur-semana", icono: "🗓️", texto: "Turnos de la semana", abrir: function () { pantallaSemana(hoyISO(0)); } });
    G.CelMenu.push({ k: "tur-recordar", icono: "💬", texto: "Recordar citas", abrir: function () { pantallaRecordar(""); } });
  }
})();
