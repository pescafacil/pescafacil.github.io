/* MascotaFácil · IA en el celular.
   Reconoce a la mascota por la foto con el MISMO modelo que el PC (DINOv2-small, versión liviana de 8 bits) corriendo
   dentro del navegador con ONNX Runtime Web: no manda la foto a ninguna parte y no cuesta nada por foto.
   Es copia fiel de Utilidades/Reconocimiento/MotorIA.cs (preprocesado, huella CLS + promedio, Porcentaje) y de
   Huellas.Normalizar: si se cambia allá, se cambia aquí.

   window.IaCel = {
     listo()            -> Promise: carga ONNX Runtime Web y el modelo (el modelo se baja UNA vez y queda en la caché)
     huella(foto)       -> Promise<Float32Array(768)>; foto = dataURL | Blob/File | <img> | <canvas> | ImageBitmap
     decodificar(item)  -> Float32Array(768) de un item foto/<id> de la nube ({huella base64 int8, escala})
     coseno(a, b)       -> número (las dos ya normalizadas)
     porcentaje(c)      -> 0..100, igual que MotorIA.Porcentaje
     ranking(h, fotos, cuantas) -> [{mascota, porcentaje, coseno, foto}] el mejor por mascota, de mayor a menor
     progreso           -> function(pct 0..100, texto) opcional, mientras se baja el modelo
     cargado            -> true cuando ya se puede sacar huellas
     rutaModelo         -> 'ia/dinov2-small-q8.onnx' (relativa a la página)
   }
*/
(function () {
  "use strict";

  var VERSION_ORT = "1.22.0";
  var CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@" + VERSION_ORT + "/dist/";
  var CACHE = "mascota-ia-1";
  var CORTE = 224, LADO = 256, DIM = 384;
  var MEDIA = [0.485, 0.456, 0.406], DESV = [0.229, 0.224, 0.225];

  var sesion = null, entrada = null, promesa = null;

  var IaCel = {
    rutaModelo: "ia/dinov2-small-q8.onnx",
    progreso: null,
    cargado: false,
    motor: "dinov2s-1",

    listo: function () {
      if (sesion) return Promise.resolve(IaCel);
      if (!promesa) {
        promesa = cargarOrt()
          .then(function (ort) {
            return bajarModelo().then(function (bytes) {
              avisar(100, "Preparando la inteligencia artificial…");
              return ort.InferenceSession.create(bytes, {
                executionProviders: ["wasm"],
                graphOptimizationLevel: "all"
              });
            });
          })
          .then(function (s) {
            sesion = s;
            entrada = s.inputNames[0];
            IaCel.cargado = true;
            avisar(100, "Lista");
            return IaCel;
          })
          .catch(function (e) {
            promesa = null;   // que se pueda volver a intentar (p. ej. al volver la señal)
            throw e;
          });
      }
      return promesa;
    },

    huella: function (foto) {
      return IaCel.listo()
        .then(function () { return aImagen(foto); })
        .then(function (img) {
          var datos = recortar(img.fuente, img.ancho, img.alto);
          if (img.cerrar) img.cerrar();
          var tensor = new window.ort.Tensor("float32", preparar(datos), [1, 3, CORTE, CORTE]);
          var feeds = {};
          feeds[entrada] = tensor;
          return sesion.run(feeds);
        })
        .then(function (res) {
          var o = res.last_hidden_state || res[sesion.outputNames[0]];
          return huellaDeSalida(o.data, o.dims);
        });
    },

    decodificar: function (item) {
      if (!item || !item.huella) return null;
      var bin = atob(item.huella);
      var escala = Number(item.escala) || 0;
      var v = new Float32Array(bin.length);
      for (var i = 0; i < bin.length; i++) {
        var b = bin.charCodeAt(i);
        v[i] = (b > 127 ? b - 256 : b) * escala;   // byte → int8 con signo
      }
      normalizar(v, 0, v.length, 1);
      return v;
    },

    coseno: function (a, b) {
      if (!a || !b || a.length !== b.length) return -1;
      var s = 0;
      for (var i = 0; i < a.length; i++) s += a[i] * b[i];
      return s;
    },

    porcentaje: function (c) {
      return Math.round(Math.max(0, Math.min(1, (c - 0.40) / 0.50)) * 100);
    },

    /** fotos = items foto/<id> ({mascota, huella, escala, ...}) o pares {mascota, v: Float32Array}. */
    ranking: function (h, fotos, cuantas) {
      var mejor = {};
      (fotos || []).forEach(function (f) {
        var v = f.v || IaCel.decodificar(f);
        if (!v) return;
        var c = IaCel.coseno(h, v);
        var m = f.mascota;
        if (!mejor[m] || c > mejor[m].coseno) mejor[m] = { mascota: m, coseno: c, foto: f };
      });
      var lista = Object.keys(mejor).map(function (k) { return mejor[k]; });
      lista.sort(function (a, b) { return b.coseno - a.coseno; });
      lista.forEach(function (x) { x.porcentaje = IaCel.porcentaje(x.coseno); });
      return lista.slice(0, cuantas || 5);
    },

    // Para las pruebas (no son parte del uso normal).
    _interno: { preparar: preparar, huellaDeSalida: huellaDeSalida, normalizar: normalizar, medidas: medidas }
  };

  function avisar(pct, texto) {
    if (typeof IaCel.progreso === "function") {
      try { IaCel.progreso(pct, texto); } catch (e) { /* el aviso nunca tumba la carga */ }
    }
  }

  // ---------- ONNX Runtime Web ----------
  function cargarOrt() {
    if (window.ort && window.ort.InferenceSession) return Promise.resolve(configurar(window.ort));
    return new Promise(function (ok, mal) {
      var s = document.createElement("script");
      s.src = CDN + "ort.wasm.min.js";
      s.crossOrigin = "anonymous";
      s.async = true;
      s.onload = function () {
        if (window.ort && window.ort.InferenceSession) ok(configurar(window.ort));
        else mal(new Error("No cargó el motor de inteligencia artificial."));
      };
      s.onerror = function () { mal(new Error("No se pudo bajar el motor de inteligencia artificial. Revisa el internet.")); };
      document.head.appendChild(s);
    });
  }

  function configurar(ort) {
    ort.env.wasm.wasmPaths = CDN;
    if (!window.crossOriginIsolated) ort.env.wasm.numThreads = 1;   // sin aislamiento no hay hilos
    return ort;
  }

  // ---------- Modelo: se baja una vez y queda en la caché ----------
  function bajarModelo() {
    var url = new URL(IaCel.rutaModelo, location.href).href;
    var hayCache = typeof caches !== "undefined";
    var abrir = hayCache ? caches.open(CACHE).catch(function () { return null; }) : Promise.resolve(null);
    return abrir.then(function (cache) {
      var guardada = cache ? cache.match(url).catch(function () { return null; }) : Promise.resolve(null);
      return guardada.then(function (r) {
        if (r) {
          avisar(100, "Inteligencia artificial guardada en el celular");
          return r.arrayBuffer().then(function (b) { return new Uint8Array(b); });
        }
        return bajar(url).then(function (bytes) {
          if (cache) {
            var resp = new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } });
            return cache.put(url, resp).catch(function () { /* sin espacio: se vuelve a bajar la próxima vez */ })
              .then(function () { return bytes; });
          }
          return bytes;
        });
      });
    });
  }

  function bajar(url) {
    avisar(0, "Bajando la inteligencia artificial (una sola vez)…");
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error("No se pudo bajar la inteligencia artificial (" + r.status + ").");
      var total = Number(r.headers.get("Content-Length")) || 0;
      if (!r.body || !r.body.getReader) {
        return r.arrayBuffer().then(function (b) { avisar(100, ""); return new Uint8Array(b); });
      }
      var lector = r.body.getReader(), partes = [], llevo = 0;
      function leer() {
        return lector.read().then(function (p) {
          if (p.done) return;
          partes.push(p.value);
          llevo += p.value.length;
          var pct = total ? Math.min(99, Math.floor(llevo * 100 / total)) : 0;
          avisar(pct, "Bajando la inteligencia artificial: " + (total ? pct + " %" : Math.round(llevo / 1048576) + " MB"));
          return leer();
        });
      }
      return leer().then(function () {
        var todo = new Uint8Array(llevo), pos = 0;
        partes.forEach(function (x) { todo.set(x, pos); pos += x.length; });
        avisar(100, "Inteligencia artificial bajada");
        return todo;
      });
    });
  }

  // ---------- Imagen ----------
  /** Devuelve {fuente, ancho, alto, cerrar}. Con createImageBitmap se respeta la orientación EXIF de la foto. */
  function aImagen(foto) {
    if (typeof foto === "string") {
      return fetch(foto).then(function (r) { return r.blob(); }).then(deBlob);
    }
    if (typeof Blob !== "undefined" && foto instanceof Blob) return deBlob(foto);
    if (foto instanceof HTMLCanvasElement) return Promise.resolve({ fuente: foto, ancho: foto.width, alto: foto.height });
    if (typeof ImageBitmap !== "undefined" && foto instanceof ImageBitmap)
      return Promise.resolve({ fuente: foto, ancho: foto.width, alto: foto.height });
    if (foto instanceof HTMLImageElement) {
      var listoImg = foto.complete && foto.naturalWidth
        ? Promise.resolve()
        : new Promise(function (ok, mal) { foto.onload = ok; foto.onerror = function () { mal(new Error("La foto no se pudo abrir.")); }; });
      // El <img> ya sale derecho en los navegadores de hoy (image-orientation: from-image).
      return listoImg.then(function () { return { fuente: foto, ancho: foto.naturalWidth, alto: foto.naturalHeight }; });
    }
    return Promise.reject(new Error("Esa foto no se puede leer."));
  }

  function deBlob(blob) {
    if (window.createImageBitmap) {
      return createImageBitmap(blob, { imageOrientation: "from-image" })
        .catch(function () { return createImageBitmap(blob); })
        .then(function (bm) { return { fuente: bm, ancho: bm.width, alto: bm.height, cerrar: function () { bm.close && bm.close(); } }; })
        .catch(function () { return deBlobImg(blob); });
    }
    return deBlobImg(blob);
  }

  function deBlobImg(blob) {
    return new Promise(function (ok, mal) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () {
        ok({ fuente: img, ancho: img.naturalWidth, alto: img.naturalHeight, cerrar: function () { URL.revokeObjectURL(url); } });
      };
      img.onerror = function () { URL.revokeObjectURL(url); mal(new Error("La foto no se pudo abrir.")); };
      img.src = url;
    });
  }

  /** Igual que MotorIA.Preparar: lado corto a 256 y se dibuja centrada, recortando a 224×224. */
  function medidas(ancho, alto) {
    var f = LADO / Math.min(ancho, alto);
    var w = Math.max(CORTE, redondear(ancho * f)), h = Math.max(CORTE, redondear(alto * f));
    // En C# -(w - Corte) / 2 es división entera (trunca hacia cero); w y h ≥ 224, así que es piso.
    return { w: w, h: h, x: -Math.floor((w - CORTE) / 2), y: -Math.floor((h - CORTE) / 2) };
  }

  /** Math.Round de .NET redondea los .5 al par (banquero). */
  function redondear(x) {
    var r = Math.round(x);
    if (Math.abs(x % 1) === 0.5 && r % 2 !== 0) r -= 1;
    return r;
  }

  function recortar(fuente, ancho, alto) {
    var m = medidas(ancho, alto);
    var c = document.createElement("canvas");
    c.width = CORTE; c.height = CORTE;
    var g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(fuente, m.x, m.y, m.w, m.h);
    return g.getImageData(0, 0, CORTE, CORTE).data;   // RGBA
  }

  /** RGBA de 224×224 → [1,3,224,224] float32 con la normalización de ImageNet. */
  function preparar(rgba) {
    var n = CORTE * CORTE, t = new Float32Array(3 * n);
    for (var i = 0; i < n; i++) {
      var p = i * 4;
      t[i] = (rgba[p] / 255 - MEDIA[0]) / DESV[0];
      t[n + i] = (rgba[p + 1] / 255 - MEDIA[1]) / DESV[1];
      t[2 * n + i] = (rgba[p + 2] / 255 - MEDIA[2]) / DESV[2];
    }
    return t;
  }

  /** last_hidden_state [1, tokens, 384] → huella de 768: CLS + promedio de los demás, cada mitad a 1, y todo a 1. */
  function huellaDeSalida(datos, dims) {
    var tokens = dims[1], dim = dims[2] || DIM;
    var v = new Float32Array(dim * 2);
    for (var d = 0; d < dim; d++) v[d] = datos[d];
    for (var t = 1; t < tokens; t++) {
      var base = t * dim;
      for (var k = 0; k < dim; k++) v[dim + k] += datos[base + k];
    }
    // En el PC se suma sin dividir: da igual porque la mitad se normaliza enseguida.
    normalizar(v, 0, dim, 1);
    normalizar(v, dim, v.length, 1);
    normalizar(v, 0, v.length, 1);
    return v;
  }

  /** Igual que Huellas.Normalizar. */
  function normalizar(v, desde, hasta, peso) {
    var s = 0;
    for (var i = desde; i < hasta; i++) s += v[i] * v[i];
    if (s <= 1e-12) return;
    var f = peso / Math.sqrt(s);
    for (var j = desde; j < hasta; j++) v[j] *= f;
  }

  window.IaCel = IaCel;
})();
