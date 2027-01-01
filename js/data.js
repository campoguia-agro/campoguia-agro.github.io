/* CampoGuía · datos: Supabase (producción) o modo demostración (solo en este equipo) */
(function () {
  const CFG = window.AGRODOSIS_CONFIG || {};
  const MODO_DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;

  const Store = {
    get(k, def) { try { const v = localStorage.getItem("cg_" + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem("cg_" + k, JSON.stringify(v)); } catch (e) { /* sin espacio o bloqueado */ } },
    del(k) { try { localStorage.removeItem("cg_" + k); } catch (e) {} },
  };

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
    "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); }));

  const normTel = (t) => {
    let d = String(t || "").replace(/\D/g, "");
    if (d.startsWith("593")) d = "0" + d.slice(3);
    if (d.length === 9 && d.startsWith("9")) d = "0" + d;
    return d;
  };

  function cedulaValida(c) {
    const d = String(c || "").replace(/\D/g, "");
    if (d.length !== 10) return false;
    const prov = Number(d.slice(0, 2));
    if (!((prov >= 1 && prov <= 24) || prov === 30) || Number(d[2]) >= 6) return false;
    let suma = 0;
    for (let i = 0; i < 9; i++) { let v = Number(d[i]) * (i % 2 === 0 ? 2 : 1); if (v > 9) v -= 9; suma += v; }
    return (10 - (suma % 10)) % 10 === Number(d[9]);
  }

  const MENSAJES = {
    cedula_ya_registrada: "Esa cédula ya tiene una cuenta. Usa «Ya tengo cuenta».",
    institucion_requerida: "Escribe la institución a la que perteneces.",
    edad_invalida: "Escribe tu edad en años.",
    menor_de_edad: "Para crear una cuenta debes ser mayor de edad (18 años o más).",
    no_registrado: "No encontramos una cuenta con esa cédula. Revísala o crea tu cuenta.",
    credenciales: "Los datos no coinciden con ninguna cuenta. Revisa tu cédula y tu clave (o el celular con el que te registraste), o crea tu cuenta.",
    usa_clave: "Tu cuenta ya tiene una clave. Ingresa con tu cédula y tu clave.",
    clave_invalida: "La clave debe tener al menos 6 caracteres.",
    clave_debil: "Esa clave es fácil de adivinar. No uses tu cédula, tu celular ni series como 123456. Elige otra.",
    clave_actual_incorrecta: "La clave actual no es correcta.",
    demasiados_intentos: "Demasiados intentos seguidos. Por seguridad espera 15 minutos y vuelve a probar.",
    demasiados_datos: "Hay demasiados datos para enviar de una vez. Contacta a tu asesor.",
    telefono_invalido: "Revisa el número de celular.",
    cedula_invalida: "La cédula no es válida. Revisa los 10 dígitos.",
    ubicacion_requerida: "Elige la provincia y escribe el sector de tu cultivo.",
    nombre_requerido: "Escribe tus nombres.",
    sesion_invalida: "Tu sesión terminó. Vuelve a ingresar con tu cédula y tu clave (o celular).",
    solo_admin: "Solo el administrador puede hacer esto.",
  };
  function error(e) {
    const m = String((e && (e.message || e.msg)) || e || "");
    for (const k in MENSAJES) if (m.includes(k)) { const err = new Error(MENSAJES[k]); err.codigo = k; return err; }
    if (/fetch|network|Failed|timeout/i.test(m)) { const err = new Error("Sin conexión. Se guardará y se enviará cuando tengas señal."); err.codigo = "red"; return err; }
    // códigos que las pantallas reconocen por su nombre
    const propio = CODIGOS.find((k) => m.includes(k));
    if (propio) { const err = new Error(propio); err.codigo = propio; return err; }
    // el panel del administrador sí ve el detalle; en la app solo un aviso general y el detalle queda anotado
    if (ES_PANEL) return new Error(m || "Ocurrió un error.");
    reportarError(m);
    return new Error("Algo salió mal. Inténtalo de nuevo.");
  }
  const CODIGOS = ["demasiadas_solicitudes", "demasiadas_sugerencias", "mensaje_corto", "logo_invalido", "sin_permiso", "rol_invalido"];
  const ES_PANEL = /admin\.html$/.test((window.location && window.location.pathname) || "");
  let enviados = 0; const vistos = new Set();
  function reportarError(detalle) {
    try {
      const m = String(detalle || "").slice(0, 400);
      if (!m || ES_PANEL || enviados >= 5 || vistos.has(m) || /fetch|network|Failed to|timeout|Load failed|ResizeObserver|WebViewJavascriptBridge|^Script error/i.test(m)) return;
      vistos.add(m); enviados++;
      const p = { mensaje: m, pantalla: String(window.location.hash || "#/").split(/[?]/)[0].split("/").slice(0, 2).join("/"), version: "", dispositivo: String((navigator && navigator.userAgent) || "").slice(0, 160) };
      // la versión real es la de la copia guardada por el service worker (campoguia-vNNN)
      Promise.resolve(window.caches ? window.caches.keys() : [])
        .then((ks) => { p.version = (ks.map((k) => (/^campoguia-(v\d+)$/.exec(k) || [])[1]).filter(Boolean).pop()) || ""; })
        .catch(() => {}).then(() => B.reportarError(p)).catch(() => {});
    } catch (e) { /* avisar de un error nunca debe causar otro */ }
  }
  if (window.addEventListener) {
    window.addEventListener("error", (e) => { if (e && e.message) reportarError(e.message + (e.filename ? " @ " + String(e.filename).split("/").pop() + ":" + e.lineno : "")); });
    window.addEventListener("unhandledrejection", (e) => { const r = e && e.reason; if (r && !r.codigo) reportarError(r.message || r); });
  }

  // ------------------------------------------------------------------ Supabase
  let sb = null;
  function cliente() {
    if (!sb) sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, storageKey: "cg_admin_auth" },
    });
    return sb;
  }
  // con señal mala la llamada puede quedarse esperando: a los 12 s se da por «sin conexión» y la app sigue con lo guardado
  const conTiempo = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout de red")), ms || 12000))]);
  async function rpc(nombre, args) {
    const { data, error: e } = await conTiempo(cliente().rpc(nombre, args));
    if (e) throw error(e);
    if (data && typeof data === "object" && !Array.isArray(data) && data.error) throw error(data.error); // errores controlados ({error})
    return data;
  }

  const Supa = {
    async versionCatalogo() {
      const { data, error: e } = await cliente().from("catalogo_publicado").select("version,publicado").order("version", { ascending: false }).limit(1);
      if (e) throw error(e);
      return data && data[0] ? data[0] : null;
    },
    async catalogo(version) {
      const { data, error: e } = await cliente().from("catalogo_publicado").select("datos").eq("version", version).single();
      if (e) throw error(e);
      return data.datos;
    },
    registrar: (p) => rpc("app_registrar", { p }),
    ingresar: (cedula, telefono, clave) => rpc("app_ingresar", clave ? { p_cedula: cedula, p_clave: clave } : { p_cedula: cedula, p_telefono: telefono }),
    pedirClave: (cedula) => rpc("app_pedir_clave", { p_cedula: cedula }),
    reportarError: (p) => cliente().rpc("app_reportar_error", { p }).then(() => {}),
    crearClave: (token, clave, actual) => rpc("app_crear_clave", { p_token: token, p_clave: clave, p_actual: actual || null }),
    misDatos: (token) => rpc("app_mis_datos", { p_token: token }),
    sincronizar: async (token, lotes, registros) => {
      const args = { p_token: token, p_lotes: lotes, p_registros: registros };
      try { return await rpc("app_sincronizar_v2", args); }
      catch (e) { if (!/app_sincronizar_v2/.test(e.message)) throw e; return rpc("app_sincronizar", args); } // base sin la migración del 14-dic
    },
    actualizarPerfil: (token, p) => rpc("app_actualizar_perfil", { p_token: token, p }),
    solicitarRol: (token, rol) => rpc("app_solicitar_rol", { p_token: token, p_rol: rol }),
    cerrarSesion: (token) => rpc("app_cerrar_sesion", { p_token: token }).catch(() => {}),
    otrosProductos: async () => {
      const l = await rpc("app_otros_productos", {});
      try { const pr = await rpc("app_presentaciones", {}), m = new Map(pr.map((x) => [String(x.nombre).trim().toLowerCase(), x]));
        return l.map((x) => Object.assign({}, x, m.get(String(x.nombre).trim().toLowerCase()) || {})); } catch (e) { return l; }
    },
    reportarProducto: async (token, p) => {
      const r = await rpc("app_reportar_producto", { p_token: token || null, p });
      if (p.contenido && token) await rpc("app_presentacion_producto", { p_token: token, p }).catch((e) => { if (e.codigo === "red") throw e; });
      return r;
    },
    registrarReceta: (token, p) => rpc("app_registrar_receta", { p_token: token || null, p }),
    misRecetas: (token) => rpc("app_mis_recetas", { p_token: token }),
    borrarReceta: (token, uid) => rpc("app_borrar_receta", { p_token: token, p_uid: uid }),
    estadoReceta: (token, uid, estado) => rpc("app_estado_receta", { p_token: token, p_uid: uid, p_estado: estado }),
    estadosRecetas: (token) => rpc("app_estados_recetas", { p_token: token }),
    solicitarVisita: (token, p) => rpc("app_solicitar_visita", { p_token: token, p }),
    enviarSugerencia: (token, p) => rpc("app_enviar_sugerencia", { p_token: token, p }),
    solicitudesVisita: (token) => rpc("app_solicitudes_visita", { p_token: token }),
    atenderVisita: (token, id) => rpc("app_atender_visita", { p_token: token, p_id: id }),
    buscarTecnico: (token, cedula) => rpc("app_buscar_tecnico", { p_token: token, p_cedula: cedula }),
    compartirAgricultor: (token, cedula, lotes) => rpc("app_compartir_agricultor", { p_token: token, p_cedula: cedula, p_lotes: lotes }),
    misVisitas: (token) => rpc("app_mis_visitas", { p_token: token }),
    guardarLogo: (token, logo) => rpc("app_guardar_logo", { p_token: token, p_logo: logo }),
    miLogo: (token) => rpc("app_mi_logo", { p_token: token }),
  };

  // ------------------------------------------------------------------ Demo
  const demoDB = () => Store.get("demo_db", { agricultores: [], sesiones: {}, lotes: [], registros: [] });
  const demoSave = (db) => Store.set("demo_db", db);
  async function catalogoInicial() {
    const r = await fetch("data/catalogo-inicial.json", { cache: "no-store" });
    return r.json();
  }
  const espera = () => new Promise((r) => setTimeout(r, 150));
  // en el modo demo el perfil nunca lleva la clave, solo si tiene una y si es temporal
  const demoPerfil = (a) => { const pf = Object.assign({}, a, { tiene_clave: !!a.clave_demo, clave_temporal: !!a.clave_temporal }); delete pf.clave_demo; delete pf.logo; return pf; };
  const Demo = {
    async versionCatalogo() {
      const pub = Store.get("demo_publicado", null);
      if (pub) return { version: pub.version, publicado: pub.publicado };
      const ini = await catalogoInicial(); return { version: ini.version || 1, publicado: null };
    },
    async catalogo() { return Store.get("demo_publicado", null) || (await catalogoInicial()); },
    async registrar(p) {
      await espera();
      const db = demoDB(), tel = normTel(p.telefono), ced = String(p.cedula || "").replace(/\D/g, "");
      if (p.clave) { if (String(p.clave).length < 6) throw error("clave_invalida"); if (p.clave === ced || normTel(String(p.clave)) === tel) throw error("clave_debil"); }
      if (!cedulaValida(ced)) throw error("cedula_invalida");
      if (tel.length < 9) throw error("telefono_invalido");
      if (!String(p.nombres || "").trim()) throw error("nombre_requerido");
      if (!String(p.provincia || "").trim() || !String(p.sector || "").trim()) throw error("ubicacion_requerida");
      if (db.agricultores.some((a) => a.cedula === ced)) throw error("cedula_ya_registrada");
      const num = (v) => (v === "" || v === undefined || v === null ? null : Number(v));
      const a = { id: uuid(), cedula: ced, nombres: p.nombres.trim(), telefono: tel, cultivo_id: p.cultivo_id, hectareas: num(p.hectareas),
        provincia: p.provincia, sector: p.sector.trim(), comunidad: p.comunidad || null, institucion: p.rol === "tecnico" ? String(p.institucion || "").trim() || null : null, edad: Number(p.edad) || null, cultivo_texto: String(p.cultivo_texto || "").trim() || null, rol: "agricultor", rol_solicitado: p.rol === "tecnico" ? "tecnico" : null, rol_solicitado_fecha: p.rol === "tecnico" ? new Date().toISOString() : null, acepta_seguimiento: p.acepta_seguimiento !== false,
        latitud: num(p.latitud), longitud: num(p.longitud), precision_m: num(p.precision_m), ubicacion_fecha: p.latitud ? new Date().toISOString() : null,
        creado: new Date().toISOString(), ultimo_ingreso: new Date().toISOString(), activo: true };
      if (p.clave) { a.clave_demo = String(p.clave); a.clave_temporal = false; }
      db.agricultores.push(a); const token = uuid(); db.sesiones[token] = a.id; demoSave(db);
      return { token, perfil: demoPerfil(a) };
    },
    async ingresar(cedula, telefono, clave) {
      await espera();
      const db = demoDB(), a = db.agricultores.find((x) => x.cedula === String(cedula || "").replace(/\D/g, "") && x.activo !== false);
      if (clave) { if (!a || !a.clave_demo || a.clave_demo !== String(clave)) throw error("credenciales"); }
      else {
        const tel = normTel(telefono);
        if (!a || tel.length < 9 || normTel(a.telefono).slice(-9) !== tel.slice(-9)) throw error("credenciales");
        if (a.clave_demo) throw error("usa_clave");
      }
      a.ultimo_ingreso = new Date().toISOString();
      const token = uuid(); db.sesiones[token] = a.id; demoSave(db);
      return { token, perfil: demoPerfil(a) };
    },
    async pedirClave(cedula) {
      const a = demoDB().agricultores.find((x) => x.cedula === String(cedula || "").replace(/\D/g, "") && x.activo !== false), l = Store.get("demo_pedidos", []);
      if (a && !l.some((x) => x.agricultor_id === a.id && x.estado === "pendiente")) { l.push({ id: uuid(), agricultor_id: a.id, creado: new Date().toISOString(), estado: "pendiente" }); Store.set("demo_pedidos", l); }
      return { ok: true };
    },
    async reportarError(p) { const l = Store.get("demo_errores", []); l.push(Object.assign({ id: l.length + 1, creado: new Date().toISOString(), ultimo: new Date().toISOString(), veces: 1, estado: "nuevo" }, p)); Store.set("demo_errores", l.slice(-50)); },
    async crearClave(token, clave, actual) {
      await espera();
      const db = demoDB(), a = db.agricultores.find((x) => x.id === db.sesiones[token]);
      if (!a) throw error("sesion_invalida");
      if (String(clave || "").length < 6) throw error("clave_invalida");
      if (clave === a.cedula || normTel(String(clave)) === normTel(a.telefono)) throw error("clave_debil");
      if (a.clave_demo && !a.clave_temporal && a.clave_demo !== String(actual || "")) throw error("clave_actual_incorrecta");
      a.clave_demo = String(clave); a.clave_temporal = false; demoSave(db);
      return demoPerfil(a);
    },
    async misDatos(token) {
      const db = demoDB(), id = db.sesiones[token], a = db.agricultores.find((x) => x.id === id);
      if (!a) throw error("sesion_invalida");
      const pf = demoPerfil(a);
      return { perfil: pf, lotes: db.lotes.filter((l) => l.agricultor_id === id && !l.borrado), registros: db.registros.filter((r) => r.agricultor_id === id && !r.borrado).sort((x, y) => (x.fecha < y.fecha ? 1 : -1)) };
    },
    async sincronizar(token, lotes, registros) {
      const db = demoDB(), id = db.sesiones[token];
      if (!id) throw error("sesion_invalida");
      const up = (arr, x) => { const i = arr.findIndex((y) => y.id === x.id); const v = Object.assign({}, x, { agricultor_id: id, actualizado: new Date().toISOString() }); if (i < 0) arr.push(v); else if (arr[i].agricultor_id === id) arr[i] = v; };
      (lotes || []).forEach((l) => up(db.lotes, l)); (registros || []).forEach((r) => up(db.registros, r));
      demoSave(db);
      return this.misDatos(token);
    },
    async actualizarPerfil(token, p) {
      const db = demoDB(), a = db.agricultores.find((x) => x.id === db.sesiones[token]);
      if (!a) throw error("sesion_invalida");
      ["nombres", "cultivo_id", "comunidad", "provincia", "sector"].forEach((k) => { if (p[k] !== undefined && p[k] !== "") a[k] = p[k]; });
      if (p.telefono) a.telefono = normTel(p.telefono);
      if (p.latitud !== undefined && p.latitud !== "") { a.latitud = Number(p.latitud); a.longitud = Number(p.longitud); a.precision_m = Number(p.precision_m); a.ubicacion_fecha = new Date().toISOString(); }
      if (p.hectareas !== undefined && p.hectareas !== "") a.hectareas = Number(p.hectareas);
      if (p.acepta_seguimiento !== undefined) a.acepta_seguimiento = !!p.acepta_seguimiento;
      if (p.institucion !== undefined) a.institucion = String(p.institucion || "").trim() || null;
      if (Number(p.edad) >= 18 && Number(p.edad) <= 110) a.edad = Number(p.edad);
      if (p.cultivo_texto !== undefined) { a.cultivo_texto = String(p.cultivo_texto || "").trim() || null; a.cultivo_id = p.cultivo_id || null; }
      demoSave(db); return a;
    },
    async solicitarRol(token, rol) {
      const db = demoDB(), a = db.agricultores.find((x) => x.id === db.sesiones[token]);
      if (!a) throw error("sesion_invalida");
      if (rol === "tecnico") { if (a.rol !== "tecnico" && !a.rol_solicitado) { a.rol_solicitado = "tecnico"; a.rol_solicitado_fecha = new Date().toISOString(); } }
      else if (rol === "agricultor") { a.rol = "agricultor"; a.rol_solicitado = null; a.rol_solicitado_fecha = null; }
      else if (rol === "cancelar") { a.rol_solicitado = null; a.rol_solicitado_fecha = null; }
      demoSave(db); return a;
    },
    async cerrarSesion(token) { const db = demoDB(); delete db.sesiones[token]; demoSave(db); },
    async guardarLogo(token, logo) { const db = demoDB(), a = db.agricultores.find((x) => x.id === db.sesiones[token]); if (!a) throw error("sesion_invalida");
      a.logo = logo || null; a.logo_fecha = logo ? new Date().toISOString() : null; demoSave(db); const r = Object.assign({}, a); delete r.logo; return r; },
    async miLogo(token) { const db = demoDB(), a = db.agricultores.find((x) => x.id === db.sesiones[token]); return a ? a.logo || null : null; },
    async otrosProductos() { return Store.get("demo_otros", []).filter((x) => x.tipo !== "fertilizante" || Number(x.n) || Number(x.p2o5) || Number(x.k2o)); },
    async registrarReceta(token, p) { const l = Store.get("demo_recetas", []); if (p.uid && l.some((x) => x.uid === p.uid)) return;
      const db = demoDB(); l.push(Object.assign({ id: l.length + 1, creado: new Date().toISOString(), agricultor_id: db.sesiones[token] || null }, p)); Store.set("demo_recetas", l); },
    async estadoReceta() {},
    async enviarSugerencia(token, p) { const l = Store.get("demo_sugerencias", []); l.push(Object.assign({ id: String(Date.now()), estado: "nueva", creado: new Date().toISOString(), agricultor_id: "demo" }, p)); Store.set("demo_sugerencias", l); },
    async solicitarVisita(token, p) { const l = Store.get("demo_visitas", []); l.push(Object.assign({ id: String(Date.now()), estado: "pendiente", creado: new Date().toISOString(), agricultor: "Demo" }, p)); Store.set("demo_visitas", l); },
    async solicitudesVisita() { return Store.get("demo_visitas", []); },
    async buscarTecnico(token, cedula) { const d = demoDB().agricultores.find((x) => x.cedula === cedula && x.rol === "tecnico"); return d ? { encontrado: true, nombre: d.nombres, institucion: d.institucion || null } : { encontrado: false }; },
    async compartirAgricultor(token, cedula, lotes) { return { copiados: lotes.length, omitidos: 0, nombre: (await this.buscarTecnico(token, cedula)).nombre }; },
    async misVisitas() { return Store.get("demo_mis_visitas", []); },
    async atenderVisita(token, id) { Store.set("demo_visitas", Store.get("demo_visitas", []).map((x) => x.id === id ? Object.assign(x, { estado: "atendida" }) : x)); },
    async estadosRecetas() { return Store.get("recetas_estado", {}); },
    async misRecetas(token) { const db = demoDB(), id = db.sesiones[token]; return Store.get("demo_recetas", []).filter((x) => x.agricultor_id === id && x.datos).sort((a, b) => String(b.creado).localeCompare(String(a.creado))); },
    async reportarProducto(token, p) {
      const l = Store.get("demo_otros", []), n = String(p.nombre || "").trim().toLowerCase(); let x = l.find((y) => y.nombre.toLowerCase() === n);
      if (!x) { x = Object.assign({ id: l.length + 1, nombre: String(p.nombre).trim(), ingrediente_activo: p.ingrediente_activo ? String(p.ingrediente_activo).toUpperCase() : null, grupo: p.grupo || null, estado: "pendiente", veces: 1, creado: new Date().toISOString() }, p.contenido ? { contenido: p.contenido, contenido_unidad: p.contenido_unidad, pvp: p.pvp } : {},
        p.tipo === "fertilizante" ? { tipo: "fertilizante", categoria: "Fertilizante edáfico", n: p.n, p2o5: p.p2o5, k2o: p.k2o, otros_nutrientes: p.otros_nutrientes || null, empresa: p.empresa || null, kg_saco: p.kg_saco || 50, precio_saco: p.precio_saco || null, estado: "completo" } : {}); l.push(x); }
      else { x.veces = (x.veces || 1) + 1; if (p.contenido && !x.contenido) Object.assign(x, { contenido: p.contenido, contenido_unidad: p.contenido_unidad, pvp: p.pvp }); if (!x.ingrediente_activo && p.ingrediente_activo) x.ingrediente_activo = String(p.ingrediente_activo).toUpperCase();
        const npk = (o) => (Number(o.n) || 0) + (Number(o.p2o5) || 0) + (Number(o.k2o) || 0);
        if (p.tipo === "fertilizante" && npk(p) > 0 && !(npk(x) > 0)) Object.assign(x, { tipo: "fertilizante", categoria: "Fertilizante edáfico", n: p.n, p2o5: p.p2o5, k2o: p.k2o, estado: "completo",
          otros_nutrientes: x.otros_nutrientes || p.otros_nutrientes || null, empresa: x.empresa || p.empresa || null, kg_saco: x.kg_saco || p.kg_saco || 50, precio_saco: x.precio_saco || p.precio_saco || null }); }
      Store.set("demo_otros", l); return x;
    },
  };

  const B = MODO_DEMO ? Demo : Supa;

  // ------------------------------------------------------------------ Estado de la app con cola sin conexión
  const Datos = {
    modoDemo: MODO_DEMO,
    store: Store,
    uuid, normTel, cedulaValida, reportarError,
    pedirClave: (cedula) => B.pedirClave(cedula),
    catalogo: Store.get("catalogo", null),
    sesion: Store.get("sesion", null),            // {token, perfil}
    mis: Store.get("mis", { lotes: [], registros: [] }),
    pendientes: Store.get("pendientes", { lotes: [], registros: [] }), // ids
    sincronizando: false,
    ultimaSync: Store.get("ultima_sync", null),
    oyentes: [],
    alCambiar(fn) { this.oyentes.push(fn); },
    avisar(qué) { this.oyentes.forEach((f) => { try { f(qué); } catch (e) { console.error(e); } }); },
    guardarLocal() { Store.set("mis", this.mis); Store.set("pendientes", this.pendientes); },

    async actualizarCatalogo() {
      try {
        // sin catálogo guardado: se abre ya con el que viene en la app (versión 0, sin guardar) y se descarga el publicado en segundo plano
        if (!this.catalogo) { try { this.catalogo = Object.assign({}, await catalogoInicial(), { version: 0 }); this._sembrado = true; this.avisar("catalogo"); } catch (er) { /* sin copia de la app */ } }
        const v = await B.versionCatalogo();
        if (!v) return false;
        if (this.catalogo && this.catalogo.version >= v.version) return false;
        const c = await B.catalogo(v.version), habia = !!this.catalogo && !this._sembrado;
        this._sembrado = false; this.catalogo = c; Store.set("catalogo", c); this.avisar(habia ? "catalogo_actualizado" : "catalogo");
        return true;
      } catch (e) {
        // sin catálogo guardado y sin señal: se usa el que viene con la app (así abre y calcula igual)
        if (!this.catalogo) { try { this.catalogo = Object.assign({}, await catalogoInicial(), { version: 0 }); } catch (er) { return false; } this.avisar("catalogo"); } // version 0 y sin guardar: cuando haya señal se descarga el publicado
        return false;
      }
    },

    async registrar(p) { const r = await B.registrar(p); this._entrar(r); await this.sincronizar(); return r; },
    async ingresar(cedula, telefono, clave) { const r = await B.ingresar(cedula, telefono, clave); this._entrar(r); await this.sincronizar(); return r; },
    // crear o cambiar la clave propia (la actual solo se pide si ya tenía una clave que no es temporal)
    async crearClave(clave, actual) {
      const perfil = await B.crearClave(this.sesion.token, clave, actual);
      this.sesion.perfil = Object.assign({}, this.sesion.perfil, perfil); Store.set("sesion", this.sesion); this.avisar("perfil");
      return perfil;
    },
    _entrar(r) {
      this.sesion = { token: r.token, perfil: r.perfil }; Store.set("sesion", this.sesion); Store.del("logo"); Store.del("recetas_hist");
      // si vuelve a entrar la misma persona (su sesión se cerró sola), lo anotado sin señal se conserva y se envía
      if (Store.get("duenio", null) !== r.perfil.id) { this.mis = { lotes: [], registros: [] }; this.pendientes = { lotes: [], registros: [] }; this.guardarLocal(); }
      Store.del("duenio");
    },
    async salir() {
      if (this.pendientes.lotes.length || this.pendientes.registros.length) await this.sincronizar();
      if (this.sesion) B.cerrarSesion(this.sesion.token);
      this.sesion = null; Store.del("sesion"); Store.del("logo"); Store.del("recetas_hist"); this.mis = { lotes: [], registros: [] }; this.pendientes = { lotes: [], registros: [] }; this.guardarLocal();
      this.avisar("sesion");
    },
    // productos de otras marcas: lista guardada en el teléfono + los que reportan los agricultores (se reintentan sin conexión)
    otros: Store.get("otros_productos", []),
    async actualizarOtros() {
      const pend = Store.get("otros_pend", []);
      for (const p of pend.slice()) { try { await B.reportarProducto(this.sesion && this.sesion.token, p); pend.splice(pend.indexOf(p), 1); } catch (e) { break; } }
      Store.set("otros_pend", pend);
      try { const l = await B.otrosProductos(); if (Array.isArray(l)) { this.otros = l; Store.set("otros_productos", l); } } catch (e) { /* sin conexión o aún no existe en la base */ }
    },
    // receta descargada o compartida: se envía a la base (para el admin); sin señal queda pendiente y se envía después
    // historial de recetas emitidas (técnico): las últimas 150 quedan en el teléfono; el resto se trae de la base
    recetasEmitidas() { return Store.get("recetas_hist", []); },
    async cargarRecetasEmitidas() {
      const loc = Store.get("recetas_hist", []); if (!this.sesion) return loc;
      await this.enviarBorradasRecetas(); let srv; try { srv = await B.misRecetas(this.sesion.token); } catch (e) { return loc; }
      if (!Array.isArray(srv)) return loc;
      const borr = new Set(Store.get("recetas_borrar", [])); srv = srv.filter((x) => !borr.has(x.uid));
      const ya = new Set(srv.map((x) => x.uid)), pend = Store.get("recetas_pend", []).map((x) => x.uid);
      const todas = srv.concat(loc.filter((x) => !ya.has(x.uid) && pend.includes(x.uid))).sort((a, b) => String(b.creado).localeCompare(String(a.creado)));
      Store.set("recetas_hist", todas.slice(0, 150)); return todas;
    },
    // seguimiento de recetas: "" enviada, "aplicada" o "resultado"; sin señal queda pendiente
    estadoReceta(uid) { return Store.get("recetas_estado", {})[uid] || ""; },
    solicitarVisita(p) { return B.solicitarVisita(this.sesion && this.sesion.token, p); },
    enviarSugerencia(p) { return B.enviarSugerencia(this.sesion && this.sesion.token, p); },
    solicitudesVisita() { return B.solicitudesVisita(this.sesion && this.sesion.token); },
    buscarTecnico(cedula) { return B.buscarTecnico(this.sesion && this.sesion.token, cedula); },
    async compartirAgricultor(cedula, lotes) { await this.sincronizar(); return B.compartirAgricultor(this.sesion && this.sesion.token, cedula, lotes); },
    misVisitas() { return B.misVisitas(this.sesion && this.sesion.token); },
    atenderVisita(id) { return B.atenderVisita(this.sesion && this.sesion.token, id); },
    marcarReceta(uid, estado) {
      const e = Store.get("recetas_estado", {}); e[uid] = estado; Store.set("recetas_estado", e);
      const pend = Store.get("recetas_estado_pend", {}); pend[uid] = estado; Store.set("recetas_estado_pend", pend);
      return this.cargarEstadosRecetas();
    },
    async cargarEstadosRecetas() {
      if (!this.sesion) return false;
      const antes = JSON.stringify(Store.get("recetas_estado", {}));
      try {
        const pend = Store.get("recetas_estado_pend", {});
        for (const [uid, est] of Object.entries(pend)) { await B.estadoReceta(this.sesion.token, uid, est); const p = Store.get("recetas_estado_pend", {}); if (p[uid] === est) { delete p[uid]; Store.set("recetas_estado_pend", p); } }
        const srv = await B.estadosRecetas(this.sesion.token);
        Store.set("recetas_estado", Object.assign({}, srv || {}, Store.get("recetas_estado_pend", {})));
      } catch (e) { return false; }
      return antes !== JSON.stringify(Store.get("recetas_estado", {}));
    },
    registrarReceta(p) {
      if (p.datos && p.uid) { const h = Store.get("recetas_hist", []).filter((x) => x.uid !== p.uid);
        h.unshift({ uid: p.uid, creado: p.creado, cultivo: p.cultivo, origen: p.origen, productos: p.productos, datos: p.datos, lote_id: p.lote_id || null, agricultor_receta: p.agricultor_receta || "" });
        Store.set("recetas_hist", h.slice(0, 150)); }
      const pend = Store.get("recetas_pend", []); pend.push(p); Store.set("recetas_pend", pend);
      (async () => { const l = Store.get("recetas_pend", []);
        for (const x of l.slice()) { try { await B.registrarReceta(this.sesion && this.sesion.token, x); l.splice(l.indexOf(x), 1); Store.set("recetas_pend", l); } catch (e) { break; } } })();
    },
    // eliminar una receta del historial: se quita del teléfono al momento; en la base se oculta (el admin la sigue viendo)
    borrarReceta(uid) {
      Store.set("recetas_hist", Store.get("recetas_hist", []).filter((x) => x.uid !== uid));
      const pend = Store.get("recetas_pend", []), i = pend.findIndex((x) => x.uid === uid);
      if (i >= 0) { pend[i] = Object.assign({}, pend[i], { datos: null }); Store.set("recetas_pend", pend); } // aún no se envió: llega a la base solo como registro, sin historial
      const b = Store.get("recetas_borrar", []); if (!b.includes(uid)) { b.push(uid); Store.set("recetas_borrar", b); }
      return this.enviarBorradasRecetas();
    },
    async enviarBorradasRecetas() {
      if (!this.sesion) return; const b = Store.get("recetas_borrar", []);
      for (const u of b.slice()) { try { await B.borrarReceta(this.sesion.token, u); } catch (e) { break; } b.splice(b.indexOf(u), 1); Store.set("recetas_borrar", b); }
    },
    reportarProducto(p) {
      const pend = Store.get("otros_pend", []); pend.push(p); Store.set("otros_pend", pend);
      // el producto nuevo (fertilizante o agroquímico de otra marca) queda en la lista del teléfono de inmediato,
      // aunque todavía no se haya enviado a la base; al sincronizar, todos los usuarios lo encuentran
      const ya = this.otros.find((x) => String(x.nombre).trim().toLowerCase() === String(p.nombre).trim().toLowerCase());
      if (!ya) { this.otros = this.otros.concat([Object.assign(p.tipo === "fertilizante" ? { categoria: "Fertilizante edáfico" } : { tipo: "agroquimico", estado: "pendiente" }, p)]); Store.set("otros_productos", this.otros); }
      else if (p.ingrediente_activo && !ya.ingrediente_activo) { Object.assign(ya, { ingrediente_activo: String(p.ingrediente_activo).toUpperCase(), grupo: ya.grupo || p.grupo || null }); Store.set("otros_productos", this.otros); }
      if (ya && p.contenido && !ya.contenido) { Object.assign(ya, { contenido: p.contenido, contenido_unidad: p.contenido_unidad, pvp: p.pvp }); Store.set("otros_productos", this.otros); }
      // fertilizante que ya estaba sin fórmula (o como agroquímico): se completa con la fórmula nueva para que aporte en la mezcla
      if (ya && p.tipo === "fertilizante" && (Number(p.n) || 0) + (Number(p.p2o5) || 0) + (Number(p.k2o) || 0) > 0 && !((Number(ya.n) || 0) + (Number(ya.p2o5) || 0) + (Number(ya.k2o) || 0) > 0)) {
        Object.assign(ya, { tipo: "fertilizante", categoria: "Fertilizante edáfico", n: p.n, p2o5: p.p2o5, k2o: p.k2o, otros_nutrientes: ya.otros_nutrientes || p.otros_nutrientes || null,
          empresa: ya.empresa || p.empresa || null, kg_saco: ya.kg_saco || p.kg_saco || 50, precio_saco: ya.precio_saco !== null && ya.precio_saco !== undefined && ya.precio_saco !== "" ? ya.precio_saco : p.precio_saco });
        Store.set("otros_productos", this.otros); }
      return this.actualizarOtros();
    },
    async solicitarRol(rol) {
      const perfil = await B.solicitarRol(this.sesion.token, rol);
      this.sesion.perfil = perfil; Store.set("sesion", this.sesion); this.avisar("perfil");
    },
    // logo institucional del técnico (para las recetas en PDF): se guarda en el teléfono y en la base; sin señal queda pendiente
    logo() { const l = Store.get("logo", null); return l && l.data ? l.data : null; },
    logoPendiente() { const l = Store.get("logo", null); return !!(l && l.pend); },
    async guardarLogo(data) {
      Store.set("logo", { data: data || null, fecha: null, pend: true }); this.avisar("logo");
      return this.actualizarLogo();
    },
    async actualizarLogo() {
      if (!this.sesion) return;
      const l = Store.get("logo", null);
      try {
        if (l && l.pend) {
          const perfil = await B.guardarLogo(this.sesion.token, l.data || null);
          Store.set("logo", { data: l.data || null, fecha: (perfil && perfil.logo_fecha) || null, pend: false });
          if (perfil && perfil.id) { this.sesion.perfil = Object.assign({}, this.sesion.perfil, perfil); Store.set("sesion", this.sesion); }
          return true;
        }
        const f = this.sesion.perfil && this.sesion.perfil.logo_fecha;
        if (f && (!l || l.fecha !== f)) { const data = await B.miLogo(this.sesion.token); Store.set("logo", { data: data || null, fecha: f, pend: false }); this.avisar("logo"); }
        else if (!f && l && l.fecha) Store.del("logo"); // lo quitaron en otro teléfono
        return true;
      } catch (e) { return false; } // sin señal o la base aún no tiene el logo: queda en el teléfono
    },
    async actualizarPerfil(p) {
      const perfil = await B.actualizarPerfil(this.sesion.token, p);
      this.sesion.perfil = perfil; Store.set("sesion", this.sesion); this.avisar("perfil");
    },

    guardarLote(l) {
      const lote = Object.assign({ id: uuid(), borrado: false }, l);
      const i = this.mis.lotes.findIndex((x) => x.id === lote.id);
      if (i < 0) this.mis.lotes.push(lote); else this.mis.lotes[i] = lote;
      if (!this.pendientes.lotes.includes(lote.id)) this.pendientes.lotes.push(lote.id);
      this.guardarLocal(); this.avisar("datos"); this.sincronizar();
      return lote;
    },
    guardarRegistros(lista) {
      lista.forEach((r) => {
        const reg = Object.assign({ id: uuid(), borrado: false, creado: new Date().toISOString() }, r);
        const i = this.mis.registros.findIndex((x) => x.id === reg.id);
        if (i < 0) this.mis.registros.push(reg); else this.mis.registros[i] = reg;
        if (!this.pendientes.registros.includes(reg.id)) this.pendientes.registros.push(reg.id);
      });
      this.mis.registros.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
      this.guardarLocal(); this.avisar("datos"); this.sincronizar();
    },
    borrarRegistro(id) {
      const r = this.mis.registros.find((x) => x.id === id); if (!r) return;
      r.borrado = true; if (!this.pendientes.registros.includes(id)) this.pendientes.registros.push(id);
      this.guardarLocal(); this.avisar("datos"); this.sincronizar();
    },
    borrarLote(id) {
      const l = this.mis.lotes.find((x) => x.id === id); if (!l) return;
      l.borrado = true; if (!this.pendientes.lotes.includes(id)) this.pendientes.lotes.push(id);
      this.guardarLocal(); this.avisar("datos"); this.sincronizar();
    },
    lotes() { return this.mis.lotes.filter((l) => !l.borrado); },
    // las visitas de campo del técnico van aparte: no son actividades del lote ni suman a sus costos
    // los registros de un lote eliminado no se muestran ni suman en cuentas, alertas o recordatorios
    registros() { const ids = new Set(this.lotes().map((l) => l.id)); return this.mis.registros.filter((r) => !r.borrado && r.actividad !== "Visita de campo" && (!r.lote_id || ids.has(r.lote_id))); },
    visitas() { return this.mis.registros.filter((r) => !r.borrado && r.actividad === "Visita de campo"); },
    hayPendientes() { return this.pendientes.lotes.length + this.pendientes.registros.length; },

    async sincronizar() {
      if (!this.sesion || this.sincronizando) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      this.sincronizando = true;
      let repetir = false;
      try {
        const lotes = this.mis.lotes.filter((l) => this.pendientes.lotes.includes(l.id));
        const regs = this.mis.registros.filter((r) => this.pendientes.registros.includes(r.id));
        // foto de lo que se envía: si algo se corrige mientras viaja, sigue pendiente y se vuelve a enviar
        const foto = (lista) => new Map(lista.map((x) => [x.id, JSON.stringify(x)]));
        const enviados = { l: foto(lotes), r: foto(regs) };
        const res = await B.sincronizar(this.sesion.token, lotes, regs);
        const sigue = (env, lista) => (id) => !env.has(id) || lista.some((x) => x.id === id && JSON.stringify(x) !== env.get(id));
        this.pendientes.lotes = this.pendientes.lotes.filter(sigue(enviados.l, this.mis.lotes));
        this.pendientes.registros = this.pendientes.registros.filter(sigue(enviados.r, this.mis.registros));
        repetir = this.hayPendientes() > 0;
        // mantener lo que se creó mientras se sincronizaba
        const quedanL = this.mis.lotes.filter((l) => this.pendientes.lotes.includes(l.id));
        const quedanR = this.mis.registros.filter((r) => this.pendientes.registros.includes(r.id));
        const merge = (srv, loc) => srv.filter((s) => !loc.some((l) => l.id === s.id)).concat(loc);
        // datos del agricultor del lote (técnicos): si la base aún no los guarda, se conservan los del teléfono
        const antes = new Map(this.mis.lotes.map((l) => [l.id, l])), AGR = ["agricultor_nombre", "agricultor_cedula", "agricultor_telefono"];
        const srvL = (res.lotes || []).map((s) => { const a = antes.get(s.id); if (!a || AGR.every((k) => k in s)) return s;
          const o = Object.assign({}, s); AGR.forEach((k) => { if (!(k in o) && a[k]) o[k] = a[k]; }); return o; });
        this.mis = { lotes: merge(srvL, quedanL), registros: merge(res.registros || [], quedanR) };
        this.mis.registros.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
        if (res.perfil) { this.sesion.perfil = res.perfil; Store.set("sesion", this.sesion); }
        this.ultimaSync = new Date().toISOString(); Store.set("ultima_sync", this.ultimaSync);
        this.guardarLocal(); this.avisar("datos"); this.actualizarLogo();
      } catch (e) {
        if (e.codigo === "sesion_invalida") { Store.set("duenio", this.sesion && this.sesion.perfil && this.sesion.perfil.id); this.sesion = null; Store.del("sesion"); this.avisar("sesion"); }
      } finally { this.sincronizando = false; }
      if (repetir) await this.sincronizar();
    },
  };

  // ------------------------------------------------------------------ Administración
  const TABLAS = ["cultivos", "etapas", "productos", "problemas", "recomendaciones", "plan_sanitario", "plan_fertilizacion", "compatibilidad"];
  const borradorDemo = async () => {
    let b = Store.get("demo_borrador", null);
    if (!b) { b = await catalogoInicial(); Store.set("demo_borrador", b); }
    return b;
  };
  const AdminSupa = {
    async sesion() { const { data, error: e0 } = await cliente().auth.getSession(); if (!data.session) { if (e0) throw error(e0); return null; } const { data: ad, error: e1 } = await cliente().from("admins").select("user_id").eq("user_id", data.session.user.id); if (e1) throw error(e1); return ad && ad.length ? data.session.user : "no_admin"; },
    async entrar(correo, clave) { const { error: e } = await cliente().auth.signInWithPassword({ email: correo, password: clave }); if (e) throw new Error("Correo o contraseña incorrectos."); return this.sesion(); },
    async salir() { await cliente().auth.signOut(); },
    async listar(t) {
      const orden = t === "ajustes" ? "clave" : "id";
      let todo = [], desde = 0;
      for (;;) { const { data, error: e } = await cliente().from(t).select("*").order(orden).range(desde, desde + 999); if (e) throw error(e); todo = todo.concat(data); if (data.length < 1000) break; desde += 1000; }
      return todo;
    },
    async guardar(t, fila) {
      const q = fila.id !== undefined && fila.id !== null && fila.id !== "" ? cliente().from(t).upsert(fila).select() : cliente().from(t).insert(Object.fromEntries(Object.entries(fila).filter(([k]) => k !== "id"))).select();
      const { data, error: e } = await q; if (e) throw error(e); return data[0];
    },
    async guardarAjuste(clave, valor) { const { error: e } = await cliente().from("ajustes").upsert({ clave, valor }); if (e) throw error(e); },
    async borrar(t, id) { const { error: e } = await cliente().from(t).delete().eq("id", id); if (e) throw error(e); },
    async publicar() { return rpc("publicar_catalogo", {}); },
    async versionPublicada() { return Supa.versionCatalogo(); },
    async actualizarAgricultor(id, cambios) { const { error: e } = await cliente().from("agricultores").update(cambios).eq("id", id); if (e) throw error(e); },
    async actualizarSolicitud(id, cambios) { const { error: e } = await cliente().from("solicitudes_visita").update(cambios).eq("id", id); if (e) throw error(e); },
    async actualizarFila(t, id, cambios) { const { error: e } = await cliente().from(t).update(cambios).eq("id", id); if (e) throw error(e); },
    async actualizarSugerencia(id, cambios) { const { error: e } = await cliente().from("sugerencias").update(cambios).eq("id", id); if (e) throw error(e); },
    // genera una clave temporal de 6 dígitos (vale 7 días); la persona debe cambiarla al ingresar
    async restablecerClave(id) { return rpc("admin_restablecer_clave", { p_agricultor: id }); },
    // fotos del manual: se guardan en la carpeta pública «fotos» de Supabase Storage
    async subirFoto(blob) {
      const ruta = `manual/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const { error: e } = await cliente().storage.from("fotos").upload(ruta, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
      if (e) throw new Error("No se pudo subir la foto: " + (e.message || e));
      return cliente().storage.from("fotos").getPublicUrl(ruta).data.publicUrl;
    },
  };
  const AdminDemo = {
    demo: true,
    // en la demostración la foto queda dentro del navegador (reducida para que quepa)
    async subirFoto(blob) { return new Promise((ok, mal) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => mal(new Error("No se pudo leer la foto.")); fr.readAsDataURL(blob); }); },
    async sesion() { return Store.get("demo_admin", null); },
    async entrar(correo) { const u = { email: correo || "admin@demo" }; Store.set("demo_admin", u); return u; },
    async salir() { Store.del("demo_admin"); },
    async listar(t) {
      if (["agricultores", "lotes", "registros"].includes(t)) return demoDB()[t];
      if (t === "recetas_log") return Store.get("demo_recetas", []);
      if (t === "solicitudes_visita") return Store.get("demo_visitas", []).map((x) => Object.assign({ agricultor_id: "demo" }, x));
      if (t === "sugerencias") return Store.get("demo_sugerencias", []);
      if (t === "otros_productos") return Store.get("demo_otros", []);
      if (t === "solicitudes_clave") return Store.get("demo_pedidos", []);
      if (t === "errores_app") return Store.get("demo_errores", []);
      const b = await borradorDemo();
      if (t === "ajustes") return Object.entries(b.ajustes || {}).map(([clave, valor]) => ({ clave, valor }));
      return b[t] || [];
    },
    async guardar(t, fila) {
      if (t === "otros_productos") { const l = Store.get("demo_otros", []), i = l.findIndex((x) => String(x.id) === String(fila.id)); if (i < 0) { fila.id = l.length + 1; l.push(fila); } else l[i] = Object.assign({}, l[i], fila); Store.set("demo_otros", l); return fila; }
      const b = await borradorDemo(); b[t] = b[t] || [];
      if (fila.id === undefined || fila.id === null || fila.id === "") fila.id = t === "cultivos" ? String(fila.nombre || "cultivo").toLowerCase().replace(/[^a-z0-9]+/g, "-") : b[t].reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
      const i = b[t].findIndex((x) => String(x.id) === String(fila.id));
      if (i < 0) b[t].push(fila); else b[t][i] = Object.assign({}, b[t][i], fila);
      Store.set("demo_borrador", b); return fila;
    },
    async guardarAjuste(clave, valor) { const b = await borradorDemo(); b.ajustes = b.ajustes || {}; b.ajustes[clave] = valor; Store.set("demo_borrador", b); },
    async borrar(t, id) {
      const b = await borradorDemo(); b[t] = (b[t] || []).filter((x) => String(x.id) !== String(id));
      const refs = { productos: [["recomendaciones", "producto_id"], ["plan_sanitario", "producto_id"], ["plan_fertilizacion", "producto_id"], ["compatibilidad", "producto_a"], ["compatibilidad", "producto_b"]],
        problemas: [["recomendaciones", "problema_id"]], etapas: [["plan_sanitario", "etapa_id"], ["plan_fertilizacion", "etapa_id"]],
        cultivos: [["etapas", "cultivo_id"], ["problemas", "cultivo_id"], ["plan_fertilizacion", "cultivo_id"]] }[t] || [];
      refs.forEach(([tt, c]) => { b[tt] = (b[tt] || []).filter((x) => String(x[c]) !== String(id)); });
      Store.set("demo_borrador", b);
    },
    async publicar() {
      const b = await borradorDemo(), prev = Store.get("demo_publicado", null);
      const v = (prev ? prev.version : 1) + 1;
      const pub = JSON.parse(JSON.stringify(b)); pub.version = v; pub.publicado = new Date().toISOString();
      pub.productos = pub.productos.filter((p) => p.activo !== false); pub.cultivos = pub.cultivos.filter((c) => c.activo !== false);
      Store.set("demo_publicado", pub); return v;
    },
    async versionPublicada() { return Demo.versionCatalogo(); },
    async actualizarSolicitud(id, cambios) { Store.set("demo_visitas", Store.get("demo_visitas", []).map((x) => x.id === id ? Object.assign(x, cambios) : x)); },
    async actualizarFila(t, id, cambios) { const k = t === "errores_app" ? "demo_errores" : "demo_pedidos"; Store.set(k, Store.get(k, []).map((x) => String(x.id) === String(id) ? Object.assign(x, cambios) : x)); },
    async actualizarSugerencia(id, cambios) { Store.set("demo_sugerencias", Store.get("demo_sugerencias", []).map((x) => x.id === id ? Object.assign(x, cambios) : x)); },
    async actualizarAgricultor(id, cambios) { const db = demoDB(); const a = db.agricultores.find((x) => x.id === id); if (a) Object.assign(a, cambios); demoSave(db); },
    async restablecerClave(id) { const db = demoDB(), a = db.agricultores.find((x) => x.id === id); if (!a) throw new Error("No encontramos esa cuenta."); const t = String(Math.floor(100000 + Math.random() * 900000)); a.clave_demo = t; a.clave_temporal = true; demoSave(db); return t; },
  };

  window.Datos = Datos;
  window.Admin = MODO_DEMO ? AdminDemo : AdminSupa;
  window.Admin.modoDemo = MODO_DEMO;
  window.Admin.TABLAS = TABLAS;
})();
