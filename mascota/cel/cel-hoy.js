// MascotaFácil · cel-hoy.js — el inicio "Hoy" del celular, distinto según quién entra (Web/celular.html lo carga de ÚLTIMO).
//   · Peluquero / veterinario: MI COLA (lo que estoy bañando, la espera —la más vieja primero—, las listas y las citas que faltan).
//   · Recepción (y todo rol que no se reconozca): la caja, [Llegó un cliente] [Cobrar], la cola del día en el orden del trabajo
//     (listas para recoger primero) y lo pendiente (recordar las citas de mañana, entregados sin pagar, turnos viejos).
//   · Dueño (Admin): cómo va el día (vendido con % contra ayer, caja, te deben, gastos), la franja de turnos, lo último que se
//     vendió y lo pendiente; con un chip puede ver la vista de recepción.
// Arriba, para todos: el buscador (mascota, dueño o teléfono) y el 📷, que abre la cámara en una hoja.
// Solo LEE rutas que ya existen (/api/tur/dia o /api/turnos, /api/cajas, /api/caja/resumen, /api/vender, /api/tur/recordatorios,
// /api/cartera, /api/gi/informe o /api/informe, /api/ventas, /api/buscar, /api/mascota) y para los pasos usa /api/turno/paso,
// /api/turno/avisado y /api/caja/abrir con lo mismo que manda celular.html: funciona igual por el WiFi y por internet.
// Cada parte se pide en paralelo y se pinta cuando llega; si una falla, las demás siguen.
//
// GANCHOS que pueden dar las otras secciones (si no están, Hoy usa lo suyo):
//   window.CelTurnos.boton(t, alCambiar, { compacto })  → un HTMLElement con EL botón del paso de ese turno (Empezar / Lista y
//        avisar / Entregar y cobrar…), ya con su onclick; al terminar llama alCambiar(). null = Hoy pone el suyo.
//        compacto = true cuando va en un renglón del buscador (que no sea ancho). El "💬 Avisar" de las listas lo pone Hoy.
//   window.CelTurnos.llegada({ cliente })  → la hoja "Llegó una mascota" (cliente = true: la abre recepción).
//   window.CelCobro.entregarYCobrar(t, alTerminar)  → entregar y cobrar ese baño (si no está: Cobrar con la mascota y el turno).
// Lo que deja: window.CelHoy = { refrescar(soloTurnos), llegada(), camara(), resultadoFoto() } y reemplaza window.inicio.
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  if (typeof document === "undefined" || !G.api || !G.cabecera || !G.S) return;
  var S = G.S, esc = G.esc, plata = G.plata, api = G.api;
  var COLOR = { Agendado: "#2563eb", EnEspera: "#d97706", Banando: "#7c3aed", Lista: "#16a34a", Entregada: "#64748b" };
  var MARCA = { Agendado: "🕑 cita", EnEspera: "⏳ en espera", Banando: "🛁 bañándose", Lista: "✅ lista" };
  var CLAVE_MIOS = "mc_hoy_mios", CLAVE_VISTA = "mc_hoy_vista", CLAVE_REC = "mc_tur_recordado";
  var H = { t: {}, turnos: null, hoyTurnos: null, dia: "", pend: {}, reloj: null, vistoRes: null };

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return null; }
  function el(id) { return document.getElementById(id); }
  function vivo() { return !!el("hoy"); }
  /** Un pedido por parte: si la pantalla se volvió a pintar, lo que llega tarde no se pinta. */
  function turno(k) { H.t[k] = (H.t[k] || 0) + 1; var n = H.t[k]; return function () { return H.t[k] === n && vivo(); }; }
  function hoy() { return G.hoyISO(0); }
  function sumar(dia, n) { var d = new Date(dia + "T12:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  function tituloDia(d) {
    if (d === hoy()) return "Hoy"; if (d === G.hoyISO(-1)) return "Ayer"; if (d === G.hoyISO(1)) return "Mañana";
    var f = new Date(d + "T12:00"); return DIAS[f.getDay()] + " " + ("0" + f.getDate()).slice(-2) + "/" + ("0" + (f.getMonth() + 1)).slice(-2);
  }
  /** La vista de Hoy: 'admin', 'recepcion' o 'peluquero'. El dueño puede escoger ver la de recepción (se recuerda en el celular). */
  function vista() { var v = G.vistaRol(); return v === "admin" && ls(CLAVE_VISTA) === "recepcion" ? "recepcion" : v; }
  function esDueno() { return G.vistaRol() === "admin"; }
  function foto(f, especie, lado) { var u = G.imgSrc(f, lado || 120); return u ? '<img loading="lazy" src="' + esc(u) + '" alt="">' : '<div class="sf">' + G.emoji(especie) + '</div>'; }

  // ======================= la pantalla =======================
  function inicioHoy() {
    G.apagarCamara();
    S.ficha = null;
    todosLosVelos(".velo-cam");
    var v = vista(), nombre = S.yo ? S.yo.nombre : "";
    if (!H.dia || !esDueno()) H.dia = hoy();
    G.app.innerHTML = G.cabecera("🐾 MascotaFácil", nombre, false) + '<main class="hoy" id="hoy">' +
      '<div class="hoy-busca"><input class="buscar" id="buscar" type="search" autocomplete="off" enterkeyhint="search" placeholder="🔍 Mascota, dueño o teléfono" value="' + esc(S.buscar || "") + '">' +
      '<button class="hoy-cam" id="hoyCam" aria-label="Buscar por foto">📷</button></div>' +
      (S.resultado && S.capturaUrl ? '<button class="link" id="hoyVerFoto" style="margin:8px 4px 0;min-height:36px">🔍 Ver las parecidas a la última foto</button>' : '') +
      '<div id="hoyRes"></div><div id="hoyCuerpo">' + esqueleto(v) + '</div>' +
      // peluquero y dueño (vista admin): el botón flotante; recepción ya lo tiene grande arriba. El espacio de abajo es para que no tape lo último.
      (v === "peluquero" || v === "admin" ? '<div style="height:64px"></div></main><button class="fab" id="hoyLlego">➕ Llegó una mascota</button>' : '</main>');
    enlazarArriba();
    enlazarEsqueleto(v);
    cargar(v, false);
    ponerReloj();
    if (S.buscar) buscarHoy();
    if (S.resultado && S.capturaUrl && H.vistoRes !== S.resultado) { H.vistoRes = S.resultado; resultadoFoto(); }
  }
  function esqueleto(v) {
    if (v === "peluquero")
      return '<div id="hMios"></div><div id="hOtros"></div><div id="hCola"><div class="vacio">Cargando la cola…</div></div>';
    if (v === "recepcion")
      return (esDueno() ? '<div class="chips"><button class="chip" id="hVista">📊 Ver cómo va el día</button></div>' : '') +
        '<div id="hCaja"></div><div class="dos"><button class="btn b-verde" id="hLlego">➕ Llegó un cliente</button><button class="btn b-pri" id="hCobrar">💵 Cobrar</button></div>' +
        '<div id="hCola"><div class="vacio">Cargando la cola…</div></div><div id="hPend"></div>';
    return '<div class="dia-hoy"><button id="hAntes" aria-label="Día anterior">◀</button><b id="hDia">' + esc(tituloDia(H.dia)) + '</b><button id="hDesp" aria-label="Día siguiente">▶</button></div>' +
      '<div class="kpi4"><button id="kV"><small>VENDIDO</small><b>…</b><i></i></button><button id="kC"><small>EN LAS CAJAS</small><b>…</b><i></i></button>' +
      '<button id="kD"><small>TE DEBEN</small><b>…</b><i></i></button><button id="kG"><small>GASTOS</small><b>…</b><i></i></button></div>' +
      '<div id="hTurF"></div><div id="hUlt"></div><div id="hPend"></div>' +
      '<div class="chips"><button class="chip" id="hVista">🛎️ Ver como recepción</button></div>';
  }
  function enlazarArriba() {
    var bus = el("buscar"), t = null;
    bus.oninput = function () { clearTimeout(t); t = setTimeout(function () { S.buscar = bus.value.trim(); buscarHoy(); }, 300); };
    bus.onkeydown = function (e) { if (e.key === "Enter") { clearTimeout(t); S.buscar = bus.value.trim(); buscarHoy(); bus.blur(); } };
    el("hoyCam").onclick = camara;
    var vf = el("hoyVerFoto"); if (vf) vf.onclick = resultadoFoto;
    var ll = el("hoyLlego"); if (ll) ll.onclick = function () { llegada(false); };
  }
  function enlazarEsqueleto(v) {
    var hv = el("hVista"); if (hv) hv.onclick = function () { ls(CLAVE_VISTA, vista() === "recepcion" ? null : "recepcion"); inicioHoy(); };
    var ll = el("hLlego"); if (ll) ll.onclick = function () { llegada(true); };
    var co = el("hCobrar"); if (co) co.onclick = function () { G.irA("vender"); };
    if (v === "admin") {
      el("hAntes").onclick = function () { H.dia = sumar(H.dia, -1); inicioHoy(); };
      el("hDesp").onclick = function () { H.dia = sumar(H.dia, 1); inicioHoy(); };
      el("kV").onclick = function () { G.pantallaVentas(H.dia); };
      el("kC").onclick = function () { G.irA("caja"); };
      el("kD").onclick = function () { G.irA("cartera"); };
      el("kG").onclick = function () { G.pantallaGastos({ desde: H.dia, hasta: H.dia }); };
    }
  }
  function cargar(v, soloTurnos) {
    cargarTurnos(v);
    if (soloTurnos) return;
    if (v === "recepcion") cargarCaja();
    if (v !== "peluquero") cargarPendientes();
    if (v === "admin") { cargarInforme(); cargarCajasDueno(); cargarCartera(); cargarUltimo(); }
  }
  function refrescar(soloTurnos) { if (vivo()) cargar(vista(), !!soloTurnos); }
  function ponerReloj() {
    if (H.reloj) clearInterval(H.reloj);
    H.reloj = setInterval(function () {
      if (!vivo()) { clearInterval(H.reloj); H.reloj = null; return; }
      if (document.hidden || document.querySelector(".velo") || document.activeElement === el("buscar")) return;
      refrescar(true);   // la cola cada 20 s; el tablero del dueño NO (solo su franja de turnos)
    }, 20000);
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && vivo() && !document.querySelector(".velo")) refrescar(true); });

  // ======================= turnos =======================
  function pedirTurnos(dia) {
    var q = dia && dia !== hoy() ? "?dia=" + encodeURIComponent(dia) : "";
    return api("/api/tur/dia" + q).catch(function () { return api("/api/turnos" + q); });
  }
  function cargarTurnos(v) {
    var ok = turno("turnos"), dia = v === "admin" ? H.dia : hoy();
    pedirTurnos(dia).then(function (j) {
      if (!ok()) return;
      H.turnos = j;
      if (j.hoy) H.hoyTurnos = j;
      if (v === "admin") pintarFranjaTurnos(j); else pintarCola(v, j);
      H.pend.otros = otrosDias(j);
      pintarPendientes();
      if (S.buscar) marcarResultados();
    }, function (e) {
      if (!ok()) return;
      var c = el(v === "admin" ? "hTurF" : "hCola"); if (c) c.innerHTML = '<div class="vacio">No se pudo traer la cola: ' + esc(e.message) + '</div>';
    });
  }
  function diaDe(t) { return t.dia || (t.fecha ? String(t.fecha).slice(0, 10) : ""); }
  function esViejo(t, j) { var d = diaDe(t); return t.abierto && (d ? d < j.dia : /^📅 del/.test(t.info || "")); }
  function otrosDias(j) { return j && j.hoy ? j.turnos.filter(function (t) { return esViejo(t, j); }) : []; }
  /** "Solo los míos" se puede si la sesión trae el id y los turnos traen encargadoId (/api/tur/dia). */
  function puedeMios(j) { return !!(S.yo && S.yo.id && j.turnos.some(function (t) { return t.encargadoId !== undefined; })); }
  function soloMios(j) { return puedeMios(j) && ls(CLAVE_MIOS) !== "0"; }
  function esMio(t) { return !t.encargadoId || Number(t.encargadoId) === Number(S.yo.id); }

  function pintarCola(v, j) {
    var cola = el("hCola"); if (!cola) return;
    var hoyL = j.turnos.filter(function (t) { return t.abierto && !esViejo(t, j); });
    var mios = v === "peluquero" && soloMios(j);
    if (mios) hoyL = hoyL.filter(esMio);
    var de = function (e) { return hoyL.filter(function (t) { return t.estado === e; }); };
    var bloques = v === "peluquero"
      ? [["Banando", mios ? "✂️ Bañando yo" : "🛁 Bañándose"], ["EnEspera", "⏳ En espera"], ["Lista", "✅ Listas"], ["Agendado", "🕑 Citas que faltan hoy", true]]
      : [["Lista", "✅ Listas para recoger"], ["EnEspera", "⏳ En espera"], ["Banando", "🛁 Bañándose"], ["Agendado", "📅 Próximas citas"]];
    var html = "", hay = 0;
    bloques.forEach(function (b) {
      var l = de(b[0]); if (!l.length) return;
      hay += l.length;
      var t = '<div class="titulo" style="color:' + COLOR[b[0]] + '">' + esc(b[1]) + ' (' + l.length + ')</div>' + l.map(tarjeta).join("");
      html += b[2] ? '<details><summary>' + esc(b[1]) + ' (' + l.length + ')</summary><div>' + l.map(tarjeta).join("") + '</div></details>' : t;
    });
    cola.innerHTML = html || '<div class="vacio">' + (mios ? 'No tienes nada en la cola. 🎉<br>Toca "Todos" para ver lo de los demás.' : 'No hay nadie en la cola de hoy. 🎉') + '</div>';
    enlazarTarjetas(cola, hoyL);
    // chip "Solo los míos / Todos" y franja de los de otros días (peluquero)
    var hm = el("hMios");
    if (hm) {
      hm.innerHTML = puedeMios(j) ? '<div class="chips"><button class="chip' + (mios ? " on" : "") + '" data-mios="1">✂️ Solo los míos</button><button class="chip' + (mios ? "" : " on") + '" data-mios="0">👥 Todos</button></div>' : '';
      G.todos(hm, "[data-mios]", function (b) { b.onclick = function () { ls(CLAVE_MIOS, b.dataset.mios); pintarCola(v, j); }; });
    }
    var ho = el("hOtros");
    if (ho) {
      var viejos = otrosDias(j);
      ho.innerHTML = viejos.length ? franja("ambar", "⚠️ " + viejos.length + (viejos.length === 1 ? " turno de otro día sin cerrar" : " turnos de otros días sin cerrar"), "Resolver", "hOtrosB") : '';
      var b = el("hOtrosB"); if (b) b.onclick = function () { hojaViejos(viejos); };
    }
  }
  function tarjeta(t) {
    var c = COLOR[t.estado] || "#64748b";
    return '<div class="tc" data-t="' + esc(t.id) + '" style="border-left-color:' + c + '"><div class="arr">' + foto(t.foto, t.especie) +
      '<div class="n"><b>' + esc(t.mascota) + '</b>' + (t.alerta ? '<small class="al">⚠️ ' + esc(t.alerta) + '</small>' : '') +
      '<small>👤 ' + esc(t.dueno) + (t.servicios ? ' · ' + esc(t.servicios) : '') + '</small>' + (t.nota ? '<small>📝 ' + esc(t.nota) + '</small>' : '') +
      '<small style="color:' + c + ';font-weight:700">' + esc(t.info || "") + '</small></div><div class="v">' + esc(t.total) + '</div></div>' +
      '<div class="botones" data-pasos="' + esc(t.id) + '"></div></div>';
  }
  function enlazarTarjetas(caja, lista, alCambiar) {
    var porId = {}; lista.forEach(function (t) { porId[t.id] = t; });
    var recargar = alCambiar || function () { refrescar(true); };
    G.todos(caja, "[data-pasos]", function (z) {
      var t = porId[z.dataset.pasos]; if (!t) return;
      botonesDe(t, recargar, false).forEach(function (b) { z.appendChild(b); });
      if (!z.children.length) z.remove();
    });
    G.todos(caja, ".tc .arr", function (a) {
      a.onclick = function () { var t = porId[a.parentNode.dataset.t]; if (!t) return; if (typeof G.menuTurno === "function") G.menuTurno(t); else G.abrirFicha(t.mascotaId); };
    });
  }
  /** Los botones de un turno: el del paso (de Turnos si lo da, si no el de aquí) y, si está lista y tiene celular, 💬 Avisar. */
  function botonesDe(t, alCambiar, compacto) {
    var l = [], b = null;
    if (G.CelTurnos && typeof G.CelTurnos.boton === "function") { try { b = G.CelTurnos.boton(t, alCambiar, { compacto: compacto }); } catch (e) { b = null; } }
    if (!b) b = botonPaso(t, alCambiar, compacto);
    if (b) l.push(b);
    if (!compacto && t.estado === "Lista" && t.whatsapp) {
      var a = document.createElement("a");
      a.className = "paso-ancho wa"; a.href = t.whatsapp; a.target = "_blank"; a.rel = "noopener";
      a.textContent = t.avisado ? "💬 Otra vez" : "💬 Avisar";
      a.onclick = function (e) { e.stopPropagation(); api("/api/turno/avisado", { id: t.id }).then(alCambiar).catch(function () {}); };
      l.push(a);
    }
    return l;
  }
  /** El paso de siempre (/api/turno/paso). Una lista → entregar y cobrar. */
  function botonPaso(t, alCambiar, compacto) {
    if (!t.abierto || !t.paso) return null;
    var c = COLOR[t.estado] || "#64748b", b = document.createElement("button");
    var cobrar = t.estado === "Lista" && (!t.puede || t.puede.cobrar !== false);
    b.className = compacto ? "chip" : "paso-ancho";
    b.style.background = cobrar ? "var(--verde)" : c; b.style.color = "#fff"; b.style.borderColor = cobrar ? "var(--verde)" : c;
    if (compacto) b.style.flex = "0 0 auto";
    b.textContent = cobrar ? (compacto ? "💵 Cobrar" : "💵 Entregar y cobrar") : t.paso;
    b.onclick = function (e) {
      e.stopPropagation();
      if (cobrar) { entregarYCobrar(t, alCambiar); return; }
      b.disabled = true;
      api("/api/turno/paso", { id: t.id, estado: t.estado }).then(function (r) {
        G.vibrar(); G.toast(r.mascota + ": " + String(r.nombreEstado || "").toLowerCase());
        if (r.estado === "Lista" && r.whatsapp) ofrecerAviso(r, alCambiar);
        alCambiar();
      }, function (er) { G.toast(er.message, true); alCambiar(); });
    };
    return b;
  }
  function entregarYCobrar(t, alTerminar) {
    if (G.CelCobro && typeof G.CelCobro.entregarYCobrar === "function") { G.CelCobro.entregarYCobrar(t, alTerminar); return; }
    G.pantallaVender({ mascota: t.mascotaId, turno: t.id });
  }
  /** Quedó lista y tiene celular: un toque para avisarle al dueño (nunca se abre WhatsApp sin que lo toquen). */
  function ofrecerAviso(r, alCambiar) {
    var v = G.hoja('<h2>✅ ' + esc(r.mascota) + ' ya está lista</h2><a class="btn b-verde" id="avisar" style="text-align:center;text-decoration:none;background:#25d366" target="_blank" rel="noopener" href="' + esc(r.whatsapp) + '">💬 Avisarle al dueño por WhatsApp</a>' +
      '<button class="btn b-neu" id="luego" style="margin-top:8px">Después</button>');
    G.q(v, "#avisar").onclick = function () { setTimeout(function () { v.remove(); }, 50); api("/api/turno/avisado", { id: r.id }).then(alCambiar).catch(function () {}); };
    G.q(v, "#luego").onclick = function () { v.remove(); };
  }
  function hojaViejos(lista) {
    var v = G.hoja('<h2>⚠️ Turnos de otros días sin cerrar</h2><div class="nota" style="color:var(--gris)">Siguen abiertos desde otro día. Termínalos o, si no vino o ya se fue, tócalo para cancelarlo o devolverlo.</div><div id="hv"></div>');
    var pintar = function () {
      var z = G.q(v, "#hv"); if (!z) return;
      z.innerHTML = lista.map(tarjeta).join("") || '<div class="vacio">Ya no queda ninguno. 🎉</div>';
      enlazarTarjetas(z, lista, function () { v.remove(); refrescar(true); });
    };
    pintar();
  }
  function franja(clase, texto, ir, id) {
    return '<button class="franja-h ' + clase + '" id="' + id + '"><span>' + esc(texto) + '</span>' + (ir ? '<b class="ir">' + esc(ir) + ' ›</b>' : '') + '</button>';
  }
  function pintarFranjaTurnos(j) {
    var z = el("hTurF"); if (!z) return;
    var l = j.turnos.filter(function (t) { return t.estado !== "Cancelada" && t.estado !== "NoVino" && !esViejo(t, j); });   // los de otros días van en PENDIENTE
    var n = function (e) { return l.filter(function (t) { return t.estado === e; }); };
    var esp = n("EnEspera"), viejo = esp.length ? String(esp[0].info || "").replace(/^.*Esperando\s*/, "") : "";
    var txt = l.length ? l.length + (l.length === 1 ? " turno" : " turnos") + " · " + esp.length + " esperando" + (viejo && esp.length ? " (el más viejo " + viejo + ")" : "") +
      " · " + n("Banando").length + " en baño · " + n("Entregada").length + " entregados" : (j.hoy ? "Hoy no hay turnos todavía" : "No hubo turnos ese día");
    z.innerHTML = franja("morada", "🛁 " + txt, "Turnos", "hTurB");
    el("hTurB").onclick = function () { S.tabPendiente = "turnos"; G.pantallaTurnos(H.dia === hoy() ? "" : H.dia); };
  }

  // ======================= caja (recepción) =======================
  function cargarCaja() {
    var ok = turno("caja");
    api("/api/cajas", {}).then(function (c) {
      if (!ok()) return;
      var z = el("hCaja"); if (!z) return;
      var mia = c.abiertos.filter(function (t) { return t.mio; })[0];
      if (mia) z.innerHTML = franja("verde", "💰 " + mia.caja + " abierta · tu turno", "Caja", "hCajaB");
      else if (c.abiertos.length) z.innerHTML = franja("morada", "💰 " + (c.abiertos.length === 1 ? c.abiertos[0].caja + " abierta · " + c.abiertos[0].cajero : c.abiertos.length + " cajas abiertas"), "Caja", "hCajaB");
      else if (c.libres.length) z.innerHTML = franja("roja", "🔓 Caja cerrada", "Abrir", "hCajaB");
      else { z.innerHTML = ""; return; }
      el("hCajaB").onclick = function () { if (!c.abiertos.length && c.libres.length) hojaAbrirCaja(c); else G.irA("caja"); };
    }, function () { if (ok()) { var z = el("hCaja"); if (z) z.innerHTML = ""; } });
  }
  /** Abrir la caja sin salir de Hoy: la misma petición de 💰 Caja (/api/caja/abrir con la caja y la base). */
  function hojaAbrirCaja(c) {
    var v = G.hoja('<h2>🔓 Abrir la caja</h2>' + (c.libres.length > 1 ? '<label>CAJA</label><select id="aCaja">' + c.libres.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.nombre) + '</option>'; }).join("") + '</select>' : '<div class="nota" style="color:var(--osc)">' + esc(c.libres[0].nombre) + '</div>') +
      '<label>BASE EN EFECTIVO (lo que hay en el cajón)</label>' + G.campoPlata("aBase", 0) + '<button class="btn b-pri" id="aOk" style="margin-top:14px">🔓 Abrir la caja</button>');
    var base = G.q(v, "#aBase"); G.enlazarPlata(base);
    G.q(v, "#aOk").onclick = function () {
      var b = this, sel = G.q(v, "#aCaja"); b.disabled = true;
      api("/api/caja/abrir", { caja: +(sel ? sel.value : c.libres[0].id), base: String(G.num(base.value)) }).then(function (r) {
        ls("mc_turno", String(r.turno)); v.remove(); G.vibrar(); G.toast("✔ Caja abierta"); refrescar(false);
      }, function (e) { b.disabled = false; G.toast(e.message, true); });
    };
  }

  // ======================= pendientes (recepción y dueño) =======================
  function recordado(id) { try { return !!(JSON.parse(ls(CLAVE_REC) || "{}") || {})[id]; } catch (e) { return false; } }
  function cargarPendientes() {
    var ok1 = turno("rec"), ok2 = turno("banos");
    api("/api/tur/recordatorios").then(function (j) {
      if (!ok1()) return;
      H.pend.rec = j && j.manana ? j.citas : null; pintarPendientes();
    }, function () { if (ok1()) { H.pend.rec = null; pintarPendientes(); } });
    api("/api/vender", {}).then(function (j) {
      if (!ok2()) return;
      H.pend.banos = (j.banos || []).filter(function (b) { return b.pendiente; }); pintarPendientes();
    }, function () { if (ok2()) { H.pend.banos = null; pintarPendientes(); } });
  }
  function pintarPendientes() {
    var z = el("hPend"); if (!z) return;
    var p = H.pend, html = "";
    if (p.rec && p.rec.length) {
      var falta = p.rec.filter(function (c) { return c.whatsapp && !recordado(c.id); }).length;
      html += franja(falta ? "ambar" : "verde", "💬 Mañana hay " + p.rec.length + (p.rec.length === 1 ? " cita" : " citas") + (falta ? " · faltan " + falta + " por recordar" : " · ya se recordaron"), "Recordar", "pRec");
    }
    if (p.banos && p.banos.length) {
      var tot = p.banos.reduce(function (s, b) { return s + (+b.total || 0); }, 0);
      html += franja("ambar", "📒 " + p.banos.length + (p.banos.length === 1 ? " entregado sin pagar · " : " entregados sin pagar · ") + plata(tot), "Cobrar", "pBan");
    }
    if (p.otros && p.otros.length) html += franja("ambar", "⚠️ " + p.otros.length + (p.otros.length === 1 ? " turno de otro día sin cerrar" : " turnos de otros días sin cerrar"), "Resolver", "pOtr");
    z.innerHTML = html ? '<div class="titulo">PENDIENTE</div>' + html : '';
    var a = el("pRec"); if (a) a.onclick = function () { G.irA(G.entradaMenu("tur-recordar") ? "tur-recordar" : "turnos"); };
    var b = el("pBan"); if (b) b.onclick = function () { G.irA("vender"); };
    var c = el("pOtr"); if (c) c.onclick = function () { hojaViejos(p.otros); };
  }

  // ======================= el tablero del dueño =======================
  function kpi(id, valor, linea, clase) {
    var b = el(id); if (!b) return;
    b.querySelector("b").textContent = valor;
    var i = b.querySelector("i"); i.textContent = linea || ""; i.className = clase || "";
  }
  function cargarInforme() {
    var ok = turno("inf"), d = H.dia;
    api("/api/gi/informe", { desde: d, hasta: d }).catch(function () { return api("/api/informe", { desde: d, hasta: d }); }).then(function (x) {
      if (!ok()) return;
      var a = x.anterior, ant = d === hoy() ? "ayer" : "el día antes", linea = (+x.facturas || 0) + ((+x.facturas || 0) === 1 ? " factura" : " facturas"), cl = "";
      if (a && +a.ventas > 0) {
        var pct = Math.round((x.ventas - a.ventas) * 100 / a.ventas);
        linea = (pct >= 0 ? "▲ " : "▼ ") + Math.abs(pct) + " % vs. " + ant; cl = pct >= 0 ? "sube" : "baja";
      } else if (a && +x.ventas > 0) linea = ant.charAt(0).toUpperCase() + ant.slice(1) + ": $0";
      kpi("kV", plata(x.ventas), linea, cl);
      kpi("kG", plata(x.gastos), x.gastos ? "" : "Sin gastos");
    }, function () { if (ok()) { kpi("kV", "—", "No se pudo traer"); kpi("kG", "—", ""); } });
  }
  function cargarCajasDueno() {
    var ok = turno("cajas");
    api("/api/cajas", {}).then(function (c) {
      if (!ok()) return;
      if (!c.abiertos.length) { kpi("kC", "Cerradas", c.libres.length ? "Toca para abrir" : ""); return; }
      return Promise.all(c.abiertos.map(function (t) { return api("/api/caja/resumen", { turno: t.id }).catch(function () { return null; }); })).then(function (rs) {
        if (!ok()) return;
        var s = 0, n = 0;
        rs.forEach(function (r) { if (!r) return; n++; (r.esperado || []).forEach(function (x) { if (x.medio !== "Fiado") s += +x.valor || 0; }); });
        kpi("kC", n ? plata(s) : "—", c.abiertos.length + (c.abiertos.length === 1 ? " abierta" : " abiertas") + " · ahora");
      });
    }, function () { if (ok()) kpi("kC", "—", ""); });
  }
  function cargarCartera() {
    var ok = turno("car");
    api("/api/cartera", {}).then(function (l) {
      if (!ok()) return;
      var deben = l.filter(function (x) { return +x.total > 0; }), tot = deben.reduce(function (s, x) { return s + (+x.total || 0); }, 0);
      var viejos = deben.filter(function (x) { return +x.dias > 30; }).length;
      kpi("kD", plata(tot), viejos ? viejos + " con más de 30 días" : deben.length ? deben.length + (deben.length === 1 ? " cliente" : " clientes") : "Nadie debe", viejos ? "baja" : "");
    }, function () { if (ok()) kpi("kD", "—", ""); });
  }
  function cargarUltimo() {
    var ok = turno("ult");
    api("/api/ventas", { dia: H.dia }).then(function (l) {
      if (!ok()) return;
      var z = el("hUlt"); if (!z) return;
      var u = l.slice(0, 5);
      z.innerHTML = '<div class="titulo">LO ÚLTIMO</div>' + (u.length ? '<div class="lista">' + u.map(function (x) {
        return '<button class="item' + (x.estado !== "Activa" ? " anulado" : "") + '" data-v="' + esc(x.id) + '"><div class="n"><b>' + esc(x.cliente || "Mostrador") + (x.mascota ? ' · ' + esc(x.mascota) : '') + '</b><small>' +
          esc(x.hora || "") + ' · No. ' + esc(x.numero) + (x.medios ? ' · ' + esc(x.medios) : '') + '</small></div><div class="v">' + plata(x.total) + '</div></button>';
      }).join("") + '</div>' + (l.length > 5 ? '<button class="link" id="hTodas" style="margin:8px 4px;min-height:36px">Ver las ' + l.length + ' ventas ›</button>' : '') : '<div class="vacio">Sin ventas ' + (H.dia === hoy() ? "todavía" : "ese día") + '.</div>');
      G.todos(z, "[data-v]", function (b) { b.onclick = function () { G.hojaVenta(+b.dataset.v); }; });
      var t = el("hTodas"); if (t) t.onclick = function () { G.pantallaVentas(H.dia); };
    }, function () { if (ok()) { var z = el("hUlt"); if (z) z.innerHTML = ""; } });
  }

  // ======================= buscar (texto y foto) =======================
  function turnoHoyDe(mascotaId) {
    var j = H.hoyTurnos; if (!j) return null;
    return j.turnos.filter(function (t) { return Number(t.mascotaId) === Number(mascotaId) && t.abierto; })[0] || null;
  }
  function renglonMascota(m, conPct) {
    var col = m.pct >= 75 ? "var(--verde)" : m.pct >= 50 ? "var(--ambar)" : "var(--gcl)", t = turnoHoyDe(m.id);
    return '<div class="mrow" data-m="' + esc(m.id) + '">' + foto(m.foto, m.especie) +
      '<button class="n" data-ficha="' + esc(m.id) + '" style="background:none;text-align:left;color:inherit;padding:0;min-height:44px"><b>' + (m.alerta ? '⚠️ ' : '') + esc(m.nombre) + '</b>' +
      '<small>👤 ' + esc(m.dueno || "") + (m.desc ? ' · ' + esc(m.desc) : '') + '</small>' +
      (m.alerta ? '<small class="rojo">⚠️ ' + esc(m.alerta) + '</small>' : '') +
      (conPct && m.pct >= 0 ? '<small style="color:' + col + ';font-weight:800">' + esc(m.pct) + ' % parecida</small>' : '') + '</button>' +
      (t ? '<span class="marca-t" style="background:' + (COLOR[t.estado] || "#64748b") + '22;color:' + (COLOR[t.estado] || "#64748b") + '">' + esc(MARCA[t.estado] || t.nombreEstado || "") + '</span>' : '') +
      '<span class="slot" data-slot="' + esc(m.id) + '"></span></div>';
  }
  function enlazarRenglones(caja, alTocar) {
    G.todos(caja, "[data-ficha]", function (b) { b.onclick = function () { alTocar(+b.dataset.ficha); }; });
    marcarResultados(caja);
  }
  /** El botón del paso en el renglón de la mascota que tiene turno hoy. */
  function marcarResultados(caja) {
    caja = caja || el("hoyRes"); if (!caja) return;
    G.todos(caja, "[data-slot]", function (s) {
      if (s.children.length) return;
      var t = turnoHoyDe(s.dataset.slot); if (!t) return;
      botonesDe(t, function () { refrescar(true); }, true).forEach(function (b) { s.appendChild(b); });
    });
  }
  function buscarHoy() {
    var z = el("hoyRes"); if (!z) return;
    if (!S.buscar) { z.innerHTML = ""; return; }
    var ok = turno("bus"), q = S.buscar;
    z.innerHTML = '<div class="vacio" style="padding:12px">Buscando…</div>';
    api("/api/buscar?q=" + encodeURIComponent(q)).then(function (j) {
      if (!ok()) return;
      var l = j.mascotas || [];
      z.innerHTML = '<div class="titulo">' + (l.length ? l.length + (l.length === 1 ? " ENCONTRADA" : " ENCONTRADAS") : "NO HAY MASCOTAS CON ESO") + '</div>' +
        (l.length ? '<div class="lista">' + l.map(function (m) { return renglonMascota(m, false); }).join("") + '</div>'
          : '<button class="btn b-neu" id="hNueva">➕ Registrar una mascota nueva</button>');
      enlazarRenglones(z, function (id) { G.abrirFicha(id); });
      var n = el("hNueva"); if (n) n.onclick = function () { G.hojaNueva(); };
    }, function (e) { if (ok()) z.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }
  function todosLosVelos(sel) { G.todos(document, ".velo" + (sel || ""), function (v) { v.remove(); }); }
  /** 📷 en una hoja: la cámara en vivo (si el celular la deja usar aquí) o escoger/tomar una foto. El resultado sale en otra hoja. */
  function camara() {
    var vivoCam = (G.esLocal || G.MODO_NUBE) && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    var v = G.hoja('<h2>📷 Buscar por foto</h2><div class="nota" style="color:var(--gris)">Tómale una foto a la mascota y te muestro las más parecidas.</div>' +
      (vivoCam ? '<div id="zonaCam"><button class="foto-grande" id="camVivo"><span>🎥</span>Prender la cámara</button></div>' : '') +
      '<button class="btn ' + (vivoCam ? "b-neu" : "b-pri") + '" id="camArch" style="margin-top:8px">' + (vivoCam ? "📁 Escoger una foto guardada" : "📷 Tomar o escoger la foto") + '</button>');
    v.classList.add("velo-cam");
    v.onclick = function (e) { if (e.target === v) { G.apagarCamara(); v.remove(); } };
    var cv = G.q(v, "#camVivo"); if (cv) cv.onclick = G.prenderCamara;
    G.q(v, "#camArch").onclick = function () { document.getElementById("archivo").click(); };
  }
  /** Las más parecidas a la última foto (lo que antes salía en el inicio), con "Es nueva" y mandar la foto al PC. */
  function resultadoFoto() {
    var r = S.resultado; if (!r) return;
    var v = G.hoja('<h2>🔍 ¿Cuál es?</h2><div class="captura" style="margin-top:0"><img src="' + esc(S.capturaUrl || "") + '" alt=""><div>' +
      (r.mascotas.length ? 'Las ' + r.mascotas.length + ' más parecidas, de más a menos. <b>Toca la que es.</b>' : 'Todavía no hay mascotas con foto parecida.') + '</div></div>' +
      '<div class="lista" id="rf">' + r.mascotas.map(function (m) { return renglonMascota(m, true); }).join("") + '</div>' +
      '<div class="acciones"><button class="btn b-verde" id="rfNueva">➕ Es nueva: registrarla</button>' +
      (r.pc ? '<button class="btn b-neu" id="rfPc">🖥️ Mandar la foto al computador</button>' : '') +
      '<button class="btn b-neu" id="rfOtra">📷 Tomar otra foto</button></div>');
    enlazarRenglones(G.q(v, "#rf"), function (id) { v.remove(); G.abrirFicha(id); });
    G.q(v, "#rfNueva").onclick = function () { v.remove(); G.hojaNueva(); };
    G.q(v, "#rfOtra").onclick = function () { v.remove(); camara(); };
    var pc = G.q(v, "#rfPc"); if (pc) pc.onclick = function () {
      api("/api/alpc", { captura: S.captura }).then(function () { G.toast("✔ La foto ya está en el computador"); }, function (e) { G.toast(e.message, true); });
    };
  }

  // ======================= llegó una mascota / un cliente =======================
  function llegada(cliente) {
    if (G.CelTurnos && typeof G.CelTurnos.llegada === "function") { G.CelTurnos.llegada({ cliente: !!cliente }); return; }
    var v = G.hoja('<h2>➕ ' + (cliente ? "Llegó un cliente" : "Llegó una mascota") + '</h2><div class="hoy-busca"><input class="buscar" id="lq" type="search" autocomplete="off" placeholder="🔍 Mascota, dueño o teléfono">' +
      '<button class="hoy-cam" id="lCam" aria-label="Buscar por foto">📷</button></div><div id="ll" class="lista"></div>');
    var inp = G.q(v, "#lq"), tm = null, n = 0;
    var buscar = function () {
      var k = ++n, txt = inp.value.trim(), z = G.q(v, "#ll");
      if (!txt) { z.innerHTML = '<div class="vacio">Escribe el nombre de la mascota, del dueño o el teléfono.</div>'; return; }
      api("/api/buscar?q=" + encodeURIComponent(txt)).then(function (j) {
        if (k !== n || !v.parentNode) return;
        var l = j.mascotas || [];
        z.innerHTML = l.map(function (m) { return renglonMascota(m, false); }).join("") + '<button class="btn b-neu" id="lNueva" style="margin-top:6px">➕ Es nueva: registrarla</button>';
        G.todos(z, "[data-slot]", function (s) { s.remove(); });
        enlazarRenglones(z, function (id) { v.remove(); darTurno(id); });
        G.q(v, "#lNueva").onclick = function () { v.remove(); G.hojaNueva(); };
      }, function (e) { if (k === n) z.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
    };
    inp.oninput = function () { clearTimeout(tm); tm = setTimeout(buscar, 300); };
    G.q(v, "#lCam").onclick = function () { v.remove(); camara(); };
    buscar();
    setTimeout(function () { inp.focus(); }, 50);
  }
  /** Turno para una mascota que ya existe (la hoja de turno de Turnos; con la ficha a mano por si es la de celular.html). */
  function darTurno(id) {
    G.cargando("Cargando…");
    api("/api/mascota?id=" + encodeURIComponent(id)).then(function (f) {
      G.cargando();
      S.ficha = f;
      if (typeof G.hojaTurno === "function") G.hojaTurno({ mascota: f.id }); else G.abrirFicha(f.id);
    }, function (e) { G.cargando(); G.toast(e.message, true); });
  }

  G.inicio = inicioHoy;
  G.CelHoy = { refrescar: refrescar, llegada: llegada, camara: camara, resultadoFoto: resultadoFoto };
})();
