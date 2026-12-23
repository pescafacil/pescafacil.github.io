/* MascotaFácil · Tiquete de la venta en el celular (sirve con el PC prendido o apagado).
   window.TiqueteCel.mostrar(venta, opciones) abre una hoja con la imagen del tiquete y los botones
   💬 Compartir (WhatsApp), ⬇️ Descargar, 🖨️ Imprimir por Bluetooth y ⚙️ Impresora.
   window.TiqueteCel.dibujar(venta, opciones, ancho) devuelve el canvas (576 = 80 mm, 384 = 58 mm).

   El contenido y el orden son los del tiquete POS del PC (Utilidades/TiqueteVenta.cs, DibujarVenta):
   negocio, NIT, dirección, teléfono, COMPROBANTE DE VENTA, No., ANULADA, fecha y hora, atendió y caja,
   cliente (documento, teléfono), mascota, renglones (nombre; cantidad × precio … valor), subtotal y
   descuento, TOTAL, pagos por medio (el efectivo con lo recibido), cambio, saldo que debe hoy, nota y pie.
   Una venta provisional (número "C-…" o estado "en camino") lleva la franja de "Provisional".

   venta: la forma de /api/venta (y del item venta/<id> de la nube):
     {numero, fecha ("dd/MM/yyyy HH:mm" o ISO), hora?, cajero, caja, cliente|dueno, documento?, telefono?, mascota,
      lineas:[{nombre, cantidad, precio, valor}], subtotal, descuento, total, pagos:[{medio, monto}], recibido, cambio,
      fiado, saldo? (lo que debe el dueño después de esta venta), nota, estado, motivo, provisional?}
   opciones: {negocio, nit?, direccion?, telefono?, pie?}

   Impresión Bluetooth igual que PescaFácil (07-impresora.js): Web Bluetooth con los servicios de las térmicas
   comunes, imagen → ESC/POS (ESC @ + GS v 0 en franjas de 128 filas, negro si la luz < 165), trozos de 180 bytes
   que bajan a 20 si la impresora no los acepta. La impresora y el papel se guardan en localStorage 'mc_impresora'. */
