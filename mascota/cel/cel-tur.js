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
  // Pantalla "Turnos" con tres pestañas: Día (◀ Hoy ▶ y la cola en el orden del trabajo), Semana y Recordar.
  // Un botón GRANDE por paso (✔ Llegó · 🛁 Empezar · ✅ Lista y avisar · 💵 Entregar y cobrar) en vez de chips; sin confirm()
  // para avanzar. "Llegó una mascota" es una hoja: buscador + 📷, y al escoger la mascota sale el turno con su tamaño y su
  // ÚLTIMO servicio marcados (o, si es nueva, un formulario corto que la registra y la pone en espera).
  // Lo que usan las otras secciones: window.CelTurnos = { boton, enlazar, llegada, nueva, viejos }.
  if (!G.document || typeof G.api !== "function" || !G.S) return;
  var S = G.S;
  var COLOR = { Agendado: "#2563eb", EnEspera: "#d97706", Banando: "#7c3aed", Lista: "#16a34a", Entregada: "#64748b", Cancelada: "#dc2626", NoVino: "#94a3b8" };
  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var MOTIVOS = ["El dueño avisó que no viene", "Cambió de día", "Se enfermó", "Se registró por error"];
  var TAMANOS = ["Pequeño", "Mediano", "Grande", "Gigante"];
  var CLAVE_MIOS = "mc_hoy_mios", CLAVE_REC = "mc_tur_recordado";
  var CACHE = {};          // id → el último turno que se pintó (para los botones que se enlazan después)
  var reloj = null, nPedido = 0;
  function api(r, d) { return G.api(r, d); }
  function esc(s) { return G.esc(s); }
  function hoyISO(n) { return G.hoyISO(n); }
  function el(id) { return document.getElementById(id); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; }
  function sumarDias(dia, n) { var f = new Date(dia + "T12:00"); f.setDate(f.getDate() + n); return f.getFullYear() + "-" + ("0" + (f.getMonth() + 1)).slice(-2) + "-" + ("0" + f.getDate()).slice(-2); }
  function foto(t) {
    var u = G.imgSrc(t.foto, 120);
    return u ? '<img src="' + esc(u) + '" alt="">' : '<div class="sf">' + G.emoji(t.especie) + '</div>';
  }
  function colorDe(e) { return COLOR[e] || "#64748b"; }
  function mayus(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function diaBonito(dia) {
    if (!dia) return "";
    if (dia === hoyISO(0)) return "hoy"; if (dia === hoyISO(1)) return "mañana"; if (dia === hoyISO(-1)) return "ayer";
    var f = new Date(dia + "T12:00"); return DIAS[f.getDay()] + " " + ("0" + f.getDate()).slice(-2) + "/" + ("0" + (f.getMonth() + 1)).slice(-2);
  }
  /** "Hoy, 23 dic" · "Mañana, 24 dic" · "Martes 30 dic". */
  function tituloDia(dia) {
    var f = new Date(dia + "T12:00"), corto = f.getDate() + " " + MESES[f.getMonth()];
    if (dia === hoyISO(0)) return "Hoy, " + corto;
    if (dia === hoyISO(1)) return "Mañana, " + corto;
    if (dia === hoyISO(-1)) return "Ayer, " + corto;
    return mayus(DIAS[f.getDay()]) + " " + corto;
  }
  function horas(sel) {
    var l = [];
    for (var hh = 7; hh <= 20; hh++) for (var mm = 0; mm < 60; mm += 30) { if (hh === 20 && mm) break; l.push(("0" + hh).slice(-2) + ":" + ("0" + mm).slice(-2)); }
    if (sel && l.indexOf(sel) < 0) { l.push(sel); l.sort(); }
    return l.map(function (x) { return '<option' + (x === sel ? " selected" : "") + '>' + x + '</option>'; }).join("");
  }
  function rol() { return typeof G.vistaRol === "function" ? G.vistaRol() : "recepcion"; }
  function diaActual() { return S.turnosDia || hoyISO(0); }
  function enVivo() { return !document.querySelector(".velo") && !(document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)); }

  var CSS = [
    "body.con-barra main.tur{padding-bottom:calc(150px + env(safe-area-inset-bottom))}main.tur{padding-bottom:96px}",
    ".tur-tabs{display:flex;gap:4px;background:#fff;border-radius:12px;padding:4px;margin-top:2px}",
    ".tur-tabs button{flex:1;min-width:0;min-height:44px;border-radius:9px;background:none;font-weight:800;color:var(--gris);font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".tur-tabs button.on{background:var(--pricl);color:var(--pri2)}",
    ".tur-fecha{flex:1;position:relative;min-width:0;min-height:44px;display:flex;align-items:center;justify-content:center;background:#fff;border:1.5px solid var(--borde);border-radius:12px;font-weight:800;font-size:17px;overflow:hidden}",
    ".tur-fecha span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px}",
    ".tur-fecha input{position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;border:0;padding:0;margin:0}",
    ".tur-res{color:var(--gris);font-size:13px;margin:6px 4px 0;text-align:center}",
    ".tur-res button{background:none;color:#2563eb;font-weight:800;padding:0 8px;min-height:44px;text-decoration:underline;font-size:13px}",
    ".tur-paso{display:flex;flex-direction:column;gap:0;min-width:0}",
    ".tur-link{background:none;color:var(--gris);font-size:13px;font-weight:700;min-height:40px;text-decoration:underline;padding:4px}",
    ".tur-chip{flex:0 0 auto;color:#fff;min-height:44px}",
    ".tur-mini{display:flex;gap:8px;margin-top:6px}",
    ".tur-mini button{flex:1;min-width:0;min-height:44px;border-radius:12px;background:#fff;border:1.5px solid var(--borde);font-weight:800;font-size:14px;color:var(--osc)}",
    ".tur-mini .rojo{color:var(--rojo);border-color:#fecaca}",
    ".tur-det{background:#fff;border-radius:12px;margin-top:12px}",
    ".tur-det summary{padding:12px;font-weight:800;color:var(--gris);min-height:44px;cursor:pointer}",
    ".tur-det>div{padding:0 8px 8px}",
    ".tur-mios{display:flex;gap:8px;margin-top:10px}.tur-mios .chip{min-height:44px}",
    ".hoja .tur-sw{display:flex;align-items:center;gap:10px;background:#fff;border:1.5px solid var(--borde);border-radius:12px;padding:10px 12px;min-height:48px;font-weight:700;margin:10px 0 0;font-size:16px;color:var(--osc)}",
    ".hoja .tur-sw input{width:24px;height:24px;flex:none;margin:0;padding:0}",
    ".tur-tams{display:flex;flex-wrap:wrap;gap:6px}.tur-tams .chip{min-height:44px}",
    ".hoja .tur-serv{display:flex;align-items:center;gap:10px;background:#fff;border:1.5px solid var(--borde);border-radius:12px;padding:8px 10px;margin:0 0 6px;min-height:54px;font-size:16px;font-weight:600;color:var(--osc);cursor:pointer}",
    ".hoja .tur-serv.on{border-color:var(--verde);background:var(--vcl)}",
    ".hoja .tur-serv input[type=checkbox]{width:26px;height:26px;flex:none;margin:0;padding:0}",
    ".hoja .tur-serv .n{flex:1;min-width:0}.hoja .tur-serv .n b{display:block;overflow:hidden;text-overflow:ellipsis}.hoja .tur-serv .n small{display:block;color:var(--gris);font-size:12px;font-weight:600}",
    ".hoja .tur-serv .sPre{width:104px;flex:none;text-align:right;padding:10px 8px;margin:0;font-size:16px}",
    ".tur-esp{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}",
    ".tur-esp button{min-height:52px;border-radius:12px;background:#fff;border:1.5px solid var(--borde);font-weight:800;font-size:15px;color:var(--osc)}",
    ".tur-esp button.on{border-color:var(--pri);background:var(--pricl);color:var(--pri2)}",
    ".tur-mas{margin-top:10px;background:#fff;border-radius:12px;border:1.5px solid var(--borde)}",
    ".tur-mas summary{padding:12px;font-weight:700;color:#2563eb;min-height:44px;cursor:pointer}.tur-mas>div{padding:0 10px 10px}",
    ".tur-lista .mrow{margin-bottom:6px}",
    ".tur-foto{display:flex;gap:10px;align-items:center;margin-top:6px}.tur-foto img{width:72px;height:72px;border-radius:12px;object-fit:cover;flex:none}",
    ".tur-foto .btn{width:auto;flex:1;min-height:48px;padding:10px}",
    ".tur-sig{box-shadow:0 0 0 3px #25d366}",
    ".tur-total{font-size:22px;font-weight:800;color:var(--pri2);margin:12px 0}",
    ".tur-ult{font-size:13px;color:var(--gris);font-weight:700;margin:2px 4px 6px}"
  ].join("\n");
  function ponerCss() {
    if (el("cel-tur-css")) return;
    var s = document.createElement("style"); s.id = "cel-tur-css"; s.textContent = CSS; document.head.appendChild(s);
  }

  // ---- el botón del paso (el mismo en Turnos, en la ficha y en el inicio) ----
  function cobrable(t) { return t.puede ? !!t.puede.cobrar : !(t.ventaId || t.pagado); }
  /** Lo que se le hace a un turno con su botón grande (o null si no hay un paso que dar). */
  function accionDe(t) {
    if (!t || !t.abierto) return null;
    switch (t.estado) {
      case "Agendado":
        if (t.dia && t.dia > hoyISO(0)) return null;
        return { acc: "paso", texto: "✔ Llegó: ponerla en espera", corto: "✔ Llegó", c: COLOR.EnEspera };
      case "EnEspera": return { acc: "paso", texto: "🛁 Empezar", corto: "🛁 Empezar", c: COLOR.Banando };
      case "Banando": return { acc: "avisar", texto: "✅ Lista y avisar", corto: "✅ Lista", c: COLOR.Lista, link: "Lista, avisar después", linkAcc: "paso" };
      case "Lista":
        if (cobrable(t)) return { acc: "cobrar", texto: "💵 Entregar y cobrar", corto: "💵 Cobrar", c: COLOR.Lista, link: "Entregar, queda pendiente de pago", linkAcc: "pendiente" };
        return { acc: "paso", texto: "🏠 Entregar", corto: "🏠 Entregar", c: COLOR.Entregada };
    }
    return null;
  }
  function guardar(t) { if (t && t.id != null) CACHE[String(t.id)] = t; return t; }
  function botonHtml(t, compacto) {
    var a = accionDe(guardar(t)); if (!a) return "";
    var id = esc(t.id), est = 'style="background:' + a.c + ';border-color:' + a.c + '"';
    if (compacto) return '<button class="chip tur-chip" data-tpaso="' + id + '" data-acc="' + a.acc + '" ' + est + '>' + esc(a.corto) + '</button>';
    return '<div class="tur-paso"><button class="paso-ancho" data-tpaso="' + id + '" data-acc="' + a.acc + '" ' + est + '>' + esc(a.texto) + '</button>' +
      (a.link ? '<button class="tur-link" data-tpaso="' + id + '" data-acc="' + a.linkAcc + '">' + esc(a.link) + '</button>' : '') + '</div>';
  }
  /**
   * CelTurnos.boton(t) → el HTML del botón del paso (se enlaza con CelTurnos.enlazar).
   * CelTurnos.boton(t, alCambiar, { compacto }) → el botón ya listo (HTMLElement) o null.
   */
  function boton(t, alCambiar, opc) {
    var html = botonHtml(t, !!(opc && opc.compacto));
    if (typeof alCambiar !== "function") return html;
    if (!html) return null;
    var w = document.createElement("div"); w.innerHTML = html;
    enlazar(w, alCambiar);
    return w.firstElementChild;
  }
  /** Enlaza los botones de paso (data-tpaso), llena las cajitas [data-pasos] y hace que tocar la tarjeta abra su menú. */
  function enlazar(cont, alCambiar) {
    var rec = typeof alCambiar === "function" ? alCambiar : refrescarTodo;
    G.todos(cont, "[data-pasos]", function (z) {
      if (z.dataset.lleno) return; var t = CACHE[z.dataset.pasos]; if (!t) return;
      z.dataset.lleno = "1"; z.innerHTML = botonHtml(t, false);
      if (!z.children.length) z.remove();
    });
    G.todos(cont, "[data-tpaso]", function (b) {
      if (b.__tur) return; b.__tur = 1;
      b.onclick = function (e) { e.stopPropagation(); var t = CACHE[b.dataset.tpaso]; if (t) ejecutar(t, b.dataset.acc, b, rec); };
    });
    G.todos(cont, "[data-menu]", function (a) {
      if (a.__tur) return; a.__tur = 1;
      a.onclick = function () { var t = CACHE[a.dataset.menu]; if (t) menuTurno(t); };
    });
  }
  function refrescarTodo() {
    refrescar();
    if (el("hoy") && G.CelHoy && typeof G.CelHoy.refrescar === "function") { try { G.CelHoy.refrescar(true); } catch (e) {} }
  }
  function ejecutar(t, acc, b, rec) {
    if (acc === "cobrar") { entregarCobrar(t, rec); return; }
    if (acc === "novino") { noVino(t, b, rec); return; }
    if (acc === "cancelar") { cancelarViejo(t, b, rec); return; }
    if (b) b.disabled = true;
    api("/api/tur/paso", { id: t.id, estado: t.estado }).then(function (r) {
      G.vibrar();
      if (acc === "avisar" && r.estado === "Lista") {
        if (r.whatsapp) avisarYa(r, rec); else G.toast("✅ " + r.mascota + " lista · no tiene celular para avisarle");
      } else G.toast(r.mascota + ": " + String(r.nombreEstado || "").toLowerCase() + (acc === "pendiente" ? " · queda pendiente de pago" : ""));
      rec();
    }, function (er) { if (b) b.disabled = false; G.toast(er.message, true); rec(); });
  }
  /** Abre WhatsApp con el aviso ya escrito y lo marca avisado. Si el celular no deja abrirlo solo, un toque más. */
  function avisarYa(r, rec) {
    var w = null;
    try { w = window.open(r.whatsapp, "_blank"); } catch (e) { w = null; }
    if (!w) { ofrecerAviso(r, rec); return; }
    try { w.opener = null; } catch (e) {}
    G.toast("✅ " + r.mascota + " lista · manda el mensaje en WhatsApp");
    api("/api/turno/avisado", { id: r.id }).then(rec).catch(function () {});
  }
  function ofrecerAviso(r, rec) {
    var v = G.hoja('<h2>✅ ' + esc(r.mascota) + ' ya está lista</h2><a class="btn b-verde" id="avisar" style="text-align:center;text-decoration:none;background:#25d366" target="_blank" rel="noopener" href="' + esc(r.whatsapp) + '">💬 Avisarle al dueño por WhatsApp</a>' +
      '<button class="btn b-neu" id="luego" style="margin-top:8px">Después</button>');
    G.q(v, "#avisar").onclick = function () { setTimeout(function () { v.remove(); }, 50); api("/api/turno/avisado", { id: r.id }).then(rec || refrescarTodo).catch(function () {}); };
    G.q(v, "#luego").onclick = function () { v.remove(); };
  }
  function entregarCobrar(t, rec) {
    if (G.CelCobro && typeof G.CelCobro.entregarYCobrar === "function") { G.CelCobro.entregarYCobrar(t, rec); return; }
    if (typeof G.pantallaVender === "function") G.pantallaVender({ mascota: t.mascotaId, turno: t.id });
  }
  /** Turno de otro día: "No vino" (si era cita, como No vino; si no, se cancela con ese motivo). */
  function noVino(t, b, rec) {
    var p = t.puede || {};
    if (b) b.disabled = true;
    var hecho = function () { G.toast(t.mascota + ": no vino"); rec(); };
    var fallo = function (e) { if (b) b.disabled = false; G.toast(e.message, true); };
    if (p.novino) api("/api/tur/novino", { id: t.id }).then(hecho, fallo);
    else api("/api/tur/cancelar", { id: t.id, motivo: "No vino" }).then(hecho, fallo);
  }
  function cancelarViejo(t, b, rec) {
    if (b) b.disabled = true;
    api("/api/tur/cancelar", { id: t.id, motivo: "Quedó abierto del " + diaBonito(t.dia) + " y se cerró" }).then(function () { G.toast(t.mascota + ": turno cancelado"); rec(); },
      function (e) { if (b) b.disabled = false; G.toast(e.message, true); });
  }

  // ---- la tarjeta de un turno ----
  function tarjeta(t, viejo) {
    guardar(t);
    var c = colorDe(t.estado), p = t.puede || {}, id = esc(t.id);
    var mini = "";
    if (viejo) {
      // "No vino" solo si todavía no la habían empezado (cita o en espera); a una que ya se bañaba solo se le cancela
      mini = ((t.estado === "Agendado" || t.estado === "EnEspera") && (p.novino || p.cancelar) ? '<button data-tpaso="' + id + '" data-acc="novino">❌ No vino</button>' : '') +
        (p.cancelar ? '<button class="rojo" data-tpaso="' + id + '" data-acc="cancelar">🚫 Cancelar</button>' : '');
      if (mini) mini = '<div class="tur-mini">' + mini + '</div>';
    }
    return '<div class="tc" style="border-left-color:' + c + (t.abierto ? '' : ';opacity:.75') + '"><div class="arr" data-menu="' + id + '">' + foto(t) +
      '<div class="n"><b>' + (t.conCita && t.estado === "Agendado" && t.hora ? '🕑 ' + esc(t.hora) + ' · ' : '') + (t.alerta ? '⚠️ ' : '') + esc(t.mascota) + (t.enCamino ? ' ⏳' : '') + '</b>' +
      (t.alerta ? '<small class="al">⚠️ ' + esc(t.alerta) + '</small>' : '') +
      '<small>👤 ' + esc(t.dueno) + (t.encargado ? ' · ✂️ ' + esc(t.encargado) : '') + '</small>' +
      (t.servicios || t.nota ? '<small>' + esc(t.servicios || "") + (t.nota ? (t.servicios ? ' · ' : '') + '📝 ' + esc(t.nota) : '') + '</small>' : '') +
      '<small style="color:' + c + ';font-weight:700">' + esc(t.info || t.nombreEstado || "") + '</small>' +
      (t.porCobrar ? '<small style="color:var(--rojo);font-weight:700">💲 Pendiente de pago</small>' : '') + '</div>' +
      '<div class="v">' + esc(t.total) + '</div></div>' +
      '<div class="botones" data-pasos="' + id + '"></div>' + mini + '</div>';
  }

  // ---- la pantalla ----
  var TABS = [["dia", "Día"], ["semana", "Semana"], ["recordar", "Recordar"]];
  /** Turnos. pantallaTurnos(dia?, tab?) — tab: "dia" | "semana" | "recordar". Al volver con ← conserva el día y la pestaña. */
  function pantallaTurnos(dia, tab) {
    G.apagarCamara();
    if (dia && typeof dia === "object") { tab = dia.tab; dia = dia.dia; }
    if (typeof dia !== "string") dia = "";
    if (!S.volviendo) {   // al volver con ← se queda el día y la pestaña que se estaban viendo
      S.turnosDia = dia ? (dia === hoyISO(0) ? "" : dia) : "";
      S.turnosTab = tab || "dia";
    }
    if (!S.turnosTab) S.turnosTab = "dia";
    ponerCss();
    G.app.innerHTML = G.cabecera("Turnos", "", true) + '<main class="tur"><div class="tur-tabs">' +
      TABS.map(function (x) { return '<button data-ttab="' + x[0] + '">' + x[1] + '</button>'; }).join("") + '</div><div id="turCuerpo"></div></main>';
    G.todos(G.app, "[data-ttab]", function (b) { b.onclick = function () { if (S.turnosTab !== b.dataset.ttab) { S.turnosTab = b.dataset.ttab; pintarTab(); window.scrollTo(0, 0); } }; });
    pintarTab();
    if (reloj) clearInterval(reloj);
    reloj = setInterval(function () {
      if (!el("turCuerpo")) { clearInterval(reloj); reloj = null; return; }
      if (el("tablero") && enVivo() && document.visibilityState !== "hidden") cargarTurnos();
    }, 20000);
    window.scrollTo(0, 0);
  }
  function pintarTab() {
    var z = el("turCuerpo"); if (!z) return;
    G.todos(G.app, "[data-ttab]", function (b) { b.classList.toggle("on", b.dataset.ttab === S.turnosTab); });
    if (S.turnosTab === "semana") pintarSemana(z);
    else if (S.turnosTab === "recordar") pintarRecordar(z);
    else pintarDiaVacio(z);
  }
  /** Abre Turnos en ese día (hoy = ""). */
  function abrirDia(dia) {
    S.turnosDia = !dia || dia === hoyISO(0) ? "" : dia; S.turnosTab = "dia";
    if (el("turCuerpo")) { pintarTab(); return; }
    G.pantallaTurnos(S.turnosDia || hoyISO(0), "dia");
  }
  function refrescar() { if (el("tablero")) cargarTurnos(); else if (el("semana")) cargarSemana(); else if (el("recs")) cargarRec(false); }

  // ---- pestaña Día ----
  function pintarDiaVacio(z) {
    z.innerHTML = '<div class="dia-hoy"><button id="dAntes" aria-label="Día anterior">◀</button>' +
      '<label class="tur-fecha"><span id="tDia">' + esc(tituloDia(diaActual())) + '</span><input type="date" id="dFecha" value="' + diaActual() + '" aria-label="Escoger el día"></label>' +
      '<button id="dDesp" aria-label="Día siguiente">▶</button></div><div class="tur-res" id="tRes"></div>' +
      '<div id="tablero"><div class="vacio">Cargando…</div></div><button class="fab" id="tLlego">➕ Llegó una mascota</button>';
    var ir = function (d) { S.turnosDia = d === hoyISO(0) ? "" : d; el("tDia").textContent = tituloDia(d); cargarTurnos(); };
    el("dAntes").onclick = function () { ir(sumarDias(diaActual(), -1)); };
    el("dDesp").onclick = function () { ir(sumarDias(diaActual(), 1)); };
    var df = el("dFecha");
    df.onchange = function () { if (this.value) ir(this.value); };
    df.onclick = function () { try { if (df.showPicker) df.showPicker(); } catch (e) {} };
    el("tLlego").onclick = function () { var d = diaActual(); if (d > hoyISO(0)) llegada({ cita: true, dia: d }); else llegada({}); };
    cargarTurnos();
  }
  function cargarTurnos() {
    var n = ++nPedido, dia = S.turnosDia;
    api("/api/tur/dia" + (dia ? "?dia=" + encodeURIComponent(dia) : "")).then(function (j) {
      if (n !== nPedido || !el("tablero")) return;
      S.turnosDia = j.hoy ? "" : j.dia;
      pintarDia(j);
    }, function (e) { var tb = el("tablero"); if (tb && n === nPedido) tb.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }
  function puedeMios(j) { return rol() === "peluquero" && !!(S.yo && S.yo.id) && j.turnos.some(function (t) { return t.encargadoId !== undefined; }); }
  function esMio(t) { return !t.encargadoId || Number(t.encargadoId) === Number(S.yo.id); }
  function pintarDia(j) {
    var tb = el("tablero"); if (!tb) return;
    var td = el("tDia"); if (td) td.textContent = tituloDia(j.dia);
    var df = el("dFecha"); if (df && document.activeElement !== df) df.value = j.dia;
    var fab = el("tLlego"); if (fab) fab.textContent = j.dia > hoyISO(0) ? "📅 Agendar cita" : "➕ Llegó una mascota";
    var tr = el("tRes");
    if (tr) {
      tr.innerHTML = esc(j.resumen || "") + (j.hoy ? '' : ' <button id="tIrHoy">Ir a hoy</button>');
      var ih = el("tIrHoy"); if (ih) ih.onclick = function () { S.turnosDia = ""; cargarTurnos(); };
    }
    var viejos = j.hoy ? j.turnos.filter(function (t) { return t.abierto && t.dia && t.dia < j.dia; }) : [];
    var lista = j.turnos.filter(function (t) { return viejos.indexOf(t) < 0; });
    var mios = puedeMios(j), solo = mios && ls(CLAVE_MIOS) !== "0";
    if (solo) lista = lista.filter(esMio);
    var pelu = rol() === "peluquero";
    var orden = pelu ? ["Banando", "EnEspera", "Lista", "Agendado"] : ["Lista", "EnEspera", "Banando", "Agendado"];
    var nombre = {
      Banando: solo ? "✂️ Bañando yo" : "🛁 Bañándose", EnEspera: "⏳ En espera",
      Lista: pelu ? "✅ Listas" : "✅ Listas para recoger", Agendado: j.hoy ? "🕑 Citas que faltan hoy" : "🕑 Citas"
    };
    var html = "";
    if (viejos.length) html += '<button class="franja-h ambar" id="tViejos"><span>⚠️ ' + viejos.length + (viejos.length === 1 ? " turno de otro día sin cerrar" : " turnos de otros días sin cerrar") + '</span><b class="ir">Resolver ›</b></button>';
    if (mios) html += '<div class="tur-mios"><button class="chip' + (solo ? " on" : "") + '" data-mios="1">Solo los míos</button><button class="chip' + (solo ? "" : " on") + '" data-mios="0">Todos</button></div>';
    var hay = false;
    orden.forEach(function (e) {
      var l = lista.filter(function (t) { return t.abierto && t.estado === e; });
      if (!l.length) return;
      hay = true;
      html += '<div class="titulo" style="color:' + colorDe(e) + '">' + esc(nombre[e]) + ' (' + l.length + ')</div>' + l.map(function (t) { return tarjeta(t, false); }).join("");
    });
    var cerr = lista.filter(function (t) { return !t.abierto; });
    if (cerr.length) {
      hay = true;
      html += '<details class="tur-det" id="tCerr"' + (S.turCerrAbierto ? " open" : "") + '><summary>🏠 Entregadas y cerradas (' + cerr.length + ')</summary><div>' +
        cerr.map(function (t) { return tarjeta(t, false); }).join("") + '</div></details>';
    }
    if (!hay) html += '<div class="vacio">' + (solo ? "No tienes turnos" : "No hay turnos") + (j.hoy ? " por ahora." : " este día.") + '<br>' +
      (j.dia > hoyISO(0) ? 'Toca "📅 Agendar cita" para dar una.' : 'Toca "➕ Llegó una mascota" cuando llegue alguna.') + '</div>';
    tb.innerHTML = html;
    enlazar(tb, cargarTurnos);
    var tv = el("tViejos"); if (tv) tv.onclick = hojaViejos;
    var tc = el("tCerr"); if (tc) tc.ontoggle = function () { S.turCerrAbierto = tc.open; };
    G.todos(tb, "[data-mios]", function (b) { b.onclick = function () { ls(CLAVE_MIOS, b.dataset.mios); pintarDia(j); }; });
  }
  /** Los turnos de otros días que siguen abiertos: cerrarlos de un toque. */
  function hojaViejos() {
    var v = G.hoja('<h2>⚠️ Turnos de otros días sin cerrar</h2><div class="nota" style="color:var(--gris)">Quedaron abiertos desde otro día. Termínalos o ciérralos de un toque.</div><div id="hv"><div class="vacio">Cargando…</div></div>');
    var cargar = function () {
      api("/api/tur/dia").then(function (j) {
        var z = G.q(v, "#hv"); if (!z || !v.parentNode) return;
        var l = j.turnos.filter(function (t) { return t.abierto && t.dia && t.dia < j.dia; });
        if (!l.length) { v.remove(); G.toast("✔ Ya no queda ninguno"); refrescarTodo(); return; }
        z.innerHTML = l.map(function (t) { return tarjeta(t, true); }).join("");
        enlazar(z, function () { cargar(); refrescarTodo(); });
      }, function (e) { var z = G.q(v, "#hv"); if (z) z.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
    };
    cargar();
  }

  /** Todo lo que se le puede hacer a un turno. Arriba la ficha y el paso; lo que no se deshace fácil, al final y en rojo. */
  function menuTurno(t) {
    guardar(t);
    var p = t.puede || {}, a = accionDe(t);
    var cuando = t.conCita ? (t.estado === "Agendado" ? "Cita " : "Tenía cita ") + diaBonito(t.dia) + " " + (t.hora || "") : "Llegó sin cita · " + diaBonito(t.dia);
    var v = G.hoja('<h2>' + G.emoji(t.especie) + ' ' + esc(t.mascota) + ' · ' + esc(t.nombreEstado) + '</h2>' +
      '<div class="nota" style="color:var(--gris)">👤 ' + esc(t.dueno) + (t.dia ? ' · ' + esc(cuando) : '') + (t.encargado ? ' · ✂️ ' + esc(t.encargado) : '') + '</div>' +
      '<div class="nota">' + esc(t.servicios) + ' · <b>' + esc(t.total) + '</b>' + (t.nota ? '<br>📝 ' + esc(t.nota) : '') + (t.motivo ? '<br>🚫 ' + esc(t.motivo) : '') + '</div>' +
      (t.alerta ? '<div class="aviso" style="background:var(--rcl);color:var(--rojo)">⚠️ ' + esc(t.alerta) + '</div>' : '') +
      '<div class="acciones">' +
      '<button class="btn b-neu" id="mFicha">🐾 Ver la ficha y el historial</button>' +
      (a ? '<button class="btn" id="mPaso" style="background:' + a.c + ';color:#fff">' + esc(a.texto) + '</button>' : '') +
      (a && a.link ? '<button class="btn b-neu" id="mPaso2">' + esc(a.link) + '</button>' : '') +
      (p.cobrar && !(a && a.acc === "cobrar") ? '<button class="btn b-verde" id="mCobrar">💲 Cobrar' + (t.porCobrar ? ' lo que quedó debiendo' : '') + '</button>' : '') +
      (t.whatsapp ? '<a class="btn" id="mWa" href="' + esc(t.whatsapp) + '" target="_blank" rel="noopener" style="text-align:center;text-decoration:none;background:#25d366;color:#fff">💬 ' + (t.estado === "Lista" ? (t.avisado ? "Avisar otra vez" : "Avisar que ya está lista") : "Recordarle la cita por WhatsApp") + '</a>' : '') +
      (p.editar ? '<button class="btn b-neu" id="mEditar">✏️ Corregir (servicios, precios, hora, quién lo atiende)</button>' : '') +
      (p.reprogramar ? '<button class="btn b-neu" id="mRepro">📅 ' + (t.estado === "Agendado" ? "Cambiar el día o la hora" : "Darle otra cita") + '</button>' : '') +
      (p.novino ? '<button class="btn b-neu" id="mNoVino" style="color:var(--rojo)">❌ No vino</button>' : '') +
      (p.cancelar ? '<button class="btn b-neu" id="mCancelar" style="color:var(--rojo)">🚫 Cancelar el turno</button>' : '') +
      (p.devolver ? '<button class="btn b-neu" id="mAtras" style="color:var(--rojo)">↩️ ' + (t.estado === "Entregada" ? "Deshacer la entrega" : t.abierto ? "Devolver al paso de antes" : "Volver a abrir el turno") + '</button>' : '') +
      '</div>');
    var on = function (id, f) { var b = G.q(v, id); if (b) b.onclick = f; };
    on("#mFicha", function () { v.remove(); G.abrirFicha(t.mascotaId); });
    on("#mPaso", function () { v.remove(); ejecutar(t, a.acc, null, refrescarTodo); });
    on("#mPaso2", function () { v.remove(); ejecutar(t, a.linkAcc, null, refrescarTodo); });
    on("#mCobrar", function () { v.remove(); if (typeof G.pantallaVender === "function") G.pantallaVender({ mascota: t.mascotaId, turno: t.id }); });
    on("#mWa", function () { v.remove(); if (t.estado === "Lista") api("/api/turno/avisado", { id: t.id }).then(refrescarTodo).catch(function () {}); else { marcarRecordado(t.id); setTimeout(refrescarTodo, 300); } });
    on("#mEditar", function () { v.remove(); hojaTurno({ turno: t.id }); });
    on("#mRepro", function () { v.remove(); hojaReprogramar(t); });
    on("#mNoVino", function () {
      if (!confirm("¿" + t.mascota + " no vino a la cita?")) return;
      api("/api/tur/novino", { id: t.id }).then(function () { v.remove(); G.toast("Quedó como \"no vino\""); refrescarTodo(); }, function (e) { G.toast(e.message, true); });
    });
    on("#mCancelar", function () { v.remove(); hojaCancelar(t); });
    on("#mAtras", function () {
      if (t.estado === "Entregada" && !confirm("¿Deshacer la entrega? Lo cobrado sale de su historial.")) return;
      api("/api/tur/devolver", { id: t.id }).then(function () { v.remove(); G.toast("Listo"); refrescarTodo(); }, function (e) { G.toast(e.message, true); });
    });
  }

  function hojaCancelar(t) {
    var v = G.hoja('<h2>🚫 Cancelar el turno de ' + esc(t.mascota) + '</h2><label>¿POR QUÉ?</label><div class="chips" style="flex-wrap:wrap">' +
      MOTIVOS.map(function (m) { return '<button class="chip mot" style="min-height:44px">' + esc(m) + '</button>'; }).join("") + '</div>' +
      '<input id="motivo" placeholder="Escribe el motivo" maxlength="120"><div class="acciones"><button class="btn b-pri" id="ok" style="background:var(--rojo)">🚫 Cancelar el turno</button></div>');
    G.todos(v, ".mot", function (b) { b.onclick = function () { G.q(v, "#motivo").value = b.textContent; }; });
    G.q(v, "#ok").onclick = function () {
      var m = G.q(v, "#motivo").value.trim();
      if (!m) { G.toast("Escribe por qué se cancela", true); return; }
      api("/api/tur/cancelar", { id: t.id, motivo: m }).then(function () { v.remove(); G.toast("Turno cancelado"); refrescarTodo(); }, function (e) { G.toast(e.message, true); });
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
        if (r.whatsapp) ofrecerCita(r);
        if (el("turCuerpo")) abrirDia(r.dia); else refrescarTodo();
      }, function (e) { G.toast(e.message, true); });
    };
  }
  /** Avisar la cita nueva: un toque (nunca se abre WhatsApp sin que lo toquen). */
  function ofrecerCita(r) {
    var v = G.hoja('<h2>📅 Cita ' + esc(diaBonito(r.dia)) + ' ' + esc(r.hora) + '</h2><a class="btn b-verde" id="avisar" style="text-align:center;text-decoration:none;background:#25d366" target="_blank" rel="noopener" href="' + esc(r.whatsapp) + '">💬 Avisarle al dueño por WhatsApp</a>' +
      '<button class="btn b-neu" id="luego" style="margin-top:8px">No hace falta</button>');
    G.q(v, "#avisar").onclick = function () { setTimeout(function () { v.remove(); }, 50); marcarRecordado(r.id); };
    G.q(v, "#luego").onclick = function () { v.remove(); };
  }

  // ---- llegó una mascota ----
  /** La hoja "Llegó una mascota": buscador + 📷. opc: { cliente, cita, dia }. */
  function llegada(opc) {
    opc = opc && typeof opc === "object" ? opc : {};
    ponerCss();
    var v = G.hoja('<h2>' + (opc.cita ? "📅 Agendar cita" : opc.cliente ? "➕ Llegó un cliente" : "➕ Llegó una mascota") + '</h2>' +
      '<div class="hoy-busca"><input class="buscar" id="lq" type="search" autocomplete="off" placeholder="🔍 Mascota, dueño o teléfono">' +
      '<button class="hoy-cam" id="lCam" aria-label="Buscar por foto">📷</button></div><div id="ll" class="tur-lista" style="margin-top:8px"></div>' +
      '<button class="btn b-neu" id="lNueva" style="margin-top:6px">➕ Es nueva: registrarla</button>');
    var inp = G.q(v, "#lq"), tm = null, n = 0, nuevaBtn = G.q(v, "#lNueva");
    var buscar = function () {
      var k = ++n, txt = inp.value.trim(), z = G.q(v, "#ll");
      nuevaBtn.className = "btn b-neu"; nuevaBtn.textContent = "➕ Es nueva: registrarla";
      if (!txt) { z.innerHTML = '<div class="vacio" style="padding:12px">Escribe el nombre de la mascota, del dueño o el teléfono.</div>'; return; }
      api("/api/buscar?q=" + encodeURIComponent(txt)).then(function (j) {
        if (k !== n || !v.parentNode) return;
        var l = (j.mascotas || []).slice(0, 20);
        z.innerHTML = l.map(function (m) {
          return '<button class="mrow" data-m="' + esc(m.id) + '">' + foto(m) + '<div class="n"><b>' + (m.alerta ? '⚠️ ' : '') + esc(m.nombre) + '</b>' +
            '<small>👤 ' + esc(m.dueno || "") + (m.desc ? ' · ' + esc(m.desc) : '') + '</small>' + (m.alerta ? '<small style="color:var(--rojo);font-weight:700">⚠️ ' + esc(m.alerta) + '</small>' : '') + '</div></button>';
        }).join("") || '<div class="vacio" style="padding:12px">No aparece «' + esc(txt) + '».</div>';
        if (!l.length) { nuevaBtn.className = "btn b-verde"; nuevaBtn.textContent = "➕ Es nueva: registrar a «" + txt.slice(0, 24) + "»"; }
        G.todos(z, "[data-m]", function (b) { b.onclick = function () { v.remove(); elegirMascota(+b.dataset.m || b.dataset.m, opc); }; });
      }, function (e) { if (k === n) z.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
    };
    inp.oninput = function () { clearTimeout(tm); tm = setTimeout(buscar, 300); };
    // 📷 sigue la llegada: la reconocida va a su turno (o a la cola, o a su cita), no a la ficha ni a Hoy
    G.q(v, "#lCam").onclick = function () { fotoLlegada(opc, function () { v.remove(); }); };
    nuevaBtn.onclick = function () { var t = inp.value.trim(); v.remove(); hojaNueva(opc, t); };
    buscar();
    setTimeout(function () { inp.focus(); }, 50);
  }
  /** Tomar (o escoger) la foto, buscar las parecidas con /api/reconocer y escoger aquí mismo. alAbrir() cierra la hoja de la llegada
   *  apenas hay foto (si se cancela la cámara, la llegada sigue abierta). La foto queda en S.captura: la ficha ofrece guardarla. */
  function fotoLlegada(opc, alAbrir) {
    if (typeof G.reducir !== "function") { G.toast("Este celular no puede buscar por foto aquí: busca por el nombre.", true); return; }
    var viejo = document.getElementById("fotoLlegadaInp"); if (viejo) viejo.remove();
    var inp = document.createElement("input"); inp.id = "fotoLlegadaInp"; inp.type = "file"; inp.accept = "image/*"; inp.setAttribute("capture", "environment"); inp.className = "oculto";
    document.body.appendChild(inp);
    inp.onchange = function () {
      var fl = inp.files && inp.files[0]; inp.remove(); if (!fl) return;
      if (alAbrir) alAbrir();
      var url = URL.createObjectURL(fl), im = new Image();
      im.onload = function () {
        var d = G.reducir(im, im.naturalWidth, im.naturalHeight); URL.revokeObjectURL(url);
        G.cargando("🔍 Buscando parecidas…");
        api("/api/reconocer", { foto: d, especie: S.especie }).then(function (j) {
          G.cargando(); S.captura = j.captura; S.capturaUrl = d; S.fotoDatos = d;
          parecidasLlegada(j, opc);
        }, function (e) { G.cargando(); G.toast(e.message, true); llegada(opc); });
      };
      im.onerror = function () { URL.revokeObjectURL(url); G.toast("No se pudo abrir esa foto", true); llegada(opc); };
      im.src = url;
    };
    inp.click();
  }
  function parecidasLlegada(j, opc) {
    var l = (j && j.mascotas) || [];
    var v = G.hoja('<h2>🔍 ¿Cuál es?</h2><div class="captura" style="margin-top:0"><img src="' + esc(S.capturaUrl || "") + '" alt=""><div>' +
      (l.length ? 'Las ' + l.length + ' más parecidas. <b>Toca la que es.</b>' : 'No hay mascotas con foto parecida.') + '</div></div>' +
      '<div class="tur-lista" id="pl">' + l.map(function (m) {
        return '<button class="mrow" data-m="' + esc(m.id) + '">' + foto(m) + '<div class="n"><b>' + (m.alerta ? '⚠️ ' : '') + esc(m.nombre) + '</b>' +
          '<small>👤 ' + esc(m.dueno || "") + (m.desc ? ' · ' + esc(m.desc) : '') + '</small>' +
          (typeof m.pct === "number" && m.pct >= 0 ?'<small style="font-weight:800;color:' + (m.pct >= 75 ? "var(--verde)" : m.pct >= 50 ? "var(--ambar)" : "var(--gris)") + '">' + esc(m.pct) + ' % parecida</small>' : '') +
          '</div></button>';
      }).join("") + '</div>' +
      '<button class="btn ' + (l.length ? "b-neu" : "b-verde") + '" id="plNueva" style="margin-top:8px">➕ Es nueva: registrarla</button>' +
      '<div class="dos" style="margin-top:8px"><button class="btn b-neu" id="plOtra">📷 Otra foto</button><button class="btn b-neu" id="plNom">🔍 Por el nombre</button></div>');
    G.todos(v, "[data-m]", function (b) { b.onclick = function () { v.remove(); elegirMascota(+b.dataset.m || b.dataset.m, opc); }; });
    G.q(v, "#plNueva").onclick = function () { v.remove(); hojaNueva(opc, ""); };
    G.q(v, "#plOtra").onclick = function () { fotoLlegada(opc, function () { v.remove(); }); };
    G.q(v, "#plNom").onclick = function () { v.remove(); llegada(opc); };
  }
  /** Se escogió la mascota: si ya está en la cola de hoy se muestra su turno; si no, el turno con lo de la última vez marcado. */
  function elegirMascota(id, opc) {
    G.cargando("Cargando…");
    var ficha = api("/api/mascota?id=" + encodeURIComponent(id)).catch(function () { return null; });
    var dia = opc.cita ? Promise.resolve(null) : api("/api/tur/dia").catch(function () { return null; });
    Promise.all([ficha, dia]).then(function (r) {
      G.cargando();
      var f = r[0], j = r[1];
      if (f) S.ficha = f;
      var t = j ? j.turnos.filter(function (x) { return String(x.mascotaId) === String(id) && x.abierto && (x.dia === j.dia || x.estado !== "Agendado"); })[0] : null;
      if (t) {
        guardar(t);
        if (t.estado === "Agendado") { hojaConCita(t); return; }
        G.toast((t.mascota || "Ya") + " ya está en la cola: " + String(t.nombreEstado || "").toLowerCase());
        menuTurno(t);
        return;
      }
      hojaTurno({ mascota: id, cita: !!opc.cita, dia: opc.dia || "", ficha: f });
    });
  }
  function hojaConCita(t) {
    var v = G.hoja('<h2>🕑 ' + esc(t.mascota) + ' tiene cita hoy' + (t.hora ? ' a las ' + esc(t.hora) : '') + '</h2><div class="nota" style="color:var(--gris)">' + esc(t.servicios) + ' · <b>' + esc(t.total) + '</b></div>' +
      '<button class="btn" id="cLlego" style="background:' + COLOR.EnEspera + ';color:#fff">✔ Llegó: ponerla en espera</button><button class="btn b-neu" id="cVer" style="margin-top:8px">Ver el turno</button>');
    G.q(v, "#cLlego").onclick = function () { v.remove(); ejecutar(t, "paso", null, refrescarTodo); };
    G.q(v, "#cVer").onclick = function () { v.remove(); menuTurno(t); };
  }
  /** Los servicios de la última visita (del historial de la ficha: cada servicio entregado queda con su día). */
  function ultimosServicios(f, servicios) {
    if (!f) return null;
    var porNombre = {};
    servicios.forEach(function (s) { porNombre[String(s.nombre).toLowerCase()] = s; });
    var h = f.historial || [], dia = null, l = [];
    for (var i = 0; i < h.length; i++) {
      var s = porNombre[String(h[i].tipo || "").toLowerCase()];
      if (!s) continue;
      if (dia === null) dia = h[i].fecha;
      if (h[i].fecha !== dia) break;
      if (l.indexOf(s) < 0) l.push(s);
    }
    if (!l.length) (f.ultimos || []).some(function (u) { var s = porNombre[String(u.tipo || "").toLowerCase()]; if (s) { l.push(s); dia = u.fecha; return true; } return false; });
    return l.length ? { lista: l, dia: dia } : null;
  }

  /**
   * Dar turno / agendar cita / corregir un turno (como DlgTurno). opc: {mascota, cita, dia, ficha, alGuardar} o {turno}.
   * Sin opc (desde la ficha, "Dar turno de baño") es para la mascota de la ficha.
   */
  function hojaTurno(opc) {
    opc = opc && typeof opc === "object" && (opc.mascota || opc.turno) ? opc : { mascota: S.ficha ? S.ficha.id : 0 };
    ponerCss();
    var conFicha = !opc.turno && !opc.ficha && !(S.ficha && String(S.ficha.id) === String(opc.mascota) && S.ficha.historial)
      ? api("/api/mascota?id=" + encodeURIComponent(opc.mascota)).catch(function () { return null; })
      : Promise.resolve(opc.ficha || (S.ficha && String(S.ficha.id) === String(opc.mascota) ? S.ficha : null));
    Promise.all([api("/api/tur/opciones?" + (opc.turno ? "turno=" + encodeURIComponent(opc.turno) : "mascota=" + encodeURIComponent(opc.mascota))), conFicha]).then(function (rr) {
      var o = rr[0], f = rr[1];
      var t = o.turno, editar = !!t, m = o.mascota;
      var verFecha = editar ? (t.conCita && t.estado === "Agendado") : true;
      var dia = editar ? t.dia : (opc.dia && opc.dia >= o.hoy ? opc.dia : (opc.cita ? sumarDias(o.hoy, 1) : o.hoy));
      var hora = editar ? t.hora : (dia === o.hoy ? o.horaSugerida : "09:00");
      var marcados = {}, ult = null;
      if (editar) (o.turnoServicios || []).forEach(function (s) { marcados[s.id] = s.precio; });
      else {
        ult = ultimosServicios(f, o.servicios);
        if (ult) ult.lista.forEach(function (s) { marcados[s.id] = null; });
        else if (o.servicios.length) marcados[o.servicios[0].id] = null;
      }
      var tam = m.tamano || (!editar && TAMANOS.indexOf(opc.tamano) >= 0 && o.tamanos.indexOf(opc.tamano) >= 0 ? opc.tamano : ""), masAbierto = editar && (t.encargadoId || t.nota);
      var v = G.hoja('<h2>' + (editar ? "✏️ Corregir el turno de " : "🛁 Turno para ") + esc(m.nombre) + '</h2>' +
        (m.alerta ? '<div class="aviso" style="background:var(--rcl);color:var(--rojo)">⚠️ ' + esc(m.alerta) + '</div>' : '') +
        '<label>TAMAÑO</label><div class="tur-tams" id="tams">' + o.tamanos.map(function (x) { return '<button class="chip" data-tam="' + esc(x) + '">' + esc(x) + '</button>'; }).join("") + '</div>' +
        (editar ? '' : '<label class="tur-sw"><input type="checkbox" id="otroDia"' + (opc.cita ? " checked" : "") + '> 📅 Es para otro día (cita)</label>') +
        '<div class="fila' + (verFecha && (editar ? t.conCita : opc.cita) ? '' : ' oculto') + '" id="cita"><div><label>DÍA</label><input id="cDia" type="date" value="' + dia + '" min="' + o.hoy + '"></div><div><label>HORA</label><select id="cHora">' + horas(hora) + '</select></div></div>' +
        '<label>SERVICIOS</label>' + (ult ? '<div class="tur-ult">🔁 Marcado lo de la última vez' + (ult.dia ? ' (' + esc(ult.dia) + ')' : '') + '</div>' : '') + '<div id="servs"></div>' +
        '<details class="tur-mas"' + (masAbierto ? " open" : "") + '><summary>＋ Quién lo atiende, nota o precio especial</summary><div>' +
        '<label>¿QUIÉN LO ATIENDE?</label><select id="enc"><option value="0">(el que lo empiece)</option>' + o.encargados.map(function (u) { return '<option value="' + u.id + '"' + (editar && t.encargadoId === u.id ? " selected" : "") + '>' + esc(u.nombre) + '</option>'; }).join("") + '</select>' +
        '<label>NOTA</label><input id="nota" placeholder="Corte tipo cachorro, moño…" value="' + esc(editar ? t.nota : "") + '">' +
        '<label style="display:flex;gap:8px;align-items:center;font-weight:600;margin-top:10px"><input type="checkbox" id="esp" style="width:22px;height:22px;flex:none"> ⭐ Que los precios cambiados queden como precio especial de ' + esc(m.nombre) + '</label>' +
        '</div></details>' +
        '<div class="tur-total" id="tot"></div><button class="btn b-verde" id="ok"></button>');
      var precioDe = function (s) { if (s.especial) return s.precioEspecial; return tam === "Pequeño" ? s.p : tam === "Grande" ? s.g : tam === "Gigante" ? s.xg : s.m; };
      var esCita = function () { return editar ? t.conCita : G.q(v, "#otroDia").checked; };
      var textoBoton = function () { G.q(v, "#ok").textContent = editar ? "💾 Guardar los cambios" : esCita() ? "📅 Agendar la cita" : "✅ Poner en espera"; };
      var pintarTams = function () { G.todos(v, "[data-tam]", function (b) { b.classList.toggle("on", b.dataset.tam === tam); }); };
      var total = function () {
        var s = 0;
        G.todos(v, ".sChk", function (c) { c.closest(".tur-serv").classList.toggle("on", c.checked); if (c.checked) s += G.num(G.q(v, '.sPre[data-id="' + c.dataset.id + '"]').value); });
        G.q(v, "#tot").textContent = "Total " + G.plata(s);
      };
      var pintar = function (primera) {
        var antes = {};
        if (!primera) G.todos(v, ".sChk", function (c) { var pr = G.q(v, '.sPre[data-id="' + c.dataset.id + '"]'); antes[c.dataset.id] = { chk: c.checked, tocado: pr.dataset.tocado === "1", valor: pr.value }; });
        G.q(v, "#servs").innerHTML = o.servicios.map(function (s) {
          var a = antes[s.id], ya = primera && marcados[s.id] !== undefined, fijo = ya && marcados[s.id] !== null;
          var chk = primera ? ya : !!(a && a.chk), tocado = fijo || !!(a && a.tocado);
          var valor = fijo ? marcados[s.id] : (a && a.tocado ? G.num(a.valor) : precioDe(s));
          return '<label class="tur-serv"><input type="checkbox" class="sChk" data-id="' + s.id + '"' + (chk ? " checked" : "") + '>' +
            '<div class="n"><b>' + esc(s.nombre) + '</b><small>' + (s.especial ? "⭐ precio especial" : "precio " + (tam || "mediano").toLowerCase()) + '</small></div>' +
            '<input class="sPre" data-id="' + s.id + '"' + (tocado ? ' data-tocado="1"' : '') + ' inputmode="numeric" value="' + G.plata(valor) + '" aria-label="Precio de ' + esc(s.nombre) + '"></label>';
        }).join("") || '<div class="vacio">No hay servicios. Créalos en Más → Servicios y precios.</div>';
        G.todos(v, ".sChk", function (c) { c.onchange = total; });
        G.todos(v, ".sPre", function (x) {
          x.oninput = function () { var n = G.num(x.value); x.value = n ? G.plata(n) : ""; x.dataset.tocado = "1"; G.q(v, '.sChk[data-id="' + x.dataset.id + '"]').checked = true; total(); };
        });
        total();
      };
      G.todos(v, "[data-tam]", function (b) { b.onclick = function () { tam = tam === b.dataset.tam ? "" : b.dataset.tam; pintarTams(); pintar(false); }; });
      var od = G.q(v, "#otroDia");
      if (od) od.onchange = function () {
        G.q(v, "#cita").classList.toggle("oculto", !esCita());
        if (esCita() && G.q(v, "#cDia").value === o.hoy && !opc.dia) { G.q(v, "#cDia").value = sumarDias(o.hoy, 1); G.q(v, "#cHora").innerHTML = horas("09:00"); }
        textoBoton();
      };
      pintarTams(); pintar(true); textoBoton();
      G.q(v, "#ok").onclick = function () {
        var servicios = [], b = this;
        G.todos(v, ".sChk", function (c) { if (c.checked) servicios.push({ id: +c.dataset.id, precio: String(G.num(G.q(v, '.sPre[data-id="' + c.dataset.id + '"]').value)) }); });
        if (!servicios.length) { G.toast("Escoge al menos un servicio", true); return; }
        var datos = { mascota: m.id, tamano: tam, servicios: servicios, encargado: +G.q(v, "#enc").value, nota: G.q(v, "#nota").value,
          especiales: G.q(v, "#esp").checked ? "1" : "0" };
        if (editar) { datos.id = t.id; if (verFecha) { datos.fecha = G.q(v, "#cDia").value; datos.hora = G.q(v, "#cHora").value; } }
        else { datos.cita = esCita() ? "1" : "0"; datos.fecha = G.q(v, "#cDia").value; datos.hora = G.q(v, "#cHora").value; }
        b.disabled = true;
        api(editar ? "/api/tur/editar" : "/api/tur/nuevo", datos).then(function (r) {
          v.remove(); G.vibrar(); G.toast("✔ " + r.mascota + ": " + (editar ? "turno corregido" : String(r.nombreEstado || "").toLowerCase() + (r.conCita ? " · " + diaBonito(r.dia) + " " + r.hora : "")));
          despuesDeGuardar(r, opc);
        }, function (e) { b.disabled = false; G.toast(e.message, true); });
      };
    }, function (e) { G.toast(e.message, true); });
  }
  /** Después de dar o corregir un turno: se queda donde estaba (Turnos, Hoy) y lo refresca; desde otra parte abre Turnos. */
  function despuesDeGuardar(r, opc) {
    if (opc && typeof opc.alGuardar === "function") { opc.alGuardar(r); return; }
    if (el("turCuerpo")) {
      if (S.turnosTab !== "dia") { refrescar(); return; }
      if (r.conCita && r.dia !== diaActual()) abrirDia(r.dia); else cargarTurnos();
      return;
    }
    if (el("hoy")) { refrescarTodo(); return; }
    G.pantallaTurnos(r.conCita ? r.dia : hoyISO(0), "dia");
  }

  // ---- mascota nueva (corto) ----
  /** Formulario corto para la que llega por primera vez: foto (si quiere), nombre, especie, celular, alerta. Guarda y la pone en espera. */
  function hojaNueva(opc, texto) {
    opc = opc && typeof opc === "object" ? opc : {};
    ponerCss();
    texto = String(texto || "").trim();
    var esTel = /^[\d\s+()-]{5,}$/.test(texto), especie = S.especie || "Perro", tam = "";
    var v = G.hoja('<h2>➕ Mascota nueva</h2><div class="tur-foto" id="nfFoto"></div><input type="file" id="nfArch" accept="image/*" capture="environment" class="oculto">' +
      '<label>NOMBRE DE LA MASCOTA</label><input id="nom" autocomplete="off" value="' + esc(esTel ? "" : texto) + '">' +
      '<label>ES UN…</label><div class="tur-esp"><button data-esp="Perro">🐶 Perro</button><button data-esp="Gato">🐱 Gato</button><button data-esp="Otro">🐾 Otro</button></div>' +
      (opc.cita ? '' : '<label>TAMAÑO (para el precio)</label><div class="tur-tams">' + TAMANOS.map(function (x) { return '<button class="chip" data-tam="' + x + '">' + x + '</button>'; }).join("") + '</div>') +
      '<label>CELULAR DEL DUEÑO</label><input id="tel" inputmode="tel" autocomplete="off" value="' + esc(esTel ? texto : "") + '"><div class="nota" id="ya"></div>' +
      '<label>NOMBRE DEL DUEÑO</label><input id="due" autocomplete="off">' +
      '<label>⚠️ ALERTA (muerde, alérgico…)</label><input id="alerta" autocomplete="off">' +
      '<details class="tur-mas"><summary>＋ Más datos (raza, color)</summary><div><label>RAZA</label><input id="raza"><label>COLOR</label><input id="color"></div></details>' +
      '<br><button class="btn b-verde" id="ok">' + (opc.cita ? "💾 Guardar y agendar la cita" : "💾 Guardar y escoger el servicio") + '</button>');
    var pintarFoto = function () {
      var z = G.q(v, "#nfFoto"); if (!z) return;
      z.innerHTML = S.captura && S.capturaUrl ? '<img src="' + esc(S.capturaUrl) + '" alt=""><button class="btn b-neu" id="nfOtra">📷 Otra foto</button>'
        : '<button class="btn b-neu" id="nfOtra">📷 Tomarle una foto (si quieres)</button>';
      G.q(v, "#nfOtra").onclick = function () { G.q(v, "#nfArch").click(); };
    };
    pintarFoto();
    G.q(v, "#nfArch").onchange = function () {
      var fl = this.files && this.files[0]; this.value = "";
      if (!fl || typeof G.reducir !== "function") return;
      var url = URL.createObjectURL(fl), im = new Image();
      im.onload = function () {
        var d = G.reducir(im, im.naturalWidth, im.naturalHeight); URL.revokeObjectURL(url);
        G.cargando("Guardando la foto…");
        api("/api/reconocer", { foto: d, especie: especie }).then(function (j) { G.cargando(); S.captura = j.captura; S.capturaUrl = d; pintarFoto(); },
          function (e) { G.cargando(); G.toast(e.message, true); });
      };
      im.onerror = function () { G.toast("No se pudo abrir esa foto", true); };
      im.src = url;
    };
    var pintarEsp = function () { G.todos(v, "[data-esp]", function (b) { b.classList.toggle("on", b.dataset.esp === especie); }); };
    G.todos(v, "[data-esp]", function (b) { b.onclick = function () { especie = b.dataset.esp; pintarEsp(); }; });
    if (["Perro", "Gato", "Otro"].indexOf(especie) < 0) especie = "Perro";
    pintarEsp();
    var pintarTam = function () { G.todos(v, "[data-tam]", function (b) { b.classList.toggle("on", b.dataset.tam === tam); }); };
    G.todos(v, "[data-tam]", function (b) { b.onclick = function () { tam = tam === b.dataset.tam ? "" : b.dataset.tam; pintarTam(); }; });
    var tel = G.q(v, "#tel"), tmT = null;
    var verDueno = function () {
      api("/api/dueno?tel=" + encodeURIComponent(tel.value)).then(function (j) {
        if (!v.parentNode) return;
        G.q(v, "#ya").textContent = j.existe ? "✔ Ya es cliente: " + j.nombre + (j.mascotas && j.mascotas.length ? " (trae a " + j.mascotas.join(", ") + ")" : "") : "";
        if (j.existe) G.q(v, "#due").value = j.nombre;
      }).catch(function () {});
    };
    tel.oninput = function () { clearTimeout(tmT); tmT = setTimeout(verDueno, 400); };
    if (tel.value) verDueno();
    G.q(v, "#ok").onclick = function () {
      var b = this;
      if (!G.q(v, "#nom").value.trim()) { G.toast("Escribe el nombre de la mascota", true); G.q(v, "#nom").focus(); return; }
      b.disabled = true;
      api("/api/mascota/nueva", { captura: S.captura, nombre: G.q(v, "#nom").value, especie: especie, raza: G.q(v, "#raza").value, color: G.q(v, "#color").value,
        alerta: G.q(v, "#alerta").value, telefono: tel.value, dueno: G.q(v, "#due").value }).then(function (j) {
        v.remove(); S.captura = null; S.ficha = j;
        if (opc.cita) G.toast("✔ " + j.nombre + " registrada");
        if (opc.cita) { hojaTurno({ mascota: j.id, cita: true, dia: opc.dia || "", ficha: j, tamano: tam }); return; }
        // se ESCOGE el servicio: la hoja del turno sale con el más común marcado y el tamaño que se puso aquí
        G.toast("✔ " + j.nombre + " registrada · escoge el servicio y ponla en espera");
        hojaTurno({ mascota: j.id, ficha: j, tamano: tam });
      }, function (e) { b.disabled = false; G.toast(e.message, true); });
    };
    setTimeout(function () { var x = G.q(v, texto && !esTel ? "#tel" : "#nom"); if (x) x.focus(); }, 60);
  }
  // ---- pestaña Semana ----
  function pintarSemana(z) {
    S.turnosSemana = S.turnosSemana || hoyISO(0);
    z.innerHTML = '<div class="dia-hoy"><button id="sAntes" aria-label="Semana anterior">◀</button><b id="sTit"></b><button id="sDesp" aria-label="Semana siguiente">▶</button></div>' +
      '<div class="tur-res" id="sRes"></div><div id="semana"><div class="vacio">Cargando…</div></div><button class="fab" id="sCita">📅 Agendar cita</button>';
    el("sAntes").onclick = function () { S.turnosSemana = sumarDias(S.turnosSemana, -7); cargarSemana(); };
    el("sDesp").onclick = function () { S.turnosSemana = sumarDias(S.turnosSemana, 7); cargarSemana(); };
    el("sCita").onclick = function () { llegada({ cita: true }); };
    cargarSemana();
  }
  function cargarSemana() {
    var n = ++nPedido, desde = S.turnosSemana || hoyISO(0);
    var tit = el("sTit"); if (tit) tit.textContent = desde === hoyISO(0) ? "Desde hoy" : "Desde " + tituloDia(desde).toLowerCase();
    var sr = el("sRes");
    if (sr) { sr.innerHTML = desde === hoyISO(0) ? "Toca un día para ver su cola." : '<button id="sHoy">Volver a hoy</button>'; var sh = el("sHoy"); if (sh) sh.onclick = function () { S.turnosSemana = hoyISO(0); cargarSemana(); }; }
    api("/api/tur/semana?desde=" + encodeURIComponent(desde)).then(function (j) {
      var z = el("semana"); if (!z || n !== nPedido) return;
      z.innerHTML = j.dias.map(function (d) {
        return '<button class="card dia" data-dia="' + esc(d.dia) + '" style="display:block;width:100%;text-align:left;color:var(--osc);margin-top:10px;padding:12px;' + (d.hoy ? 'border:2px solid #2563eb' : '') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:17px">' + esc(mayus(d.titulo)) + '</b>' +
          '<span style="color:var(--gris);white-space:nowrap">' + (d.turnos ? d.turnos + (d.turnos === 1 ? " turno" : " turnos") + ' · ' + esc(d.total) : "Libre") + '</span></div>' +
          d.lista.map(function (t) {
            return '<div style="display:flex;gap:8px;align-items:center;margin-top:6px;padding:6px 8px;border-left:4px solid ' + colorDe(t.estado) + ';background:var(--fondo);border-radius:8px' + (t.estado === "Cancelada" || t.estado === "NoVino" ? ';opacity:.6' : '') + '">' +
              '<div style="flex:1;min-width:0"><b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + (t.conCita ? '🕑 ' + esc(t.hora) + ' · ' : '') + G.emoji(t.especie) + ' ' + esc(t.mascota) + '</b>' +
              '<small style="display:block;color:var(--gris);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(t.nombreEstado) + ' · ' + esc(t.servicios) + '</small></div><b style="white-space:nowrap">' + esc(t.total) + '</b></div>';
          }).join("") + '</button>';
      }).join("");
      G.todos(z, ".dia", function (c) { c.onclick = function () { abrirDia(c.dataset.dia); window.scrollTo(0, 0); }; });
    }, function (e) { var z = el("semana"); if (z) z.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }

  // ---- pestaña Recordar (lo "ya recordado" se anota solo en este celular) ----
  function leerRec() { try { return JSON.parse(localStorage.getItem(CLAVE_REC) || "{}") || {}; } catch (e) { return {}; } }
  function recordado(id) { return !!leerRec()[id]; }
  function marcarRecordado(id) {
    var r = leerRec(), lim = Date.now() - 20 * 86400000;
    Object.keys(r).forEach(function (k) { if (r[k] < lim) delete r[k]; });
    r[id] = Date.now();
    try { localStorage.setItem(CLAVE_REC, JSON.stringify(r)); } catch (e) {}
  }
  function pintarRecordar(z) {
    z.innerHTML = '<div class="dia-hoy"><button id="rAntes" aria-label="Día anterior">◀</button><b id="rDia"></b><button id="rDesp" aria-label="Día siguiente">▶</button></div>' +
      '<div class="tur-res" id="rRes"></div><div id="recs"><div class="vacio">Cargando…</div></div>';
    var mover = function (n) { S.turnosRec = sumarDias(S.turnosRec || hoyISO(1), n); if (S.turnosRec === hoyISO(1)) S.turnosRec = ""; cargarRec(false); };
    el("rAntes").onclick = function () { mover(-1); };
    el("rDesp").onclick = function () { mover(1); };
    cargarRec(false);
  }
  /** bajar = true: después de volver de WhatsApp, lleva la vista a la siguiente que falta. */
  function cargarRec(bajar) {
    var n = ++nPedido;
    var rd = el("rDia"); if (rd) rd.textContent = tituloDia(S.turnosRec || hoyISO(1));
    api("/api/tur/recordatorios" + (S.turnosRec ? "?dia=" + encodeURIComponent(S.turnosRec) : "")).then(function (j) {
      var z = el("recs"); if (!z || n !== nPedido) return;
      S.turnosRec = j.manana ? "" : j.dia;
      if (rd) rd.textContent = tituloDia(j.dia);
      var falta = j.citas.filter(function (c) { return c.whatsapp && !recordado(c.id); });
      var rr = el("rRes");
      if (rr) rr.innerHTML = j.citas.length ? (falta.length ? "Faltan <b>" + falta.length + "</b> de " + j.citas.length + " por recordar. Toca 💬: se abre WhatsApp con el mensaje listo." : "✔ Ya les recordaste a todos.") +
        (j.manana ? "" : ' <button id="rMan">Mañana</button>') : (j.manana ? "" : '<button id="rMan">Ir a mañana</button>');
      var rm = el("rMan"); if (rm) rm.onclick = function () { S.turnosRec = ""; cargarRec(false); };
      var sig = falta.length ? falta[0].id : null;
      z.innerHTML = j.citas.length ? j.citas.map(function (c) {
        var ya = recordado(c.id);
        return '<div class="tc' + (c.id === sig ? ' tur-sig' : '') + '" id="rc' + esc(c.id) + '" style="border-left-color:' + (ya ? "#94a3b8" : "#25d366") + (ya ? ';opacity:.75' : '') + '"><div class="arr" style="cursor:default">' + foto(c) +
          '<div class="n"><b>🕑 ' + esc(c.hora) + ' · ' + esc(c.mascota) + '</b><small>👤 ' + esc(c.dueno) + (c.telefono ? ' · ' + esc(c.telefono) : '') + '</small><small>' + esc(c.servicios) + '</small></div></div>' +
          '<div class="botones">' + (c.whatsapp ? '<a class="paso-ancho wr" data-id="' + esc(c.id) + '" href="' + esc(c.whatsapp) + '" target="_blank" rel="noopener" style="width:100%;' +
            (ya ? 'background:#fff;color:#16a34a;border:1.5px solid #16a34a">✔ Recordado · mandar otra vez' : 'background:#25d366">💬 Recordar') + '</a>'
            : '<div class="vacio" style="padding:8px;color:var(--rojo)">Sin celular para avisarle</div>') + '</div></div>';
      }).join("") : '<div class="vacio">No hay citas ' + esc(j.manana ? "mañana" : "ese día") + '.</div>';
      G.todos(z, ".wr", function (a) { a.onclick = function () { marcarRecordado(a.dataset.id); S.turRecVolver = true; setTimeout(function () { if (el("recs")) cargarRec(true); }, 600); }; });
      if (bajar && sig != null) { var x = el("rc" + sig); if (x && x.scrollIntoView) x.scrollIntoView({ block: "center", behavior: "smooth" }); }
    }, function (e) { var z = el("recs"); if (z) z.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }
  // al volver de WhatsApp (o a la página), se recarga lo que se ve
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible") return;
    if (el("recs")) { var b = !!S.turRecVolver; S.turRecVolver = false; cargarRec(b); }
    else if (el("tablero") && enVivo()) cargarTurnos();
  });

  // reemplaza las del tablero de celular.html (las llaman irA("turnos"), la ficha y el aviso de cambios del motor)
  G.pantallaTurnos = pantallaTurnos;
  G.cargarTurnos = refrescar;
  G.menuTurno = menuTurno;
  G.hojaTurno = hojaTurno;
  G.CelTurnos = { boton: boton, enlazar: enlazar, llegada: llegada, nueva: hojaNueva, viejos: hojaViejos, accion: accionDe };
  if (G.CelMenu) {
    G.CelMenu.push({ k: "tur-semana", icono: "🗓️", texto: "Turnos de la semana", dentroDe: "turnos", abrir: function () { G.pantallaTurnos("", "semana"); } });
    G.CelMenu.push({ k: "tur-recordar", icono: "💬", texto: "Recordar citas", dentroDe: "turnos", abrir: function () { S.turnosRec = ""; G.pantallaTurnos("", "recordar"); } });
  }
})();
