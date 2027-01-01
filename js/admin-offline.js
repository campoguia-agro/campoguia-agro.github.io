/* CampoGuía · panel del administrador sin internet:
   - consulta: guarda en este equipo lo último que se cargó;
   - edición: solo cambios en productos y en textos de los manuales que ya existen; quedan en cola y se envían al volver la señal;
   - publicar, crear, borrar y lo demás: solo con internet. */
(function () {
  const A = window.Admin;
  if (!A || A.modoDemo) return;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

  const EDITABLES = { productos: "producto", problemas: "manual" };
  const ls = { get: (k, d) => { try { const v = localStorage.getItem("cg_adm_" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => localStorage.setItem("cg_adm_" + k, JSON.stringify(v)), del: (k) => { try { localStorage.removeItem("cg_adm_" + k); } catch (e) {} } };
  const base = {}; Object.keys(A).forEach((k) => { base[k] = typeof A[k] === "function" ? A[k].bind(A) : A[k]; });

  // ---------------- copia local (IndexedDB)
  let _db = null;
  const abrir = () => _db || (_db = new Promise((ok, mal) => { const q = indexedDB.open("cg_admin", 1); q.onupgradeneeded = () => q.result.createObjectStore("copia"); q.onsuccess = () => ok(q.result); q.onerror = () => mal(q.error); }));
  const tx = async (modo, f) => { const db = await abrir(); return new Promise((ok, mal) => { const t = db.transaction("copia", modo), q = f(t.objectStore("copia")); t.oncomplete = () => ok(q && q.result); t.onerror = () => mal(t.error); }); };
  const guardarCopia = (k, v) => tx("readwrite", (s) => s.put(v, k)).catch(() => {});
  const leerCopia = (k) => tx("readonly", (s) => s.get(k)).catch(() => undefined);
  const borrarCopias = () => tx("readwrite", (s) => s.clear()).catch(() => {});

  // ---------------- estado
  let sinRed = navigator.onLine === false, enviando = false;
  const esRed = (e) => !!e && (e.codigo === "red" || /fetch|network|timeout|tiempo|Sin conexión/i.test(e.message || ""));
  const conLimite = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error("tiempo"), { codigo: "red" })), ms))]);
  const cola = () => ls.get("cola", []);
  const guardarCola = (c) => { ls.set("cola", c); pintar(); };
  const pideSenal = (que) => new Error("Sin conexión: " + que + " necesita internet. No se guardó nada.");
  // compara sin importar el orden de las claves; vacío, null y ausente valen lo mismo
  const firma = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, i) => { if (x[i] !== null && x[i] !== "") o[i] = x[i]; return o; }, {}) : x === "" || x === undefined ? null : x));
  const conPendientes = (t, filas) => { if (!EDITABLES[t]) return filas; const c = cola().filter((x) => x.t === t); return c.length ? filas.map((f) => { const p = c.find((x) => String(x.id) === String(f.id)); return p ? Object.assign({}, f, p.cambios) : f; }) : filas; };

  // ---------------- lecturas: de internet si hay; si no, la copia
  async function leer(clave, pedir) {
    if (navigator.onLine !== false) {
      try { const v = await conLimite(pedir(), 15000); sinRed = false; await guardarCopia(clave, { v, cuando: Date.now() }); pintar(); return v; }
      catch (e) { if (!esRed(e)) throw e; }
    }
    sinRed = true;
    const c = await leerCopia(clave); pintar();
    if (!c) throw new Error("Sin conexión y este equipo aún no tiene copia de esos datos. Abre el panel una vez con internet.");
    ls.set("copia_de", c.cuando); pintar();
    return c.v;
  }
  A.listar = async (t) => conPendientes(t, await leer("t:" + t, () => base.listar(t)));
  A.versionPublicada = () => leer("version", () => base.versionPublicada());

  // ---------------- sesión: sin señal vale la última verificada en este equipo
  A.sesion = async () => {
    const guardado = ls.get("usuario", null);
    try {
      if (navigator.onLine === false) throw Object.assign(new Error("tiempo"), { codigo: "red" });
      const u = await conLimite(base.sesion(), 12000);
      if (u && u !== "no_admin") { ls.set("usuario", { id: u.id, email: u.email }); setTimeout(precargar, 2000); } else { ls.del("usuario"); await borrarCopias(); }
      return u;
    } catch (e) { if (esRed(e) && guardado) { sinRed = true; return guardado; } throw e; }
  };
  A.salir = async () => {
    if (cola().length && !window.confirm("Tienes " + cola().length + " cambio(s) sin enviar. Si cierras sesión se pierden. ¿Cerrar igual?")) return;
    ls.del("cola"); ls.del("usuario"); ls.del("copia_de"); await borrarCopias(); pintar();
    await base.salir();
  };
  async function precargar() {
    for (const t of ["sugerencias", "solicitudes_visita", "recetas_log"]) { try { await A.listar(t); } catch (e) {} }
    enviar();
  }

  // ---------------- escrituras
  A.guardar = async (t, fila) => {
    const existe = fila.id !== undefined && fila.id !== null && fila.id !== "";
    if (navigator.onLine !== false) {
      try {
        const g = await base.guardar(t, fila); sinRed = false;
        if (existe) guardarCola(cola().map((x) => { if (x.t === t && String(x.id) === String(g.id)) Object.keys(fila).forEach((k) => delete x.cambios[k]); return x; }).filter((x) => Object.keys(x.cambios).length));
        return g;
      } catch (e) { if (!esRed(e)) throw e; }
    }
    sinRed = true; pintar();
    if (!EDITABLES[t]) throw pideSenal("editar esta sección");
    if (!existe) throw pideSenal("crear un " + EDITABLES[t] + " nuevo");
    const copia = await leerCopia("t:" + t), original = copia && copia.v.find((f) => String(f.id) === String(fila.id));
    if (!original) throw pideSenal("editar este " + EDITABLES[t]);
    const c = cola(); let p = c.find((x) => x.t === t && String(x.id) === String(fila.id));
    const actual = Object.assign({}, original, p && p.cambios);
    const nuevos = Object.keys(fila).filter((k) => k !== "id" && firma(fila[k]) !== firma(actual[k]));
    if (nuevos.length) {
      if (!p) { p = { t, id: fila.id, nombre: original.nombre, antes: {}, cambios: {} }; c.push(p); }
      nuevos.forEach((k) => { if (!(k in p.antes)) p.antes[k] = original[k] === undefined ? null : original[k]; p.cambios[k] = fila[k]; });
      delete p.error;
      try { guardarCola(c); } catch (e) { throw new Error("No se pudo guardar en este equipo (sin espacio). No cierres esta pantalla."); }
    }
    return Object.assign({}, actual, fila);
  };
  ["borrar", "guardarAjuste", "actualizarAgricultor", "actualizarSolicitud", "actualizarFila", "actualizarSugerencia", "restablecerClave", "subirFoto"].forEach((m) => {
    A[m] = async (...a) => {
      if (navigator.onLine === false) throw pideSenal("esta acción");
      try { return await base[m](...a); } catch (e) { if (esRed(e)) throw pideSenal("esta acción"); throw e; }
    };
  });
  A.publicar = async () => {
    if (navigator.onLine === false) throw pideSenal("publicar");
    await enviar();
    if (cola().length) throw new Error("Hay cambios sin enviar. Revísalos abajo antes de publicar.");
    return base.publicar();
  };

  // ---------------- envío de la cola: solo los campos cambiados; si alguien más los tocó, se pregunta
  let enCurso = null;
  function enviar(forzar) {
    if (enCurso) return enCurso;
    if (!cola().length || navigator.onLine === false) return Promise.resolve(0);
    enviando = true; pintar();
    enCurso = (async () => {
      let n = 0;
      try {
        const u = await base.sesion();
        if (!u || u === "no_admin") { guardarCola(cola().map((x) => Object.assign(x, { error: "Vuelve a ingresar con tu correo para enviarlo." }))); return 0; }
        for (const p of cola()) {
          const fin = (error) => guardarCola(cola().map((x) => (x.t === p.t && String(x.id) === String(p.id) ? Object.assign(x, { error }) : x)));
          const buscar = async () => (await base.listar(p.t)).find((f) => String(f.id) === String(p.id));
          try {
            const hoy = await buscar();
            if (!hoy) { fin("Ya no existe en la base."); continue; }
            const chocan = Object.keys(p.cambios).filter((k) => firma(hoy[k]) !== firma(p.antes[k]) && firma(hoy[k]) !== firma(p.cambios[k]));
            if (chocan.length && !(forzar === p.t + p.id)) { fin("Cambió en la base mientras estabas sin señal (" + chocan.join(", ") + ")."); continue; }
            await base.actualizarFila(p.t, p.id, p.cambios);
            const quedo = await buscar();
            if (!quedo || Object.keys(p.cambios).some((k) => firma(quedo[k]) !== firma(p.cambios[k]))) { fin("La base no aceptó el cambio."); continue; }
            guardarCola(cola().filter((x) => !(x.t === p.t && String(x.id) === String(p.id)))); n++;
          } catch (e) { if (esRed(e)) break; fin(e.message || "No se pudo enviar."); }
        }
      } catch (e) { /* sin señal: queda en cola */ }
      return n;
    })().then((n) => { enviando = false; enCurso = null; if (n) { sinRed = false; try { localStorage.setItem("cg_adm_cambios", "true"); } catch (e) {} aviso = n + " cambio(s) enviados. Falta publicar."; } pintar(); return n; });
    return enCurso;
  }

  // ---------------- barra de estado
  let aviso = "", abierto = false;
  const h = (s) => String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function pintar() {
    if (!document.body) return;
    let b = document.getElementById("barraRed");
    if (!b) { b = document.createElement("div"); b.id = "barraRed"; b.setAttribute("role", "status"); document.body.appendChild(b); b.addEventListener("click", tocar); }
    const c = cola(), off = sinRed || navigator.onLine === false;
    if (!off && !c.length && !aviso) { b.hidden = true; document.body.classList.remove("con-barra"); return; }
    b.hidden = false; document.body.classList.add("con-barra"); b.className = off || c.length ? "ambar" : "";
    const de = ls.get("copia_de", 0), fecha = de ? new Date(de).toLocaleString("es-EC", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    const texto = [off ? "Sin conexión" + (fecha ? " · datos del " + fecha : "") : "", c.length ? c.length + " cambio(s) sin enviar" : "", enviando ? "Enviando…" : "", !off && !c.length ? aviso : ""].filter(Boolean).join(" · ");
    b.innerHTML = `${abierto && c.length ? `<ul>${c.map((p) => `<li><b>${h(p.nombre)}</b> <span>(${h(EDITABLES[p.t])}: ${h(Object.keys(p.cambios).join(", "))})</span>${p.error ? `<em>${h(p.error)}</em>` : ""}<span class="acc">${p.error && !off ? `<button data-forzar="${h(p.t + p.id)}">Enviar igual</button>` : ""}<button data-quitar="${h(p.t + p.id)}">Descartar</button></span></li>`).join("")}</ul>` : ""}
      <div class="linea"><span>${h(texto)}</span>${c.length ? `<button data-ver>${abierto ? "Ocultar" : "Ver"}</button>${off ? "" : `<button data-enviar>Enviar</button>`}` : off ? "" : `<button data-cerrar>Recargar</button>`}</div>`;
  }
  async function tocar(e) {
    const t = e.target.closest("button"); if (!t) return;
    if (t.hasAttribute("data-ver")) abierto = !abierto;
    else if (t.hasAttribute("data-cerrar")) return location.reload();
    else if (t.hasAttribute("data-enviar")) await enviar();
    else if (t.dataset.forzar) { if (window.confirm("Se reemplazará lo que está en la base con lo que escribiste sin señal. ¿Enviar?")) await enviar(t.dataset.forzar); }
    else if (t.dataset.quitar) { if (window.confirm("¿Descartar este cambio? No se puede recuperar.")) { guardarCola(cola().filter((x) => x.t + x.id !== t.dataset.quitar)); return location.reload(); } }
    pintar();
  }
  window.addEventListener("online", () => { sinRed = false; pintar(); enviar(); });
  window.addEventListener("offline", () => { sinRed = true; pintar(); });
  pintar();
})();