(function () {
  "use strict";

  var CLAVE_CFG = "mc_impresora";
  var PIE_DE_FABRICA = "¡Gracias por consentir a tu mascota!";

  // ===================== FORMATOS (siempre colombianos) =====================
  function miles(entero) { return String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  function plata(v) {
    v = Number(v) || 0;
    var neg = v < 0; v = Math.abs(v);
    var cent = Math.round(v * 100), ent = Math.floor(cent / 100), dec = cent % 100;
    return (neg ? "-" : "") + "$" + miles(ent) + (dec ? "," + (dec < 10 ? "0" : "") + dec : "");
  }
  function cantidad(v) {
    v = Number(v) || 0;
    var r = Math.round(v * 1000) / 1000, ent = Math.floor(Math.abs(r)), dec = Math.round((Math.abs(r) - ent) * 1000);
    var t = miles(ent);
    if (dec) t += "," + String(1000 + dec).substring(1).replace(/0+$/, "");
    return (r < 0 ? "-" : "") + t;
  }
  function dos(n) { return (n < 10 ? "0" : "") + n; }
  /** Lee "dd/MM/yyyy HH:mm", "yyyy-MM-ddTHH:mm:ss" o un Date. Sin fecha = ahora. */
  function leerFecha(f, hora) {
    if (f instanceof Date) return f;
    var s = String(f || ""), m;
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s)))
      return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s))) {
      var d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
      if (!m[4] && hora && (m = /^(\d{1,2}):(\d{2})/.exec(hora))) { d.setHours(+m[1]); d.setMinutes(+m[2]); }
      return d;
    }
    return new Date();
  }
  function textoFecha(d) { return dos(d.getDate()) + "/" + dos(d.getMonth() + 1) + "/" + d.getFullYear(); }
  function textoHora(d) {
    var h = d.getHours(), h12 = h % 12 === 0 ? 12 : h % 12;
    return dos(h12) + ":" + dos(d.getMinutes()) + (h < 12 ? " a. m." : " p. m.");
  }

  function esProvisional(v) {
    return !!(v.provisional || /^C-/i.test(String(v.numero || "")) || /camino/i.test(String(v.estado || "")));
  }
  function esAnulada(v) { return /anul/i.test(String(v.estado || "")); }

  // ===================== DIBUJO =====================
  /** Dibuja el tiquete en un canvas de `ancho` puntos (576 = 80 mm, 384 = 58 mm). */
  function dibujar(venta, opciones, ancho) {
    venta = venta || {}; opciones = opciones || {};
    ancho = Math.round(Number(ancho) || 576);
    // Letra: a 576 puntos "normal" = 24 px (Arial 8,5 del PC llevado a 72 mm); en papel angosto se achica menos.
    var k = ancho >= 500 ? ancho / 576 : Math.max(0.78, ancho / 576 * 1.2);
    var M = Math.round(10 * ancho / 576);         // margen
    var util = ancho - 2 * M;

    // Se dibuja dos veces: la primera para medir el largo, la segunda en el canvas del largo exacto.
    function pasada(g) {
      var y = Math.round(10 * k);
      function letra(tam, neg) { g.font = (neg ? "bold " : "") + Math.round(tam * k) + "px Arial, Helvetica, sans-serif"; return Math.round(tam * k); }
      function partir(t, max) {
        var res = [];
        String(t == null ? "" : t).replace(/\r/g, "").split("\n").forEach(function (parrafo) {
          var linea = "";
          parrafo.split(" ").forEach(function (p) {
            var prueba = linea.length === 0 ? p : linea + " " + p;
            if (linea.length === 0 || g.measureText(prueba).width <= max) linea = prueba;
            else { res.push(linea); linea = p; }
          });
          // Una palabra sola más ancha que el papel se corta a pedazos.
          while (g.measureText(linea).width > max && linea.length > 1) {
            var n = linea.length;
            while (n > 1 && g.measureText(linea.substring(0, n)).width > max) n--;
            res.push(linea.substring(0, n)); linea = linea.substring(n);
          }
          res.push(linea);
        });
        return res;
      }
      function alto(tam) { return Math.round(tam * 1.22) + Math.round(2 * k); }
      function centro(t, tam, neg) {
        var px = letra(tam || 24, neg);
        partir(t, util).forEach(function (r) {
          g.textAlign = "center"; g.fillText(r, ancho / 2, y); y += alto(px);
        });
      }
      function fila(izq, der, neg, tam, sangria) {
        var px = letra(tam || 24, neg), sx = Math.round((sangria || 0) * k);
        der = der == null ? "" : String(der);
        var wd = g.measureText(der).width;
        var filas = partir(izq || "", util - sx - wd - 12 * k);
        filas.forEach(function (r, i) {
          g.textAlign = "left"; g.fillText(r, M + sx, y);
          if (i === filas.length - 1 && der) { g.textAlign = "right"; g.fillText(der, ancho - M, y); }
          y += alto(px);
        });
      }
      function texto(t, chica) {
        var px = letra(chica ? 21 : 24, false);
        partir(t, util).forEach(function (r) { g.textAlign = "left"; g.fillText(r, M, y); y += alto(px); });
      }
      function raya(doble) {
        y += Math.round(6 * k);
        g.save(); g.lineWidth = doble ? Math.max(2, Math.round(3 * k)) : Math.max(1, Math.round(2 * k));
        if (!doble && g.setLineDash) g.setLineDash([Math.round(8 * k), Math.round(6 * k)]);
        g.beginPath(); g.moveTo(M, y + 0.5); g.lineTo(ancho - M, y + 0.5); g.stroke(); g.restore();
        y += Math.round(10 * k);
      }
      function espacio(h) { y += Math.round((h || 12) * k); }
      function franja(t) {
        var px = letra(22, true), filas = partir(t, util - 20 * k), pad = Math.round(8 * k);
        var h = filas.length * alto(px) + 2 * pad;
        g.fillRect(M, y, util, h);
        g.fillStyle = "#fff"; g.textAlign = "center";
        var yy = y + pad;
        filas.forEach(function (r) { g.fillText(r, ancho / 2, yy); yy += alto(px); });
        g.fillStyle = "#000";
        y += h + Math.round(6 * k);
      }
      function item(nombre, cant, precio, valor) {
        var px = letra(24, true);
        partir(nombre, util).forEach(function (r) { g.textAlign = "left"; g.fillText(r, M, y); y += alto(px); });
        fila(cantidad(cant) + " × " + plata(precio), plata(valor), false, 24, 22);
      }

      g.fillStyle = "#fff"; g.fillRect(0, 0, g.canvas.width, g.canvas.height);
      g.fillStyle = "#000"; g.strokeStyle = "#000"; g.textBaseline = "top";

      // Encabezado
      centro(opciones.negocio || "MascotaFácil", 31, true);
      if (opciones.nit) centro("NIT " + opciones.nit, 22);
      if (opciones.direccion) centro(opciones.direccion, 22);
      if (opciones.telefono) centro("Tel. " + opciones.telefono, 22);
      raya();

      var v = venta, f = leerFecha(v.fecha, v.hora);
      centro("COMPROBANTE DE VENTA", 26, true);
      centro("No. " + (v.numero || "—"), 33, true);
      if (esAnulada(v)) centro("*** ANULADA ***", 31, true);
      if (esProvisional(v)) { espacio(4); franja("⏳ Provisional: el número sale cuando el computador lo registre"); }
      espacio(4);
      fila("Fecha: " + textoFecha(f), "Hora: " + textoHora(f));
      fila("Atendió: " + (v.cajero || ""), v.caja || "");
      var cliente = v.cliente || v.dueno || "";
      if (cliente) {
        fila("Cliente: " + cliente, "", true);
        var doc = v.documento || v.duenoDocumento, tel = v.telefono || v.duenoTelefono;
        if (doc) texto("C.C./NIT: " + doc, true);
        if (tel) texto("Tel.: " + tel, true);
      }
      if (v.mascota) fila("Mascota: " + v.mascota, "", true);
      raya();
      (v.lineas || []).forEach(function (x) {
        var cant = x.cantidad == null ? 1 : x.cantidad;
        var valor = x.valor == null ? (Number(cant) || 0) * (Number(x.precio) || 0) : x.valor;
        item(x.nombre || "", cant, x.precio, valor);
      });
      raya();
      var descuento = Number(v.descuento) || 0;
      if (descuento > 0) {
        var sub = v.subtotal == null ? (Number(v.total) || 0) + descuento : v.subtotal;
        fila("Subtotal", plata(sub));
        fila("Descuento", "- " + plata(descuento));
      }
      fila("TOTAL", plata(v.total), true, 33);
      raya();
      var cambio = Number(v.cambio) || 0;
      (v.pagos || []).forEach(function (p) {
        var monto = Number(p.monto) || 0;
        if (monto <= 0) return;
        var medio = String(p.medio || "");
        fila(medio === "Fiado" ? "Fiado (a su cuenta)" : medio, plata(monto + (medio === "Efectivo" ? cambio : 0)));
      });
      if (cambio > 0) fila("Cambio", plata(cambio), true);
      var fiado = Number(v.fiado) || 0;
      if (!fiado) (v.pagos || []).forEach(function (p) { if (p.medio === "Fiado") fiado += Number(p.monto) || 0; });
      var saldo = v.saldo != null ? v.saldo : v.saldoDueno;
      if (fiado > 0 && saldo != null && saldo !== "") { espacio(4); fila("SALDO QUE DEBE HOY", plata(saldo), true); }
      if (v.nota) { espacio(4); texto("Nota: " + v.nota, true); }
      if (esAnulada(v) && v.motivo) texto("Motivo de la anulación: " + v.motivo, true);

      // Pie
      espacio(8);
      centro(opciones.pie || PIE_DE_FABRICA, 24, true);
      espacio(4);
      centro("Software MascotaFácil", 19);
      return y + Math.round(30 * k);
    }

    var medir = document.createElement("canvas"); medir.width = ancho; medir.height = 10;
    var largo = pasada(medir.getContext("2d"));
    var cv = document.createElement("canvas"); cv.width = ancho; cv.height = Math.max(200, Math.ceil(largo));
    pasada(cv.getContext("2d"));
    return cv;
  }

  // ===================== IMPRESORA DE ESTE CELULAR =====================
  function config() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(CLAVE_CFG) || "{}") || {}; } catch (e) { }
    return { papel: o.papel === "80" ? "80" : "58", nombre: o.nombre || "", id: o.id || "" };
  }
  function guardarConfig(c) { try { localStorage.setItem(CLAVE_CFG, JSON.stringify(c)); } catch (e) { } }
  function puntos(papel) { return papel === "80" ? 576 : 384; }

  /** Imagen → bytes ESC/POS (ESC @, GS v 0 en franjas de 128 filas, negro donde la luz < 165, avance y corte). */
  function canvasAEscPos(cv) {
    var w = cv.width, h = cv.height, bw = Math.ceil(w / 8), px = cv.getContext("2d").getImageData(0, 0, w, h).data;
    var partes = [new Uint8Array([0x1B, 0x40])];
    for (var y0 = 0; y0 < h; y0 += 128) {
      var hh = Math.min(128, h - y0), b = new Uint8Array(8 + bw * hh);
      b.set([0x1D, 0x76, 0x30, 0x00, bw & 255, bw >> 8, hh & 255, hh >> 8], 0);
      for (var y = 0; y < hh; y++) for (var x = 0; x < w; x++) {
        var i = ((y0 + y) * w + x) * 4, luz = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        if (px[i + 3] > 0 && luz < 165) b[8 + y * bw + (x >> 3)] |= (0x80 >> (x & 7));
      }
      partes.push(b);
    }
    partes.push(new Uint8Array([0x1B, 0x64, 0x04]), new Uint8Array([0x1D, 0x56, 0x42, 0x00]));
    var total = partes.reduce(function (s, p) { return s + p.length; }, 0), out = new Uint8Array(total), o = 0;
    partes.forEach(function (p) { out.set(p, o); o += p.length; });
    return out;
  }

  var BT = { dev: null, car: null };
  // Servicios BLE de las térmicas comunes (genéricas chinas, Xprinter, Goojprt, MTP, PT-210…).
  var BT_SERVICIOS = ["000018f0-0000-1000-8000-00805f9b34fb", "0000ff00-0000-1000-8000-00805f9b34fb", "0000ffe0-0000-1000-8000-00805f9b34fb",
    "0000fee7-0000-1000-8000-00805f9b34fb", "0000ae30-0000-1000-8000-00805f9b34fb", "49535343-fe7d-4ae5-8fa9-9fafd205e455",
    "e7810a71-73ae-499d-8c15-faa9aef0c3f2"];
  function hayBluetooth() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }

  function btCaracteristica(server) {
    return server.getPrimaryServices().then(function (servs) {
      var i = 0;
      function sig() {
        if (i >= servs.length) throw new Error("la impresora no deja recibir datos por Bluetooth");
        return servs[i++].getCharacteristics().then(function (cs) {
          var c = cs.filter(function (x) { return x.properties.writeWithoutResponse || x.properties.write; })[0];
          return c || sig();
        }, sig);
      }
      return sig();
    });
  }
  /** La impresora recordada: la de esta página, o la que Chrome ya tiene permitida (getDevices) por su id guardado. */
  function recordada() {
    if (BT.dev) return Promise.resolve(BT.dev);
    var c = config();
    if (!c.id || !navigator.bluetooth.getDevices) return Promise.resolve(null);
    return navigator.bluetooth.getDevices().then(function (ds) {
      return ds.filter(function (d) { return d.id === c.id; })[0] || null;
    }, function () { return null; });
  }
  function btConectar(elegirOtra) {
    if (!hayBluetooth()) return Promise.reject(new Error("sin Bluetooth"));
    if (!elegirOtra && BT.dev && BT.car && BT.dev.gatt.connected) return Promise.resolve(BT.car);
    var pedir = elegirOtra ? Promise.resolve(null) : recordada();
    return pedir.then(function (dev) {
      return dev || navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICIOS });
    }).then(function (dev) { BT.dev = dev; return dev.gatt.connect(); })
      .then(btCaracteristica)
      .then(function (c) {
        BT.car = c;
        var cfg = config(); cfg.nombre = (BT.dev && BT.dev.name) || "Impresora"; cfg.id = (BT.dev && BT.dev.id) || ""; guardarConfig(cfg);
        return c;
      });
  }
  function btEnviar(bytes) {
    return btConectar(false).then(function (c) {
      var n = 0, trozo = 180;   // si la impresora no acepta trozos grandes, se baja a 20 (lo mínimo de BLE)
      function escribir(parte) {
        return (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) ? c.writeValueWithoutResponse(parte) : c.writeValue(parte);
      }
      function sig() {
        if (n >= bytes.length) return Promise.resolve();
        var parte = bytes.slice(n, n + trozo);
        return escribir(parte).then(function () {
          n += parte.length; return new Promise(function (ok) { setTimeout(ok, trozo > 20 ? 15 : 6); });
        }, function (e) {
          if (trozo > 20) { trozo = 20; return; }
          throw e;
        }).then(sig);
      }
      return sig();
    });
  }

  function tiqueteDePrueba(papel) {
    var W = puntos(papel), cv = document.createElement("canvas"); cv.width = W; cv.height = 300;
    var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, W, cv.height); g.fillStyle = "#000"; g.strokeStyle = "#000"; g.textBaseline = "top";
    g.lineWidth = 3; g.strokeRect(2, 2, W - 4, cv.height - 4);
    g.textAlign = "center"; g.font = "bold 28px Arial"; g.fillText("PRUEBA MascotaFácil", W / 2, 20);
    g.font = "22px Arial"; g.fillText("Papel de " + papel + " mm · " + W + " puntos", W / 2, 60);
    var d = new Date(); g.fillText(textoFecha(d) + " " + textoHora(d), W / 2, 92);
    var mm = W / (papel === "80" ? 72 : 48);
    for (var i = 0; i * mm <= W; i++) {
      var x = Math.round(i * mm); g.fillRect(Math.min(x, W - 2), 132, 2, i % 10 === 0 ? 34 : (i % 5 === 0 ? 24 : 14));
      if (i % 10 === 0 && i > 0) { g.font = "18px Arial"; g.fillText(String(i), Math.min(x, W - 14), 172); }
    }
    g.font = "20px Arial"; g.fillText("◀ IZQ", 50, 206); g.fillText("DER ▶", W - 50, 206);
    g.font = "bold 19px Arial"; g.fillText("Si el recuadro sale cortado,", W / 2, 240); g.fillText("escoge el otro papel.", W / 2, 266);
    return cv;
  }

  // ===================== HOJA EN PANTALLA =====================
  function ponerEstilos() {
    if (document.getElementById("tqc-estilos")) return;
    var s = document.createElement("style"); s.id = "tqc-estilos";
    s.textContent =
      ".tqc-velo{position:fixed;inset:0;z-index:60;background:var(--fondo,#f1f5f9);display:flex;flex-direction:column;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:var(--osc,#1e293b)}" +
      ".tqc-cab{background:var(--pri,#7c3aed);color:#fff;display:flex;align-items:center;gap:10px;padding:10px 14px;min-height:56px}" +
      ".tqc-cab h2{flex:1;margin:0;font-size:19px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".tqc-cab button{background:rgba(255,255,255,.18);color:#fff;border:0;border-radius:10px;padding:8px 14px;font:inherit;font-weight:700;cursor:pointer}" +
      ".tqc-cuerpo{flex:1;overflow:auto;padding:14px;-webkit-overflow-scrolling:touch}" +
      ".tqc-papel{background:#fff;margin:0 auto;max-width:420px;box-shadow:0 4px 16px rgba(15,23,42,.15);border-radius:6px;padding:6px}" +
      ".tqc-papel img{width:100%;display:block}" +
      ".tqc-pie{background:#fff;border-top:1px solid var(--borde,#e2e8f0);padding:10px 12px calc(10px + env(safe-area-inset-bottom));display:grid;grid-template-columns:1fr 1fr;gap:8px}" +
      ".tqc-pie .ancho{grid-column:1/-1}" +
      ".tqc-btn{border:0;border-radius:14px;padding:15px 12px;font:inherit;font-weight:700;font-size:17px;cursor:pointer;width:100%;touch-action:manipulation}" +
      ".tqc-pri{background:var(--verde,#16a34a);color:#fff}.tqc-azul{background:var(--pri,#7c3aed);color:#fff}" +
      ".tqc-neu{background:#fff;color:var(--osc,#1e293b);border:1.5px solid var(--borde,#e2e8f0)}" +
      ".tqc-estado{grid-column:1/-1;font-size:14px;font-weight:700;min-height:18px;text-align:center;color:var(--gris,#64748b)}" +
      ".tqc-estado.ok{color:var(--verde,#16a34a)}.tqc-estado.mal{color:var(--rojo,#dc2626)}" +
      ".tqc-cfgvelo{position:fixed;inset:0;z-index:61;background:rgba(15,23,42,.5);display:flex;align-items:flex-end;justify-content:center}" +
      ".tqc-hoja{background:#fff;width:100%;max-width:560px;border-radius:18px 18px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));max-height:90vh;overflow:auto}" +
      ".tqc-hoja h3{margin:2px 0 12px;font-size:19px}.tqc-hoja p{font-size:15px;color:var(--gris,#64748b);margin:12px 0}" +
      ".tqc-lab{font-size:12px;font-weight:800;color:var(--gris,#64748b);margin:10px 0 6px;letter-spacing:.5px}" +
      ".tqc-dos{display:grid;grid-template-columns:1fr 1fr;gap:8px}.tqc-hoja .tqc-btn{margin-top:8px}" +
      ".tqc-tog{background:#fff;border:2px solid var(--borde,#e2e8f0);color:var(--osc,#1e293b)}" +
      ".tqc-tog.on{background:var(--osc,#1e293b);border-color:var(--osc,#1e293b);color:#fff}";
    document.head.appendChild(s);
  }

  function nombreArchivo(v) { return "Tiquete-" + String((v && v.numero) || "venta").replace(/[^\w\-]+/g, "_") + ".png"; }

  function descargar(cv, nombre) {
    var a = document.createElement("a"); a.href = cv.toDataURL("image/png"); a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
  }
  /** Comparte el PNG (WhatsApp, la app de la impresora…). Si el celular no deja, lo descarga. Devuelve "compartido" | "descargado" | "cancelado". */
  function compartir(cv, nombre, texto) {
    return new Promise(function (ok) {
      cv.toBlob(function (b) {
        var file = null;
        try { file = new File([b], nombre, { type: "image/png" }); } catch (e) { }
        if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: nombre.replace(/\.png$/, ""), text: texto || "" })
            .then(function () { ok("compartido"); }, function (e) {
              if (e && e.name === "AbortError") ok("cancelado"); else { descargar(cv, nombre); ok("descargado"); }
            });
          return;
        }
        descargar(cv, nombre); ok("descargado");
      }, "image/png");
    });
  }

  /** Imprime un canvas ya dibujado al ancho del papel guardado. */
  function imprimirCanvas(cv, decir) {
    decir = decir || function () { };
    if (!hayBluetooth()) {
      decir("Este celular no deja imprimir directo por Bluetooth (pasa en iPhone). Toca 💬 Compartir y escoge la app de tu impresora.", "mal");
      return Promise.resolve(false);
    }
    decir("🖨️ Imprimiendo…");
    return btEnviar(canvasAEscPos(cv)).then(function () {
      decir("✅ Enviado a " + (config().nombre || "la impresora"), "ok");
      return true;
    }).catch(function (e) {
      BT.car = null;
      if (e && e.name === "NotFoundError") { decir("No escogiste ninguna impresora.", ""); return false; }
      decir("No se pudo imprimir por Bluetooth (" + ((e && e.message) || e) + "). Revisa que la impresora esté prendida y cerca, o usa 💬 Compartir con la app de la impresora.", "mal");
      return false;
    });
  }

  function abrirConfig(alCambiar) {
    ponerEstilos();
    var ov = document.createElement("div"); ov.className = "tqc-cfgvelo"; ov.setAttribute("role", "dialog");
    document.body.appendChild(ov);
    function cerrar() { ov.remove(); if (alCambiar) alCambiar(); }
    ov.addEventListener("click", function (e) { if (e.target === ov) cerrar(); });
    var aviso = "";
    function pintar() {
      var c = config();
      var ayuda = hayBluetooth()
        ? "Prende la impresora y toca <b>Escoger impresora</b> la primera vez; después la recuerda." +
          (c.nombre ? " Impresora guardada: <b>" + esc(c.nombre) + "</b>." : "") +
          " La impresora tiene que tener Bluetooth (BLE)."
        : "⚠️ Este celular no deja imprimir directo por Bluetooth (pasa en iPhone). Para imprimir, toca <b>💬 Compartir</b> en el tiquete y escoge la app de tu impresora.";
      ov.innerHTML = '<div class="tqc-hoja"><h3>⚙️ Impresora de este celular</h3>' +
        '<div class="tqc-lab">ANCHO DEL PAPEL</div><div class="tqc-dos">' +
        '<button class="tqc-btn tqc-tog' + (c.papel === "58" ? " on" : "") + '" data-p="58">58 mm<br><small>portátil</small></button>' +
        '<button class="tqc-btn tqc-tog' + (c.papel === "80" ? " on" : "") + '" data-p="80">80 mm<br><small>grande</small></button></div>' +
        "<p>" + ayuda + "</p>" +
        (aviso ? '<p style="color:var(--verde,#16a34a);font-weight:700">' + esc(aviso) + "</p>" : "") +
        (hayBluetooth() ? '<button class="tqc-btn tqc-azul" id="tqcBuscar">🔎 Escoger impresora</button>' +
          '<button class="tqc-btn tqc-neu" id="tqcPrueba">🧾 Imprimir una prueba</button>' : "") +
        '<button class="tqc-btn tqc-pri" id="tqcListo">✓ Listo</button></div>';
      Array.prototype.forEach.call(ov.querySelectorAll("[data-p]"), function (b) {
        b.onclick = function () { var x = config(); x.papel = b.getAttribute("data-p"); guardarConfig(x); pintar(); };
      });
      ov.querySelector("#tqcListo").onclick = cerrar;
      var bb = ov.querySelector("#tqcBuscar");
      if (bb) bb.onclick = function () {
        btConectar(true).then(function () { aviso = "✅ Conectada: " + config().nombre; pintar(); })
          .catch(function (e) { if (!(e && e.name === "NotFoundError")) { aviso = "No se pudo conectar: " + ((e && e.message) || e); pintar(); } });
      };
      var bp = ov.querySelector("#tqcPrueba");
      if (bp) bp.onclick = function () {
        imprimirCanvas(tiqueteDePrueba(config().papel), function (t) { aviso = t; pintar(); });
      };
    }
    pintar();
    return { cerrar: cerrar };
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  /** Abre el tiquete a pantalla completa con Compartir, Descargar, Imprimir e Impresora. Devuelve {cerrar}. */
  function mostrar(venta, opciones) {
    ponerEstilos();
    venta = venta || {}; opciones = opciones || {};
    var nombre = nombreArchivo(venta);
    var ov = document.createElement("div"); ov.className = "tqc-velo"; ov.setAttribute("role", "dialog");
    ov.innerHTML = '<div class="tqc-cab"><h2>🧾 Tiquete ' + esc(venta.numero || "") + '</h2><button id="tqcCerrar">✕ Cerrar</button></div>' +
      '<div class="tqc-cuerpo"><div class="tqc-papel"><img alt="Tiquete de la venta"></div></div>' +
      '<div class="tqc-pie">' +
      '<button class="tqc-btn tqc-pri ancho" id="tqcCompartir">💬 Compartir (WhatsApp)</button>' +
      '<button class="tqc-btn tqc-azul" id="tqcImprimir">🖨️ Imprimir por Bluetooth</button>' +
      '<button class="tqc-btn tqc-neu" id="tqcBajar">⬇️ Descargar</button>' +
      '<button class="tqc-btn tqc-neu ancho" id="tqcCfg">⚙️ Impresora</button>' +
      '<div class="tqc-estado" id="tqcEstado"></div></div>';
    document.body.appendChild(ov);
    var img = ov.querySelector("img"), estado = ov.querySelector("#tqcEstado");
    var cvGrande = null;
    function grande() { return cvGrande || (cvGrande = dibujar(venta, opciones, 576)); }
    function pintarImagen() { img.src = dibujar(venta, opciones, puntos(config().papel)).toDataURL("image/png"); }
    function decir(t, clase) { estado.textContent = t || ""; estado.className = "tqc-estado" + (clase ? " " + clase : ""); }
    function teclas(e) { if (e.key === "Escape") cerrar(); }
    function cerrar() { ov.remove(); document.removeEventListener("keydown", teclas); }
    document.addEventListener("keydown", teclas);
    pintarImagen();
    if (!hayBluetooth()) ov.querySelector("#tqcImprimir").textContent = "🖨️ Imprimir (sin Bluetooth)";

    ov.querySelector("#tqcCerrar").onclick = cerrar;
    ov.querySelector("#tqcCompartir").onclick = function () {
      var texto = (opciones.negocio || "MascotaFácil") + " · Venta " + (venta.numero || "") + " · " + plata(venta.total);
      compartir(grande(), nombre, texto).then(function (r) {
        if (r === "descargado") decir("Este celular no deja compartir directo: se descargó la imagen, mándala por WhatsApp desde la galería.", "");
        else if (r === "compartido") decir("", "");
      });
    };
    ov.querySelector("#tqcBajar").onclick = function () { descargar(grande(), nombre); decir("⬇️ Se descargó " + nombre, "ok"); };
    ov.querySelector("#tqcImprimir").onclick = function () {
      imprimirCanvas(dibujar(venta, opciones, puntos(config().papel)), decir);
    };
    ov.querySelector("#tqcCfg").onclick = function () { abrirConfig(pintarImagen); };
    return { cerrar: cerrar };
  }

  window.TiqueteCel = {
    mostrar: mostrar,
    dibujar: dibujar,
    impresora: abrirConfig,
    config: config,
    escpos: canvasAEscPos,
    plata: plata,
    hayBluetooth: hayBluetooth
  };
})();
