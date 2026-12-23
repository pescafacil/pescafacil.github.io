// Sección "Admin" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// 🔐 Usuarios (crear, corregir nombre/usuario/rol/activo, poner o cambiar PIN y contraseña) y ✂️ Servicios y precios
// (crear, nombre, precio por tamaño, minutos, prender/apagar y el orden). Solo el administrador, como en el PC.
// Rutas (ApiLocal.Admin.cs): /api/adm/usuarios, /api/adm/usuario/nuevo, /api/adm/usuario/editar,
//                            /api/adm/servicios, /api/adm/servicio/nuevo, /api/adm/servicio/editar, /api/adm/servicio/mover
// Por internet (modo nube) la clave y el PIN se CIFRAN aquí (PBKDF2-SHA256, 60.000 vueltas, igual que el programa) y viajan
// como claveHash / pinHash: el PIN escrito nunca sale del celular ni queda guardado en él ni en la nube.
(function (G) {
  "use strict";

  // ===================== MOTOR DE LA NUBE (PC apagado) =====================
  function extenderMotor(x) {
    var h = x.h, err = h.err, n0 = h.n0;
    var HUELLA = /^pbkdf2\$\d+\$[A-Za-z0-9+\/=]+\$[A-Za-z0-9+\/=]+$/;

    function soloAdmin(u) { if (!u || !u.esAdmin) throw err("Eso solo lo hace el administrador."); }
    function si(v, falta) {
      if (v == null) return falta;
      if (typeof v === "boolean") return v;
      v = String(v).trim().toLowerCase();
      if (v === "") return falta;
      return v === "1" || v === "true" || v === "si" || v === "sí";
    }
    function txt(v) { return v == null ? "" : String(v); }
    function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
    function esNumero(s) { return /^\d+$/.test(s); }
    function entero(v) { var s = txt(v).trim(); return /^-?\d+$/.test(s) ? parseInt(s, 10) : 0; }

    // ---- usuarios ----
    function roles(st) { var r = st.get("adm_roles", "todos"); return (r && r.roles) || []; }
    function rolDe(st, d) {
      var id = entero(d.rolId), r = roles(st).filter(function (x) { return Number(x.id) === id; })[0];
      if (!r) throw err("Escoge el rol.");
      return { id: Number(r.id), nombre: r.nombre };
    }
    function revisarHuellas(d) {
      if (txt(d.claveHash) && !HUELLA.test(txt(d.claveHash))) throw err("La contraseña no llegó bien: escríbela otra vez.");
      if (txt(d.pinHash) && !HUELLA.test(txt(d.pinHash))) throw err("El PIN no llegó bien: escríbelo otra vez.");
    }
    /** Las mismas revisiones de UsuariosDatos.Guardar, en el mismo orden. */
    function revisarUsuario(st, id, d, nuevo) {
      var login = txt(d.usuario).trim(), nombre = txt(d.nombre).trim(), pin = txt(d.pin).trim();
      if (!login || !nombre) throw err("Escribe el usuario y el nombre.");
      if (nuevo && !txt(d.clave) && !txt(d.claveHash)) throw err("Escribe la contraseña del usuario nuevo.");
      if (pin && !txt(d.pinHash) && (pin.length < 4 || pin.length > 8 || !esNumero(pin))) throw err("El PIN debe tener de 4 a 8 números.");
      var repetido = st.todos("adm_usuario").some(function (u) {
        return Number(st.real(u.id)) !== Number(st.real(id)) && txt(u.usuario).toLowerCase() === login.toLowerCase();
      });
      if (repetido) throw err("Ya hay un usuario \"" + login + "\".");
      return { login: login, nombre: nombre, pinNuevo: !!(pin || txt(d.pinHash)), claveNueva: !!(txt(d.clave) || txt(d.claveHash)) };
    }
    function ponerUsuario(st, id, datos, nuevo) {
      var corto = { id: datos.id, nombre: datos.nombre, rol: datos.rol, esAdmin: datos.esAdmin, pin: datos.pin, activo: datos.activo };
      if (nuevo) { st.poner("adm_usuario", id, datos); st.poner("usuario", id, corto); return; }
      Object.assign(st.mut("adm_usuario", id), datos);
      var u = st.get("usuario", id);
      if (u) Object.assign(st.mut("usuario", id), corto); else st.poner("usuario", st.real(id), corto);
    }
    function usuariosJson(st, u) {
      var l = st.todos("adm_usuario").map(function (x) {
        var id = Number(st.real(x.id));
        return { id: id, usuario: x.usuario, nombre: x.nombre, rolId: Number(x.rolId), rol: x.rol, activo: x.activo !== false && x.activo !== "false",
          pin: x.pin === true || x.pin === "true", esAdmin: !!x.esAdmin || x.rol === "Admin", yo: id === Number(u.id) };
      });
      l.sort(function (a, b) { return cmp(h.sinTildes(a.nombre), h.sinTildes(b.nombre)) || (a.id - b.id); });
      return { usuarios: l, roles: roles(st).map(function (r) { return { id: Number(r.id), nombre: r.nombre }; }) };
    }

    // ---- servicios ----
    /** La lista completa (adm_servicio). En el celular de quien NO es administrador no llegan los adm_servicio: ahí se arma con
        los "servicio" (los prendidos, en el orden de los precios sin mascota) y queda marcada parcial: solo se cambian los
        "servicio" y los precios, nunca con una lista vacía. */
    function listaServicios(st) {
      var adm = st.todos("adm_servicio");
      if (adm.length || !st.todos("servicio").length) {
        var l0 = adm.map(function (s) { return h.clon(s); })
          .sort(function (a, b) { return (n0(a.orden) - n0(b.orden)) || cmp(txt(a.nombre), txt(b.nombre)); });
        l0.parcial = false;
        return l0;
      }
      var cfg = st.config(), orden = ((cfg && cfg.preciosSinMascota) || []).map(function (p) { return Number(st.real(p.id)); });
      var pos = function (s) { var i = orden.indexOf(Number(st.real(s.id))); return i < 0 ? 1e6 + Math.abs(Number(s.id)) : i; };
      var l = st.todos("servicio").map(function (s) {
        return { id: s.id, nombre: s.nombre, p: n0(s.p), m: n0(s.m), g: n0(s.g), xg: n0(s.xg), minutos: s.minutos == null ? null : n0(s.minutos), orden: 0, activo: true };
      }).sort(function (a, b) { return (pos(a) - pos(b)) || cmp(txt(a.nombre), txt(b.nombre)); });
      l.forEach(function (x, i) { x.orden = i + 1; });
      l.parcial = true;
      return l;
    }
    function servicioJson(s) {
      return { id: Number(s.id), nombre: s.nombre, p: n0(s.p), m: n0(s.m), g: n0(s.g), xg: n0(s.xg), minutos: n0(s.minutos), orden: n0(s.orden),
        activo: s.activo !== false && s.activo !== "false" };
    }
    function serviciosJson(st) { return listaServicios(st).map(servicioJson); }
    function llenar(s, d) {
      if ("nombre" in d) s.nombre = txt(d.nombre);
      if ("p" in d) s.p = h.leerPlata(d.p);
      if ("m" in d) s.m = h.leerPlata(d.m);
      if ("g" in d) s.g = h.leerPlata(d.g);
      if ("xg" in d) s.xg = h.leerPlata(d.xg);
      if ("minutos" in d && txt(d.minutos).trim() !== "") s.minutos = entero(d.minutos);
    }
    function precioTam(s, tam) { return tam === "Pequeño" ? n0(s.p) : tam === "Grande" ? n0(s.g) : tam === "Gigante" ? n0(s.xg) : n0(s.m); }
    /** Como ServiciosDatos.Guardar: revisa TODO primero, después guarda la lista con su orden (1, 2, 3…). */
    function guardarLista(st, lista) {
      var nombres = {};
      lista.forEach(function (s) {
        s.nombre = txt(s.nombre).trim();
        if (!s.nombre) throw err("Hay un servicio sin nombre.");
        var k = s.nombre.toLowerCase();
        if (nombres[k]) throw err("El servicio \"" + s.nombre + "\" está dos veces.");
        nombres[k] = 1;
        if (lista.parcial && s.minutos == null) return;   // de este no se saben los minutos (no es admin): el PC los revisa
        var mi = n0(s.minutos);
        if (mi < 5 || mi > 600) throw err("Revisa los minutos de " + s.nombre + " (de 5 a 600).");
      });
      lista.forEach(function (s, i) {
        s.orden = i + 1;
        var datos = servicioJson(s);
        if (!lista.parcial) { if (st.get("adm_servicio", s.id)) Object.assign(st.mut("adm_servicio", s.id), datos); else st.poner("adm_servicio", s.id, datos); }
        // el servicio que usan los turnos y el cobro (solo los prendidos)
        var corto = { id: datos.id, nombre: datos.nombre, p: datos.p, m: datos.m, g: datos.g, xg: datos.xg };
        if (datos.activo) { if (st.get("servicio", s.id)) Object.assign(st.mut("servicio", s.id), corto); else st.poner("servicio", st.real(s.id), corto); }
        else if (st.get("servicio", s.id)) { st.mut("servicio", s.id); delete st.mapaDe("servicio")[String(st.real(s.id))]; }
      });
      var activos = lista.filter(function (s) { return s.activo !== false; });
      if (lista.parcial && !activos.length) return;   // sin la lista no se reescriben los precios
      recalcularPrecios(st, activos);
    }
    /** Lo que se le cobra a cada mascota (su especial, si no el de su tamaño), como ServiciosDatos.PreciosPara. */
    function recalcularPrecios(st, activos) {
      function para(viejos, tam) {
        return activos.map(function (s) {
          var o = (viejos || []).filter(function (p) { return Number(st.real(p.id)) === Number(st.real(s.id)); })[0];
          if (o && o.especial) return { id: Number(s.id), nombre: s.nombre, precio: n0(o.precio), especial: true };
          return { id: Number(s.id), nombre: s.nombre, precio: precioTam(s, tam), especial: false };
        });
      }
      var cfg = st.get("config", "negocio");
      if (cfg && cfg.preciosSinMascota) {
        var ps = para(cfg.preciosSinMascota, null);
        if (JSON.stringify(ps) !== JSON.stringify(cfg.preciosSinMascota)) st.mut("config", "negocio").preciosSinMascota = ps;
      }
      st.todos("mascota").forEach(function (m) {
        if (!m.precios) return;
        var np = para(m.precios, m.tamano);
        if (JSON.stringify(np) !== JSON.stringify(m.precios)) st.mut("mascota", m.id).precios = np;
      });
    }

    x.NUEVOS["/api/adm/usuario/nuevo"] = ["usuario"];
    x.NUEVOS["/api/adm/servicio/nuevo"] = ["servicio"];

    x.LECTURAS["/api/adm/usuarios"] = function (st, d, u) { soloAdmin(u); return usuariosJson(st, u); };
    x.LECTURAS["/api/adm/servicios"] = function (st, d, u) {
      soloAdmin(u);
      return { servicios: serviciosJson(st), tamanos: st.config().tamanos || ["Pequeño", "Mediano", "Grande", "Gigante"] };
    };

    x.EFECTOS["/api/adm/usuario/nuevo"] = function (st, d, c) {
      soloAdmin(c.u);
      var rol = rolDe(st, d);
      revisarHuellas(d);
      var id = d._nuevo && d._nuevo.usuario ? d._nuevo.usuario : h.idNuevo();
      var r = revisarUsuario(st, id, d, true);
      // el PIN y la clave NO se guardan aquí: solo "tiene PIN"
      ponerUsuario(st, id, { id: id, usuario: r.login, nombre: r.nombre, rolId: rol.id, rol: rol.nombre, activo: si(d.activo, true), pin: r.pinNuevo, esAdmin: rol.nombre === "Admin" }, true);
      return { usuario: id };
    };
    x.EFECTOS["/api/adm/usuario/editar"] = function (st, d, c) {
      soloAdmin(c.u);
      var a = st.get("adm_usuario", n0(d.id));
      if (!a) throw err("Ese usuario no existe.");
      var id = Number(st.real(a.id));
      var rol = rolDe(st, d);
      var activo = si(d.activo, a.activo !== false && a.activo !== "false");
      if (id === Number(c.u.id) && (!!a.esAdmin || a.rol === "Admin") && (!activo || rol.nombre !== "Admin"))
        throw err("No te puedes quitar a ti mismo el rol de Admin ni desactivarte.");
      revisarHuellas(d);
      var r = revisarUsuario(st, id, d, false);
      ponerUsuario(st, id, { id: id, usuario: r.login, nombre: r.nombre, rolId: rol.id, rol: rol.nombre, activo: activo,
        pin: (a.pin === true || a.pin === "true") || r.pinNuevo, esAdmin: rol.nombre === "Admin" }, false);
      return { usuario: id, cerroSesion: !activo || r.pinNuevo || r.claveNueva };
    };

    x.EFECTOS["/api/adm/servicio/nuevo"] = function (st, d, c) {
      soloAdmin(c.u);
      var lista = listaServicios(st);
      var id = d._nuevo && d._nuevo.servicio ? d._nuevo.servicio : h.idNuevo();
      var s = { id: id, nombre: "", p: 0, m: 0, g: 0, xg: 0, minutos: lista.parcial ? null : 60, orden: 0, activo: si(d.activo, true) };
      llenar(s, d);
      lista.push(s);
      guardarLista(st, lista);
      return { servicio: id, servicios: serviciosJson(st) };
    };
    x.EFECTOS["/api/adm/servicio/editar"] = function (st, d, c) {
      soloAdmin(c.u);
      var lista = listaServicios(st), id = Number(st.real(n0(d.id)));
      var s = lista.filter(function (y) { return Number(st.real(y.id)) === id; })[0];
      if (!s) throw err("Ese servicio no existe.");
      s.activo = si(d.activo, s.activo !== false && s.activo !== "false");
      llenar(s, d);
      guardarLista(st, lista);
      return { servicio: id, servicios: serviciosJson(st) };
    };
    x.EFECTOS["/api/adm/servicio/mover"] = function (st, d, c) {
      soloAdmin(c.u);
      var lista = listaServicios(st), id = Number(st.real(n0(d.id))), dir = entero(d.dir) < 0 ? -1 : 1;
      var i = -1;
      lista.forEach(function (y, k) { if (Number(st.real(y.id)) === id) i = k; });
      if (i < 0) throw err("Ese servicio no existe.");
      var j = i + dir;
      if (j >= 0 && j < lista.length) { var y = lista.splice(i, 1)[0]; lista.splice(j, 0, y); guardarLista(st, lista); }   // (splice conserva la marca parcial)
      return { servicio: id, servicios: serviciosJson(st) };
    };
  }
  if (G.MotorNube && G.MotorNube.extender) G.MotorNube.extender(extenderMotor);

  // ===================== CIFRAR (como Seguridad.HashClave) =====================
  function b64(bytes) { var s = ""; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return G.btoa ? G.btoa(s) : Buffer.from(s, "binary").toString("base64"); }
  /** Como Seguridad.HashClave del programa: "pbkdf2$60000$<sal>$<huella>" (PBKDF2-SHA256, 32 bytes). */
  function cifrar(texto) {
    var c = G.crypto && G.crypto.subtle;
    if (!c || !G.TextEncoder) return Promise.reject(new Error("Este celular no puede cifrar la clave: cámbiala desde el computador."));
    var sal = new Uint8Array(16); G.crypto.getRandomValues(sal);
    return c.importKey("raw", new G.TextEncoder().encode(texto), "PBKDF2", false, ["deriveBits"])
      .then(function (k) { return c.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: 60000 }, k, 256); })
      .then(function (b) { return "pbkdf2$60000$" + b64(sal) + "$" + b64(new Uint8Array(b)); });
  }
  G.CelAdm = { cifrar: cifrar };

  // ===================== PANTALLAS =====================
  if (!G.CelMenu || !G.document) return;

  function enNube() { return typeof G.nube === "function" && !!G.nube(); }

  /** Por internet la clave y el PIN se mandan cifrados; por el WiFi del local, escritos (el PC los cifra). */
  function conClaves(datos, clave, pin) {
    if (!clave && !pin) return Promise.resolve(datos);
    if (!enNube()) { if (clave) datos.clave = clave; if (pin) datos.pin = pin; return Promise.resolve(datos); }
    return Promise.all([clave ? cifrar(clave) : null, pin ? cifrar("pin:" + pin) : null]).then(function (r) {
      if (r[0]) datos.claveHash = r[0];
      if (r[1]) datos.pinHash = r[1];
      return datos;
    });
  }
  function casilla(id, texto, marcada, apagada) {
    return '<label style="display:flex;gap:10px;align-items:center;margin-top:14px;font-weight:700;font-size:16px;text-transform:none;letter-spacing:0">' +
      '<input type="checkbox" id="' + id + '"' + (marcada ? " checked" : "") + (apagada ? " disabled" : "") + ' style="width:24px;height:24px;flex:none">' + texto + '</label>';
  }
  var ICONO_ROL = { Admin: "👑", "Recepción": "🛎️", Peluquero: "✂️", Veterinario: "🩺" };

  // ---------- 🔐 USUARIOS ----------
  function pantallaUsuarios() {
    G.pantalla("Usuarios", "Quién entra y qué puede hacer",
      '<div class="nota" style="color:var(--gris)">Admin: todo · Recepción: recibe y cobra · Peluquero y Veterinario: atienden</div>' +
      '<div id="ul" class="lista"><div class="vacio">Cargando…</div></div><div style="height:76px"></div>' +
      '<button class="fab" id="uNuevo">➕ Usuario nuevo</button>', pantallaUsuarios);
    G.api("/api/adm/usuarios", {}).then(function (r) {
      var z = G.document.getElementById("ul"); if (!z) return;
      G.document.getElementById("uNuevo").onclick = function () { hojaUsuario(null, r.roles); };
      z.innerHTML = r.usuarios.length ? r.usuarios.map(function (u) {
        return '<button class="item' + (u.activo ? "" : " anulado") + '" data-u="' + u.id + '" style="margin-bottom:8px"><div class="n"><b>' + (ICONO_ROL[u.rol] || "👤") + ' ' + G.esc(u.nombre) + (u.yo ? ' <small style="display:inline">(tú)</small>' : '') + '</b>' +
          '<small>' + G.esc(u.usuario) + ' · ' + G.esc(u.rol) + '</small><small>' + (u.pin ? "🔢 Tiene PIN" : "Sin PIN: entra con su contraseña") + (u.activo ? "" : " · INACTIVO") + '</small></div><div class="v">✏️</div></button>';
      }).join("") : '<div class="vacio">No hay usuarios.</div>';
      G.todos(z, "[data-u]", function (b) { b.onclick = function () { hojaUsuario(r.usuarios.filter(function (x) { return x.id === +b.dataset.u; })[0], r.roles); }; });
    }, function (e) { G.toast(e.message, true); });
  }

  function hojaUsuario(u, roles) {
    var nuevo = !u, yoAdmin = !nuevo && u.yo && u.esAdmin;
    var rolDe = nuevo ? (roles.filter(function (r) { return r.nombre === "Recepción"; })[0] || roles[0] || {}).id : u.rolId;
    var v = G.hoja('<h2>' + (nuevo ? "➕ Nuevo usuario" : "✏️ " + G.esc(u.nombre)) + '</h2>' +
      '<label>NOMBRE</label><input id="uNom" value="' + G.esc(nuevo ? "" : u.nombre) + '" placeholder="Lina Gómez">' +
      '<div class="fila"><div><label>USUARIO</label><input id="uLog" autocapitalize="off" autocomplete="off" value="' + G.esc(nuevo ? "" : u.usuario) + '" placeholder="lina"></div>' +
      '<div><label>ROL</label><select id="uRol"' + (yoAdmin ? " disabled" : "") + '>' + roles.map(function (r) { return '<option value="' + r.id + '"' + (r.id === rolDe ? " selected" : "") + '>' + G.esc(r.nombre) + '</option>'; }).join("") + '</select></div></div>' +
      '<label>' + (nuevo ? "CONTRASEÑA" : "CONTRASEÑA NUEVA (vacío = igual)") + '</label><input id="uCla" type="password" autocomplete="new-password">' +
      '<label>' + (nuevo || !u.pin ? "PIN PARA EL CELULAR (4 a 8 números)" : "PIN NUEVO (vacío = igual)") + '</label><input id="uPin" type="password" inputmode="numeric" maxlength="8" autocomplete="off">' +
      casilla("uAct", "Activo (puede entrar)", nuevo || u.activo, yoAdmin) +
      (yoAdmin ? '<div class="nota" style="color:var(--gris)">No te puedes quitar a ti mismo el rol de Admin ni desactivarte.</div>' : '') +
      '<div class="nota" style="color:var(--gris)">Sin PIN entra al celular con su contraseña.</div>' +
      (nuevo ? '' : '<div class="aviso">🔒 Si le cambias el PIN o la contraseña, o lo desactivas, se le cierra la sesión en los celulares: tendrá que volver a entrar.</div>') +
      (enNube() ? '<div class="nota" style="color:var(--gris)">🔐 El PIN y la contraseña viajan cifrados. Se aplica en el computador apenas se prenda.</div>' : '') +
      '<button class="btn b-verde" id="uOk" style="margin-top:14px">💾 Guardar</button>');
    G.q(v, "#uOk").onclick = function () {
      var b = this, clave = G.q(v, "#uCla").value, pin = G.q(v, "#uPin").value.trim();
      if (pin && !/^\d{4,8}$/.test(pin)) { G.toast("El PIN debe tener de 4 a 8 números.", true); return; }
      if (nuevo && !clave) { G.toast("Escribe la contraseña del usuario nuevo.", true); return; }
      var datos = { usuario: G.q(v, "#uLog").value.trim(), nombre: G.q(v, "#uNom").value.trim(), rolId: +G.q(v, "#uRol").value, activo: G.q(v, "#uAct").checked };
      if (!nuevo) datos.id = u.id;
      b.disabled = true; b.textContent = "Guardando…";
      conClaves(datos, clave, pin).then(function (d) {
        return G.api(nuevo ? "/api/adm/usuario/nuevo" : "/api/adm/usuario/editar", d);
      }).then(function (r) {
        v.remove(); G.vibrar();
        if (!nuevo && u.yo && r.cerroSesion && !enNube()) { G.toast("✔ Guardado. Cambiaste tu PIN o contraseña: vuelve a entrar."); setTimeout(G.salir, 1800); return; }
        G.toast(nuevo ? "✔ Usuario creado" : r.cerroSesion && !u.yo ? "✔ Guardado · " + datos.nombre + " tendrá que volver a entrar" : "✔ Guardado");
        pantallaUsuarios();
      }, function (e) { b.disabled = false; b.textContent = "💾 Guardar"; G.toast(e.message, true); });
    };
  }

  // ---------- ✂️ SERVICIOS Y PRECIOS ----------
  var ETQ = [["p", "PEQUEÑO"], ["m", "MEDIANO"], ["g", "GRANDE"], ["xg", "GIGANTE"]];
  var SV = { tamanos: [] };
  function pantallaServicios() {
    G.pantalla("Servicios y precios", "El precio sale solo según el TAMAÑO",
      '<div class="nota" style="color:var(--gris)">A un cliente con otro precio se le pone en su turno (⭐ precio especial). Cambiar los precios no toca los turnos ya dados.</div>' +
      '<div id="sl"><div class="vacio">Cargando…</div></div><div style="height:76px"></div>' +
      '<button class="fab" id="sNuevo">➕ Servicio nuevo</button>', pantallaServicios);
    G.document.getElementById("sNuevo").onclick = function () { hojaServicio(null); };
    G.api("/api/adm/servicios", {}).then(function (r) { SV.tamanos = r.tamanos; pintarServicios(r.servicios); }, function (e) { G.toast(e.message, true); });
  }
  function pintarServicios(l) {
    var z = G.document.getElementById("sl"); if (!z) return;
    SV.lista = l;
    z.innerHTML = l.length ? l.map(function (s, i) {
      return '<div class="card"' + (s.activo ? '' : ' style="opacity:.6"') + '><h3>' + G.esc(s.nombre) + (s.activo ? '' : ' <small class="rojo">· APAGADO</small>') + '</h3>' +
        '<small class="gris">⏱ ' + s.minutos + ' min</small>' +
        '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;text-align:center;margin-top:8px">' + ETQ.map(function (t) {
          return '<div><small class="gris" style="font-size:10px;font-weight:800">' + t[1] + '</small><br><b style="font-size:14px;overflow-wrap:anywhere">' + G.plata(s[t[0]]) + '</b></div>'; }).join("") + '</div>' +
        '<div class="fila" style="margin-top:10px"><button class="btn b-neu" data-sub="' + s.id + '"' + (i === 0 ? " disabled" : "") + '>▲</button>' +
        '<button class="btn b-neu" data-baj="' + s.id + '"' + (i === l.length - 1 ? " disabled" : "") + '>▼</button>' +
        '<button class="btn b-neu" data-ed="' + s.id + '" style="flex:2">✏️ Editar</button></div></div>';
    }).join("") : '<div class="vacio">Todavía no hay servicios.</div>';
    var mover = function (id, dir) { G.api("/api/adm/servicio/mover", { id: id, dir: dir }).then(function (r) { pintarServicios(r.servicios); }, function (e) { G.toast(e.message, true); }); };
    G.todos(z, "[data-sub]", function (b) { b.onclick = function () { mover(+b.dataset.sub, -1); }; });
    G.todos(z, "[data-baj]", function (b) { b.onclick = function () { mover(+b.dataset.baj, 1); }; });
    G.todos(z, "[data-ed]", function (b) { b.onclick = function () { hojaServicio(l.filter(function (s) { return s.id === +b.dataset.ed; })[0]); }; });
  }
  function hojaServicio(s) {
    var nuevo = !s;
    var v = G.hoja('<h2>' + (nuevo ? "➕ Servicio nuevo" : "✏️ " + G.esc(s.nombre)) + '</h2>' +
      '<label>NOMBRE</label><input id="sNom" value="' + G.esc(nuevo ? "" : s.nombre) + '" placeholder="Baño + corte">' +
      '<div class="nota" style="color:var(--gris)">Precio según el tamaño de la mascota (sin tamaño = el de mediano).</div>' +
      '<div class="fila"><div><label>PEQUEÑO</label>' + G.campoPlata("s_p", nuevo ? 0 : s.p) + '</div><div><label>MEDIANO</label>' + G.campoPlata("s_m", nuevo ? 0 : s.m) + '</div></div>' +
      '<div class="fila"><div><label>GRANDE</label>' + G.campoPlata("s_g", nuevo ? 0 : s.g) + '</div><div><label>GIGANTE</label>' + G.campoPlata("s_xg", nuevo ? 0 : s.xg) + '</div></div>' +
      '<label>MINUTOS QUE TOMA</label><input id="sMin" inputmode="numeric" value="' + (nuevo ? 60 : s.minutos) + '">' +
      casilla("sAct", "Prendido (sale para dar turnos y cobrar)", nuevo || s.activo) +
      '<button class="btn b-verde" id="sOk" style="margin-top:14px">💾 Guardar</button>');
    ETQ.forEach(function (t) { G.enlazarPlata(G.q(v, "#s_" + t[0])); });
    G.q(v, "#sOk").onclick = function () {
      var b = this;
      var datos = { nombre: G.q(v, "#sNom").value.trim(), minutos: G.q(v, "#sMin").value.replace(/\D/g, ""), activo: G.q(v, "#sAct").checked };
      ETQ.forEach(function (t) { datos[t[0]] = String(G.num(G.q(v, "#s_" + t[0]).value)); });
      if (!nuevo) datos.id = s.id;
      b.disabled = true;
      G.api(nuevo ? "/api/adm/servicio/nuevo" : "/api/adm/servicio/editar", datos).then(function (r) {
        v.remove(); G.vibrar(); G.toast(nuevo ? "✔ Servicio creado" : "✔ Guardado"); pintarServicios(r.servicios);
      }, function (e) { b.disabled = false; G.toast(e.message, true); });
    };
  }

  G.CelMenu.push({ k: "adm-usuarios", icono: "🔐", texto: "Usuarios", linea: "Quién entra y qué puede hacer", grupo: "admin", orden: 20, roles: ["Admin"], soloAdmin: true, abrir: pantallaUsuarios });
  G.CelMenu.push({ k: "adm-servicios", icono: "✂️", texto: "Servicios y precios", linea: "Precio por tamaño y duración", grupo: "admin", orden: 30, roles: ["Admin"], soloAdmin: true, abrir: pantallaServicios });
  G.pantallaUsuarios = pantallaUsuarios;
  G.pantallaServicios = pantallaServicios;
})(typeof window !== "undefined" ? window : globalThis);
