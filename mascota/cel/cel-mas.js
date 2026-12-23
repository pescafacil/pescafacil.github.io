// Sección "Mascotas y dueños" en el celular (pantallas + lo que hace el motor de la nube). Ver Nube/CELULAR-NUBE.md, "Segunda tanda".
// Lo de VistaMascotas, DlgMascota, DlgFicha y TomarFoto del PC: mascotas y dueños (listar, buscar, crear, corregir, cambiar de
// dueño, activar/desactivar), la ficha completa (todas las fotos con la principal, historial con fecha y anular, precios especiales).
// Rutas del PC: /api/mas/* (Utilidades/Red/ApiLocal.Mascotas.cs). Items de la nube: mas_dueno, mas_ficha, mas_mini (NubeCel.Mascotas.cs).
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  var H = null;   // helpers del motor (solo en modo nube)

  // Las de DlgMascota (para sugerir al escribir).
  var RAZAS = ["Criollo", "Labrador", "Golden Retriever", "Pastor Alemán", "Bulldog Francés", "Bulldog Inglés", "Pug", "Shih Tzu",
    "French Poodle", "Poodle Toy", "Schnauzer", "Yorkshire", "Chihuahua", "Pinscher", "Beagle", "Cocker Spaniel",
    "Husky Siberiano", "Pitbull", "American Bully", "Rottweiler", "Boxer", "Dálmata", "Border Collie", "Maltés",
    "Pomerania", "Dachshund", "Bichón Frisé", "Lhasa Apso", "Samoyedo", "Chow Chow", "Akita", "Doberman", "Gran Danés",
    "Weimaraner", "Jack Russell", "Corgi", "Shar Pei", "Cane Corso", "Mestizo",
    "Gato criollo", "Persa", "Siamés", "Angora", "Maine Coon", "Bengalí", "Ragdoll", "British Shorthair", "Esfinge"];
  var TAMANOS = ["Pequeño", "Mediano", "Grande", "Gigante"];

  // ======================= MODO NUBE: lo que hace el motor sin el PC =======================
  function motorExtension(x) {
    H = x.h;
    var h = x.h, err = h.err, clon = h.clon, n0 = h.n0, sinTildes = h.sinTildes, digitos = h.digitos, plata = h.plata;
    var LEER_CORE = function (st, id) { return x.LECTURAS["/api/mascota"](st, { id: id }); };

    function activa(m) { return !!m && m.activo !== false && m.activo !== "false"; }
    function siNo(v) { return v === true || v === 1 || v === "1" || v === "true" || v === "True"; }
    function escoger(v, validos, otro) { v = String(v == null ? "" : v).trim(); return validos.indexOf(v) >= 0 ? v : otro; }
    function mismo(st, a, b) { return Number(st.real(a)) === Number(st.real(b)); }
    function edadTexto(nac) {
      var f = nac ? h.fecha(nac) : null; if (!f) return "";
      var hoy = new Date(), meses = (hoy.getFullYear() - f.getFullYear()) * 12 + hoy.getMonth() - f.getMonth();
      if (hoy.getDate() < f.getDate()) meses--;
      if (meses < 0) return "";
      if (meses < 12) return meses + (meses === 1 ? " mes" : " meses");
      var a = Math.floor(meses / 12); return a + (a === 1 ? " año" : " años");
    }
    function descripcion(m, nac) { return [m.especie, m.raza, m.color, edadTexto(nac)].filter(function (v) { return v; }).join(" · "); }
    function busca(m, dn) { return sinTildes([m.nombre, m.dueno, m.raza, dn ? dn.telefono : m.tel, dn ? dn.telefono2 : ""].filter(function (v) { return v; }).join(" ")); }
    function precioTam(s, tam) { return tam === "Pequeño" ? n0(s.p) : tam === "Grande" ? n0(s.g) : tam === "Gigante" ? n0(s.xg) : n0(s.m); }
    function pesoTexto(p) { return p > 0 ? h.cantTexto(p) + " kg" : ""; }
    function porNombre(a, b) { return String(a.nombre).localeCompare(String(b.nombre), "es"); }

    /** El dueño con todos sus datos (mas_dueno), con el saldo de hoy del item "dueno" (lo mueven cobros y abonos). */
    function duenoFull(st, id) {
      var a = st.get("mas_dueno", id), b = st.get("dueno", id);
      if (!a && !b) return null;
      var r = a ? clon(a) : { id: b.id, nombre: b.nombre || "", documento: "", telefono: b.telefono || "", telefono2: b.telefono2 || "",
        direccion: "", correo: "", nota: "", saldo: 0, cupo: 0, activo: true };
      if (b) { r.saldo = n0(b.saldo); r.cupo = n0(b.cupo); }
      r.id = Number(st.real(r.id)) || r.id; r.duenoId = r.id;
      delete r.mascotas;
      return r;
    }
    function duenosTodos(st) {
      var vistos = {}, l = [];
      st.todos("mas_dueno").concat(st.todos("dueno")).forEach(function (d) {
        var k = String(st.real(d.id)); if (vistos[k]) return; vistos[k] = 1; l.push(duenoFull(st, d.id));
      });
      return l;
    }
    /** Todas las mascotas para la lista: las del item "mascota" (activas, o desactivadas aquí) + las inactivas que subió el PC. */
    function tarjetas(st) {
      var vistos = {}, l = [];
      st.todos("mascota").forEach(function (m) {
        var k = String(st.real(m.id)); if (vistos[k]) return; vistos[k] = 1;
        var t = { id: m.id, nombre: m.nombre, especie: m.especie, desc: m.desc || descripcion(m), raza: m.raza || "", tamano: m.tamano || "", dueno: m.dueno || "",
          duenoId: m.duenoId, tel: m.tel || "", alerta: m.alerta || "", foto: n0(m.foto), activo: activa(m) };
        t._busca = m.busca || busca(t); l.push(t);
      });
      st.todos("mas_ficha").forEach(function (xf) {
        if (!xf.tarjeta) return;
        var k = String(st.real(xf.tarjeta.id)); if (vistos[k]) return; vistos[k] = 1;
        var t = clon(xf.tarjeta); t._busca = busca(t); l.push(t);
      });
      return l;
    }
    function tarjetaDe(st, id) { return tarjetas(st).filter(function (t) { return mismo(st, t.id, id); })[0] || null; }
    function limpia(t) { var r = clon(t); delete r._busca; return r; }

    function preciosLista(st, tamano, especiales) {
      return st.todos("servicio").map(function (s) {
        var pt = precioTam(s, tamano), e = especiales && especiales[s.id] != null ? n0(especiales[s.id]) : null;
        return { id: s.id, nombre: s.nombre, porTamano: pt, especial: e, precio: e != null ? e : pt };
      });
    }
    /** Lo de "mas" de una mascota (el que subió el PC o, si es nueva o el PC aún no lo subió, armado con lo que hay). */
    function masDe(st, id) {
      var xf = st.get("mas_ficha", id);
      if (xf && xf.mas) return xf.mas;
      var m = st.get("mascota", id);
      if (!m) return null;
      var f = m.ficha || {}, esp = {};
      (m.precios || []).forEach(function (p) { if (p.especial) esp[p.id] = n0(p.precio); });
      var fotos = f.fotos && f.fotos.length ? f.fotos : (m.foto ? [m.foto] : []);
      return {
        especie: m.especie || "Perro", raza: m.raza || "", color: m.color || "", tamano: m.tamano || "", sexo: m.sexo || "", nacimiento: "", edad: "",
        peso: h.leerCantidad(String(f.peso || "").replace(/\s*kg$/, "")), esterilizado: false, activo: activa(m), alerta: m.alerta || "", nota: m.nota || "",
        dueno: duenoFull(st, m.duenoId), fotos: fotos.map(function (fid, i) { return { id: fid, principal: i === 0, fecha: "" }; }),
        historial: [], hayMas: false, precios: preciosLista(st, m.tamano, esp)
      };
    }
    /** El registro mas_ficha listo para cambiarlo (si no existe, se arma). */
    function masMut(st, id) {
      var xf = st.get("mas_ficha", id) ? st.mut("mas_ficha", id) : null;
      if (!xf) { var m = masDe(st, id); if (!m) return null; xf = st.poner("mas_ficha", st.real(id), { mas: clon(m) }); }
      if (!xf.mas) xf.mas = clon(masDe(st, id));
      return xf;
    }
    /** El historial que subió el PC para esa mascota (en su item "mascota" o, si no estaba, en la ficha guardada de mas_ficha). */
    function histOriginal(st, id) {
      try {
        var it = G.MotorNube && G.MotorNube._interno ? G.MotorNube._interno.items() : null, k = String(st.real(id));
        var m = it && it.mascota ? it.mascota[k] : null;
        if (m) return m.ficha && m.ficha.historial ? m.ficha.historial : [];
        var xf = it && it.mas_ficha ? it.mas_ficha[k] : null;
        return xf && xf.base && xf.base.historial ? xf.base.historial : [];
      } catch (e) { return []; }
    }
    /** Cuántas entradas del comienzo de la ficha de siempre van en camino: de atrás hacia adelante, lo que coincide con lo del PC
        (en orden; las que se anularon aquí ya no están) es del PC; lo que queda adelante es nuevo. */
    function enCamino(core, orig) {
      var i = core.length - 1, j = orig.length - 1;
      while (i >= 0 && j >= 0) { if (JSON.stringify(core[i]) === JSON.stringify(orig[j])) { i--; j--; } else j--; }
      return i + 1;
    }
    /** La respuesta de /api/mas/ficha (y de cada escritura de la sección): la ficha de /api/mascota + "mas". */
    function masFicha(st, id) {
      var m = st.get("mascota", id), xf = st.get("mas_ficha", id), f;
      if (m) f = LEER_CORE(st, m.id);
      else if (xf && xf.base) { f = clon(xf.base); f.turno = null; }
      else throw err("Esa mascota no existe.");
      var mas = clon(masDe(st, id));
      if (m && xf && xf.mas) {
        // lo que entró a la ficha de siempre después de la última subida (atenciones, cobros, entregas del baño): al historial completo
        var core = f.historial || [], n = enCamino(core, histOriginal(st, id));
        mas.historial = core.slice(0, n).map(function (a) {
          return { id: 0, fecha: a.fecha, hora: "", tipo: a.tipo, detalle: a.detalle || "", valor: h.leerPlata(a.valor),
            peso: h.leerCantidad(String(a.peso || "").replace(/\s*kg$/, "")), atendio: a.atendio || "", anulada: false, enCamino: true };
        }).concat(mas.historial || []);
        // la foto de hoy que se guardó desde Reconocer (ruta de siempre)
        var ya = {}; (mas.fotos || []).forEach(function (p) { ya[String(st.real(p.id))] = 1; });
        (f.fotos || []).forEach(function (fid) { if (!ya[String(st.real(fid))]) { ya[String(st.real(fid))] = 1; mas.fotos.push({ id: fid, principal: false, fecha: h.ddMMyyyy(new Date()), enCamino: true }); } });
      }
      if (m) mas.activo = activa(m);
      f.mas = mas;
      return f;
    }
    function filtro(q) { return { f: sinTildes(q || "").trim(), dig: digitos(q) }; }

    // ---------- LECTURAS (misma forma que el PC) ----------
    x.LECTURAS["/api/mas/lista"] = function (st, d) {
      var q = filtro(d.q), inact = String(d.inactivas) === "1", esp = d.especie || "";
      var l = tarjetas(st).filter(function (t) {
        if (!inact && !t.activo) return false;
        if (esp && t.especie !== esp) return false;
        return !q.f || t._busca.indexOf(q.f) >= 0 || (q.dig.length >= 3 && digitos(t.tel).indexOf(q.dig) >= 0);
      }).sort(porNombre);
      return { total: l.length, mascotas: l.slice(0, 200).map(limpia) };
    };
    x.LECTURAS["/api/mas/duenos"] = function (st, d) {
      var q = filtro(d.q), inact = String(d.inactivos) === "1", act = tarjetas(st).filter(function (t) { return t.activo; });
      var l = duenosTodos(st).filter(function (dn) {
        if (!inact && dn.activo === false) return false;
        if (!q.f) return true;
        return sinTildes(dn.nombre).indexOf(q.f) >= 0 || (q.dig.length >= 3 && [dn.telefono, dn.telefono2, dn.documento].some(function (t) { return digitos(t).indexOf(q.dig) >= 0; }));
      }).sort(porNombre);
      return { total: l.length, duenos: l.slice(0, 200).map(function (dn) {
        return { id: dn.id, nombre: dn.nombre, telefono: dn.telefono || "", telefono2: dn.telefono2 || "", documento: dn.documento || "", saldo: n0(dn.saldo), activo: dn.activo !== false,
          mascotas: act.filter(function (t) { return mismo(st, t.duenoId, dn.id); }).map(function (t) { return t.nombre; }) };
      }) };
    };
    function duenoJson(st, id) {
      var dn = duenoFull(st, id);
      if (!dn) throw err("Ese dueño no existe.");
      dn.mascotas = tarjetas(st).filter(function (t) { return mismo(st, t.duenoId, dn.id); }).sort(porNombre).map(limpia);
      return dn;
    }
    x.LECTURAS["/api/mas/dueno"] = function (st, d) { return duenoJson(st, n0(d.id)); };
    x.LECTURAS["/api/mas/ficha"] = function (st, d) { return masFicha(st, n0(d.id)); };
    x.LECTURAS["/api/mas/precios"] = function (st, d) {
      var id = n0(d.mascota), mas = masDe(st, id), t = tarjetaDe(st, id);
      if (!mas || !t) throw err("Esa mascota no existe.");
      return { mascota: t.id, nombre: t.nombre, tamano: mas.tamano || "", servicios: clon(mas.precios || []) };
    };

    // ---------- EFECTOS ----------
    x.NUEVOS["/api/mas/dueno/guardar"] = ["dueno"];
    x.NUEVOS["/api/mas/mascota/guardar"] = ["mascota", "dueno"];
    x.NUEVOS["/api/mas/foto/subir"] = ["foto"];

    var CAMPOS_DUENO = ["nombre", "telefono", "telefono2", "documento", "direccion", "correo", "nota"];
    /** Guarda un dueño con las reglas de MascotasDatos.GuardarDueno. id 0 = nuevo. Devuelve el id. */
    function guardarDueno(st, id, datos, idNuevo, activo) {
      id = id ? st.real(id) : 0;
      var dn = id ? duenoFull(st, id) : { id: 0, nombre: "", documento: "", telefono: "", telefono2: "", direccion: "", correo: "", nota: "", saldo: 0, cupo: 0, activo: true };
      if (!dn) throw err("Ese dueño no existe.");
      CAMPOS_DUENO.forEach(function (k) { if (k in datos) dn[k] = String(datos[k] == null ? "" : datos[k]).trim(); });
      if (activo != null) dn.activo = activo;
      if (!dn.nombre) throw err("Escribe el nombre del dueño.");
      var tel = digitos(dn.telefono);
      if (tel.length > 0 && tel.length < 7) throw err("El teléfono parece incompleto.");
      if (tel.length > 0) duenosTodos(st).forEach(function (o) {
        if (o.activo !== false && !mismo(st, o.id, id || 0) && digitos(o.telefono) === tel) throw err("Ese teléfono ya es de " + o.nombre + ". Búscalo y agrégale la mascota.");
      });
      if (!dn.activo && id && tarjetas(st).some(function (t) { return t.activo && mismo(st, t.duenoId, id); }))
        throw err(dn.nombre + " todavía tiene mascotas activas: desactívalas o pásalas a otro dueño primero.");
      if (!id) id = idNuevo || h.idNuevo();
      dn.id = id; dn.duenoId = id;
      st.poner("mas_dueno", id, clon(dn));
      if (st.get("dueno", id)) { var b = st.mut("dueno", id); b.nombre = dn.nombre; b.telefono = dn.telefono; b.telefono2 = dn.telefono2; }
      else if (dn.activo) st.poner("dueno", id, { id: id, nombre: dn.nombre, telefono: dn.telefono, telefono2: dn.telefono2, saldo: n0(dn.saldo), cupo: n0(dn.cupo) });
      // lo que se ve del dueño en sus mascotas
      tarjetas(st).forEach(function (t) {
        if (!mismo(st, t.duenoId, id)) return;
        var m = st.get("mascota", t.id);
        if (m) {
          m = st.mut("mascota", t.id); m.dueno = dn.nombre; m.tel = dn.telefono; m.busca = busca(m, dn);
          if (m.ficha) { m.ficha.dueno = dn.nombre; m.ficha.tel = dn.telefono; }
        }
        if (st.get("mas_ficha", t.id)) {
          var xf = masMut(st, t.id); xf.mas.dueno = clon(dn);
          if (xf.tarjeta) { xf.tarjeta.dueno = dn.nombre; xf.tarjeta.tel = dn.telefono; }
          if (xf.base) { xf.base.dueno = dn.nombre; xf.base.tel = dn.telefono; }
        }
      });
      return id;
    }
    x.EFECTOS["/api/mas/dueno/guardar"] = function (st, d) {
      var id = n0(d.id);
      return duenoJson(st, guardarDueno(st, id, d, d._nuevo && d._nuevo.dueno, id && "activo" in d ? siNo(d.activo) : null));
    };

    /** La mascota con todos sus campos y su dueño (como "Nueva mascota" / "Corregir" del PC). */
    function guardarMascota(st, d, soloDueno) {
      var id = n0(d.id) ? st.real(n0(d.id)) : 0;
      var m = id ? st.get("mascota", id) : null, t0 = id ? tarjetaDe(st, id) : null, mas = id ? masDe(st, id) : null;
      if (id && (!mas || !t0)) throw err("Esa mascota no existe.");
      var nombre = String(d.nombre != null ? d.nombre : (t0 ? t0.nombre : "")).trim();
      if (!nombre) throw err("Escribe el nombre de la mascota.");
      var duenoId = "duenoId" in d ? (n0(d.duenoId) ? st.real(n0(d.duenoId)) : 0) : (t0 ? st.real(t0.duenoId) : 0);
      var dd = d.dueno && typeof d.dueno === "object" ? d.dueno : null;
      if (soloDueno) {
        if (!duenoId || !duenoFull(st, duenoId)) throw err("Escoge el dueño nuevo.");
        if (mismo(st, duenoId, t0.duenoId)) throw err(nombre + " ya es de " + duenoFull(st, duenoId).nombre + ".");
      }
      if (duenoId) { if (!duenoFull(st, duenoId)) throw err("Ese dueño ya no existe: escógelo otra vez."); }
      else if (!dd || !String(dd.nombre || "").trim()) throw err("Escribe el nombre del dueño.");
      // primero se revisa lo de la mascota (si algo está mal, no se toca al dueño)
      var v = mas ? clon(mas) : { especie: "Perro", raza: "", color: "", tamano: "", sexo: "", nacimiento: "", peso: 0, esterilizado: false, alerta: "", nota: "", activo: true, fotos: [], historial: [], hayMas: false, precios: [] };
      if ("especie" in d) v.especie = escoger(d.especie, ["Perro", "Gato", "Otro"], "Perro");
      if ("sexo" in d) v.sexo = escoger(d.sexo, ["", "Macho", "Hembra"], "");
      if ("raza" in d) v.raza = String(d.raza || "").trim();
      if ("color" in d) v.color = String(d.color || "").trim();
      if ("tamano" in d) v.tamano = escoger(d.tamano, [""].concat(TAMANOS), "");
      if ("peso" in d) v.peso = h.leerCantidad(d.peso);
      if ("esterilizado" in d) v.esterilizado = siNo(d.esterilizado);
      if ("nacimiento" in d) {
        var tn = String(d.nacimiento || "").trim();
        if (tn && !h.fecha(tn)) throw err("Revisa la fecha de nacimiento.");
        v.nacimiento = tn ? h.diaTexto(tn) : "";
      }
      if ("alerta" in d) v.alerta = String(d.alerta || "").trim();
      if ("nota" in d) v.nota = String(d.nota || "").trim();
      var activo = !id ? true : ("activo" in d ? siNo(d.activo) : v.activo !== false);
      if (v.nacimiento && v.nacimiento > h.diaDe(new Date())) throw err("La fecha de nacimiento no puede ser futura.");
      if (v.peso < 0 || v.peso > 200) throw err("Revisa el peso (en kilos).");
      if (duenoId && activo) {
        var igual = tarjetas(st).filter(function (t) { return t.activo && mismo(st, t.duenoId, duenoId) && !mismo(st, t.id, id || 0) && sinTildes(t.nombre) === sinTildes(nombre); })[0];
        if (igual) throw err(duenoFull(st, duenoId).nombre + " ya tiene una mascota llamada " + igual.nombre + ".");
      }
      // el dueño (escogido y corregido, o nuevo); queda activo como en el PC
      if (dd) duenoId = guardarDueno(st, duenoId, dd, d._nuevo && d._nuevo.dueno, true);
      else { var dz = duenoFull(st, duenoId); if (dz && dz.activo === false) guardarDueno(st, duenoId, {}, null, true); }
      var dn = duenoFull(st, duenoId);

      v.activo = activo; v.edad = edadTexto(v.nacimiento); v.dueno = clon(dn);
      var esp = {}; (v.precios || []).forEach(function (p) { if (p.especial != null) esp[p.id] = p.especial; });
      v.precios = preciosLista(st, v.tamano, esp);
      if (!id) id = (d._nuevo && d._nuevo.mascota) || h.idNuevo();
      var t = { id: id, nombre: nombre, especie: v.especie, raza: v.raza, color: v.color, tamano: v.tamano, sexo: v.sexo, alerta: v.alerta, nota: v.nota,
        duenoId: dn.id, dueno: dn.nombre, tel: dn.telefono || "", foto: t0 ? n0(t0.foto) : 0 };
      t.desc = descripcion(t, v.nacimiento);
      var cambiar = function (f) {
        if (!f) return;
        f.nombre = nombre; f.especie = v.especie; f.desc = t.desc; f.sexo = v.sexo; f.peso = pesoTexto(v.peso); f.alerta = v.alerta; f.nota = v.nota;
        f.dueno = dn.nombre; f.duenoId = dn.id; f.tel = dn.telefono || ""; f.tamano = v.tamano;
      };
      var xf0 = st.get("mas_ficha", id);
      var mm = m ? st.mut("mascota", m.id) : null;
      if (!mm && activo) {   // nueva, o una inactiva que vuelve
        mm = st.poner("mascota", id, {});
        if (xf0 && xf0.base) { mm.ficha = clon(xf0.base); delete mm.ficha.turno; }
      }
      if (mm) {
        Object.keys(t).forEach(function (k) { mm[k] = t[k]; });
        mm.activo = activo; mm.busca = busca(mm, dn);
        mm.precios = v.precios.map(function (p) { return { id: p.id, nombre: p.nombre, precio: p.precio, especial: p.especial != null }; });
        cambiar(mm.ficha);
      }
      var reg = xf0 ? masMut(st, id) : st.poner("mas_ficha", id, {});
      reg.mas = v;
      if (!activo && reg.base) cambiar(reg.base);
      if (reg.tarjeta) reg.tarjeta = Object.assign({}, t, { activo: activo });
      var r = masFicha(st, id); r.mascota = id; r.duenoId = dn.id; return r;
    }
    x.EFECTOS["/api/mas/mascota/guardar"] = function (st, d) { return guardarMascota(st, d, false); };
    x.EFECTOS["/api/mas/mascota/cambiar-dueno"] = function (st, d) { var r = guardarMascota(st, { id: d.id, duenoId: d.duenoId }, true); delete r.duenoId; return r; };

    x.EFECTOS["/api/mas/atencion"] = function (st, d, c) {
      var id = n0(d.mascota), mas = masDe(st, id);
      if (!mas) throw err("Esa mascota no existe.");
      var tipo = String(d.tipo || "").trim(), valor = h.leerPlata(d.valor), peso = h.leerCantidad(d.peso);
      if (!tipo) throw err("Escoge qué se le hizo.");
      var hecho = c.hecho, fd = d.fecha ? h.fecha(d.fecha) : null;
      if (d.fecha && !fd) throw err("Revisa la fecha.");
      if (fd && h.diaDe(fd) !== h.diaDe(c.hecho)) {
        if (h.diaDe(fd) > h.diaDe(c.hecho)) throw err("La fecha no puede ser futura.");
        hecho = new Date(fd.getFullYear(), fd.getMonth(), fd.getDate(), 12, 0, 0);
      }
      if (peso < 0 || peso > 200) throw err("Revisa el peso (en kilos).");
      if (st.get("mascota", id)) x.EFECTOS["/api/atencion"](st, { mascota: id, tipo: tipo, detalle: d.detalle, valor: valor, peso: peso }, { u: c.u, hecho: hecho, ref: c.ref, op: c.op });
      else {   // inactiva: directo a su historial completo
        var reg0 = masMut(st, id);
        reg0.mas.historial.unshift({ id: 0, fecha: h.ddMMyyyy(hecho), hora: "", tipo: tipo, detalle: String(d.detalle || "").trim(), valor: valor, peso: peso, atendio: c.u.nombre || "", anulada: false, enCamino: true });
        if (reg0.base) { reg0.base.total = plata(h.leerPlata(reg0.base.total) + valor); }
      }
      if (peso > 0) { var reg = masMut(st, id); reg.mas.peso = peso; }
      return masFicha(st, id);
    };

    x.EFECTOS["/api/mas/atencion/anular"] = function (st, d) {
      var id = n0(d.mascota), aid = n0(d.id);
      if (!masDe(st, id)) throw err("Esa mascota no existe.");
      var a = (masDe(st, id).historial || []).filter(function (y) { return aid > 0 && Number(y.id) === aid; })[0];
      if (!a) throw err("Esa atención no está en el historial de esta mascota.");
      if (a.anulada) throw err("Esa atención ya estaba anulada.");
      if (!String(d.motivo || "").trim()) throw err("Escribe por qué se anula.");
      var reg = masMut(st, id);
      reg.mas.historial.forEach(function (y) { if (Number(y.id) === aid) y.anulada = true; });
      var m = st.get("mascota", id), f = m ? st.mut("mascota", m.id).ficha : (reg.base || null);
      if (f && f.historial) {
        var i = -1;
        f.historial.forEach(function (y, j) { if (i < 0 && y.fecha === a.fecha && y.tipo === a.tipo && h.leerPlata(y.valor) === n0(a.valor)) i = j; });
        if (i >= 0) f.historial.splice(i, 1);
        f.total = plata(Math.max(0, h.leerPlata(f.total) - n0(a.valor)));
      }
      return masFicha(st, id);
    };

    // ---------- fotos ----------
    function idxFoto(st, fotos, fid) { var i = -1; (fotos || []).forEach(function (p, j) { if (i < 0 && mismo(st, p.id, fid)) i = j; }); return i; }
    /** Las fotos de "mas" (la principal primero) pasan a la ficha de siempre y a la tarjeta. */
    function repartirFotos(st, id, reg) {
      var fotos = reg.mas.fotos || [];
      if (fotos.length && !fotos.some(function (p) { return p.principal; })) fotos[0].principal = true;
      fotos.sort(function (a, b) { return (b.principal ? 1 : 0) - (a.principal ? 1 : 0); });
      var pid = fotos.length ? fotos[0].id : 0, ids = fotos.map(function (p) { return p.id; });
      // si la principal es una de las demás, su miniatura (mas_mini) sirve para las tarjetas y la búsqueda
      if (pid && !h.urlFoto(st, pid)) { var mm = st.get("mas_mini", pid); if (mm && mm.mini) st.fotosOp[String(st.real(pid))] = { foto: /^data:/.test(mm.mini) ? mm.mini : "data:image/jpeg;base64," + mm.mini, ref: null, mascota: st.real(id) }; }
      var m = st.get("mascota", id);
      if (m) { m = st.mut("mascota", m.id); m.foto = pid; if (m.ficha) m.ficha.fotos = ids.slice(); }
      if (reg.tarjeta) reg.tarjeta.foto = pid;
      if (reg.base) reg.base.fotos = ids.slice();
    }
    /** Una foto que tomó la ruta de siempre (/api/foto/guardar) no se puede tocar hasta que llegue al PC (su número no viaja). */
    function revisarFoto(st, fid) {
      var k = String(st.real(fid));
      if (Number(k) < 0 && !(st.masFotos && st.masFotos[k])) throw err("Esa foto todavía no llega al computador: espera a que se sincronice para cambiarla.");
    }
    x.EFECTOS["/api/mas/foto/subir"] = function (st, d, c) {
      var id = n0(d.mascota);
      if (!masDe(st, id)) throw err("Esa mascota no existe.");
      if (!d.foto) throw err("No llegó la foto.");
      var fid = (d._nuevo && d._nuevo.foto) || h.idNuevo();
      st.masFotos = st.masFotos || {}; st.masFotos[String(fid)] = 1;
      st.fotosOp[String(fid)] = { foto: d.foto, ref: c.ref, mascota: st.real(id) };
      var reg = masMut(st, id);
      reg.mas.fotos = reg.mas.fotos || [];
      reg.mas.fotos.splice(reg.mas.fotos.length ? 1 : 0, 0, { id: fid, principal: !reg.mas.fotos.length, fecha: h.ddMMyyyy(c.hecho) });   // como el PC: la principal y luego la más nueva
      repartirFotos(st, id, reg);
      var r = masFicha(st, id); r.foto = fid; return r;
    };
    x.EFECTOS["/api/mas/foto/principal"] = function (st, d) {
      var id = n0(d.mascota), mas = masDe(st, id);
      if (!mas) throw err("Esa mascota no existe.");
      if (idxFoto(st, masFicha(st, id).mas.fotos, n0(d.id)) < 0) throw err("Esa foto ya no está en las fotos de esta mascota.");
      revisarFoto(st, n0(d.id));
      var reg = masMut(st, id);
      reg.mas.fotos.forEach(function (p) { p.principal = mismo(st, p.id, n0(d.id)); });
      repartirFotos(st, id, reg);
      return masFicha(st, id);
    };
    x.EFECTOS["/api/mas/foto/quitar"] = function (st, d) {
      var id = n0(d.mascota), mas = masDe(st, id);
      if (!mas) throw err("Esa mascota no existe.");
      if (idxFoto(st, masFicha(st, id).mas.fotos, n0(d.id)) < 0) throw err("Esa foto ya no está en las fotos de esta mascota.");
      revisarFoto(st, n0(d.id));
      var reg = masMut(st, id), i = idxFoto(st, reg.mas.fotos, n0(d.id)), q = reg.mas.fotos.splice(i, 1)[0];
      delete st.fotosOp[String(q.id)]; delete st.fotosOp[String(st.real(q.id))];
      reg.mas.fotos.forEach(function (p) { p.principal = p.principal && !mismo(st, p.id, q.id); });
      repartirFotos(st, id, reg);
      return masFicha(st, id);
    };

    // ---------- precios especiales ----------
    x.EFECTOS["/api/mas/precios/guardar"] = function (st, d) {
      var id = n0(d.mascota);
      if (!masDe(st, id)) throw err("Esa mascota no existe.");
      var reg = masMut(st, id), porId = {};
      reg.mas.precios = preciosLista(st, reg.mas.tamano, (function () { var e = {}; (reg.mas.precios || []).forEach(function (p) { if (p.especial != null) e[p.id] = p.especial; }); return e; })());
      reg.mas.precios.forEach(function (p) { porId[p.id] = p; });
      (d.precios || []).forEach(function (y) {
        var p = porId[n0(y.id)];
        if (!p) throw err("Ese servicio ya no existe: vuelve a abrir los precios.");
        var t = String(y.precio == null ? "" : y.precio).trim(), val = t === "" ? null : h.leerPlata(t);
        if (val != null && val === n0(p.porTamano)) val = null;
        p.especial = val; p.precio = val != null ? val : n0(p.porTamano);
      });
      var m = st.get("mascota", id);
      if (m) { m = st.mut("mascota", m.id); m.precios = reg.mas.precios.map(function (p) { return { id: p.id, nombre: p.nombre, precio: p.precio, especial: p.especial != null }; }); }
      return x.LECTURAS["/api/mas/precios"](st, { mascota: id });
    };
  }
  if (G.MotorNube && G.MotorNube.extender) G.MotorNube.extender(motorExtension);

  // ======================= PANTALLAS (solo en la página) =======================
  if (typeof document === "undefined" || typeof G.api !== "function") return;

  function esNube() { return typeof MODO_NUBE !== "undefined" && MODO_NUBE; }
  /** La foto que se puede mostrar: la del PC o, en la nube, también la miniatura de las demás fotos (mas_mini). */
  function imgUrl(id, lado) {
    if (!id) return "";
    var u = imgSrc(id, lado);
    if (u || !esNube() || !H) return u;
    try { var mm = H.estadoActual().get("mas_mini", id); return mm && mm.mini ? (/^data:/.test(mm.mini) ? mm.mini : "data:image/jpeg;base64," + mm.mini) : ""; } catch (e) { return ""; }
  }
  function telLink(t) { return t ? '<a href="tel:' + esc(t) + '" style="color:var(--pri2);font-weight:700;text-decoration:none">📞 ' + esc(t) + '</a>' : ''; }
  function waLink(t) {
    var d = String(t || "").replace(/\D/g, ""); if (d.length === 10 && d.charAt(0) === "3") d = "57" + d;
    return d.length >= 10 ? '<a href="https://wa.me/' + d + '" target="_blank" rel="noopener" style="color:#16a34a;font-weight:700;text-decoration:none">💬 WhatsApp</a>' : '';
  }
  function opciones(lista, valor, vacio) { return (vacio != null ? '<option value="">' + esc(vacio) + '</option>' : '') + lista.map(function (o) { return '<option' + (o === valor ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join(""); }
  function kg(p) { return p > 0 ? String(Math.round(p * 100) / 100).replace(".", ",") + " kg" : ""; }
  function marca(texto) { return '<label style="display:flex;gap:8px;align-items:center;font-size:15px;color:var(--osc)">' + texto + '</label>'; }

  G.CelMenu = G.CelMenu || [];
  G.CelMenu.push({ k: "mas", icono: "🐶", texto: "Mascotas y dueños", linea: "Fichas, dueños y fotos", grupo: "atender", orden: 20, abrir: function () { pantallaMascotas(); } });

  // Estilos de esta sección (las pestañas son las mismas de Caja y Ventas: mismo id, la primera que cargue las deja).
  (function estilos() {
    if (!document.getElementById("mc-pestanas")) {
      var p = document.createElement("style"); p.id = "mc-pestanas";
      p.textContent = ".pestanas{display:flex;gap:4px;background:var(--borde);border-radius:12px;padding:4px;margin:6px 0 8px}" +
        ".pestanas button{flex:1;min-height:44px;border-radius:9px;font-weight:700;font-size:15px;color:var(--gris);background:none;padding:4px 6px;min-width:0}" +
        ".pestanas button.on{background:#fff;color:var(--pri2);box-shadow:0 1px 3px rgba(0,0,0,.15)}" +
        ".pest-linea{font-size:13px;color:var(--gris);margin:0 4px 6px}" +
        ".fila-b{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.fila-b>.btn{flex:1 1 140px;width:auto;font-size:15px;padding:12px 10px;min-height:48px}";
      document.head.appendChild(p);
    }
    var s = document.createElement("style");
    s.textContent = ".mas-lista{display:grid;gap:6px;margin-top:8px}.mas-lista .mrow.anulado{opacity:.55}" +
      ".mas-al{color:var(--rojo)}.mas-debe{background:var(--rcl,#fee2e2);color:var(--rojo)}.mas-favor{background:var(--vcl,#dcfce7);color:var(--verde)}" +
      ".mas-check{display:flex;gap:8px;align-items:center;font-size:15px;color:var(--osc);min-height:44px}" +
      ".mas-fin{height:76px}.mas-esp{display:flex;gap:8px}.mas-esp button{flex:1;min-height:48px;border-radius:12px;border:1.5px solid var(--borde);background:#fff;font-weight:700;font-size:15px;color:var(--osc)}" +
      ".mas-esp button.on{background:var(--pricl);border-color:var(--pri);color:var(--pri2)}" +
      "details.mas-mas{margin-top:12px;border-top:1px solid var(--borde);padding-top:4px}details.mas-mas>summary{min-height:44px;display:flex;align-items:center;font-weight:700;color:var(--pri2);cursor:pointer;list-style:none}" +
      "details.mas-mas>summary::-webkit-details-marker{display:none}" +
      ".mas-ayuda{display:block;font-size:12px;color:var(--gris);font-weight:400;margin-top:2px}" +
      ".mas-due{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center}" +
      ".mas-paso{margin-top:12px}.mas-paso>*{width:100%}" +
      ".mas-nota{background:var(--amcl,#fef3c7);color:#92400e;border-radius:10px;padding:10px 12px;margin-bottom:8px;font-weight:600;overflow-wrap:anywhere}" +
      ".mas-sec{display:flex;gap:8px;margin-top:10px}.mas-sec button{flex:1 1 0;min-width:0;min-height:46px;border-radius:12px;background:#fff;border:1.5px solid var(--borde);font-weight:700;font-size:15px;color:var(--osc);padding:4px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".mas-sec-ay{font-size:12px;color:var(--gris);margin:4px 2px 0}" +
      "details.mas-pl{background:#fff;border-radius:12px;margin-top:10px}details.mas-pl>summary{padding:12px;font-weight:800;min-height:44px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      "details.mas-pl>div{padding:0 12px 12px}" +
      ".mas-tel{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.mas-tel .btn{font-size:15px;padding:12px 6px;text-align:center;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:46px}" +
      ".mas-links{display:flex;flex-wrap:wrap;gap:2px 14px;margin-top:2px}.mas-links .link{min-height:40px;font-size:14px;text-align:left}";
    document.head.appendChild(s);
  })();
  /** Una mascota en un renglón (como el buscador de Hoy): foto de 44 px, ⚠️, nombre, raza y dueño. */
  function renglonMascota(m, conDueno) {
    var u = imgUrl(m.foto, 120);
    return '<button class="mrow' + (m.activo === false ? " anulado" : "") + '" data-id="' + m.id + '">' +
      (u ? '<img loading="lazy" src="' + esc(u) + '" alt="">' : '<div class="sf">' + emoji(m.especie) + '</div>') +
      '<div class="n"><b>' + (m.alerta ? '<span class="mas-al" title="' + esc(m.alerta) + '">⚠️ </span>' : '') + esc(m.nombre) + (m.activo === false ? " (inactiva)" : "") + '</b>' +
      '<small>' + esc([m.desc, conDueno ? (m.dueno ? "👤 " + m.dueno : "") : "", conDueno ? m.tel : ""].filter(function (y) { return y; }).join(" · ")) + '</small>' +
      (m.alerta ? '<small class="mas-al">' + esc(m.alerta) + '</small>' : '') + '</div></button>';
  }

  // ======================= LISTA DE MASCOTAS Y DE DUEÑOS =======================
  var L = { pestana: "mascotas", q: "", especie: "", inactivas: false, n: 0 };
  function pantallaMascotas(p) {
    if (p) L.pestana = p;
    if (typeof apagarCamara === "function") apagarCamara();
    var esM = L.pestana === "mascotas";
    pantalla("Mascotas", esM ? "Las fichas" : "Los dueños", '<div class="pestanas" role="tablist"><button role="tab" data-p="mascotas"' + (esM ? ' class="on"' : '') + '>🐾 Mascotas</button>' +
      '<button role="tab" data-p="duenos"' + (esM ? '' : ' class="on"') + '>👤 Dueños</button></div>' +
      '<input class="buscar" id="mBus" type="search" autocomplete="off" enterkeyhint="search" style="margin-top:4px" placeholder="🔍 ' + (esM ? "Mascota, dueño, raza o teléfono" : "Nombre, celular o cédula") + '" value="' + esc(L.q) + '">' +
      (esM ? '<div class="chips">' + [["", "Todas"], ["Perro", "🐶 Perros"], ["Gato", "🐱 Gatos"], ["Otro", "🐾 Otros"]].map(function (e) {
        return '<button class="chip esp' + (L.especie === e[0] ? " on" : "") + '" data-e="' + e[0] + '">' + e[1] + '</button>'; }).join("") + '</div>' : '') +
      '<label class="mas-check"><input type="checkbox" id="mInac" style="width:22px;height:22px"' + (L.inactivas ? " checked" : "") + '> Ver también ' + (esM ? "las inactivas" : "los inactivos") + '</label>' +
      '<div class="nota" id="mCuenta" style="color:var(--gris);font-weight:400"></div><div id="mLista" class="mas-lista"><div class="vacio">Cargando…</div></div><div class="mas-fin"></div>' +
      '<button class="fab" id="mNuevo">➕ ' + (esM ? "Mascota nueva" : "Dueño nuevo") + '</button>', function () { pantallaMascotas(); });
    todos(app, "[data-p]", function (b) { b.onclick = function () { if (L.pestana === b.dataset.p) return; L.pestana = b.dataset.p; pantallaMascotas(); }; });
    todos(app, ".esp", function (b) { b.onclick = function () { L.especie = b.dataset.e; todos(app, ".esp", function (y) { y.classList.toggle("on", y === b); }); cargarLista(); }; });
    var bus = document.getElementById("mBus"), t = null;
    bus.oninput = function () { clearTimeout(t); t = setTimeout(function () { L.q = bus.value.trim(); cargarLista(); }, 300); };
    document.getElementById("mInac").onchange = function () { L.inactivas = this.checked; cargarLista(); };
    document.getElementById("mNuevo").onclick = function () { if (esM) hojaMascota(null); else hojaDueno(null, function (dn) { pantallaDueno(dn.id); }); };
    cargarLista();
  }
  function cargarLista() {
    var l = document.getElementById("mLista"); if (!l) return;
    var esM = L.pestana === "mascotas";
    var ruta = (esM ? "/api/mas/lista" : "/api/mas/duenos") + "?q=" + encodeURIComponent(L.q) + (L.inactivas ? (esM ? "&inactivas=1" : "&inactivos=1") : "") +
      (esM && L.especie ? "&especie=" + encodeURIComponent(L.especie) : "");
    var k = ++L.n;
    api(ruta).then(function (j) {
      var lista = document.getElementById("mLista"); if (!lista || k !== L.n) return;
      var filas = esM ? j.mascotas : j.duenos, nom = esM ? ["mascota", "mascotas"] : ["dueño", "dueños"];
      document.getElementById("mCuenta").textContent = j.total + " " + (j.total === 1 ? nom[0] : nom[1]) + (j.total > filas.length ? " (se ven los primeros " + filas.length + ": busca para ver otros)" : "");
      lista.innerHTML = esM ? filas.map(function (m) { return renglonMascota(m, true); }).join("") || '<div class="vacio">No hay mascotas con eso.</div>' : filas.map(function (d) {
        return '<button class="mrow' + (d.activo ? "" : " anulado") + '" data-id="' + d.id + '"><div class="sf">👤</div><div class="n"><b>' + esc(d.nombre) + (d.activo ? "" : " (inactivo)") + '</b>' +
          '<small>🐾 ' + esc(d.mascotas.length ? d.mascotas.join(", ") : "sin mascotas activas") + '</small>' +
          '<small>' + esc([d.telefono, d.telefono2, d.documento ? "C.C. " + d.documento : ""].filter(function (v) { return v; }).join(" · ")) + '</small></div>' +
          (d.saldo > 0 ? '<span class="marca-t mas-debe">debe ' + plata(d.saldo) + '</span>' : d.saldo < 0 ? '<span class="marca-t mas-favor">a favor ' + plata(-d.saldo) + '</span>' : '') + '</button>';
      }).join("") || '<div class="vacio">No hay dueños con eso.</div>';
      todos(lista, "[data-id]", function (b) { b.onclick = function () { if (esM) G.abrirFicha(+b.dataset.id); else pantallaDueno(+b.dataset.id); }; });
    }, function (e) { var lista = document.getElementById("mLista"); if (lista) lista.innerHTML = '<div class="vacio">' + esc(e.message) + '</div>'; });
  }

  // ======================= UN DUEÑO =======================
  function pantallaDueno(id) {
    api("/api/mas/dueno?id=" + id).then(function (dn) {
      var filas = [["Celular", telLink(dn.telefono) + (dn.telefono ? " &nbsp; " + waLink(dn.telefono) : "")], ["Otro teléfono", telLink(dn.telefono2)], ["Cédula", esc(dn.documento)],
        ["Dirección", esc(dn.direccion)], ["Correo", esc(dn.correo)], ["Nota", esc(dn.nota)]].filter(function (r) { return r[1]; });
      pantalla(dn.nombre, dn.activo ? "Dueño" : "Dueño inactivo", '<div class="card"><h3 style="overflow-wrap:anywhere">' + esc(dn.nombre) + '</h3>' +
        filas.map(function (r) { return '<div class="linea"><span class="gris">' + r[0] + '</span><span style="text-align:right;overflow-wrap:anywhere;min-width:0">' + r[1] + '</span></div>'; }).join("") +
        (dn.saldo ? '<div class="linea total"><span>' + (dn.saldo > 0 ? "Debe" : "A favor") + '</span><b' + (dn.saldo > 0 ? ' class="rojo"' : '') + '>' + plata(Math.abs(dn.saldo)) + '</b></div>' : '') +
        (dn.activo ? '' : '<div class="aviso">Este dueño está inactivo.</div>') + '</div>' +
        '<div class="fila-b"><button class="btn b-verde" id="dMas">➕ Agregarle una mascota</button><button class="btn b-neu" id="dEdit">✏️ Corregir sus datos</button></div>' +
        '<div class="titulo">SUS MASCOTAS</div><div class="mas-lista">' + (dn.mascotas.map(function (m) { return renglonMascota(m, false); }).join("") ||
          '<div class="vacio">Todavía no tiene mascotas.</div>') + '</div>', function () { pantallaDueno(id); });
      todos(app, ".mrow[data-id]", function (b) { b.onclick = function () { G.abrirFicha(+b.dataset.id); }; });
      document.getElementById("dEdit").onclick = function () { hojaDueno(dn, function () { pantallaDueno(dn.id); }); };
      document.getElementById("dMas").onclick = function () { hojaMascota(null, { dueno: dn }); };
    }, function (e) { toast(e.message, true); });
  }

  function hojaDueno(dn, listo) {
    var nuevo = !dn; dn = dn || {};
    var v = hoja('<h2>' + (nuevo ? "➕ Dueño nuevo" : "✏️ " + esc(dn.nombre)) + '</h2>' +
      '<label>NOMBRE COMPLETO</label><input id="dNom" value="' + esc(dn.nombre) + '">' +
      '<div class="fila"><div><label>CELULAR</label><input id="dTel" inputmode="tel" value="' + esc(dn.telefono) + '"></div><div><label>OTRO TELÉFONO</label><input id="dTel2" inputmode="tel" value="' + esc(dn.telefono2) + '"></div></div>' +
      '<label>CÉDULA</label><input id="dDoc" inputmode="numeric" value="' + esc(dn.documento) + '"><label>DIRECCIÓN</label><input id="dDir" value="' + esc(dn.direccion) + '">' +
      '<label>CORREO</label><input id="dCor" type="email" value="' + esc(dn.correo) + '"><label>NOTA</label><input id="dNota" value="' + esc(dn.nota) + '">' +
      (nuevo ? '' : '<br>' + marca('<input type="checkbox" id="dAct" style="width:22px;height:22px"' + (dn.activo !== false ? " checked" : "") + '> Activo (desmárcalo si ya no viene)')) +
      '<br><button class="btn b-verde" id="dOk">💾 Guardar</button>');
    q(v, "#dOk").onclick = function () {
      var b = this;
      var datos = { id: nuevo ? 0 : dn.id, nombre: q(v, "#dNom").value, telefono: q(v, "#dTel").value, telefono2: q(v, "#dTel2").value, documento: q(v, "#dDoc").value,
        direccion: q(v, "#dDir").value, correo: q(v, "#dCor").value, nota: q(v, "#dNota").value };
      if (!nuevo) datos.activo = q(v, "#dAct").checked ? "1" : "0";
      if (!datos.nombre.trim()) { toast("Escribe el nombre del dueño.", true); return; }
      b.disabled = true;
      api("/api/mas/dueno/guardar", datos).then(function (r) { v.remove(); vibrar(); toast("✔ " + r.nombre + " guardado"); if (listo) listo(r); }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  }

  /** Escoger un dueño (buscando por nombre, celular o cédula). */
  function escogerDueno(alEscoger, titulo) {
    var v = hoja('<h2>' + esc(titulo || "🔍 Escoger el dueño") + '</h2><input class="buscar" id="eBus" placeholder="Nombre, celular o cédula" style="margin-top:0"><div class="lista" id="eLista"><div class="vacio">Cargando…</div></div>');
    var bus = q(v, "#eBus"), t = null;
    var buscarD = function () {
      api("/api/mas/duenos?q=" + encodeURIComponent(bus.value.trim())).then(function (j) {
        q(v, "#eLista").innerHTML = j.duenos.slice(0, 60).map(function (d) {
          return '<button class="item" data-id="' + d.id + '"><div class="n"><b>' + esc(d.nombre) + '</b><small>' + esc([d.telefono, d.documento].filter(function (y) { return y; }).join(" · ")) +
            '</small><small>🐾 ' + esc(d.mascotas.join(", ") || "—") + '</small></div></button>';
        }).join("") || '<div class="vacio">Nadie con eso.</div>';
        todos(v, "#eLista [data-id]", function (b) { b.onclick = function () { var d = j.duenos.filter(function (y) { return String(y.id) === b.dataset.id; })[0]; v.remove(); alEscoger(d); }; });
      }, function (e) { toast(e.message, true); });
    };
    bus.oninput = function () { clearTimeout(t); t = setTimeout(buscarD, 300); };
    buscarD();
  }

  // ======================= NUEVA O CORREGIR MASCOTA (DlgMascota) =======================
  /** f = ficha de /api/mas/ficha (null = nueva). op.dueno = dueño ya escogido; op.conFoto = guardarle la foto que se tomó en Reconocer. */
  function hojaMascota(f, op) {
    op = op || {};
    var m = f ? f.mas : null, nueva = !f;
    var esp0 = m ? m.especie : (["Perro", "Gato", "Otro"].indexOf(S.especie) >= 0 ? S.especie : "Perro");
    var v = hoja('<h2>' + (nueva ? "➕ Mascota nueva" : "✏️ Corregir a " + esc(f.nombre)) + '</h2>' +
      (op.conFoto && S.captura && S.capturaUrl ? '<div style="display:flex;gap:10px;align-items:center"><img src="' + esc(S.capturaUrl) + '" alt="" style="width:72px;height:72px;object-fit:cover;border-radius:10px;flex:none">' +
        '<span class="gris" style="font-size:13px">Se guarda con esta foto: la próxima vez la reconoce.</span></div>' : '') +
      '<label>' + (nueva ? "¿CÓMO SE LLAMA?" : "NOMBRE DE LA MASCOTA") + '</label><input id="hNom" autocomplete="off" enterkeyhint="next" value="' + esc(f ? f.nombre : "") + '">' +
      '<label>ES UN…</label><div class="mas-esp">' + [["Perro", "🐶 Perro"], ["Gato", "🐱 Gato"], ["Otro", "🐾 Otro"]].map(function (e) {
        return '<button type="button" data-esp="' + e[0] + '"' + (e[0] === esp0 ? ' class="on"' : '') + '>' + e[1] + '</button>'; }).join("") + '</div>' +
      '<input type="hidden" id="hEsp" value="' + esc(esp0) + '">' +
      '<label>CELULAR DEL DUEÑO</label><input id="hTel" inputmode="tel" autocomplete="off"><div class="nota" id="hDInfo" style="color:var(--gris);font-weight:400"></div>' +
      '<label>NOMBRE DEL DUEÑO</label><input id="hDNom" autocomplete="off">' +
      '<div class="mas-links"><button type="button" class="link" id="hBuscar">🔍 Escoger un dueño que ya existe</button><button type="button" class="link" id="hOtro">✨ Es otro dueño</button></div>' +
      '<label style="color:var(--rojo)">⚠️ ALERTA ' + (nueva ? "(opcional: muerde, alérgico, no usar secador…)" : "(muerde, alérgico, no usar secador…)") + '</label><input id="hAle" autocomplete="off" value="' + esc(m ? m.alerta : "") + '">' +
      '<details class="mas-mas"' + (nueva ? '' : ' open') + '><summary>+ Más datos (raza, tamaño, peso, cédula…)</summary>' +
      '<div class="fila"><div style="min-width:0"><label>RAZA</label><input id="hRaza" list="masRazas" value="' + esc(m ? m.raza : "") + '"><datalist id="masRazas">' + RAZAS.map(function (r) { return '<option value="' + esc(r) + '">'; }).join("") + '</datalist></div>' +
      '<div style="min-width:0"><label>COLOR</label><input id="hColor" value="' + esc(m ? m.color : "") + '"></div></div>' +
      '<div class="fila"><div style="min-width:0"><label>TAMAÑO</label><select id="hTam">' + opciones(TAMANOS, m ? m.tamano : "", "(sin tamaño)") + '</select></div>' +
      '<div style="min-width:0"><label>PESO (kg)</label><input id="hPeso" inputmode="decimal" value="' + (m && m.peso > 0 ? String(m.peso).replace(".", ",") : "") + '"></div></div>' +
      '<div class="fila"><div style="min-width:0"><label>SEXO</label><select id="hSexo">' + opciones(["Macho", "Hembra"], m ? m.sexo : "", "—") + '</select></div>' +
      '<div style="min-width:0"><label>&nbsp;</label>' + marca('<input type="checkbox" id="hEst" style="width:22px;height:22px"' + (m && m.esterilizado ? " checked" : "") + '> Esterilizado(a)') + '</div></div>' +
      '<label>NACIÓ (más o menos)</label><input id="hNac" type="date" max="' + hoyISO() + '" value="' + esc(m ? m.nacimiento : "") + '">' +
      '<label>NOTAS</label><input id="hNota" value="' + esc(m ? m.nota : "") + '">' +
      (nueva ? '' : '<br>' + marca('<input type="checkbox" id="hAct" style="width:22px;height:22px"' + (m.activo !== false ? " checked" : "") + '> Activa (desmárcala si ya no viene o falleció)')) +
      '<div class="fila"><div style="min-width:0"><label>CÉDULA DEL DUEÑO</label><input id="hDoc" inputmode="numeric"></div><div style="min-width:0"><label>OTRO TELÉFONO</label><input id="hTel2" inputmode="tel"></div></div>' +
      '<label>DIRECCIÓN</label><input id="hDir"><label>CORREO</label><input id="hCor" type="email"></details>' +
      '<button class="btn b-verde" id="hOk" style="margin-top:16px">💾 ' + (nueva ? (op.conTurno ? "Guardar y poner en espera" : "Registrar") : "Guardar") + '</button>');
    todos(v, "[data-esp]", function (b) { b.onclick = function () { q(v, "#hEsp").value = b.dataset.esp; todos(v, "[data-esp]", function (y) { y.classList.toggle("on", y === b); }); }; });
    var escogido = null;
    var ponerDueno = function (d) {
      escogido = d && d.id ? d : null;
      [["#hTel", "telefono"], ["#hDNom", "nombre"], ["#hDoc", "documento"], ["#hTel2", "telefono2"], ["#hDir", "direccion"], ["#hCor", "correo"]]
        .forEach(function (c) { q(v, c[0]).value = d ? d[c[1]] || "" : ""; });
      var otras = escogido && d.mascotas ? d.mascotas.filter(function (y) { return y.activo !== false && (!f || String(y.id) !== String(f.id)); }).map(function (y) { return y.nombre; }) : [];
      q(v, "#hOtro").style.display = escogido ? "" : "none";
      q(v, "#hDInfo").textContent = escogido ? "✔ Ya es cliente" + (otras.length ? " · trae a " + otras.join(", ") : "") + ". Si corriges algo aquí, se corrige en sus datos." : "Escribe el celular: si ya es cliente, aparece solo.";
    };
    var completar = function (d) { api("/api/mas/dueno?id=" + d.id).then(ponerDueno, function () { ponerDueno(d); }); };
    ponerDueno(m && m.dueno ? m.dueno : null);
    if (op.dueno) completar(op.dueno);
    var tel = q(v, "#hTel"), t = null;
    tel.oninput = function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var dig = tel.value.replace(/\D/g, "");
        if (dig.length < 7 || (escogido && String(escogido.telefono || "").replace(/\D/g, "") === dig)) return;
        api("/api/mas/duenos?q=" + dig).then(function (j) {
          var d = j.duenos.filter(function (y) { return y.telefono.replace(/\D/g, "") === dig || y.telefono2.replace(/\D/g, "") === dig; })[0];
          if (d && (!escogido || String(escogido.id) !== String(d.id))) completar(d);
        }).catch(function () {});
      }, 400);
    };
    q(v, "#hBuscar").onclick = function () { escogerDueno(function (d) { document.body.appendChild(v); completar(d); }); };
    q(v, "#hOtro").onclick = function () { ponerDueno(null); tel.focus(); };
    if (nueva && !op.dueno) setTimeout(function () { var n = q(v, "#hNom"); if (n && v.parentNode) n.focus(); }, 60);
    q(v, "#hOk").onclick = function () {
      var b = this;
      var datos = { id: nueva ? 0 : f.id, nombre: q(v, "#hNom").value, especie: q(v, "#hEsp").value, sexo: q(v, "#hSexo").value, raza: q(v, "#hRaza").value,
        color: q(v, "#hColor").value, tamano: q(v, "#hTam").value, peso: q(v, "#hPeso").value, nacimiento: q(v, "#hNac").value,
        esterilizado: q(v, "#hEst").checked ? "1" : "0", alerta: q(v, "#hAle").value, nota: q(v, "#hNota").value, duenoId: escogido ? escogido.id : 0,
        dueno: { nombre: q(v, "#hDNom").value, telefono: tel.value, telefono2: q(v, "#hTel2").value, documento: q(v, "#hDoc").value, direccion: q(v, "#hDir").value, correo: q(v, "#hCor").value } };
      if (!nueva) datos.activo = q(v, "#hAct").checked ? "1" : "0";
      if (!datos.nombre.trim()) { toast("Escribe el nombre de la mascota.", true); return; }
      if (!datos.dueno.nombre.trim()) { toast("Escribe el nombre del dueño.", true); return; }
      b.disabled = true;
      api("/api/mas/mascota/guardar", datos).then(function (r) {
        var fin = function (ficha) { v.remove(); vibrar(); S.ficha = ficha; toast("✔ " + ficha.nombre + (nueva ? " registrada" : " guardada")); G.pintarFicha(); window.scrollTo(0, 0);
          if (nueva && op.conTurno && typeof G.hojaTurno === "function") G.hojaTurno({ mascota: ficha.id });
        };
        if (!(op.conFoto && S.captura)) { fin(r); return; }
        // la foto que se tomó en Reconocer: por la ruta de siempre (así queda también para reconocerla sin el PC)
        api("/api/foto/guardar", { mascota: r.mascota, captura: S.captura }).then(function (r2) { S.captura = null; fin(r2); },
          function (e) { toast("Se registró, pero la foto no: " + e.message, true); fin(r); });
      }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  }

  // ======================= LA FICHA COMPLETA (reemplaza la de celular.html) =======================
  var verAnuladas = false;
  G.abrirFicha = function (id, todo) {
    return api("/api/mas/ficha?id=" + id + (todo ? "&todo=1" : "")).then(function (f) { S.ficha = f; G.pintarFicha(); if (!todo) window.scrollTo(0, 0); }, function (e) { toast(e.message, true); });
  };
  G.pintarFicha = function () {
    var f = S.ficha;
    if (!f) { inicio(); return; }
    if (!f.mas) { G.abrirFicha(f.id); return; }   // vino de una ruta de siempre (turno, cobro, foto de hoy): se pide completa
    var m = f.mas, dn = m.dueno || { nombre: f.dueno, telefono: f.tel, saldo: 0 }, fotos = m.fotos || [], inactiva = m.activo === false;
    var detalles = [m.sexo ? m.sexo + (m.esterilizado ? (m.sexo === "Hembra" ? " esterilizada" : " esterilizado") : "") : (m.esterilizado ? "Esterilizado(a)" : ""),
      m.tamano ? "Tamaño " + m.tamano.toLowerCase() : "", kg(m.peso), m.nacimiento ? "Nació " + m.nacimiento.split("-").reverse().join("/") : ""].filter(function (y) { return y; });
    var hist = (m.historial || []).filter(function (a) { return verAnuladas || !a.anulada; });
    var anuladas = (m.historial || []).filter(function (a) { return a.anulada; }).length;
    var principal = fotos.length ? imgUrl(fotos[0].id, 300) : "";
    var pelu = typeof vistaRol === "function" && vistaRol() === "peluquero";
    var tel = String(dn.telefono || f.tel || ""), dig = tel.replace(/\D/g, ""), wa = dig.length === 10 && dig.charAt(0) === "3" ? "57" + dig : dig;
    var resumen = '<div class="resumen">' + (f.visitas ? f.visitas + (f.visitas === 1 ? " visita" : " visitas") + ' · ha gastado ' + esc(f.total) + ' · última vez ' + esc(f.ultima) : 'Primera vez: todavía no tiene historial.') + '</div>' +
      (f.ultimos && f.ultimos.length ? '<div class="ultimos">' + f.ultimos.map(function (u) { return '<div><b>' + esc(u.tipo) + '</b>' + esc(u.valor) + ' · ' + esc(u.fecha) + '</div>'; }).join("") + '</div>' : '');
    S.reabrir = function () { return G.abrirFicha(f.id); }; S.reabrirT = Date.now();
    // Arriba lo que no se puede pasar por alto (alerta y nota del corte), luego quién es, el paso del turno de hoy y lo demás con menos peso.
    app.innerHTML = cabecera(emoji(f.especie) + " " + f.nombre, f.dueno, true) + '<main>' +
      (inactiva ? '<div class="aviso">🚫 Esta mascota está INACTIVA: no sale al buscarla ni al reconocerla. Para que vuelva, corrígela y marca "Activa".</div>' : '') +
      (f.alerta ? '<div class="alerta" style="margin:0 0 8px">⚠️ ' + esc(f.alerta) + '</div>' : '') +
      (f.nota ? '<div class="mas-nota">📝 ' + esc(f.nota) + '</div>' : '') +
      '<div class="ficha"><div class="cab">' + (principal ? '<img src="' + esc(principal) + '" alt="">' : '<div class="sinfoto">' + emoji(f.especie) + '</div>') +
      '<div style="min-width:0"><h2 style="overflow-wrap:anywhere">' + esc(f.nombre) + '</h2><div class="d">' + esc(f.desc) + '</div>' +
      (detalles.length ? '<div class="d">' + esc(detalles.join(" · ")) + '</div>' : '') +
      '<div class="d" style="margin-top:4px;overflow-wrap:anywhere">👤 ' + esc(dn.nombre) + '</div>' +
      (dn.saldo > 0 ? '<div class="debe">Debe ' + plata(dn.saldo) + '</div>' : '') + '</div></div></div>' +
      (S.captura ? '<button class="btn b-neu" id="guardarFoto" style="margin-top:10px;border-color:var(--pri);color:var(--pri2)">📸 Guardar la foto de hoy en sus fotos</button>' : '') +
      (inactiva ? '' : '<div class="mas-paso" id="fPaso">' + (f.turno
        ? '<button class="btn b-neu" id="verTurno">🛁 Turno de hoy: ' + esc(f.turno.estado) + (f.turno.servicios ? ' · ' + esc(f.turno.servicios) : '') + '</button>'
        : '<button class="btn b-pri" id="darTurno">🛁 Dar turno</button>') + '</div>') +
      '<div class="mas-sec">' + (inactiva ? '' : '<button id="venderle">💵 Cobrar</button>') +
      '<button id="atencion">➕ Atención</button><button id="fMas" aria-label="Más: corregir, dueño, precios">⋯ Más</button></div>' +
      '<div class="mas-sec-ay">➕ Atención = consulta, vacuna o algo que no es un baño de la cola. ⋯ Más = corregir, cambiar de dueño, precios.</div>' +
      '<details class="mas-pl"' + (pelu ? '' : ' open') + '><summary>👤 Dueño: ' + esc(dn.nombre) + '</summary><div>' +
      (tel ? '<div class="mas-tel"><a class="btn b-neu" href="tel:' + esc(dig || tel) + '">📞 ' + esc(tel) + '</a>' +
        (wa.length >= 10 ? '<a class="btn" style="background:#25d366;color:#fff" target="_blank" rel="noopener" href="https://wa.me/' + esc(wa) + '">💬 WhatsApp</a>' : '') + '</div>'
        : '<div class="gris" style="font-size:14px">Sin teléfono.</div>') +
      (f.otras && f.otras.length ? '<div class="d" style="margin-top:6px">🐾 También trae a ' + esc(f.otras.join(", ")) + '</div>' : '') +
      (dn.id ? '<button class="link" id="fDueno" style="min-height:40px;margin-top:4px;text-align:left">Ver sus datos y sus mascotas ›</button>' : '') + '</div></details>' +
      '<details class="mas-pl"' + (pelu ? '' : ' open') + '><summary>📋 ' + (f.visitas ? esc(f.visitas + (f.visitas === 1 ? " visita" : " visitas")) + ' · ha gastado ' + esc(f.total) : 'Primera vez') + '</summary><div>' + resumen + '</div></details>' +
      '<div class="titulo">📷 FOTOS (' + fotos.length + ')</div><div class="card" style="margin-top:0"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px">' +
      fotos.map(function (p) {
        var u = imgUrl(p.id, 240);
        return '<button class="fotoMas" data-id="' + p.id + '" style="position:relative;padding:0;background:var(--fondo);border-radius:10px;overflow:hidden;aspect-ratio:1;border:' + (p.principal ? "3px solid var(--pri)" : "1.5px solid var(--borde)") + '">' +
          (u ? '<img src="' + esc(u) + '" style="width:100%;height:100%;object-fit:cover;display:block">' : '<div style="font-size:12px;color:var(--gris);padding:8px">' + (p.enCamino ? "⏳ en camino" : "📷 está en el computador") + '</div>') +
          (p.principal ? '<span style="position:absolute;top:4px;left:4px;background:var(--pri);color:#fff;border-radius:8px;font-size:11px;font-weight:800;padding:2px 6px">⭐ Principal</span>' : '') + '</button>';
      }).join("") + '<button id="fAgregar" style="aspect-ratio:1;border-radius:10px;border:2px dashed var(--pri);background:var(--pricl);color:var(--pri2);font-weight:800">➕<br>Agregar foto</button></div>' +
      '<div class="nota" style="color:var(--gris);font-weight:400">Entre más fotos (de frente, de lado, bañada y sin bañar), mejor la reconoce. Toca una foto para hacerla la principal o quitarla.</div></div>' +
      '<div class="titulo" style="display:flex;justify-content:space-between;align-items:center"><span>HISTORIAL</span>' +
      (anuladas ? '<label style="font-weight:600;letter-spacing:0;font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" id="fVerAn"' + (verAnuladas ? " checked" : "") + '> Ver anuladas (' + anuladas + ')</label>' : '') + '</div>' +
      (hist.length ? hist.map(function (a) {
        return '<button class="hist' + (a.anulada ? " anulado" : "") + '" data-i="' + m.historial.indexOf(a) + '" style="width:100%;text-align:left;border:0;color:var(--osc)"><div class="n"><b>' + esc(a.tipo) + (a.enCamino ? " ⏳" : "") + '</b><small>' + esc(a.fecha) +
          (a.detalle ? ' · ' + esc(a.detalle) : '') + (a.peso > 0 ? ' · ' + kg(a.peso) : '') + (a.atendio ? ' · ' + esc(a.atendio) : '') + (a.anulada ? ' · 🚫 anulada' : '') + '</small></div><div class="v">' + plata(a.valor) + '</div></button>';
      }).join("") : '<div class="vacio">Sin atenciones todavía.</div>') +
      (m.hayMas ? '<button class="btn b-neu" id="fTodo" style="margin-top:10px">📋 Ver todo el historial</button>' : '') + '</main>';

    // la ← la maneja la pila del armazón (vuelve a donde se abrió: Hoy, la lista, el dueño, Turnos…)
    var fd = document.getElementById("fDueno"); if (fd) fd.onclick = function () { pantallaDueno(dn.id); };
    document.getElementById("atencion").onclick = function () { G.hojaAtencion(); };
    var vd = document.getElementById("venderle"); if (vd) vd.onclick = function () { pantallaVender({ mascota: f.id }); };
    var dt = document.getElementById("darTurno"); if (dt) dt.onclick = function () { if (typeof G.hojaTurno === "function") G.hojaTurno({ mascota: f.id }); else hojaTurno(); };
    var vt = document.getElementById("verTurno"); if (vt) vt.onclick = function () { pantallaTurnos(""); };
    if (f.turno && !inactiva) pasoDelTurno(f);
    document.getElementById("fMas").onclick = function () { hojaMasFicha(f); };
    document.getElementById("fAgregar").onclick = function () {
      pedirFoto(function (datos) {
        cargando("📷 Guardando la foto…");
        api("/api/mas/foto/subir", { mascota: f.id, foto: datos }).then(function (r) { cargando(); S.ficha = r; toast("✔ Foto guardada"); G.pintarFicha(); }, function (e) { cargando(); toast(e.message, true); });
      });
    };
    todos(app, ".fotoMas", function (b) { b.onclick = function () { hojaFoto(fotos.filter(function (p) { return String(p.id) === b.dataset.id; })[0]); }; });
    var va = document.getElementById("fVerAn"); if (va) va.onchange = function () { verAnuladas = this.checked; G.pintarFicha(); };
    var ft = document.getElementById("fTodo"); if (ft) ft.onclick = function () { G.abrirFicha(f.id, true); };
    todos(app, ".hist[data-i]", function (b) { b.onclick = function () { hojaHistorial(m.historial[+b.dataset.i]); }; });
    var g = document.getElementById("guardarFoto");
    if (g) g.onclick = function () {
      api("/api/foto/guardar", { mascota: f.id, captura: S.captura }).then(function () { S.captura = null; toast("✔ Foto guardada: la próxima vez la reconoce mejor"); G.abrirFicha(f.id); }, function (e) { toast(e.message, true); });
    };
  };

  /** Lo que se le corrige a la ficha, en una hoja (antes eran tres botones del mismo peso). */
  function hojaMasFicha(f) {
    var v = hoja('<h2>⋯ ' + esc(f.nombre) + '</h2><div class="acciones">' +
      '<button class="btn b-neu" id="xEdit">✏️ Corregir datos</button><button class="btn b-neu" id="xDue">👤 Cambiar de dueño</button>' +
      '<button class="btn b-neu" id="xPre">⭐ Precios especiales</button></div>');
    q(v, "#xEdit").onclick = function () { v.remove(); hojaMascota(f); };
    q(v, "#xDue").onclick = function () {
      v.remove();
      escogerDueno(function (d) {
        if (!confirm("¿Pasar a " + f.nombre + " a " + d.nombre + "?")) return;
        api("/api/mas/mascota/cambiar-dueno", { id: f.id, duenoId: d.id }).then(function (r) { S.ficha = r; vibrar(); toast("✔ Ahora es de " + d.nombre); G.pintarFicha(); }, function (e) { toast(e.message, true); });
      }, "👤 ¿De quién es ahora " + f.nombre + "?");
    };
    q(v, "#xPre").onclick = function () { v.remove(); hojaPrecios(); };
  }

  /** Si tiene turno hoy, el botón principal es el PASO de ese turno (Empezar, Lista, Entregar y cobrar). Se busca el turno
   *  completo en el día (/api/tur/dia, o /api/turnos en un PC de antes); si no aparece, queda el botón que lleva a Turnos. */
  function pasoDelTurno(f) {
    var id = f.id, tid = f.turno.id;
    var recargar = function () { if (S.ficha && S.ficha.id === id && document.getElementById("fPaso")) G.abrirFicha(id); };
    api("/api/tur/dia").catch(function () { return api("/api/turnos"); }).then(function (j) {
      var z = document.getElementById("fPaso"); if (!z || !S.ficha || S.ficha.id !== id) return;
      var t = ((j && j.turnos) || []).filter(function (x) { return String(x.id) === String(tid); })[0];
      if (!t || !t.abierto) return;
      var b = null, propio = false;
      if (G.CelTurnos && typeof G.CelTurnos.boton === "function") { try { b = G.CelTurnos.boton(t, recargar, { compacto: false }); } catch (e) { b = null; } }
      if (!b) { b = botonPaso(t, recargar); propio = true; }
      if (!b) return;
      b.style.flex = "1 1 auto"; b.style.minWidth = "0";
      z.innerHTML = "";
      var fila = document.createElement("div"); fila.style.cssText = "display:flex;gap:8px"; fila.appendChild(b); z.appendChild(fila);
      if (propio && t.estado === "Lista" && t.whatsapp && /^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(t.whatsapp)) {
        var a = document.createElement("a"); a.className = "paso-ancho wa"; a.href = t.whatsapp; a.target = "_blank"; a.rel = "noopener";
        a.textContent = t.avisado ? "💬 Otra vez" : "💬 Avisar";
        a.onclick = function () { api("/api/turno/avisado", { id: t.id }).then(recargar).catch(function () {}); };
        fila.appendChild(a);
      }
      var ver = document.createElement("button"); ver.className = "link"; ver.style.cssText = "min-height:40px;margin-top:4px";
      ver.textContent = "🛁 " + (t.nombreEstado || f.turno.estado) + (t.servicios ? " · " + t.servicios : "") + " · ver el turno ›";
      ver.onclick = function () { if (typeof G.menuTurno === "function") G.menuTurno(t); else pantallaTurnos(""); };
      z.appendChild(ver);
    }).catch(function () {});
  }
  var COLOR_PASO = { Agendado: "#2563eb", EnEspera: "#d97706", Banando: "#7c3aed", Lista: "#16a34a" };
  function botonPaso(t, alCambiar) {
    if (!t.paso) return null;
    var cobrar = t.estado === "Lista" && (!t.puede || t.puede.cobrar !== false), b = document.createElement("button");
    b.className = "paso-ancho"; b.style.background = cobrar ? "var(--verde)" : (COLOR_PASO[t.estado] || "var(--pri)");
    b.textContent = cobrar ? "💵 Entregar y cobrar" : t.paso;
    b.onclick = function () {
      if (cobrar) {
        if (G.CelCobro && typeof G.CelCobro.entregarYCobrar === "function") G.CelCobro.entregarYCobrar(t, alCambiar);
        else pantallaVender({ mascota: t.mascotaId, turno: t.id });
        return;
      }
      b.disabled = true;
      api("/api/turno/paso", { id: t.id, estado: t.estado }).then(function (r) {
        vibrar(); toast(r.mascota + ": " + String(r.nombreEstado || "").toLowerCase());
        if (r.estado === "Lista" && r.whatsapp) {
          var v = hoja('<h2>✅ ' + esc(r.mascota) + ' ya está lista</h2><a class="btn b-verde" id="avisar" style="text-align:center;text-decoration:none;background:#25d366" target="_blank" rel="noopener" href="' + esc(r.whatsapp) + '">💬 Avisarle al dueño por WhatsApp</a>' +
            '<button class="btn b-neu" id="luego" style="margin-top:8px">Avisar después</button>');
          q(v, "#avisar").onclick = function () { api("/api/turno/avisado", { id: t.id }).catch(function () {}); setTimeout(function () { v.remove(); }, 300); };
          q(v, "#luego").onclick = function () { v.remove(); };
        }
        alCambiar();
      }, function (e) { b.disabled = false; toast(e.message, true); alCambiar(); });
    };
    return b;
  }

  function hojaFoto(p) {
    if (!p) return;
    var f = S.ficha, u = imgUrl(p.id, 800);
    var v = hoja('<h2>📷 Foto de ' + esc(f.nombre) + '</h2>' + (u ? '<img src="' + esc(u) + '" style="width:100%;border-radius:12px">' : '<div class="vacio">Esta foto está en el computador.</div>') +
      '<div class="nota" style="color:var(--gris);font-weight:400">' + (p.principal ? "⭐ Es la foto principal" : "") + (p.fecha ? (p.principal ? " · " : "") + "Del " + esc(p.fecha) : "") + '</div><div class="acciones">' +
      (p.principal ? '' : '<button class="btn b-pri" id="pPri">⭐ Hacerla la foto principal</button>') +
      '<button class="btn b-neu" id="pQui" style="color:var(--rojo)">🗑️ Quitar esta foto</button></div>');
    var pp = q(v, "#pPri");
    if (pp) pp.onclick = function () { api("/api/mas/foto/principal", { mascota: f.id, id: p.id }).then(function (r) { v.remove(); S.ficha = r; toast("✔ Foto principal cambiada"); G.pintarFicha(); }, function (e) { toast(e.message, true); }); };
    q(v, "#pQui").onclick = function () {
      if (!confirm("¿Quitar esta foto? Ya no se usará para reconocerla.")) return;
      api("/api/mas/foto/quitar", { mascota: f.id, id: p.id }).then(function (r) { v.remove(); S.ficha = r; toast("Foto quitada"); G.pintarFicha(); }, function (e) { toast(e.message, true); });
    };
  }

  /** Tomar o escoger una foto (deja escoger cámara o galería) y reducirla a 1000 px. */
  function pedirFoto(alListo) {
    var inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*"; inp.style.display = "none";
    document.body.appendChild(inp);
    inp.onchange = function () {
      var fl = inp.files && inp.files[0]; inp.remove(); if (!fl) return;
      var url = URL.createObjectURL(fl), im = new Image();
      im.onload = function () { var d = reducir(im, im.naturalWidth, im.naturalHeight); URL.revokeObjectURL(url); alListo(d); };
      im.onerror = function () { URL.revokeObjectURL(url); toast("No se pudo abrir esa foto", true); };
      im.src = url;
    };
    inp.click();
  }

  function hojaHistorial(a) {
    if (!a) return;
    var f = S.ficha;
    var v = hoja('<h2>' + esc(a.tipo) + ' · ' + plata(a.valor) + '</h2><div class="card" style="margin-top:0">' +
      [["Fecha", a.fecha + (a.hora ? " · " + a.hora : "")], ["Detalle", a.detalle], ["Peso", kg(a.peso)], ["Atendió", a.atendio]]
        .filter(function (r) { return r[1]; }).map(function (r) { return '<div class="linea"><span class="gris">' + r[0] + '</span><span>' + esc(r[1]) + '</span></div>'; }).join("") + '</div>' +
      (a.anulada ? '<div class="aviso">🚫 Esta atención está anulada.</div>' : a.enCamino || !a.id ? '<div class="aviso">⏳ Todavía no llega al computador: cuando llegue la puedes anular.</div>' :
        '<label>¿POR QUÉ SE ANULA?</label><input id="aMot" placeholder="Quedó repetida, el valor estaba mal…"><br><br><button class="btn b-neu" id="aAnu" style="color:var(--rojo)">🚫 Anular esta atención</button>' +
        '<div class="nota" style="color:var(--gris);font-weight:400">No se borra: queda anulada con el motivo. Si algo estaba mal, anúlala y registra la correcta.</div>'));
    var b = q(v, "#aAnu");
    if (b) b.onclick = function () {
      var mot = q(v, "#aMot").value.trim();
      if (!mot) { toast("Escribe por qué se anula.", true); return; }
      b.disabled = true;
      api("/api/mas/atencion/anular", { mascota: f.id, id: a.id, motivo: mot }).then(function (r) { v.remove(); S.ficha = r; toast("Atención anulada"); G.pintarFicha(); }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  }

  /** Registrar atención (con fecha, como en el PC). */
  G.hojaAtencion = function () {
    var f = S.ficha, ult = f.ultimos || [];
    var v = hoja('<h2>➕ Atención de ' + esc(f.nombre) + '</h2><div class="fila"><div><label>QUÉ SE LE HIZO</label><select id="tipo">' + (f.tipos || []).map(function (t) { return '<option>' + esc(t) + '</option>'; }).join("") + '</select></div>' +
      '<div><label>FECHA</label><input id="afe" type="date" max="' + hoyISO() + '" value="' + hoyISO() + '"></div></div>' +
      '<div class="nota" id="ult"></div><label>DETALLE</label><input id="det" placeholder="Corte, producto, vacuna…">' +
      '<div class="fila"><div><label>VALOR</label><input id="val" inputmode="numeric" placeholder="$"></div><div><label>PESO HOY (kg)</label><input id="peso" inputmode="decimal"></div></div><br>' +
      '<button class="btn b-verde" id="ok">💾 Guardar</button>');
    var tipo = q(v, "#tipo"), val = q(v, "#val");
    var poner = function () {
      var u = ult.filter(function (y) { return y.tipo === tipo.value; })[0];
      q(v, "#ult").textContent = u ? "La última vez (" + u.fecha + "): " + u.valor : "";
      val.value = u ? plata(num(u.valor)) : "";
    };
    tipo.onchange = poner; poner();
    enlazarPlata(val);
    q(v, "#ok").onclick = function () {
      var b = this; b.disabled = true;
      api(f.mas ? "/api/mas/atencion" : "/api/atencion", { mascota: f.id, tipo: tipo.value, detalle: q(v, "#det").value, valor: String(num(val.value)), peso: q(v, "#peso").value, fecha: q(v, "#afe").value })
        .then(function (j) { v.remove(); S.ficha = j; vibrar(); toast("✔ Guardado"); G.pintarFicha(); }, function (e) { b.disabled = false; toast(e.message, true); });
    };
  };

  /** "No es ninguna: registrar mascota nueva" de Reconocer: el cuadro completo, con la foto que se tomó. */
  //   opc.conTurno = true: el botón dice "Guardar y poner en espera" y, al guardar, abre la hoja del turno (G.hojaTurno).
  G.hojaNueva = function (opc) { hojaMascota(null, { conFoto: true, conTurno: !!(opc && opc.conTurno === true) }); };

  function hojaPrecios() {
    var f = S.ficha;
    api("/api/mas/precios?mascota=" + f.id).then(function (pr) {
      var v = hoja('<h2>⭐ Precios de ' + esc(f.nombre) + '</h2><div class="nota" style="color:var(--gris);font-weight:400">Si a ' + esc(f.nombre) + ' se le cobra distinto, escribe su precio especial: manda sobre el de su tamaño (' +
        esc(pr.tamano ? pr.tamano.toLowerCase() : "sin tamaño = mediano") + '). Vacío = el normal.</div>' +
        (pr.servicios.length ? pr.servicios.map(function (s) {
          return '<div class="medio"><span>' + esc(s.nombre) + '<small>normal ' + plata(s.porTamano) + (s.especial != null ? ' · ⭐ tiene especial' : '') + '</small></span>' +
            '<input class="pEsp" data-id="' + s.id + '" inputmode="numeric" placeholder="' + plata(s.porTamano) + '" value="' + (s.especial != null ? plata(s.especial) : "") + '"></div>';
        }).join("") : '<div class="vacio">Todavía no hay servicios creados.</div>') + '<br><button class="btn b-verde" id="pOk">💾 Guardar precios</button>');
      todos(v, ".pEsp", function (i) { enlazarPlata(i); });
      q(v, "#pOk").onclick = function () {
        var b = this, lista = [];
        todos(v, ".pEsp", function (i) { lista.push({ id: +i.dataset.id, precio: i.value.trim() === "" ? "" : String(num(i.value)) }); });
        b.disabled = true;
        api("/api/mas/precios/guardar", { mascota: f.id, precios: lista }).then(function () { v.remove(); toast("✔ Precios guardados"); G.abrirFicha(f.id); }, function (e) { b.disabled = false; toast(e.message, true); });
      };
    }, function (e) { toast(e.message, true); });
  }
})();
