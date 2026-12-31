/* CampoGuía · app del agricultor */
(function () {
  const L = window.Logic, D = window.Datos, S = D.store;
  const NOMBRE = (window.AGRODOSIS_CONFIG || {}).APP_NOMBRE || "CampoGuía";
  document.title = NOMBRE;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const h = (s) => String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hoy = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const fechaCorta = (iso) => { if (!iso) return ""; const d = new Date(iso + "T12:00:00"); return d.toLocaleDateString("es-EC", { day: "numeric", month: "short" }); };
  const dinero = (v) => (v === null || v === undefined || isNaN(v) ? "—" : "$" + Number(v).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

  // ------------------------------------------------------------ estado de interfaz
  const ui = Object.assign({ cultivo: null, etapa: {}, tipo: "plaga", vol: "bomba", fertTipo: "suelo", calc: {}, ph: "" }, S.get("ui", {}));
  const guardarUI = () => S.set("ui", ui);
  // al abrir la app (o volver a ella después de 1 hora sin usarla) la calculadora, las mezclas de fertilizantes y la receta empiezan vacías
  const PAUSA_LIMPIA = 60 * 60 * 1000;
  let abrirLimpio = false;
  try { const ult = Number(S.get("ultima_actividad", 0)) || 0;
    if (!sessionStorage.getItem("cg_abierta") || (ult && Date.now() - ult > PAUSA_LIMPIA)) abrirLimpio = true;
    sessionStorage.setItem("cg_abierta", "1"); } catch (er) { abrirLimpio = true; }
  let prefill = null; // datos para el formulario de registro

  // ------------------------------------------------------------ catálogo
  let I = null;
  function indexar() {
    const c = D.catalogo || {};
    // clasificación práctica de hongos (manchas foliares, oídios o polvos…) sobre los problemas ya guardados
    (c.problemas || []).forEach((p) => { const k = L.clasePractica(p);
      if (k && k !== p.clasificacion) { p.clasificacion = k; if (p.como_actua) p.como_actua = p.como_actua.replace(/es un Ascomiceto/, k === "Deuteromiceto" ? "se maneja como mancha foliar (Deuteromiceto) y" : "es un Ascomiceto").replace(/es un Basidiomiceto/, k === "Ascomiceto" ? "en campo se maneja como oídio o polvo y" : "es un Basidiomiceto"); } });
    // reglas de fertilización editadas por el admin (si no hay, quedan las de la app)
    try { const cfg = aj("reglas_fert", null); if (cfg) L.configurarReglas(typeof cfg === "string" ? JSON.parse(cfg) : cfg); } catch (er) { /* reglas mal formadas: se usan las de la app */ }
    const by = (arr, k) => { const m = {}; (arr || []).forEach((x) => { (m[x[k]] = m[x[k]] || []).push(x); }); return m; };
    I = {
      c, prod: Object.fromEntries((c.productos || []).map((p) => [String(p.id), p])),
      etapas: by((c.etapas || []).filter((e) => e.uso !== "lote").sort((a, b) => a.orden - b.orden), "cultivo_id"),
      etapasLote: by((c.etapas || []).filter((e) => e.uso === "lote").sort((a, b) => a.orden - b.orden), "cultivo_id"),
      problemas: by((c.problemas || []).slice().sort((a, b) => a.orden - b.orden), "cultivo_id"),
      recs: by((c.recomendaciones || []).slice().sort((a, b) => a.prioridad - b.prioridad), "problema_id"),
      plan: by((c.plan_sanitario || []).slice().sort((a, b) => a.orden - b.orden), "etapa_id"),
      fert: by((c.plan_fertilizacion || []).slice().sort((a, b) => a.orden - b.orden), "etapa_id"),
      req: {},
    };
    // Fusarium: se quitan de las sugerencias del manual los productos con triazol
    (c.problemas || []).filter((p) => p.tipo === "enfermedad" && L.esFusarium(p.nombre)).forEach((p) => {
      if (I.recs[p.id]) I.recs[p.id] = I.recs[p.id].filter((r) => !L.esTriazol(I.prod[String(r.producto_id)])); });
    // problemas nutricionales: primero foliares (y bioestimulantes o enmiendas), luego edáficos con prioridad a Soli y Solei
    const nutri = new Set((c.problemas || []).filter((x) => x.tipo === "nutricion").map((x) => String(x.id)));
    const rangoNut = (r) => { const p = I.prod[String(r.producto_id)] || {}; if (!/ed[aá]fico/i.test(p.categoria || "")) return 0; return SOLI_FERT.test(p.nombre || "") ? 1 : 2; };
    Object.keys(I.recs).forEach((k) => { if (nutri.has(String(k))) I.recs[k] = I.recs[k].map((r, i) => [r, i]).sort((a, b) => rangoNut(a[0]) - rangoNut(b[0]) || a[1] - b[1]).map((x) => x[0]); });
    // por etapa: la app calcula cuántos kg de fertilizante van en cada aplicación según lo que pide la etapa del
    // requerimiento del cultivo, y arma la mezcla con las reglas del asesor (elemento mayor y N:K), priorizando los Soli
    I.fertBase = {};
    (c.etapas || []).forEach((e) => {
      if (e.uso === "sanitario" || e.uso === "lote") return;
      const cul = (c.cultivos || []).find((x) => x.id === e.cultivo_id); if (!cul) return;
      I.fertBase[e.id] = I.fert[e.id] || [];
      const calc = calcularEtapa(e, cul, requiereEtapaBase(e, cul, "asesor", reqNivel(cul, nivelDefecto(cul), null), null), c); if (!calc) return;
      I.fert[e.id] = armarItemsEtapa(e, I.fertBase[e.id], calc, c);
      I.req[e.id] = Object.assign({}, calc, { apps: appsEtapa(e, "asesor"), cul, etapa: e.nombre });
    });
    I.baseKey = {}; (c.cultivos || []).forEach((cul) => { I.baseKey[cul.id] = JSON.stringify([reqNivel(cul, nivelDefecto(cul), null), null, "asesor"]); });
  }
  // requerimiento del cultivo según el análisis de suelo (bajo, medio, alto). Por planta (pitahaya, g/planta) × plantas por ha,
  // o por ha. Sin datos del nivel se usa el requerimiento general del cultivo.
  const NIVELES = [["bajo", "Bajo"], ["medio", "Medio"], ["alto", "Alto"]];
  const nivelDefecto = (cul) => (cul && NIVELES.some(([k]) => k === cul.nivel_suelo) ? cul.nivel_suelo : "medio");
  const numN = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const porPlanta = (cul) => cul && cul.req_unidad === "planta";
  const phaDe = (cul, pha) => (pha > 0 ? pha : Number(cul.pha_ref) || 1000);
  function reqNivel(cul, nivel, pha) {
    const v = (e) => numN(cul["req_" + nivel + "_" + e]), hay = ["n", "p2o5", "k2o"].some((e) => v(e) !== null);
    if (!hay) return { n: Number(cul.req_n) || 0, p: Number(cul.req_p2o5) || 0, k: Number(cul.req_k2o) || 0, s: numN(cul.req_s) || 0 };
    const f = porPlanta(cul) ? phaDe(cul, pha) / 1000 : 1, r = (x) => Math.round(x * 10) / 10;
    return { n: r((v("n") || 0) * f), p: r((v("p2o5") || 0) * f), k: r((v("k2o") || 0) * f), s: r((v("s") || 0) * f) };
  }
  const tieneReq = (cul) => { const r = reqNivel(cul, nivelDefecto(cul), null); return !!(r.n || r.p || r.k); };
  // fertilizaciones y reparto de una etapa: «asesor» (criterio agronómico) o «lit» (curvas de absorción)
  function appsEtapa(e, modo, sm) { if (sm && sm[e.id] !== undefined) return sm[e.id];
    return modo === "lit" && e.apps_lit !== null && e.apps_lit !== undefined ? Number(e.apps_lit) || 0 : Number(e.aplicaciones) || 0; }
  const tieneLit = (e) => [e.pct_lit_n, e.pct_lit_p2o5, e.pct_lit_k2o].some((v) => v !== null && v !== undefined);
  function pctEtapa(e, modo) { return modo === "lit" && tieneLit(e) ? { n: Number(e.pct_lit_n) || 0, p: Number(e.pct_lit_p2o5) || 0, k: Number(e.pct_lit_k2o) || 0 } : { n: Number(e.pct_n) || 0, p: Number(e.pct_p2o5) || 0, k: Number(e.pct_k2o) || 0 }; }
  // reparto propio del azufre por etapa (% del requerimiento del ciclo); el resto de cultivos lo divide por igual
  const S_PCT_CULTIVO = { maiz: [[/siembra|emergencia/, 20], [/vegetativ|crecimiento/, 50], [/prefloraci/, 30]] };
  function requiereEtapaBase(e, cul, modo, R, sm) {
    const apps = appsEtapa(e, modo, sm), pc = pctEtapa(e, modo); R = R || reqNivel(cul, nivelDefecto(cul), null);
    // azufre: requerimiento del año o ciclo dividido por igual entre todas las fertilizaciones al suelo (se recalcula si el
    // técnico cambia las fertilizaciones). Maíz tiene su propio reparto por etapa (S_PCT_CULTIVO).
    const totApps = R.s ? (((I && I.c) || D.catalogo || {}).etapas || []).filter((x) => x.cultivo_id === e.cultivo_id && x.uso !== "sanitario" && x.uso !== "lote").reduce((t, x) => t + appsEtapa(x, modo, sm), 0) : 0;
    const sPorApp = R.s && totApps ? R.s / totApps : 0;
    const pS = (S_PCT_CULTIVO[e.cultivo_id] || []).find(([re]) => re.test(normF(e.nombre)));
    const s = pS ? (R.s && apps > 0 ? R.s * pS[1] / 100 / apps : 0) : apps > 0 ? sPorApp : 0;
    if (apps > 0 && (pc.n || pc.p || pc.k)) return L.repartoGuia(L.reglaDeEtapa(e.nombre, e.cultivo_id), { n: R.n * pc.n / 100 / apps, p: R.p * pc.p / 100 / apps, k: R.k * pc.k / 100 / apps, s }); // perennes: la suma sale del plan y el reparto de la relación N:K
    // etapa con requerimiento fijo (ej. siembra de pitahaya): lleva el azufre de una aplicación normal, sin entrar en la división
    if (Number(e.req_n) || Number(e.req_p2o5) || Number(e.req_k2o)) return { n: Number(e.req_n) || 0, p: Number(e.req_p2o5) || 0, k: Number(e.req_k2o) || 0, s: pS ? 0 : sPorApp };
    return null;
  }
  // fertilizantes que usan los cálculos de mezclas (base de datos intacta): línea Soli (no Solei EQ), fuentes simples (urea, muriato, 18-46-0, 10-30-10, 15-15-15, 8-20-20…), calcios y magnesios
  const SOLI_FERT = /^soli /i;
  const FUENTE_SIMPLE = /^(urea\b|muriato|nitrato de amonio|sulfato de amonio|nitrato de potasio|sulfato de potasio|potassium plus|nitrato de calcio|sulfato de magnesio|tigsamag|granumax|azufertil|\d+(?:,\d+)?-\d+(?:,\d+)?-\d+(?:,\d+)?\s+quimasa)/i;
  const FERT_CALCULO = (nombre) => SOLI_FERT.test(nombre || "") || FUENTE_SIMPLE.test(nombre || "");
  let _cand = null, _candDe = null;
  function candidatosFert(c) { if (_candDe === c) return _cand; _candDe = c;
    // Soli (prioridad), Solei y fertilizantes simples para mezclas físicas (lista corta para que el cálculo sea rápido en el teléfono)
    _cand = (c.productos || []).filter((p) => p.activo !== false && /ed[aá]fico/i.test(p.categoria || "") && L.npkDe(p) && FERT_CALCULO(p.nombre)).map((p) => ({ id: p.id, npk: L.npkDe(p), soli: SOLI_FERT.test(p.nombre) }));
    return _cand; }
  // kg por aplicación: los que hacen que la mezcla aporte lo que pide la etapa (suma N + P₂O₅ + K₂O), en partes de 25 kg;
  // sin requerimiento, los kg por aplicación del cultivo. En etapas críticas se agregan 25 kg de sulfato de magnesio.
  function calcularEtapa(e, cul, R, c) {
    const regla = L.reglaDeEtapa(e.nombre, e.cultivo_id); if (!regla) return null;
    const crit = L.etapaCritica(regla), cand = candidatosFert(c || I.c); let masa;
    if (R && R.n + R.p + R.k > 0) { const ref = L.mezclaPorRegla(regla, 100, cand); if (!ref) return null; const sA = ref.aporte.n + ref.aporte.p + ref.aporte.k;
      masa = Math.min(500, Math.max(50, Math.round(100 * (R.n + R.p + R.k) / Math.max(sA, 1e-6) / 25) * 25)); }
    else { const m0 = Number(cul.kg_aplicacion) || 0; if (!m0) return null; masa = crit ? m0 - L.mgKg() : m0; }
    let r = L.mezclaPorRegla(regla, masa, cand, R && R.n + R.p + R.k > 0 ? R : null); if (!r) return null;
    // sin requerimiento de la etapa: si con esos kg no se cumplen las reglas (N:K y, si la hay, P:K), se prueba con 25 kg más (hasta +100)
    const cumple = (x) => { const a = x.aporte, pk = a.k > 0 ? a.p / a.k : 99; return x.ratio >= regla.min - 1e-6 && x.ratio <= regla.max + 1e-6 && (!regla.pkMin || (pk >= regla.pkMin - 1e-6 && pk <= regla.pkMax + 1e-6)) && (!regla.pnMin || (a.n > 0 ? a.p / a.n : 99) >= regla.pnMin - 1e-6); };
    if (!(R && R.n + R.p + R.k > 0)) for (let m = masa + 25; !cumple(r) && m <= masa + 100; m += 25) { const r2 = L.mezclaPorRegla(regla, m, cand); if (r2 && cumple(r2)) { r = r2; masa = m; } }
    // con requerimiento: regla de ± kg por elemento (luego N:K y costo); sin requerimiento: solo la regla del costo
    const conReq = R && R.n + R.p + R.k > 0;
    if (conReq && L.tolKg() > 0) { const aj2 = ajustarMezcla(regla, r, crit ? L.mgKg() : 0, R, c || I.c); if (aj2) { r = aj2.mezcla; masa = r.items.reduce((t, x) => t + x.kgHa, 0);
      return { regla, masa, mg: crit ? L.mgKg() : 0, aporte: r.aporte, ratio: r.ratio, items: r.items, requiere: R, costo: aj2.info.costo, ajuste: aj2.info }; } }
    const ajuste = ajustarCosto(regla, masa, r, crit ? L.mgKg() : 0, conReq ? R : null, c || I.c); if (ajuste) r = ajuste.mezcla;
    return { regla, masa, mg: crit ? L.mgKg() : 0, aporte: r.aporte, ratio: r.ratio, items: r.items, requiere: R || null, costo: ajuste ? ajuste.info : null };
  }
  // ---- regla del costo: si el promedio por saco (50 kg) de la mezcla al suelo, contando el sulfato de magnesio, pasa el tope
  // (ajuste en el panel, $50 por defecto), se rearma con los mismos kg usando todos los fertilizantes edáficos con precio
  // (Ecuaquímica y otras marcas), siempre con al menos 1 saco de Soli y con la regla de la etapa con una holgura (10 %)
  const precioKgFert = (p) => { if (!p) return null; const pr = precioSacoDe(p), kg = L.kgSacoDe(p); return pr !== null && pr > 0 && kg > 0 ? pr / kg : null; };
  let _candCosto = null, _candCostoDe = null;
  function candidatosCosto(c) { const k = (D.otros || []).length; if (_candCostoDe === c && _candCosto && _candCosto.k === k) return _candCosto.l; _candCostoDe = c;
    const l = (c.productos || []).filter((p) => p.activo !== false && /ed[aá]fico/i.test(p.categoria || "") && FERT_CALCULO(p.nombre)).concat(fertOtros())
      .map((p) => ({ id: p.id, npk: L.npkDe(p), s: L.azufreDe(p), soli: SOLI_FERT.test(p.nombre || ""), precioKg: precioKgFert(p) })).filter((x) => x.npk && x.precioKg > 0);
    _candCosto = { k, l }; return l; }
  // ---- regla de ajuste al requerimiento (± kg por elemento, editable en el panel; 15 kg por defecto). Si la mezcla calculada
  // se pasa o le falta más de eso en N, P₂O₅, K₂O o S, o no cumple N:K o el costo, se busca otra con 3 (o hasta 4) fertilizantes
  // de Ecuaquímica y otras marcas. Prioridad: ± kg, luego N:K (con holgura), luego costo; siempre al menos 1 saco de Soli.
  function ajustarMezcla(regla, r, mgKg, R, c) {
    if (!r || !r.items || !r.items.length) return null;
    const cat = c || I.c, pool = candidatosCosto(cat), tol = L.tolKg(), tope = L.costoTope();
    const pid = (id) => (String(id).startsWith("f:") ? fertOtros().find((x) => x.id === id) : (cat.productos || []).find((p) => String(p.id) === String(id)));
    const deId = (id) => pool.find((x) => String(x.id) === String(id)) || (() => { const p = pid(id); return p ? { id, npk: L.npkDe(p) || { n: 0, p: 0, k: 0 }, s: L.azufreDe(p), soli: /^soli /i.test(p.nombre || ""), precioKg: precioKgFert(p) } : null; })();
    const kies = mgKg ? (cat.productos || []).find((p) => p.activo !== false && /sulfato de magnesio/i.test(p.nombre)) : null;
    const extra = kies ? { s: mgKg * L.azufreDe(kies) / 100, kg: mgKg, costo: precioKgFert(kies) ? mgKg * precioKgFert(kies) : 0 } : {};
    const o = { tol, margen: L.costoMargen(), tope, extra, kgMin: 50, kgMax: 500, maxProductos: 4 };
    const g0 = r.items.map((x) => deId(x.id)); if (g0.some((x) => !x)) return null;
    const orig = L.armarMezcla(g0, r.items.map((x) => x.kgHa / 25), extra), k0 = L.claveMezcla(orig, regla, R, o);
    let fin = orig, kf = k0;
    if (!(k0.exc < 1e-6 && k0.nk < 1e-9 && k0.okCosto)) { const n = L.mezclaAjustada(regla, R, pool, o); if (n && L.compararClave(n.clave, k0) < 0) { fin = n; kf = n.clave; } }
    const fuera = ["n", "p", "k", "s"].filter((e) => Math.abs(kf.d[e]) > tol + 1e-6).map((e) => ({ e, d: kf.d[e] }));
    const costo = tope > 0 && orig.prom !== null ? { tope, antes: orig.prom, despues: fin.prom, excede: !kf.okCosto, cambio: fin !== orig && orig.prom > tope + 1e-6 && fin.prom !== null && fin.prom <= tope + 1e-6 } : null;
    return { mezcla: { aporte: fin.aporte, ratio: fin.ratio, items: fin.items }, info: { tol, cambio: fin !== orig, fuera, nkFuera: kf.nk > 1e-9, costo } };
  }
  function ajustarCosto(regla, masa, r, mgKg, req, c) {
    const tope = L.costoTope(); if (!(tope > 0) || !r || !r.items || !r.items.length) return null;
    const cat = c || I.c, pid = (id) => (String(id).startsWith("f:") ? fertOtros().find((x) => x.id === id) : (cat.productos || []).find((p) => String(p.id) === String(id)));
    const kies = mgKg ? (cat.productos || []).find((p) => p.activo !== false && /sulfato de magnesio/i.test(p.nombre)) : null, cMg = kies && precioKgFert(kies) ? mgKg * precioKgFert(kies) : 0;
    const antes = L.promedioSaco(r.items, (id) => precioKgFert(pid(id)), mgKg, cMg);
    if (!antes || antes.prom <= tope + 1e-6) return null;
    const nueva = L.mezclaPorRegla(regla, masa, candidatosCosto(cat), req, { costo: { tope, margen: L.costoMargen(), extraKg: mgKg, extraCosto: cMg } });
    if (!nueva || nueva.prom >= antes.prom - 1e-6) return { mezcla: r, info: { tope, antes: antes.prom, despues: antes.prom, excede: true, cambio: false } };
    return { mezcla: nueva, info: { tope, antes: antes.prom, despues: nueva.prom, excede: !!nueva.excede, cambio: true } };
  }
  function armarItemsEtapa(e, lista, calc, c) {
    const cat = c || I.c, prod = (id) => (String(id).startsWith("f:") ? fertOtros().find((x) => x.id === id) : (cat.productos || []).find((p) => String(p.id) === String(id)));
    const kieserite = (cat.productos || []).find((p) => p.activo !== false && /sulfato de magnesio/i.test(p.nombre));
    const esNPK = (x) => x.tipo === "suelo" && prod(x.producto_id) && L.npkDe(prod(x.producto_id));
    const esMg = (x) => x.tipo === "suelo" && kieserite && String(x.producto_id) === String(kieserite.id);
    const nuevo = (pid, kg, nota) => ({ id: "auto-" + e.id + "-" + pid, cultivo_id: e.cultivo_id, etapa_id: e.id, tipo: "suelo", producto_id: pid, nota, orden: -1, dosis_kg_ha: kg, dosis_g_planta: null, calculada: true });
    const elegidos = calc.items.map((it) => { const x = lista.find((y) => esNPK(y) && String(y.producto_id) === String(it.id));
      return x ? Object.assign({}, x, { dosis_kg_ha: it.kgHa, dosis_g_planta: null, calculada: true }) : nuevo(it.id, it.kgHa, "Elegido para cumplir la regla de la etapa."); });
    if (calc.mg && kieserite) { const x = lista.find(esMg); elegidos.push(x ? Object.assign({}, x, { dosis_kg_ha: 25, dosis_g_planta: null, calculada: true }) : nuevo(kieserite.id, 25, "Magnesio y azufre: etapa crítica.")); }
    return elegidos.concat(lista.filter((x) => !esNPK(x) && !esMg(x))).sort((x, y) => (x.tipo === "suelo" ? 0 : 1) - (y.tipo === "suelo" ? 0 : 1) || (x.orden || 0) - (y.orden || 0));
  }
  const txtRatio = (r) => (!isFinite(r) ? "Sin K" : r <= 0 ? "Sin N" : r >= 1 ? L.fmt(r, 1) + " : 1" : "1 : " + L.fmt(1 / r, 1));
  // «3,7 : 2 : 1» (relativo al potasio)
  const txtNPK = (a) => (a.k > 0 ? [a.n / a.k, a.p / a.k].map((v) => L.fmt(v, 1)).join(" : ") + " : 1" : L.fmt(a.n, 1) + " : " + L.fmt(a.p, 1) + " : 0");
  const fracTxt = (n) => { const e = Math.floor(n + 1e-9), f = n - e, fr = f > 0.83 ? "" : f > 0.6 ? "¾" : f > 0.4 ? "½" : f > 0.1 ? "¼" : ""; return (f > 0.83 ? String(e + 1) : (e ? String(e) : "") + fr) || "0"; };
  const sacosN = (n, kgS) => fracTxt(n) + " " + (n > 1 ? "sacos" : "saco") + (kgS && kgS !== 50 ? " de " + L.fmt(kgS) + " kg" : "");
  const sacosTxt = (kg) => sacosN(kg / 50) + " de 50 kg";
  // receta: sacos que se aplican; los kilos solo cuando es menos de un saco
  const sacosRec = (kg, kgS) => sacosN(kg / kgS, kgS) + (kg < kgS - 1e-6 ? ` (${L.fmt(kg)} kg)` : "");
  const casillaCostos = () => `<label style="display:flex;gap:10px;align-items:center;font-size:14px"><input type="checkbox" id="recCostos" ${ui.recCostos === "no" ? "" : "checked"} style="width:22px;height:22px;margin:0;accent-color:var(--verde)"> Incluir costos en la receta («Para comprar»)</label>`;
  const g10 = (g) => Math.max(10, Math.round(g / 10) * 10); // gramos por planta redondeados de 10 en 10
  const NOMBRE_EL = { n: "Nitrógeno (N)", p: "Fósforo (P₂O₅)", k: "Potasio (K₂O)" };
  // cuadro de la etapa: el agricultor ve la mezcla en sacos, gramos por planta, elemento más presente y N:K;
  // el técnico además compara lo que requiere la etapa con lo que aporta la mezcla
  const cajaReq = (eid, ha) => { const e = etapa(eid); if (!e || !I.req[eid]) return ""; const cul = cultivo(e.cultivo_id);
    return cajaEtapa(resumenSuelo(e, cul), Number(String(ha || "").replace(",", ".")) || 0, Number(String((ui.calc && ui.calc.pha) || "").replace(",", ".")) || 0, cul.id); };
  // requerimiento del cultivo y cuánto cubre el plan con sus fertilizaciones al año o al ciclo
  // propósito de la mezcla al suelo según el cultivo y la etapa con la que se calculó (observaciones de la receta)
  const PROPOSITO = [
    ["pitahaya", /recuperaci/, "Mezcla para recuperar plantas amarillas o débiles. El nitrógeno devuelve el color verde y reactiva el crecimiento de pencas; el fósforo, igual o mayor que el potasio, regenera raíces para que la planta vuelva a absorber nutrientes. Revise también el drenaje, el estado de las raíces y las plagas del suelo, que suelen ser la causa del amarillamiento."],
    ["pitahaya", /siembra|inicio/, "Mezcla de arranque, rica en fósforo. Estimula la formación de raíces nuevas para que la planta prenda rápido y se ancle al tutor; el nitrógeno y el potasio en partes iguales sostienen el primer crecimiento sin forzar la planta."],
    ["pitahaya", /desarrollo|pencas/, "Mezcla rica en nitrógeno. Impulsa la emisión y el engrosamiento de pencas nuevas, que son la estructura que sostendrá la producción: pencas gruesas y sanas acumulan las reservas que la planta usará en la floración."],
    ["pitahaya", /flor|cuaj|brotaci/, "Mezcla rica en fósforo, acompañada de potasio. Apoya la formación de botones florales, da energía a la floración y favorece el cuajado del fruto, ayudando a reducir el aborto de flores."],
    ["pitahaya", /engros|fruta|fruto/, "Mezcla rica en potasio. Favorece el llenado y el tamaño del fruto, el paso de azúcares a la pulpa (grados Brix), el color y la firmeza de la cáscara para una mejor poscosecha. El magnesio mantiene las pencas verdes y activas mientras cargan la fruta."],
    ["cacao", /vivero|establec|siembra|inicio/, "Mezcla de arranque, rica en fósforo. Desarrolla un sistema de raíces fuerte para que la planta se establezca bien en el campo y resista el trasplante."],
    ["cacao", /desarrollo|crecimiento/, "Mezcla rica en nitrógeno. Impulsa el crecimiento del tronco, las ramas y el follaje para formar una copa (estructura productiva) amplia y bien formada antes de entrar en producción."],
    ["cacao", /flor/, "Mezcla rica en fósforo. Favorece una floración abundante en los cojines florales y el cuajado de los frutos pequeños (pepinillos)."],
    ["cacao", /llenado|mazorca|engros/, "Mezcla rica en potasio. Favorece el llenado de la mazorca y de las almendras, el peso y la calidad del grano, y ayuda a reducir la marchitez de los pepinillos."],
    ["maiz", /siembra|emergencia/, "Mezcla de arranque, rica en fósforo. Desarrolla raíces y da vigor a la plántula para una emergencia pareja del lote."],
    ["maiz", /vegetativ|crecimiento|desarrollo/, "Mezcla rica en nitrógeno. Impulsa el crecimiento de hojas y tallo; en esta etapa la planta empieza a definir el tamaño potencial de la mazorca (número de hileras)."],
    ["maiz", /prefloraci/, "Mezcla rica en nitrógeno, con potasio. Es la etapa de mayor absorción: define el tamaño de la mazorca y el número de granos por hilera, y prepara la planta para una buena polinización."],
    ["maiz", /llenado|flor/, "Mezcla con nitrógeno y potasio parejos. Sostiene la polinización y el llenado del grano, mejora el peso de la mazorca y fortalece el tallo para evitar el acame."],
    ["malanga", /siembra|brotaci/, "Mezcla de arranque, rica en fósforo. Estimula las raíces y una brotación pareja de la semilla."],
    ["malanga", /foliar|desarrollo/, "Mezcla rica en nitrógeno. Desarrolla el área de hojas, que es la que produce el alimento que luego se guardará en los cormos."],
    ["malanga", /cormo|formaci/, "Mezcla rica en fósforo. Apoya el inicio y la formación de los cormos y cormelos, que definen el número de unidades a cosechar."],
    ["malanga", /engros|cosecha/, "Mezcla rica en potasio. Favorece el engrose de los cormos, la acumulación de almidón, el peso y la conservación después de la cosecha."],
  ];
  const PROP_GEN = { arranque: "Mezcla de arranque, rica en fósforo: estimula raíces y un buen establecimiento.", desarrollo: "Mezcla rica en nitrógeno: impulsa el crecimiento de hojas, tallos y ramas.",
    floracion: "Mezcla rica en fósforo: apoya la floración y el cuajado.", engrose: "Mezcla rica en potasio: favorece el llenado, el tamaño y la calidad de la cosecha." };
  const propositoDe = (cid, nombreEt) => { const t = L.quitarTildes ? L.quitarTildes(String(nombreEt || "").toLowerCase()) : String(nombreEt || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const r = PROPOSITO.find(([c, re]) => c === cid && re.test(t)); if (r) return r[2];
    const rg = L.reglaDeEtapa ? L.reglaDeEtapa(nombreEt, cid) : null; return rg && PROP_GEN[rg.clave] ? PROP_GEN[rg.clave] : ""; };
  // frecuencia de las fertilizaciones al suelo según el plan (para la receta)
  const frecPlan = (cid) => { const cul = cultivo(cid); if (!cul || !tieneReq(cul)) return null;
    const per = cul.req_periodo === "ciclo" ? "ciclo" : "año", apps = etapasFert(cid).filter((e) => I.req[e.id] && appsDe(e)).reduce((a, e) => a + appsDe(e), 0);
    const meses = per === "ciclo" ? Number(cul.ciclo_meses) || 0 : 12;
    return apps && meses ? { apps, per, txt: cadaCuanto(meses, apps) } : null; };
  const cajaCultivo = (cid) => { const cul = cultivo(cid); if (!cul || !tieneReq(cul)) return "";
    const per = cul.req_periodo === "ciclo" ? "ciclo" : "año", ets = etapasFert(cid).filter((e) => I.req[e.id] && appsDe(e));
    const tot = ets.reduce((a, e) => { const q = resumenSuelo(e, cul), n = appsDe(e); a.n += q.aporte.n * n; a.p += q.aporte.p * n; a.k += q.aporte.k * n; a.apps += n; return a; }, { n: 0, p: 0, k: 0, apps: 0 });
    const pc = (v, req) => (Number(req) ? " (" + L.fmt(v / Number(req) * 100, 0) + " %)" : "");
    const RQ = reqCultivo(cul);
    const tec = esTecnico(), pha0 = porPlanta(cul) && !(simOn() && SIM.req[cul.id]) ? phaDe(cul, phaUI()) : 0;
    const datos = [`kg/ha/${per}`, pha0 ? L.fmt(pha0) + " plantas/ha" : "", tot.apps ? `${tot.apps} fertilizaciones al suelo por ${per} (${cadaCuanto(per === "ciclo" ? Number(cul.ciclo_meses) || 0 : 12, tot.apps)})` : ""].filter(Boolean).join(" · ");
    const detalle = tec ? [tot.apps ? `Fertilizaciones por etapa al ${per}: ${ets.map((e) => h(e.nombre) + ": " + appsDe(e)).join(" · ")}. El plan aporta N ${L.fmt(tot.n, 0)}${pc(tot.n, RQ.n)} · P₂O₅ ${L.fmt(tot.p, 0)}${pc(tot.p, RQ.p)} · K₂O ${L.fmt(tot.k, 0)}${pc(tot.k, RQ.k)} del requerimiento.` : "",
      cul.req_fuente ? "Fuente: " + h(cul.req_fuente) : "", cul.fuente_suelo ? "Nivel de suelo: " + h(cul.fuente_suelo) : ""].filter(Boolean) : [];
    return `<div class="card" style="gap:4px"><span class="etq">Requerimiento del cultivo${tec ? " · suelo " + sueloNivel(cul.id) : ""}${simOn() && SIM.req[cul.id] ? " (simulación)" : ""}</span>
      <b style="font-size:18px">N ${L.fmt(RQ.n)} · P₂O₅ ${L.fmt(RQ.p)} · K₂O ${L.fmt(RQ.k)}${RQ.s ? " · S " + L.fmt(RQ.s) : ""}</b>
      <span class="mini">${datos}${porPlanta(cul) && !phaUI() && !(simOn() && SIM.req[cul.id]) ? " (escribe tus plantas por ha para ajustarlo)" : ""}</span>
      ${detalle.length ? `<details class="rep-det"><summary>Ver reparto por etapa al ${per} y fuente</summary>${detalle.map((t) => `<span class="mini">${t}</span>`).join("")}</details>` : ""}</div>`; };
  // técnico: requerimiento de la aplicación de la etapa elegida, según el reparto
  const cajaReqAplic = (et, cul) => { const R = et ? requiereEtapa(et, cul) : null; if (!R) return ""; const n = appsDe(et);
    return `<div class="card req-aplic" style="gap:4px"><span class="etq">Requerimiento de esta aplicación · ${h(et.nombre)}</span>
      <b>N ${L.fmt(R.n, 1)} · P₂O₅ ${L.fmt(R.p, 1)} · K₂O ${L.fmt(R.k, 1)}${R.s ? " · S " + L.fmt(R.s, 1) : ""} kg/ha</b>
      <span class="mini">${n ? `Según el reparto: ${n} ${n === 1 ? "aplicación" : "aplicaciones"} en esta etapa al ${cul.req_periodo === "ciclo" ? "ciclo" : "año"}.` : "Requerimiento fijo por aplicación de la etapa."}</span></div>`; };
  // ---------------- fertilización al suelo: sugerencia de la app y simulación del técnico (solo en memoria: al recargar vuelve la sugerida)
  const SIM = { mezcla: {}, req: {}, apps: {}, reparto: {}, nivel: {}, inicio: {}, nuevo: null };
  // la simulación del técnico solo vale en la calculadora de fertilización (Dosis → Calcular fertilización);
  // en los manuales (plan de fertilización) se ve siempre la recomendación del aplicativo
  let MODO_CALC = false;
  const simOn = () => MODO_CALC && esTecnico();
  const sueloNivel = (cid) => (simOn() && SIM.nivel[cid]) || nivelDefecto(cultivo(cid));
  const phaUI = () => Number(String((ui.calc && ui.calc.pha) || "").replace(",", ".")) || 0;
  const modoDe = (cid) => (simOn() && SIM.reparto[cid]) || "asesor";
  // fertilizaciones de una etapa por año o ciclo (la simulación del técnico manda sobre la del plan)
  const appsDe = (e) => appsEtapa(e, modoDe(e.cultivo_id), simOn() ? SIM.apps[e.cultivo_id] : null);
  const simCultivo = (cid) => simOn() && !!(SIM.req[cid] || SIM.apps[cid] || SIM.reparto[cid]);
  const _cacheSim = {};
  // mezcla sugerida de la etapa: la del plan o, si el técnico simula requerimiento/fertilizaciones/reparto, recalculada
  function sugerenciaEtapa(e) {
    const cul = cultivo(e.cultivo_id), base = { items: I.fert[e.id] || [], calc: I.req[e.id] || null };
    if (!cul) return base;
    // se recalcula si cambia el requerimiento (nivel de suelo, plantas por ha en cultivos por planta) o la simulación del técnico
    const k0 = JSON.stringify([reqCultivo(cul), (simOn() && SIM.apps[cul.id]) || null, modoDe(cul.id)]);
    if (k0 === I.baseKey[cul.id]) return base;
    const key = e.id + "|" + k0;
    if (!_cacheSim[key]) { const calc = calcularEtapa(e, cul, requiereEtapa(e, cul), I.c); _cacheSim[key] = calc ? { items: armarItemsEtapa(e, I.fertBase[e.id] || [], calc), calc } : base; }
    return _cacheSim[key];
  }
  const normF = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const npkOtro = (x) => ["n", "p2o5", "k2o"].reduce((a, k) => a + (Number(String(x[k] === null || x[k] === undefined ? "" : x[k]).replace(",", ".")) || 0), 0);
  const fertOtros = () => (D.otros || []).filter((x) => x.tipo === "fertilizante" && npkOtro(x) > 0).map((x) => { const pr = x.precio_saco !== null && x.precio_saco !== undefined && x.precio_saco !== "" ? Number(String(x.precio_saco).replace(",", ".")) : null;
    return { id: "f:" + normF(x.nombre), nombre: x.nombre, concentracion: [x.n, x.p2o5, x.k2o].map((v) => L.fmt(Number(String(v || 0).replace(",", ".")) || 0)).join("-") + (x.otros_nutrientes ? " + " + x.otros_nutrientes : ""),
      categoria: "Fertilizante edáfico", empresa: x.empresa, otra_marca: true, pvp: pr, presentaciones: [{ cantidad: (Number(x.kg_saco) || 50) * 1000, unidad: "g", precio: pr }] }; });
  const prodFert = (ref) => (String(ref).startsWith("f:") ? fertOtros().find((x) => x.id === ref) || null : P(ref));
  const edaficosTodos = () => (I.c.productos || []).filter((p) => p.activo !== false && /ed[aá]fico/i.test(p.categoria || "")).concat(fertOtros());
  const esMgP = (p) => !!p && /sulfato de magnesio/i.test(p.nombre);
  const precioSacoDe = (p) => { const pres = (p.presentaciones || []).filter((y) => (y.unidad || "g") === "g" && Number(y.cantidad) >= 10000).sort((a, b) => b.cantidad - a.cantidad)[0];
    return pres && pres.precio !== null && pres.precio !== undefined ? Number(pres.precio) : p.pvp !== null && p.pvp !== undefined ? Number(p.pvp) : null; };
  const reqCultivo = (cul) => (simOn() && SIM.req[cul.id]) || reqNivel(cul, sueloNivel(cul.id), phaUI());
  function requiereEtapa(e, cul) { if (!cul) return null; return requiereEtapaBase(e, cul, modoDe(cul.id), reqCultivo(cul), simOn() ? SIM.apps[cul.id] : null); }
  const mezclaSugerida = (eid) => (etapa(eid) ? sugerenciaEtapa(etapa(eid)).items : []).filter((x) => x.tipo === "suelo" && Number(x.dosis_kg_ha) && prodFert(x.producto_id)).map((x) => ({ ref: x.producto_id, kgHa: Number(x.dosis_kg_ha), item: x }))
    .sort((a, b) => (esMgP(P(a.ref)) ? 1 : 0) - (esMgP(P(b.ref)) ? 1 : 0)); // el sulfato de magnesio al final
  // filas del editor del técnico: las de su simulación o, si no ha cambiado nada, las de la sugerencia en sacos
  const filasSim = (eid) => SIM.mezcla[eid] || mezclaSugerida(eid).map((x) => { const p = prodFert(x.ref); return { ref: x.ref, nombre: p.nombre, sacos: Math.max(0.5, Math.round(x.kgHa / L.kgSacoDe(p) * 2) / 2) }; });
  const mezclaActiva = (eid) => (simOn() && SIM.mezcla[eid] ? SIM.mezcla[eid].filter((x) => x.ref && prodFert(x.ref)).map((x) => ({ ref: x.ref, kgHa: x.sacos * L.kgSacoDe(prodFert(x.ref)) })) : mezclaSugerida(eid));
  function resumenSuelo(et, cul) {
    const lista = mezclaActiva(et.id).map((x) => { const p = prodFert(x.ref); return p ? Object.assign({ p, npk: L.npkDe(p) }, x) : null; }).filter(Boolean);
    const a = { n: 0, p: 0, k: 0, s: 0, mgo: 0 }; let masa = 0, mg = 0;
    lista.forEach((x) => { if (esMgP(x.p)) mg += x.kgHa; else masa += x.kgHa; a.s += x.kgHa * L.azufreDe(x.p) / 100; a.mgo += x.kgHa * L.mgoDe(x.p) / 100; if (x.npk) { a.n += x.kgHa * x.npk.n / 100; a.p += x.kgHa * x.npk.p / 100; a.k += x.kgHa * x.npk.k / 100; } });
    const sg = sugerenciaEtapa(et), regla = (sg.calc && sg.calc.regla) || L.reglaDeEtapa(et.nombre, et.cultivo_id);
    return { lista, aporte: a, masa, mg, regla, ratio: a.k > 0 ? a.n / a.k : a.n > 0 ? Infinity : 0, mayor: ["n", "p", "k"].reduce((m, e) => (a[e] > a[m] ? e : m), "n"),
      requiere: requiereEtapa(et, cul), etapa: et.nombre, apps: appsDe(et), modificado: !!(simOn() && SIM.mezcla[et.id]), costoInfo: (sg.calc && sg.calc.costo) || null };
  }
  // alerta de potasio alto frente a magnesio (antagonismo K–Mg), para el técnico
  const avisoKMg = (a) => { const x = L.alertaKMg(a); if (!x) return ""; return `<div class="aviso ambar">${ic.alerta}<div>Mucho potasio frente al magnesio en la mezcla (K₂O : MgO = ${isFinite(x.ratio) ? L.fmt(x.ratio, 1) + " : 1" : "sin magnesio"}; lo recomendable es hasta ${x.max} : 1). El exceso de K puede inducir deficiencia de Mg: considera sulfato de magnesio o un fertilizante con Mg.</div></div>`; };
  // cuadro resumen de la etapa: sacos para las hectáreas, g por planta, elemento y N:K; el técnico además compara con el requerimiento
  function cajaEtapa(q, ha, pha, cid, soloTabla) {
    if (!q || (!q.lista.length && !simOn())) return "";
    const vacia = !q.lista.length;
    const a = q.aporte, tec = esTecnico(), haN = ha > 0 ? ha : 1, rg = q.regla;
    const gPl = vacia ? `<span class="mini">Toca «+ Agregar fertilizante» o «Sugerir mezcla».</span>` : pha > 0 ? `${q.lista.length + (q.mg ? 1 : 0) > 1 ? "Mezclar los fertilizantes recomendados y aplicar" : "Aplicar"} <b>${g10((q.masa + q.mg) * 1000 / pha)} g por planta</b>.` : `<span class="mini">Escribe las plantas por ha para saber los gramos por planta.</span>`;
    const okMayor = !vacia && (!rg || (!rg.mayor ? !rg.pnMin || (a.n > 0 ? a.p / a.n : 99) >= rg.pnMin - 1e-6 : a[q.mayor] > 0 && q.mayor === rg.mayor || a[rg.mayor] >= a[q.mayor] - 1e-6)), okRatio = !rg || (isFinite(q.ratio) && q.ratio >= rg.min - 1e-6 && q.ratio <= rg.max + 1e-6);
    const pk = a.k > 0 ? a.p / a.k : a.p > 0 ? Infinity : 0, okPK = !rg || !rg.pkMin || (pk >= rg.pkMin - 1e-6 && pk <= rg.pkMax + 1e-6);
    const chk = (ok, si, no) => rg && rg.porReq ? "" : vacia && tec && rg ? `<span class="mini" style="color:#b26a00">⚠ ${no}</span>` : (tec && rg ? `<span class="mini" style="color:${ok ? "var(--verde)" : "#b26a00"}">${ok ? "✓ " + si : "⚠ " + no}</span>` : "");
    const tile = (t, v, extra) => `<div class="dato" style="text-align:left;padding:8px 10px"><span>${t}</span><b>${v}</b>${extra || ""}</div>`;
    let tabla = "";
    if (tec) { const R = q.requiere, f1 = (v) => L.fmt(v, 1);
      const dif = (ap, rq) => { if (!R) return "—"; const d = ap - rq, ok = L.tolKg() > 0 ? Math.abs(d) <= L.tolKg() + 1e-6 : rq ? Math.abs(d) <= rq * 0.1 + 0.05 : Math.abs(d) < 0.5; return `<span style="color:${ok ? "var(--verde)" : "#b26a00"}">${d > 0.05 ? "+" : d < -0.05 ? "−" : ""}${f1(Math.abs(d))}</span>`; };
      const fila = (t, e) => `<tr><td><b>${t}</b></td><td>${R ? f1(R[e]) : "—"}</td><td><b>${f1(a[e])}</b></td><td>${dif(a[e], R ? R[e] : 0)}</td></tr>`;
      const sR = R ? R.n + R.p + R.k : 0, sA = a.n + a.p + a.k;
      tabla = `<table class="tabla-req"><tr><th>Por ha (kg)</th><th>Requiere${R ? "*" : ""}</th><th>Aporta</th><th>Diferencia</th></tr>${fila("N", "n")}${fila("P₂O₅", "p")}${fila("K₂O", "k")}${(R && R.s) || a.s > 0.05 ? fila("S", "s") : ""}
        <tr class="suma"><td><b>Suma NPK</b></td><td>${R ? f1(sR) : "—"}</td><td><b>${f1(sA)}</b></td><td>${R && sR ? `<span style="color:${Math.abs(sA / sR - 1) <= 0.1 ? "var(--verde)" : "#b26a00"}">${L.fmt(sA / sR * 100, 0)} %</span>` : "—"}</td></tr></table>${R ? `<span class="mini">* Requerimiento de esta aplicación${q.apps ? `, planificado según el reparto: ${q.apps} ${q.apps === 1 ? "aplicación" : "aplicaciones"} en esta etapa al ${(cultivo(cid) || {}).req_periodo === "ciclo" ? "ciclo" : "año"}` : " (requerimiento fijo de la etapa)"}.${R.guia ? " El total de N + P₂O₅ + K₂O sale del plan; el reparto sigue la relación N:K de la etapa (guía)." : ""}</span>` : ""}`; }
    const partes = [q.masa ? sacosTxt(q.masa * haN) + " de mezcla" : "", q.mg ? sacosTxt(q.mg * haN) + " de sulfato de magnesio" : ""].filter(Boolean).join(" + ");
    const avisoFuera = (() => { const R = q.requiere, tol = L.tolKg(); if (vacia || !R || !(tol > 0)) return "";
        const NOM = { n: "N", p: "P₂O₅", k: "K₂O", s: "S" }, fuera = ["n", "p", "k", "s"].map((e) => ({ e, d: a[e] - (Number(R[e]) || 0) })).filter((x) => Math.abs(x.d) > tol + 1e-6);
        if (!fuera.length) return "";
        const txt = fuera.map((x) => `${NOM[x.e]} (${x.d > 0 ? "sobran " : "faltan "}${L.fmt(Math.abs(x.d), 1)} kg)`).join(", ");
        return `<div class="aviso ambar">${ic.alerta}<div>${q.modificado ? `Tu mezcla se aleja más de ${L.fmt(tol)} kg/ha del requerimiento en: ${h(txt)}.` : `Con los fertilizantes disponibles no se logró quedar a ± ${L.fmt(tol)} kg/ha del requerimiento en: ${h(txt)}. Es la mezcla más cercana.`}</div></div>`; })();
    if (soloTabla) return tabla + (tec && rg ? `<span class="mini">Regla de la etapa: ${h(rg.texto)}.</span>` : "") + avisoFuera;
    return `<div class="card caja-etapa">
      ${tec || !q.requiere ? `<span class="mini">${h(q.etapa)} · ${ha > 0 ? "para " + L.fmt(ha) + " ha" : "por hectárea"} en cada aplicación</span>
      <b style="font-size:15px">${partes || "Sin fertilizantes"}</b>` : `<span class="mini">${h(q.etapa)} · requerimiento por ha en cada aplicación</span>
      <b style="font-size:15px">N ${L.fmt(q.requiere.n, 1)} · P₂O₅ ${L.fmt(q.requiere.p, 1)} · K₂O ${L.fmt(q.requiere.k, 1)}${q.requiere.s ? " · S " + L.fmt(q.requiere.s, 1) : ""} kg/ha</b>`}
      ${q.masa && q.mg ? `<span>Total: <b>${sacosTxt((q.masa + q.mg) * haN)}</b> de mezcla de fertilizantes</span>` : ""}
      <span>${gPl}</span>
      ${tabla}
      ${tec && !vacia ? avisoKMg(a) : ""}
      <div class="grid2">${tile("Elemento más presente", vacia ? "—" : NOMBRE_EL[q.mayor], chk(okMayor, rg && rg.pnMin && !rg.mayor ? "Fósforo igual o mayor que nitrógeno" : "Es el que pide la etapa", (rg && rg.pnMin && !rg.mayor ? "La etapa pide fósforo igual o mayor que nitrógeno" : rg && rg.mayor ? "La etapa pide " + NOMBRE_EL[rg.mayor].charAt(0).toLowerCase() + NOMBRE_EL[rg.mayor].slice(1) : "Revisa la regla de la etapa")))}${rg && rg.pkMin ? tile("Relación N:P:K", vacia ? "—" : txtNPK(a), chk(okRatio && okPK, "Mezcla balanceada", "Mezcla NO balanceada")) : tile("Relación N:K", vacia ? "—" : txtRatio(q.ratio), chk(okRatio, "Mezcla balanceada", "Mezcla NO balanceada"))}</div>
      ${tec && rg ? `<span class="mini">Regla de la etapa: ${h(rg.texto)}.</span>` : ""}
      ${avisoFuera}
    </div>`;
  }
  // aplicaciones de etapas que van aparte del reparto anual (su dosis sale de los kg por aplicación del cultivo):
  // solo se muestran en la cabecera de la calculadora; no cambian el reparto ni el azufre de las demás etapas
  const APPS_APARTE = [["pitahaya", /recuperaci/, 2], ["cacao", /vivero/, 1], ["cacao", /desarrollo/, 2]];
  const appsAparte = (e) => { const t = normF(e.nombre), x = APPS_APARTE.find(([cid, re]) => cid === e.cultivo_id && re.test(t)); return x ? x[2] : 0; };
  // Mezcla de fertilizantes (calculadora del técnico, «una pantalla con resumen fijo»): anillos de lo que pide la etapa,
  // sacos, g por planta y costo siempre a la vista
  function resumenFijo(q, ha, pha) {
    const R = q.requiere, a = q.aporte, haP = ha > 0 ? ha : 1, kgTot = (q.masa + q.mg) * haP;
    let costo = 0, sinPrecio = false; q.lista.forEach((x) => { const pr = precioSacoDe(x.p); if (pr === null) sinPrecio = true; else costo += x.kgHa * haP / L.kgSacoDe(x.p) * pr; });
    const el = [["n", "N"], ["p", "P₂O₅"], ["k", "K₂O"]].concat((R && Number(R.s) > 0) || a.s > 0.05 ? [["s", "S"]] : []), tol = L.tolKg() || 15;
    const anillos = el.map(([k, t]) => { const r = R ? Number(R[k]) || 0 : 0, v = a[k] || 0, pc = r > 0 ? Math.round(v / r * 100) : null, ok = r > 0 ? Math.abs(v - r) <= tol : true;
      return `<div class="f2-an"><div class="f2-anillo" style="background:conic-gradient(${ok ? "var(--verde)" : "var(--ambar)"} ${pc === null ? 100 : Math.min(100, pc)}%, #EEF1EB 0)"><span>${pc === null ? L.fmt(v, 0) : pc + "%"}</span></div><b>${t}</b><small>${L.fmt(v, 1)}${r ? " / " + L.fmt(r, 1) : " kg"}</small></div>`; }).join("");
    const vacia = !q.lista.length;
    return `<section class="f2-resumen"><div class="f2-anillos" style="grid-template-columns:repeat(${el.length},minmax(0,1fr))">${anillos}</div>
      <div class="f2-tot"><div><b>${vacia ? "—" : sacosN(kgTot / 50)}</b><small>para ${ha > 0 ? L.fmt(ha) + " ha" : "1 ha"}</small></div>
        <div><b>${vacia || !(pha > 0) ? "—" : g10((q.masa + q.mg) * 1000 / pha) + " g"}</b><small>${pha > 0 ? "por planta" : "escribe pl/ha"}</small></div>
        <div><b>${vacia || sinPrecio ? "—" : dinero(costo)}</b><small>${vacia || sinPrecio || !kgTot ? "costo" : dinero(costo / (kgTot / 50)) + " / saco"}</small></div></div></section>`;
  }
  // reglas de la etapa en dos recuadros: elemento más presente (o P ≥ N en floración) y balance N:K (o N:P:K)
  function reglasOp2(q) {
    const rg = q.regla, a = q.aporte; if (!rg || rg.porReq || !q.lista.length) return "";
    const caja = (ok, t, sub) => `<div class="f2-regla ${ok ? "ok" : "no"}"><span class="m" aria-hidden="true">${ok ? "✓" : "✕"}</span><div><b>${t}</b><small>${sub}</small></div></div>`;
    const pn = a.n > 0 ? a.p / a.n : 99;
    let uno = "";
    if (rg.mayor) { const ok = a[q.mayor] > 0 && q.mayor === rg.mayor || a[rg.mayor] >= a[q.mayor] - 1e-6;
      uno = caja(ok, "Más presente: " + NOMBRE_EL[q.mayor], ok ? "Es el que pide la etapa" : "La etapa pide más " + NOMBRE_EL[rg.mayor].charAt(0).toLowerCase() + NOMBRE_EL[rg.mayor].slice(1)); }
    else if (rg.pnMin) { const ok = pn >= rg.pnMin - 1e-6;
      uno = caja(ok, ok ? "Fósforo igual o mayor que nitrógeno" : "Fósforo menor que nitrógeno", `P₂O₅ ${L.fmt(a.p, 1)} · N ${L.fmt(a.n, 1)} kg/ha${ok ? "" : " · la etapa pide P ≥ N"}`); }
    const okR = isFinite(q.ratio) && q.ratio >= rg.min - 1e-6 && q.ratio <= rg.max + 1e-6, pk = a.k > 0 ? a.p / a.k : a.p > 0 ? Infinity : 0, okPK = !rg.pkMin || (pk >= rg.pkMin - 1e-6 && pk <= rg.pkMax + 1e-6);
    const dos = caja(okR && okPK, okR && okPK ? "Mezcla balanceada" : "Mezcla NO balanceada", rg.pkMin ? "Relación N:P:K " + txtNPK(a) : "Relación N:K " + txtRatio(q.ratio));
    return `<div class="f2-reglas">${uno}${dos}</div>`;
  }
  // técnico: aporte de N, P₂O₅, K₂O y S de cada fertilizante de la mezcla (kg/ha por aplicación)
  // Opción 2 (técnico): barras de lo que pide la etapa contra lo que aporta la mezcla, con lo que falta o sobra
  function barrasOp2(q) {
    if (!q || !q.requiere) return ""; const R = q.requiere, a = q.aporte, tol = L.tolKg() || 15;
    const el = [["n", "N"], ["p", "P₂O₅"], ["k", "K₂O"]].concat(Number(R.s) > 0 ? [["s", "S"]] : []);
    return `<section class="op2-barras"><b>Lo que pide la etapa (kg/ha por aplicación)</b>${el.map(([k, t]) => { const r = Number(R[k]) || 0, v = a[k] || 0, d = v - r, ok = Math.abs(d) <= tol, pct = r > 0 ? Math.min(100, v / r * 100) : (v > 0 ? 100 : 0);
      return `<div class="b"><div class="f"><b>${t}</b><span class="${ok ? "ok" : "no"}">${L.fmt(v, 1)} de ${L.fmt(r, 1)}${ok ? " ✓" : d < 0 ? " · falta " + L.fmt(-d, 1) : " · sobra " + L.fmt(d, 1)}</span></div><div class="t"><span class="${ok ? "ok" : "no"}" style="width:${pct}%"></span></div></div>`; }).join("")}</section>`;
  }
  function cajaAporteFert(q, ha) {
    if (!q || !q.lista.length) return ""; const haN = ha > 0 ? ha : 1, f1 = (v) => L.fmt(v, 1);
    const filas = q.lista.map((x) => { const n = x.npk || { n: 0, p: 0, k: 0 }, kgS = L.kgSacoDe(x.p), sac = x.kgHa * haN / kgS;
      const cant = sacosN(sac, kgS) + (sac < 1 ? " (" + L.fmt(x.kgHa * haN, 1) + " kg)" : "");
      return `<tr><td><b>${h(x.p.nombre)}</b><br><span class="mini">${h(cant)}${x.p.concentracion ? " · " + h(x.p.concentracion) : ""}</span></td><td>${f1(x.kgHa * n.n / 100)}</td><td>${f1(x.kgHa * n.p / 100)}</td><td>${f1(x.kgHa * n.k / 100)}</td><td>${f1(x.kgHa * L.azufreDe(x.p) / 100)}</td></tr>`; }).join("");
    return `<div class="card" style="gap:6px"><b>Aporte de cada fertilizante (kg/ha)</b>
      <table class="tabla-req tabla-aporte"><tr><th>Fertilizante</th><th>N</th><th>P₂O₅</th><th>K₂O</th><th>S</th></tr>${filas}</table></div>`;
  }
  // costo total de la mezcla al suelo (medio saco = medio precio)
  function cajaCostoSuelo(q, ha) {
    if (!q || !q.lista.length) return ""; const haN = ha > 0 ? ha : 1; let total = 0; const sinPrecio = [];
    let totSacos = 0;
    const filas = q.lista.map((x) => { const kgS = L.kgSacoDe(x.p), sacos = x.kgHa * haN / kgS, pr = precioSacoDe(x.p), c = pr !== null ? sacos * pr : null; totSacos += x.kgHa * haN / 50;
      if (c !== null) total += c; else sinPrecio.push(x.p.nombre);
      return `<div class="fila"><span>${h(x.p.nombre)} · ${sacosN(sacos, kgS)}</span><span class="mini">${pr !== null ? dinero(pr) + " c/u · " + dinero(c) : "sin precio"}</span></div>`; }).join("");
    return `<div class="card costo-lista">${filas}</div>
      <div class="costo-total"><span>Costo total aprox. de la mezcla · ${ha > 0 ? L.fmt(ha) + " ha" : "1 ha"} (${sacosTxt(totSacos * 50)})</span><b>${dinero(total)}</b></div>
      ${!sinPrecio.length && totSacos > 0 ? `<span class="mini">Costo promedio por saco de 50 kg: <b>${dinero(total / totSacos)}</b>${L.costoTope() > 0 ? ` (máximo ${dinero(L.costoTope())})` : ""}</span>` : ""}
      ${q.costoInfo && !q.modificado && q.costoInfo.cambio && !q.costoInfo.excede ? `<span class="mini">Mezcla ajustada para que el saco promedio no pase de ${dinero(q.costoInfo.tope)} (antes ${dinero(q.costoInfo.antes)}).</span>` : ""}
      ${q.costoInfo && !q.modificado && q.costoInfo.excede ? `<div class="aviso ambar">${ic.alerta}<div>Con los precios actuales, la mezcla que mejor cumple el requerimiento y la regla de la etapa tiene un saco promedio de más de ${dinero(q.costoInfo.tope)}.</div></div>` : ""}
      ${sinPrecio.length ? `<span class="mini">Sin el precio de ${h(sinPrecio.join(", "))}.</span>` : ""}`;
  }
  // «cada 2 meses», «cada 5 semanas aprox.»
  const cadaCuanto = (meses, apps) => { if (!meses || !apps) return "según la etapa"; const m = meses / apps;
    return m < 1.5 ? "cada " + Math.round(m * 4.33) + " semanas aprox." : "cada " + L.fmt(Math.round(m * 2) / 2) + (m === 1 ? " mes" : " meses"); };
  const aj = (k, def) => { const v = ((D.catalogo || {}).ajustes || {})[k]; return v === undefined || v === null || v === "" ? def : v; };
  const P = (id) => (I.prod[String(id)] || null);
  const cultivos = () => (I.c.cultivos || []).filter((c) => c.activo !== false).sort((a, b) => a.orden - b.orden);
  const cultivo = (id) => cultivos().find((c) => c.id === id) || null;
  const etapasDe = (cid) => I.etapas[cid] || [];
  const etapa = (id) => (I.c.etapas || []).find((e) => String(e.id) === String(id)) || null;
  // etapas del plan sanitario y etapas de fertilización / asesoría rápida (un cultivo puede tener listas distintas)
  const etapasSan = (cid) => etapasDe(cid).filter((e) => e.uso !== "fertilizacion");
  const etapasFert = (cid) => etapasDe(cid).filter((e) => e.uso !== "sanitario");
  // plan sanitario de una etapa; si es solo de fertilización, el de las etapas sanitarias que le corresponden
  const planDe = (id) => { const e = etapa(id); if (I.plan[id] && I.plan[id].length) return I.plan[id];
    return ((e && e.plan_etapas) || []).flatMap((x) => I.plan[x] || []).filter((x, i, l) => l.findIndex((y) => String(y.producto_id) === String(x.producto_id)) === i); };
  const etapaActual = (cid) => { const lista = etapasFert(cid); return lista.find((e) => String(e.id) === String(ui.etapa[cid])) || lista[0] || null; };
  const TANQUE = () => Number(aj("volumen_tanque_l", 200)), BOMBA = () => Number(aj("volumen_bomba_l", 20));
  const volL = () => (ui.vol === "tanque" ? TANQUE() : BOMBA());
  const volTxt = () => (ui.vol === "tanque" ? `tanque de ${TANQUE()} L` : `bomba de ${BOMBA()} L`);
  // fuentes y bibliografía: cada tema y cada manual muestran de dónde salió la información
  const limpiaFuente = (f) => String(f || "").replace(/[;,.]?\s*\brevisar\.?\s*(?=$|\s·)/gi, "").trim();
  const fuenteTxt = (f) => { const t = limpiaFuente(f); return t ? (/^fuentes?(\s+\w+)?:/i.test(t) ? t : "Fuente: " + t) : ""; };
  const bloqueFuentes = (titulo, filas) => filas.length ? `<details class="card fuente-det"><summary><b>${titulo}</b></summary>${filas.map((x) => `<p class="mini" style="margin:6px 0 0">${x}</p>`).join("")}</details>` : "";
  const TIPOS = [["general", "General"], ["plaga", "Plagas"], ["enfermedad", "Enfermedades"], ["maleza", "Malezas"], ["nutricion", "Nutrición"]];
  const RIESGO = { bajo: ["riesgo-bajo", "Riesgo bajo de sarna/hongos"], medio: ["riesgo-medio", "Riesgo medio de sarna/hongos"], ligero: ["riesgo-medio", "Riesgo medio de sarna/hongos"], alto: ["riesgo-alto", "Riesgo alto de sarna/hongos"] };

  // ------------------------------------------------------------ íconos
  // íconos de cultivo (estilo a color); los cultivos nuevos usan la hoja
  const ICONO_CULTIVO = {
    pitahaya: '<svg width="44" height="44" viewBox="-36 -44 72 86" aria-hidden="true"><path d="M0 -34 C-6 -40 -10 -42 -16 -43 M0 -34 C6 -40 10 -42 17 -43" stroke="#7a5a14" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M0 -34 C20 -34 30 -14 29 4 C28 24 16 38 0 38 C-16 38 -28 24 -29 4 C-30 -14 -20 -34 0 -34Z" fill="#F2C230" stroke="#A97C0A" stroke-width="2"/><g fill="#F6D65A" stroke="#C99A14" stroke-width="1"><circle cx="-12" cy="-14" r="5"/><circle cx="2" cy="-18" r="5"/><circle cx="14" cy="-10" r="5"/><circle cx="-18" cy="0" r="5"/><circle cx="-4" cy="-2" r="5"/><circle cx="10" cy="6" r="5"/><circle cx="-12" cy="14" r="5"/><circle cx="3" cy="18" r="5"/><circle cx="-2" cy="30" r="5"/><circle cx="16" cy="22" r="5"/></g><path d="M-12 -14l0 -3.5M-12 -14l-3 -2M-12 -14l3 -2M-12 -14l-3 2M-12 -14l3 2M2 -18l0 -3.5M2 -18l-3 -2M2 -18l3 -2M2 -18l-3 2M2 -18l3 2M14 -10l0 -3.5M14 -10l-3 -2M14 -10l3 -2M14 -10l-3 2M14 -10l3 2M-18 0l0 -3.5M-18 0l-3 -2M-18 0l3 -2M-18 0l-3 2M-18 0l3 2M-4 -2l0 -3.5M-4 -2l-3 -2M-4 -2l3 -2M-4 -2l-3 2M-4 -2l3 2M10 6l0 -3.5M10 6l-3 -2M10 6l3 -2M10 6l-3 2M10 6l3 2M-12 14l0 -3.5M-12 14l-3 -2M-12 14l3 -2M-12 14l-3 2M-12 14l3 2M3 18l0 -3.5M3 18l-3 -2M3 18l3 -2M3 18l-3 2M3 18l3 2M-2 30l0 -3.5M-2 30l-3 -2M-2 30l3 -2M-2 30l-3 2M-2 30l3 2M16 22l0 -3.5M16 22l-3 -2M16 22l3 -2M16 22l-3 2M16 22l3 2" stroke="#7A4A10" stroke-width="1" stroke-linecap="round" fill="none"/><g fill="#5A3408"><circle cx="-12" cy="-14" r="1.1"/><circle cx="2" cy="-18" r="1.1"/><circle cx="14" cy="-10" r="1.1"/><circle cx="-18" cy="0" r="1.1"/><circle cx="-4" cy="-2" r="1.1"/><circle cx="10" cy="6" r="1.1"/><circle cx="-12" cy="14" r="1.1"/><circle cx="3" cy="18" r="1.1"/><circle cx="-2" cy="30" r="1.1"/><circle cx="16" cy="22" r="1.1"/></g></svg>',
    cacao: '<svg width="44" height="44" viewBox="-30 -52 60 92" aria-hidden="true"><path d="M0 -36 Q22 -30 24 0 Q22 30 0 38 Q-22 30 -24 0 Q-22 -30 0 -36 Z" fill="#C8762A"/><path d="M0 -36 Q8 0 0 38 M0 -36 Q-8 0 0 38 M-12 -31 Q-17 0 -12 33 M12 -31 Q17 0 12 33" fill="none" stroke="#8A4B16" stroke-width="2"/><path d="M0 -36 L0 -46 L7 -50" fill="none" stroke="#5B7A2E" stroke-width="3" stroke-linecap="round"/></svg>',
    maiz: '<svg width="44" height="44" viewBox="-30 -50 60 96" aria-hidden="true"><path d="M-4 40 Q-26 20 -22 -8 Q-12 8 -6 22 Z" fill="#6DA544"/><path d="M4 40 Q26 20 22 -8 Q12 8 6 22 Z" fill="#5B8F3A"/><ellipse cx="0" cy="-6" rx="11" ry="30" fill="#F2C230"/><path d="M-6 -30 v46 M0 -34 v52 M6 -30 v46" stroke="#D9A21B" stroke-width="2"/><path d="M-10 -14 h20 M-11 -4 h22 M-10 6 h20 M-9 16 h18" stroke="#D9A21B" stroke-width="1.5"/><path d="M0 -36 Q-4 -46 -10 -48 M0 -36 Q2 -46 8 -48" fill="none" stroke="#B8860B" stroke-width="2" stroke-linecap="round"/></svg>',
    malanga: '<svg width="44" height="44" viewBox="-36 -50 72 96" aria-hidden="true"><path d="M0 -6 Q-30 -12 -32 -34 Q-12 -46 -2 -14 Z" fill="#6DA544"/><path d="M2 -8 Q26 -18 30 -40 Q8 -48 0 -14 Z" fill="#5B8F3A"/><path d="M0 -10 L-2 18 M0 -10 L4 18" stroke="#5B8F3A" stroke-width="3" stroke-linecap="round"/><ellipse cx="0" cy="28" rx="16" ry="13" fill="#9B6B43"/><path d="M-12 24 h24 M-14 30 h28 M-11 36 h22" stroke="#6E4A2C" stroke-width="1.5"/><ellipse cx="-20" cy="34" rx="7" ry="6" fill="#8A5E3A"/><ellipse cx="20" cy="35" rx="6" ry="5" fill="#8A5E3A"/></svg>',
  };
  const ic = {
    menu: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    cerrar: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    basura: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    editar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    mas: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    atras: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    flecha: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    casa: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 11l9-7 9 7v9H3z"/></svg>',
    calc: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/></svg>',
    portafolio: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2M3 13h18"/></svg>',
    lotes: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18v12H3zM9 6v12M15 6v12"/></svg>',
    asis: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
    buscar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="vertical-align:-3px;margin-right:6px"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    mezcla: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/></svg>',
    persona: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
    wa: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z"/><path fill="currentColor" d="M9.1 7.6c.2 0 .4 0 .6.4l.8 1.9c.1.2 0 .4-.1.6l-.6.7c-.1.1-.1.3 0 .5.5.9 1.2 1.7 2.1 2.3.4.3.8.5 1.2.7.2.1.4 0 .5-.1l.7-.8c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.3.3.6-.1.9-.9 1.7-1.8 1.8-.6.1-1.4 0-2.9-.6-2-.9-3.4-2.6-3.9-3.4-.5-.7-1-1.8-1-2.8 0-.9.4-1.6.8-2 .2-.3.5-.4.7-.4z"/></svg>',
    alerta: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="flex-shrink:0"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>',
    hoja: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 19c0-8 6-14 14-14 0 8-6 14-14 14z"/><path d="M5 19l8-8"/></svg>',
    gota: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3c3 4 5 7 5 10a5 5 0 0 1-10 0c0-3 2-6 5-10z"/></svg>',
    salir: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-3"/><path d="M9 12h12M18 9l3 3-3 3"/></svg>',
    bomba: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="9" height="14" rx="2"/><path d="M8 6V4h5v2M15 9h3l2 2v8M20 19l2 2M10 11h1"/></svg>',
    superficie: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z"/><path d="M9 4v13M15 7v13"/></svg>',
    plantas: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21v-8"/><path d="M12 13c-4 0-6-3-6-7 4 0 6 3 6 7z"/><path d="M12 15c0-3 2-5 6-5 0 3-2 5-6 5z"/></svg>',
    tanque: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="7" ry="2.5"/><path d="M5 5v14c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/></svg>',
    escudo: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
    descarga: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  };

  // ------------------------------------------------------------ utilidades de vista
  function toast(msg) {
    const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
  }
  // WhatsApp del asesor: puede ser un número (09…) o un enlace corto de WhatsApp (https://wa.me/message/…)
  function waLink(texto) {
    const v = String(aj("whatsapp_asesor", "")).trim();
    if (/^https:\/\/(wa\.me\/message|api\.whatsapp\.com\/message)\//i.test(v)) {
      // los enlaces cortos no aceptan texto: lo llevamos en el # para copiarlo al tocar el botón
      return v.split("#")[0] + "#t=" + encodeURIComponent(texto);
    }
    let n = v.replace(/^https?:\/\/(wa\.me|api\.whatsapp\.com)\/?/i, "").split("?")[0].replace(/\D/g, "");
    if (n.startsWith("0")) n = "593" + n.slice(1);
    return "https://wa.me/" + n + "?text=" + encodeURIComponent(texto);
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href*="#t="]');
    if (!a || !/wa\.me|whatsapp\.com/.test(a.href)) return;
    const texto = decodeURIComponent(a.href.split("#t=")[1] || "");
    if (texto && navigator.clipboard) navigator.clipboard.writeText(texto).then(() => toast("Mensaje copiado: pégalo en el chat con tu asesor"), () => {});
  });
  const barra = (titulo, sub, atras) =>
    `<header class="barra"><a class="icono-btn" href="${h(atras || "#/")}" aria-label="Volver">${ic.atras}</a><div class="t">${sub ? `<small>${h(sub)}</small>` : ""}<strong>${h(titulo)}</strong></div></header>`;
  function nav(sel) {
    const it = [["#/", "Inicio", ic.casa, "inicio"], ...(esTecnico() ? [["#/portafolio", "Portafolio", ic.portafolio, "portafolio"]] : []), ["#/calcular", "Dosis", ic.calc, "calcular"], ["#/receta", esTecnico() ? "Recetar" : "Mi mezcla", ic.mezcla, "mezcla"], ["#/lotes", "Mis lotes", ic.lotes, "lotes"]];
    if (op2Ag()) return `<nav class="nav nav-ag" aria-label="Principal">${[["#/", "Inicio", Iconos.inicio, "inicio"], ["#/registrar", "Anotar", Iconos.anotar, "anotar"], ["#/ayuda", "Problema", Iconos.problema, "ayuda"], ["#/cuentas", "Cuentas", Iconos.cuentas, "cuentas"], ["#/lotes", "Mi finca", Iconos.finca, "lotes"]].map(([href, t, i, k]) => `<a href="${href}" class="${sel === k ? "sel" : ""}" ${sel === k ? 'aria-current="page"' : ""}>${i}${t}</a>`).join("")}</nav>`;
    if (op2Tec()) { const act = { lotes: "agricultores", mezcla: "receta", calcular: "consultas", portafolio: "consultas", buscar: "consultas" }[sel] || sel;
      return `<nav class="nav nav-ag" aria-label="Principal">${[["#/", "Hoy", Iconos.hoy, "inicio"], ["#/agricultores", "Agricultores", Iconos.finca, "agricultores"], ["#/agenda", "Agenda", Iconos.anotar, "agenda"], ["#/receta", "Recetar", Iconos.fumigar, "receta"], ["#/consultas", "Consultas", Iconos.problema, "consultas"]].map(([href, t, i, k]) => `<a href="${href}" class="${act === k ? "sel" : ""}" ${act === k ? 'aria-current="page"' : ""}>${i}${t}</a>`).join("")}</nav>`; }
    if (op2Ses()) return `<nav class="nav-op2" aria-label="Principal">${it.map(([href, t, i, k]) => `<a href="${href}" class="${sel === k ? "sel" : ""}" ${sel === k ? 'aria-current="page"' : `aria-label="${t}"`}>${i}${sel === k ? `<span>${t}</span>` : ""}</a>`).join("")}</nav>`;
    return `<nav class="nav" aria-label="Principal" style="grid-template-columns:repeat(${it.length},1fr)">${it.map(([href, t, i, k]) => `<a href="${href}" class="${sel === k ? "sel" : ""}" ${sel === k ? 'aria-current="page"' : ""}>${i}${t}</a>`).join("")}</nav>`;
  }
  const demoBanner = () => (D.modoDemo ? `<div class="demo">Modo demostración: los datos se guardan solo en este equipo.</div>` : "");
  // ------------------------------------------------------------ INSTALAR LA APP EN EL CELULAR
  let avisoInstalar = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); avisoInstalar = e; refrescarInstalar(); });
  window.addEventListener("appinstalled", () => { avisoInstalar = null; S.set("instalada", true); refrescarInstalar(); toast("CampoGuía quedó instalada. Búscala en tu pantalla de inicio."); });
  const yaInstalada = () => (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const enOtraApp = () => /FBAN|FBAV|Instagram|WhatsApp|Line\/|wv\)|TikTok/i.test(navigator.userAgent);
  function cardInstalar(fijo) {
    if (yaInstalada()) return "";
    if (!fijo && Number(S.get("instalar_oculto", 0)) > Date.now()) return "";
    if (op1() && !fijo) return `<div class="op1-instalar" data-instalar-card><img src="icons/logo-app.png" alt="" width="32" height="32"><span>Instala CampoGuía y úsala sin internet</span><button type="button" class="btn chico" data-instalar>Instalar</button><button type="button" class="icono-btn" data-instalar-no aria-label="Ahora no">✕</button></div>`;
    return `<div class="card instalar" data-instalar-card style="flex-direction:row;align-items:center;gap:12px;border-color:var(--verde)">
      <img src="icons/logo-app.png" alt="" width="48" height="48" style="border-radius:12px;flex-shrink:0">
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">
        <b style="font-size:15px">Instala CampoGuía en tu celular</b>
        <span class="mini">Ábrela con un toque desde tu pantalla de inicio y úsala sin internet.</span>
        <div class="fila" style="justify-content:flex-start;gap:8px"><button type="button" class="btn chico" data-instalar>Instalar CampoGuía</button>${fijo ? "" : `<button type="button" class="btn sec chico" data-instalar-no>Ahora no</button>`}</div>
      </div></div>`;
  }
  function refrescarInstalar() { if (yaInstalada()) $$("[data-instalar-card]").forEach((x) => x.remove()); }
  function pasosInstalar() {
    const fondo = document.createElement("div");
    fondo.style.cssText = "position:fixed;inset:0;background:rgba(20,28,24,.45);display:flex;align-items:flex-end;justify-content:center;padding:16px;z-index:100";
    const pasos = esIOS()
      ? [["1", "Abre esta página en <b>Safari</b>."], ["2", "Toca el botón <b>Compartir</b> (el cuadrado con la flecha hacia arriba)."], ["3", "Baja y toca <b>Agregar a inicio</b>."], ["4", "Toca <b>Agregar</b>. El ícono de CampoGuía aparecerá en tu pantalla."]]
      : enOtraApp()
        ? [["1", "Estás dentro de otra app (WhatsApp, Facebook…). Toca el menú <b>⋮</b> arriba a la derecha."], ["2", "Elige <b>Abrir en Chrome</b> (o «Abrir en el navegador»)."], ["3", "En Chrome toca otra vez <b>Instalar CampoGuía</b>."]]
        : [["1", "Toca el menú <b>⋮</b> de Chrome, arriba a la derecha."], ["2", "Elige <b>Instalar app</b> o <b>Agregar a la pantalla principal</b>."], ["3", "Confirma con <b>Instalar</b>. El ícono de CampoGuía aparecerá en tu pantalla."]];
    fondo.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="Cómo instalar CampoGuía" style="max-width:420px;width:100%;gap:12px;box-shadow:0 12px 40px rgba(0,0,0,.25)">
      <div class="fila"><b style="font-size:16px">Cómo instalar CampoGuía</b><button type="button" class="icono-btn" data-cerrar aria-label="Cerrar">✕</button></div>
      ${pasos.map(([n, t]) => `<div style="display:flex;gap:10px;align-items:flex-start"><span style="flex-shrink:0;width:26px;height:26px;border-radius:50%;background:var(--verde);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px">${n}</span><span style="font-size:14.5px;line-height:1.45">${t}</span></div>`).join("")}
      <button type="button" class="btn" data-cerrar>Entendido</button></div>`;
    const cerrar = () => fondo.remove();
    fondo.addEventListener("click", (e) => { if (e.target === fondo || e.target.closest("[data-cerrar]")) cerrar(); });
    document.body.appendChild(fondo); fondo.querySelector(".btn").focus();
  }
  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-instalar-no]")) { S.set("instalar_oculto", Date.now() + 3 * 864e5); $$("[data-instalar-card]").forEach((x) => x.remove()); return; }
    if (!e.target.closest("[data-instalar]")) return;
    if (avisoInstalar) {
      const ev = avisoInstalar; avisoInstalar = null;
      try { ev.prompt(); const r = await ev.userChoice; if (r && r.outcome === "accepted") { $$("[data-instalar-card]").forEach((x) => x.remove()); } } catch (er) { pasosInstalar(); }
    } else pasosInstalar();
  });

  // estilo visual: «defecto» (el original) u «op1» (Opción 1: tarjetas ordenadas). Aplica al panel del agricultor.
  const op1 = () => aj("estilo_app", "op1") !== "defecto"; // lo define el administrador en Ajustes de la app
  // «op2» (Opción 2: simple y limpio): el panel del agricultor paso a paso; el técnico sigue con la Opción 1
  const op2 = () => aj("estilo_app", "op1") === "op2";
  const op2Ag = () => op2() && !!D.sesion && !esTecnico();
  const op2Tec = () => op2() && !!D.sesion && esTecnico();
  const op2Ses = () => op2() && !!D.sesion;
  const iniciales = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("") || "?";
  // barra de pasos (Producto · Datos · Resultado…)
  const pasosOp2 = (nombres, act) => `<div class="op2-pasos">${nombres.map((t, i) => `<span class="${i + 1 <= act ? "hecho" : ""} ${i + 1 === act ? "act" : ""}"><i></i>${h(t)}</span>`).join("")}</div>`;
  const saludoOp2 = () => { const hr = new Date().getHours(); return hr < 12 ? "Buenos días" : hr < 19 ? "Buenas tardes" : "Buenas noches"; };
  const secOp = (n, t) => (op1() ? `<section class="card op1-sec"><div class="rec-tit"><i>${n}</i>${t}</div>` : "");
  const finOp = () => (op1() ? "</section>" : "");
  let mantenerScroll = null; // al cambiar un filtro la pantalla no salta arriba
  // menú lateral (técnico): botón de 3 líneas arriba a la izquierda que despliega los manuales de cultivo
  const btnMenu = (cls) => `<button type="button" class="btn-menu ${cls || ""}" data-menu aria-label="Manuales de cultivo" aria-haspopup="dialog" aria-expanded="false">${ic.menu}</button>`;
  function cerrarMenuManuales() {
    const m = document.getElementById("menuLat"); if (!m) return;
    m.classList.remove("abierto"); document.removeEventListener("keydown", escMenu);
    const b = $("[data-menu]"); if (b) { b.setAttribute("aria-expanded", "false"); b.focus(); }
    setTimeout(() => m.remove(), 220);
  }
  const escMenu = (e) => { if (e.key === "Escape") cerrarMenuManuales(); };
  function abrirMenuManuales() {
    if (document.getElementById("menuLat")) return;
    const cs = cultivos();
    const m = document.createElement("div"); m.id = "menuLat"; m.className = "menu-lat";
    m.innerHTML = `<div class="menu-lat-fondo" data-cerrar></div>
      <aside class="menu-lat-panel" role="dialog" aria-modal="true" aria-labelledby="menuLatTit">
        <header><img src="icons/logo-app.png" alt="" width="40" height="40"><div><b id="menuLatTit">Manuales de cultivo</b><span>${cs.length} cultivo${cs.length === 1 ? "" : "s"}</span></div>
          <button type="button" class="menu-lat-x" data-cerrar aria-label="Cerrar">${ic.cerrar}</button></header>
        <nav>${cs.map((c) => `<a href="#/cultivo/${h(c.id)}" class="${c.id === ui.cultivo ? "sel" : ""}"><span class="ico">${ICONO_CULTIVO[c.id] || ic.hoja}</span><span class="tx"><b>${h(c.nombre)}</b><small>${(I.problemas[c.id] || []).length} temas · plagas, enfermedades, malezas y nutrición</small></span>${ic.flecha}</a>`).join("") || `<span class="mini" style="padding:14px">Aún no hay manuales cargados.</span>`}</nav>
      </aside>`;
    document.body.appendChild(m);
    $$("[data-cerrar]", m).forEach((x) => x.addEventListener("click", cerrarMenuManuales));
    $$("nav a", m).forEach((a) => a.addEventListener("click", () => { const cid = a.getAttribute("href").split("/").pop(); ui.cultivo = cid; guardarUI(); cerrarMenuManuales(); }));
    document.addEventListener("keydown", escMenu);
    const b = $("[data-menu]"); if (b) b.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => { m.classList.add("abierto"); const x = $(".menu-lat-x", m); if (x) x.focus(); });
  }
  const conectarMenu = () => { const b = $("[data-menu]"); if (b) b.addEventListener("click", abrirMenuManuales); };
  window.addEventListener("hashchange", () => { const m = document.getElementById("menuLat"); if (m) m.remove(); });
  // ------------------------------------------------------------ VOLVER
  // recorrido dentro de la app: la flecha regresa a la pantalla donde estaba la persona, aunque sea de otra pestaña
  const pila = []; let porMenu = false;
  // formularios por pasos (asesoría, receta, anotar): la flecha regresa al paso anterior antes de salir de la pantalla
  const pasosRuta = {};
  const guardarPaso = (volver) => { const k = claveRuta(rutaDe(location.hash)); (pasosRuta[k] = pasosRuta[k] || []).push(volver); };
  const rutaDe = (x) => (!x || x === "#" ? "#/" : x);
  const claveRuta = (x) => { const [p, qs] = x.split("?"); return p === "#/agricultor" || p === "#/mi-planta" || (p === "#/calcular" && /(^|&)p=/.test(qs || "")) || /(^|&)nuevo=1/.test(qs || "") ? x : p; };
  const esFormulario = (x) => /^#\/(registrar|cosecha|agendar|visita)\b|[?&]nuevo=1/.test(x);
  // al volver con la flecha, cada pantalla recupera el punto donde estaba
  // cambiar la dirección sin crear pantalla nueva (replaceState) no debe borrar el número de pantalla del historial,
  // si no la flecha «atrás» calcula mal cuántas pantallas retroceder y salta hasta el menú
  (function () { const rs = history.replaceState.bind(history); history.replaceState = function (st, t, u) { const act = history.state; return rs(st == null && act && typeof act.i === "number" ? { i: act.i } : st, t, u); }; })();
  const scrollRuta = {}; let fueAtras = false, ultI = 0;
  window.addEventListener("scroll", () => { scrollRuta[location.hash] = window.scrollY; }, { passive: true });
  window.addEventListener("popstate", (e) => { const i = e.state && e.state.i; if (typeof i === "number" && i < ultI) { fueAtras = true; setTimeout(() => { fueAtras = false; }, 900); } });
  function anotarRuta() {
    const x = rutaDe(location.hash), ult = pila[pila.length - 1];
    const guardada = history.state && typeof history.state.i === "number" ? history.state.i : null;
    if (/^#\/(entrar|registro)\b/.test(x)) { pila.length = 0; porMenu = false; return; }
    let i = -1; for (let k = pila.length - 1; k >= 0; k--) if (claveRuta(pila[k].h) === claveRuta(x)) { i = k; break; }
    const indice = guardada !== null ? guardada : ult ? ult.i + (ult.h === x ? 0 : 1) : 0;
    let menu = porMenu;
    // al volver con la flecha (la entrada ya tiene número) o al cambiar de pestaña se recorta el recorrido; si se llegó con un enlace
    // a una pantalla ya visitada, es una pantalla nueva en el historial y se apila: la flecha regresa a la anterior, no al menú
    if (i >= 0) { if (!porMenu) menu = pila[i].menu; if (guardada !== null || porMenu || i === pila.length - 1) pila.length = i; }
    else if (!esFormulario(x)) while (pila.length && esFormulario(pila[pila.length - 1].h)) pila.pop(); // al salir de un formulario no se vuelve a él (entre formularios sí: Anotar → Cosecha → atrás)
    if (!fueAtras) delete pasosRuta[claveRuta(x)];
    pila.push({ h: x, i: indice, menu });
    porMenu = false;
    ultI = indice;
    try { history.replaceState({ i: indice }, ""); } catch (e) { /* sin historial */ }
  }
  function volverAtras(porDefecto) {
    if (pila.length < 2) { location.hash = porDefecto; return; }
    const actual = pila[pila.length - 1], destino = pila[pila.length - 2], salto = destino.i - actual.i;
    if (salto < 0) history.go(salto); else location.hash = destino.h;
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a"); if (!a) return;
    if (a.closest(".nav, .nav-op2")) { porMenu = a.getAttribute("href") !== (location.hash || "#/"); return; }
    if (a.getAttribute("aria-label") === "Volver" && a.id !== "volverApp") { e.preventDefault(); const pa = pasosRuta[claveRuta(rutaDe(location.hash))]; if (pa && pa.length) { pa.pop()(); window.scrollTo(0, 0); return; } volverAtras(a.getAttribute("href") || "#/"); }
  });
  // si se llegó desde otra pantalla (no por el menú de abajo) y la pantalla no tiene flecha, se le pone una
  function ponerVolver() {
    const x = rutaDe(location.hash), ult = pila[pila.length - 1];
    if (!ult || ult.h !== x) anotarRuta();
    const act = pila[pila.length - 1];
    if (!act || act.menu || pila.length < 2 || claveRuta(x) === "#/") return;
    const cab = $("#app .ag-cab, #app .op2-cab, #app .top .fila");
    if (!cab || cab.querySelector('[aria-label="Volver"]')) return;
    cab.insertAdjacentHTML("afterbegin", cab.matches(".fila") ? `<a class="icono-btn vol" href="#/" aria-label="Volver" style="margin-right:8px">${ic.atras}</a>` : `<a class="op2-redondo vol" href="#/" aria-label="Volver">${ic.atras}</a>`);
  }
  // al volver con la flecha, la pantalla recupera lo que estaba desplegado, buscado o filtrado
  const vistaRuta = {}; let rutaPintada = null;
  const CAMPOS_VISTA = 'input[type="search"], #pcat';
  const tituloDe = (d) => ((d.querySelector("summary") || {}).textContent || "").trim();
  const fotoVista = () => ({ abiertos: $$("#app details").map((d, i) => (d.open ? [i, tituloDe(d)] : null)).filter(Boolean), campos: $$("#app " + CAMPOS_VISTA.replace(", ", ", #app ")).map((c) => [c.id, c.value]).filter(([id, v]) => id && v) });
  function reponerVista(v, ruta) {
    if (location.hash !== ruta) return;
    v.campos.forEach(([id, val]) => { const c = document.getElementById(id); if (!c || c.value === val) return; c.value = val; c.dispatchEvent(new Event(c.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
    setTimeout(() => { if (location.hash !== ruta) return; const ds = $$("#app details"); v.abiertos.forEach(([i, t]) => { const d = ds[i] && tituloDe(ds[i]) === t ? ds[i] : ds.find((x) => tituloDe(x) === t); if (d) d.open = true; }); window.scrollTo(0, scrollRuta[ruta] || v.y || 0); }, 350);
  }
  // frases pensadas para el agricultor: el técnico las ve dirigidas a él
  const TEXTOS_TEC = [[" o a tu asesor", ""], ["según tu asesor, el análisis", "según el análisis"], ["Confírmala con tu asesor o con", "Confírmala con"], ["Confírmalo con tu asesor antes", "Confírmalo antes"],
    ["La dosis y el momento te los da tu asesor, según", "Define la dosis y el momento según"], ["Dosis no cargada: consulta a tu asesor", "Dosis no cargada: revisa la etiqueta"], ["Tu asesor aún no ha cargado", "Aún no hay"], ["Tu asesor puede reemplazarla", "Se puede reemplazar"],
    [", consúltalo con tu asesor.", "."], [" Consulta con tu asesor para rotar.", ""]];
  const prefDet = {};
  const claveDet = (d) => { const lista = $$("#app details").filter((x) => x.className === d.className); return location.hash + "|" + d.className + "|" + lista.indexOf(d); };
  document.addEventListener("click", (e) => { const sm = e.target.closest && e.target.closest("#app summary"); if (!sm || !sm.parentElement || sm.parentElement.tagName !== "DETAILS") return; const d = sm.parentElement; setTimeout(() => { prefDet[claveDet(d)] = d.open; }, 0); });
  function pintar(html, navSel) {
    const app = $("#app");
    const cambia = rutaPintada !== location.hash;
    if (rutaPintada !== null && cambia) vistaRuta[rutaPintada] = Object.assign(fotoVista(), { y: scrollRuta[rutaPintada] || 0 });
    rutaPintada = location.hash;
    if (cambia && fueAtras && vistaRuta[location.hash]) { const v = vistaRuta[location.hash], ruta = location.hash; setTimeout(() => reponerVista(v, ruta), 0); }
    if (esTecnico()) TEXTOS_TEC.forEach(([de, a]) => { if (html.includes(de)) html = html.split(de).join(a); });
    // al redibujar la misma pantalla (por llenar un dato), lo que el usuario tenía desplegado sigue desplegado
    const y0 = window.scrollY, antes = {};
    if (!cambia) $$("#app details").forEach((d) => { antes[claveDet(d)] = d.open; });
    if (cambia && !fueAtras) Object.keys(prefDet).forEach((k) => { if (k.startsWith(location.hash + "|")) delete prefDet[k]; });
    app.innerHTML = `<div class="app${op1() ? " estilo-op1" : ""}${op2Ses() ? " estilo-op2" : ""}${op2Ag() ? " estilo-ag" : ""}">${demoBanner()}${html}</div>${navSel === null ? "" : nav(navSel)}`;
    if (!cambia) $$("#app details").forEach((d) => { if (d.classList.contains("op2-agregar")) return; const k = claveDet(d); if (prefDet[k] !== undefined) d.open = prefDet[k]; else if (antes[k]) d.open = true; });
    window.scrollTo(0, mantenerScroll === null ? (!cambia ? y0 : fueAtras ? scrollRuta[location.hash] || 0 : 0) : mantenerScroll); mantenerScroll = null;
    ponerVolver();
  }
  const opcionesProductos = (selId, filtro) => {
    const grupos = {};
    (I.c.productos || []).filter((p) => !SIN_DOSIS.includes(p.categoria)).filter(filtro || (() => true)).forEach((p) => { (grupos[p.categoria] = grupos[p.categoria] || []).push(p); });
    return Object.keys(grupos).sort().map((g) => `<optgroup label="${h(g)}">${grupos[g].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((p) => `<option value="${p.id}" ${String(selId) === String(p.id) ? "selected" : ""}>${h(p.nombre)}${p.ingrediente_activo ? " · " + h(p.ingrediente_activo) : ""}</option>`).join("")}</optgroup>`).join("");
  };
  function dosisVol(p, rec) {
    const d = L.dosisDe(p, rec);
    if (d.modo === "sitio") return { grande: L.rango(d.min, d.max, "g"), sub: "por sitio o planta" };
    if (d.modo === "suelo_ha") return { grande: L.rango(d.min, d.max, "kg"), sub: "por hectárea (al suelo)" };
    if (d.min === null && d.max === null) return { grande: "Ver etiqueta", sub: p.dosis_texto || "Dosis no cargada" };
    return { grande: L.rango(d.min, d.max, d.unidad, volL() / TANQUE()), sub: "por " + volTxt() };
  }
  const segVol = () => `<div class="seg" role="group" aria-label="Volumen"><button data-vol="bomba" class="${ui.vol === "bomba" ? "sel" : ""}">${ic.bomba} Bomba ${BOMBA()} L</button><button data-vol="tanque" class="${ui.vol === "tanque" ? "sel" : ""}">${ic.tanque} Tanque ${TANQUE()} L</button></div>`;
  const conectarVol = (re) => $$("[data-vol]").forEach((b) => b.addEventListener("click", () => { const y = window.scrollY, c0 = $("#carr"), x = c0 ? c0.scrollLeft : 0; ui.vol = b.dataset.vol; guardarUI(); re(); window.scrollTo(0, y); const c1 = $("#carr"); if (c1) c1.scrollTo({ left: x, behavior: "instant" }); })); // al cambiar bomba/tanque la pantalla y la alternativa que se está viendo no se mueven
  const avisoSeguridad = () => op1() ? `<details class="op1-seg"><summary>${ic.alerta}Usa equipo de protección · ver más</summary><div>Usa guantes, mascarilla, gafas y ropa de manga larga. No fumigues con sol, viento fuerte ni antes de lluvia. ${h(aj("aviso_legal", "Recomendación técnica referencial. Lea siempre la etiqueta y verifique con su asesor."))}</div></details>` : `<div class="aviso ambar">${ic.alerta}<div>Usa guantes, mascarilla, gafas y ropa de manga larga. No fumigues con sol, viento fuerte ni antes de lluvia. ${h(aj("aviso_legal", "Recomendación técnica referencial. Lea siempre la etiqueta y verifique con su asesor."))}</div></div>`;
  const SIN_DOSIS = ["Semilla", "Otros"];   // productos de catálogo que no se calculan ni se mezclan
  // en la mezcla: productos de tanque (dosis por tanque) y fertilizantes al suelo (dosis por hectárea)
  const itemMezcla = (p, dosis) => (String(p.id).startsWith("o:") ? { producto_id: String(p.id), dosis_tanque: dosis }
    : String(p.id).startsWith("f:") ? { producto_id: p.id, suelo: true, dosis_ha: dosis !== null && dosis !== undefined ? dosis : L.kgSacoDe(p) / 2 } // otra marca: desde ½ saco por ha
    : p.modo_aplicacion === "suelo_ha" ? { producto_id: Number(p.id), suelo: true, dosis_ha: dosis !== null && dosis !== undefined ? dosis : L.kgSacoDe(p) / 2 } : { producto_id: Number(p.id), dosis_tanque: dosis });
  // fertilizantes, enmiendas y bioestimulantes: no llevan días de carencia ni horas de reingreso
  const esNutri = (p) => /fertiliz|enmienda|bioestim/i.test((p && p.categoria) || "");
  function agregarAMezcla(pid, dosis) {
    const m = S.get("mezcla", []);
    if (!m.some((x) => String(x.producto_id) === String(pid))) { const pp = P(pid) || (String(pid).startsWith("o:") ? pOtra(prodUlt(pid) || { id: pid, nombre: pid.slice(2) }) : null); m.push(Object.assign(itemMezcla(pp, dosis), String(pid).startsWith("o:") ? { producto_id: String(pid) } : {})); S.set("mezcla", m); toast(esTecnico() ? "Enviado a tu receta" : "Agregado a mi mezcla"); }
    else toast(esTecnico() ? "Ese producto ya está en tu receta" : "Ese producto ya está en mi mezcla");
  }

  // cultivo escrito libremente → cultivo del aplicativo si coincide (pitahaya, cacao, maíz, papa china…); si no, solo queda el texto
  function cultivoDeTexto(txt) {
    const t = L.fonetica(txt || ""); if (!t) return null;
    const c = cultivos().find((c) => { const n = L.fonetica(c.nombre); return n.includes(t) || n.split(" ").filter((w) => w.length >= 4).some((w) => t.includes(w)); });
    return c ? c.id : null;
  }
  const PROVINCIAS = ["Azuay", "Bolívar", "Cañar", "Carchi", "Chimborazo", "Cotopaxi", "El Oro", "Esmeraldas", "Galápagos", "Guayas", "Imbabura", "Loja",
    "Los Ríos", "Manabí", "Morona Santiago", "Napo", "Orellana", "Pastaza", "Pichincha", "Santa Elena", "Santo Domingo de los Tsáchilas", "Sucumbíos",
    "Tungurahua", "Zamora Chinchipe"];
  const mapaURL = (lat, lon) => `https://www.google.com/maps?q=${Number(lat).toFixed(6)},${Number(lon).toFixed(6)}`;
  // GPS: escucha la señal unos segundos y se queda con la lectura más precisa (para en cuanto baja de 5 m)
  function obtenerUbicacion(progreso) {
    return new Promise((ok, mal) => {
      if (!navigator.geolocation) return mal(new Error("Este teléfono no permite obtener la ubicación."));
      let mejor = null, fin = false;
      const listo = () => { if (fin) return; fin = true; navigator.geolocation.clearWatch(w); clearTimeout(t);
        mejor ? ok({ latitud: mejor.latitude, longitud: mejor.longitude, precision_m: Math.round(mejor.accuracy), ubicacion_fecha: new Date().toISOString() }) : mal(new Error("No se pudo obtener la ubicación. Sal a un lugar abierto y vuelve a intentar.")); };
      const w = navigator.geolocation.watchPosition((pos) => {
        if (!mejor || pos.coords.accuracy < mejor.accuracy) mejor = pos.coords;
        if (progreso) progreso(Math.round(mejor.accuracy));
        if (mejor.accuracy <= 5) listo();
      }, (e) => { if (e.code === 1) { fin = true; navigator.geolocation.clearWatch(w); clearTimeout(t); mal(new Error("No diste permiso de ubicación. Actívalo en tu navegador y vuelve a intentar.")); } },
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 });
      const t = setTimeout(listo, 20000);
    });
  }
  // mapa satelital para ajustar a mano el punto del lote (Leaflet se carga solo cuando se usa)
  function cargarLeaflet() {
    if (window.L_ && window.L_.map) return Promise.resolve(window.L_);
    return new Promise((ok, mal) => {
      const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "css/leaflet.css"; document.head.appendChild(css);
      const sc = document.createElement("script"); sc.src = "js/vendor/leaflet.js";
      sc.onload = () => { window.L_ = window.L; ok(window.L_); }; sc.onerror = () => mal(new Error("Necesitas internet para abrir el mapa.")); document.head.appendChild(sc);
    });
  }
  // bloque reutilizable: botón para guardar la ubicación de la finca
  function bloqueUbicacion(ub, o) {
    o = o || {};
    return `<div class="card" style="background:#FAFBF8" id="ubic">
      <b style="font-size:14px">${h(o.titulo || "Ubicación de la finca (opcional)")}</b>
      <span class="mini">${h(o.texto || "Si estás en tu finca ahora, toca el botón para guardar el punto GPS. Funciona sin internet.")}</span>
      <div id="ubicEstado" class="mini">${ub && ub.latitud ? `Guardada: ${Number(ub.latitud).toFixed(5)}, ${Number(ub.longitud).toFixed(5)} (±${h(ub.precision_m)} m) · <a href="${h(mapaURL(ub.latitud, ub.longitud))}" target="_blank" rel="noopener">Ver en el mapa</a>` : "Sin ubicación todavía."}</div>
      <button type="button" class="btn sec chico" id="btnUbic">${h(o.boton || "Estoy en mi finca: guardar ubicación")}</button>
    </div>`;
  }
  function conectarUbicacion(destino) {
    const b = $("#btnUbic"); if (!b) return;
    b.addEventListener("click", async () => {
      b.disabled = true; $("#ubicEstado").textContent = "Buscando señal GPS…";
      try {
        const u = await obtenerUbicacion((m) => { $("#ubicEstado").textContent = `Mejorando la precisión: ±${m} m… quédate quieto unos segundos.`; }); Object.assign(destino, u);
        $("#ubicEstado").innerHTML = `Guardada: ${u.latitud.toFixed(5)}, ${u.longitud.toFixed(5)} (±${u.precision_m} m) · <a href="${h(mapaURL(u.latitud, u.longitud))}" target="_blank" rel="noopener">Ver en el mapa</a>`;
        if (destino.alGuardar) destino.alGuardar(u);
      } catch (e) { $("#ubicEstado").textContent = e.message; }
      b.disabled = false;
    });
  }

  // ------------------------------------------------------------ LOGO INSTITUCIONAL DEL TÉCNICO
  // la foto o imagen se reduce en el teléfono (máx. 600 × 300 px, JPEG con fondo blanco) antes de guardarla
  function leerLogo(file) {
    return new Promise((ok, mal) => {
      if (!file || !/^image\//.test(file.type || "")) return mal(new Error("Elige una imagen (JPG o PNG)."));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => { try {
        const k = Math.min(1, 600 / img.width, 300 / img.height), w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
        const cv = document.createElement("canvas"); cv.width = w; cv.height = hh; const cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, hh); cx.drawImage(img, 0, 0, w, hh);
        let q = 0.88, d = cv.toDataURL("image/jpeg", q); while (d.length > 250000 && q > 0.4) { q -= 0.12; d = cv.toDataURL("image/jpeg", q); }
        URL.revokeObjectURL(url); ok(d); } catch (e) { mal(new Error("No se pudo leer la imagen.")); } };
      img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No se pudo leer la imagen. Prueba con una foto JPG o PNG.")); };
      img.src = url;
    });
  }
  const TXT_LOGO = "Opcional. Sube el logo de tu institución (MAG, GAD, empresa, almacén…) para que aparezca en la cabecera de las recetas y planes en PDF que generas con la app para tus agricultores.";
  const bloqueLogo = (actual, titulo) => `<div class="card logo-tec" style="gap:8px">
      <b>${h(titulo || "Logo de tu institución")}</b><span class="mini">${TXT_LOGO}</span>
      <div class="logo-prev" style="display:${actual ? "flex" : "none"};align-items:center;justify-content:center;background:#fff;border:1px solid var(--borde);border-radius:12px;padding:10px;min-height:70px"><img alt="Logo" style="max-width:220px;max-height:90px" src="${actual ? h(actual) : ""}"></div>
      <input type="file" accept="image/*" class="logo-file" hidden>
      <div class="grid2"><button type="button" class="btn sec chico logo-elegir">${actual ? "Cambiar logo" : "+ Subir logo"}</button><button type="button" class="btn peligro chico logo-quitar" ${actual ? "" : "hidden"}>Quitar</button></div>
      <span class="mini logo-estado"></span></div>`;
  // conecta un bloque de logo; «cambio(dato|null)» recibe la imagen ya reducida
  function conectarLogo(box, cambio) {
    if (!box) return; const inp = $(".logo-file", box), prev = $(".logo-prev", box), est = $(".logo-estado", box), qu = $(".logo-quitar", box), el = $(".logo-elegir", box);
    const mostrar = (d) => { prev.style.display = d ? "flex" : "none"; $("img", prev).src = d || ""; qu.hidden = !d; el.textContent = d ? "Cambiar logo" : "+ Subir logo"; };
    el.addEventListener("click", () => inp.click());
    inp.addEventListener("change", async () => { const f = inp.files && inp.files[0]; inp.value = ""; if (!f) return;
      est.textContent = "Preparando la imagen…"; try { const d = await leerLogo(f); mostrar(d); est.textContent = ""; await cambio(d); } catch (e) { est.textContent = e.message; } });
    qu.addEventListener("click", async () => { mostrar(null); est.textContent = ""; await cambio(null); });
  }
  // logo para los PDF: solo de técnicos agrícolas aprobados
  const logoPDF = () => (D.sesion && D.sesion.perfil && D.sesion.perfil.rol === "tecnico" && D.logo ? D.logo() : null);

  // ------------------------------------------------------------ CLAVE PROPIA
  // campo de clave con botón «Ver» para que el agricultor revise lo que escribió
  const campoClave = (nombre, etiqueta, ayuda, auto) => `<label class="campo">${etiqueta}<span class="pw"><input name="${nombre}" type="password" autocomplete="${auto || "new-password"}" maxlength="72" autocapitalize="none" spellcheck="false"><button type="button" class="pw-ver" aria-label="Mostrar u ocultar la clave">Ver</button></span>${ayuda ? `<small>${ayuda}</small>` : ""}</label>`;
  function conectarVerClave(raiz) {
    $$(".pw-ver", raiz).forEach((b) => b.addEventListener("click", () => { const i = b.previousElementSibling, ver = i.type === "password"; i.type = ver ? "text" : "password"; b.textContent = ver ? "Ocultar" : "Ver"; }));
  }
  const AYUDA_CLAVE = "Mínimo 6 letras o números. No uses tu cédula ni tu celular. Anótala en un lugar seguro.";
  // aviso en el inicio para quien todavía entra solo con el celular (se puede dejar para después: vuelve a salir a los 7 días)
  function cardClave() {
    const p = (D.sesion && D.sesion.perfil) || {};
    if (!D.sesion || p.tiene_clave) return "";
    const luego = Number(S.get("clave_aviso", 0)); if (luego && Date.now() - luego < 7 * 864e5) return "";
    return `<div class="aviso ambar" id="avClave" style="flex-direction:column;gap:10px"><div><b>Protege tu cuenta con una clave</b><br>Hoy entras solo con tu celular. Crea una clave que solo tú conozcas.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn chico" href="#/clave">Crear mi clave</a><button class="btn sec chico" type="button" data-clave-luego>Ahora no</button></div></div>`;
  }
  document.addEventListener("click", (e) => { if (!(e.target.closest && e.target.closest("[data-clave-luego]"))) return; S.set("clave_aviso", Date.now()); const a = $("#avClave"); if (a) a.remove(); });
  // crear o cambiar la clave; con clave temporal (restablecida por el administrador) es obligatorio y no hay atrás
  function vClave() {
    const p = D.sesion.perfil, temporal = !!p.clave_temporal, tiene = !!p.tiene_clave, obligada = temporal || faltaClaveTecnico(p);
    pintar(`${obligada ? `<header class="barra"><div class="t"><small>Tu cuenta</small><strong>${temporal ? "Crea tu clave nueva" : "Crea tu clave"}</strong></div></header>` : barra(tiene ? "Cambiar mi clave" : "Crear mi clave", "Mi cuenta", "#/perfil")}
      <main class="cont"><form class="card" id="fc" novalidate>
        ${temporal ? `<div class="aviso ambar"><div>Entraste con una clave temporal. Crea ahora tu clave propia para seguir usando la app.</div></div>`
          : obligada ? `<div class="aviso ambar"><div>Como técnico ves datos de agricultores, por eso tu cuenta necesita una clave. Desde que la crees, ingresarás con cédula y clave.</div></div>`
          : tiene ? "" : `<div class="aviso azul"><div>Con tu clave nadie más podrá entrar a tu cuenta, aunque sepa tu cédula y tu celular. Desde que la crees, ingresarás con cédula y clave.</div></div>`}
        ${tiene && !temporal ? campoClave("actual", "Tu clave actual", "", "current-password") : ""}
        ${campoClave("nueva", tiene && !temporal ? "Clave nueva" : "Crea tu clave", AYUDA_CLAVE)}
        ${campoClave("nueva2", "Repite la clave")}
        <p class="mini" id="err" role="alert" style="color:var(--rojo);margin:0"></p>
        <button class="btn" type="submit">Guardar clave</button>
        ${obligada ? `<button class="btn sec" type="button" id="salirClave">Cerrar sesión</button>` : ""}
      </form></main>`, null);
    const f = $("#fc"); conectarVerClave(f);
    if (obligada) $("#salirClave").addEventListener("click", async () => { await D.salir(); location.hash = "#/entrar"; router(); });
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); const b = f.querySelector("button[type=submit]"), er = $("#err"); er.textContent = "";
      const nueva = f.nueva.value, actual = f.actual ? f.actual.value : "";
      if (f.actual && !actual) { er.textContent = "Escribe tu clave actual."; f.actual.focus(); return; }
      if (nueva.length < 6) { er.textContent = "La clave debe tener al menos 6 caracteres."; f.nueva.focus(); return; }
      if (nueva !== f.nueva2.value) { er.textContent = "Las dos claves no son iguales. Escríbelas de nuevo."; f.nueva2.focus(); return; }
      b.disabled = true;
      try { await D.crearClave(nueva, actual); location.hash = obligada ? "#/" : "#/perfil"; router(); UI.avisar(tiene ? "✅ Tu clave ha sido cambiada con éxito." : "✅ Tu clave ha sido creada con éxito."); }
      catch (x) { er.textContent = x.codigo === "red" ? "Necesitas internet para guardar tu clave. Inténtalo cuando tengas señal." : x.message; b.disabled = false; }
    });
  }

  // los técnicos sin clave deben crearla (solo con señal: sin internet no se puede guardar y no se les bloquea)
  function faltaClaveTecnico(p) { return !!p && p.rol === "tecnico" && p.tiene_clave === false && navigator.onLine !== false; }

  // video de presentación a pantalla completa (se descarga solo al tocar play)
  function verVideo() {
    const fondo = document.createElement("div");
    fondo.style.cssText = "position:fixed;inset:0;background:#000;z-index:200;display:flex;flex-direction:column";
    fondo.innerHTML = `<button type="button" style="align-self:flex-end;margin:10px;padding:10px 16px;border:0;border-radius:20px;background:#fff;color:#000;font-weight:700;cursor:pointer">✕ Cerrar</button><video src="media/campoguia.mp4" poster="media/portada.jpg" controls autoplay playsinline style="flex:1;min-height:0;width:100%;object-fit:contain"></video><p role="status" style="color:#fff;text-align:center;margin:8px 16px" hidden>No se pudo cargar el video. Necesitas internet para verlo.</p>`;
    const cerrar = () => { window.removeEventListener("hashchange", cerrar); fondo.querySelector("video").pause(); fondo.remove(); };
    fondo.querySelector("button").addEventListener("click", cerrar);
    fondo.querySelector("video").addEventListener("error", () => { fondo.querySelector("p").hidden = false; });
    window.addEventListener("hashchange", cerrar);
    document.body.appendChild(fondo);
  }

  // ------------------------------------------------------------ BIENVENIDA / CUENTA
  function vBienvenida(modo) {
    const intro = `<div class="top" style="padding-top:36px"><img src="icons/logo-app.png" alt="" width="72" height="72" style="display:block;margin-bottom:12px;border-radius:16px;box-shadow:0 0 0 2px rgba(255,255,255,.35)"><h1 style="font-size:28px">${h(NOMBRE)}</h1><p>Manual técnico de tu cultivo, registro de actividades y costos de producción de tu finca. Funciona también sin internet.</p></div>`;
    if (modo === "registro") {
      const ub = {};
      pintar(`${intro}${cardInstalar() ? `<div class="cont" style="padding-bottom:0">${cardInstalar()}</div>` : ""}<form class="cont" id="f" novalidate>
        <h2 style="font-size:20px">Crea tu cuenta</h2>
        <label class="campo">Soy<select name="rol"><option value="agricultor">Agricultor</option><option value="tecnico">Técnico agrícola</option></select></label>
        <div id="campoInst" hidden style="display:none;flex-direction:column;gap:12px"><label class="campo">¿A qué institución perteneces?<input name="institucion" maxlength="150" placeholder="Ej. MAG, GAD, empresa, almacén, universidad"><small>El administrador la revisa para aprobar tu acceso de técnico.</small></label>
        ${bloqueLogo(null, "Logo de tu institución (opcional)")}</div>
        <label class="campo">Número de cédula<input name="cedula" inputmode="numeric" maxlength="10" autocomplete="off" required><small id="cedEstado">Con tu cédula ingresarás a la app.</small></label>
        <label class="campo">Nombres y apellidos<input name="nombres" autocomplete="name" required></label>
        <div class="grid2"><label class="campo">Edad<input name="edad" inputmode="numeric" maxlength="3" placeholder="Ej. 35" required></label>
        <label class="campo">Número de celular<input name="telefono" type="tel" inputmode="tel" placeholder="09X XXX XXXX" required></label></div>
        ${campoClave("clave", "Crea tu clave", AYUDA_CLAVE)}
        ${campoClave("clave2", "Repite tu clave")}
        <div class="grid2"><label class="campo">Provincia<select name="provincia" required><option value="">Elige…</option>${PROVINCIAS.map((p) => `<option>${h(p)}</option>`).join("")}</select></label>
        <label class="campo">Sector del cultivo<input name="sector" placeholder="Comunidad o parroquia" required></label></div>
        <div class="grid2"><label class="campo">Cultivo principal<input name="cultivo_texto" maxlength="80" placeholder="Ej. Cacao, plátano, naranjilla" autocomplete="off"></label>
        <label class="campo">Hectáreas<input name="hectareas" inputmode="decimal" placeholder="Ej. 2"></label></div>
        ${bloqueUbicacion(null)}
        <label style="display:flex;gap:10px;align-items:flex-start;font-size:13px;color:var(--suave)"><input type="checkbox" name="acepta" checked style="width:22px;height:22px;margin:0;accent-color:var(--verde)"> Compartir la ubicación de mi lote y mis actividades para que mi asesor haga seguimiento del lote.</label>
        <p class="mini" id="err" role="alert" style="color:var(--rojo);margin:0"></p>
        <button class="btn" type="submit">Crear cuenta</button>
        <a href="#/entrar" style="text-align:center;font-weight:600;font-size:14px">Ya tengo cuenta · Ingresar</a>
      </form>`, null);
      conectarUbicacion(ub);
      const f = $("#f"); conectarVerClave(f);
      const selRol = f.elements.namedItem("rol"), inpInst = f.elements.namedItem("institucion");
      let logoNuevo = null; conectarLogo($("#campoInst .logo-tec"), (d) => { logoNuevo = d; });
      const verInst = () => { $("#campoInst").hidden = selRol.value !== "tecnico"; $("#campoInst").style.display = selRol.value === "tecnico" ? "flex" : "none"; };
      verInst(); selRol.addEventListener("change", () => { verInst(); if (selRol.value === "tecnico") inpInst.focus(); });
      f.cedula.addEventListener("input", () => {
        const v = f.cedula.value.replace(/\D/g, ""), est = $("#cedEstado");
        est.style.color = v.length < 10 ? "" : D.cedulaValida(v) ? "var(--verde)" : "var(--rojo)";
        est.textContent = v.length < 10 ? "Con tu cédula ingresarás a la app." : D.cedulaValida(v) ? "Cédula válida." : "Esta cédula no es válida. Revisa los números.";
      });
      f.addEventListener("submit", async (e) => {
        e.preventDefault(); const b = f.querySelector("button[type=submit]"); $("#err").textContent = "";
        if (!D.cedulaValida(f.cedula.value)) { $("#err").textContent = "La cédula no es válida. Revisa los 10 dígitos."; return; }
        if (f.clave.value.length < 6) { $("#err").textContent = "Crea tu clave: debe tener al menos 6 caracteres."; f.clave.focus(); return; }
        if (f.clave.value !== f.clave2.value) { $("#err").textContent = "Las dos claves no son iguales. Escríbelas de nuevo."; f.clave2.focus(); return; }
        if (!f.provincia.value || !f.sector.value.trim()) { $("#err").textContent = "Elige la provincia y escribe el sector de tu cultivo."; return; }
        const edad = Number(String(f.elements.namedItem("edad").value).replace(/\D/g, ""));
        if (!(edad >= 1 && edad <= 110)) { $("#err").textContent = "Escribe tu edad en años."; f.elements.namedItem("edad").focus(); return; }
        if (edad < 18) { $("#err").textContent = "Para crear una cuenta debes ser mayor de edad (18 años o más)."; f.elements.namedItem("edad").focus(); return; }
        const cultTxt = f.elements.namedItem("cultivo_texto").value.trim(), cultId = cultivoDeTexto(cultTxt);
        if (!cultTxt) { $("#err").textContent = "Escribe tu cultivo principal."; f.elements.namedItem("cultivo_texto").focus(); return; }
        if (f.rol.value === "tecnico" && !f.institucion.value.trim()) { $("#err").textContent = "Escribe la institución a la que perteneces."; f.institucion.focus(); return; }
        b.disabled = true;
        try {
          await D.registrar({ cedula: f.cedula.value, nombres: f.nombres.value, telefono: f.telefono.value, clave: f.clave.value, cultivo_id: cultId || "", cultivo_texto: cultTxt,
            hectareas: f.hectareas.value.replace(",", "."), provincia: f.provincia.value, sector: f.sector.value, rol: f.rol.value,
            institucion: f.rol.value === "tecnico" ? f.institucion.value.trim() : null, edad,
            acepta_seguimiento: f.acepta.checked, latitud: ub.latitud, longitud: ub.longitud, precision_m: ub.precision_m });
          if (f.rol.value === "tecnico" && logoNuevo) D.guardarLogo(logoNuevo);
          if (cultId) ui.cultivo = cultId; guardarUI(); location.hash = "#/"; router();
          if (f.rol.value === "tecnico") UI.avisar("Tu cuenta está lista. Tu acceso al panel de técnico agrícola necesita la aprobación del administrador. Se aprueba en un plazo de 24 horas. Mientras tanto tienes acceso como agricultor.");
        } catch (er) { $("#err").textContent = er.codigo === "red" ? "Para crear tu cuenta necesitas internet. Inténtalo cuando tengas señal." : er.message; b.disabled = false; }
      });
      return;
    }
    if (modo === "inicio") {
      const item = (i, t, d) => `<div style="display:flex;gap:12px;align-items:flex-start"><span aria-hidden="true" style="font-size:24px;line-height:1.2">${i}</span><div><b style="display:block">${t}</b><span class="mini">${d}</span></div></div>`;
      pintar(`${intro}<div class="cont" style="gap:16px">
        <h2 style="font-size:22px;margin:0">¿Primera vez aquí?</h2>
        <button type="button" id="verVideo" style="display:flex;align-items:center;gap:14px;width:100%;padding:10px;border:2px solid var(--verde);border-radius:16px;background:#fff;color:inherit;font:inherit;text-align:left;cursor:pointer;flex-shrink:0"><span style="position:relative;width:64px;height:100px;flex-shrink:0;border-radius:10px;overflow:hidden"><img src="media/portada.jpg" alt="" style="width:100%;height:100%;object-fit:cover"><span style="position:absolute;inset:0;margin:auto;width:34px;height:34px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center"><span style="width:0;height:0;border-left:12px solid #1F5E3B;border-top:8px solid transparent;border-bottom:8px solid transparent;margin-left:3px"></span></span></span><span><b style="display:block;font-size:17px">Mira cómo funciona</b><span class="mini">Video de 1 minuto</span></span></button>
        ${item("📒", "Anota tus labores y gastos", "Sabe si ganas o pierdes.")}
        ${item("🧪", "Calcula dosis y mezclas", "Para tu bomba o tanque.")}
        ${item("🐛", "Consulta plagas y enfermedades", "También sin internet.")}
        <a class="btn" href="#/registro" style="font-size:18px;padding-top:16px;padding-bottom:16px;margin-top:6px">Crear mi cuenta gratis</a>
        <p class="mini" style="text-align:center;margin:-6px 0 0">Te registras con tu cédula</p>
        <div class="linea-sep"></div>
        <p style="text-align:center;margin:0;font-weight:600">¿Ya tienes cuenta?</p>
        <a class="btn sec" href="#/entrar">Ingresar</a></div>`, null);
      $("#verVideo").addEventListener("click", verVideo);
      return;
    }
    const hayWa = !!String(aj("whatsapp_asesor", "")).trim();
    pintar(`${intro}${cardInstalar() ? `<div class="cont" style="padding-bottom:0">${cardInstalar()}</div>` : ""}<form class="cont" id="f" novalidate>
      <h2 style="font-size:20px">Ingresa con tu cédula y tu clave</h2>
      <label class="campo">Número de cédula<input name="cedula" inputmode="numeric" maxlength="10" autocomplete="username" required></label>
      <div id="bloqueClave" style="display:flex;flex-direction:column;gap:8px">${campoClave("clave", "Tu clave", "", "current-password")}
        <button type="button" id="pedirClave" style="background:none;border:0;padding:6px 0;text-align:left;font-weight:600;font-size:14px;color:inherit;text-decoration:underline;cursor:pointer">¿Olvidaste tu clave? Pide una nueva</button>
        <p class="mini" id="pedido" role="status" style="margin:0" hidden></p>
        ${hayWa ? `<a id="olvide" target="_blank" rel="noopener" href="#" style="font-weight:600;font-size:14px" hidden>Avisar a tu asesor por WhatsApp</a>` : ""}</div>
      <div id="bloqueTel" hidden style="display:none;flex-direction:column;gap:8px"><label class="campo">Celular con el que te registraste<input name="telefono" type="tel" inputmode="tel" maxlength="15" autocomplete="tel" placeholder="09…"><small>Solo para cuentas que todavía no tienen clave. Al entrar te ayudaremos a crear una.</small></label></div>
      <p class="mini" id="err" role="alert" style="color:var(--rojo);margin:0"></p>
      <button class="btn" type="submit">Ingresar</button>
      <button class="btn sec" type="button" id="cambiaModo">Todavía no tengo clave · entrar con mi celular</button>
      <div class="linea-sep"></div>
      <a class="btn sec" href="#/registro">Crear cuenta nueva</a>
    </form>`, null);
    const f = $("#f"); conectarVerClave(f);
    let modoTel = false;
    const ponerModo = (tel) => {
      modoTel = tel; $("#bloqueClave").style.display = tel ? "none" : "flex"; $("#bloqueTel").style.display = tel ? "flex" : "none"; $("#bloqueTel").hidden = !tel;
      $("#cambiaModo").textContent = tel ? "Ya tengo clave · entrar con mi clave" : "Todavía no tengo clave · entrar con mi celular"; $("#err").textContent = "";
    };
    $("#cambiaModo").addEventListener("click", () => ponerModo(!modoTel));
    const olvide = $("#olvide"), pedir = $("#pedirClave");
    if (pedir) pedir.addEventListener("click", async () => {
      const ced = f.cedula.value.replace(/\D/g, ""), aviso = $("#pedido"); $("#err").textContent = "";
      if (ced.length !== 10) { $("#err").textContent = "Escribe primero tu cédula (10 dígitos)."; f.cedula.focus(); return; }
      pedir.disabled = true;
      try { await D.pedirClave(ced); aviso.textContent = "Pedido enviado. Si la cédula tiene cuenta, tu asesor te enviará una clave temporal al WhatsApp con el que te registraste."; }
      catch (x) { aviso.textContent = x.codigo === "red" ? "Para pedir la clave necesitas internet." : x.message; pedir.disabled = false; }
      aviso.hidden = false; if (olvide) olvide.hidden = false;
    });
    if (olvide) { const actualizar = () => { olvide.href = waLink("Hola " + aj("nombre_asesor", "") + ", olvidé mi clave de " + NOMBRE + ". Mi cédula es " + f.cedula.value.replace(/\D/g, "") + ". ¿Me ayudas a restablecerla?"); }; actualizar(); f.cedula.addEventListener("input", actualizar); }
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); const b = f.querySelector("button[type=submit]"); $("#err").textContent = "";
      if (!D.cedulaValida(f.cedula.value)) { $("#err").textContent = "La cédula no es válida. Revisa los 10 dígitos."; return; }
      if (modoTel && f.telefono.value.replace(/\D/g, "").length < 9) { $("#err").textContent = "Escribe tu número de celular."; return; }
      if (!modoTel && !f.clave.value) { $("#err").textContent = "Escribe tu clave."; f.clave.focus(); return; }
      b.disabled = true;
      try {
        await D.ingresar(f.cedula.value, modoTel ? f.telefono.value : null, modoTel ? null : f.clave.value);
        ui.cultivo = D.sesion.perfil.cultivo_id || ui.cultivo; guardarUI(); location.hash = D.sesion.perfil.clave_temporal ? "#/clave" : "#/"; router();
      } catch (er) {
        if (er.codigo === "usa_clave") { ponerModo(false); f.clave.focus(); }
        $("#err").textContent = er.codigo === "red" ? "Para ingresar la primera vez necesitas internet." : er.message; b.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------ INICIO
  // Inicio del agricultor en la Opción 2: saludo, cultivos en círculos y «¿Qué necesitas hoy?»
  // ------------------------------------------------------------ PANEL DEL AGRICULTOR
  const IC = window.Iconos || {};
  const COSECHA = "Cosecha y venta";
  const UNIDADES_COSECHA = ["gaveta", "caja", "kilo", "quintal", "saco", "libra", "unidad"];
  const plural = (u, n) => (n === 1 ? u : u === "unidad" ? "unidades" : u === "quintal" ? "quintales" : u + "s");
  const icoCult = (cid) => ICONO_CULTIVO[cid] || IC.general || ic.hoja;
  const ACT_AG = [["Fumigación planta", "Fumigar planta"], ["Fumigación suelo", "Fumigar suelo"], ["Fertilización al suelo", "Abonar el suelo"], ["Fertilización foliar", "Abono foliar"],
    ["Herbicida", "Herbicida"], ["Labor cultural", "Labor o jornal"], ["Enmienda", "Enmienda"], ["Maquinaria y equipos", "Máquinas"], ["Otra", "Otra"]];
  const nombreCorto = () => String((D.sesion.perfil || {}).nombres || "").split(" ")[0];
  const cabAg = (titulo, sub, extra) => `<header class="ag-cab"><div class="t">${sub ? `<small>${sub}</small>` : ""}<h1>${titulo}</h1></div>${extra || ""}<a class="op2-redondo" href="#/perfil" aria-label="Mi cuenta">${ic.persona}</a></header>`;
  const tileAg = (href, icono, titulo, sub, cls) => `<a class="ag-tile ${cls || ""}" href="${href}">${icono}<b>${titulo}</b>${sub ? `<small>${sub}</small>` : ""}</a>`;

  function vInicioOp2() {
    const perfil = D.sesion.perfil, online = navigator.onLine !== false, pend = D.hayPendientes();
    const lotes = D.lotes(), regs = D.registros(), h0 = hoy(), al = L.alertas(regs, lotes, h0);
    const ha = lotes.reduce((t, l) => t + (Number(l.hectareas) || 0), 0);
    const mes = L.cuentas(regs.filter((r) => String(r.fecha).slice(0, 7) === h0.slice(0, 7))), anio = L.cuentas(regs.filter((r) => String(r.fecha).slice(0, 4) === h0.slice(0, 4)));
    const car = al.filter((a) => a.tipo === "carencia"), toca = al.filter((a) => a.tipo === "recordatorio")[0];
    pintar(`<header class="op2-hola">${btnMenu("op2-redondo")}<img src="icons/logo-app.png" alt="" width="46" height="46"><div class="t"><span>${saludoOp2()} <i class="op2-punto ${online ? (pend ? "env" : "") : "off"}"></i></span><b>${h(nombreCorto())}</b></div>
        <a class="op2-redondo wa" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", soy " + perfil.nombres + ". Necesito asesoría para mi cultivo."))}" target="_blank" rel="noopener" aria-label="WhatsApp a mi asesor">${ic.wa}</a>
        <a class="op2-redondo" href="#/perfil" aria-label="Mi cuenta">${ic.persona}</a></header>
      <main class="cont op2-cont">
        ${lotes.length ? "" : `<a class="ag-resumen vacia" href="#/lotes?nuevo=1">${IC.finca}<span><b>Empieza aquí: crea tu primer lote</b><small>Así puedes anotar gastos y ventas</small></span>${ic.flecha}</a>`}
        <div id="misVis"></div>
        ${car.map((a) => `<a href="#/lotes" class="op2-alerta rojo"><b>${h(a.lote)}: no cosechar</b><span>Espera hasta el ${fechaCorta(a.fecha)}</span></a>`).join("")}
        ${toca ? `<a class="ag-hoy" href="#/lote/${h(toca.lote_id)}?v=prox">${IC.actividad(toca.actividad)}<span><small>${toca.dias === 0 ? "HOY TOCA" : toca.dias > 0 ? "TOCA EN " + toca.dias + (toca.dias === 1 ? " DÍA" : " DÍAS") : "ATRASADA"}</small><b>${h(toca.actividad)}</b><i>${h(toca.lote)}${toca.producto ? " · " + h(toca.producto) : ""}</i></span>${ic.flecha}</a>` : ""}
        <div class="ag-grid">
          ${tileAg("#/registrar", IC.anotar, "Anotar lo que hice", "Gastos y cosecha", "dest")}
          ${tileAg("#/ayuda", IC.problema, "Tengo un problema", "Plagas y enfermedades", "dest")}
          ${tileAg("#/cuentas", IC.cuentas, "Mis cuentas", "Cuánto gasto y gano")}
          ${tileAg("#/lotes", IC.finca, "Mi finca", lotes.length ? lotes.length + " lote" + (lotes.length === 1 ? "" : "s") + (ha ? " · " + L.fmt(ha) + " ha" : "") : "Lotes y actividades")}
        </div>
        <div class="ag-grid tres">
          ${tileAg("#/calcular", IC.fumigar, "Calcular dosis", "")}
          ${tileAg("#/asesoria", IC.plan, "¿Qué le pongo?", "")}
          ${tileAg("#/receta", IC.foliar, "Mi mezcla", "")}
        </div>
        <a class="ag-plata" href="#/cuentas"><div><small>Invertido este mes</small><b>${dinero(mes.gasto)}</b></div><div><small>${anio.ingreso ? (anio.ganancia >= 0 ? "Ganancia del año" : "Falta recuperar") : "Ventas del año"}</small><b class="${anio.ingreso && anio.ganancia < 0 ? "neg" : "pos"}">${anio.ingreso ? dinero(Math.abs(anio.ganancia)) : "Anotar"}</b></div></a>
        ${cardClave()}${cardInstalar()}
      </main>`, "inicio");
    conectarMenu(); avisoMisVisitas();
  }

  // Tengo un problema: cultivo → tipo de problema (con foto) → ficha con productos y dosis
  let ayudaTipo = null;
  const TEMAS_AG = [["plaga", "Plagas", "Insectos y ácaros"], ["enfermedad", "Enfermedades", "Manchas, pudriciones"], ["maleza", "Malezas", "Monte y hierbas"], ["nutricion", "Nutrición", "Amarillamiento, falta de abono"]];
  // cultivo → Plagas / Enfermedades / Malezas → clase práctica → problemas del manual de ese cultivo → productos
  let ayudaClase = null, ayudaProb = null;
  const enlaceManual = (p, sub) => `<a class="item" href="#/problema/${h(p.id)}">${fotosDe(p).length ? `<img class="miniatura" src="${h(fotosDe(p)[0].url)}" alt="" loading="lazy">` : ilusDe(p) ? `<span class="miniatura ilus-mini">${ilusDe(p)}</span>` : ""}<div class="tx"><b>${h(p.nombre)}</b>${sub ? `<span>${h(sub)}</span>` : ""}</div>${ic.flecha}</a>`;
  function productosDeProblema(clase, pr) {
    // maleza dentro del cultivo: solo lo que recomienda el asesor (otro herbicida podría quemar el cultivo)
    if (clase === "Hoja ancha" || clase === "Gramíneas") {
      const recs = (I.recs[pr.id] || []).filter((r) => P(r.producto_id));
      return recs.map((r, i) => `<a class="item" href="${productoHref(r.producto_id, pr)}"><div class="tx"><b>${i + 1}. ${h(P(r.producto_id).nombre)}</b><span>Ver ficha</span></div>${ic.flecha}</a>`).join("") || `<span class="mini">Aún no hay productos cargados. Pregunta a tu asesor.</span>`;
    }
    const suelo = ES_SUELO.test(sinTilde(pr.nombre)) ? sueloHongos(pr) : null;
    if (suelo) return `<div class="op2-sec"><span>Para Oomicetos (lanchas)</span></div>${suelo.oo.map((r, i) => filaSuelo(r, i + 1, pr)).join("")}
      <div class="op2-sec"><span>Para Fusarium y Rhizoctonia</span></div>${suelo.fr.map((r, i) => filaSuelo(r, i + 1, pr)).join("")}`;
    return listasAg(clase, pr.nombre, Object.assign({}, pr, { clasificacion: clase }), null);
  }
  // agricultor: fotos, cómo reconocerlo y cómo hace el daño, antes de los productos
  function explicaProblema(p) {
    const parte = (t, x) => (x ? `<div><b class="ag-exp-t">${t}</b><p class="ag-exp-p">${h(x)}</p><button type="button" class="bp-mas ag-leer" aria-expanded="false" hidden>Leer más</button></div>` : "");
    const txt = parte("Cómo reconocerlo", p.descripcion) + parte("Cómo hace el daño", p.como_actua);
    return (fotosDe(p).length ? galeria(p) : "") + (txt ? `<div class="card ag-exp">${txt}</div>` : "");
  }
  function conectarExplica() {
    const box = $("#prodProb"); if (!box) return;
    const p = (I.c.problemas || []).find((x) => String(x.id) === String(ayudaProb));
    if (p && fotosDe(p).length) conectarGaleria(p);
    $$(".ag-leer", box).forEach((b) => { const t = b.previousElementSibling; b.hidden = t.scrollHeight <= t.clientHeight + 2;
      b.addEventListener("click", () => { const abre = t.classList.toggle("abierto"); b.textContent = abre ? "Leer menos" : "Leer más"; b.setAttribute("aria-expanded", abre); }); });
  }
  function bloqueClasesAg(c, todos) {
    // los mismos botones con dibujo del panel técnico
    const chips = TIPOS_BUSCA[ayudaTipo]; if (!chips) return "";
    const boton = (k, t, sub, ico) => `<button type="button" data-cl="${h(k)}" class="${ayudaClase === k ? "sel" : ""}" aria-pressed="${ayudaClase === k}">${ico}<b>${t}</b><small>${sub}</small></button>`;
    const sel = chips.find(([k]) => k === ayudaClase);
    const barraChips = sel
      ? `<button type="button" class="ag-elegida" data-cl="${h(sel[0])}" aria-label="Cambiar la clase ${h(sel[1])}">${IC[sel[3]] || ""}<b>${sel[1]}</b><span>Cambiar</span></button>`
      : `<div class="bp-clases" role="group" aria-label="Clase de problema">${chips.map(([k, t, s, i]) => boton(k, t, s, IC[i] || "")).join("")}</div>`;
    const prevencion = ayudaTipo === "enfermedad" ? todos.filter((p) => p.tipo === "enfermedad" && !clasesProblema(p).length).map((p) => enlaceManual(p)).join("") : "";
    if (!ayudaClase) return barraChips + (prevencion ? `<div class="lista">${prevencion}</div>` : "");
    const lista = todos.filter((p) => p.tipo === ayudaTipo && clasesProblema(p).includes(ayudaClase));
    const cab = (t) => `<div class="op2-sec"><span>${t}</span></div>`;
    if (!lista.length) {
      const selectiva = ayudaClase === "Hoja ancha" || ayudaClase === "Gramíneas" || (ayudaTipo === "maleza");
      return barraChips + `<span class="mini">El manual de ${h((c.nombre || "").toLowerCase())} no tiene casos de este tipo.</span>` + (selectiva
        ? `<div class="aviso ambar" style="padding:8px 10px">${ic.alerta}<div>Antes de aplicar un herbicida en tu cultivo, pregunta a tu asesor: podría quemarlo.</div></div>`
        : `${cab("Productos que pueden servir")}${listasAg(ayudaClase, "", null, null)}<span class="mini">Sugerencia general: confirma en la etiqueta que el producto esté registrado para tu cultivo.</span>`);
    }
    return barraChips + `<div class="lista" id="temas">${lista.map((p) => {
      const abierto = String(ayudaProb) === String(p.id);
      return `<button type="button" class="item" data-pb="${h(p.id)}" aria-expanded="${abierto}" style="width:100%;text-align:left;cursor:pointer">${fotosDe(p).length ? `<img class="miniatura" src="${h(fotosDe(p)[0].url)}" alt="" loading="lazy">` : ilusDe(p) ? `<span class="miniatura ilus-mini">${ilusDe(p)}</span>` : ""}<div class="tx" style="flex:1"><b>${h(p.nombre)}</b></div>${ic.flecha}</button>
        ${abierto ? `<div id="prodProb" style="display:flex;flex-direction:column;gap:8px">${explicaProblema(p)}${cab("Productos, del más eficiente (1) al menos")}${productosDeProblema(ayudaClase, p)}</div>` : ""}`; }).join("")}</div>`;
  }
  function vAyuda() {
    const perfil = D.sesion.perfil, c = cultivo(ui.cultivo) || cultivos()[0] || {}, todos = I.problemas[c.id] || [];
    const lista = ayudaTipo ? todos.filter((p) => p.tipo === ayudaTipo) : [];
    if (ui.ayudaOtros) return vAyudaOtros();
    pintar(`${cabAg("Tengo un problema", "Elige tu cultivo y lo que ves")}
      ${filaCultivosAyuda(c.id)}
      <main class="cont op2-cont">
        <div class="bp-tipo ag-tipos" role="group" aria-label="Tipo de problema">${TEMAS_AG.map(([k, t]) => `<button type="button" data-tema="${k}" class="${ayudaTipo === k ? "sel" : ""}" aria-pressed="${ayudaTipo === k}">${IC[k]}<b>${t}</b></button>`).join("")}</div>
        ${TIPOS_BUSCA[ayudaTipo] ? bloqueClasesAg(c, todos) : ayudaTipo ? `<div class="lista" id="temas">${lista.map((p) => enlaceManual(p)).join("") || `<div class="vacio">Aún no hay temas cargados.</div>`}</div>` : ""}
        <section class="op2-busca"><input id="consulta" type="search" autocomplete="off" aria-label="¿Qué tiene tu cultivo?" value="${h(ui.consulta || "")}" placeholder="Escribe: lancha, pulgones, monilia…"><div id="consultaRes" style="display:flex;flex-direction:column;gap:8px"></div></section>
        ${ayudaTipo === "nutricion" ? `<a class="ag-resumen" href="#/mi-planta?ini=1">${IC.nutricion || IC.abono}<span><b>Mi planta se ve rara</b><small>Qué nutriente puede faltarle</small></span>${ic.flecha}</a>` : ""}
        <a class="btn wa op2-grande" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", soy " + perfil.nombres + ". Tengo un problema en mi " + (c.nombre || "cultivo") + ", le envío la foto."))}" target="_blank" rel="noopener">${ic.wa}Enviar foto a mi asesor</a>
      </main>`, "ayuda");
    conectarCultivosAyuda();
    conectarExplica();
    $$("[data-tema]").forEach((b) => b.addEventListener("click", () => { ayudaTipo = ayudaTipo === b.dataset.tema ? null : b.dataset.tema; ayudaClase = ayudaProb = null; vAyuda(); const t = $("#temas"); if (t) t.scrollIntoView({ block: "nearest" }); }));
    $$("[data-cl]").forEach((b) => b.addEventListener("click", () => { ayudaClase = ayudaClase === b.dataset.cl ? null : b.dataset.cl; ayudaProb = null; vAyuda(); }));
    $$("[data-pb]").forEach((b) => b.addEventListener("click", () => { ayudaProb = String(ayudaProb) === b.dataset.pb ? null : b.dataset.pb; vAyuda(); const a = $(`[data-pb="${b.dataset.pb}"]`); if (a) a.scrollIntoView({ block: "start" }); }));
    const inp = $("#consulta"); if (inp) { let tq; inp.addEventListener("input", () => { clearTimeout(tq); tq = setTimeout(() => { ui.consulta = inp.value; guardarUI(); pintarConsulta(inp.value); }, 250); }); pintarConsulta(inp.value); }
  }

  const filaCultivosAyuda = (sel) => `<div class="op2-cultivos" role="group" aria-label="Cultivo">${cultivos().map((x) => `<button type="button" data-c3="${h(x.id)}" class="${x.id === sel ? "sel" : ""}" aria-pressed="${x.id === sel}"><span>${icoCult(x.id)}</span>${h(x.nombre.split(/[ /]/)[0])}</button>`).join("")}<button type="button" data-c3="otros" class="${sel === "otros" ? "sel" : ""}" aria-pressed="${sel === "otros"}"><span>${ic.hoja}</span>Otros</button></div>`;
  const conectarCultivosAyuda = () => $$("[data-c3]").forEach((b) => b.addEventListener("click", () => { ui.ayudaOtros = b.dataset.c3 === "otros"; if (!ui.ayudaOtros) ui.cultivo = b.dataset.c3; ayudaClase = ayudaProb = null; guardarUI(); vAyuda(); }));
  // «Otros»: cultivo sin manual; respuesta general en lenguaje sencillo, sin grupos químicos
  function vAyudaOtros() {
    const perfil = D.sesion.perfil;
    pintar(`${cabAg("Tengo un problema", "Otro cultivo: escribe lo que ves")}
      ${filaCultivosAyuda("otros")}
      <main class="cont op2-cont">
        <section class="op2-busca"><input id="otroTxt" type="search" autocomplete="off" aria-label="¿Qué tiene tu cultivo?" value="${h(ui.otroTxt || "")}" placeholder="Ej. oídio en tomate, gusano en col…"></section>
        <div id="otroRes" style="display:flex;flex-direction:column;gap:8px"></div>
        <a class="btn wa op2-grande" id="otroWa" target="_blank" rel="noopener">${ic.wa}Preguntar a mi asesor</a>
      </main>`, "ayuda");
    conectarCultivosAyuda();
    const inp = $("#otroTxt"), box = $("#otroRes");
    const mostrar = () => {
      const t = inp.value.trim(), d = t.length >= 4 ? claseEscrita(t) : null, mano = ui.otroClase && ui.otroClase.t === t ? ui.otroClase.c : "", clase = mano || (d && d.clase);
      $("#otroWa").href = waLink("Hola " + aj("nombre_asesor", "") + ", soy " + perfil.nombres + ". Tengo este problema en otro cultivo: " + t + ". ¿Qué me recomienda?");
      box.innerHTML = clase && L.CLASES[clase] ? respuestaGeneral(clase, t)
        : t.length >= 4 ? `<span class="mini">No reconozco «${h(t)}». ¿Qué se parece más?</span><div class="chips">${Object.keys(COMO_SE_MANEJA).map((c) => `<button type="button" class="chip" data-oc="${h(c)}">${h(COMO_SE_MANEJA[c])}</button>`).join("")}</div>`
        : `<div class="vacio">Escribe el problema y el cultivo.</div>`;
    };
    let tm; inp.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => { ui.otroTxt = inp.value; guardarUI(); mostrar(); }, 300); });
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-oc]"); if (!b) return; ui.otroClase = { t: inp.value.trim(), c: b.dataset.oc }; guardarUI(); mostrar(); });
    mostrar();
  }

  // Cosecha y venta: lo que entra, para saber si se gana
  function vCosecha(q) {
    const tecC = esTecnico(), lotes = D.lotes().filter(lotePropio); // el técnico solo anota ventas de sus lotes propios
    if (!lotes.length) { toast(tecC ? "Primero crea tu lote propio" : "Primero crea un lote"); location.hash = tecC ? "#/lotes?nuevo=1&propio=1" : "#/lotes?nuevo=1"; return; }
    const ed = q.editar ? D.registros().find((r) => r.id === q.editar) : null;
    const loteSel = ed ? ed.lote_id : q.lote || (lotes.length === 1 ? lotes[0].id : "");
    let uni = (ed && ed.cantidad_unidad) || S.get("ultima_unidad_cosecha", "gaveta");
    const v = (x) => (x === null || x === undefined ? "" : String(x).replace(".", ","));
    pintar(`${barra(ed ? "Editar cosecha" : "Cosecha y venta", "Anota lo que sacaste y vendiste", tecC ? "#/cuentas" : "#/")}
      <form class="cont" id="fc" novalidate>
        <div class="ag-cab-ico">${IC.cosecha}</div>
        <div class="grid2"><label class="campo">Lote<select name="lote"><option value="">Elige…</option>${lotes.map((l) => `<option value="${h(l.id)}" ${l.id === loteSel ? "selected" : ""}>${h(l.nombre)}</option>`).join("")}</select></label>
        <label class="campo">Fecha<input name="fecha" type="date" value="${h(ed ? ed.fecha : hoy())}" max="${hoy()}"></label></div>
        <div class="campo">¿En qué mides tu cosecha?<div class="chips">${UNIDADES_COSECHA.map((u) => `<button type="button" class="chip ${uni === u ? "sel" : ""}" data-uni="${u}" aria-pressed="${uni === u}">${u}</button>`).join("")}</div></div>
        <div class="grid2"><label class="campo">¿Cuánto cosechaste?<input name="cantidad" inputmode="decimal" value="${h(v(ed && ed.cantidad))}" placeholder="Ej. 12"></label>
        <label class="campo"><span id="lblPrecio">Precio por ${uni} $</span><input name="precio" inputmode="decimal" value="${h(ed && ed.cantidad && ed.ingreso ? v(Math.round((ed.ingreso / ed.cantidad) * 100) / 100) : "")}" placeholder="0,00"></label></div>
        <div class="ag-total"><span>Total de la venta</span><b id="totalVenta">—</b></div>
        <details class="card" ${ed && ed.costo_mano_obra ? "open" : ""}><summary>¿Pagaste jornales para cosechar?</summary>
          <div class="grid2" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-top:10px"><label class="campo">Personas<input name="personas" inputmode="numeric" value="${h(v(ed && ed.personas))}"></label>
          <label class="campo">Pago diario $<input name="pago" inputmode="decimal" value="${h(ed ? v(ed.pago_diario) : S.get("ultimo_pago", ""))}"></label>
          <label class="campo">Días<input name="diasT" inputmode="decimal" value="${h(v((ed && ed.dias_trabajo) || 1))}"></label></div></details>
        <label class="campo">Observaciones<textarea name="obs" placeholder="Ej.: se vendió en Puyo">${h((ed && ed.observaciones) || "")}</textarea></label>
        <p class="mini" id="err" role="alert" style="color:var(--rojo);margin:0"></p>
        <button class="btn op2-grande" type="submit">${ed ? "Guardar cambios" : "Guardar cosecha"}</button>
      </form>`, tecC ? "lotes" : "anotar");
    const f = $("#fc");
    const total = () => { const c = numTxt(f.cantidad.value), p = numTxt(f.precio.value); return c && p ? Math.round(c * p * 100) / 100 : null; };
    const pintarT = () => { const t = total(); $("#totalVenta").textContent = t === null ? "—" : dinero(t); };
    f.cantidad.addEventListener("input", pintarT); f.precio.addEventListener("input", pintarT); pintarT();
    $$("[data-uni]").forEach((b) => b.addEventListener("click", () => { uni = b.dataset.uni; $$("[data-uni]").forEach((x) => { x.classList.toggle("sel", x === b); x.setAttribute("aria-pressed", x === b); }); $("#lblPrecio").textContent = "Precio por " + uni + " $"; }));
    f.addEventListener("submit", (e) => {
      e.preventDefault(); const err = $("#err");
      if (!f.lote.value) { err.textContent = "Elige el lote."; return; }
      if (!numTxt(f.cantidad.value)) { err.textContent = "Escribe cuánto cosechaste."; return; }
      const mo = f.personas.value.trim() ? L.costoManoObra(f.personas.value, f.pago.value, f.diasT.value) : null;
      if (f.personas.value.trim() && mo === null) { err.textContent = "Para los jornales llena personas, pago diario y días."; return; }
      S.set("ultima_unidad_cosecha", uni);
      const fechaC = f.fecha.value || hoy();
      const enCar = D.registros().filter((r) => !r.borrado && r.lote_id === f.lote.value && r.carencia_hasta && r.carencia_hasta > fechaC && r.fecha <= fechaC);
      const guardarC = () => {
      const id = ed ? ed.id : nuevoId();
      D.guardarRegistros([Object.assign({}, ed || {}, { id, grupo: (ed && ed.grupo) || nuevoId(), lote_id: f.lote.value, fecha: f.fecha.value || hoy(), actividad: COSECHA,
        producto_nombre: "Cosecha", cantidad: numTxt(f.cantidad.value), cantidad_unidad: uni, ingreso: total(), costo: null,
        personas: mo === null ? null : numTxt(f.personas.value), pago_diario: mo === null ? null : numTxt(f.pago.value), dias_trabajo: mo === null ? null : numTxt(f.diasT.value) || 1, costo_mano_obra: mo,
        observaciones: f.obs.value.trim() || null, borrado: false })]);
      toast("Cosecha guardada"); location.hash = "#/cuentas"; };
      if (!enCar.length) return guardarC();
      const ult = enCar.slice().sort((a, b) => String(b.carencia_hasta).localeCompare(String(a.carencia_hasta)))[0];
      UI.confirmar("Este lote sigue en carencia hasta el " + fechaCorta(ult.carencia_hasta) + (ult.producto_nombre ? " por " + ult.producto_nombre : "") + ". Cosechar antes puede dejar residuos de plaguicida en el producto. ¿Anotar la cosecha de todos modos?", { ok: "Sí, anotar", cancelar: "Revisar", peligro: true }).then((si) => { if (si) guardarC(); });
    });
  }

  // Mis cuentas: gasto, ventas, ganancia y costo por unidad
  const PERIODOS_CU = [["mes", "Este mes"], ["anio", "Este año"], ["todo", "Todo"], ["fechas", "Elegir fechas"]];
  function vCuentas() {
    // se abre con el último filtro que usó el agricultor
    const fil = Object.assign({ per: "anio", lote: "", desde: "", hasta: "" }, S.get("cuentas_filtro", {}));
    const tecC = esTecnico(), lotes = D.lotes().filter(lotePropio), h0 = hoy(), l = lotes.find((x) => x.id === fil.lote) || null, idsP = new Set(lotes.map((x) => x.id));
    const corte = fil.per === "mes" ? h0.slice(0, 7) : fil.per === "anio" ? h0.slice(0, 4) : "";
    const malas = fil.per === "fechas" && !!fil.desde && !!fil.hasta && fil.desde > fil.hasta;
    const enPeriodo = (f) => (fil.per === "fechas" ? !malas && (!fil.desde || f >= fil.desde) && (!fil.hasta || f <= fil.hasta) : f.startsWith(corte));
    const regs = D.registros().filter((r) => !r.borrado && idsP.has(r.lote_id) && (!l || r.lote_id === l.id) && enPeriodo(String(r.fecha)));
    const q = L.cuentas(regs), rc = L.resumenCostos(regs), max = Math.max(q.gasto, q.ingreso, 1);
    const acts = Object.entries(rc.por).filter(([, v]) => v.costo > 0).sort((a, b) => b[1].costo - a[1].costo);
    const cos = Object.entries(q.unidades);
    pintar(`${tecC ? barra("Cuentas de mis lotes", "Gastos, ventas y ganancia", "#/agricultor?a=__mios") : cabAg("Mis cuentas", "Cuánto gasto y cuánto gano", `<span class="ag-cab-ic">${IC.cuentas}</span>`)}
      <main class="cont op2-cont">
        <div class="grid2"><label class="campo">Lote<select id="cuLote"><option value="">Toda la finca</option>${lotes.map((x) => `<option value="${h(x.id)}" ${l && l.id === x.id ? "selected" : ""}>${h(x.nombre)}</option>`).join("")}</select></label>
        <label class="campo">Periodo<select id="cuPer">${PERIODOS_CU.map(([k, t]) => `<option value="${k}" ${fil.per === k ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
        ${fil.per === "fechas" ? `<div class="grid2"><label class="campo">Desde<input type="date" id="cuDesde" value="${h(fil.desde)}" max="${h0}"></label><label class="campo">Hasta<input type="date" id="cuHasta" value="${h(fil.hasta)}" max="${h0}"></label></div>
        ${malas ? `<div class="aviso ambar">${ic.alerta}<div>La fecha «Desde» debe ser anterior a «Hasta».</div></div>` : ""}` : ""}
        <section class="ag-ganancia ${q.ingreso && q.ganancia < 0 ? "neg" : ""}"><small>${q.ingreso ? (q.ganancia >= 0 ? (tecC ? "Ganancia" : "Vas ganando") : (tecC ? "Pérdida" : "Te falta recuperar")) : "Has invertido"}</small><b>${dinero(q.ingreso ? Math.abs(q.ganancia) : q.gasto)}</b></section>
        <section class="card" style="gap:8px">
          <div class="ag-barra"><span>${IC.cosecha}Ventas</span><i><s class="v" style="width:${(q.ingreso / max) * 100}%"></s></i><b>${dinero(q.ingreso)}</b></div>
          <div class="ag-barra"><span>${IC.abono}Invertido</span><i><s class="g" style="width:${(q.gasto / max) * 100}%"></s></i><b>${dinero(q.gasto)}</b></div>
        </section>
        ${q.costoUnidad !== null ? `<div class="ag-grid"><div class="ag-dato"><small>Te cuesta producir 1 ${h(q.unidad)}</small><b>${dinero(q.costoUnidad)}</b></div><div class="ag-dato"><small>Vendes 1 ${h(q.unidad)} en</small><b>${q.precioUnidad === null ? "—" : dinero(q.precioUnidad)}</b></div></div>` : ""}
        ${cos.length ? `<span class="mini">Cosechado: ${h(cos.map(([u, v]) => L.fmt(v.cantidad) + " " + plural(u, v.cantidad)).join(" y "))}</span>` : `<div class="aviso azul">${ic.alerta}<div>Anota tu cosecha para saber cuánto ganas y cuánto te cuesta producir.</div></div>`}
        <a class="btn op2-grande" href="#/cosecha${l ? "?lote=" + encodeURIComponent(l.id) : ""}">${ic.mas}Anotar cosecha o venta</a>
        <div class="op2-sec"><span>¿En qué se fue la plata?</span></div>
        <section class="card" style="gap:10px">${acts.map(([k, v]) => `<div class="ag-gasto">${IC.actividad(k)}<div><span><b>${h(k)}</b><em>${dinero(v.costo)} · ${L.fmt((v.costo / rc.total) * 100, 0)} %</em></span><i><s style="width:${(v.costo / rc.total) * 100}%"></s></i></div></div>`).join("") || `<span class="mini">Sin gastos en este periodo.</span>`}
          ${rc.total > 0 ? `<span class="mini">De ese total, mano de obra: <b>${dinero(rc.mano_obra)}</b> · insumos: <b>${dinero(rc.insumos)}</b></span>` : ""}</section>
      </main>`, tecC ? "lotes" : "cuentas");
    const cambiar = (c) => { const y = window.scrollY; S.set("cuentas_filtro", Object.assign(fil, c)); vCuentas(); window.scrollTo(0, y); };
    [["#cuLote", "lote"], ["#cuPer", "per"], ["#cuDesde", "desde"], ["#cuHasta", "hasta"]].forEach(([id, k]) => { const e = $(id); if (e) e.addEventListener("change", () => cambiar({ [k]: e.value })); });
  }
  const edadCultivo = (l) => { if (!l.fecha_siembra) return ""; const m = Math.floor(L.diasEntre(l.fecha_siembra, hoy()) / 30.44); return m < 0 ? "" : m < 1 ? "recién sembrado" : m < 24 ? m + (m === 1 ? " mes" : " meses") : Math.floor(m / 12) + " años"; };

  // ------------------------------------------------------------ PANEL DEL TÉCNICO
  const visitasHechas = (id) => visitasLote(id).filter((v) => v.objetivo !== "Agendada");
  const claveAgr = (a) => (a.nombre ? sinTilde(a.nombre) : "__sin");
  // agricultores que atiende el técnico; sus lotes propios van aparte
  function carteraTec() {
    const ags = agricultoresTec().map((a) => Object.assign({}, a, { lotes: a.lotes.filter((l) => !lotePropio(l)) })).filter((a) => a.lotes.length);
    ags.forEach((a) => { a.k = claveAgr(a); });
    const mios = D.lotes().filter((l) => lotePropio(l));
    return { ags, mios: mios.length ? { k: "__mios", nombre: "Mis lotes propios", cedula: "", telefono: "", lotes: mios } : null };
  }
  const proxAgr = (a) => a.lotes.map((l) => proxVisita(l.id)).filter(Boolean).sort((x, y) => x.dias - y.dias)[0] || null;
  const ultVisitaAgr = (a) => a.lotes.map((l) => (visitasHechas(l.id)[0] || {}).fecha).filter(Boolean).sort().pop() || "";
  const sinVisitar = (a) => { const p = proxAgr(a), u = ultVisitaAgr(a); return !(p && p.dias >= 0) && (!u || L.diasEntre(u, hoy()) > 30); };
  const nomAgr = (l) => agrLote(l) || (lotePropio(l) ? "Mi lote" : "Sin agricultor");
  const recetasDeAgr = (a) => { const ids = new Set(a.lotes.map((l) => String(l.id))); return D.recetasEmitidas().filter((r) => ids.has(String(r.lote_id)) || (a.k !== "__mios" && a.nombre && sinTilde(r.agricultor_receta || "") === a.k)); };
  const nombreReceta = (r) => r.agricultor_receta || String((r.datos && r.datos.agricultor) || "").split(" · ")[0] || "Sin nombre";
  const ESTADOS_REC = { "": ["enviada", "claro-ambar"], aplicada: ["aplicada", "verde"], resultado: ["con resultado", "gris"] };
  const pillRec = (r) => { const e = ESTADOS_REC[D.estadoReceta(r.uid)] || ESTADOS_REC[""]; return `<span class="pill ${e[1]}" style="white-space:nowrap">${e[0]}</span>`; };
  const pillAgr = (a) => { const p = proxAgr(a); return !p ? `<span class="pill gris">sin agendar</span>` : pillVis(p.dias); };
  const cabTec = (titulo, sub) => `<header class="ag-cab">${btnMenu("op2-redondo")}<div class="t">${sub ? `<small>${sub}</small>` : ""}<h1>${titulo}</h1></div><a class="op2-redondo" href="#/perfil" aria-label="Mi cuenta">${ic.persona}</a></header>`;
  const filaTec = (href, icono, titulo, sub, extra) => `<a class="tc-fila" href="${href}">${icono}<span><b>${titulo}</b><small>${sub}</small></span>${extra || ic.flecha}</a>`;
  const statTec = (href, icono, n, texto, cls) => `<a class="tc-stat ${cls || ""}" href="${href}">${icono}<b>${n}</b><small>${texto}</small></a>`;
  const icoLotes = (a) => (a.lotes[0] && a.lotes[0].cultivo_id ? icoCult(a.lotes[0].cultivo_id) : IC.finca);
  const detLotes = (a) => [[...new Set(a.lotes.map(cultLote).filter(Boolean))].join(", "), (() => { const t = a.lotes.reduce((u, l) => u + (Number(l.hectareas) || 0), 0); return t ? L.fmt(t) + " ha" : ""; })(), a.lotes.map((l) => l.sector).filter(Boolean)[0]].filter(Boolean).join(" · ");
  const fichaHref = (k) => "#/agricultor?a=" + encodeURIComponent(k);
  const agrDeLote = (l) => fichaHref(lotePropio(l) ? "__mios" : claveAgr({ nombre: agrLote(l) }));
  let estadosPedidos = false;
  function traerRecetas(re) {
    if (estadosPedidos) return; estadosPedidos = true;
    Promise.all([D.cargarRecetasEmitidas(), D.cargarEstadosRecetas()]).then(() => { if (location.hash === re.hash) re.fn(); }).catch(() => {});
    setTimeout(() => { estadosPedidos = false; }, 60000);
  }

  // Hoy: visitas, seguimientos y accesos
  function vInicioOp2Tec() {
    const perfil = D.sesion.perfil, nombre = (perfil.nombres || "").split(" ")[0], { ags, mios } = carteraTec();
    const pend = visitasPend(), hoyV = pend.filter((x) => x.p.dias === 0), atr = pend.filter((x) => x.p.dias < 0);
    const recs = D.recetasEmitidas(), delMes = recs.filter((r) => String(r.creado).slice(0, 7) === hoy().slice(0, 7));
    const seguir = recs.filter((r) => { const d = L.diasEntre(String(r.creado).slice(0, 10), hoy()); return !D.estadoReceta(r.uid) && d >= 3 && d <= 30; });
    const olvid = ags.filter(sinVisitar);
    const filaV = (x) => filaTec(agrDeLote(x.l), x.l.cultivo_id ? icoCult(x.l.cultivo_id) : IC.finca, h(nomAgr(x.l)), h([cultLote(x.l), x.l.sector, x.p.dias < 0 ? "tocaba el " + fechaCorta(x.p.fecha) : ""].filter(Boolean).join(" · ")), pillVis(x.p.dias));
    pintar(`<header class="op2-hola">${btnMenu("op2-redondo")}<img src="icons/logo-app.png" alt="" width="46" height="46"><div class="t"><span>${saludoOp2()}</span><b>${h(nombre)}</b></div>
        <a class="op2-redondo" href="#/perfil" aria-label="Mi cuenta">${ic.persona}</a></header>
      <main class="cont op2-cont">
        <div class="tc-stats">${statTec("#/agenda", IC.hoy, hoyV.length, "visitas hoy")}${statTec("#/agenda", IC.plaga, atr.length, atr.length === 1 ? "atrasada" : "atrasadas", atr.length ? "al" : "")}${statTec("#/emitidas", IC.fumigar, delMes.length, "recetas del mes")}</div>
        <div class="op2-sec"><span>Visitas de hoy y atrasadas</span><a href="#/agenda">Agenda</a></div>
        ${atr.concat(hoyV).slice(0, 6).map(filaV).join("") || `<div class="vacio">Nada pendiente para hoy.</div>`}
        ${seguir.length || olvid.length ? `<div class="op2-sec"><span>Para hacer seguimiento</span></div>` : ""}
        ${seguir.slice(0, 3).map((r) => filaTec("#/emitidas", IC.fumigar, h(nombreReceta(r)), "Receta del " + h(fechaCorta(String(r.creado).slice(0, 10))) + " · ¿la aplicó?")).join("")}
        ${olvid.length ? filaTec("#/agricultores?f=sin", IC.problema, olvid.length + (olvid.length === 1 ? " agricultor sin visita" : " agricultores sin visita"), "Hace más de 30 días y sin agendar") : ""}
        <a class="btn op2-grande" href="#/receta">${ic.mezcla}Nueva receta</a>
        ${cardClave()}${cardInstalar()}
      </main>`, "inicio");
    conectarMenu(); traerRecetas({ hash: location.hash, fn: vInicioOp2Tec });
  }

  // Lista de agricultores
  function vAgricultores(q) {
    const { ags, mios } = carteraTec();
    if (q.f === "sin") ui.agFiltro = "sin"; else if (q.f === "todos") ui.agFiltro = "";
    const fil = ui.agFiltro || "", bus = sinTilde(ui.buscaAgr || "").trim();
    const cultivosL = [...new Set(ags.flatMap((a) => a.lotes.map(cultLote)).filter(Boolean))].sort(), sectores = [...new Set(ags.flatMap((a) => a.lotes.map((l) => l.sector)).filter(Boolean))].sort();
    // un cultivo o sector guardado que ya no tiene lotes no se puede ver en la lista desplegable: no debe seguir filtrando
    const cul = cultivosL.includes(ui.agCult) ? ui.agCult : "", sec = sectores.includes(ui.agSec) ? ui.agSec : "";
    const pasa = (a) => (!bus || sinTilde([a.nombre, a.cedula, a.telefono].concat(a.lotes.map((l) => [l.nombre, l.sector, cultLote(l)].join(" "))).join(" ")).includes(bus))
      && (!cul || a.lotes.some((l) => cultLote(l) === cul)) && (!sec || a.lotes.some((l) => l.sector === sec))
      && (fil === "sin" ? sinVisitar(a) : fil === "pend" ? (proxAgr(a) || { dias: 1 }).dias <= 0 : true);
    const vis = ags.filter(pasa);
    const sel = (id, label, val, ops) => `<label class="campo">${label}<select id="${id}">${ops.map(([v, t]) => `<option value="${h(v)}" ${val === v ? "selected" : ""}>${h(t)}</option>`).join("")}</select></label>`;
    pintar(`${cabTec("Agricultores", ags.length + " en seguimiento")}
      <main class="cont op2-cont">
        <div id="solVisitas"></div>
        <input id="buscaAgr" class="op2-input" type="search" placeholder="Buscar nombre, cédula o sector" value="${h(ui.buscaAgr || "")}" autocomplete="off">
        <div class="grid2">${sel("agCult", "Cultivo", cul, [["", "Todos"]].concat(cultivosL.map((x) => [x, x])))}${sel("agSec", "Sector", sec, [["", "Todos"]].concat(sectores.map((x) => [x, x])))}</div>
        ${sel("agFil", "Visitas", fil, [["", "Todos"], ["pend", "Visita pendiente"], ["sin", "Sin visita hace 30 días"]])}
        ${vis.map((a) => filaTec(fichaHref(a.k), icoLotes(a), h(a.nombre || "Sin agricultor"), h(detLotes(a)), pillAgr(a))).join("") || `<div class="vacio">${ags.length ? "Ningún agricultor coincide." : "Aún no hay agricultores."}</div>`}
        ${!bus ? (mios ? filaTec(fichaHref("__mios"), IC.finca, "Mis lotes propios", h(detLotes(mios))) : filaTec("#/lotes?nuevo=1&propio=1", IC.finca, "Mis lotes propios", "Aún no tienes: toca para agregar tu finca")) : ""}
        <a class="btn op2-grande" href="#/lotes?nuevo=1">${ic.mas}Nuevo agricultor</a>
        ${ags.length ? `<button type="button" class="btn sec" id="excelAgs">${ic.descarga}Descargar mis agricultores (Excel)</button>` : ""}
      </main>`, "lotes");
    conectarMenu(); cargarSolicitudesVisita();
    const bx = $("#excelAgs"); if (bx) bx.addEventListener("click", excelAgricultores);
    [["#agCult", "agCult"], ["#agSec", "agSec"], ["#agFil", "agFiltro"]].forEach(([id, k]) => $(id).addEventListener("change", (e) => { ui[k] = e.target.value; guardarUI(); if (q.f) location.hash = "#/agricultores"; else vAgricultores({}); }));
    const bi = $("#buscaAgr"); let t; bi.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { ui.buscaAgr = bi.value; guardarUI(); vAgricultores({}); const i = $("#buscaAgr"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 300); });
  }

  // Ficha del agricultor: datos, lotes, visitas, recetas y actividades en una sola pantalla
  function vAgricultor(q) {
    const { ags, mios } = carteraTec(), a = q.a === "__mios" ? mios : ags.find((x) => x.k === q.a);
    if (!a) { location.hash = "#/agricultores"; return; }
    const propio = a.k === "__mios", wa = telWa(a.telefono), ids = new Set(a.lotes.map((l) => l.id));
    const visitas = a.lotes.flatMap((l) => visitasHechas(l.id)), recs = recetasDeAgr(a), regs = D.registros().filter((r) => ids.has(r.lote_id));
    const ha = a.lotes.reduce((t, l) => t + (Number(l.hectareas) || 0), 0), l0 = a.lotes[0];
    const unicos = []; const vistos = new Set(); regs.forEach((r) => { const k = grupoReg(r); if (!vistos.has(k)) { vistos.add(k); unicos.push(r); } });
    const nomL = (id) => (a.lotes.find((l) => l.id === id) || {}).nombre || "";
    const hist = visitas.map((v) => ({ f: v.fecha, i: IC.problema, t: "Visita · " + fechaCorta(v.fecha), s: [nomL(v.lote_id), v.objetivo === "Receta" ? "Receta: " + (v.producto_nombre || "") : v.observaciones].filter(Boolean).join(" · "), href: "#/lote/" + v.lote_id, x: "" }))
      .concat(recs.map((r) => ({ f: String(r.creado).slice(0, 10), i: IC.fumigar, t: "Receta · " + fechaCorta(String(r.creado).slice(0, 10)), s: (r.productos || []).map((p) => p.nombre).slice(0, 3).join(" + "), href: "#/emitidas", x: pillRec(r) })))
      .concat(unicos.map((r) => ({ f: r.fecha, i: IC.actividad(r.actividad), t: r.actividad + " · " + fechaCorta(r.fecha), s: [nomL(r.lote_id), r.producto_nombre].filter(Boolean).join(" · "), href: "#/lote/" + r.lote_id, x: "" })))
      .sort((x, y) => String(y.f).localeCompare(String(x.f)));
    pintar(`<header class="ag-cab"><a class="op2-redondo" href="#/agricultores" aria-label="Volver">${ic.atras}</a><div class="t"><small>${h([a.lotes.map((l) => l.sector).filter(Boolean)[0], a.telefono].filter(Boolean).join(" · ") || "Agricultor")}</small><h1>${h(a.nombre || "Sin agricultor")}</h1></div>${btnMenu("op2-redondo")}</header>
      <main class="cont op2-cont">
        ${propio || !wa ? "" : `<div class="ag-botones">${wa ? `<a class="btn sec" target="_blank" rel="noopener" href="https://wa.me/${h(wa)}">${ic.wa}WhatsApp</a><a class="btn sec" href="tel:${h(a.telefono)}">Llamar</a>` : ""}</div>`}
        <div class="tc-stats">${statTec("#/agricultor?a=" + encodeURIComponent(a.k), IC.finca, ha ? L.fmt(ha) : "—", "hectáreas")}${statTec("#/agenda", IC.problema, visitas.length, "visitas")}${statTec("#/emitidas", IC.fumigar, recs.length, "recetas")}</div>
        ${propio ? (() => { const cu = L.cuentas(regs.filter((r) => !r.borrado)); return `<a class="card" href="#/cuentas" style="text-decoration:none;color:inherit;gap:6px"><div class="fila"><span class="etq">Cuentas de mis lotes</span><span class="mini">Ver detalle</span></div>
          <div class="ag-grid tres"><div class="ag-dato"><small>Ventas</small><b>${dinero(cu.ingreso)}</b></div><div class="ag-dato"><small>Gastos</small><b>${dinero(cu.gasto)}</b></div><div class="ag-dato"><small>${cu.ganancia >= 0 ? "Ganancia" : "Pérdida"}</small><b style="color:${cu.ganancia >= 0 ? "var(--verde)" : "var(--rojo)"}">${dinero(Math.abs(cu.ganancia))}</b></div></div></a>
          <a class="btn sec op2-grande" href="#/cosecha">${ic.mas}Anotar cosecha o venta</a>`; })() : ""}
        <div class="ag-grid tres">${tileAg("#/visita?lote=" + encodeURIComponent(l0.id), IC.anotar, "Registrar visita", "")}<button type="button" class="ag-tile dest" data-recetar="${h(l0.id)}">${IC.fumigar}<b>Recetar</b></button>${tileAg("#/registrar?lote=" + encodeURIComponent(l0.id), IC.actividad("Labor cultural"), "Anotar", "")}</div>
        <a class="btn sec" href="#/agendar?lote=${encodeURIComponent(l0.id)}">Agendar visita</a>
        ${propio ? "" : formCompartir()}
        <div class="op2-sec"><span>Sus lotes</span><a href="#/lotes?nuevo=1${propio ? "" : "&agr=" + encodeURIComponent(a.nombre) + (a.cedula ? "&ced=" + encodeURIComponent(a.cedula) : "") + (a.telefono ? "&tel=" + encodeURIComponent(a.telefono) : "")}">+ Lote</a></div>
        ${a.lotes.map((l) => deslizable(l.id, filaTec("#/lote/" + h(l.id), l.cultivo_id ? icoCult(l.cultivo_id) : IC.finca, h(l.nombre + (cultLote(l) ? " · " + cultLote(l) : "")), h([l.hectareas ? L.fmt(Number(l.hectareas)) + " ha" : "", plantasLote(l), etLote(l)].filter(Boolean).join(" · ")))) + (l.latitud ? bloqueUbicLote(l) : "")).join("")}
        <span class="desl-pista">Desliza un lote a la izquierda para eliminarlo</span>
        <div class="op2-sec"><span>Historial</span></div>
        ${hist.slice(0, 12).map((x) => filaTec(h(x.href), x.i, h(x.t), h(x.s), x.x)).join("") || `<div class="vacio">Aún no hay visitas, recetas ni actividades.</div>`}
      </main>`, "lotes");
    conectarMenu(); activarDeslizar(() => router()); traerRecetas({ hash: location.hash, fn: () => vAgricultor(q) }); conectarCompartir(a);
    $$("[data-recetar]").forEach((b) => b.addEventListener("click", () => { ui.recPaso = 2; recetarLote(b.dataset.recetar); }));
  }

  // Agenda de visitas: semana o mes
  let agModo = "semana", agDia = "";
  function vAgenda() {
    const pend = visitasPend(), h0 = hoy(); if (!agDia) agDia = h0;
    const porDia = (d) => pend.filter((x) => x.p.fecha === d), dt = (d) => new Date(d + "T12:00:00");
    const celda = (d, semana) => { const n = porDia(d).length; return `<button type="button" data-dia="${d}" class="tc-dia ${agDia === d ? "sel" : ""} ${d === h0 ? "hoy" : ""}">${semana ? `<small>${h(dt(d).toLocaleDateString("es-EC", { weekday: "short" }).replace(".", ""))}</small>` : ""}<b>${dt(d).getDate()}</b><i class="${n ? (d < h0 ? "r" : "v") : ""}"></i></button>`; };
    let cal;
    if (agModo === "semana") cal = `<div class="tc-semana">${[0, 1, 2, 3, 4, 5, 6].map((i) => celda(L.sumarDias(h0, i), true)).join("")}</div>`;
    else { const ini = agDia.slice(0, 8) + "01", hueco = (dt(ini).getDay() + 6) % 7, total = new Date(dt(ini).getFullYear(), dt(ini).getMonth() + 1, 0).getDate();
      cal = `<div class="tc-mes-tit"><button type="button" data-mes="-1" aria-label="Mes anterior">‹</button><b>${h(dt(ini).toLocaleDateString("es-EC", { month: "long", year: "numeric" }))}</b><button type="button" data-mes="1" aria-label="Mes siguiente">›</button></div>
        <div class="tc-semana">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<small class="tc-dl">${x}</small>`).join("")}${"<span></span>".repeat(hueco)}${Array.from({ length: total }, (_, i) => celda(L.sumarDias(ini, i), false)).join("")}</div>`; }
    const cita = (x) => { const wa = telWa(x.l.agricultor_telefono), msg = "Hola " + (agrLote(x.l).split(" ")[0] || "") + ", le saluda " + (D.sesion.perfil.nombres || "su técnico") + ". Le recuerdo la visita a su " + (cultLote(x.l) ? "cultivo de " + cultLote(x.l) : "lote") + " el " + fechaLarga(x.p.fecha) + ".";
      return `<div class="card" style="gap:8px">${filaTec(agrDeLote(x.l), x.l.cultivo_id ? icoCult(x.l.cultivo_id) : IC.finca, h(nomAgr(x.l)), h([x.l.nombre, cultLote(x.l), x.p.ult.objetivo === "Agendada" ? x.p.ult.observaciones : ""].filter(Boolean).join(" · ")), pillVis(x.p.dias))}
        <div class="ag-botones"><a class="btn chico" href="#/visita?lote=${encodeURIComponent(x.l.id)}">Registrar visita</a><a class="btn sec chico" href="#/agendar?lote=${encodeURIComponent(x.l.id)}">Reprogramar</a></div><button type="button" class="enlace peligro-txt" data-quitar="${h(x.p.ult.id)}" data-tipo="${x.p.ult.objetivo === "Agendada" ? "borrar" : "fecha"}">Cancelar visita</button>${wa ? `<a class="btn sec chico" target="_blank" rel="noopener" href="https://wa.me/${h(wa)}?text=${encodeURIComponent(msg)}">${ic.wa}Avisar por WhatsApp</a>` : ""}</div>`; };
    const sel = porDia(agDia), atr = pend.filter((x) => x.p.dias < 0 && x.p.fecha !== agDia), despues = pend.filter((x) => x.p.dias > 0 && x.p.fecha !== agDia).slice(0, 5);
    pintar(`${cabTec("Agenda", "Visitas técnicas")}
      <main class="cont op2-cont">
        <label class="campo">Ver<select id="agVer"><option value="semana" ${agModo === "semana" ? "selected" : ""}>Semana</option><option value="mes" ${agModo === "mes" ? "selected" : ""}>Mes</option></select></label>
        ${cal}
        <div class="op2-sec"><span>${agDia === h0 ? "Hoy" : h(fechaLarga(agDia))}</span></div>
        ${sel.map(cita).join("") || `<div class="vacio">No hay visitas este día.</div>`}
        ${atr.length ? `<div class="op2-sec rojo"><span>Atrasadas · ${atr.length}</span></div>${atr.map(cita).join("")}` : ""}
        ${despues.length ? `<div class="op2-sec"><span>Próximas</span></div>${despues.map(cita).join("")}` : ""}
        <a class="btn op2-grande" href="#/agendar${agDia > h0 ? "?f=" + agDia : ""}">${ic.mas}Agendar visita</a>
      </main>`, "agenda");
    conectarMenu();
    $$("[data-quitar]").forEach((b) => b.addEventListener("click", async () => { if (!(await UI.confirmar("¿Cancelar esta visita agendada?", { ok: "Cancelar visita", peligro: true }))) return; if (b.dataset.tipo === "fecha") { const r0 = D.registros().find((x) => String(x.id) === String(b.dataset.quitar)); if (r0) D.guardarRegistros([Object.assign({}, r0, { proxima_fecha: null })]); } else D.borrarRegistro(b.dataset.quitar); toast("Visita cancelada"); vAgenda(); }));
    $("#agVer").addEventListener("change", (e) => { agModo = e.target.value; agDia = h0; vAgenda(); });
    const re = (d) => { const y = window.scrollY; agDia = d; vAgenda(); window.scrollTo(0, y); };
    $$("[data-dia]").forEach((b) => b.addEventListener("click", () => re(b.dataset.dia)));
    $$("[data-mes]").forEach((b) => b.addEventListener("click", () => { const d = dt(agDia.slice(0, 8) + "01"); d.setMonth(d.getMonth() + Number(b.dataset.mes)); re(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-01"); }));
  }
  function vAgendar(q) {
    const lotes = D.lotes().slice().sort((a, b) => nomAgr(a).localeCompare(nomAgr(b)));
    const fIni = esFecha(q.f) && q.f >= hoy() ? q.f : diaHabil(L.sumarDias(hoy(), 7));
    pintar(`${barra("Agendar visita", "La verás en tu agenda", "#/agenda")}
      <form class="cont" id="fa" novalidate><div class="ag-cab-ico">${IC.hoy}</div>
        ${lotes.length > 3 ? `<label class="campo">Buscar agricultor o lote<input id="agBus" type="search" autocomplete="off" placeholder="Nombre, lote o cultivo"></label>` : ""}
        <button type="button" class="btn sec chico" id="agNuevoBtn">+ Agricultor nuevo</button>
        <label class="campo">Agricultor y lote<select name="lote"><option value="">Elige…</option><option value="__nuevo" ${q.lote === "__nuevo" || !lotes.length ? "selected" : ""}>+ Crear agricultor nuevo</option>${lotes.map((l) => `<option value="${h(l.id)}" ${q.lote === l.id ? "selected" : ""}>${h([nomAgr(l), l.nombre, cultLote(l)].filter(Boolean).join(" · "))}</option>`).join("")}</select></label>
        <div class="card agr-lote" id="agNuevo" style="gap:8px" hidden><span class="etq">Datos del agricultor nuevo</span>
          <label class="campo">Nombres del agricultor<input name="n_nombre" autocomplete="off" maxlength="80" placeholder="Nombres y apellidos"></label>
          <div class="grid2"><label class="campo">Celular<input name="n_tel" type="tel" inputmode="tel" maxlength="15" placeholder="09…"></label>
          <label class="campo">Cédula (opcional)<input name="n_ced" inputmode="numeric" maxlength="10"></label></div>
          <div class="grid2"><label class="campo">Cultivo<input name="n_cult" autocomplete="off" placeholder="Ej. Pitahaya"></label>
          <label class="campo">Hectáreas<input name="n_ha" inputmode="decimal" placeholder="Ej. 2"></label></div>
          <div class="grid2"><label class="campo">Nombre del lote<input name="n_lote" maxlength="60" placeholder="Lote 1"></label>
          <label class="campo">Sector<input name="n_sec" maxlength="80" value="${h(D.sesion.perfil.sector || "")}"></label></div>
          <span class="mini">Queda registrado en «Agricultores» y en «Mis lotes» de una vez.</span></div>
        <label class="campo">Fecha de la visita<input type="date" name="fecha" value="${h(fIni)}" min="${h(hoy())}"></label>
        <label class="campo">Motivo (opcional)<input name="motivo" maxlength="200" placeholder="Ej. Revisar manchas en tallo"></label>
        <label class="campo" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="avisar" checked style="width:auto"> Avisar al agricultor por WhatsApp (si tiene celular guardado)</label>
        ${casillaVerVisita()}
        <p class="mini" id="err" role="alert" style="color:var(--rojo);margin:0"></p>
        <button class="btn op2-grande" type="submit">Guardar en la agenda</button></form>`, "agenda");
    const f = $("#fa"), pNuevo = $("#agNuevo");
    const mostrarNuevo = () => { pNuevo.hidden = f.lote.value !== "__nuevo"; };
    const agB = $("#agBus"); if (agB) { const todas = [...f.lote.options];
      agB.addEventListener("input", () => { const pal = sinTilde(agB.value).trim().split(/\s+/).filter(Boolean), act = f.lote.value;
        const hay = todas.filter((o) => !o.value || o.value === "__nuevo" || pal.every((w) => sinTilde(o.textContent).includes(w)));
        f.lote.replaceChildren(...hay); const lotesH = hay.filter((o) => o.value && o.value !== "__nuevo");
        f.lote.value = pal.length && lotesH.length === 1 ? lotesH[0].value : hay.some((o) => o.value === act) ? act : ""; mostrarNuevo(); }); }
    $("#agNuevoBtn").addEventListener("click", () => { f.lote.value = "__nuevo"; mostrarNuevo(); setTimeout(() => { pNuevo.scrollIntoView({ block: "center" }); f.n_nombre.focus(); }, 50); });
    f.lote.addEventListener("change", () => { mostrarNuevo(); if (f.lote.value === "__nuevo") setTimeout(() => f.n_nombre.focus(), 50); }); mostrarNuevo();
    // crea el agricultor con su lote (si ya existe uno con ese nombre, el lote se suma a él) y devuelve el lote
    const crearAgricultorNuevo = () => {
      const err = (m) => { $("#err").textContent = m; return null; };
      const agr = f.n_nombre.value.trim().replace(/\s+/g, " "), tel = f.n_tel.value.replace(/\D/g, ""), ced = f.n_ced.value.replace(/\D/g, ""), ct = f.n_cult.value.trim(), haL = Number(String(f.n_ha.value).replace(",", "."));
      if (!agr) return err("Escribe el nombre del agricultor."); if (tel.length < 9) return err("Escribe el celular del agricultor."); if (!ct) return err("Escribe el cultivo.");
      if (!(haL > 0)) return err("Escribe las hectáreas del lote."); if (ced && D.cedulaValida && !D.cedulaValida(ced)) return err("La cédula no es válida: revisa los 10 dígitos o déjala vacía.");
      const tc = sinTilde(ct), cm = cultivos().find((c) => tc === sinTilde(c.nombre) || tc === sinTilde(c.id) || tc.includes(sinTilde(c.nombre)) || tc.includes(sinTilde(c.nombre).split(" ")[0]));
      const ya = agricultoresTec().find((a) => a.nombre && sinTilde(a.nombre) === sinTilde(agr)), n0 = D.lotes().filter((x) => sinTilde(agrLote(x)) === sinTilde(agr)).length;
      return D.guardarLote({ nombre: f.n_lote.value.trim() || "Lote " + (n0 + 1), cultivo_id: cm ? cm.id : null, cultivo_texto: ct, hectareas: haL, provincia: D.sesion.perfil.provincia || null, sector: f.n_sec.value.trim() || null,
        agricultor_nombre: ya ? ya.nombre : agr, agricultor_cedula: ced || (ya && ya.cedula) || null, agricultor_telefono: tel ? f.n_tel.value.trim() : (ya && ya.telefono) || null }); };
    f.addEventListener("submit", (e) => { e.preventDefault();
      if (!f.lote.value) { $("#err").textContent = "Elige el agricultor."; return; }
      if (!esFecha(f.fecha.value) || f.fecha.value < hoy()) { $("#err").textContent = "Elige una fecha desde hoy."; return; }
      let loteId = f.lote.value, nuevoLote = null;
      if (loteId === "__nuevo") { nuevoLote = crearAgricultorNuevo(); if (!nuevoLote) return; loteId = nuevoLote.id; }
      D.guardarRegistros([{ id: nuevoId(), lote_id: loteId, fecha: hoy(), actividad: VISITA, objetivo: "Agendada", observaciones: f.motivo.value.trim() || null, proxima_fecha: f.fecha.value, clima: marcaVisita() }]);
      const lt = nuevoLote || lotes.find((x) => x.id === loteId), tl = lt && String(lt.agricultor_telefono || "").replace(/\D/g, ""), nw = tl ? (tl.startsWith("593") ? tl : tl.startsWith("0") ? "593" + tl.slice(1) : tl.length === 9 ? "593" + tl : tl) : "";
      if (f.avisar && f.avisar.checked && nw) window.open("https://wa.me/" + nw + "?text=" + encodeURIComponent(msgWa("visita", { agricultor: primerNombre(agrLote(lt)), asesor: nombreAsesor(), fecha: fechaMedia(f.fecha.value), motivo: f.motivo.value.trim() ? " (" + f.motivo.value.trim() + ")" : "" })), "_blank", "noopener");
      agDia = f.fecha.value; toast(nuevoLote ? "Agricultor nuevo guardado y visita agendada" : "Visita agendada"); location.hash = "#/agenda"; });
  }

  // Explorador de grupos químicos FRAC · IRAC · HRAC (técnico)
  const grAbiertos = new Set();
  const usosDeProblema = (p) => { const c = sinTilde(p.clasificacion || ""), n = sinTilde(p.nombre);
    if (p.tipo === "enfermedad") return c.includes("amplio") ? ["oo", "de", "as", "ba"] : [["oomic", "oo"], ["deuter", "de"], ["ascomic", "as"], ["basidi", "ba"], ["bacter", "bac"]].filter(([k]) => c.includes(k)).map((x) => x[1]);
    if (/trips/.test(n)) return ["chu", "ras"]; if (/acaro/.test(n)) return ["aca"]; if (/nemat/.test(n)) return ["nem"]; if (/hormiga/.test(n)) return ["hor"];
    if (/babosa/.test(n)) return []; if (/avispa|muruja/.test(n)) return ["mas", "ras"];
    return c.includes("chupador") ? ["chu"] : c.includes("masticador") ? ["mas"] : []; };
  const prodGrupo = (fam, cod) => { const b = { fam, cod: normCod(fam, cod) };
    return (I.c.productos || []).filter((p) => p.activo !== false && codigosProd(p).some((c) => coincideCod(c, b))).sort((a, b2) => a.nombre.localeCompare(b2.nombre)); };
  // por ingrediente: movimiento según propiedades (si hay dato) y el resto (ingestión, preventivo…) según la etiqueta del grupo
  // etiqueta según la fase del hongo que alcanza cada ingrediente: el modo de acción decide si puede curar
  // (ci/cu en grupos.js) y la sistemia hasta dónde: sistémico = «Curativo»; limitado o translaminar = «Preventivo + Curativo inicial»
  const CURA_CORTA = /c[iy]moxanil|ciflufenamid/i; // curación comprobada pero de pocos días, o sin moverse casi
  // antiesporulante con respaldo en la literatura (esporulación en lesiones o acción sobre esporangios)
  const ANTIESP = /dimetomorf|c[iy]moxanil|propamocarb|fluopicolid|difenoconaz|estrobilurin|strobin|kresoxim/i;
  const etqIA = (n, tags, m) => { const ae = ANTIESP.test(n) ? ["ae"] : [];
    if (tags.includes("vf") || !tags.some((t) => t === "ci" || t === "cu")) return tags.filter((t) => t !== "ci" && t !== "cu").concat(ae);
    if (CURA_CORTA.test(n)) return ["pr", "ci"].concat(ae);
    return (m === "si" || m === "ms" ? ["cu"] : m === "sl" || m === "tl" ? ["pr", "ci"] : ["pr"]).concat(ae); };
  const CUANDO = { frac: ["pr", "ci", "cu", "vf", "ae"], irac: ["co", "in", "ih"], hrac: ["pre", "post"] };
  const porIngrediente_ = (fam, x) => { const multi = fam === "frac" && /^M/.test(x.cod), base = (x.porIA || x.ia.replace(/\(.*?\)/g, "").split(", ").map((n) => [n, x.mov]));
    return base.map(([n, tags]) => { const r = propsIA({ ingrediente_activo: n })[0], c = multi ? catIA({ _multi: true }) : r ? catIA(r) : null;
      const m = c ? c.k : tags.includes("si") ? "si" : tags.includes("tl") ? "tl" : "co";
      return { n, m, r, dato: !!(r || multi), ctl: fam === "frac" ? null : window.Grupos.controlIA(fam, n),
        otros: (fam === "frac" ? etqIA(n, tags, m) : fam === "hrac" && window.Grupos.controlIA(fam, n) ? window.Grupos.controlIA(fam, n).momento : tags).filter((t) => CUANDO[fam].includes(t)) }; }); };
  const movGrupo = (m) => (m === "sl" || m === "ms" ? "si" : m);
  // en cada ingrediente, el tipo de plaga por su aparato bucal o el tipo de maleza
  const NOM_CTL = { chu: "Picador-chupador", mas: "Masticador", ras: "Raspador-lamedor", min: "Minador", aca: "Ácaros", hor: "Hormigas", nem: "Nematodos", nsel: "No selectivo", amp: "Amplio espectro", tr: "Total residual" };
  // qué controla y cuándo se aplica un herbicida, según sus ingredientes
  const controlProd = (p) => String(p.ingrediente_activo || "").split("+").map((n) => { const t = sinTilde(n).trim().replace(/^2,4.*/, "2,4-d").replace(/bispyribac/, "bispiribac").replace(/^metsulfuron.*/, "metsulfuron").replace(/^isoxaflutol$/, "isoxaflutole");
    const d = window.Grupos.controlIA("hrac", t); return d ? Object.assign({}, d, { n: n.trim() }) : d; }).filter(Boolean);
  // ¿cumple el ingrediente lo filtrado? "si" · "parcial" · "no"
  const filtroActivo = (fl) => !!(fl && ((fl.usos || []).length || fl.mov || fl.mov2 || fl.cuando));
  const usosIA = (fam, x, y) => (fam === "frac" ? window.Grupos.usosFrac(y.n) || x.usos : y.ctl ? y.ctl.usos : null); // null: sin datos
  function estadoIA(fam, x, y, fl, heredaUso) {
    if (!filtroActivo(fl)) return "si";
    if (fl.mov && movGrupo(y.m) !== fl.mov) return "no";
    if (fl.mov2 && !y.otros.includes(fl.mov2)) return "no";
    if (fl.cuando && !y.otros.includes(fl.cuando)) return "no";
    if (fam === "frac" && window.Grupos.noPara(fl.problema, y.n)) return "no";
    const usos = fl.usos || [], tiene = usosIA(fam, x, y);
    if (!usos.length || !tiene || heredaUso) return "si";
    const hit = usos.filter((u) => tiene.includes(u));
    return !hit.length ? "no" : hit.every((u) => window.Grupos.esParcial(fam, y.n, u) || /parcial/.test((y.ctl && y.ctl.ejemplos && y.ctl.ejemplos[u]) || "")) ? "parcial" : "si";
  }
  const PESO_ESTADO = { si: 0, parcial: 1, no: 2 };
  // dentro de un grupo: del ingrediente más sistémico y curativo al menos (muy sistémico → sistémico → sistémico limitado → translaminar → contacto); empate: más soluble primero
  const RANGO_MOV = { ms: 0, si: 1, sl: 2, tl: 3, co: 4 };
  const rangoMov = (m) => (RANGO_MOV[m] !== undefined ? RANGO_MOV[m] : 5);
  const solDe = (r) => { const v = r && r.solubilidad !== null && r.solubilidad !== undefined && r.solubilidad !== "" ? Number(r.solubilidad) : NaN; return isNaN(v) ? -1 : v; };
  // contacto: primero el de mayor log Kow (se fija mejor en la cera y resiste el lavado) y, si empatan, el menos soluble;
  // cobre y azufre no se comparan por log Kow. Sistémicos y translaminares: el más soluble primero.
  const kowDe = (r) => { const v = r ? r.log_kow : null; return v === null || v === undefined || v === "" || /cobre|copper|cupr|azufre|sulfur/.test(sinTilde(r.ia || "")) ? -99 : Number(v); };
  const solAsc = (r) => { const v = solDe(r); return v < 0 ? 1e12 : v; };
  const porSistemia = (a, b) => rangoMov(a.m) - rangoMov(b.m) || (a.m === "co" ? kowDe(b.r) - kowDe(a.r) || solAsc(a.r) - solAsc(b.r) : solDe(b.r) - solDe(a.r));
  // propiedades del ingrediente del producto que pertenece al grupo sugerido (en mezclas no cuenta el de otro grupo)
  function sisDe(p, g, cuando) {
    let ias = String(p.ingrediente_activo || "").split(/\s*\+\s*/).filter(Boolean);
    const cods = codigosProd(p), m = g && String(g.c || "").match(/^(FRAC|IRAC|HRAC) (.+)$/);
    if (m && ias.length === cods.length) { const b = { fam: m[1].toLowerCase(), cod: normCod(m[1].toLowerCase(), m[2]) }, mias = ias.filter((_, k) => coincideCod(cods[k], b)); if (mias.length) ias = mias; }
    else if (g && g.re) { const mias = ias.filter((x) => g.re.test(sinTilde(x))); if (mias.length) ias = mias; }
    const rs = propsIA({ ingrediente_activo: ias.join(" + ") }).map((r) => { const c = catIA(Object.assign({}, r, { _multi: esMultiIA(p, r) })); return c ? { m: c.k, r } : null; }).filter(Boolean);
    return rs.length ? rs.sort(cuando === "pre" ? porSuelo : porSistemia)[0] : { m: "", r: null };
  }
  // herbicidas de preemergencia: el residual en suelo lo da el Koc (más alto = más se queda en el suelo); sin dato, al final
  const kocDe = (r) => { const v = r ? (r.koc !== null && r.koc !== undefined && r.koc !== "" ? r.koc : r.kfoc) : null; const n = v === null || v === undefined || v === "" ? NaN : Number(v); return isNaN(n) ? -1 : n; };
  const porSuelo = (a, b) => kocDe(b.r) - kocDe(a.r);
  // ingredientes del grupo con su estado: primero los que cumplen, luego parciales y al final los que no
  function iasFiltradas(fam, x, fl) {
    const ias = porIngrediente_(fam, x), usos = (fl && fl.usos) || [];
    // grupo sugerido por eficacia aunque ningún ingrediente figure con ese uso: no se atenúa por uso
    const hereda = !!(fl && fl.sugerido) && !ias.some((y) => { const t = usosIA(fam, x, y); return t && usos.some((u) => t.includes(u)); });
    const sinOrden = !!(fl && fl.cuando === "pre"); // preemergencia: por Koc (persistencia en suelo)
    return ias.map((y, i) => Object.assign(y, { est: estadoIA(fam, x, y, fl, hereda), i, hereda })).sort((a, b) => PESO_ESTADO[a.est] - PESO_ESTADO[b.est] || (sinOrden ? porSuelo(a, b) : porSistemia(a, b)) || a.i - b.i);
  }
  // productos del grupo cuyo ingrediente de ESE grupo cumple lo filtrado
  function prodCumple(fam, x, p, fl, hereda) {
    if (!filtroActivo(fl)) return true;
    const ias = String(p.ingrediente_activo || "").split("+").map((n) => n.trim()).filter(Boolean), cods = codigosProd(p).filter((c) => c.startsWith(fam + " "));
    const b = { fam, cod: normCod(fam, x.cod) };
    let mias = ias.length === codigosProd(p).length ? ias.filter((_, k) => coincideCod(codigosProd(p)[k], b)) : ias;
    if (!mias.length || !cods.length) mias = ias;
    if (!mias.length) return true;
    return mias.some((n) => { const k = sinTilde(n).replace(/^2,4.*/, "2,4-d").replace(/bispyribac/, "bispiribac").replace(/^metsulfuron.*/, "metsulfuron").replace(/^isoxaflutol$/, "isoxaflutole");
      const y = porIngrediente_(fam, { cod: x.cod, porIA: [[k, x.mov]], ia: k, mov: x.mov })[0];
      return estadoIA(fam, x, y, fl, hereda) !== "no"; });
  }
  // tarjeta desplegable de un grupo químico: la usan «Grupos químicos» y «Buscar problema»
  const contarCtl = (us) => us.filter((u) => u !== "amp" && u !== "tr"); // «amplio espectro» y «total residual» son etiquetas, no tipos de maleza
  function filaIA(fam, y, o) {
    const usos = o.usos || [], nomUso = (f, u) => (f.usos.find((z) => z[0] === u) || [u, u])[1];
    return `<div class="gr-ia${y.est === "no" ? " no" : ""}"><span>${o.n ? `<i class="gf-n" style="margin-right:6px">${o.n}</i>` : ""}<b>${h(y.n)}</b>${y.est === "parcial" ? ' <span class="pill ambar">Parcial</span>' : ""}${y.r ? ` <span class="gr-prop">log Kow ${fmtProp(y.r.log_kow)} · Solubilidad ${fmtSol(y.r.solubilidad)} · pKa ${h(y.r.pka || "—")} · Koc ${fmtProp(y.r.koc)}${y.r.kfoc ? " · Kfoc " + fmtProp(y.r.kfoc) : ""}</span>` : ""}</span><span class="chips" style="gap:4px"><span class="pill ${o.mov === movGrupo(y.m) ? "verde" : CAT_IA[y.m][0]}">${CAT_IA[y.m][1]}</span>${y.m !== "co" && y.r && viaIA(y.r) ? `<span class="pill ${viaIA(y.r)[0]}">${viaIA(y.r)[1]}</span>` : ""}${y.otros.map((t) => `<span class="pill gris">${h(fam.id === "irac" ? "Por " + window.Grupos.mov[t].toLowerCase() : window.Grupos.mov[t])}</span>`).join("")}${y.dato ? "" : `<span class="mini">sin datos en la base</span>`}</span>${y.ctl ? ctlDet(contarCtl(y.ctl.usos).length === 1 ? (NOM_CTL[contarCtl(y.ctl.usos)[0]] || nomUso(fam, contarCtl(y.ctl.usos)[0])) : contarCtl(y.ctl.usos).length + (fam.id === "irac" ? " tipos de plaga" : fam.id === "hrac" ? " tipos de maleza" : " grupos"), y.ctl.usos.map((u) => `<span class="pill ${usos.includes(u) ? "verde" : "gris"}">${h((NOM_CTL[u] || nomUso(fam, u)) + (y.ctl.ejemplos ? " (" + y.ctl.ejemplos[u] + ")" : ""))}</span>`).join("")) : ""}${y.ctl && y.ctl.nota ? `<span class="gr-cult"><b>Cultivo o uso:</b> ${h(y.ctl.nota)}</span>` : ""}</div>`;
  }
  // ---------------- buscador de Consultas: moléculas, grupos, códigos y etiquetas de toda la base FRAC · IRAC · HRAC
  // forma de comparar nombres: fitóftora = phytophthora, azoxistrobin = azoxistrobina
  const ING = [[/\bcopper\b/g, "cobre"], [/\bsul(ph|f)ur\b/g, "azufre"], [/\boxychloride\b/g, "oxicloruro"], [/\bhydroxide\b/g, "hidroxido"], [/\bphosphorous acid\b/g, "acido fosforoso"], [/\btea tree\b/g, "arbol de te"]];
  const normMol = (t) => ING.reduce((v, [re, es]) => v.replace(re, es), sinTilde(t)).replace(/ph/g, "f").replace(/th/g, "t").replace(/ch(?=[lr])/g, "c").replace(/h/g, "").replace(/c(?=[eiy])/g, "s").replace(/y/g, "i").replace(/z/g, "s").replace(/v/g, "b").replace(/\bs(?=[ptm])/g, "es").replace(/([a-z])\1+/g, "$1").replace(/[^a-z0-9]+/g, " ").trim().replace(/([a-z]{4,})[aoe]\b/g, "$1");
  let idxMol = null;
  const moleculas = () => idxMol || (idxMol = window.Grupos.familias.flatMap((f) => f.grupos.flatMap((x) =>
    (x.porIA ? x.porIA.map((y) => y[0]) : x.ia.replace(/\(.*?\)/g, "").split(", ")).map((n) => {
      const alias = (x.ia.split(", ").find((z) => z.startsWith(n.trim() + " (")) || "").replace(/^[^(]*\(|\)$/g, "");
      return { f, x, n: n.trim(), claves: [n, alias].filter(Boolean).map(normMol) }; }))));
  function buscarMoleculas(q, conErrores) {
    const t = normMol(q); if (t.length < 4) return [];
    const todas = moleculas(), exactas = todas.filter((m) => m.claves.includes(t));
    if (exactas.length) return exactas;
    const inicio = todas.filter((m) => m.claves.some((c) => c.startsWith(t) || c.split(" ").some((w) => w.length > 3 && w.startsWith(t))));
    if (inicio.length || !conErrores || t.length < 5) return inicio;
    let min = 9, out = [];
    todas.forEach((m) => m.claves.forEach((c) => { if (c[0] !== t[0]) return; const d = L.distancia(t, c); if (d > (t.length >= 8 ? 2 : 1) || d > min) return;
      if (d < min) { min = d; out = []; } if (!out.includes(m)) out.push(m); }));
    return out;
  }
  const tieneIA = (p, n) => String(p.ingrediente_activo || "").split("+").some((i) => { const a = normMol(i), b = normMol(n); return a && (a === b || a.startsWith(b + " ") || b.startsWith(a + " ")); });
  // problemas de los manuales en los que se sugiere el grupo (y, en IRAC y HRAC, que la molécula controle)
  function problemasDeMolecula(m, y) {
    const cod = m.f.titulo + " " + m.x.cod, vistos = new Set();
    return (I.c.problemas || []).filter((p) => {
      if (!/^(plaga|enfermedad|maleza)$/.test(p.tipo) || /amplio espectro|desinfecc/i.test(p.nombre)) return false;
      if (p.tipo !== { frac: "enfermedad", irac: "plaga", hrac: "maleza" }[m.f.id]) return false;
      const maleza = m.f.id === "hrac" ? sinTilde(p.clasificacion + " " + p.nombre) : "";
      const sirve = m.f.id === "hrac" ? !!y.ctl && (y.ctl.usos.includes("nsel") || (/hoja ancha/.test(maleza) && y.ctl.usos.includes("anc")) || (/gramin/.test(maleza) && y.ctl.usos.includes("gra")) || (/cyperus|ciperac|coquito/.test(maleza) && y.ctl.usos.includes("cyp")))
        : L.gruposDelProblema(conClase(p)).some((g) => g.c === cod) && (!y.ctl || usosDeProblema(p).some((u) => y.ctl.usos.includes(u)));
      const k = sinTilde(p.nombre); if (!sirve || vistos.has(k)) return false; vistos.add(k); return true;
    }).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }
  const itemProd = (p) => `<a class="item" href="${productoHref(p.id)}"><div class="tx"><b>${h(p.nombre)}</b><span>${h([p.ingrediente_activo, p.grupo].filter(Boolean).join(" · "))}</span></div>${ic.flecha}</a>`;
  function fichaMolecula(m) {
    const { f, x, n } = m, y = porIngrediente_(f.id, x).find((z) => z.n.trim() === n) || porIngrediente_(f.id, x)[0];
    const delGrupo = prodGrupo(f.id, x.cod), con = delGrupo.filter((p) => tieneIA(p, n)), probs = problemasDeMolecula(m, y);
    const nomUso = (u) => (f.usos.find((z) => z[0] === u) || [u, u])[1];
    const enlace = (p) => `<a class="item" href="#/buscar?p=${h(p.id)}"><div class="tx"><b>${h(p.nombre)}</b></div>${ic.flecha}</a>`;
    return `<div class="card gr-item gr-mol"><div style="display:flex;gap:10px;align-items:center;padding:12px"><span class="gr-cod ${f.id}">${h(x.cod)}</span><span class="gr-tx"><b>${h(n.charAt(0).toUpperCase() + n.slice(1))}</b><small>${h(f.titulo)} ${h(x.cod)} · ${h(x.nombre)}</small></span></div>
      <div class="gr-det">
        <div><small>Mecanismo de acción</small>${h(x.sitio)}</div>
        ${x.usos.length && !y.ctl ? ctlDet(resumenGrupo(f, x), chipsControla(f, x, null, nomUso)) : ""}
        <div><small>Cómo actúa</small>${filaIA(f, y, {})}</div>
        ${(() => { const ord = iasFiltradas(f.id, x, null), k = ord.findIndex((z) => z.n.trim() === y.n.trim()); return ord.length > 1 && k >= 0 ? `<div><small>Posición en su grupo</small><b>${k + 1} de ${ord.length}</b> · del más sistémico y curativo al menos</div>` : ""; })()}
        ${x.riesgo ? `<div><small>Riesgo de resistencia</small>${h(x.riesgo)}</div>` : ""}
        <div><small>En nuestro portafolio</small>${con.length ? con.map(itemProd).join("") : `<span class="mini">No tenemos un producto con este ingrediente activo.</span>`}
          ${!con.length && delGrupo.length ? `<details class="otras"><summary class="etq">Del mismo grupo (${delGrupo.length})</summary>${delGrupo.map(itemProd).join("")}</details>` : ""}</div>
        <div><small>Problemas de los manuales</small>${probs.slice(0, 5).map(enlace).join("") || `<span class="mini">Ninguno asociado todavía.</span>`}
          ${probs.length > 5 ? `<details class="otras"><summary class="etq">Ver más (${probs.length - 5})</summary>${probs.slice(5).map(enlace).join("")}</details>` : ""}</div>
        <button type="button" class="btn sec" data-grupo="${f.id}|${h(x.cod)}">Ver el grupo completo</button>
      </div></div>`;
  }
  const botonMol = (m) => `<button type="button" class="item" data-mol="${h(m.n)}" style="text-align:left;width:100%"><div class="tx"><b>${h(m.n.charAt(0).toUpperCase() + m.n.slice(1))}</b><span>${h(m.f.titulo + " " + m.x.cod + " · " + m.x.nombre)}</span></div>${ic.flecha}</button>`;
  // devuelve el bloque para lo escrito: molécula(s), grupo o código, o etiqueta (sistémico, translaminar, curativo…)
  function buscarBaseTec(q, conErrores) {
    const t = sinTilde(q).trim(), G = window.Grupos, tit = (x) => `<div class="mini" style="margin-top:6px;color:var(--verde)"><b>${x}</b></div>`;
    const grupos = G.familias.flatMap((f) => f.grupos.map((x) => ({ f, x })));
    const tarjetas = (lista) => lista.slice(0, 6).map(({ f, x }) => tarjetaGrupo(f, x, { global: true, pref: "q" })).join("");
    const cb = codigoBuscado(q);
    if (cb) { const l = grupos.filter(({ f, x }) => f.id === cb.fam && (!cb.cod || coincideCod(normCod(f.id, x.cod), cb)));
      return cb.cod && l.length ? tit("Grupo químico") + tarjetas(l) : ""; }
    if (/^(cobre|copper|cupric)/.test(t)) { const l = grupos.filter(({ f, x }) => f.id === "frac" && x.cod === "M01"); if (l.length && t.split(" ").length === 1) return tit("Grupo químico") + tarjetas(l); }
    const mol = buscarMoleculas(q, false);
    if (mol.length) return mol.length <= 2 ? tit("Ingrediente activo") + mol.map(fichaMolecula).join("") : tit(`Ingredientes activos (${mol.length})`) + mol.slice(0, 10).map(botonMol).join("");
    if (t.length >= 4) {
      const nombre = normMol(q), porNombre = grupos.filter(({ x }) => normMol(x.nombre).split(" ").some((w) => w.startsWith(nombre)) || normMol(x.nombre).startsWith(nombre));
      if (porNombre.length) return tit(`Grupos químicos (${porNombre.length})`) + tarjetas(porNombre);
    }
    // etiquetas: movimiento, cuándo aplicar, cómo llega a la plaga
    const pal = t.replace(/^por /, "").replace(/pre ?emergente/, "preemergente").replace(/post? ?emergente/, "posemergente");
    const igual = Object.keys(G.mov).filter((k) => sinTilde(G.mov[k]) === pal);
    const claves = igual.length ? igual : pal.length >= 5 ? Object.keys(G.mov).filter((k) => sinTilde(G.mov[k]).replace(/-/g, "").startsWith(pal.replace(/-/g, ""))) : [];
    if (claves.length) {
      const l = moleculas().filter((m) => { const y = porIngrediente_(m.f.id, m.x).find((z) => z.n.trim() === m.n);
        return y && claves.some((k) => (["si", "tl", "co"].includes(k) && movGrupo(y.m) === k) || y.otros.includes(k)); });
      if (l.length) return tit(`Con la etiqueta «${h(G.mov[claves[0]])}» (${l.length} ingredientes)`) + `${l.slice(0, 8).map(botonMol).join("")}${l.length > 8 ? `<details class="otras"><summary class="etq">Ver todos (${l.length - 8} más)</summary>${l.slice(8).map(botonMol).join("")}</details>` : ""}`;
    }
    const cerca = conErrores ? buscarMoleculas(q, true) : [];
    return cerca.length ? tit("¿Quisiste decir…?") + (cerca.length === 1 ? fichaMolecula(cerca[0]) : cerca.slice(0, 6).map(botonMol).join("")) : "";
  }
  function conectarBase() {
    $$("#consultaRes [data-mol]").forEach((b) => b.addEventListener("click", () => { const inp = $("#consulta"); inp.value = ui.consulta = b.dataset.mol; guardarUI(); pintarConsulta(inp.value); window.scrollTo(0, 0); }));
    $$("#consultaRes [data-grupo]").forEach((b) => b.addEventListener("click", () => { const [fam, cod] = b.dataset.grupo.split("|");
      ui.gr = { fam, uso: "", mov: "", mov2: "", txt: fam.toUpperCase() + " " + cod, solo: false }; grAbiertos.add(fam + cod); location.hash = "#/grupos"; }));
  }
  // «Controla» de un grupo FRAC: si cubre los 4 grupos de hongos (estrobilurinas y multisitios) va una sola etiqueta
  const chipsControla = (f, x, usos, nomUso) => { const base = ["oo", "de", "as", "ba"], todos = f.id === "frac" && base.every((u) => x.usos.includes(u)), sel = (u) => (usos || []).includes(u);
    if (!todos) return x.usos.map((u) => `<span class="pill ${usos ? (sel(u) ? "verde" : "gris") : "gris"}">${h(nomUso(u))}</span>`).join("");
    return `<span class="pill ${usos ? (base.some(sel) ? "verde" : "gris") : "gris"}" title="Oomicetos, deuteromicetos, ascomicetos y basidiomicetos">Todos los grupos de hongos</span>` + x.usos.filter((u) => !base.includes(u)).map((u) => `<span class="pill ${usos ? (sel(u) ? "verde" : "gris") : "gris"}">${h(nomUso(u))}</span>`).join(""); };
  // «Controla» plegable: una línea con el resumen y la flecha; al tocarla salen todas las etiquetas
  const ctlDet = (resumen, chips) => `<details class="ctl-det"><summary><b>Controla</b><span class="ctl-res">${h(resumen)}</span></summary><div class="chips" style="gap:4px;margin-top:8px">${chips}</div></details>`;
  const resumenGrupo = (f, x) => { const n = contarCtl(x.usos).length, nom = (u) => (f.usos.find((z) => z[0] === u) || [u, u])[1];
    if (f.id === "frac" && ["oo", "de", "as", "ba"].every((u) => x.usos.includes(u))) return x.usos.includes("bac") ? "Hongos y bacterias" : "Todos los grupos de hongos";
    return n === 1 ? nom(contarCtl(x.usos)[0]) : n + (f.id === "frac" ? " grupos" : f.id === "irac" ? " tipos de plaga" : " tipos de maleza"); };
  function tarjetaGrupo(fam, x, o) {
    o = o || {};
    const usos = o.usos || [], k = (o.pref || "") + fam.id + x.cod, fl = o.filtro, activo = filtroActivo(fl);
    const ias = iasFiltradas(fam.id, x, fl), hereda = !!(ias[0] && ias[0].hereda);
    // en «Buscar problema» los productos del grupo siguen el mismo orden que la lista de abajo
    const posLista = (p) => { const i = (o.orden || []).indexOf(String(p.id)); return i < 0 ? 999 : i; };
    const todos = (o.prods || prodGrupo(fam.id, x.cod)).filter((p) => !o.tope || cabeEnTope(p, null)), ordenG = fl && fl.cuando === "pre" ? porSuelo : porSistemia, gP = { c: fam.id.toUpperCase() + " " + x.cod },
      prods = todos.filter((p) => prodCumple(fam.id, x, p, fl, hereda)).sort((a, b) => posLista(a) - posLista(b) || ordenG(sisDe(a, gP, fl && fl.cuando), sisDe(b, gP, fl && fl.cuando)) || a.nombre.localeCompare(b.nombre)), fuera = todos.length - prods.length;
    const atenua = activo && ias.some((y) => y.est !== "si"), nSi = ias.filter((y) => y.est !== "no").length;
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const listaIA = !atenua ? h(ias.map((y) => cap(y.n)).join(", ")) : `<span class="ias-chips">${ias.map((y) => `<span class="ia-chip ${y.est}">${h(cap(y.n))}${y.est === "parcial" ? " · parcial" : ""}</span>`).join("")}</span>`;
    const resumenIA = atenua ? ias.filter((y) => y.est !== "no").slice(0, 3).map((y) => cap(y.n) + (y.est === "parcial" ? " (parcial)" : "")).join(", ") : ias.slice(0, 3).map((y) => cap(y.n)).join(", ");
    const nomUso = (f, u) => (f.usos.find((z) => z[0] === u) || [u, u])[1];
    return `<details class="card gr-item" data-k="${h(k)}" ${grAbiertos.has(k) ? "open" : ""}><summary>${o.num ? `<i class="gf-n">${o.num}</i>` : ""}<span class="gr-cod ${fam.id}">${h(x.cod)}</span><span class="gr-tx"><b>${h(x.nombre)}</b><small>${o.global ? h(fam.titulo) + " · " : ""}${h(resumenIA)}</small></span>${prods.length ? `<span class="pill verde">${prods.length}</span>` : ""}</summary>
          <div class="gr-det">
            <div><small>Mecanismo de acción</small>${h(x.sitio)}</div>
            <div><small>Ingredientes activos${atenua ? ` · ${nSi} de ${ias.length} cumplen el filtro` : ""}</small>${listaIA}</div>
            ${x.usos.length && fam.id === "frac" ? ctlDet(resumenGrupo(fam, x), chipsControla(fam, x, usos, (u) => nomUso(fam, u))) : ""}
            ${(() => { const vis = activo ? ias.filter((y) => y.est !== "no") : ias; return `<details class="ctl-det ias-det"><summary><b>Cómo actúa cada ingrediente</b><span class="ctl-res">${vis.length} ${vis.length === 1 ? "ingrediente" : "ingredientes"}</span></summary><div class="ias-lista">${vis.map((y, k) => filaIA(fam, y, Object.assign({}, o, { n: y.est === "no" ? 0 : k + 1 }))).join("")}</div></details>`; })()}
            ${x.riesgo ? `<div><small>Riesgo de resistencia</small>${h(x.riesgo)}</div>` : ""}
            <div><small>En nuestro portafolio</small>${prods.length ? prods.map((p) => `<a class="item" href="${productoHref(p.id)}"><div class="tx"><b>${h(p.nombre)}</b><span>${h([p.ingrediente_activo, p.grupo].filter(Boolean).join(" · "))}</span></div>${ic.flecha}</a>`).join("") : fuera ? "" : "Sin producto en este grupo."}${fuera ? `<span class="mini">${fuera === 1 ? "1 producto del grupo no cumple" : fuera + " productos del grupo no cumplen"} el filtro.</span>` : ""}</div>
          </div></details>`;
  }
  function vGrupos() {
    const G = window.Grupos, est = ui.gr = Object.assign({ fam: "frac", uso: "", mov: "", txt: "", solo: false }, ui.gr || {});
    if (!est.mov2) est.mov2 = "";
    const EJES = { frac: [["Movimiento en la planta", ["co", "tl", "si"]], ["¿Cuándo aplicarlo?", ["pr", "ci", "cu", "ae"]]], irac: [["Movimiento en la planta", ["co", "tl", "si"]], ["¿Cómo llega a la plaga?", ["co", "in", "ih"]]], hrac: [["Movimiento en la planta", ["co", "tl", "si"]], ["¿Cuándo aplicarlo?", ["pre", "post"]]] };
    const nomMov = (m) => G.mov[m];
    const fam = G.familias.find((f) => f.id === est.fam) || G.familias[0];
    const icoFam = { frac: IC.enfermedad, irac: IC.plaga, hrac: IC.maleza };
    // problemas de los manuales, sin repetir, según la familia
    const vistos = new Set(), tipo = fam.id === "frac" ? "enfermedad" : "plaga";
    const probs = fam.id === "hrac" ? [] : (I.c.problemas || []).filter((p) => p.tipo === tipo && usosDeProblema(p).length && !/amplio espectro|desinfecc/i.test(p.nombre) && !vistos.has(sinTilde(p.nombre)) && vistos.add(sinTilde(p.nombre))).sort((a, b) => a.nombre.localeCompare(b.nombre));
    const prob = /^p:/.test(est.uso) ? probs.find((p) => "p:" + p.id === est.uso) : null;
    let usos = prob ? usosDeProblema(prob) : est.uso && !/^p:/.test(est.uso) ? [est.uso] : [];
    const opt = (v, t, s) => `<option value="${h(v)}" ${s === v ? "selected" : ""}>${h(t)}</option>`;
    pintar(`${barra("Grupos químicos", "Ingredientes activos y modo de acción", "#/consultas")}
      <main class="cont op2-cont">
        <div class="gr-fam" role="group" aria-label="Familia">${G.familias.map((f) => `<button type="button" data-fam="${f.id}" class="${f.id === fam.id ? "sel" : ""}" aria-pressed="${f.id === fam.id}">${icoFam[f.id]}<b>${f.titulo}</b><small>${f.sub}</small></button>`).join("")}</div>
        <input id="grTxt" class="op2-input" type="search" autocomplete="off" placeholder="Código, grupo o ingrediente activo…" value="${h(est.txt)}">
        <label class="campo">¿Qué quieres controlar?<select id="grUso">${opt("", "Todo", est.uso)}<optgroup label="Por tipo">${fam.usos.map(([k, t]) => opt(k, t, est.uso)).join("")}</optgroup>${probs.length ? `<optgroup label="Problema del manual">${probs.map((p) => opt("p:" + p.id, p.nombre, est.uso)).join("")}</optgroup>` : ""}</select></label>
        <div class="grid2">${EJES[fam.id].map(([tit, ops], k) => `<label class="campo">${tit}<select id="grMov${k ? "2" : ""}">${opt("", "Todos", k ? est.mov2 : est.mov)}${ops.map((m) => opt(m, nomMov(m), k ? est.mov2 : est.mov)).join("")}</select></label>`).join("")}</div>
        <label class="gr-solo"><input type="checkbox" id="grSolo" ${est.solo ? "checked" : ""}> Solo grupos con producto del portafolio</label>
        ${prob ? `<span class="mini" id="grNota"><b>${h(prob.nombre)}</b>: ${h(prob.clasificacion)}. ${fam.id === "frac" || clasesProblema(prob).length ? "Grupos en orden de eficacia, como en «Buscar problema»" : "Grupos orientativos según el tipo"}; confirma en la etiqueta.</span>` : ""}
        <span class="mini" id="grInfo"></span>
        ${fam.id === "frac" ? LEY_CUANDO : fam.id === "irac" ? LEY_LLEGA : ""}
        <div id="grLista" style="display:flex;flex-direction:column;gap:8px"></div>
        <span class="mini">Usos y formas de acción orientativos; varían según el ingrediente. Manda la etiqueta del producto. Fuentes: FRAC, IRAC y HRAC.</span>
      </main>`, "consultas");
    const dibujar = () => {
      const t = sinTilde(est.txt).trim();
      // al escribir se busca en FRAC, IRAC y HRAC a la vez (salvo que después se elija un filtro)
      const global = !!t && !est.uso && !est.mov && !est.mov2;
      const cb = t ? codigoBuscado(est.txt) || (/^\d{1,2}(\.\d)?$/.test(t) ? { fam: "", cod: t } : null) : null;
      // al escribir un ingrediente activo se muestra solo su ficha (con la etiqueta de su grupo), no la tarjeta del grupo
      const mol = global && !cb && !/^(cobre|copper|cupric)/.test(t) ? buscarMoleculas(est.txt, false) : [];
      if (mol.length) {
        $$("[data-fam]").forEach((b) => { b.classList.remove("sel"); b.setAttribute("aria-pressed", "false"); });
        $("#grInfo").textContent = mol.length === 1 ? "1 ingrediente activo" : mol.length + " ingredientes activos";
        $("#grLista").innerHTML = mol.length <= 2 ? mol.map(fichaMolecula).join("") : mol.slice(0, 10).map(botonMol).join("");
        $$("#grLista [data-mol]").forEach((b) => b.addEventListener("click", () => { est.txt = b.dataset.mol; $("#grTxt").value = est.txt; guardarUI(); dibujar(); window.scrollTo(0, 0); }));
        $$("#grLista [data-grupo]").forEach((b) => b.addEventListener("click", () => { const [fm, cod] = b.dataset.grupo.split("|"); est.txt = fm.toUpperCase() + " " + cod; grAbiertos.add(fm + cod); $("#grTxt").value = est.txt; guardarUI(); dibujar(); window.scrollTo(0, 0); }));
        return;
      }
      const propio = (f, x) => { if (!t) return true;
        if (cb) { const c = normCod(f.id, x.cod); if (cb.fam && cb.fam !== f.id) return false; if (!cb.cod) return true; const b = cb.fam ? cb : { fam: f.id, cod: normCod(f.id, cb.cod) }; return c === b.cod || coincideCod(c, b); }
        return sinTilde([x.cod, x.nombre, x.sitio, x.ia, x.mov.map((m) => G.mov[m]).join(" "), prodGrupo(f.id, x.cod).map((p) => p.nombre).join(" ")].join(" ")).includes(t); };
      // ingrediente escrito como en el producto: en las mezclas se toma solo el grupo que corresponde a ese ingrediente
      const porIngrediente = (f, x) => prodGrupo(f.id, x.cod).some((p) => { const ias = String(p.ingrediente_activo || "").split("+"), cods = codigosProd(p), c = normCod(f.id, x.cod);
        return ias.some((ia, k) => ia.trim() && coincideBusqueda(t, sinTilde(ia)) && (ias.length !== cods.length || coincideCod(cods[k], { fam: f.id, cod: c }))); });
      const fams = global ? G.familias : [fam];
      const filtroDe = (f, x) => ({ usos, mov: est.mov, mov2: est.mov2, problema: prob ? prob.nombre : "", sugerido: (f.id === "frac" && orden.includes(x.cod)) || (f.id === "irac" && ordenI.includes(x.cod)) });
      const hayPropio = !t || cb || G.familias.some((f) => f.grupos.some((x) => propio(f, x)));
      const coincide = (f, x) => (hayPropio ? propio(f, x) : porIngrediente(f, x));
      // enfermedades: los mismos grupos y el mismo orden que la clasificación de «Buscar problema»
      const codigos = (gs) => gs.map((g) => { const d = fichaDeGrupo(g); return d && d.f.id === "frac" ? d.x.cod : null; }).filter(Boolean);
      const porClase = fam.id === "frac" && prob ? codigos(L.gruposDelProblema(conClase(prob))) : null;
      const clase = prob && fam.id === "frac" ? clasesProblema(prob)[0] : fam.id === "frac" ? (TIPOS_BUSCA.enfermedad.find(([k]) => USO_CLASE[k][0] === est.uso) || [])[0] : null;
      const orden = porClase || (clase ? codigos(L.CLASES[clase].grupos) : []);
      // insectos y ácaros: grupos ordenados del más al menos eficiente según el tipo de plaga elegido (o el problema del manual)
      const claseI = fam.id === "irac" ? (prob ? clasesProblema(prob)[0] : ({ chu: "Picador-chupador", mas: "Masticador", ras: "Masticador-lamedor", aca: "Picador-chupador (quelíceros)", nem: "Picador-chupador (estilete)" })[est.uso]) : null;
      const gI = claseI && L.CLASES[claseI] ? (prob ? L.gruposDelProblema(conClase(prob)) : L.CLASES[claseI].grupos) : [];
      const ordenI = gI.map((g) => { const d = fichaDeGrupo(g); return d && d.f.id === "irac" ? d.x.cod : null; }).filter(Boolean);
      const conMulti = clase !== "Bacteria";
      let lista = fams.flatMap((f) => f.grupos.filter((x) => (porClase && f.id === "frac" ? porClase.includes(x.cod) || (conMulti && /^M/.test(x.cod)) : coincide(f, x) && iasFiltradas(f.id, x, filtroDe(f, x)).some((y) => y.est !== "no")) && (!est.solo || prodGrupo(f.id, x.cod).length)).map((x) => ({ f, x })));
      const pos = (x) => { const i = x.f.id === "frac" ? orden.indexOf(x.x.cod) : x.f.id === "irac" ? ordenI.indexOf(x.x.cod) : -1; return i < 0 ? 999 : i; };
      if (orden.length || ordenI.length) lista = lista.slice().sort((a, b) => pos(a) - pos(b));
      const nomUso = (f, u) => (f.usos.find((x) => x[0] === u) || [u, u])[1];
      $$("[data-fam]").forEach((b) => { const s = !global && b.dataset.fam === fam.id; b.classList.toggle("sel", s); b.setAttribute("aria-pressed", s); });
      $("#grInfo").textContent = lista.length + (lista.length === 1 ? " grupo" : " grupos") + (global ? " en FRAC, IRAC y HRAC" : "") + (!global && (orden.length || ordenI.length) ? " · del más al menos eficiente" : "");
      $("#grLista").innerHTML = lista.map(({ f, x }, i) => tarjetaGrupo(f, x, { usos, mov: est.mov, filtro: filtroDe(f, x), global, num: !global && (orden.length || ordenI.length) && pos({ f, x }) < 999 ? i + 1 : 0 })).join("")
        || `<div class="vacio">${t ? "Ningún grupo coincide con lo que escribiste." : "Ningún grupo coincide. Cambia los filtros."}</div>`;
      $$(".gr-item").forEach((d) => d.addEventListener("toggle", () => { if (d.open) grAbiertos.add(d.dataset.k); else grAbiertos.delete(d.dataset.k); }));
      const gl = $("#grLista"); paginar(gl, [...gl.children].filter((x) => x.classList.contains("gr-item")), t ? 999 : ui.grLim || 12, () => { ui.grLim = (ui.grLim || 12) + 12; dibujar(); });
    };
    const re = (c) => { const y = window.scrollY; Object.assign(est, c); guardarUI(); vGrupos(); window.scrollTo(0, y); };
    $$("[data-fam]").forEach((b) => b.addEventListener("click", () => re({ fam: b.dataset.fam, uso: "", mov: "", mov2: "", txt: "" })));
    $("#grUso").addEventListener("change", (e) => re({ uso: e.target.value }));
    $("#grMov").addEventListener("change", (e) => re({ mov: e.target.value }));
    $("#grMov2").addEventListener("change", (e) => re({ mov2: e.target.value }));
    $("#grSolo").addEventListener("change", (e) => re({ solo: e.target.checked }));
    let tq; $("#grTxt").addEventListener("input", (e) => { clearTimeout(tq);
      // al escribir, los filtros vuelven a «todo»
      Object.assign(est, { txt: e.target.value, uso: "", mov: "", mov2: "", solo: false }); $("#grUso").value = ""; $("#grMov").value = ""; $("#grMov2").value = ""; $("#grSolo").checked = false; usos = []; const n = $("#grNota"); if (n) n.remove();
      guardarUI(); tq = setTimeout(() => { if ($("#grLista")) dibujar(); }, 200); });
    dibujar();
  }

  // ---------------- Nutrición de la planta: fichas por elemento y diagnóstico por síntomas ----------------
  function vNutricion() {
    const N = window.Nutri, est = ui.nu = Object.assign({ tab: "dx", donde: "", que: [], cult: "" }, ui.nu || {}); est.cult = "";
    const CULT = [["pitahaya", "Pitahaya"], ["cacao", "Cacao"], ["maiz", "Maíz"], ["malanga", "Malanga"]];
    const nomDonde = { vie: "Hojas viejas (abajo)", med: "Hojas medias", jov: "Hojas jóvenes (arriba)" };
    const prodPorNombre = (nom) => (I.c.productos || []).find((p) => sinTilde(p.nombre) === sinTilde(nom));
    const movPl = (n) => { const m = n.pl.mov.split("(")[0].trim().toLowerCase(); return m.charAt(0).toUpperCase() + m.slice(1) + " en la planta"; };
    const ab = est.ab = est.ab || {}; let cur = "";
    const abre = (k, d) => (ab[k] !== undefined ? ab[k] : d) ? "open" : "";
    const seccion = (tit, res, cuerpo, abierto) => `<details class="ctl-det nu-sec" data-k="${cur}|${tit}" ${abre(cur + "|" + tit, abierto)}><summary><b>${tit}</b><span class="ctl-res">${h(res)}</span></summary><div class="nu-cuerpo">${cuerpo}</div></details>`;
    function tarjeta(n, o) {
      o = o || {}; cur = n.id;
      const mec = n.abs.mec.map(([c, t]) => `<span class="pill ${t === "p" ? "verde" : "gris"}">${h(N.MEC[c])}${t === "p" ? " · principal" : ""}</span>`).join("");
      const prods = n.corr.prods.map(prodPorNombre).filter(Boolean);
      const cultivos = CULT.map(([k, t]) => `<p><b>${t}:</b> ${h(n.cult[k])}</p>`).join("");
      const donde = n.def.donde.map((d) => nomDonde[d]).join(" y ");
      return `<details class="card gr-item nu-card" data-k="${n.id}" data-b="${h(sinTilde([n.sim, n.nombre, n.ion].join(" ")))}" ${abre(n.id, o.abierto)}><summary><span class="gr-cod nu-${n.g}">${h(n.sim)}</span><span class="gr-tx"><b>${h(n.nombre)}</b><small>${h(N.GRUPOS[n.g])} · ${N.REP[n.id] ? h(N.repTxt(n.id, true)) : "Se absorbe por " + h(n.abs.mec.filter((m) => m[1] === "p").map((m) => N.MEC[m[0]].toLowerCase()).join(" y "))} · ${h(movPl(n))}</small></span>${o.coincide ? `<span class="pill ${o.coincide === 2 ? "verde" : "ambar"}">${o.coincide === 2 ? "Coincide" : "Posible"}</span>` : ""}<span class="nu-mini">${N.hoja(n.id)}</span></summary>
        <div class="gr-det nu-det">
          ${seccion("Deficiencia", donde, `<div class="nu-dib">${est.cult === "pitahaya" ? N.tallo(n) : N.hoja(n.id)}${N.planta(n.def.donde)}<div class="nu-dib-t"><small>Aparece primero en</small><b>${h(donde)}</b><small style="margin-top:6px">Se ve así</small>${n.def.patron.map((c) => `<span class="pill gris">${h(N.PATRON[c])}</span>`).join("")}</div></div>
            <p><b>A nivel fisiológico:</b> ${h(n.def.fisio)}</p><p><b>Síntomas:</b> ${h(n.def.sint)}</p>`, true)}
          ${seccion("En el suelo", n.suelo.mov.split(/[;·]/)[0].trim(), `<p>${h(n.suelo.txt)}</p>`)}
          ${seccion("Cómo lo absorbe la planta", N.REP[n.id] ? N.repTxt(n.id, true).split(" · ")[0] : n.abs.mec.filter((m) => m[1] === "p").map((m) => N.MEC[m[0]]).join(""), `<p><b>Forma que absorbe:</b> ${h(n.ion)}</p>${N.REP[n.id] ? `<b>Cómo llega a la raíz</b>${N.repBarra(n.id)}<p class="mini">${N.REP_EST[n.id] ? "Estimado a partir de datos de Barber en maíz (Univ. de Florida, IFAS)." : "Referencia en maíz: Havlin et al. 2005."} En otros cultivos y suelos el reparto puede variar.</p>` : `<div class="chips" style="gap:4px;margin-bottom:6px">${mec}</div><p class="mini">Reparto exacto por vía no establecido en la literatura para este elemento.</p>`}<p>${h(n.abs.txt)}</p>`)}
          ${seccion("En la planta", movPl(n), `<p>${h(n.pl.txt)}</p><p><b>Función:</b> ${h(n.funcion)}</p>`)}
          ${seccion("Exceso y antagonismos", "", `<p>${h(n.exc)}</p><p>${h(n.ant)}</p>`)}
          ${seccion("Cómo corregirlo", /foliar/i.test(n.corr.via) ? (/suelo|quelatos/i.test(n.corr.via) ? "Suelo o foliar" : "Foliar") : "Suelo", `<p>${h(n.corr.via)}</p><p><b>Fuentes:</b> ${h(n.corr.fuentes)}</p><p class="mini">Dosis y momento según análisis de suelo o foliar y la etiqueta del producto.</p>${prods.length ? `<small class="nu-sub">En nuestro portafolio</small>${prods.map((p) => `<a class="item" href="#/calcular?p=${h(p.id)}"><div class="tx"><b>${h(p.nombre)}</b><span>${h([p.ingrediente_activo, p.categoria].filter(Boolean).join(" · "))}</span></div>${ic.flecha}</a>`).join("")}` : ""}`)}
          ${seccion("Síntomas en cada cultivo", "", cultivos, true)}
        </div></details>`;
    }
    const chip = (k, v, t, sel) => `<button type="button" class="nu-chip ${sel ? "sel" : ""}" data-${k}="${v}" aria-pressed="${sel}">${h(t)}</button>`;
    const dx = () => {
      const q = est.que || [], hay = est.donde || q.length;
      let res = [];
      if (hay) res = N.lista.map((n) => { let sc = 0; if (est.donde && est.donde !== "todas") { if (n.def.donde.includes(est.donde)) sc += 3; } q.forEach((c) => { if (n.def.patron.includes(c)) sc += 2; });
        const okDonde = !est.donde || est.donde === "todas" || n.def.donde.includes(est.donde), okQue = !q.length || q.some((c) => n.def.patron.includes(c));
        return { n, sc, ok: okDonde && okQue }; }).filter((x) => x.sc > 0 && x.ok).sort((a, b) => b.sc - a.sc);
      const tope = res.length ? res[0].sc : 0;
      return `<section class="card nu-filtros"><b>1. ¿Dónde aparece primero?</b><div class="chips nu-chips">${[["vie", "Hojas viejas (abajo)"], ["med", "Hojas medias"], ["jov", "Hojas jóvenes (arriba)"], ["todas", "Toda la planta / no sé"]].map(([v, t]) => chip("donde", v, t, est.donde === v)).join("")}</div>
          <b style="margin-top:6px">2. ¿Cómo se ve? <span class="mini">(puedes elegir varios)</span></b><div class="chips nu-chips">${Object.keys(N.PATRON).map((c) => chip("que", c, N.PATRON[c], q.includes(c))).join("")}</div>
                    ${hay ? `<button type="button" class="btn sec" id="nuLimpiar">Limpiar</button>` : ""}</section>
        ${est.cult === "pitahaya" ? `<div class="aviso azul" style="padding:10px 12px">${ic.alerta}<div><b>En pitahaya no hay hojas verdaderas:</b> mira los tallos (cladodios) y los brotes nuevos.</div></div>` : ""}
        ${hay ? `<span class="mini" id="nuInfo">${res.length ? res.length + (res.length === 1 ? " elemento posible" : " elementos posibles") + " · del más al menos probable" : "Ningún elemento coincide con esa combinación. Quita alguna opción."}</span>
          <div class="nu-lista">${res.map(({ n, sc }, i) => tarjeta(n, { coincide: sc >= tope && tope >= 3 ? 2 : 1, abierto: res.length === 1 })).join("")}</div>
          <div class="aviso ambar" style="padding:10px 12px">${ic.alerta}<div>Estos síntomas se confunden con plagas, enfermedades de la raíz, sequía, encharcamiento, salinidad, pH o daño por herbicidas y fitotoxicidad. Confirma con análisis de suelo y foliar antes de corregir.</div></div>`
          : `<div class="vacio">Elige dónde aparece el síntoma y cómo se ve; te muestro qué elementos pueden ser.</div>`}`;
    };
    const elementos = () => Object.keys(N.GRUPOS).map((g) => `<div class="nu-grupo"><div class="mini" style="color:var(--verde)"><b>${N.GRUPOS[g]}</b></div>${N.lista.filter((n) => n.g === g).map((n) => tarjeta(n)).join("")}</div>`).join("") +
      `<span class="mini">Información fisiológica general, orientativa. Fuentes: Cornell NRCCA, Michigan State Univ. Extension, Kansas State Univ., ICA e INPOFOS (cacao), Cenicafé y estudios DRIS de pitahaya en Ecuador.</span>`;
    pintar(`${barra("Nutrición de la planta", "Elementos y deficiencias", "#/consultas")}
      <main class="cont op2-cont">
        <div class="gr-fam nu-tabs" role="group" aria-label="Vista"><button type="button" data-tab="dx" class="${est.tab === "dx" ? "sel" : ""}" aria-pressed="${est.tab === "dx"}">${IC.problema}<b>Por síntoma</b><small>¿Qué le falta?</small></button><button type="button" data-tab="el" class="${est.tab === "el" ? "sel" : ""}" aria-pressed="${est.tab === "el"}">${IC.nutricion || IC.abono}<b>Elementos</b><small>14 fichas</small></button></div>
        ${est.tab === "dx" ? dx() : `<label class="campo"><span class="sr">Buscar elemento</span><input id="nuBus" type="search" autocomplete="off" placeholder="Buscar elemento: fósforo, P, calcio…" value="${h(est.q || "")}"></label><div class="vacio" id="nuVacio" hidden>Ningún elemento coincide con esa búsqueda.</div>` + elementos()}
      </main>`, "consultas");
    const re = (c) => { const y = window.scrollY; Object.assign(est, c); guardarUI(); vNutricion(); window.scrollTo(0, y); };
    $$("#app details[data-k]").forEach((d) => d.addEventListener("toggle", () => { ab[d.dataset.k] = d.open; }));
    $$("[data-tab]").forEach((b) => b.addEventListener("click", () => re({ tab: b.dataset.tab })));
    $$("[data-donde]").forEach((b) => b.addEventListener("click", () => re({ donde: est.donde === b.dataset.donde ? "" : b.dataset.donde })));
    $$("[data-que]").forEach((b) => b.addEventListener("click", () => { const c = b.dataset.que, q = (est.que || []).slice(); const i = q.indexOf(c); if (i >= 0) q.splice(i, 1); else q.push(c); re({ que: q }); }));
    const bus = $("#nuBus");
    if (bus) { const filtra = () => { const q = sinTilde(bus.value.trim()); est.q = bus.value; let n = 0, ult = null; $$(".nu-card").forEach((d) => { const ok = !q || d.dataset.b.split(" ").some((w) => w === q) || d.dataset.b.includes(q) && q.length > 1; d.hidden = !ok; if (ok) { n++; ult = d; } }); $$(".nu-grupo").forEach((g) => { g.hidden = !g.querySelector(".nu-card:not([hidden])"); }); $("#nuVacio").hidden = n > 0; if (q && n === 1 && ult) ult.open = true; }; bus.addEventListener("input", filtra); filtra(); }
    const lm = $("#nuLimpiar"); if (lm) lm.addEventListener("click", () => re({ donde: "", que: [] }));
  }

  // Consultas técnicas
  function vConsultas() {
    if (ui.nu) ui.nu.ab = {};
    const cid = ui.cultivo || (cultivos()[0] || {}).id;
    pintar(`${cabTec("Consultas técnicas", "Toca un tema")}
      <main class="cont op2-cont">
        <div class="ag-grid">${tileAg("#/buscar", IC.problema, "Buscar problema", "Plagas, enfermedades, malezas", "dest")}${tileAg("#/grupos", IC.enfermedad, "Grupos químicos", "FRAC, IRAC, HRAC")}${tileAg("#/nutricion", IC.nutricion || IC.abono, "Nutrición", "Elementos y deficiencias")}
          ${tileAg("#/portafolio", IC.cosecha, "Portafolio", "Precios y presentaciones")}${tileAg("#/calcular", IC.fumigar, "Calcular dosis", "Bomba, tanque, hectárea")}
          ${tileAg("#/calcfert/" + h(cid), IC.abono, "Fertilizantes", "Mezcla, sacos y costo")}<button type="button" class="ag-tile" id="btnMan">${IC.manual}<b>Manuales</b><small>${cultivos().length} cultivos</small></button></div>
      </main>`, "consultas");
    conectarMenu();
    $("#btnMan").addEventListener("click", abrirMenuManuales);
  }

  function vInicio() {
    const perfil = D.sesion.perfil, online = navigator.onLine !== false, pend = D.hayPendientes();
    if (!ui.cultivo || !cultivo(ui.cultivo)) { ui.cultivo = perfil.cultivo_id && cultivo(perfil.cultivo_id) ? perfil.cultivo_id : (cultivos()[0] || {}).id; guardarUI(); }
    if (op2Ses()) return esTecnico() ? vInicioOp2Tec() : vInicioOp2();
    const al = L.alertas(D.registros(), D.lotes(), hoy()).slice(0, 2);
    const nombre = (perfil.nombres || "").split(" ")[0];
    const estadoTxt = online ? (pend ? "Enviando…" : "En línea") : "Sin conexión";
    const tilesOp1 = esTecnico() ? `<div class="op1-tiles">
          <a class="op1-tile dest" href="#/calcfert/${h(ui.cultivo || "")}">${ic.hoja}<b>Mezclas de fertilizantes</b><span>Sacos, g por planta y costo</span></a>
          <a class="op1-tile" href="#/calcular">${ic.calc}<b>Dosis de productos</b><span>Bomba, tanque, ha o plantas</span></a>
          <a class="op1-tile" href="#/receta">${ic.mezcla}<b>Recetar</b><span>Asesoría de la app o propia</span></a></div>` : `<div class="op1-tiles">
          <a class="op1-tile dest" href="#/asesoria">${ic.asis || ic.alerta}<b>Asesoría rápida</b><span>¿Qué le pongo esta semana?</span></a>
          <a class="op1-tile" href="#/receta">${ic.mezcla}<b>Mi mezcla</b><span>Dosis, orden y costos</span></a>
          <a class="op1-tile" href="#/lotes">${ic.lotes}<b>Mis lotes</b><span>Registros y costos</span></a></div>`;
    pintar(`
      ${op1() ? `<div class="top op1-top con-logo"><div class="fila">${esTecnico() ? btnMenu() : ""}<div class="tit"><h1>Hola, ${h(nombre)}</h1><p>¿Qué cultivo vas a trabajar hoy?</p></div><span class="top-iconos"><button type="button" class="icono-btn" data-salir aria-label="Salir de la app">${ic.salir}</button><a class="icono-btn" href="#/perfil" aria-label="Mi cuenta">${ic.persona}</a></span></div>
        <span class="op1-estado ${online ? "" : "off"}"><i></i>${estadoTxt}</span></div>`
      : `<div class="top con-logo"><div class="fila">${esTecnico() ? btnMenu() : ""}<h1 class="tit">${h(NOMBRE)}</h1><span class="top-iconos"><button type="button" class="icono-btn" data-salir aria-label="Salir de la app">${ic.salir}</button><a class="icono-btn" href="#/perfil" aria-label="Mi cuenta">${ic.persona}</a></span></div>
        <div class="fila"><p>Hola, ${h(nombre)}. ¿Qué cultivo vas a trabajar hoy?</p>
        <span class="estado ${online ? "" : "off"}"><i></i>${estadoTxt}</span></div></div>`}
      <main class="cont">
        ${esTecnico() ? avisoVisitas() : `<div id="misVis"></div>`}
        ${al.map((a) => a.tipo === "carencia"
          ? `<a href="#/lotes" class="aviso rojo" style="text-decoration:none"><span class="pill rojo">CARENCIA</span><div><b>${h(a.lote)}:</b> no cosechar hasta el <b>${fechaCorta(a.fecha)}</b> (${a.dias} días)</div></a>`
          : `<a href="#/lotes" class="aviso ambar" style="text-decoration:none"><span class="pill ambar">RECORDATORIO</span><div><b>${h(a.lote)}:</b> ${h(a.actividad)} ${a.dias === 0 ? "hoy" : a.dias > 0 ? "en " + a.dias + " días" : "atrasada " + -a.dias + " días"}</div></a>`).join("")}
        ${cardClave()}${cardInstalar()}
        ${D.sesion.perfil.rol_solicitado === "tecnico" && D.sesion.perfil.rol !== "tecnico" ? `<div class="aviso azul" style="padding:10px 12px">${ic.alerta}<div><b>Acceso de técnico en revisión.</b> El panel de técnico agrícola necesita la aprobación del administrador; se aprueba en un plazo de 24 horas. Mientras tanto tienes acceso como agricultor.</div></div>` : ""}
        <section class="card op1-busca" style="gap:8px"><label class="campo" style="gap:6px"><b style="font-size:16px">${op1() ? ic.buscar || "" : ""}¿Qué problema tienes en tu cultivo?</b>
          <input id="consulta" type="search" autocomplete="off" value="${h(ui.consulta || "")}" placeholder="${esTecnico() ? "Plaga, hongo, producto, I.A., FRAC 3, IRAC 1B…" : "Ej. pulgones, ácaros, lancha, monilia, fertilización en pitahaya…"}"></label>
          <div id="consultaRes" style="display:flex;flex-direction:column;gap:8px"></div></section>
        ${op1() ? tilesOp1 : ""}
        <div class="etq">${op1() ? "Manuales de cultivo" : "Elige el manual de tu cultivo"}</div>
        <div class="grid2">${cultivos().map((c) => op1()
          ? `<a class="cultivo op1-cult ${c.id === ui.cultivo ? "sel" : ""}" href="#/cultivo/${h(c.id)}" data-c="${h(c.id)}"><span class="op1-ico">${ICONO_CULTIVO[c.id] || ic.hoja}</span><span class="op1-tx"><b>${h(c.nombre)}</b><span class="pill gris">${(I.problemas[c.id] || []).length} temas</span></span></a>`
          : `<a class="cultivo ${c.id === ui.cultivo ? "sel" : ""}" href="#/cultivo/${h(c.id)}" data-c="${h(c.id)}"><span style="color:var(--verde);display:flex;height:44px;align-items:center">${ICONO_CULTIVO[c.id] || ic.hoja}</span><b>${h(c.nombre)}</b><span>Manual técnico · ${(I.problemas[c.id] || []).length} temas</span></a>`).join("")}</div>
        ${op1() ? "" : `<div class="etq" style="margin-top:4px">Accesos rápidos</div>`}
        <div class="lista" ${op1() ? "hidden" : ""}>
          ${esTecnico() ? `<a class="item" href="#/calcfert/${h(ui.cultivo || "")}"><div class="tx"><b>Calcular mezclas de fertilizantes</b><span>${h((cultivo(ui.cultivo) || {}).nombre || "")} · sacos y costos</span></div>${ic.flecha}</a>
          <a class="item" href="#/calcular"><div class="tx"><b>Calcular dosis de productos</b><span>Por bomba, tanque, hectáreas o plantas</span></div>${ic.flecha}</a>
          <a class="item" href="#/receta"><div class="tx"><b>Recetar</b><span>Compatibilidad, orden de mezcla y costos</span></div>${ic.flecha}</a>`
          : `<a class="item" href="#/lotes"><div class="tx"><b>Registro de mis lotes</b><span>Actividades y costos de producción</span></div>${ic.flecha}</a>
          <a class="item" href="#/asesoria"><div class="tx"><b>Asesoría rápida</b><span>¿Qué le pongo esta semana?</span></div>${ic.flecha}</a>
          <a class="item" href="#/receta"><div class="tx"><b>Revisar mi mezcla</b><span>Compatibilidad, orden de mezcla y costos</span></div>${ic.flecha}</a>`}
        </div>
        <a class="btn wa" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", soy " + perfil.nombres + ". Necesito asesoría para mi cultivo."))}" target="_blank" rel="noopener">${ic.wa}Hablar con mi asesor</a>
      </main>`, "inicio");
    conectarMenu(); avisoMisVisitas();
    $$("[data-c]").forEach((a) => a.addEventListener("click", () => { ui.cultivo = a.dataset.c; guardarUI(); }));
    let tq; const inp = $("#consulta");
    inp.addEventListener("input", () => { clearTimeout(tq); tq = setTimeout(() => { ui.consulta = inp.value; guardarUI(); pintarConsulta(inp.value); }, 250); });
    pintarConsulta(inp.value);
    // al volver desde un tema abierto en la búsqueda, queda la búsqueda con lo que se escribió
    if (/buscar=1/.test(location.hash)) setTimeout(() => { inp.scrollIntoView({ block: "start" }); try { history.replaceState(null, "", "#/"); } catch (er) {} }, 0);
  }
  // "¿Qué problema tienes?": lleva al manual del problema, al plan de fertilización o a los productos del portafolio;
  // si no está en los manuales, ofrece buscar en internet o preguntar al asesor
  // técnico: «Buscar un problema» también encuentra productos del portafolio por ingrediente activo, grupo FRAC/IRAC/HRAC
  // (código o nombre del grupo químico), plaga o enfermedad que indica la etiqueta y multisitio / preventivo
  const FAM_GRUPO = /^(frac|irac|hrac)$/;
  const normCod = (fam, c) => (fam + " " + sinTilde(c).replace(/\s+/g, "")).replace(/ ([a-z]*)0+(\d)/, " $1$2");
  const codigosProd = (p) => { const out = [];
    String(p.grupo || "").split("·").forEach((seg) => { const m = seg.trim().match(/^(IRAC|FRAC|HRAC)\s+(.+)$/i); if (!m) return;
      m[2].split("+").forEach((c) => { c = c.trim(); if (c) out.push(normCod(m[1].toLowerCase(), c)); }); });
    return out; };
  // tipo / uso de un producto para la receta, con las etiquetas de cada grupo FRAC/IRAC/HRAC (grupos.js): cómo se mueve en la planta y cuándo se aplica
  const tipoUsoProd = (p) => { try {
    const cat = String((p && p.categoria) || ""), mN = cat.match(/^(Fungicida|Insecticida|Acaricida|Herbicida|Nematicida)/i), G = window.Grupos;
    if (!mN || !G) return /^Fertilizante edáfico/i.test(cat) ? "Fertilizante al suelo" : cat;
    const tags = new Set();
    codigosProd(p).forEach((c) => { const fam = G.familias.find((x) => c.startsWith(x.id + " ")), g = fam && fam.grupos.find((x) => normCod(fam.id, x.cod) === c); if (g) g.mov.forEach((t) => tags.add(t)); });
    if (/^(Insecticida|Acaricida|Nematicida)/i.test(cat)) { // en insecticidas manda lo de cada ingrediente activo, no lo del grupo entero
      const ia = String(p.ingrediente_activo || "").split(/\+|,/).map((x) => G.movIA(x.trim())).filter(Boolean);
      if (ia.length) { tags.clear(); ia.forEach((m) => m.forEach((t) => tags.add(t))); } }
    tags.delete("ih"); if (tags.has("si")) tags.delete("tl");
    if (tags.has("cu")) tags.delete("ci");
    const NM = { si: "sistémico", tl: "translaminar", co: "de contacto", in: "ingestión", ih: "inhalación", pr: "preventivo", ci: "curativo inicial", cu: "curativo", pre: "preemergente", post: "posemergente" };
    const un = (l) => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + (/^i/.test(l[l.length - 1]) ? " e " : " y ") + l[l.length - 1];
    const modos = ["si", "tl", "co", "in", "ih"].filter((t) => tags.has(t)).map((t) => NM[t]), cuando = ["pr", "ci", "cu", "pre", "post"].filter((t) => tags.has(t)).map((t) => NM[t]);
    return mN[1].replace(/^./, (x) => x.toUpperCase()) + (modos.length ? " " + un(modos) : "") + (cuando.length ? " · " + un(cuando) : "");
  } catch (e) { return String((p && p.categoria) || ""); } };
  // mensajes predeterminados de WhatsApp del asesor (editables en «Recetas emitidas»); {agricultor}, {asesor}, {cultivo}, {fecha}, {motivo}
  const MSG_DEF = { receta: "Hola {agricultor}, le saluda {asesor}. Le envío la receta técnica de su {cultivo}. Cualquier duda me escribe. Saludos.",
    visita: "Hola {agricultor}, le confirmo la visita técnica a su finca el {fecha}{motivo}. Cualquier cambio me avisa. Saludos, {asesor}." };
  const msgWa = (k, v) => { const t = String(((S.get("msgWa", null) || {})[k]) || MSG_DEF[k]); return t.replace(/\{(\w+)\}/g, (_, n) => (v[n] !== undefined && v[n] !== null ? v[n] : "")).replace(/\s{2,}/g, " ").replace(/\s+([.,])/g, "$1").trim(); };
  const nombreAsesor = () => { const p = (D.sesion && D.sesion.perfil) || {}; return [p.nombres, p.apellidos].filter(Boolean).join(" "); };
  const primerNombre = (t) => String(t || "").trim().split(/\s+/)[0] || "";
  // «FRAC 3», «frac3», «IRAC 1B», «M3», «M03», «1B», «irac» → { fam, cod } (cod vacío = toda la familia)
  function codigoBuscado(q) {
    const t = sinTilde(q).trim().replace(/[-_]/g, " ");
    let m = t.match(/^(frac|irac|hrac)\s*([a-z]{0,2}\s*\d{1,2}\s*[a-z]?|un|nc)?$/);
    if (m) return { fam: m[1], cod: m[2] ? normCod(m[1], m[2]) : "" };
    if ((m = t.match(/^m\s*0*(\d{1,2})$/))) return { fam: "frac", cod: "frac m" + m[1] };
    if ((m = t.match(/^(\d{1,2})\s*([a-d])$/))) return { fam: "irac", cod: "irac " + Number(m[1]) + m[2] };
    return null;
  }
  const coincideCod = (c, b) => b.cod ? c === b.cod || (/\d$/.test(b.cod) && c.startsWith(b.cod) && /^[a-z]$/.test(c.slice(b.cod.length))) : c.startsWith(b.fam + " ");
  function buscarProductosTec(qTxt, vistos) {
    const q = sinTilde(qTxt).trim(); if (!q) return "";
    vistos = vistos || new Set();
    const prods = (I.c.productos || []).filter((p) => p.activo !== false && !vistos.has(String(p.id)));
    const ya = new Set(), bloques = [];
    const item = (p) => { const nom = L.nombresGrupo(p.grupo).map((n) => n.replace(/\s*\(.*\)$/, "")).join(" + ");
      return `<a class="item" href="${productoHref(p.id)}"><div class="tx"><b>${h(p.nombre)}</b><span>${h([p.concentracion || p.ingrediente_activo, nom && p.grupo ? nom + " · " + p.grupo : p.grupo].filter(Boolean).join(" · "))}</span></div>${ic.flecha}</a>`; };
    const bloque = (tit, lista, n) => { lista = lista.filter((p) => !ya.has(String(p.id))); if (!lista.length) return;
      lista.sort((a, b) => a.nombre.localeCompare(b.nombre)); lista.forEach((p) => ya.add(String(p.id)));
      bloques.push(`<div class="mini" style="margin-top:4px"><b>${h(tit)}</b> (${lista.length})</div>` + lista.slice(0, n || 8).map(item).join("") +
        (lista.length > (n || 8) ? `<a class="mini" href="#/portafolio" style="color:var(--verde)">Ver los ${lista.length} en el Portafolio</a>` : "")); };
    const cb = codigoBuscado(qTxt);
    if (cb) {
      const etq = cb.cod ? cb.cod.toUpperCase().replace(/^(\w+) (M?)(\d)/, (x, f, mm, d) => f + " " + mm + d) : cb.fam.toUpperCase();
      const nomG = cb.cod ? (L.nombresGrupo(etq)[0] || L.nombresGrupo(etq.replace(/ M(\d)$/, " M0$1"))[0] || "") : "";
      bloque("Grupo " + etq + (nomG ? " · " + nomG.replace(/\s*\(.*\)$/, "") : ""), prods.filter((p) => codigosProd(p).some((c) => coincideCod(c, cb))), 12);
    }
    if (q.length >= 3 && !cb) {
      const nombreP = prods.filter((p) => coincideBusqueda(q, sinTilde(p.nombre)));
      bloque("Producto", nombreP);
      bloque("Ingrediente activo", prods.filter((p) => p.ingrediente_activo && coincideBusqueda(q, sinTilde([p.ingrediente_activo, p.concentracion].filter(Boolean).join(" ")))));
      // nombre del grupo químico (triazoles, estrobilurinas, organofosforados…): sin tolerancia a errores, para no confundir «trips» con «triazoles»
      const pal = q.split(/\s+/).filter((w) => w.length >= 4);
      if (pal.length) bloque("Grupo químico", prods.filter((p) => { const g = p.grupo ? sinTilde(L.textoBusquedaGrupo(p.grupo)) : ""; return g && pal.every((w) => g.includes(w.replace(/s$/, ""))); }));
      if (/multisitio|amplio espectro|preventiv|protectante|de contacto/.test(q)) bloque("Multisitio y preventivos · controlan todos los grupos de hongos", prods.filter(multiProd), 12);
      if (q.length >= 4) bloque("Según la etiqueta, controlan «" + qTxt.trim() + "»", prods.filter((p) => p.control && !(multiProd(p) && /micet/.test(q)) && coincideBusqueda(q, sinTilde(p.control))));
    }
    return bloques.length ? `<div class="mini" style="margin-top:6px;color:var(--verde)"><b>En el portafolio</b></div>` + bloques.join("") : "";
  }
  // técnico: resultado de una plaga o enfermedad: ficha, grupos químicos del más al menos eficiente, luego productos del
  // portafolio en ese orden; multisitios aparte, rotación y enlaces a los manuales
  const movTxt = (p) => [...new Set(propsIA(p).map((r) => { const c = catIA(Object.assign({}, r, { _multi: esMultiIA(p, r) })); return c && CAT_IA[c.k] ? CAT_IA[c.k][1] : ""; }).filter(Boolean))].join(" + ");
  const cuandoTxt = (tags) => [tags.includes("cu") ? "Curativo" : [tags.includes("pr") ? "Preventivo" : "", tags.includes("ci") ? "Curativo inicial" : tags.includes("vf") ? "curativo por verificar" : ""].filter(Boolean).join(" + "), tags.includes("ae") ? "Antiesporulante" : ""].filter(Boolean).join(" + ");
  const gruposFrac = () => window.Grupos.familias[0].grupos;
  const nomIA = (s) => sinTilde(s).replace(/[^a-z]/g, "");
  const etqGrupo = (x) => porIngrediente_("frac", x).map((y) => ({ n: y.n.trim(), e: cuandoTxt(y.otros), t: y.otros }));
  // etiqueta del grupo: si sus ingredientes difieren, se nombra cada uno
  const cuandoGrupo = (c) => { const x = gruposFrac().find((y) => "FRAC " + y.cod === c); if (!x) return "";
    const por = new Map(); etqGrupo(x).forEach((y) => por.set(y.e, (por.get(y.e) || []).concat(y.n.toLowerCase())));
    return por.size === 1 ? [...por.keys()][0] : [...por].map(([e, ns]) => (ns.join(", ") + ": " + e).replace(/^./, (l) => l.toUpperCase())).join(" · "); };
  // etiqueta del producto: la de su ingrediente más curativo (metalaxil solo cuenta frente a oomicetos)
  const cuandoProd = (p, oomi) => { if (!/fungic|bacteric|desinfec/i.test(p.categoria || "")) return "";
    const cods = codigosProd(p), txt = nomIA(p.ingrediente_activo || "").replace(/mefenoxam/g, "metalaxil");
    const et = gruposFrac().filter((x) => (oomi || x.cod !== "4") && cods.some((c) => coincideCod(c, { fam: "frac", cod: normCod("frac", x.cod) })))
      .flatMap((x) => { const todos = etqGrupo(x), mios = todos.filter((y) => txt.includes(nomIA(y.n).slice(0, 6))); return (mios.length ? mios : todos).flatMap((y) => y.t); });
    return et.length ? cuandoTxt(et) : ""; };
  const LEY_CUANDO = `<details class="mini"><summary style="cursor:pointer;display:list-item">¿Qué significa cada etiqueta?</summary><div style="padding:4px 0 2px 14px">
    <b>Preventivo:</b> actúa en la germinación y penetración del hongo (sin síntomas).<br>
    <b>Curativo inicial:</b> frena al hongo que ya penetró, aún sin síntomas.<br>
    <b>Curativo:</b> llega a la colonización, con los primeros síntomas.<br>
    <b>Antiesporulante:</b> reduce la esporulación en tejido ya afectado (dimetomorf, cimoxanil, propamocarb, fluopicolide, estrobilurinas, difenoconazol). El tejido dañado no se recupera.<br>
    Orientativo: depende del hongo, el cultivo y la etiqueta.</div></details>`;
  const LEY_LLEGA = `<details class="mini"><summary style="cursor:pointer;display:list-item">¿Qué significa cada etiqueta?</summary><div style="padding:4px 0 2px 14px">
    <b>Por contacto:</b> entra por la piel de la plaga, al mojarla o al caminar sobre lo tratado.<br>
    <b>Por ingestión:</b> entra cuando la plaga come o chupa tejido con producto.<br>
    <b>Por inhalación:</b> el producto desprende vapor o gas que la plaga respira.</div></details>`;
  // preventivos (multisitio) del más al menos eficiente según la clase (criterio aprobado por el asesor, dic 2026)
  const PREV_IA = { mancozeb: ["M03", /mancozeb|propineb|metiram/], clorotalonil: ["M05", /clorotalonil|chlorothalonil/], cobre: ["M01", /cobre|cupric|cuproso|copper/], captan: ["M04", /captan/], azufre: ["M02", /azufre|sulfur/] };
  const ORDEN_PREV = { "Oomiceto": ["mancozeb", "clorotalonil", "cobre", "captan", "azufre"], "Deuteromiceto": ["clorotalonil", "mancozeb", "captan", "cobre", "azufre"],
    "Ascomiceto": ["azufre", "clorotalonil", "cobre", "mancozeb", "captan"], "Basidiomiceto": ["mancozeb", "clorotalonil", "azufre", "cobre", "captan"], "Bacteria": ["cobre"] };
  const rangoPrev = (clase, p) => { const t = sinTilde([p.ingrediente_activo, p.concentracion, p.nombre].join(" ")), o = ORDEN_PREV[clase] || ORDEN_PREV.Deuteromiceto;
    const i = o.findIndex((k) => PREV_IA[k][1].test(t) || new RegExp("\\b" + PREV_IA[k][0] + "\\b").test(String(p.grupo || ""))); return i < 0 ? 9 : i; };
  const ajenoSug = (p) => p.no_sugerir || /tratamiento de semilla|\brosas?\b|\barroz\b/i.test((p.control || "") + " " + (p.nota || "")) || /\bflora\b/i.test(p.nombre);
  const preventivos = (clase) => (I.c.productos || []).filter((p) => p.activo !== false && multiProd(p) && !ajenoSug(p) && cabeEnTope(p, null) && (clase !== "Bacteria" || rangoPrev(clase, p) === 0))
    .sort((a, b) => rangoPrev(clase, a) - rangoPrev(clase, b) || porSistemia(sisDe(a), sisDe(b)) || a.nombre.localeCompare(b.nombre));
  // murujas, hormigas, mazorca negra y hongos del suelo: no se sugieren dos productos con el mismo ingrediente activo (quedan Cypersul y Lanchafin)
  const SIN_REPETIR = /avispa|muruja|trigona|polybia|^hormigas$|mazorca negra|hongos del suelo/, PREFERIDO = /^(cypersul|lanchafin)$/i;
  const claveIA = (p) => sinTilde(p.ingrediente_activo || "").split(/\s*\+\s*/).sort().join("+") || "id" + p.id;
  function unoPorIngrediente(filas) {
    const elegido = new Map();
    filas.forEach(({ p }) => { const k = claveIA(p); if (!elegido.has(k) || PREFERIDO.test(p.nombre)) elegido.set(k, p.id); });
    return filas.filter(({ p }) => elegido.get(claveIA(p)) === p.id);
  }
  // hongos del suelo (drench): para Oomicetos solo entran los que no se quedan pegados al suelo (Koc hasta 500, mismos rangos de la ficha);
  // Fusarium y Rhizoctonia van aparte con lo que puso el asesor
  const ES_SUELO = /hongos del suelo/;
  // Koc (o Kfoc) del ingrediente que actúa sobre Oomicetos; en mezclas no cuentan el multisitio ni los triazoles
  const kocDrench = (p) => { const v = propsIA(p).filter((r) => !esMultiIA(p, r) && !/conazol/.test(sinTilde(r.ia || ""))).map(kocDe).filter((n) => n >= 0); return v.length ? Math.min(...v) : null; };
  const drenchTxt = (k) => (k === null ? "sin dato de suelo" : k < 50 ? "muy móvil, riesgo de lavado" : k <= 150 ? "ideal para drench" : k <= 500 ? "leve retención" : "muy retenido, no tan recomendable para drench");
  function sueloHongos(pr) {
    const asesor = (I.recs[pr.id] || []).filter((r) => P(r.producto_id)); if (!asesor.length) return null;
    const pr0 = Object.assign({}, pr, { clasificacion: "Oomiceto" }), propios = L.gruposDelProblema(pr0);
    const gf = (propios.length ? propios : L.CLASES.Oomiceto.grupos).filter((g) => !/^FRAC M/.test(g.c || ""));
    const primero = String(asesor[0].producto_id);
    const otros = productosUtiles("Oomiceto", gf, pr.nombre, pr0).lista.filter((z) => { const k = kocDrench(z.p); return String(z.p.id) !== primero && k !== null && k <= 500; }).slice(0, 5);
    const oo = [asesor[0], ...otros.map((z) => z.rec || { producto_id: z.p.id, sugerido: true })];
    const ids = new Set(oo.map((r) => String(r.producto_id)));
    return { oo, fr: asesor.filter((r) => !ids.has(String(r.producto_id))) };
  }
  const filaSuelo = (r, n, pr) => { const p = P(r.producto_id);
    return `<a class="item" href="${productoHref(p.id, r.sugerido ? null : pr)}"><div class="tx"><b>${n}. ${h(p.nombre)}</b><span>${h(p.concentracion || p.ingrediente_activo || "")}</span><span class="mini">Drench: ${drenchTxt(kocDrench(p))}</span></div>${ic.flecha}</a>`; };
  // productos del portafolio para una clase, del grupo químico más al menos eficiente; multisitios aparte
  function productosTec(clase, gf, pr0, cuando) {
    const plaga = L.CLASES[clase].tipo === "plaga", hongo = L.CLASES[clase].tipo === "enfermedad" && clase !== "Bacteria", maleza0 = L.CLASES[clase].tipo === "maleza";
    const recs = pr0 ? (I.recs[pr0.id] || []).filter((x) => P(x.producto_id) && !(hongo && multiProd(P(x.producto_id))) && (maleza0 || (L.coincideGrupos(P(x.producto_id), gf).length && cabeEnTope(P(x.producto_id), x)))) : []; // del manual solo entran los que coinciden con los grupos del problema: así la búsqueda, el manual y el panel dan lo mismo
    const usados = new Set(recs.map((x) => String(x.producto_id)));
    const ajeno = ajenoSug;
    const maleza = L.CLASES[clase].tipo === "maleza";
    const herbicidas = () => (I.c.productos || []).filter((p) => p.activo !== false && /herbic/i.test(p.categoria || "") && L.coincideGrupos(p, gf).length).sort((a, b) => a.nombre.localeCompare(b.nombre));
    const resto = (maleza ? herbicidas() : L.rankearPorClase({ clase, grupos: gf }, I.c.productos || []).map((x) => x.p))
      .filter((p) => !usados.has(String(p.id)) && !ajeno(p) && !(hongo && multiProd(p)) && (maleza || cabeEnTope(p, null)));
    // una sola lista por eficiencia del grupo químico (tenga o no dosis); el orden del manual solo desempata
    const pos = new Map(gf.map((g, i) => [g.c || g.n, i]));
    const efi = (p) => L.coincideGrupos(p, gf).map((g) => pos.get(g.c || g.n)).sort((x, y) => x - y);
    // dentro de un mismo grupo: primero el producto cuyo ingrediente es más sistémico y curativo
    let lista = recs.map((x, i) => ({ p: P(x.producto_id), rec: x, m: i })).concat(resto.map((p, i) => ({ p, rec: null, m: recs.length + i })))
      .map((x) => Object.assign(x, { e: efi(x.p) }))
      .sort((x, y) => (x.e[0] ?? 999) - (y.e[0] ?? 999) || (x.e[1] ?? 999) - (y.e[1] ?? 999) || (cuando === "pre" ? porSuelo : porSistemia)(sisDe(x.p, gf[x.e[0]], cuando), sisDe(y.p, gf[y.e[0]], cuando)) || x.p.nombre.localeCompare(y.p.nombre)); // en la búsqueda no pesa cuál es el recomendado
    if (pr0 && SIN_REPETIR.test(sinTilde(pr0.nombre))) lista = unoPorIngrediente(lista);
    const fila = ({ p, rec }, n) => { const dv = dosisVol(p, rec), mov = movTxt(p), cuando = plaga ? "" : cuandoProd(p, clase === "Oomiceto");
      return `<a class="item" href="${productoHref(p.id, rec && pr0)}"><div class="tx"><b>${n ? n + ". " : ""}${h(p.nombre)}</b>
        <span>${h([p.concentracion || p.ingrediente_activo, p.grupo ? grupoTxt(p) : ""].filter(Boolean).join(" · "))}</span>
        <span><b>${h(dv.grande)}</b> ${h(dv.sub)}${mov ? " · " + h(mov) : ""}</span>${maleza ? (() => { const nt = controlProd(p).filter((c) => c.nota); return nt.length ? `<span class="mini gr-cult"><b>Cultivo o uso:</b> ${h(nt.map((c) => (nt.length > 1 ? c.n + ": " : "") + c.nota).join(" · "))}</span>` : ""; })() : ""}${cuando ? `<span><span class="pill ${/^Curativo( \+ Antiesporulante)?$/.test(cuando) ? "verde" : "gris"}">${cuando}</span></span>` : ""}</div>${ic.flecha}</a>`; };
    const aparte = hongo ? preventivos(clase) : [];
    return { recs, lista, pf: lista.map((x, i) => fila(x, i + 1)), mf: aparte.map((p) => fila({ p, rec: null })) };
  }
  // pulgones, chinches, trips… guardados como «estilete» no son nematodos: su aparato bucal sale del nombre
  const clasesProblema = (p) => { const c = L.clasesDe(p.clasificacion);
    if (c.includes("Picador-chupador (estilete)") && !/nemat|meloidogyne/i.test(p.nombre)) { const d = L.claseDeBusqueda(p.nombre); return [d ? d.clase : "Picador-chupador"]; }
    return c; };
  const conClase = (p) => (p ? Object.assign({}, p, { clasificacion: clasesProblema(p).join(" + ") }) : null);
  function consultaTec(q, r, botones) {
    const nomC = (id) => (cultivo(id) || {}).nombre || id;
    const pr0 = conClase(r.problemas[0]), plaga = L.CLASES[r.clase.clase].tipo === "plaga", cod = plaga ? "IRAC" : "FRAC";
    const hongo = !plaga && r.clase.clase !== "Bacteria", esM = (g) => hongo && /^FRAC M/.test(g.c || "");
    const propios = pr0 ? L.gruposDelProblema(pr0) : [];
    const gf = (propios.length ? propios : r.clase.grupos).filter((g) => !esM(g));
    const ter = q.charAt(0).toUpperCase() + q.slice(1);
    const grupo = (g, i) => `<div class="card" style="gap:4px;padding:8px 10px"><div><i class="gf-n">${i + 1}</i>${g.c ? `<b>${h(g.c)}</b> · ` : ""}${h(g.n)}</div>
      ${!plaga && g.c && cuandoGrupo(g.c) ? `<span class="mini" style="color:var(--verde)">${cuandoGrupo(g.c)}</span>` : ""}
      ${g.c ? L.mecanismos(g.c).map((m) => `<details class="mini mecanismo"><summary style="cursor:pointer;display:list-item">${h(m.corto)}</summary><div style="padding:4px 0 2px 14px">${h(m.explica)}</div></details>`).join("") : ""}</div>`;
    const tit = (t) => `<div class="mini" style="margin-top:8px;color:var(--verde)"><b>${t}</b></div>`;
    const mas = (arr, n, txt) => arr.length > n ? `<details class="otras"><summary class="etq">${txt} (${arr.length - n})</summary><div style="display:flex;flex-direction:column;gap:8px">${arr.slice(n).join("")}</div></details>` : "";
    const { lista, pf, mf } = productosTec(r.clase.clase, gf, pr0), gr = gf.map(grupo);
    const claseTxt = r.clase.clase === "Bacteria" ? "Bacteria" : (plaga ? "Plaga " : "Hongo ") + (plaga ? r.clase.clase.toLowerCase() : r.clase.clase);
    return `<div class="card ficha-clase" style="gap:4px"><b>«${h(ter)}» · ${h(claseTxt)}</b><span class="mini">${h((pr0 && pr0.como_actua) || L.CLASES[r.clase.clase].resumen)}</span>
        ${pr0 && pr0.ciclo ? `<span class="mini"><b>Ciclo de vida:</b> ${h(pr0.ciclo)}</span>` : ""}${L.CLASES[r.clase.clase].tipo === "enfermedad" ? (!pr0 && L.CLASES[r.clase.clase].especiales ? `<span class="mini">${h(L.CLASES[r.clase.clase].especiales)}</span>` : "") : `<span class="mini">${h(L.CLASES[r.clase.clase].control)}</span>`}</div>
      ${tit(`Grupos químicos ${cod}, del más eficiente (1) al menos`)}${gr.slice(0, 5).join("")}${mas(gr, 5, "Ver más grupos")}
      ${tit("Productos de nuestro portafolio, del más eficiente (1) al menos")}${plaga ? "" : LEY_CUANDO}${segVol()}${pf.slice(0, 5).join("") || `<span class="mini">Aún no hay productos cargados para esta clase.</span>`}${mas(pf, 5, "Ver más productos")}
      ${mf.length ? tit("Aparte: multisitios y preventivos (compañeros de rotación)") + mf.slice(0, 5).join("") + mas(mf, 5, "Ver más multisitios") : ""}
      ${!plaga && r.clase.clase === "Oomiceto" && lista.some((x) => /^Curativo( \+|$)/.test(cuandoProd(x.p, true))) ? `<span class="mini"><b>Curativo:</b> frena infecciones ya establecidas, no recupera tejido dañado. Siempre en mezcla con un protectante y rotando grupo FRAC.</span>` : ""}
      ${notaRotacion({ tipo: plaga ? "plaga" : "enfermedad", ciclo: pr0 && pr0.ciclo })}
      <span class="mini">Confirma la dosis para tu cultivo en la etiqueta.</span>
      <a class="btn sec" href="#/buscar?c=${encodeURIComponent(r.clase.clase)}${pr0 ? "&p=" + h(pr0.id) : ""}">Ver el detalle en «Buscar problema»</a>
      ${pr0 ? "" : botones()}`;
  }

  // ------------------------------------------------------------ BUSCAR PROBLEMA (técnico): sin pasar por los manuales
  const TIPOS_BUSCA = {
    plaga: [["Masticador", "Masticador", "gusanos, hormigas", "masticador"], ["Masticador-lamedor", "Masticador-lamedor", "avispas, trips", "lamedor"],
      ["Picador-chupador", "Picador-chupador", "pulgones, chinches", "chupador"], ["Picador-chupador (quelíceros)", "Quelíceros", "ácaros", "acaro"],
      ["Picador-chupador (estilete)", "Estilete", "nematodos", "nematodo"], ["Raspador (rádula)", "Rádula", "babosas, caracoles", "babosa"]],
    enfermedad: [["Oomiceto", "Lanchas", "Oomicetos", "lancha"], ["Deuteromiceto", "Manchas foliares", "Deuteromicetos", "mancha"], ["Ascomiceto", "Oídios o polvos", "Ascomicetos", "oidio"],
      ["Basidiomiceto", "Royas", "Basidiomicetos", "roya"], ["Bacteria", "Bacterias", "no son hongos", "bacteria"]],
    maleza: [["Hoja ancha", "Hoja ancha", "dicotiledóneas", "ancha"], ["Gramíneas", "Gramíneas", "pastos", "pasto"], ["No selectivo (control total)", "No selectivo", "control total", "total"]],
  };
  const tipoDeClase = (c) => L.CLASES[c].tipo;
  const MALEZA_ESCRITA = [[/hoja ancha|broad ?lea|bledo|amaranthus|verdolaga|portulaca|dicotiled/, "Hoja ancha"], [/gramine|grass|paja|pasto|zacate|caminadora|rottboellia|digitaria|eleusine|echinochloa/, "Gramíneas"], [/no selectiv|control total|todas las malezas/, "No selectivo (control total)"]];
  const USO_CLASE = { "Masticador": ["mas"], "Masticador-lamedor": ["mas", "ras"], "Picador-chupador": ["chu"], "Picador-chupador (quelíceros)": ["aca"],
    "Picador-chupador (estilete)": ["nem"], "Raspador (rádula)": ["bab"], "Oomiceto": ["oo"], "Deuteromiceto": ["de"], "Ascomiceto": ["as"], "Basidiomiceto": ["ba"], "Bacteria": ["bac"], "Hoja ancha": ["anc"], "Gramíneas": ["gra"], "No selectivo (control total)": ["nsel"] };
  // grupo sugerido para la clase → su ficha en «Grupos químicos» (los que no tienen código se ubican por el ingrediente)
  const POR_NOMBRE = [[/avermectin|abamectin/, "irac", "6"], [/ciantranil/, "irac", "28"], [/fluopyram/, "frac", "7"], [/etridiaz|quintoceno|aromatic/, "frac", "14"], [/imidaz.?oles \(procloraz/, "frac", "IM"],
    [/carbamatos (nematicidas|molusquicidas)/, "irac", "1A"], [/organofosforados nematicidas/, "irac", "1B"],
    [/triazinas/, "hrac", "5"], [/inhibidores als/, "hrac", "2"], [/cloroacetamidas/, "hrac", "15"]];
  function fichaDeGrupo(g) {
    let fam, cod; const m = String(g.c || "").match(/^(FRAC|IRAC|HRAC) (.+)$/);
    if (m) { fam = m[1].toLowerCase(); cod = m[2]; } else { const r = POR_NOMBRE.find(([re]) => re.test(sinTilde(g.n))); if (r) { fam = r[1]; cod = r[2]; } }
    const f = window.Grupos.familias.find((y) => y.id === fam), x = f && f.grupos.find((y) => y.cod === cod);
    return x ? { f, x } : null;
  }
  // ---------------- «Otros» (cultivos sin manual): respuesta general por clase, sin enlazar a problemas de los manuales
  const MANEJO_CULTURAL = {
    "Oomiceto": ["Mejora el drenaje y evita el encharcamiento.", "Da aireación: distancias adecuadas, podas y control de malezas.", "Retira y saca del lote las partes afectadas.", "Evita regar por aspersión al final del día."],
    "Deuteromiceto": ["Retira hojas, frutos y rastrojos enfermos.", "Da aireación y evita que el follaje pase mojado.", "Nutre de forma equilibrada: las plantas débiles se enferman más.", "Rota cultivos y usa semilla o plantas sanas."],
    "Ascomiceto": ["Poda para que entre luz y circule el aire.", "Retira con cuidado las partes con moho, sin sacudirlas.", "Evita el exceso de nitrógeno.", "Revisa seguido y actúa con los primeros síntomas."],
    "Basidiomiceto": ["Retira hojas o tejidos con pústulas o agallas.", "Elimina plantas voluntarias y hospederos cercanos.", "Usa variedades tolerantes cuando existan.", "Nutre de forma equilibrada y da aireación."],
    "Bacteria": ["Elimina el tejido enfermo y sácalo del lote.", "Desinfecta las herramientas entre planta y planta.", "Evita heridas y no trabajes con las plantas mojadas.", "Usa material de siembra sano y mejora el drenaje."],
    plaga: ["Monitorea cada semana antes de decidir aplicar.", "Elimina malezas hospederas y restos con la plaga.", "Cuida los insectos benéficos y usa trampas cuando sirvan.", "Rota los modos de acción si vuelves a aplicar."],
    "Picador-chupador (estilete)": ["Usa plantas y almácigos sanos.", "Incorpora materia orgánica.", "Rota con cultivos que no sean hospederos.", "Lava herramientas y botas al cambiar de lote."],
    maleza: ["Controla antes de que la maleza produzca semilla.", "Cubre el suelo con mulch o coberturas.", "Limpia herramientas y equipos entre lotes.", "Combina control manual o mecánico con el químico."],
  };
  const COMO_SE_MANEJA = { "Oomiceto": "lancha", "Deuteromiceto": "mancha foliar", "Ascomiceto": "oídio o polvo", "Basidiomiceto": "roya o carbón", "Bacteria": "bacteria",
    "Masticador": "plaga que mastica", "Masticador-lamedor": "plaga que raspa y lame", "Picador-chupador": "plaga que chupa", "Picador-chupador (quelíceros)": "ácaro",
    "Picador-chupador (estilete)": "nematodo", "Raspador (rádula)": "babosa o caracol", "Hoja ancha": "maleza de hoja ancha", "Gramíneas": "pasto (gramínea)", "No selectivo (control total)": "control total de malezas" };
  const claseEscrita = (texto) => { const t = sinTilde(texto).trim(), m = MALEZA_ESCRITA.find(([x]) => x.test(t)); if (m) return { clase: m[1] };
    const d = L.claseDeBusqueda(texto); return d && L.CLASES[d.clase] ? d : null; };
  // productos útiles para una clase (mismas reglas de la búsqueda normal): específicos por eficiencia y preventivos aparte
  function productosUtiles(clase, gf, texto, pr0) {
    const maleza = L.CLASES[clase].tipo === "maleza";
    const sirve = ({ p, rec }) => { if (rec) return true; if (maleza) { const c = controlProd(p); return !c.length || c.some((y) => y.usos.some((u) => USO_CLASE[clase].includes(u))); }
      const ds = gf.map(fichaDeGrupo).filter((x) => x && codigosProd(p).some((c) => coincideCod(c, { fam: x.f.id, cod: normCod(x.f.id, x.x.cod) })));
      return !ds.length || ds.some((x) => prodCumple(x.f.id, x.x, p, { usos: USO_CLASE[clase], problema: texto, sugerido: true }, !iasFiltradas(x.f.id, x.x, { usos: USO_CLASE[clase] }).some((y) => y.est !== "no"))); };
    const hongo = L.CLASES[clase].tipo === "enfermedad" && clase !== "Bacteria";
    const lista = productosTec(clase, gf, pr0).lista.filter(sirve);
    return { lista: SIN_REPETIR.test(sinTilde(texto || "")) ? unoPorIngrediente(lista) : lista, multi: hongo ? preventivos(clase) : [] };
  }
  function listasAg(clase, texto, pr0, grupos) {
    const hongo = L.CLASES[clase].tipo === "enfermedad" && clase !== "Bacteria";
    const propios = pr0 ? L.gruposDelProblema(pr0) : [];
    const gf = (propios.length ? propios : grupos || L.CLASES[clase].grupos).filter((g) => !(hongo && /^FRAC M/.test(g.c || "")));
    const { lista, multi } = productosUtiles(clase, gf, texto, pr0);
    const fila = (p, rec, n) => `<a class="item" href="${productoHref(p.id, rec && pr0)}"><div class="tx"><b>${n ? n + ". " : ""}${h(p.nombre)}</b><span>${h([p.concentracion || p.ingrediente_activo, "Ver ficha"].filter(Boolean).join(" · "))}</span></div>${ic.flecha}</a>`;
    const mas = (arr, txt) => arr.length > 5 ? `<details class="otras"><summary class="etq">${txt} (${arr.length - 5})</summary><div style="display:flex;flex-direction:column;gap:8px">${arr.slice(5).join("")}</div></details>` : "";
    const a = lista.map((z, i) => fila(z.p, z.rec, i + 1)), b = multi.map((p) => fila(p, null));
    return `${a.slice(0, 5).join("") || `<span class="mini">Aún no hay productos cargados para esta clase.</span>`}${mas(a, "Ver más productos")}
      ${b.length ? `<div class="op2-sec"><span>Aparte: preventivos</span></div>` + b.slice(0, 5).join("") + mas(b, "Ver más preventivos") : ""}`;
  }

  function respuestaGeneral(clase, texto) {
    const info = L.CLASES[clase], hongo = info.tipo === "enfermedad" && clase !== "Bacteria", maleza = info.tipo === "maleza";
    const d = texto ? claseEscrita(texto) : null;
    const gf = ((d && d.clase === clase && d.grupos) || info.grupos).filter((g) => !(hongo && /^FRAC M/.test(g.c || "")));
    const tit = (t) => `<div class="op2-sec"><span>${t}</span></div>`;
    const manejo = MANEJO_CULTURAL[clase] || MANEJO_CULTURAL[info.tipo] || [];
    const nombre = texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : COMO_SE_MANEJA[clase].charAt(0).toUpperCase() + COMO_SE_MANEJA[clase].slice(1);
    return `<div class="card bp-ficha"><div><b>${h(nombre)}</b></div>
        <span class="mini"><b>Clase:</b> ${h(clase)} · en campo se maneja como ${h(COMO_SE_MANEJA[clase])}.</span>
        <span class="mini" style="white-space:pre-line">${h(info.resumen)}</span></div>
      ${tit("Productos del portafolio")}${listasAg(clase, texto, null, gf)}
      ${tit("Manejo cultural")}<div class="card" style="gap:4px;padding:10px 12px">${manejo.map((m) => `<span class="mini">• ${h(m)}</span>`).join("")}</div>
      <div class="aviso ambar" style="padding:8px 10px">${ic.alerta}<div>Respuesta general: confirma en la etiqueta que el producto esté registrado para tu cultivo y revisa la dosis.</div></div>`;
  }

  function vBuscar(q, mantener) {
    const est = ui.bp = Object.assign({ tipo: "plaga", clase: "", prob: "" }, ui.bp || {});
    // al volver atrás desde un producto o grupo se conserva el resultado; al entrar de nuevo desde otro lado, se empieza a explorar desde cero
    const vuelve = !mantener ? ui.bpVolver : null; if (!mantener) ui.bpVolver = null;
    if (!mantener && !vuelve && !(q && (q.c || q.p))) Object.assign(est, { clase: "", prob: "", cuando: "" });
    // llegada desde otra búsqueda con la clase o el problema ya elegidos
    if (q && (q.c || q.p)) {
      const p = q.p && (I.c.problemas || []).find((y) => String(y.id) === String(q.p));
      const c = (q.c && L.CLASES[q.c] ? q.c : p && clasesProblema(p)[0]) || "";
      if (c) Object.assign(est, { tipo: tipoDeClase(c), clase: c, prob: p && tipoDeClase(c) !== "maleza" ? p.nombre : "", cuando: "" });
      try { history.replaceState(null, "", "#/buscar"); } catch (er) {}
    }
    const tipos = TIPOS_BUSCA[est.tipo] || TIPOS_BUSCA.plaga;
    if (!tipos.some((t) => t[0] === est.clase)) Object.assign(est, { clase: "", prob: "" });
    // problemas conocidos (de todos los cultivos, sin repetir nombre)
    const conocidos = [], vistos = new Set();
    (I.c.problemas || []).filter((p) => (p.tipo === "plaga" || p.tipo === "enfermedad") && !/amplio espectro|desinfecc/i.test(p.nombre))
      .sort((a, b) => a.nombre.localeCompare(b.nombre)).forEach((p) => { const k = sinTilde(p.nombre); if (!vistos.has(k) && clasesProblema(p).length) { vistos.add(k); conocidos.push(p); } });
    const deClase = conocidos.filter((p) => clasesProblema(p).includes(est.clase));
    const pr = est.prob ? deClase.find((p) => p.nombre === est.prob) || null : null;
    const plaga = est.tipo === "plaga", maleza = est.tipo === "maleza", cod = plaga ? "IRAC" : maleza ? "HRAC" : "FRAC", hongo = est.tipo === "enfermedad" && est.clase !== "Bacteria";
    let res = "", cabe = "";
    if (est.clase) {
      const info = L.CLASES[est.clase], pc = conClase(pr);
      const escrito = !pr && est.prob ? L.claseDeBusqueda(est.prob) : null; // especie escrita que no está en la lista
      let gf = pc ? L.gruposDelProblema(Object.assign({}, pc, { clasificacion: est.clase })) : escrito && escrito.clase === est.clase ? escrito.grupos : info.grupos;
      gf = gf.filter((g) => !(hongo && /^FRAC M/.test(g.c || "")));
      // malezas: según el momento de aplicación que marca el grupo en HRAC
      if (maleza && est.cuando) gf = gf.filter((g) => { const d = fichaDeGrupo(g); return d && porIngrediente_("hrac", d.x).some((y) => y.otros.includes(est.cuando) && (!y.ctl || y.ctl.usos.some((u) => USO_CLASE[est.clase].includes(u)))); });
      const filtroBP = (sugerido) => ({ usos: USO_CLASE[est.clase], cuando: maleza ? est.cuando : "", problema: pr ? pr.nombre : est.prob, sugerido });
      // el producto queda si el ingrediente de alguno de sus grupos sugeridos sirve para lo buscado
      const sirveProd = (p) => { const ds = gf.map(fichaDeGrupo).filter((d) => d && codigosProd(p).some((c) => coincideCod(c, { fam: d.f.id, cod: normCod(d.f.id, d.x.cod) })));
        return !ds.length || ds.some((d) => prodCumple(d.f.id, d.x, p, filtroBP(true), !iasFiltradas(d.f.id, d.x, { usos: USO_CLASE[est.clase] }).some((y) => y.est !== "no"))); };
      const posPrev = (cod) => { const i = (ORDEN_PREV[est.clase] || []).findIndex((k) => PREV_IA[k][0] === cod.replace(/^M0?/, "M0")); return i < 0 ? 9 : i; };
      const multi = hongo ? window.Grupos.familias[0].grupos.filter((x) => /^M/.test(x.cod) && prodGrupo("frac", x.cod).some((p) => cabeEnTope(p, null))).sort((a, b) => posPrev(a.cod) - posPrev(b.cod)).map((x) => tarjetaGrupo(window.Grupos.familias[0], x, { tope: true, usos: USO_CLASE[est.clase], pref: "bpm", filtro: filtroBP(true) })) : [];
      let { lista, pf, mf } = productosTec(est.clase, gf, pc, est.cuando), okLista = [];
      { // cada producto según lo que controla su ingrediente (y su momento, en malezas)
        const ok = lista.map((z) => { if (!maleza) return !!z.rec || sirveProd(z.p); const d = controlProd(z.p); return !d.length || d.some((y) => y.usos.some((u) => USO_CLASE[est.clase].includes(u)) && (!est.cuando || y.momento.includes(est.cuando))); });
        okLista = ok;
        pf = pf.filter((_, i) => ok[i]).map((t, i) => t.replace(/<b>\d+\. /, "<b>" + (i + 1) + ". "));
      }
      const orden = pf.length ? lista.filter((z, i) => okLista[i]).map((z) => String(z.p.id)) : [];
      const tarjetas = gf.map((g, i) => { const d = fichaDeGrupo(g);
        if (!d) return `<div class="card" style="gap:4px;padding:10px 12px"><div><i class="gf-n">${i + 1}</i><b>${h(g.n)}</b></div></div>`;
        const prods = !g.c && g.re ? prodGrupo(d.f.id, d.x.cod).filter((p) => g.re.test(sinTilde(p.ingrediente_activo || ""))) : undefined;
        return tarjetaGrupo(d.f, d.x, { tope: !maleza, usos: USO_CLASE[est.clase], num: i + 1, pref: "bp" + i, prods, filtro: filtroBP(true), orden }); });
      const tit = (t) => `<div class="op2-sec"><span>${t}</span></div>`;
      const mas = (arr, n, txt) => arr.length > n ? `<details class="otras"><summary class="etq">${txt} (${arr.length - n})</summary><div style="display:flex;flex-direction:column;gap:8px">${arr.slice(n).join("")}</div></details>` : "";
      const ico = tipos.find((t) => t[0] === est.clase);
      const prD = pr || (escrito && est.prob.trim().length >= 4 ? conocidos.find((y) => y.como_actua && clasesProblema(y).includes(est.clase) && L.fonetica(sinTilde(y.nombre)).includes(L.fonetica(sinTilde(est.prob.trim())))) : null); // la especie escrita toma la descripción de su manual
      cabe = `<div class="card bp-ficha"><div>${IC[ico[3]] || ""}<b>${h(pr ? pr.nombre : escrito ? est.prob : ico[1] + " · " + ico[2])}</b></div>
          <span class="mini">${h((prD && prD.como_actua) || info.resumen)}</span>${prD && prD.ciclo ? `<span class="mini"><b>Ciclo de vida:</b> ${h(prD.ciclo)}</span>` : ""}${info.tipo === "enfermedad" ? (!pr && info.especiales ? `<span class="mini">${h(info.especiales)}</span>` : "") : `<span class="mini">${h(info.control)}</span>`}</div>`;
      res = `${tit("Grupos químicos " + cod + " sugeridos")}<span class="mini">Del más eficiente (1) al menos. Toca un grupo para ver el detalle.</span>
        ${plaga ? LEY_LLEGA : maleza ? "" : LEY_CUANDO}${tarjetas.slice(0, 5).join("")}${mas(tarjetas, 5, "Ver más grupos")}
        ${multi.length ? tit("Aparte: multisitios (rotación)") + multi.join("") : ""}
        ${tit("Productos del portafolio")}${segVol()}${pf.slice(0, 5).join("") || `<span class="mini">Aún no hay productos cargados para este tipo.</span>`}${mas(pf, 5, "Ver más productos")}
        ${mf.length ? tit("Aparte: multisitios y preventivos") + mf.slice(0, 5).join("") + mas(mf, 5, "Ver más multisitios") : ""}
        ${est.clase === "Oomiceto" && lista.some((x) => /^Curativo( \+|$)/.test(cuandoProd(x.p, true))) ? `<span class="mini"><b>Curativo:</b> frena infecciones ya establecidas, no recupera tejido dañado. Siempre en mezcla con un protectante y rotando grupo FRAC.</span>` : ""}
        ${maleza ? `<div class="aviso azul" style="padding:10px 12px">${ic.alerta}<div><b>Evita resistencias.</b> Rota el grupo químico HRAC entre aplicaciones y verifica en la etiqueta que el cultivo tolere el herbicida.</div></div>` : notaRotacion({ tipo: est.tipo, ciclo: pr && pr.ciclo })}
        <span class="mini">Usos orientativos. Confirma dosis y registro para el cultivo en la etiqueta.</span>`;
    }
    const ico0 = est.clase && !est.prob ? tipos.find((t) => t[0] === est.clase) : null;
    pintar(`${barra("Buscar problema", "Plagas, enfermedades y malezas", "#/consultas")}
      <main class="cont op2-cont">
        <div class="bp-tipo" role="group" aria-label="Tipo de problema">${[["plaga", "Plagas", "por aparato bucal", IC.plaga], ["enfermedad", "Enfermedades", "por patógeno", IC.enfermedad], ["maleza", "Malezas", "por tipo de hoja", IC.maleza]].filter(() => !est.clase).map(([k, t, s, i]) => `<button type="button" data-tipo="${k}" class="${est.tipo === k ? "sel" : ""}" aria-pressed="${est.tipo === k}">${i}<span><b>${t}</b><small>${s}</small></span></button>`).join("")}</div>
        <input id="bpTxt" class="op2-input" type="search" autocomplete="off" enterkeyhint="search" aria-label="Buscar plaga, enfermedad, maleza o clase de hongo" placeholder="Busca: deuteromiceto, roya, cogollero, Fusarium…" value="${h(est.prob || (ico0 ? ico0[1] : ""))}">
        <div id="bpSug" class="bp-sug"></div>
        <div class="bp-clases">${tipos.filter(() => !est.clase).map(([k, t, s, i]) => `<button type="button" data-clase="${h(k)}" class="${est.clase === k ? "sel" : ""}" aria-pressed="${est.clase === k}">${IC[i] || ""}<b>${t}</b><small>${s}</small></button>`).join("")}</div>
        ${est.clase && deClase.length ? `<label class="campo">¿Cuál es el problema?<select id="bpProb"><option value="">Todos (general)</option>${deClase.map((p) => `<option ${p.nombre === est.prob ? "selected" : ""} value="${h(p.nombre)}">${h(p.nombre)}</option>`).join("")}</select></label>` : ""}
        ${est.clase && maleza ? `<label class="campo">¿Cuándo vas a aplicar?<select id="bpCuando">${[["", "Todos"], ["pre", "Preemergencia (antes de que nazca)"], ["post", "Postemergencia (ya nacida)"]].map(([v, t]) => `<option value="${v}" ${est.cuando === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>` : ""}
        <span class="mini" id="bpAviso"></span>
        ${est.prob ? `<button type="button" class="btn sec chico" id="bpVolver">Volver a explorar</button>` : ""}
        <div id="bpRes">${cabe}${res || `<div class="vacio">Toca un tipo para ver los grupos químicos y los productos.</div>`}</div>
      </main>`, "consultas");
    const re = (c) => { const y = window.scrollY; Object.assign(est, c); guardarUI(); vBuscar(null, true); window.scrollTo(0, y); };
    $$("[data-tipo]").forEach((b) => b.addEventListener("click", () => re({ tipo: b.dataset.tipo, clase: "", prob: "", cuando: "" })));
    $$("[data-clase]").forEach((b) => b.addEventListener("click", () => re({ clase: b.dataset.clase, prob: "", cuando: "" })));
    const resBP = $("#bpRes"); if (resBP) resBP.addEventListener("click", (e) => { if (e.target.closest("a[href]")) { ui.bpVolver = { y: window.scrollY }; guardarUI(); } });
    if (vuelve && vuelve.y) setTimeout(() => window.scrollTo(0, vuelve.y), 0);
    const vol = $("#bpVolver"); if (vol) vol.addEventListener("click", () => re({ clase: "", prob: "", cuando: "" }));
    const sel = $("#bpProb"); if (sel) sel.addEventListener("change", (e) => re({ prob: e.target.value }));
    const cu = $("#bpCuando"); if (cu) cu.addEventListener("change", (e) => re({ cuando: e.target.value }));
    // barra de búsqueda: clases (deuteromiceto, roya…), nombres de los manuales y especies que no están en ellos
    const CLAVES = { "Oomiceto": "oomiceto oomicetos lancha lanchas mildiu mildeo tizon", "Deuteromiceto": "deuteromiceto deuteromicetos hongo hongos mancha manchas foliares imperfectos", "Ascomiceto": "ascomiceto ascomicetos oidio oidios polvo polvos ceniza hongo hongos", "Basidiomiceto": "basidiomiceto basidiomicetos roya royas pustula carbon hongo hongos", "Bacteria": "bacteria bacterias bacteriosis",
      "Hoja ancha": "hoja ancha dicotiledonea maleza malezas", "Gramíneas": "gramineas gramineo pasto pastos maleza malezas", "No selectivo (control total)": "no selectivo control total maleza malezas", "Masticador": "masticador gusano gusanos oruga orugas plaga plagas", "Masticador-lamedor": "lamedor avispa avispas trips plaga plagas", "Picador-chupador": "picador chupador pulgon pulgones chinche chinches mosca blanca plaga plagas", "Picador-chupador (quelíceros)": "quiliceros acaro acaros plaga plagas", "Picador-chupador (estilete)": "estilete nematodo nematodos plaga plagas", "Raspador (rádula)": "radula raspador babosa babosas caracol caracoles plaga plagas" };
    const todasClases = Object.keys(TIPOS_BUSCA).flatMap((k) => TIPOS_BUSCA[k].map((t) => ({ tipo: k, c: t[0], tit: t[1], sub: t[2], ico: t[3] })));
    const sugerir = (v) => {
      const t = sinTilde(v).trim(), caja = $("#bpSug"); if (!caja) return;
      const main = caja.closest("main"); if (main) main.classList.toggle("bp-buscando", t.length >= 2);
      if (t.length < 2) { caja.innerHTML = ""; if (!v.trim() && (est.clase || est.prob)) re({ clase: "", prob: "", cuando: "" }); return; } // texto borrado: vuelven los botones de explorar
      const btn = (d, tit, sub, ico) => `<button type="button" class="bp-sg" ${Object.entries(d).map(([k, x]) => `data-${k}="${h(x)}"`).join(" ")}>${IC[ico] || ""}<span><b>${h(tit)}</b><small>${h(sub)}</small></span></button>`;
      const cl = todasClases.filter((x) => { const tx = sinTilde(x.tit + " " + x.sub + " " + x.c + " " + (CLAVES[x.c] || "")); return [t, sinTilde(L.traducir(v)).trim()].some((q) => q.length >= 2 && (tx.split(/\s+/).some((w) => w.startsWith(q)) || tx.includes(q))); }).slice(0, 2);
      // se busca por lo escrito, por su traducción (inglés → español) y por cómo suena (fitoftora = Phytophthora, botritis = Botrytis)
      const tr = sinTilde(L.traducir(v)).trim(), fo = (x) => L.fonetica(x), terms = [...new Set([t, tr].filter((x) => x.length >= 2))];
      const hallar = (tt) => { const ex = conocidos.filter((y) => tt.split(/\s+/).every((w) => sinTilde(y.nombre).includes(w))); if (ex.length) return ex;
        const sonido = conocidos.filter((y) => { const nf = fo(y.nombre); return tt.split(/\s+/).every((w) => nf.includes(fo(w))); });
        return sonido; };
      const prAll = []; terms.forEach((tt) => hallar(tt).forEach((y) => { if (!prAll.includes(y)) prAll.push(y); }));
      if (!prAll.length && t.length >= 5) conocidos.filter((y) => coincideBusqueda(t, sinTilde(y.nombre))).forEach((y) => prAll.push(y)); // errores de escritura
      const pr = prAll.slice(0, 8);
      let html = "", ficha = false;
      { // lo escrito aparece primero como ficha: clase y descripción; abajo van los manuales parecidos
        const dq = MALEZA_ESCRITA.find(([x]) => x.test(t)) ? null : L.claseDeBusqueda(v.trim()) || L.claseDeBusqueda(tr), c0 = dq ? dq.clase : "";
        if (c0 && TIPOS_BUSCA[tipoDeClase(c0)]) {
          const tt = TIPOS_BUSCA[tipoDeClase(c0)].find((x) => x[0] === c0), man = pr.find((y) => sinTilde(y.nombre) === t), ter = v.trim().charAt(0).toUpperCase() + v.trim().slice(1);
          const prC = man || pr.find((y) => y.como_actua && clasesProblema(y).includes(c0)), d0 = String((prC && prC.como_actua) || L.CLASES[c0].resumen || ""), desc = d0.length > 170 ? d0.slice(0, 167).replace(/\s+\S*$/, "") + "…" : d0;
          html += btn({ t: tipoDeClase(c0), c: c0, p: man ? man.nombre : v.trim() }, "«" + ter + "» · " + (tt ? tt[1] + " (" + tt[2] + ")" : c0), desc, tt ? tt[3] : ""); ficha = true;
        }
      }
      if (cl.length) html += `<div class="mini"><b>Clases</b></div>` + cl.map((x) => btn({ t: x.tipo, c: x.c }, x.tit + " · " + x.sub, x.tipo === "enfermedad" ? "Clase de patógeno" : x.tipo === "plaga" ? "Tipo de plaga" : "Tipo de maleza", x.ico)).join("");
      const nombres = pr.map((y) => sinTilde(y.nombre));
      const fichas = (I.c.problemas || []).filter((y) => (y.tipo === "plaga" || y.tipo === "enfermedad") && nombres.includes(sinTilde(y.nombre)) && clasesProblema(y).length).sort((a, b) => nombres.indexOf(sinTilde(a.nombre)) - nombres.indexOf(sinTilde(b.nombre)));
      if (fichas.length) html += `<div class="mini"><b>En los manuales</b></div>` + fichas.map((y) => { const c = clasesProblema(y)[0], inf = TIPOS_BUSCA[tipoDeClase(c)].find((x) => x[0] === c); return btn({ ficha: y.id }, y.nombre, (y.tipo === "plaga" ? "Plaga" : "Enfermedad") + " · Manual de " + ((cultivo(y.cultivo_id) || {}).nombre || ""), inf ? inf[3] : ""); })
        .map((b, i, arr) => i === 3 ? `<div id="bpMasL" hidden>${arr.slice(3).join("")}</div><button type="button" class="bp-mas">Ver más (${arr.length - 3})</button>` : i > 3 ? "" : b).join("");
      if (!pr.length && !ficha) {
        const m = MALEZA_ESCRITA.find(([x]) => x.test(t)), d = m ? null : L.claseDeBusqueda(v.trim());
        const c = m ? m[1] : d && d.clase;
        if (c && !cl.some((x) => x.c === c && !m)) { const inf = TIPOS_BUSCA[tipoDeClase(c)].find((x) => x[0] === c); html += `<div class="mini"><b>No está en los manuales</b></div>` + btn({ t: tipoDeClase(c), c, p: m ? "" : v.trim(), n: "1" }, "«" + v.trim() + "» → " + (inf ? inf[1] : c), "Se sugieren los grupos de su clase", inf ? inf[3] : ""); }
      }
      caja.innerHTML = html || `<span class="mini">No encontré «${h(v.trim())}». Prueba con la clase (deuteromiceto, roya, hoja ancha…) o toca un tipo abajo.</span>`;
    };
    const bus = $("#bpTxt"); let tb;
    bus.addEventListener("focus", () => bus.select());
    bus.addEventListener("input", () => { clearTimeout(tb); tb = setTimeout(() => sugerir(bus.value), 150); });
    bus.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; e.preventDefault(); clearTimeout(tb); sugerir(bus.value); const b0 = $("#bpSug .bp-sg"); if (b0) b0.click(); });
    $("#bpSug").addEventListener("click", (e) => { const mb = e.target.closest(".bp-mas"); if (mb) { const l = $("#bpMasL"); if (l) l.hidden = false; mb.remove(); return; } const b = e.target.closest(".bp-sg"); if (!b) return; clearTimeout(tb);
      if (b.dataset.ficha) { ui.bpVolver = { y: 0 }; guardarUI(); location.hash = "#/problema/" + b.dataset.ficha + "?desde=bp"; return; } re({ tipo: b.dataset.t, clase: b.dataset.c, prob: b.dataset.p || "", cuando: "" }); });
    $$(".gr-item").forEach((d) => d.addEventListener("toggle", () => { if (d.open) grAbiertos.add(d.dataset.k); else grAbiertos.delete(d.dataset.k); }));
    conectarVol(() => vBuscar(null, true));
  }

  function pintarConsulta(q) {
    const box = $("#consultaRes"); if (!box) return;
    q = String(q || "").trim();
    const tec = esTecnico();
    if (q.length < 3 && !(tec && q && codigoBuscado(q))) { box.innerHTML = ""; return; }
    if (q.length < 3) { box.innerHTML = buscarProductosTec(q) || `<span class="mini">No hay productos de ese grupo en el portafolio.</span>`; return; }
    const r = L.interpretarConsulta(q, I.c), nomC = (id) => (cultivo(id) || {}).nombre || id;
    const base = tec && !r.intencion ? buscarBaseTec(q, !r.clase && !r.problemas.length) : "";
    // si lo escrito es una molécula, un grupo o una etiqueta (y no una plaga o enfermedad), se muestra eso
    if (base && !r.clase) {
      const prod = buscarProductosTec(q);
      box.innerHTML = base + (r.problemas.length ? `<div class="mini"><b>En los manuales</b></div>` + r.problemas.slice(0, 3).map((pr) => `<a class="item" href="#/problema/${h(pr.id)}?desde=buscar"><div class="tx"><b>${h(pr.nombre)}</b></div>${ic.flecha}</a>`).join("") : "")
        + (prod ? `<details class="otras"><summary class="etq">Otras coincidencias en el portafolio</summary>${prod}</details>` : "");
      conectarBase(); return;
    }
    const item = (href, titulo, sub) => `<a class="item" href="${h(href)}"><div class="tx"><b>${h(titulo)}</b>${sub ? `<span>${h(sub)}</span>` : ""}</div>${ic.flecha}</a>`;
    const recDe = (pr) => { const rec = (I.recs[pr.id] || []).find((x) => P(x.producto_id)); return rec ? "Recomendado: " + P(rec.producto_id).nombre : ""; };
    const conFert = cultivos().filter((c) => etapasDe(c.id).some((e) => (I.fert[e.id] || []).length)).map((c) => c.id);
    let html = "";
    if (r.intencion === "fertilizacion") {
      const cs = (r.cultivos.length ? r.cultivos : conFert).filter((id) => conFert.includes(id));
      html += cs.map((id) => item("#/fertilizacion/" + id, "Plan de fertilización · " + nomC(id), "Al suelo, foliar y enmiendas por etapa")).join("");
    }
    if (r.intencion === "plan") html += (r.cultivos.length ? r.cultivos : cultivos().map((c) => c.id)).map((id) => item("#/plan/" + id, "Plan sanitario · " + nomC(id), "Qué aplicar en cada etapa")).join("");
    const irA = (pr) => "#/problema/" + pr.id + "?desde=buscar";
    const origen = (pr) => "Manual de " + nomC(pr.cultivo_id) + " · " + recDe(pr);
    html += r.problemas.slice(0, 5).map((pr) => item(irA(pr), pr.nombre, origen(pr))).join("");
    if (!html && !r.relacionados.length && r.cultivos.length) html += r.cultivos.map((id) => item("#/cultivo/" + id, "Manual técnico de " + nomC(id), "Plagas, enfermedades, malezas y nutrición")).join("");
    const nomClase = r.clase ? (CLS_NOM[r.clase.clase] || r.clase.clase.toLowerCase()) : "";
    const cult0 = r.cultivos.length ? nomC(r.cultivos[0]) : "";
    const botones = () => `<div class="acciones">${navigator.onLine !== false ? `<a class="btn sec chico" href="${h("https://www.google.com/search?q=" + encodeURIComponent(q + " control" + (cult0 ? " en " + cult0 : "") + " Ecuador"))}" target="_blank" rel="noopener">Buscar en internet</a>` : ""}
      <a class="btn wa chico" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", tengo este problema" + (cult0 ? " en mi " + cult0 : "") + ": " + q + ". ¿Qué me recomienda?"))}" target="_blank" rel="noopener">${ic.wa}Preguntar a mi asesor</a></div>`;
    // plaga, enfermedad o especie que se puede ubicar en nuestra clasificación: primero la clase y los productos del
    // portafolio por eficiencia; luego lo que hay en los manuales (o lo parecido, si no está documentado)
    if (r.clase && !r.intencion) {
      const ter = q.charAt(0).toUpperCase() + q.slice(1), esEnf = L.CLASES[r.clase.clase].tipo === "enfermedad";
      const manual = (lista) => lista.map((pr) => item("#/problema/" + pr.id + "?desde=buscar", pr.nombre, "Manual de " + nomC(pr.cultivo_id) + " · " + recDe(pr))).join("");
      const documentado = r.problemas.length > 0, pr0 = r.problemas[0];
      if (tec) { box.innerHTML = consultaTec(q, r, botones); conectarVol(() => pintarConsulta(q)); return; }
      const claseTxt = r.clase.clase === "Bacteria" ? "es una <b>bacteria</b>" : esEnf ? `es un hongo <b>${h(r.clase.clase)}</b>` : `es una plaga <b>${h(r.clase.clase.toLowerCase())}</b>`;
      box.innerHTML = `<div class="aviso azul" style="padding:8px 10px">${ic.alerta}<div>Por su clasificación, <b>«${h(ter)}»</b> ${claseTxt}. Estos productos de nuestro portafolio pueden servir, del más eficiente (1) al menos:</div></div>
        ${listasAg(r.clase.clase, q, documentado ? conClase(pr0) : null, r.clase.grupos)}
        <span class="mini">Confirma la dosis para tu cultivo en la etiqueta o con tu asesor.</span>
        ${documentado
          ? `<div class="mini" style="margin-top:4px"><b>En nuestros manuales</b></div>${manual(r.problemas.slice(0, 4))}${r.relacionados.length ? `<div class="mini"><b>También relacionado</b></div>${manual(r.relacionados.slice(0, 3))}` : ""}`
          : `<div class="aviso ambar" style="padding:8px 10px">${ic.alerta}<div>No tenemos información específica de «${h(ter)}» en los manuales${r.relacionados.length ? ", pero tenemos estos similares:" : "."}</div></div>${manual(r.relacionados.slice(0, 3))}${botones()}`}`;
      return;
    }
    if (r.relacionados.length) html += `<div class="mini" style="margin-top:4px"><b>${r.problemas.length ? "También relacionado" : r.clase ? "Del mismo tipo (" + h(nomClase) + ") en nuestros manuales" : "Relacionado en nuestros manuales"}</b></div>` +
      r.relacionados.slice(0, 4).map((pr) => item(irA(pr), pr.nombre, origen(pr))).join("");
    const prodTec = tec ? buscarProductosTec(q) : "";
    const directo = r.problemas.length || r.intencion || prodTec;
    html += directo ? "" : `<div class="aviso ambar" style="padding:8px 10px">${ic.alerta}<div>${html ? "No encontramos exactamente «" + h(q) + "» en los manuales; revisa lo relacionado o consulta." : "Aún no tenemos «" + h(q) + "» documentado en los manuales."}</div></div>${botones()}`;
    // si lo buscado es un producto, un ingrediente activo o un grupo químico, el portafolio va primero
    box.innerHTML = prodTec && !r.problemas.length && !r.intencion ? prodTec + html : html + prodTec;
  }

  // ------------------------------------------------------------ CULTIVO: manual técnico
  // ---------------- deficiencias de elementos dentro del manual (resumen; la ficha completa está en Consultas técnicas) ----------------
  const ORDEN_DEF = { pitahaya: "N Ca K Mg B Zn Fe P S Mn Cu Mo Cl Ni", cacao: "N K Mg Zn B Ca P S Fe Mn Cu Mo Cl Ni", maiz: "N P K Zn Mg S B Ca Fe Mn Cu Mo Cl Ni", malanga: "K N Mg Ca P B Zn S Fe Mn Cu Mo Cl Ni" };
  const dibujoDef = (n, cid) => (cid === "pitahaya" ? window.Nutri.tallo(n) : window.Nutri.hoja(n.id));
  function bloqueDeficiencias(cid, todos) {
    const N = window.Nutri; if (!N) return "";
    const ya = sinTilde(todos.filter((p) => p.tipo === "nutricion" && /deficien/i.test(p.nombre)).map((p) => p.nombre).join(" "));
    const NOMBRES = { N: "nitrogeno", P: "fosforo", K: "potasio", Ca: "calcio", Mg: "magnesio", S: "azufre", Fe: "hierro", Mn: "manganeso", Zn: "zinc", Cu: "cobre", B: "boro", Mo: "molibdeno", Cl: "cloro", Ni: "niquel" };
    const orden = (ORDEN_DEF[cid] || ORDEN_DEF.maiz).split(" "), por = (id) => N.lista.find((n) => n.id === id);
    const lista = orden.map(por).filter((n) => n && !(ya && ya.includes(NOMBRES[n.id])));
    if (!lista.length) return "";
    const corto = (t) => { const f = String(t).split(/(?<=\.)\s/)[0]; return f.length > 120 ? f.slice(0, 117).replace(/\s+\S*$/, "") + "…" : f; };
    const fila = (n) => `<a class="item" href="#/deficiencia/${h(cid)}/${h(n.id)}"><span class="nu-mini nu-mini-g">${dibujoDef(n, cid)}</span><div class="tx" style="flex:1"><b>Falta de ${h(n.nombre.toLowerCase())} (${h(n.sim)})</b><span>${h(corto(n.cult[cid] || n.def.sint))}</span></div>${ic.flecha}</a>`;
    return `<a class="ag-resumen" href="#/mi-planta?ini=1" style="margin-top:8px">${IC.nutricion || IC.abono}<span><b>¿Qué le falta a mi planta?</b><small>Responde 3 preguntas y te sugiere</small></span>${ic.flecha}</a>
      <div class="etq" style="margin-top:8px">Deficiencias de elementos</div>
      ${cid === "pitahaya" ? `<div class="aviso azul" style="padding:10px 12px">${ic.alerta}<div>La pitahaya no tiene hojas verdaderas: los síntomas se ven en los tallos y brotes.</div></div>` : ""}
      <div class="lista">${lista.slice(0, 7).map(fila).join("")}</div>
      ${lista.length > 7 ? `<details class="otras"><summary class="etq">Ver los demás elementos (${lista.length - 7})</summary><div class="lista">${lista.slice(7).map(fila).join("")}</div></details>` : ""}
      <span class="mini">Guía orientativa por síntomas. Confírmala con tu asesor o con un análisis de suelo u hoja antes de aplicar.</span>`;
  }
  // ---------------- Asistente para el agricultor: "Mi planta se ve rara" (qué elemento puede faltar) ----------------
  let mp = { paso: 1, cult: null, donde: null, que: [] };
  function vPlanta(q) {
    const N = window.Nutri; if (!N) return vNoEncontrado();
    // cada paso tiene su dirección: la flecha atrás regresa al paso anterior y, desde un producto, al resultado
    if (q && q.ini) { mp = { paso: 1, cult: ui.cultivo || (cultivos()[0] || {}).id, donde: null, que: [] };
      try { history.replaceState(null, "", "#/mi-planta?paso=1"); const t = pila[pila.length - 1]; if (t && t.h.startsWith("#/mi-planta")) t.h = "#/mi-planta?paso=1"; } catch (er) {} }
    else if (q && q.paso) mp.paso = Math.min(4, Math.max(1, Number(q.paso) || 1));
    if (mp.paso > 2 && !mp.donde) mp.paso = 1; // se recargó la app: no quedan respuestas
    if (!mp.cult) mp.cult = ui.cultivo || (cultivos()[0] || {}).id;
    const cid = mp.cult, pit = cid === "pitahaya", c = cultivo(cid) || {}, otro = cid === "otro";
    const po = (id) => N.lista.find((n) => n.id === id);
    const OPC = [["uni", "Toda la hoja amarilla, pareja", "N"], ["ent", "Amarilla, pero las venas siguen verdes", "Fe"], ["bor", "Bordes o puntas secas, como quemadas", "K"], ["man", "Manchas secas o color bronce", "Mn"], ["mor", "Morada o rojiza", "P"], ["def", "Hojas chicas, torcidas o deformes", "Zn"], ["yem", "Se seca el brote o la yema", "Ca"], ["ena", "Planta bajita, entrenudos cortos", "Zn"], ["fru", "Fruto rajado o mal cuajado", "B"]];
    const txtOpc = (k, s) => pit ? s.replace("Toda la hoja amarilla, pareja", "Todo el tallo amarillo, parejo").replace("Amarilla, pero las venas siguen verdes", "Amarillo, pero las costillas siguen verdes").replace("Hojas chicas, torcidas o deformes", "Brotes chicos, torcidos o deformes").replace("Bordes o puntas secas, como quemadas", "Bordes o puntas secas, como quemados").replace("Morada o rojiza", "Morado o rojizo") : s;
    const dib = (id) => (pit ? N.tallo(po(id)) : N.hoja(id));
    const DON = [["vie", pit ? "Tallos viejos (los de abajo)" : "Hojas de abajo (las más viejas)"], ["med", pit ? "Tallos de la mitad" : "Hojas de en medio"], ["jov", pit ? "Brotes y tallos nuevos" : "Hojas de arriba (las nuevas)"], ["todas", "No sé / toda la planta"]];
    const barraPaso = (n) => `<div class="mp-pasos" aria-label="Paso ${n} de 4">${[1, 2, 3, 4].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</div>`;
    let cuerpo = "", sub = "";
    if (mp.paso === 1) {
      sub = "Paso 1 de 4 · Tu cultivo";
      cuerpo = `<h2 class="mp-t">¿Qué cultivo es?</h2><div class="op2-cultivos mp-cults" role="group" aria-label="Cultivo">${cultivos().map((x) => `<button type="button" data-mc="${h(x.id)}" class="${x.id === cid ? "sel" : ""}"><span>${icoCult(x.id)}</span>${h(x.nombre.split(/[ /]/)[0])}</button>`).join("")}<button type="button" data-mc="otro" class="${cid === "otro" ? "sel" : ""}"><span class="mp-otro">+</span>Otro cultivo</button></div>${cid === "otro" ? `<p class="mini">Si tu cultivo no está, te damos una orientación general que sirve para casi cualquier planta de hojas.</p>` : ""}<button type="button" class="btn op2-grande" data-ir="2">Siguiente</button>`;
    } else if (mp.paso === 2) {
      sub = "Paso 2 de 4 · Dónde empieza";
      cuerpo = `<h2 class="mp-t">¿Dónde empieza a verse el problema?</h2>${pit ? `<p class="mini">La pitahaya no tiene hojas verdaderas: mira los tallos.</p>` : ""}<div class="mp-grid">${DON.map(([k, tx]) => `<button type="button" class="mp-op" data-md="${k}">${k === "todas" ? `<span class="mp-ic">?</span>` : N.planta([k])}<b>${tx}</b></button>`).join("")}</div>`;
    } else if (mp.paso === 3) {
      sub = "Paso 3 de 4 · Cómo se ve";
      cuerpo = `<h2 class="mp-t">¿Cómo se ve${pit ? "n" : ""}?</h2><p class="mini">Puedes marcar hasta 2.</p><div class="mp-grid">${OPC.map(([k, tx, id]) => `<button type="button" class="mp-op ${mp.que.includes(k) ? "sel" : ""}" data-mq="${k}" aria-pressed="${mp.que.includes(k)}">${dib(id)}<b>${h(txtOpc(k, tx))}</b></button>`).join("")}</div><button type="button" class="btn op2-grande" data-ir="4" ${mp.que.length ? "" : "disabled"}>Ver qué puede ser</button>`;
    } else {
      sub = "Paso 4 de 4 · Resultado";
      const orden = (ORDEN_DEF[cid] || ORDEN_DEF.maiz).split(" ");
      const res = N.lista.map((n) => { let sc = 0; if (mp.donde && mp.donde !== "todas" && n.def.donde.includes(mp.donde)) sc += 3; mp.que.forEach((k) => { if (n.def.patron.includes(k)) sc += 2; });
        const okD = !mp.donde || mp.donde === "todas" || n.def.donde.includes(mp.donde), okQ = !mp.que.length || mp.que.some((k) => n.def.patron.includes(k)); return { n, sc, ok: okD && okQ }; })
        .filter((x) => x.sc > 0 && x.ok).sort((x, y) => y.sc - x.sc || orden.indexOf(x.n.id) - orden.indexOf(y.n.id));
      const wa = (txt) => `<a class="btn wa op2-grande" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", " + txt))}" target="_blank" rel="noopener">${ic.wa}Consultar a mi asesor</a>`;
      if (!res.length) cuerpo = `<div class="aviso ambar">${ic.alerta}<div>Con lo que marcaste no logro ubicar un elemento. Puede ser otra causa (plaga, raíz, agua). Envía una foto a tu asesor.</div></div>${wa("en mi " + (c.nombre || "cultivo de ___ (escribe cuál es)") + " veo un problema en la planta que no logro identificar. Le envío foto.")}`;
      else {
        const n = res[0].n, otros = res.slice(1, 3), prods = n.corr.prods.map((nom) => (I.c.productos || []).find((p) => sinTilde(p.nombre) === sinTilde(nom))).filter(Boolean);
        cuerpo = `<div class="card mp-res"><small>Lo más probable es</small><h2>Falta de ${h(n.nombre.toLowerCase())} (${h(n.sim)})</h2><div class="nu-dib">${dibujoDef(n, cid)}${N.planta(n.def.donde)}</div><p style="margin:0">${h(n.cult[cid] || n.def.sint)}</p>${otro ? `<p class="mini" style="margin:0">Orientación general para cualquier cultivo; tu asesor puede afinarla.</p>` : ""}</div>
          <div class="card" style="gap:6px"><b>Qué se puede hacer</b><p style="margin:0">${h(n.corr.via)}</p><p class="mini" style="margin:0">La dosis y el momento te los da tu asesor, según el análisis y la etiqueta.</p></div>
          ${prods.length ? `<div class="card" style="gap:6px"><b>Productos que pueden ayudar</b>${prods.slice(0, 4).map((p) => `<a class="item" href="#/calcular?p=${h(p.id)}"><div class="tx"><b>${h(p.nombre)}</b><span>${h([p.ingrediente_activo, p.categoria].filter(Boolean).join(" · "))}</span></div>${ic.flecha}</a>`).join("")}</div>` : ""}
          ${otros.length ? `<div class="etq">También podría ser</div><div class="lista">${otros.map(({ n: o }) => `<a class="item" href="#/deficiencia/${h(cid)}/${h(o.id)}"><span class="nu-mini nu-mini-g">${dibujoDef(o, cid)}</span><div class="tx" style="flex:1"><b>Falta de ${h(o.nombre.toLowerCase())} (${h(o.sim)})</b></div>${ic.flecha}</a>`).join("")}</div>` : ""}
          <div class="aviso ambar" style="padding:10px 12px">${ic.alerta}<div>Estos síntomas se parecen a los de plagas, enfermedades de la raíz, falta o exceso de agua y problemas del suelo. Confírmalo con tu asesor antes de aplicar.</div></div>
          ${wa(otro ? "en mi cultivo de ___ (escribe cuál es) veo síntomas que parecen falta de " + n.nombre.toLowerCase() + ". ¿Me puede orientar?" : "en mi " + c.nombre + " veo síntomas que parecen falta de " + n.nombre.toLowerCase() + ". ¿Me puede orientar?")}`;
      }
      cuerpo += `<button type="button" class="btn sec" data-ir="1">Empezar de nuevo</button>`;
    }
    pintar(`${barra("Mi planta se ve rara", sub, mp.paso === 1 ? "#/ayuda" : "#/ayuda")}<main class="cont op2-cont">${barraPaso(mp.paso)}${cuerpo}${mp.paso > 1 && mp.paso < 4 ? `<button type="button" class="btn sec" data-ir="${mp.paso - 1}" data-atras="1">Atrás</button>` : ""}</main>`, "ayuda");
    const ir = (p) => { if (p === 1) { mp.donde = null; mp.que = []; } location.hash = "#/mi-planta?paso=" + p; };
    $$("[data-ir]").forEach((b) => b.addEventListener("click", () => { const p = Number(b.dataset.ir); if (b.dataset.atras) volverAtras("#/mi-planta?paso=" + p); else ir(p); }));
    $$("[data-mc]").forEach((b) => b.addEventListener("click", () => { mp.cult = b.dataset.mc; if (mp.cult !== "otro") { ui.cultivo = mp.cult; guardarUI(); } vPlanta(); }));
    $$("[data-md]").forEach((b) => b.addEventListener("click", () => { mp.donde = b.dataset.md; ir(3); }));
    $$("[data-mq]").forEach((b) => b.addEventListener("click", () => { const k = b.dataset.mq, i = mp.que.indexOf(k); if (i >= 0) mp.que.splice(i, 1); else { if (mp.que.length >= 2) mp.que.shift(); mp.que.push(k); } const y = window.scrollY; vPlanta(); window.scrollTo(0, y); }));
  }
  function vDeficiencia(cid, eid) {
    const c = cultivo(cid), n = window.Nutri && window.Nutri.lista.find((x) => x.id === eid); if (!c || !n) return vNoEncontrado();
    const N = window.Nutri, nomDonde = { vie: "las hojas viejas (las de abajo)", med: "las hojas medias", jov: "las hojas jóvenes (las de arriba)" };
    const donde = cid === "pitahaya" ? n.def.donde.map((d) => ({ vie: "los tallos viejos", med: "los tallos de la mitad", jov: "los brotes y tallos nuevos" }[d])).join(" y ") : n.def.donde.map((d) => nomDonde[d]).join(" y ");
    const prods = n.corr.prods.map((nom) => (I.c.productos || []).find((p) => sinTilde(p.nombre) === sinTilde(nom))).filter(Boolean);
    pintar(`${barra("Falta de " + n.nombre.toLowerCase() + " (" + n.sim + ")", "Deficiencia en " + c.nombre, "#/cultivo/" + h(cid))}
      <main class="cont op2-cont">
        <div class="card nu-dib" style="padding:12px;align-items:center">${dibujoDef(n, cid)}${N.planta(n.def.donde)}<div class="nu-dib-t"><small>Aparece primero en</small><b>${h(donde)}</b></div></div>
        <div class="card" style="gap:6px"><b>Cómo se ve en ${h(c.nombre.toLowerCase())}</b><p style="margin:0">${h(n.cult[cid] || n.def.sint)}</p></div>
        <div class="card" style="gap:6px"><b>Qué hacer</b><p style="margin:0">${h(n.corr.via)}</p><p class="mini" style="margin:0">Dosis y momento según tu asesor, el análisis y la etiqueta del producto.</p></div>
        ${prods.length ? `<div class="card" style="gap:6px"><b>Productos que pueden ayudar</b>${prods.map((p) => `<a class="item" href="#/calcular?p=${h(p.id)}"><div class="tx"><b>${h(p.nombre)}</b><span>${h([p.ingrediente_activo, p.categoria].filter(Boolean).join(" · "))}</span></div>${ic.flecha}</a>`).join("")}</div>` : ""}
        <div class="aviso ambar" style="padding:10px 12px">${ic.alerta}<div>Estos síntomas se parecen a los de plagas, enfermedades de la raíz, falta o exceso de agua y problemas del suelo. Confírmalo con tu asesor antes de aplicar.</div></div>
        ${esTecnico() ? "" : `<a class="btn wa chico" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", en mi " + c.nombre + " veo síntomas que parecen falta de " + n.nombre.toLowerCase() + ". ¿Me puede orientar?"))}" target="_blank" rel="noopener">${ic.wa}Consultar a mi asesor</a>`}
      </main>`, "inicio");
  }

  function vCultivo(cid) {
    const c = cultivo(cid); if (!c) return vNoEncontrado();
    ui.cultivo = cid; guardarUI();
    const todos = I.problemas[cid] || [];
    const probs = todos.filter((p) => p.tipo === ui.tipo);
    const tienePlan = etapasDe(cid).some((e) => (I.plan[e.id] || []).length), tieneFert = etapasDe(cid).some((e) => (I.fert[e.id] || []).length);
    const boton = (href, icono, titulo, sub, activo) => `<a class="item" href="${activo ? href : "#/cultivo/" + h(cid)}" style="flex-direction:column;align-items:flex-start;min-height:110px;${activo ? "" : "opacity:.55"}"><span style="color:var(--verde)">${icono}</span><div class="tx"><b>${titulo}</b><span>${activo ? sub : "Próximamente"}</span></div></a>`;
    pintar(`${barra(c.nombre, "Manual técnico del cultivo", "#/")}
      <main class="cont">
        <div class="grid2">
          ${boton("#/plan/" + h(cid), op2Ag() ? `<span class="ag-manual-bt">${Iconos.plan}</span>` : ic.escudo, "Plan sanitario", "Qué aplicar en cada fase", tienePlan)}
          ${boton("#/fertilizacion/" + h(cid), op2Ag() ? `<span class="ag-manual-bt">${Iconos.abono}</span>` : ic.gota, "Plan de fertilización", "Suelo, foliar y enmiendas", tieneFert)}
        </div>
        <div class="etq" style="margin-top:4px">Información del cultivo, problemas y su manejo</div>
        <div class="chips temas" role="group" aria-label="Tema">${TIPOS.map(([k, t]) => `<button data-t="${k}" class="chip ${ui.tipo === k ? "sel" : ""}">${op2Ag() ? Iconos[k] : ""}${t}</button>`).join("")}</div>
        <label class="campo"><span class="sr">Buscar</span><input id="buscar" type="search" placeholder="Buscar en el manual…"></label>
        <div class="lista" id="probs">${probs.length ? probs.map((p) => `<a class="item" href="#/problema/${p.id}" data-n="${h((p.nombre + " " + (p.descripcion || "")).toLowerCase())}">${fotosDe(p).length ? `<img class="miniatura" src="${h(fotosDe(p)[0].url)}" alt="" loading="lazy">` : ilusDe(p) ? `<span class="miniatura ilus-mini">${ilusDe(p)}</span>` : op2Ag() ? `<span class="ag-mini">${Iconos[p.tipo] || Iconos.general}</span>` : ""}<div class="tx" style="flex:1"><b>${h(p.nombre)}</b><span>${h(corta(p.descripcion))}</span><span style="color:var(--verde);font-weight:600">${(I.recs[p.id] || []).length ? (I.recs[p.id] || []).length + " productos recomendados" : ""}</span></div>${ic.flecha}</a>`).join("") : `<div class="vacio">Tu asesor aún no ha cargado información en esta sección.</div>`}</div>
        ${ui.tipo === "nutricion" ? bloqueDeficiencias(cid, todos) : ""}
        ${(() => { const un = (l) => { const v = new Set(); return l.flatMap((x) => limpiaFuente(x).split(/\s·\s/)).map((x) => x.trim()).filter((x) => { const k = sinTilde(x); if (!x || v.has(k)) return false; v.add(k); return true; }); }, filas = [];
          if (ui.tipo === "nutricion") { if (c.req_fuente) filas.push("<b>Requerimiento nutricional:</b> " + h(c.req_fuente)); if (c.fuente_suelo) filas.push("<b>Niveles de suelo:</b> " + h(c.fuente_suelo));
            const fl = un(((I.c.etapas || []).filter((e) => e.cultivo_id === cid)).map((e) => e.fuente_lit)); if (fl.length) filas.push("<b>Fertilización:</b> " + fl.map(h).join("; ")); }
          TIPOS.filter(([k]) => k === ui.tipo).forEach(([k, t]) => { const fs = un(todos.filter((p) => p.tipo === k).map((p) => String(p.fuente || "").replace(/^fuentes?(\s+\w+)?:\s*/i, ""))); if (fs.length) filas.push(`<b>${h(t)}:</b> ` + fs.map(h).join("; ")); });
          return bloqueFuentes("Fuentes y bibliografía · " + ((TIPOS.find((x) => x[0] === ui.tipo) || [])[1] || "este manual"), filas); })()}
      </main>`, "inicio");
    $$("[data-t]").forEach((b) => b.addEventListener("click", () => { const y = window.scrollY; ui.tipo = b.dataset.t; guardarUI(); vCultivo(cid); window.scrollTo(0, y); }));
    $("#buscar").addEventListener("input", (e) => {
      const q = e.target.value.trim();
      if (q) { // buscar en todos los temas del cultivo, sin importar tildes ni errores de escritura
        const fila = (p) => `<a class="item" href="#/problema/${p.id}">${fotosDe(p).length ? `<img class="miniatura" src="${h(fotosDe(p)[0].url)}" alt="" loading="lazy">` : ilusDe(p) ? `<span class="miniatura ilus-mini">${ilusDe(p)}</span>` : op2Ag() ? `<span class="ag-mini">${Iconos[p.tipo] || Iconos.general}</span>` : ""}<div class="tx" style="flex:1"><b>${h(p.nombre)}</b><span>${h((TIPOS.find((t) => t[0] === p.tipo) || [])[1] || "")} · ${h(p.descripcion || "")}</span></div>${ic.flecha}</a>`;
        const hallados = todos.filter((p) => L.coincideTexto(q, p.nombre + " " + (p.descripcion || "") + " " + (p.clasificacion || "")));
        if (hallados.length) { $("#probs").innerHTML = hallados.map(fila).join(""); return; }
        if (q.length < 3) { $("#probs").innerHTML = `<div class="vacio">Sin resultados.</div>`; return; }
        // no está en este manual: lo parecido en este y en los otros manuales, y la opción de consultar
        // primero lo del mismo tipo (clase de hongo o plaga) en este manual, luego lo parecido en los otros manuales
        const r = L.interpretarConsulta(q, I.c), vistos = new Set();
        const mismaClase = r.clase ? todos.filter((p) => p.clasificacion === r.clase.clase) : [];
        const exactos = r.problemas.filter((p) => p.cultivo_id !== cid);
        const sim = exactos.concat(mismaClase, r.relacionados).filter((p) => !vistos.has(p.id) && vistos.add(p.id)).slice(0, 4);
        const recDe = (pr) => { const rec = (I.recs[pr.id] || []).find((x) => P(x.producto_id)); return rec ? " · Recomendado: " + P(rec.producto_id).nombre : ""; };
        const ter = q.charAt(0).toUpperCase() + q.slice(1);
        const esEnf = r.clase && L.CLASES[r.clase.clase] && L.CLASES[r.clase.clase].tipo === "enfermedad";
        const claseTxt = !r.clase ? "" : r.clase.clase === "Bacteria" ? "es una <b>bacteria</b>" : esEnf ? `es un hongo <b>${h(r.clase.clase)}</b>` : `es una plaga <b>${h(r.clase.clase.toLowerCase())}</b>`;
        $("#probs").innerHTML = `${claseTxt ? `<div class="aviso azul">${ic.alerta}<div>Por su clasificación, <b>«${h(ter)}»</b> ${claseTxt}.</div></div>` : ""}<div class="aviso ambar">${ic.alerta}<div>${exactos.length ? `«${h(ter)}» no está en el manual de ${h(c.nombre)}, pero lo tenemos en ${exactos.length > 1 ? "otros manuales" : "el manual de " + h((cultivo(exactos[0].cultivo_id) || {}).nombre || "")}; también hay similares:` : `No tenemos información específica de «${h(ter)}» en los manuales${sim.length ? ", pero tenemos estos similares:" : "."}`}</div></div>
          ${sim.map((p) => `<a class="item" href="#/problema/${p.id}"><div class="tx"><b>${h(p.nombre)}</b><span>Manual de ${h((cultivo(p.cultivo_id) || {}).nombre || "")}${h(recDe(p))}</span></div>${ic.flecha}</a>`).join("")}
          <div class="acciones">${navigator.onLine !== false ? `<a class="btn sec chico" href="${h("https://www.google.com/search?q=" + encodeURIComponent(q + " control en " + c.nombre + " Ecuador"))}" target="_blank" rel="noopener">Buscar en internet</a>` : ""}
          <a class="btn wa chico" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", tengo este problema en mi " + c.nombre + ": " + q + ". ¿Qué me recomienda?"))}" target="_blank" rel="noopener">${ic.wa}Preguntar a mi asesor</a></div>`;
      } else vCultivo(cid);
    });
  }

  // ------------------------------------------------------------ PROBLEMA -> recomendaciones
  // fotos referenciales del manual (las carga el asesor desde el panel)
  const fotosDe = (pr) => (Array.isArray(pr && pr.fotos) ? pr.fotos : []).filter((x) => x && (/^https:\/\/[^\s"'<>]+$/i.test(String(x.url)) || /^data:image\/(jpeg|png|webp);base64,/.test(String(x.url))));
  // agricultor: primera idea de una descripción larga
  const corta = (t) => { const x = String(t || "").split(/(?<=\.)\s+(?=[A-ZÁÉÍÓÚ¿•])/)[0]; return x.length > 130 ? x.slice(0, x.lastIndexOf(" ", 120)) + "…" : x; };
  const ilusDe = (pr) => (window.Ilus && !fotosDe(pr).length ? window.Ilus.para(pr) : "");
  function galeria(pr) {
    const fs = fotosDe(pr); if (!fs.length) { const il = pr.tipo === "nutricion" ? "" : ilusDe(pr); return il ? `<figure class="ilus-fig">${il}<figcaption>Ilustración referencial (no es una foto real). Tu asesor puede reemplazarla con una foto del campo.</figcaption></figure>` : ""; }
    return `<div class="galeria" role="list" aria-label="Fotografías de ${h(pr.nombre)}">${fs.map((x, i) => `<figure role="listitem"><button type="button" class="foto-btn" data-foto="${i}" aria-label="Ampliar foto ${i + 1}"><img src="${h(x.url)}" alt="${h(pr.nombre)}${x.credito ? " · " + h(x.credito) : ""}" loading="lazy"></button>${x.credito || fs.length > 1 ? `<figcaption>${fs.length > 1 ? `<b>${i + 1}/${fs.length}</b> ` : ""}${h(x.credito || "")}</figcaption>` : ""}</figure>`).join("")}</div>`;
  }
  // marca de agua solo al descargar: debajo queda la foto marcada (la que se guarda al mantener presionada) y encima la limpia (la que se ve).
  const marcadas = new Map();
  async function fotoOriginal(url) {
    const c = "caches" in window ? await caches.open("campoguia-fotos").catch(() => null) : null;
    const g = c && await c.match(url);
    if (g && g.type !== "opaque") return g.blob();
    const r = await fetch(url, { mode: "cors", cache: "reload" });
    if (!r.ok) throw new Error("foto");
    if (c) c.put(url, r.clone()).catch(() => {});
    return r.blob();
  }
  function fotoMarcada(url) {
    if (!marcadas.has(url)) marcadas.set(url, (async () => {
      const local = URL.createObjectURL(await fotoOriginal(url));
      try {
        const im = new Image(); im.src = local; await im.decode();
        const cv = document.createElement("canvas"); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
        const x = cv.getContext("2d"); x.drawImage(im, 0, 0);
        const base = Math.min(cv.width, cv.height * 4 / 3);
        x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "rgba(255,255,255,.4)"; x.strokeStyle = "rgba(0,0,0,.22)";
        [["CampoGuía", .045, -.022], ["@sebasvelez.agro", .025, .022]].forEach(([t, tam, dy]) => {
          x.font = `bold ${Math.round(base * tam)}px Inter, Arial, sans-serif`; x.lineWidth = Math.max(1, base * .0015);
          x.strokeText(t, cv.width / 2, cv.height / 2 + base * dy); x.fillText(t, cv.width / 2, cv.height / 2 + base * dy);
        });
        return cv.toDataURL("image/jpeg", .9);
      } finally { URL.revokeObjectURL(local); }
    })().catch((e) => { marcadas.delete(url); throw e; }));
    return marcadas.get(url);
  }
  function marcar(img, url) {
    if (img) fotoMarcada(url).then((d) => {
      if (!img.isConnected) return;
      const l = document.createElement("img"); l.className = "foto-limpia"; l.alt = ""; l.setAttribute("aria-hidden", "true"); l.src = url;
      const ajustar = () => { const e = getComputedStyle(img); Object.assign(l.style, { left: img.offsetLeft + "px", top: img.offsetTop + "px", width: img.offsetWidth + "px", height: img.offsetHeight + "px", objectFit: e.objectFit, borderRadius: e.borderRadius, transform: img.style.transform }); };
      l.addEventListener("load", () => {
        img.after(l); img.addEventListener("load", ajustar); img.src = d; ajustar();
        if (window.ResizeObserver) { const o = new ResizeObserver(ajustar); o.observe(img); o.observe(img.parentElement); }
      }, { once: true });
    }).catch(() => {});
  }
  // zoom solo dentro del visor de fotos: pellizcar con dos dedos, arrastrar cuando está ampliada y doble toque
  function zoomFoto(img) {
    if (!img) return;
    let esc = 1, x = 0, y = 0, ultimoToque = 0;
    const pts = new Map(); let ini = null;
    const aplicar = () => { esc = Math.min(4, Math.max(1, esc)); if (esc === 1) { x = 0; y = 0; } img.style.transform = `translate(${x}px, ${y}px) scale(${esc})`; const l = img.nextElementSibling; if (l && l.classList.contains("foto-limpia")) l.style.transform = img.style.transform; };
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    img.addEventListener("pointerdown", (e) => {
      img.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      ini = pts.size === 2 ? { d: dist(), esc } : { px: e.clientX, py: e.clientY, x, y };
      if (pts.size === 1) { const t = Date.now(); if (t - ultimoToque < 300) { esc = esc > 1 ? 1 : 2.5; aplicar(); } ultimoToque = t; }
    });
    img.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && ini && ini.d) { esc = ini.esc * dist() / ini.d; aplicar(); }
      else if (pts.size === 1 && esc > 1 && ini && ini.px !== undefined) { x = ini.x + e.clientX - ini.px; y = ini.y + e.clientY - ini.py; aplicar(); }
    });
    const soltar = (e) => { pts.delete(e.pointerId); const p = [...pts.values()][0]; ini = p ? { px: p.x, py: p.y, x, y } : null; };
    img.addEventListener("pointerup", soltar); img.addEventListener("pointercancel", soltar);
    img.addEventListener("click", (e) => e.stopPropagation()); // tocar la foto no cierra el visor
  }
  // iPhone: bloquea el zoom nativo por pellizco en toda la app (en el visor de fotos el zoom lo hace zoomFoto)
  ["gesturestart", "gesturechange", "gestureend"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
  function conectarGaleria(pr) {
    const fs = fotosDe(pr);
    $$("[data-foto]").forEach((b) => marcar(b.querySelector("img"), fs[Number(b.dataset.foto)].url));
    $$("[data-foto]").forEach((b) => b.addEventListener("click", () => {
      let i = Number(b.dataset.foto);
      const v = document.createElement("div"); v.className = "visor"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true"); v.setAttribute("aria-label", "Foto ampliada");
      const pintarV = () => { v.innerHTML = `<button type="button" class="visor-cerrar" aria-label="Cerrar">✕</button><img src="${h(fs[i].url)}" alt="${h(pr.nombre)}" draggable="false"><div class="visor-pie">${fs.length > 1 ? `<button type="button" data-v="-1" aria-label="Foto anterior">‹</button>` : ""}<span>${h(pr.nombre)}${fs[i].credito ? " · " + h(fs[i].credito) : ""}${fs.length > 1 ? ` (${i + 1}/${fs.length})` : ""}</span>${fs.length > 1 ? `<button type="button" data-v="1" aria-label="Foto siguiente">›</button>` : ""}</div><div class="visor-zoom">Pellizca o toca dos veces la foto para acercar</div>`; zoomFoto(v.querySelector("img")); marcar(v.querySelector("img"), fs[i].url); };
      const cerrar = () => { v.remove(); document.removeEventListener("keydown", tecla); };
      const mover = (d) => { i = (i + d + fs.length) % fs.length; pintarV(); };
      const tecla = (e) => { if (e.key === "Escape") cerrar(); else if (e.key === "ArrowRight") mover(1); else if (e.key === "ArrowLeft") mover(-1); };
      v.addEventListener("click", (e) => { const t = e.target.closest("button"); if (t && t.dataset.v) mover(Number(t.dataset.v)); else if (t || e.target === v) cerrar(); });
      document.addEventListener("keydown", tecla); pintarV(); document.body.appendChild(v); v.querySelector(".visor-cerrar").focus();
    }));
  }
  // guarda TODAS las fotos en el teléfono para verlas sin internet: de 3 en 3, y lo que falte se reintenta al abrir la app o volver la señal
  let guardandoFotos = false, otraVuelta = false;
  async function precargarFotos() {
    if (!("caches" in window) || !navigator.onLine || !I) return;
    if (guardandoFotos) { otraVuelta = true; return; }
    guardandoFotos = true;
    try {
      const urls = [...new Set((I.c.problemas || []).flatMap((p) => fotosDe(p).map((x) => x.url)).filter((u) => /^https:/.test(u)))];
      if (!urls.length) return;
      // pide al teléfono que no borre lo guardado cuando le falte espacio
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      const c = await caches.open("campoguia-fotos");
      // fuera las fotos que ya no están en el manual (cambiadas o quitadas)
      const vigentes = new Set(urls.map((u) => new URL(u).href));
      await Promise.all((await c.keys()).filter((k) => !vigentes.has(k.url)).map((k) => c.delete(k)));
      const faltan = [];
      for (const u of urls) { const m = await c.match(u); if (!m || m.type === "opaque") faltan.push(u); }
      if (!faltan.length) return;
      let fallos = 0, seguidos = 0;
      const bajar = async () => {
        while (faltan.length && navigator.onLine && seguidos < 6) {
          const u = faltan.shift();
          try { const r = await fetch(u, { mode: "cors", cache: "reload" }); if (!r.ok) throw new Error("foto"); await c.put(u, r); seguidos = 0; }
          catch (e) { fallos++; seguidos++; }
        }
      };
      await Promise.all([bajar(), bajar(), bajar()]);
      if (!fallos && !faltan.length) toast("Fotos guardadas: ya se ven sin internet");
    } catch (e) { /* sin espacio o bloqueado: se intenta la próxima vez */ }
    finally { guardandoFotos = false; if (otraVuelta) { otraVuelta = false; precargarFotos(); } }
  }

  const notaPublica = (p) => String(p.nota || "").replace(/\s*Completar:.*$/, "").trim();
  const esReferencial = (p) => /Internet/.test(p.fuente || "");
  // propiedades fisicoquímicas de los ingredientes activos (PPDB): log Kow, Koc / Kfoc y pKa — solo para el técnico
  let _iaIdx = null;
  // moléculas sin ficha en la base: propiedades de la PPDB (se usan solo si el panel no las tiene)
  const IA_EXTRA = [{ ia: "dinotefuran", alias: "", log_kow: -0.549, solubilidad: 39830, pka: "12.6", koc: 26, kfoc: null },
    { ia: "clotianidina", alias: "clothianidin", log_kow: 0.905, solubilidad: 327, pka: "11.1", koc: 123, kfoc: 160 }];
  const propsIA = (p) => { const base = (I.c.ia_propiedades || []); if (!base.length || !p) return [];
    const lista = IA_EXTRA.concat(window.IA_NUEVOS || [], base);
    if (!_iaIdx || _iaIdx.c !== I.c) { _iaIdx = { c: I.c, m: new Map() }; lista.forEach((r) => [r.ia].concat(String(r.alias || "").split(",")).map((x) => sinTilde(x).trim()).filter(Boolean).forEach((k) => _iaIdx.m.set(k, r))); }
    const toks = String(p.ingrediente_activo || "").split(/\s*\+\s*|,(?!\d)|\s+y\s+/).map((x) => sinTilde(x).trim()).filter(Boolean);
    return toks.map((t) => _iaIdx.m.get(t) || [..._iaIdx.m.keys()].filter((k) => k.length >= 5 && (t.startsWith(k) || k.startsWith(t))).map((k) => _iaIdx.m.get(k))[0]).filter(Boolean)
      .filter((r, i, a) => a.indexOf(r) === i); };
  const fmtProp = (v) => (v === null || v === undefined || v === "" ? "—" : L.fmt(Number(v), Math.abs(Number(v)) >= 100 ? 0 : 2));
  // cómo se mueve en la planta: log Kow (cuánto penetra) cruzado con la solubilidad en agua (cuánto viaja); con excepciones conocidas
  const CAT_IA = { co: ["claro-ambar", "Contacto", "Queda donde cae: necesita buena cobertura."], tl: ["azul", "Translaminar", "Atraviesa la hoja y se mueve poco."], sl: ["azul", "Sistémico limitado", "Entra, pero viaja poco o despacio."],
    si: ["verde", "Sistémico", "Entra bien y sube por la planta."], ms: ["verde", "Muy sistémico", "Viaja bien en la savia."] };
  const EXC_IA = [[/difenoconaz/, "sl"], [/propiconaz|tebuconaz|ciproconaz|penconaz|epoxiconaz/, "si"], [/emamectin/, "tl"], [/paraquat|diquat/, "co"],
    [/glufosinat/, "tl"], [/c[iy]moxanil/, "si"], [/azadira(ch|c)tin/, "sl"],
    [/bentazon/, "co"], [/dodin/, "tl"], [/dazomet|^metam($| )/, "co"], [/carbendazim|tiofanato|thiophanate/, "si"], [/picloram/, "si"]];
  const catIA = (r) => { if (r._multi) return { k: "co" };
    const n = sinTilde(r.ia || ""), e = EXC_IA.find(([re]) => re.test(n)); if (e) return { k: e[1] };
    const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v)), kow = num(r.log_kow), sol = num(r.solubilidad);
    if (kow === null) return null;
    return { k: kow > 4 ? "co" : kow > 2.5 ? "tl" : kow >= 0 ? (sol !== null && sol < 50 ? "sl" : kow <= 2 && sol !== null && sol > 500 ? "ms" : "si") : (sol !== null && sol < 500 ? "sl" : "ms") }; };
  // vía dentro de la planta según el carácter (ácido, base, neutro, anfótero) y el pKa; mismos nombres y rangos en propiedades del portafolio y en grupos químicos
  // carácter por defecto si el ingrediente aún no lo trae de la base (se edita en el panel: Propiedades de I.A.)
  const CAR_IA = { "2,4-d (acido)": "ácido", asulam: "ácido", "bispyribac sodio": "ácido", etefon: "ácido", "fosfonato de potasio": "ácido", metam: "ácido", nicosulfuron: "ácido", quinclorac: "ácido",
    ametoctradin: "base", atrazina: "base", carboxin: "base", diazinon: "base", difenoconazol: "base", "emamectina benzoato": "base", pendimetalina: "base", "thiocyclam hydrogen oxalate": "base", tiabendazol: "base", glifosato: "anfótero", kasugamicina: "anfótero" };
  // se mueven por floema aunque el pKa solo no lo diga (literatura): glifosato y auxinas (picloram, dicamba), asulam, spirotetramat (por su metabolito enol), fosetil y fosfonatos
  const VIA_EXC = /^(glifosato|picloram|dicamba|asulam|spirotetramat|fosetil aluminio|fosfonato de potasio)$/;
  const caracterIA = (r) => { const t = sinTilde(String(r.pka || "")), n = sinTilde(r.ia || "");
    return r.caracter ? sinTilde(r.caracter) : CAR_IA[n] ? sinTilde(CAR_IA[n]) : /sin disociaci/.test(t) ? "neutro" : /base/.test(t) ? "base" : /acido/.test(t) ? "acido" : null; };
  const viaIA = (r) => { const t = sinTilde(String(r.pka || "")), m = t.match(/-?\d+(?:[.,]\d+)?/), n = m ? Number(m[0].replace(",", ".")) : null, car = caracterIA(r);
    if (!t || /sin dato/.test(t)) return null;
    if (VIA_EXC.test(sinTilde(r.ia || ""))) return ["verde", "Xilema + floema", "Ambimóvil según la literatura."];
    if (car === "neutro" || n === null || n === 0) return ["azul", "Solo xilema", "No disociable."];
    if (car === "base") return ["azul", "Solo xilema", "Base: sin trampa iónica."];
    if (car === "anfotero") return null;
    return n < 2.5 ? ["azul", "Xilema + floema limitado", "Acidificar la mezcla."]
      : n <= 6 ? ["verde", "Xilema + floema", "Trampa iónica: llega a flores y frutos."]
      : ["azul", "Solo xilema", "pKa > 6: no se disocia."]; };
  const interpIA = (r) => {
    const kow = r.log_kow === null || r.log_kow === undefined || r.log_kow === "" ? null : Number(r.log_kow);
    const c = catIA(r), sol = c ? [CAT_IA[c.k][0], CAT_IA[c.k][1], c.k === "ms" && kow < 0 ? "Viaja bien en la savia; usar coadyuvante para entrar." : CAT_IA[c.k][2]] : null;
    const mov = viaIA(r);
    const kv = r.koc !== null && r.koc !== undefined && r.koc !== "" ? Number(r.koc) : r.kfoc !== null && r.kfoc !== undefined && r.kfoc !== "" ? Number(r.kfoc) : null;
    const sue = kv === null ? null : kv < 50 ? ["claro-ambar", "Muy móvil", "Riesgo de lavado."]
      : kv <= 150 ? ["verde", "Ideal para drench", "Queda en el bulbo de raíces."]
      : kv <= 500 ? ["claro-ambar", "Leve retención", "Baja eficacia con mucha M.O."]
      : ["claro-rojo", "Muy retenido", "No tan recomendable para drench: queda en la capa superficial."];
    return [["En la planta", sol], ["Vía", c && c.k === "co" ? null : mov], ["Suelo", sue]].filter((x) => x[1]);
  };
  const LEYENDA_IA = `<details class="pi-leg"><summary>Rangos de interpretación</summary>
    <b>En la planta (log Kow y solubilidad en agua)</b><br>log Kow mayor de 4: contacto<br>Más de 2,5 hasta 4: translaminar<br>0 a 2 con más de 500 mg/L: muy sistémico<br>0 a 2,5 con solubilidad de 50 mg/L o más (resto): sistémico<br>0 a 2,5 con menos de 50 mg/L: sistémico limitado<br>Menor de 0 con 500 mg/L o más: muy sistémico<br>Menor de 0 con menos de 500 mg/L: sistémico limitado<br>Multisitio (FRAC M): contacto<br>Es orientativo: manda la etiqueta
    <br><b>Vía (carácter y pKa)</b><br>Si el I.A. entra a la planta, viajaría así:<br>Ácido débil con pKa 2,5 a 6: trampa iónica, xilema + floema (entraría a flores y frutos)<br>Ácido con pKa menor de 2,5: xilema + floema limitado si se acidifica el pH de la mezcla<br>Base, neutro, ácido con pKa mayor de 6: solo xilema (el pKa de una base no atrapa iones en el floema)<br>Excepciones documentadas (glifosato, picloram, dicamba, asulam, spirotetramat, fosetil y fosfonatos): xilema + floema<br>Con varios pKa se usa el primero
    <br><b>Adsorción en suelo (Koc; si no hay, Kfoc)</b><br>Menor de 50: muy móvil; el agua lo arrastra por debajo del bulbo de raíces (riesgo de lavado)<br>50 a 150: ideal para drench; queda disponible en el bulbo húmedo de raíces<br>150 a 500: leve retención; viable en suelo arenoso o limoso, pierde eficiencia con mucha materia orgánica<br>Mayor de 500: muy retenido en la capa superficial; se pierde con la tierra que arrastra la lluvia (escorrentía); no tan recomendable para drench</details>`;
  // solubilidad en agua a 20 °C (mg/L): sin decimales desde 100, con hasta 3 cifras útiles por debajo
  const fmtSol = (v) => { if (v === null || v === undefined || v === "") return "—"; const n = Number(v);
    return (n >= 100 ? L.fmt(n, 0) : n >= 1 ? L.fmt(n, 1) : L.fmt(n, n >= 0.1 ? 2 : 3)) + " mg/L"; };
  // ¿este I.A. es el componente multisitio (FRAC M) del producto? por su código FRAC o por ser un multisitio conocido
  const RE_MULTI = /mancozeb|maneb|metiram|propineb|zineb|ziram|thiram|tiram|captan|folpet|clorotalonil|chlorothalonil|cobre|copper|cuprico|cuproso|azufre|sulfur|dithianon|ditianon|iminoctadina|anilazina|diclofluanida/;
  const esMultiIA = (p, r) => { if (!p || !RE_MULTI.test(sinTilde(r.ia + " " + (r.nombre_en || "")))) return false;
    return L.tieneMultisitio(p) || /\bM\s?0?\d/.test(String(p.grupo || "")) || /preventiv/i.test(p.categoria || ""); };
  const cajaPropsIA = (p) => { if (!esTecnico()) return ""; const rs = propsIA(p); if (!rs.length) return "";
    return `<details class="props-ia"><summary class="mini">Propiedades fisicoquímicas del I.A. (PPDB)</summary>${rs.map((r) => `<div class="pi-ia"><div class="mini"><b>${h(r.ia)}</b>: log Kow ${fmtProp(r.log_kow)} · Solubilidad ${fmtSol(r.solubilidad)} · pKa ${h(r.pka || "—")} · Koc ${fmtProp(r.koc)}${r.kfoc ? " · Kfoc " + fmtProp(r.kfoc) : ""} mL/g</div>
      ${interpIA(Object.assign({}, r, { _multi: esMultiIA(p, r) })).map(([t, [c, et, tx]]) => `<div class="pi-fila"><span class="pi-lab">${t}</span><span><span class="pill ${c}">${et}</span><br><span class="mini">${tx}</span></span></div>`).join("")}</div>`).join("")}${LEYENDA_IA}</details>`; };
  // ---------------- qué controla cada producto (se calcula con su grupo IRAC/FRAC/HRAC, su categoría y su ficha)
  // técnico: clase del hongo, aparato bucal de la plaga o tipo de maleza; agricultor: nombres comunes del campo
  const PLAGA_TEC = { "Masticador": "Masticadores", "Masticador-lamedor": "Masticadores-lamedores", "Picador-chupador": "Picadores-chupadores",
    "Picador-chupador (quelíceros)": "Ácaros (quelíceros)", "Picador-chupador (estilete)": "Nematodos (estilete)", "Raspador (rádula)": "Moluscos (rádula)" };
  const PLAGA_AGR = { "Masticador": "gusanos, hormigas, escarabajos y otros insectos que comen las hojas", "Masticador-lamedor": "avispas y murujas que raspan botones, flores y frutos",
    "Picador-chupador": "chinches, pulgones, cochinillas, queresas y moscas blancas que chupan la savia", "Picador-chupador (quelíceros)": "ácaros (arañitas)",
    "Picador-chupador (estilete)": "nematodos de la raíz", "Raspador (rádula)": "babosas y caracoles" };
  const HONGO_TEC = { Oomiceto: "Oomicetos", Ascomiceto: "Ascomicetos", Deuteromiceto: "Deuteromicetos", Basidiomiceto: "Basidiomicetos", Bacteria: "Bacterias" };
  // similitudes del asesor: ascomicetos = oídios y sarnas; oomicetos = lanchas; deuteromicetos = manchas foliares; basidiomicetos = royas
  const HONGO_AGR = { Oomiceto: "lanchas", Ascomiceto: "oídios y polvos", Deuteromiceto: "manchas foliares", Basidiomiceto: "royas", Bacteria: "bacterias" };
  const MALEZA_TEC = { "No selectivo (control total)": "No selectivo (control total)", "Hoja ancha": "Hoja ancha", "Gramíneas": "Gramíneas" };
  const MALEZA_AGR = { "No selectivo (control total)": "toda la hierba que toca: se aplica dirigido, sin mojar el cultivo", "Hoja ancha": "malezas de hoja ancha", "Gramíneas": "pastos y gramas (hoja angosta)" };
  const QUE_ES = [
    [/fungicida preventivo/i, "Es un fungicida preventivo: forma una capa que protege a la planta antes de que entre el hongo. Aplícalo antes de que aparezca la enfermedad."],
    [/fungic/i, "Es un fungicida: protege y cura a la planta de las enfermedades causadas por hongos."],
    [/desinfec/i, "Es un desinfectante de suelo y semilla: elimina hongos y bacterias que dañan la raíz y la semilla."],
    [/acaric/i, "Es un acaricida: controla los ácaros, arañitas muy pequeñas que dejan las hojas amarillas, plateadas o secas."],
    [/insectic/i, "Es un insecticida: controla los insectos que dañan el cultivo."],
    [/cebo/i, "Es un cebo: se coloca en el suelo para que la plaga lo coma."],
    [/herbic/i, "Es un herbicida: elimina las malezas (el monte) que le quitan agua y alimento al cultivo."],
    [/bioestim/i, "Es un bioestimulante: ayuda a la planta a enraizar, crecer, florecer o recuperarse del estrés."],
    [/foliar/i, "Es un fertilizante foliar: alimento que se aplica a las hojas para que la planta lo aproveche rápido."],
    [/ed[aá]fico/i, "Es un fertilizante al suelo: alimento para la planta que se aplica en la tierra, alrededor de la planta."],
    [/enmienda/i, "Es una enmienda: mejora el suelo, corrige la acidez y aporta calcio y magnesio."],
    [/coadyuv/i, "Es un coadyuvante: se mezcla en la bomba con los otros productos para que mojen mejor, se peguen a la hoja o el agua quede en buen estado."],
  ];
  // la ficha (campo «control») a palabras del agricultor
  const ficha = (t) => String(t || "").trim()
    .replace(/\boomicetos?\b/gi, "lanchas").replace(/\bascomicetos?\b/gi, "oídios y sarnas").replace(/\bdeuteromicetos?\b/gi, "manchas de las hojas").replace(/\bbasidiomicetos?\b/gi, "royas").replace(/\blepid[oó]pteros\b/gi, "mariposas y polillas")
    .replace(/(^|[^\p{L}])(los|las) grupos? de hongos? (de )?/giu, "$1").replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  function controlaDe(p) {
    const cat = (p && p.categoria) || "", txt = sinTilde([p && p.control, cat, p && p.ingrediente_activo].join(" "));
    const r = { hongos: [], plagas: [], malezas: [], multi: false, mixto: false };
    if (!p) return r;
    if (/fungic|bacteric|desinfec/i.test(cat)) {
      r.multi = L.esMultisitio(p) || /preventiv/i.test(cat); r.mixto = !r.multi && L.tieneMultisitio(p);
      r.hongos = L.clasesFuncionales(p);
      // azufre y otros fungicidas con acción acaricida
      if (L.coincideGrupos(p, L.CLASES["Picador-chupador (quelíceros)"].grupos).length) r.plagas.push("Picador-chupador (quelíceros)");
    }
    if (/insectic|acaric|cebo|nematic|molusc/i.test(cat)) {
      r.plagas = L.OPC_CLASE.plaga.filter((k) => {
        if (!L.coincideGrupos(p, L.CLASES[k].grupos).length) return false;
        // nematodos: solo nematicidas de verdad o productos cuya ficha lo diga (la abamectina foliar no se cuenta)
        if (k === "Picador-chupador (estilete)") return /nemat/.test(txt) || /oxamil|oxamyl|carbofur|etoprof|ethoprop|fenamif|cadusaf|terbuf|fostiaz|fluopyr|paecilom|purpureoc/.test(txt);
        // ácaros: acaricidas, o insecticidas cuya ficha menciona ácaros
        if (k === "Picador-chupador (quelíceros)") return /acaric/i.test(cat) || /acaro/.test(txt);
        // babosas y caracoles: cebos o productos cuya ficha menciona moluscos
        if (k === "Raspador (rádula)") return /cebo|molusc/i.test(cat) || /babosa|caracol|molusc/.test(txt);
        return true; });
      if (/acaric/i.test(cat) && !r.plagas.includes("Picador-chupador (quelíceros)")) r.plagas.unshift("Picador-chupador (quelíceros)");
      if (/babosa|caracol|molusc|metaldeh/.test(txt) && !r.plagas.includes("Raspador (rádula)")) r.plagas.push("Raspador (rádula)");
    }
    if (/herbic/i.test(cat)) {
      r.malezas = L.OPC_CLASE.maleza.filter((k) => L.coincideGrupos(p, L.CLASES[k].grupos).length);
      if (!r.malezas.length) { if (/no\s+selectiv/.test(txt)) r.malezas.push("No selectivo (control total)");
        else { if (/hoja ancha|hojas anchas/.test(txt)) r.malezas.push("Hoja ancha"); if (/gramine|pasto/.test(txt)) r.malezas.push("Gramíneas"); } }
    }
    return r;
  }
  const listaY = (xs) => xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " y " + xs[xs.length - 1];
  // panel del agricultor: qué es y para qué sirve, en palabras sencillas (lo que controla va en lista para leerlo rápido)
  const PLAGA_AGR_CORTO = { "Masticador": "Gusanos, hormigas y escarabajos que comen las hojas", "Masticador-lamedor": "Avispas y murujas que raspan botones, flores y frutos",
    "Picador-chupador": "Chinches, pulgones, cochinillas y moscas blancas que chupan la savia", "Picador-chupador (quelíceros)": "Ácaros (arañitas)",
    "Picador-chupador (estilete)": "Nematodos de la raíz", "Raspador (rádula)": "Babosas y caracoles" };
  const may = (t) => String(t || "").replace(/^\p{Ll}/u, (x) => x.toUpperCase());
  // panel del agricultor: cómo actúa, cuándo se aplica y dónde se usa, con una aclaración en palabras de campo
  function viaFamiliar(p) {
    const T = { "contacto": "Mata al tocar el insecto", "ingestión": "cuando se alimenta de la planta tratada", "inhalación": "por los vapores que respira",
      "preventivo": "protege antes de que llegue el hongo", "curativo inicial": "frena la infección en los primeros 1 a 3 días", "curativo": "actúa sobre la infección ya establecida", "curativo por verificar": "puede frenar infecciones ya iniciadas (por verificar)", "antiesporulante": "reduce las esporas que ya se están formando",
      "preemergencia": "Se aplica antes de que nazca la maleza", "posemergencia": "Se aplica cuando la maleza ya nació" };
    return viaLineas(p).filter((l) => l[0] !== "Controla").map(([a, b]) => {
      const trozos = b.replace(/ y /g, ", ").replace(/ e /g, ", ").split(", ").map((x) => x.trim()).filter(Boolean);
      let etq = a, ex = "";
      if (/^Actúa/.test(a)) { etq = "Cómo actúa"; b = "por " + b; ex = trozos.map((t, i) => (i === 0 ? T[t] : T[t])).filter(Boolean).join(" y ") + "."; ex = ex.replace(/^Mata al tocar el insecto y cuando/, "Mata al tocar el insecto y cuando").replace(/^cuando/, "Mata cuando"); }
      else if (a === "Acción") { etq = "Cómo actúa"; ex = trozos.map((t) => T[t] ? may(t) + ": " + T[t] : "").filter(Boolean).join(". ") + "."; }
      else if (a === "Se aplica en") ex = trozos.map((t) => T[t]).filter(Boolean).join(", o ") + ".";
      else if (a === "Selectivo en") ex = "No lo uses en otros cultivos: puede dañarlos.";
      else if (a === "Selectividad") ex = "Mata toda planta que toca: aplícalo dirigido, sin mojar el cultivo.";
      return `<div class="b-via"><b>${h(etq)}:</b> ${h(b)}${ex ? `<br><small class="mini">${h(ex)}</small>` : ""}</div>`; }).join("");
  }
  function cajaQueEs(p) {
    if (!p || p.id === "_gen") return "";
    const cat = p.categoria || "", c = controlaDe(p), que = (QUE_ES.find(([re]) => re.test(cat)) || [])[1] || "";
    const items = [];
    if (c.multi) items.push("Previene casi todos los hongos: lanchas, oídios, sarnas, manchas de las hojas y royas");
    else { c.hongos.filter((k) => k !== "Bacteria").forEach((k) => items.push(may(HONGO_AGR[k])));
      if (c.mixto) items.push("Su parte preventiva protege contra casi todos los hongos"); }
    if (c.hongos.includes("Bacteria")) items.push(c.multi ? "También ayuda contra las bacterias" : "Bacterias");
    c.plagas.forEach((k) => items.push(PLAGA_AGR_CORTO[k]));
    c.malezas.forEach((k) => items.push(k === "No selectivo (control total)" ? "Toda la hierba que toca (aplícalo dirigido, sin mojar el cultivo)" : may(MALEZA_AGR[k])));
    const plaga = /fungic|bacteric|desinfec|insectic|acaric|cebo|nematic|molusc|herbic/i.test(cat);
    // sin grupo químico conocido: se usa la ficha del producto, traducida a palabras del campo
    const sirve = items.length ? `<p>${c.multi ? "" : c.malezas.length && !c.hongos.length && !c.plagas.length ? "Elimina:" : "Controla:"}</p><ul>${items.map((x) => `<li>${h(x)}</li>`).join("")}</ul>`
      : p.control ? `<p>${h(ficha(p.control) + (/[.!?]$/.test(String(p.control).trim()) ? "" : "."))}</p>` : "";
    if (!que && !sirve) return "";
    return `<div class="que-es">${que ? `<div><b>¿Qué es?</b><p>${h(que)}</p></div>` : ""}${sirve ? `<div><b>¿Para qué sirve?</b>${sirve.replace("<p></p>", "")}</div>` : ""}${viaFamiliar(p) ? `<div class="que-via">${viaFamiliar(p)}</div>` : ""}${plaga && items.length ? `<p class="mini" style="margin:0">Confirma en la etiqueta que el producto está registrado para tu cultivo.</p>` : ""}</div>`;
  }
  // panel técnico: plagas, hongos o malezas que controla (clase técnica)
  // receta del técnico (Opción 2): qué controla, etiquetas de grupo químico y una línea de detalle
  function infoProdOp2(p, suelo) {
    if (!p) return { controla: "", grupos: [], detalle: "" };
    const c = controlaDe(p), cl = [];
    if (c.multi) cl.push("Multisitio: todas las clases de hongos"); c.hongos.forEach((k) => cl.push(HONGO_TEC[k])); if (c.mixto) cl.push("Multisitio"); c.plagas.forEach((k) => cl.push(PLAGA_TEC[k])); c.malezas.forEach((k) => cl.push(MALEZA_TEC[k]));
    const ctrl = String(p.control || "").replace(/^control (de|para)\s+/i, "").trim();
    const controla = suelo || /fertiliz|enmienda|bioestim|nutri/i.test(p.categoria || "") ? (ctrl || "Nutrición del cultivo") : (ctrl ? ctrl.charAt(0).toUpperCase() + ctrl.slice(1) : cl.filter(Boolean).join(", "));
    const grupos = [];
    String(p.grupo || "").split("·").forEach((seg) => { const m = seg.trim().match(/^(IRAC|FRAC|HRAC)\s+(.+)$/); if (!m) return;
      m[2].split("+").forEach((cd) => { cd = cd.trim(); if (!cd) return; const cod = m[1] + " " + cd, nom = (L.nombresGrupo(cod)[0] || "").replace(/\s*\(.*\)$/, "");
        grupos.push({ t: (nom ? nom + " · " : "") + cod, k: m[1].toLowerCase() }); }); });
    if (!grupos.length && (suelo || /fertiliz|enmienda/i.test(p.categoria || ""))) grupos.push({ t: (p.otra_marca ? "Otra marca · " : "Fertilizante ") + (p.concentracion || ""), k: "fert" });
    else if (!grupos.length && p.categoria) grupos.push({ t: p.categoria, k: "otro" });
    const ia = p.concentracion || p.ingrediente_activo || "";
    const det = [ia, p.modo_accion || p.accion || "", L.carenciaDe(p, ui.cultivo) ? "Carencia " + L.carenciaDe(p, ui.cultivo).dias + " días" + (L.carenciaDe(p, ui.cultivo).estimada ? " (estimada)" : "") : "", p.reingreso_horas ? "Reingreso " + p.reingreso_horas + " h" : ""].filter(Boolean).join(" · ");
    return { controla, grupos, detalle: det, claseCtrl: cl.filter(Boolean).join(" · ") };
  }
  function cajaControla(p) {
    if (!p || p.id === "_gen") return "";
    const c = controlaDe(p), pills = [];
    if (c.multi) pills.push("Multisitio: todas las clases de hongos");
    c.hongos.forEach((k) => pills.push(HONGO_TEC[k]));
    if (c.mixto) pills.push("Multisitio: todas las clases");
    c.plagas.forEach((k) => pills.push(PLAGA_TEC[k]));
    c.malezas.forEach((k) => pills.push(MALEZA_TEC[k]));
    if (!pills.length) return p.control ? `<span class="mini">${/fungic|bacteric|desinfec|insectic|acaric|cebo|nematic|molusc|herbic/i.test(p.categoria || "") ? "Controla" : "Uso"}: <b>${h(String(p.control).replace(/^control (de|para)\s+/i, ""))}</b></span>` : "";
    return ctlDet(pills.length === 1 ? pills[0].replace(/^Multisitio: t/, "T") : c.multi || c.mixto ? "Todas las clases" : pills.length + (c.plagas.length && !c.hongos.length ? " tipos de plaga" : c.malezas.length && !c.hongos.length ? " tipos de maleza" : " grupos"), pills.map((x) => `<span class="pill blanca">${h(x)}</span>`).join(""));
  }
  // «Organofosforados · IRAC 1B»: primero el nombre del grupo químico y al lado el código
  // cómo actúa un producto, según sus ingredientes activos: insecticidas (vía de entrada), fungicidas (preventivo/curativo/antiesporulante), herbicidas (cuándo se aplica y qué controla)
  const unirTxt = (a) => a.length < 2 ? (a[0] || "") : a.slice(0, -1).join(", ") + (/^(i|hi)/i.test(a[a.length - 1]) ? " e " : " y ") + a[a.length - 1];
  const viaLineas = (p) => { try {
    const cat = String((p && p.categoria) || ""), G = window.Grupos, ias = String(p.ingrediente_activo || "").split(/\+|,/).map((x) => x.trim()).filter(Boolean);
    if (!G || !ias.length) return [];
    if (/insectic|acaric|nematic|cebo/i.test(cat)) { const ms = ias.map((x) => G.movIA(x)); if (ms.some((m) => !m)) return [];
      const v = ["co", "in", "ih"].filter((t) => ms.some((m) => m.includes(t))), N = { co: "contacto", in: "ingestión", ih: "inhalación" };
      return v.length ? [["Actúa" + (v.length === 1 ? " solo" : "") + " por", unirTxt(v.map((t) => N[t]))]] : []; }
    if (/fungic/i.test(cat)) { const fam = G.familias.find((f) => f.id === "frac"), cods = codigosProd(p).filter((c) => c.startsWith("frac ")), N = { pr: "preventivo", ci: "curativo inicial", cu: "curativo", vf: "curativo por verificar", ae: "antiesporulante" };
      const nrm = (t) => sinTilde(String(t)).toLowerCase().replace(/[^a-z]/g, "").replace(/y/g, "i").replace(/k/g, "c").replace(/th/g, "t").slice(0, 5), tags = new Set();
      ias.forEach((ia, i) => { const gs = (cods.length === ias.length ? [cods[i]] : cods).map((c) => fam.grupos.find((x) => normCod("frac", x.cod) === c)).filter(Boolean);
        gs.forEach((g) => { const en = porIngrediente_("frac", g), e = en.find((y) => nrm(y.n) === nrm(ia)) || (en.length === 1 ? en[0] : null);
          (e ? e.otros : g.mov.filter((t) => ["pr", "ci", "cu", "vf"].includes(t))).forEach((t) => tags.add(t)); }); });
      const v = ["pr", "ci", "cu", "vf", "ae"].filter((t) => tags.has(t)); return v.length ? [["Acción", unirTxt(v.map((t) => N[t]))]] : []; }
    if (/herbic/i.test(cat)) { const cp = controlProd(p); if (!cp.length) return []; const out = [], mo = ["pre", "post"].filter((t) => cp.some((c) => (c.momento || []).includes(t))), us = ["anc", "gra", "cyp"].filter((t) => cp.some((c) => (c.usos || []).includes(t)));
      if (mo.length) out.push(["Se aplica en", unirTxt(mo.map((t) => (t === "pre" ? "preemergencia" : "posemergencia")))]);
      if (us.length) out.push(["Controla", unirTxt(us.map((t) => ({ anc: "hoja ancha", gra: "gramíneas", cyp: "ciperáceas" })[t]))]);
      const nt = [...new Set(cp.map((c) => c.nota).filter(Boolean))].join(" · ");
      if (nt) out.push(/^Selectivo en /.test(nt) ? ["Selectivo en", nt.replace(/^Selectivo en /, ""), 1] : ["Selectividad", nt.replace(/^No selectivo( de contacto)?:\s*/, (m, c) => "No selectivo" + (c || "") + ", "), 1]);
      else if (cp.some((c) => (c.usos || []).includes("nsel"))) out.push(["Selectividad", "no selectivo", 1]);
      return out; }
    return []; } catch (e) { return []; } };
  // modo: "corto" solo las líneas breves, "largo" solo la selectividad; sin modo, todas
  const viaHtml = (p, modo) => viaLineas(p).filter((l) => !modo || (modo === "largo") === !!l[2]).map(([a, b]) => `<div class="mini"><b>${h(a)}:</b> ${h(b)}</div>`).join("");
  // grupos del producto, uno por componente y en el mismo orden que el I.A.: [{n: "Neonicotinoides", c: "IRAC 4A"}]
  const IA_GRUPO = { "IRAC 4A": ["tiameto", "thiameto", "imidaclo"], "IRAC 3A": ["lambda", "cipermetrin"], "IRAC 28": ["clorantranil", "ciantranil"], "IRAC 6": ["abamectin"], "IRAC 1B": ["clorpirifos"], "IRAC 1A": ["tiodicarb"],
    "FRAC 11": ["azoxistrob", "piraclostrob", "pyraclostrob"], "FRAC 4": ["metalaxil", "mefenoxam"], "FRAC 3": ["epoxiconazol", "epoxiconazole", "difenoconazol", "ciproconazol", "penconazol"], "FRAC 7": ["boscalid", "pidiflumetofen", "carboxin"], "FRAC 9": ["ciprodinil"], "FRAC M03": ["mancozeb", "thiram", "tiram"],
    "FRAC 27": ["cimoxanil"], "FRAC 40": ["mandipropamid"], "FRAC 49": ["oxatiapiprolina"], "FRAC M01": ["cobre"], "FRAC M05": ["clorotalonil"], "FRAC 12": ["fludioxonil"], "FRAC 24": ["kasugamicina"], "FRAC 5": ["fenpropidina"], "FRAC 1": ["tiabendazol"], "HRAC 27": ["isoxaflutol"], "HRAC 2": ["tiencarbazona"] };
  const grupoFilas = (p) => { const out = [], txt = String(p.concentracion || p.ingrediente_activo || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    String(p.grupo || "").split("·").forEach((seg) => { const m = seg.trim().match(/^(FRAC|IRAC|HRAC)\s+(.+)$/); if (!m) return; m[2].split("+").forEach((c) => { c = c.trim(); if (!c) return; const cod = m[1] + " " + c, pos = (IA_GRUPO[cod] || []).map((k) => txt.indexOf(k)).filter((x) => x >= 0); out.push({ n: (L.nombresGrupo(cod)[0] || "").replace(/\s*\(.*\)\s*$/, ""), c: cod, pos: pos.length ? Math.min(...pos) : -1 }); }); });
    return out.length > 1 && out.every((x) => x.pos >= 0) ? out.sort((a, b) => a.pos - b.pos) : out; };
  const grupoTxt = (p) => { const gf = grupoFilas(p); if (gf.length) return gf.map((g) => (g.n ? g.n + " " : "") + "(" + g.c + ")").join(" + "); const nom = L.nombresGrupo(p.grupo).map((x) => x.replace(/\s*\(.*\)$/, "")).join(" + "); return nom ? nom + " · " + p.grupo : (/^(IRAC|FRAC|HRAC)/.test(p.grupo || "") ? "Grupo " : "") + (p.grupo || ""); };
  // solo técnico: mecanismo de acción de cada ingrediente, corto y ampliable al tocar
  const cajaMecanismo = (p) => !esTecnico() || !p ? "" : L.mecanismos(p.grupo).map((m) => `<details class="mini mecanismo"><summary style="cursor:pointer;display:list-item"><b>${h(m.codigo)}:</b> ${h(m.corto)}</summary><div style="padding:4px 0 2px 14px">${h(m.explica)}</div></details>`).join("");
  // dosis por hectárea (pequeña) y costo por tanque con la presentación más pequeña que cubre la dosis (grande, bajo la dosis)
  // regla de costo: un producto que se aplica con tanque no debe pasar de $30 por tanque (sin dosis: su presentación más pequeña)
  const TOPE_TANQUE = 30;
  function cabeEnTope(p, rec) {
    const d = L.dosisDe(p, rec); if (d.modo !== "tanque") return true;
    const lha = Number(aj("litros_agua_ha", 400)) || 400, hh = L.dosisHaDe(p, lha, TANQUE(), rec);
    const dm = d.max !== null ? d.max : d.min !== null ? d.min : hh.max !== null ? hh.max * TANQUE() / lha : null;
    const pr = (p.presentaciones || []).filter((x) => Number(x.precio) > 0 && Number(x.cantidad) > 0).map((x) => ({ q: Number(x.cantidad), c: Number(x.precio) }));
    if (!pr.length) return true;
    if (dm === null) return Math.min(...pr.map((x) => x.c)) <= TOPE_TANQUE;
    return Math.min(...pr.map((x) => Math.ceil(dm / x.q) * x.c)) <= TOPE_TANQUE;
  }
  function infoTanque(p, rec) {
    const d = L.dosisDe(p, rec); if (d.modo !== "tanque") return { ha: "", costo: "", haGrande: "" };
    const lha = Number(aj("litros_agua_ha", 400)) || 400, hh = L.dosisHaDe(p, lha, TANQUE(), rec);
    const ha = hh.min !== null ? `<span class="mini">Dosis por hectárea: <b>${h(L.rango(hh.min, hh.max, hh.unidad))}/ha</b>${hh.derivada ? ` (calculada con ${h(L.fmt(lha))} L de agua por ha)` : ""}</span>` : "";
    const dm = d.max !== null ? d.max : d.min !== null ? d.min : hh.max !== null ? hh.max * TANQUE() / lha : null, pr = (p.presentaciones || []).filter((x) => Number(x.precio) > 0 && Number(x.cantidad) > 0).map((x) => ({ q: Number(x.cantidad), c: Number(x.precio), n: x }));
    if (dm === null || !pr.length) return { ha, costo: "", haGrande: "" };
    const mejor = pr.reduce((m, x) => { const c = Math.ceil(dm / x.q) * x.c; return !m || c < m.c ? { c, x } : m; }, null), menor = pr.slice().sort((x, y) => x.c - y.c)[0];
    const haGrande = hh.min !== null ? L.rango(hh.min, hh.max, hh.unidad) : "", tanqueTxt = d.min !== null || d.max !== null ? L.rango(d.min, d.max, d.unidad) : L.cantidad(dm, p.unidad || "cc"), lhaTxt = hh.derivada ? L.fmt(lha) : "";
    return { haGrande, tanqueTxt, lhaTxt, costoVal: dinero(mejor.c), ha, costo: `<span style="font-size:15px">Por tanque de ${h(L.fmt(TANQUE()))} L: <b>${h(L.cantidad(dm, p.unidad || "cc"))}</b></span><span class="mini">Cuesta unos <b>${h(dinero(mejor.c))}</b> por tanque de ${h(L.fmt(TANQUE()))} L · lo encuentras desde <b>${h(dinero(menor.c))}</b> (${h(L.nombrePresentacion(menor.n))})</span>` };
  }
  const notaCarencia = (p, cult) => {
    if (esNutri(p)) return "";
    const nh = L.notaHerbicida(p, cult), c = L.carenciaDe(p, cult);
    if (nh) return `<span class="mini">${h(nh)}</span>`;
    if (c && c.estimada) return `<span class="mini">Carencia estimada según el ingrediente activo (se toma la más prudente): confírmala en la etiqueta.</span>`;
    return esReferencial(p) && (p.carencia_dias !== null || p.reingreso_horas !== null) ? `<span class="mini">Carencia y reingreso referenciales de fichas técnicas: confírmalos en la etiqueta.</span>` : "";
  };
  // ficha del producto para el panel técnico: dosis por hectárea primero, dosis por tanque debajo y el detalle plegado
  function tarjetaTec(p, rec, etiqueta, it, d) {
    const car = L.carenciaDe(p, ui.cultivo), pres = (p.presentaciones || []).length ? p.presentaciones.map((x) => `${h(L.nombrePresentacion(x))} ${dinero(x.precio)}`).join(" · ") : (p.pvp !== null && p.pvp !== undefined ? dinero(p.pvp) : "");
    const detalle = [p.control ? `<div class="mini">${h(p.control)}</div>` : "", viaHtml(p), cajaMecanismo(p), cajaPropsIA(p)].filter(Boolean).join("");
    return `<article class="card">
      <div class="fila" style="align-items:flex-start"><div style="display:flex;flex-direction:column;gap:3px;min-width:0">
        <span style="font-size:12px;font-weight:600;color:var(--verde)">${h(etiqueta)}</span>
        <b style="font-size:18px">${h(p.nombre)}</b>
        ${p.concentracion || p.ingrediente_activo ? `<span class="mini">${h(p.concentracion || p.ingrediente_activo)}</span>` : ""}</div>
        ${p.categoria_tox ? `<span class="pill claro-ambar">Cat. ${h(p.categoria_tox)}</span>` : ""}</div>
      <div><span class="mini">Dosis por hectárea</span>
        <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="grande">${h(it.haGrande)}</span><span class="mini" style="font-size:14px">/ ha</span></div>
        <span style="font-size:15px;display:block">Por tanque de ${h(L.fmt(TANQUE()))} L: <b>${h(it.tanqueTxt)}</b></span>
        ${it.lhaTxt ? `<span class="mini">Calculada con ${h(it.lhaTxt)} L de agua por ha</span>` : ""}</div>
      ${rec && rec.nota ? `<div class="mini"><b>Nota:</b> ${h(rec.nota)}</div>` : ""}
      ${notaPublica(p) ? `<div class="aviso ${/^⚠/.test(notaPublica(p)) ? "rojo" : "verde"}" style="padding:8px 10px">${h(notaPublica(p))}</div>` : ""}
      ${esNutri(p) ? "" : `<div class="grid3" style="grid-template-columns:1fr 1fr">
        <div class="dato"><span>Carencia</span><b>${car ? h(car.dias) + " días" + (car.estimada ? " (estimada)" : "") : "Ver etiqueta"}</b></div>
        <div class="dato"><span>Reingreso</span><b>${p.reingreso_horas !== null && p.reingreso_horas !== undefined ? h(p.reingreso_horas) + " h" : "Ver etiqueta"}</b></div></div>`}
      ${p.grupo ? `<span class="mini">${h(grupoTxt(p))}</span>` : ""}
      ${notaCarencia(p, ui.cultivo)}
      ${detalle ? `<details class="op2-para"><summary>Cómo actúa y propiedades</summary>${detalle}</details>` : ""}
      ${pres ? `<details class="op2-para"><summary>Presentaciones y precios</summary><div class="mini">${pres}</div></details>` : ""}
      <div class="acciones">
        <a class="btn chico" href="#/calcular?p=${p.id}${rec && rec.dosis_min !== null && rec.dosis_min !== undefined ? "&d=" + rec.dosis_min : ""}">Calcular dosis</a>
        ${d.modo === "tanque" ? `<button class="btn sec chico" data-mez="${p.id}" data-d="${d.min !== null ? d.min : ""}">Enviar a la receta</button>` : `<a class="btn sec chico" href="#/registrar?p=${p.id}">Registrar</a>`}
      </div></article>`;
  }
  // ficha del producto para el panel del agricultor (estilo opción 2): dosis por bomba o tanque primero, el resto resumido
  function tarjetaAgr(p, rec, etiqueta, it, d, dv) {
    const car = L.carenciaDe(p, ui.cultivo), bomba = ui.vol === "bomba", otro = bomba ? "Por tanque de " + L.fmt(TANQUE()) + " L: " + it.tanqueTxt : "Por bomba de " + L.fmt(BOMBA()) + " L: " + L.rango(d.min, d.max, d.unidad, BOMBA() / TANQUE());
    const tecn = `${p.concentracion || p.ingrediente_activo ? `<div class="mini" style="margin-top:6px"><b>I.A.:</b> ${h(p.concentracion || p.ingrediente_activo)}</div>` : ""}${(() => { const gf = grupoFilas(p); return gf.length ? `<div class="mini" style="margin-top:6px"><b>Grupo químico:</b> ${gf.map((g) => (g.n ? h(g.n) + " " : "") + "<b>(" + h(g.c) + ")</b>").join(" + ")}</div>` : p.grupo ? `<div class="mini" style="margin-top:6px">${h(grupoTxt(p))}</div>` : ""; })()}`;
    return `<article class="card">
      <div class="fila" style="align-items:flex-start"><div style="display:flex;flex-direction:column;gap:3px;min-width:0">
        <span style="font-size:12px;font-weight:600;color:var(--verde)">${h(etiqueta)}</span>
        <b style="font-size:18px">${h(p.nombre)}</b>
        ${p.control ? `<span class="mini">${h(p.control)}</span>` : ""}${viaHtml(p, "corto")}</div>
        ${p.categoria_tox ? `<span class="pill claro-ambar">Cat. ${h(p.categoria_tox)}</span>` : ""}</div>
      <div><div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="grande">${h(dv.grande)}</span><span class="mini" style="font-size:14px">${h(dv.sub)}</span></div>
        <div class="mini">${h(otro)}</div>${it.lhaTxt ? `<div class="mini" style="font-size:11px;opacity:.85">Calculado con ${h(it.lhaTxt)} L de agua por hectárea</div>` : ""}<div class="mini" style="border-top:1px solid var(--borde,#0001);margin-top:8px;padding-top:8px;font-size:13px">Dosis por hectárea: <b>${h(it.haGrande)}</b></div></div>
      <span style="font-size:15px">Aplicarlo cuesta unos <b>${h(it.costoVal)}</b> por tanque de ${h(L.fmt(TANQUE()))} L</span>
      ${rec && rec.nota ? `<div class="mini"><b>Nota:</b> ${h(rec.nota)}</div>` : ""}
      ${notaPublica(p) ? `<div class="aviso ${/^⚠/.test(notaPublica(p)) ? "rojo" : "verde"}" style="padding:8px 10px">${h(notaPublica(p))}</div>` : ""}
      ${esNutri(p) ? "" : `<div class="grid3" style="grid-template-columns:1fr 1fr">
        <div class="dato"><span>Carencia</span><b>${car ? h(car.dias) + " días" + (car.estimada ? " (estimada)" : "") : "Ver etiqueta"}</b></div>
        <div class="dato"><span>Reingreso</span><b>${p.reingreso_horas !== null && p.reingreso_horas !== undefined ? h(p.reingreso_horas) + " h" : "Ver etiqueta"}</b></div></div>`}
      ${notaCarencia(p, ui.cultivo)}
      <details class="op2-para"><summary>Datos técnicos, presentaciones y precios</summary>${viaHtml(p, "largo").replace(/<div class="mini">/g, '<div class="mini" style="margin-top:6px">')}${tecn}${(p.presentaciones || []).length ? `<div class="mini" style="margin-top:6px"><b>Presentaciones:</b> ${p.presentaciones.map((x) => `${h(L.nombrePresentacion(x))} ${dinero(x.precio)}`).join(" · ")}</div>` : ""}</details>
      <div class="acciones">
        <a class="btn chico" href="#/calcular?p=${p.id}${rec && rec.dosis_min !== null && rec.dosis_min !== undefined ? "&d=" + rec.dosis_min : ""}">Calcular para mi finca</a>
        ${d.modo === "tanque" ? `<button class="btn sec chico" data-mez="${p.id}" data-d="${d.min !== null ? d.min : ""}">Agregar a mi mezcla</button>` : `<a class="btn sec chico" href="#/registrar?p=${p.id}">Registrar</a>`}
      </div></article>`;
  }
  function tarjetaProducto(p, rec, etiqueta) {
    const dv = dosisVol(p, rec), d = L.dosisDe(p, rec), ag = op2Ag(), it = infoTanque(p, rec);
    if (esTecnico() && it.haGrande) return tarjetaTec(p, rec, etiqueta, it, d);
    if (ag && it.haGrande && it.costoVal) return tarjetaAgr(p, rec, etiqueta, it, d, dv);
    const tecnicos = `${p.concentracion || p.ingrediente_activo ? `<span class="mini"><b>I.A.:</b> ${h(p.concentracion || p.ingrediente_activo)}</span>` : ""}
        ${p.grupo ? `<span class="mini">${h(grupoTxt(p))}</span>` : ""}${cajaMecanismo(p)}`;
    return `<article class="card">
      <div class="fila" style="align-items:flex-start"><div style="display:flex;flex-direction:column;gap:3px;min-width:0">
        <span style="font-size:12px;font-weight:600;color:var(--verde)">${h(etiqueta)}</span>
        <b style="font-size:18px">${h(p.nombre)}</b>
        ${ag ? "" : tecnicos}</div>
        ${p.categoria_tox ? `<span class="pill claro-ambar">Cat. ${h(p.categoria_tox)}</span>` : ""}</div>
      <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="grande">${h(dv.grande)}</span><span class="mini" style="font-size:14px">${h(dv.sub)}</span></div>
      ${it.ha}${it.costo}
      ${p.control ? `<div class="mini">${h(p.control)}</div>` : ""}${viaHtml(p)}
      ${cajaPropsIA(p)}
      ${rec && rec.nota ? `<div class="mini"><b>Nota:</b> ${h(rec.nota)}</div>` : ""}
      ${notaPublica(p) ? `<div class="aviso ${/^⚠/.test(notaPublica(p)) ? "rojo" : "verde"}" style="padding:8px 10px">${h(notaPublica(p))}</div>` : ""}
      <div class="grid3" ${esNutri(p) ? 'style="grid-template-columns:1fr"' : ""}>
        ${esNutri(p) ? "" : `<div class="dato"><span>Carencia</span><b>${L.carenciaDe(p, ui.cultivo) ? h(L.carenciaDe(p, ui.cultivo).dias) + " días" + (L.carenciaDe(p, ui.cultivo).estimada ? " (estimada)" : "") : "Ver etiqueta"}</b></div>
        <div class="dato"><span>Reingreso</span><b>${p.reingreso_horas !== null && p.reingreso_horas !== undefined ? h(p.reingreso_horas) + " h" : "Ver etiqueta"}</b></div>`}
        <div class="dato"><span>Precio${p.presentacion ? " (" + h(p.contenido ? L.nombrePresentacion({ cantidad: p.contenido, unidad: p.contenido_unidad }) : p.presentacion) + ")" : ""}</span><b>${p.pvp !== null && p.pvp !== undefined ? dinero(p.pvp) : "—"}</b></div>
      </div>
      ${!ag && (p.presentaciones || []).length ? `<div class="mini"><b>Presentaciones:</b> ${p.presentaciones.map((x) => `${h(L.nombrePresentacion(x))} ${dinero(x.precio)}`).join(" · ")}</div>` : ""}
      ${notaCarencia(p, ui.cultivo)}
      ${ag ? `<details class="op2-para"><summary>Datos técnicos y presentaciones</summary>${tecnicos}${(p.presentaciones || []).length ? `<div class="mini"><b>Presentaciones:</b> ${p.presentaciones.map((x) => `${h(L.nombrePresentacion(x))} ${dinero(x.precio)}`).join(" · ")}</div>` : ""}</details>` : ""}
      <div class="acciones">
        <a class="btn chico" href="#/calcular?p=${p.id}${rec && rec.dosis_min !== null && rec.dosis_min !== undefined ? "&d=" + rec.dosis_min : ""}">${esTecnico() ? "Calcular dosis" : "Calcular para mi finca"}</a>
        ${d.modo === "tanque" ? `<button class="btn sec chico" data-mez="${p.id}" data-d="${d.min !== null ? d.min : ""}">${esTecnico() ? "Enviar a la receta" : "Agregar a mi mezcla"}</button>` : `<a class="btn sec chico" href="#/registrar?p=${p.id}">Registrar</a>`}
      </div></article>`;
  }
  // ficha técnica: aparato bucal (plagas) o clase del hongo (enfermedades); los grupos químicos funcionales y las otras opciones solo los ve el técnico agrícola
  function fichaClase(pr) {
    if (!pr.clasificacion || !["plaga", "enfermedad"].includes(pr.tipo)) return "";
    const clases = L.clasesDe(pr.clasificacion), gf = L.gruposDelProblema(pr), plaga = pr.tipo === "plaga";
    const que = pr.como_actua || clases.map((k) => L.CLASES[k].resumen).join(" ");
    const tec = esTecnico(); // grupos químicos funcionales: solo para técnicos agrícolas
    return `<article class="card ficha-clase">
      <div class="info-clase">
        <div><span class="mini">${plaga ? "Aparato bucal" : "Clase"}</span><b>${(clases.length ? clases : [pr.clasificacion]).map(h).join(" + ")}</b></div>
        ${tec && pr.ciclo ? `<div><span class="mini">Ciclo de vida</span><b>${h(pr.ciclo)}</b></div>` : ""}
      </div>
      ${tec && pr.ciclo && pr.ciclo_detalle ? `<p class="mini" style="margin:-4px 0 0">${h(pr.ciclo_detalle)}</p>` : ""}
      <div><b style="font-size:15px">${plaga ? "Cómo se alimenta" : "Qué es"}</b><p class="mini" style="margin:4px 0 0;font-size:14px">${h(que)}</p></div>
      ${tec ? clases.map((k) => `<p class="mini" style="margin:0;font-size:14px">${clases.length > 1 ? `<b>${h(k)}:</b> ` : ""}${h(L.CLASES[k].control)}</p>`).join("") : ""}
      ${tec && gf.length ? `<div><b style="font-size:15px">Grupos químicos ${plaga ? "IRAC" : "FRAC"} más eficientes</b>
        <p class="mini" style="margin:2px 0 6px">Ordenados del más eficiente (1) al menos eficiente para ${plaga ? "esta plaga" : "esta enfermedad"}.</p>
        <div class="grupos-f">${gf.map((g, i) => `<span><i class="gf-n">${i + 1}</i>${g.c ? `<b>${h(g.c)}</b> ` : ""}${h(g.n)}</span>`).join("")}</div></div>` : ""}
      ${tec && gf.length ? notaRotacion(pr) : ""}
    </article>`;
  }
  // nota para técnicos: rotar el grupo químico (IA) por cada ciclo de vida de la plaga o del patógeno
  function diasCiclo(txt) {
    const t = String(txt || "").toLowerCase(), nums = (t.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => Number(x.replace(",", ".")));
    if (!nums.length) return null;
    const mult = /mes/.test(t) ? 30 : /semana/.test(t) ? 7 : 1;
    return { min: Math.min(...nums) * mult, max: Math.max(...nums) * mult };
  }
  function notaRotacion(pr) {
    const quien = pr.tipo === "plaga" ? "de la plaga" : "del patógeno", cod = pr.tipo === "plaga" ? "IRAC" : "FRAC", d = diasCiclo(pr.ciclo);
    const practica = d && d.max <= 7 ? ` Su ciclo es corto (${h(pr.ciclo)}): cambia de grupo en cada aplicación.`
      : d ? ` Su ciclo es de ${h(pr.ciclo)}: usa el mismo grupo como máximo ese tiempo y luego cambia.` : "";
    return `<div class="aviso azul" style="padding:10px 12px">${ic.alerta}<div><b>Evita resistencias.</b> Rota el grupo químico ${cod} al menos en cada ciclo de vida ${quien}.${practica} Respeta el máximo de aplicaciones de la etiqueta.</div></div>`;
  }

  // otras opciones del portafolio que pertenecen a un grupo funcional para esa plaga o enfermedad
  const CAT_OTRAS = { "Picador-chupador (quelíceros)": /acaric/i, "Raspador (rádula)": /cebo|molusc/i, "Picador-chupador (estilete)": /nematic|insectic/i };
  const esTecnico = () => !!(D.sesion && D.sesion.perfil && D.sesion.perfil.rol === "tecnico");
  const gruposSinM = (pr) => L.gruposDelProblema(conClase(pr)).filter((g) => !(pr.tipo === "enfermedad" && /^FRAC M/.test(g.c || "")));
  // ficha del manual (plagas y enfermedades): el recomendado del asesor y luego las opciones 1 a 5 de la misma lista que da «Buscar problema»
  function opcionesManual(pr, recs) {
    if (!recs.length || !["plaga", "enfermedad"].includes(pr.tipo)) return null;
    const suelo = ES_SUELO.test(sinTilde(pr.nombre)) ? sueloHongos(pr) : null;
    if (suelo) return { recs: suelo.oo, antes: `<div class="op2-sec"><span>Para Oomicetos (lanchas), en drench</span></div>`,
      html: `<p class="mini" style="margin:0">${suelo.oo.map((r) => `<b>${h(P(r.producto_id).nombre)}</b>: ${drenchTxt(kocDrench(P(r.producto_id)))}`).join(" · ")}</p>
        <div class="op2-sec"><span>Para Fusarium y Rhizoctonia</span></div><div class="lista">${suelo.fr.map((r, i) => filaSuelo(r, i + 1, pr)).join("")}</div>` };
    const clase = clasesProblema(pr)[0]; if (!clase || !L.CLASES[clase]) return null;
    const hongo = L.CLASES[clase].tipo === "enfermedad" && clase !== "Bacteria", pr0 = Object.assign({}, pr, { clasificacion: clase });
    const propios = L.gruposDelProblema(pr0), gf = (propios.length ? propios : L.CLASES[clase].grupos).filter((g) => !(hongo && /^FRAC M/.test(g.c || "")));
    const { lista, multi } = productosUtiles(clase, gf, pr.nombre, pr0), vistos = new Set([String(recs[0].producto_id)]);
    const opciones = lista.filter((z) => !vistos.has(String(z.p.id)) && vistos.add(String(z.p.id))).slice(0, 5).map((z) => z.rec || { producto_id: z.p.id, sugerido: true });
    const prev = multi.filter((p) => !vistos.has(String(p.id))).slice(0, 5);
    const fila = (p, n) => `<a class="item" href="${productoHref(p.id)}"><div class="tx"><b>${n}. ${h(p.nombre)}</b><span><b>I.A.:</b> ${h(p.concentracion || p.ingrediente_activo || "")}</span></div>${ic.flecha}</a>`;
    const html = `${prev.length ? `<div class="etq">Aparte: preventivos</div><div class="lista">${prev.map((p, i) => fila(p, i + 1)).join("")}</div>` : ""}
      <p class="mini" style="margin:0">Opciones 1 a ${opciones.length}: del más eficiente al menos, hasta $30 por tanque. Antes de usarlas, revisa en la etiqueta que el producto esté registrado para tu cultivo.</p>`;
    return { recs: [recs[0], ...opciones], html };
  }
  // recomendación y alternativas en carrusel: se desliza de lado (recomendada → 1 → 2 → 3 → 4)
  function carruselRecs(recs) {
    const tarjeta = (r, i) => tarjetaProducto(P(r.producto_id), r.sugerido ? null : r, (i === 0 ? "Opción recomendada" : "Opción " + i) + (r.etapa_id && etapa(r.etapa_id) ? " · solo en " + etapa(r.etapa_id).nombre : ""));
    if (recs.length === 1) return `<div class="etq">Producto recomendado</div>` + tarjeta(recs[0], 0);
    return `<div class="etq fila" style="justify-content:space-between"><span>Productos recomendados</span><span class="desliza">Desliza →</span></div>
      <div class="carrusel" id="carr" role="region" aria-label="Producto recomendado y opciones">${recs.map((r, i) => `<div class="slide" aria-label="${i === 0 ? "Opción recomendada" : "Opción " + i}">${tarjeta(r, i)}</div>`).join("")}</div>
      <div class="puntos" id="puntos">${recs.map((r, i) => `<button type="button" data-ir="${i}" class="${i === 0 ? "sel" : ""}" aria-label="${i === 0 ? "Ver opción recomendada" : "Ver opción " + i}">${i === 0 ? "Rec." : i}</button>`).join("")}</div>`;
  }
  function conectarCarrusel() {
    const c = $("#carr"); if (!c) return;
    const slides = [...c.children], botones = $$("#puntos button");
    const marcar = () => { const centro = c.scrollLeft + c.clientWidth / 2; let k = 0, mejor = Infinity;
      slides.forEach((s, i) => { const d = Math.abs(s.offsetLeft + s.offsetWidth / 2 - centro); if (d < mejor) { mejor = d; k = i; } });
      botones.forEach((b, i) => b.classList.toggle("sel", i === k)); };
    let t; c.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(marcar, 60); }, { passive: true });
    botones.forEach((b) => b.addEventListener("click", () => { const s = slides[Number(b.dataset.ir)]; c.scrollTo({ left: s.offsetLeft - (c.clientWidth - s.offsetWidth) / 2, behavior: "smooth" }); }));
  }
  // texto largo del manual separado en apartados, viñetas y nota
  function textoOrdenado(t) {
    const partes = String(t).split(/(?=(?:MANEJO|CONTROL|SÍNTOMAS|MONITOREO|DAÑO)\b[A-ZÁÉÍÓÚÑ ]*:)|\s(?=•)|\s(?=Nota:)/).map((x) => x.trim()).filter(Boolean);
    let html = `<h3>Daño y características</h3>`, ul = false;
    const cierra = () => { if (ul) { html += "</ul>"; ul = false; } };
    partes.forEach((x) => {
      const tit = x.match(/^([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ ]{3,}):\s*(.*)$/s);
      if (/^•/.test(x)) { if (!ul) { html += "<ul>"; ul = true; } html += `<li>${h(x.replace(/^•\s*/, ""))}</li>`; }
      else if (tit) { cierra(); html += `<h3>${h(tit[1].charAt(0) + tit[1].slice(1).toLowerCase())}</h3>` + (tit[2] ? `<p>${h(tit[2])}</p>` : ""); }
      else { cierra(); html += `<p${/^Nota:/.test(x) ? ' class="mini"' : ""}>${h(x)}</p>`; }
    });
    cierra(); return `<div class="card texto-orden">${html}</div>`;
  }
  // ficha del producto sugerido: primero la información, desde ahí se calcula la dosis
  const productoHref = (id, pr) => "#/producto/" + encodeURIComponent(id) + (pr && pr.id ? "?pr=" + encodeURIComponent(pr.id) : "");
  function vProducto(id, q) {
    const p = P(id); if (!p) return vNoEncontrado();
    const rec = q && q.pr ? (I.recs[q.pr] || []).find((r) => String(r.producto_id) === String(p.id)) : null;
    const tec = esTecnico();
    pintar(`${barra("Ficha del producto", p.nombre, tec ? "#/buscar" : "#/ayuda")}<main class="cont">${tarjetaProducto(p, rec || null, p.categoria || "")}</main>`, tec ? "buscar" : "ayuda");
    $$("[data-mez]").forEach((b) => b.addEventListener("click", () => agregarAMezcla(b.dataset.mez, b.dataset.d === "" ? null : Number(b.dataset.d))));
  }
  function vProblema(pid, q) {
    const pr = (I.c.problemas || []).find((x) => String(x.id) === String(pid)); if (!pr) return vNoEncontrado();
    const c = cultivo(pr.cultivo_id), tipo = (TIPOS.find((t) => t[0] === pr.tipo) || [])[1] || "";
    const delAsesor = (I.recs[pr.id] || []).filter((r) => P(r.producto_id));
    const sug = opcionesManual(pr, delAsesor), recs = sug ? sug.recs : delAsesor;
    const grupos = new Set(recs.map((r) => P(r.producto_id).grupo).filter(Boolean));
    if (pr.tipo === "general") { // tema informativo del cultivo: texto, sin productos
      pintar(`${barra(pr.nombre, (c ? c.nombre : "") + " · General", q && q.desde === "bp" ? "#/buscar" : q && q.desde === "buscar" ? "#/?buscar=1" : "#/cultivo/" + pr.cultivo_id)}<main class="cont">${galeria(pr)}
        <div class="card info-general">${String(pr.descripcion || "").split(/\n+/).filter((x) => x.trim()).map((x) => /^[-•]\s*/.test(x) ? `<p class="punto">${h(x.replace(/^[-•]\s*/, ""))}</p>` : `<p>${h(x)}</p>`).join("")}</div>
        ${bloqueFuentes("Fuentes y bibliografía", pr.fuente ? [h(fuenteTxt(pr.fuente))] : [])}
        <a class="btn wa" target="_blank" rel="noopener" href="${h(waLink(`Hola, tengo una consulta sobre ${pr.nombre.toLowerCase()} en mi cultivo de ${c ? c.nombre : ""}.`))}">${ic.wa}Consultar por WhatsApp</a></main>`, "inicio");
      conectarGaleria(pr); return; }
    pintar(`${barra(pr.nombre, (c ? c.nombre : "") + " · " + tipo, q && q.desde === "bp" ? "#/buscar" : q && q.desde === "buscar" ? "#/?buscar=1" : "#/cultivo/" + pr.cultivo_id)}
      <main class="cont">
        ${galeria(pr)}
        ${!pr.descripcion ? "" : op2Ag() && corta(pr.descripcion) !== pr.descripcion ? `<p style="margin:0;font-size:16px">${h(corta(pr.descripcion))}</p><details class="op2-det"><summary>Ver más</summary><p style="margin:0 0 10px;font-size:15px;white-space:pre-line">${h(pr.descripcion.replace(/\s•\s/g, "\n• "))}</p></details>` : esTecnico() && pr.descripcion.length > 220 ? textoOrdenado(pr.descripcion) : `<p class="mini" style="margin:0;font-size:14px">${h(pr.descripcion)}</p>`}
        ${op2Ag() && fichaClase(pr) ? `<details class="op2-det"><summary>${pr.tipo === "plaga" ? "Cómo se alimenta" : "Qué es"}</summary>${fichaClase(pr)}</details>` : fichaClase(pr)}
        ${segVol()}
        ${(sug && sug.antes) || ""}
        ${recs.length ? carruselRecs(recs) : `<div class="vacio">Tu asesor aún no ha cargado recomendaciones para este tema.</div>`}
        ${sug ? sug.html : ""}
        ${grupos.size > 1 ? `<div class="aviso azul">${ic.alerta}<div>Rota productos de <b>distinto grupo</b> (${[...grupos].map(h).join(", ")}) entre aplicaciones para evitar resistencia.</div></div>` : ""}
        ${bloqueFuentes("Fuentes y bibliografía", pr.fuente ? [h(fuenteTxt(pr.fuente))] : [])}
        ${avisoSeguridad()}
        <a class="btn wa" target="_blank" rel="noopener" href="${h(waLink(`Hola, tengo una consulta sobre ${pr.nombre} en mi cultivo de ${c ? c.nombre : ""}. ¿Qué me recomienda?`))}">${ic.wa}Consultar por WhatsApp</a>
      </main>`, "inicio");
    conectarVol(() => vProblema(pid));
    conectarGaleria(pr);
    conectarCarrusel();
    $$("[data-mez]").forEach((b) => b.addEventListener("click", () => agregarAMezcla(b.dataset.mez, b.dataset.d === "" ? null : Number(b.dataset.d))));
  }

  // ------------------------------------------------------------ PLAN SANITARIO (todas las fases, tipo manual)
  // PDF del plan completo del manual (formato de receta, una sección por etapa)
  function datosPlanPDF(titulo, c, aplicacion, secciones, notasFinales) {
    const per = D.sesion.perfil || {};
    if ((notasFinales || []).length) secciones = secciones.concat([{ titulo: "Recomendaciones", lista: [], notas: notasFinales }]);
    return { marca: NOMBRE, logo: logoPDF(), titulo: titulo + " · " + c.nombre, fecha: new Date().toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" }), deAgricultor: true,
      agricultor: [per.nombres, per.apellidos].filter(Boolean).join(" "), cultivo: c.nombre, equipo: aplicacion, secciones, sinAviso: esTecnico(), pie: pieReporte().replace(/^Reporte generado/, "Plan generado") };
  }
  function bajarPlanPDF(d, nombre) {
    try { Receta.descargar(d, nombre.replace(/[^\w-]+/g, "_") + "_" + new Date().toISOString().slice(0, 10) + ".pdf"); toast("PDF descargado en tu teléfono (carpeta Descargas)"); }
    catch (e) { toast("No se pudo crear el PDF en este teléfono."); }
  }
  function vPlan(cid) {
    const c = cultivo(cid); if (!c) return vNoEncontrado();
    const f = volL() / TANQUE();
    const fases = etapasSan(cid).map((et) => {
      const items = (I.plan[et.id] || []).filter((x) => P(x.producto_id));
      const fijos = items.filter((x) => !x.alternar), alt = items.filter((x) => x.alternar);
      return { et, items, fijos, alt, elegidos: fijos.concat(alt.slice(0, 1)) };
    }).filter((x) => x.items.length);
    ui.planFase = ui.planFase || {};
    const sel = Math.min(Number(ui.planFase[cid]) || 0, Math.max(fases.length - 1, 0));
    const costoItem = (x) => { const p = P(x.producto_id); return p.pvp !== null && p.pvp !== undefined && p.contenido ? (Number(x.dosis_tanque) / Number(p.contenido)) * Number(p.pvp) : 0; };
    const fila = (x) => { const p = P(x.producto_id); return `<div class="fila" style="padding:8px 0;border-top:1px solid var(--borde)"><div style="display:flex;flex-direction:column;gap:2px;min-width:0"><b style="font-size:15px">${h(p.nombre)} ${x.alternar ? '<span class="pill claro-ambar" style="margin-left:4px">Alternar</span>' : ""}</b><span class="mini">${h(p.categoria)}${p.ingrediente_activo ? " · " + h(p.ingrediente_activo) : ""}</span></div><b style="font-size:16px;white-space:nowrap">${h(L.cantidad(Number(x.dosis_tanque) * f, x.unidad))}</b></div>`; };
    pintar(`${barra("Plan sanitario", c.nombre, "#/cultivo/" + cid)}
      <main class="cont">
        ${fases.length ? `<div class="chips" role="group" aria-label="Etapa fenológica">${fases.map((x, i) => `<button class="chip ${i === sel ? "sel" : ""}" data-ir="${i}" aria-pressed="${i === sel}">${h(x.et.nombre)}</button>`).join("")}</div>
        ${segVol()}
        <p class="mini" style="margin:0">Elige la etapa fenológica para ver su recomendación. Dosis por ${h(volTxt())}. Los productos marcados <b>Alternar</b> se usan uno por aplicación, cambiando cada semana.</p>
        ${fases.map((x, i) => { if (i !== sel) return ""; const rz = x.et.riesgo_hongos ? [RIESGO[x.et.riesgo_hongos][0], x.et.riesgo_texto || RIESGO[x.et.riesgo_hongos][1]] : null; return `<section class="card" id="fase-${i}" style="scroll-margin-top:80px">
          <div class="fila" style="align-items:flex-start"><div style="display:flex;flex-direction:column;gap:2px"><span class="etq" style="color:var(--verde)">Fase ${i + 1}</span><h2 style="font-size:20px">${h(x.et.nombre)}</h2>${x.et.semanas ? `<span class="mini">${h(x.et.semanas)}</span>` : ""}</div>${rz ? `<span class="pill ${rz[0]}" style="white-space:normal;text-align:right;max-width:130px">${rz[1]}</span>` : ""}</div>
          <div>${x.fijos.map(fila).join("")}${x.alt.map(fila).join("")}</div>
          ${x.et.notas ? `<div class="aviso verde">${ic.alerta}<div>${h(x.et.notas)}</div></div>` : ""}
          <div class="fila"><span class="mini">Costo aprox. por tanque de ${TANQUE()} L</span><b>${dinero(x.elegidos.reduce((s, y) => s + costoItem(y), 0))}</b></div>
          <div class="acciones"><button class="btn chico" data-mz="${i}">${esTecnico() ? "Enviar a la receta" : "Agregar a mi mezcla"}</button><button class="btn sec chico" data-rg="${i}">${esTecnico() ? "Registrar aplicación" : "Anotar aplicación"}</button></div>
        </section>`; }).join("")}
        <button class="btn sec" id="pdfPlan">${ic.descarga}Descargar plan sanitario completo (PDF)</button>
        ${avisoSeguridad()}` : `<div class="vacio">Tu asesor aún no ha cargado el plan sanitario de este cultivo.</div>`}
      </main>`, "inicio");
    conectarVol(() => vPlan(cid));
    const bp = $("#pdfPlan"); if (bp) bp.addEventListener("click", () => {
      const d = datosPlanPDF("Plan sanitario", c, "Fumigación por " + volTxt(), fases.map((x, i) => ({ titulo: x.et.nombre + (x.et.semanas ? " · " + x.et.semanas : ""), colDosis: "Dosis por " + volTxt(), colTotal: "Frecuencia",
        lista: x.fijos.concat(x.alt).map((y) => { const p = P(y.producto_id); return { nombre: p.nombre + (y.alternar ? " (alternar)" : ""), ia: [p.concentracion || p.ingrediente_activo, p.grupo ? grupoTxt(p) : ""].filter(Boolean).join(" · "), dosis: L.cantidad(Number(y.dosis_tanque) * f, p.unidad), via: "Foliar", total: [y.frecuencia_dias ? "Cada " + y.frecuencia_dias + " días" : "", y.nota || ""].filter(Boolean).join(" · ") || "Según monitoreo" }; }),
        recuadro: x.et.riesgo_hongos && RIESGO[x.et.riesgo_hongos] ? [x.et.riesgo_texto || RIESGO[x.et.riesgo_hongos][1]] : [], notas: x.et.notas ? [x.et.notas] : [] })), [
          "Los productos marcados «alternar» se usan uno por aplicación, cambiando de grupo químico para evitar resistencia.",
          "Lea siempre la etiqueta. Use equipo de protección personal (guantes, mascarilla, gafas y ropa larga). No fumigue con viento fuerte ni antes de lluvia."]);
      bajarPlanPDF(d, "Plan_sanitario_" + c.nombre); });
    $$("[data-ir]").forEach((b) => b.addEventListener("click", () => { ui.planFase[cid] = Number(b.dataset.ir); S.set("ui", ui); vPlan(cid); }));
    $$("[data-mz]").forEach((b) => b.addEventListener("click", () => { const x = fases[Number(b.dataset.mz)]; S.set("mezcla", x.elegidos.map((y) => ({ producto_id: Number(y.producto_id), dosis_tanque: Number(y.dosis_tanque) }))); location.hash = "#/receta"; }));
    $$("[data-rg]").forEach((b) => b.addEventListener("click", () => {
      const x = fases[Number(b.dataset.rg)];
      prefill = { actividad: "Fumigación planta", lineas: x.elegidos.map((y) => ({ producto_id: y.producto_id, dosis: Number(y.dosis_tanque), unidad: (y.unidad || "cc") + "/tanque" })) };
      location.hash = "#/registrar";
    }));
  }

  // ------------------------------------------------------------ PORTAFOLIO (técnicos): todo el catálogo por categorías, con buscador
  // presentación a la que corresponde el precio mostrado (p. ej. "1 L", "Saco 50 kg")
  // precio que se muestra en la lista del portafolio: si pasa de $100, la presentación inmediatamente menor (ej. Floramite 25 g)
  const precioLista = (p) => { const pv = Number(p.pvp);
    if (pv > 100) { const men = (p.presentaciones || []).filter((x) => Number(x.precio) > 0 && Number(x.precio) < pv).sort((a, b) => Number(b.cantidad) - Number(a.cantidad))[0];
      if (men) return { precio: Number(men.precio), pres: L.nombrePresentacion({ cantidad: men.cantidad, unidad: men.unidad }) }; }
    return { precio: p.pvp, pres: presDe(p) }; };
  const presDe = (p) => (p.contenido ? L.nombrePresentacion({ cantidad: p.contenido, unidad: p.contenido_unidad }) : p.presentacion || "");
  const CLS_NOM = { Oomiceto: "Oomicetos", Ascomiceto: "Ascomicetos", Basidiomiceto: "Basidiomicetos", Deuteromiceto: "Deuteromicetos", Bacteria: "Bacterias" };
  // palabras con las que también se encuentra cada clase en el buscador
  const CLS_TXT = { Oomiceto: "oomicetos oomiceto oomycetes pseudohongos", Ascomiceto: "ascomicetos ascomiceto ascomycetes", Basidiomiceto: "basidiomicetos basidiomiceto basidiomycetes basidio",
    Deuteromiceto: "deuteromicetos deuteromiceto deuteromycetes deutero hongos imperfectos", Bacteria: "bacterias bacteria bactericida" };
  // listas largas: se muestran por tandas, con un botón para ver más
  function paginar(cont, items, lim, alMas) {
    const previo = cont.nextElementSibling; if (previo && previo.classList.contains("ver-mas")) previo.remove();
    const vis = items.filter((x) => !x.hidden); items.forEach((x) => x.classList.remove("pag-oculto"));
    vis.slice(lim).forEach((x) => x.classList.add("pag-oculto"));
    if (vis.length > lim) { cont.insertAdjacentHTML("afterend", `<button type="button" class="btn sec ver-mas">Ver más (${vis.length - lim})</button>`);
      cont.nextElementSibling.addEventListener("click", alMas); }
  }
  function vPortafolio() {
    const prods = (I.c.productos || []).filter((p) => p.activo !== false);
    const grupos = {};
    prods.forEach((p) => { const k = p.categoria || "Otros"; (grupos[k] = grupos[k] || []).push(p); });
    const cats = Object.keys(grupos).sort((a, b) => (a === "Otros") - (b === "Otros") || a.localeCompare(b));
    // clases de hongo / bacteria que controla cada fungicida (según sus grupos FRAC), para buscar y filtrar
    const clsDe = new Map(prods.map((p) => [p.id, L.clasesFuncionales(p)]));
    const multi = (p) => /fungic|bacteric|desinfec/i.test(p.categoria || "") && (L.esMultisitio(p) || /preventiv/i.test(p.categoria || ""));
    const fila = (p) => `<details class="card port-item" data-cat="${h(p.categoria || "Otros")}" data-cls="${h(clsDe.get(p.id).join("|"))}" data-txt="${h(sinTilde([p.nombre, p.ingrediente_activo, p.concentracion, p.categoria, multi(p) ? String(p.control || "").replace(/\b(oomicet|ascomicet|basidiomicet|deuteromicet)\w*/gi, "") : p.control, p.grupo, L.textoBusquedaGrupo(p.grupo), clsDe.get(p.id).map((k) => CLS_TXT[k]).join(" "), multi(p) ? "multisitio multisitios amplio espectro preventivo preventivos protectante protectantes de contacto" : ""].filter(Boolean).join(" ")))}" style="padding:0">
        <summary style="padding:12px 14px;display:flex;justify-content:space-between;gap:10px;align-items:center;cursor:pointer;list-style:none">
          <span style="display:flex;flex-direction:column;gap:2px;min-width:0"><span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b>${h(p.nombre)}</b><em class="port-tag">${h(p.categoria || "Otros")}</em></span>${p.concentracion || p.ingrediente_activo ? `<span class="mini">${h(p.concentracion || p.ingrediente_activo)}</span>` : ""}${L.nombresGrupo(p.grupo).length ? `<span class="mini" style="color:var(--verde)">${h(L.nombresGrupo(p.grupo).map((n) => n.replace(/\s*\(.*\)$/, "")).join(" + "))} · ${h(p.grupo)}</span>` : ""}${esTecnico() && L.mecanismos(p.grupo).length ? `<span class="mini">${h(Array.from(new Set(L.mecanismos(p.grupo).map((m) => m.corto))).join(" + "))}</span>` : ""}${multi(p) || clsDe.get(p.id).length ? `<span class="mini"><b>Controla:</b> ${h([multi(p) ? "Amplio espectro, multisitio (todos los grupos de hongos)" : ""].concat(clsDe.get(p.id).map((k) => CLS_NOM[k])).filter(Boolean).join(" · "))}</span>` : ""}</span>
          ${p.pvp !== null && p.pvp !== undefined ? `<span style="display:flex;flex-direction:column;align-items:flex-end;gap:1px;flex-shrink:0"><b style="white-space:nowrap;font-size:14px">${dinero(precioLista(p).precio)}</b>${precioLista(p).pres ? `<span class="mini" style="white-space:nowrap">${h(precioLista(p).pres)}</span>` : ""}${(p.presentaciones || []).length > 1 ? `<span class="mini" style="white-space:nowrap">+${p.presentaciones.length - 1} ${p.presentaciones.length > 2 ? "presentaciones" : "presentación"}</span>` : ""}</span>` : ""}</summary>
        <div class="port-ficha" data-id="${p.id}" style="padding:0 6px 6px"></div></details>`;
    pintar(`${barra("Portafolio", prods.length + " productos", "#/")}
      <main class="cont">
        <label class="campo">Buscar producto<input id="pbuscar" type="search" placeholder="Producto, I.A., grupo químico, plaga, grupo hongo…" autocomplete="off"></label>
        <div id="pfiltros"><div class="chips pchips" role="group" aria-label="Categoría">${[["", "Todas"]].concat(cats.map((k) => [k, k])).map(([k, t]) => `<button type="button" class="chip" data-pc="${h(k)}">${h(t)}</button>`).join("")}</div><label class="campo" hidden>Categoría<select id="pcat"><option value="">Todas (${prods.length})</option>${cats.map((k) => `<option value="${h(k)}">${h(k)} (${grupos[k].length})</option>`).join("")}</select></label></div>
        <section class="port-grupo" style="display:flex;flex-direction:column;gap:8px">${prods.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map(fila).join("")}</section>
        <section id="prank" hidden style="display:flex;flex-direction:column;gap:8px"><div class="aviso azul" id="prankinfo" style="padding:8px 10px"></div><div id="pranklista" style="display:flex;flex-direction:column;gap:8px"></div></section>
        <div class="vacio" id="pvacio" hidden>No se encontró ningún producto con esa búsqueda.</div>
      </main>`, "portafolio");
    let cat = "";
    // posición original de cada producto, para devolverlo a su categoría al salir del orden por eficiencia
    const origen = $$(".port-grupo").map((g) => [g, $$(".port-item", g)]);
    const porId = new Map($$(".port-item").map((it) => [$(".port-ficha", it).dataset.id, it]));
    const restaurar = () => { origen.forEach(([g, items]) => items.forEach((it) => { g.appendChild(it); const b = $(".port-rank", it); if (b) b.remove(); })); $("#prank").hidden = true; };
    // búsqueda por plaga, enfermedad o clase de hongo: lista única, del producto más eficiente al menos eficiente
    const rankear = (q) => {
      const info = L.claseDeBusqueda(q); if (!info) return false;
      const t = sinTilde(q).split(/\s+/).filter(Boolean);
      const orden = L.rankearPorClase(info, prods), ids = new Set(orden.map((x) => String(x.p.id)));
      const extra = prods.filter((p) => !ids.has(String(p.id)) && t.every((w) => porId.get(String(p.id)).dataset.txt.includes(w))).sort((a, b) => a.nombre.localeCompare(b.nombre));
      restaurar(); $$(".port-grupo").forEach((g) => { g.hidden = true; });
      const lista = $("#pranklista");
      orden.forEach((x, i) => { const it = porId.get(String(x.p.id)); it.hidden = false; lista.appendChild(it);
        $("summary", it).insertAdjacentHTML("afterbegin", `<span class="port-rank" title="Orden de eficiencia">${i + 1}</span>`); });
      extra.forEach((p) => { const it = porId.get(String(p.id)); it.hidden = false; lista.appendChild(it); });
      const c = L.CLASES[info.clase], nom = CLS_NOM[info.clase] || info.clase;
      $("#prankinfo").innerHTML = `${ic.alerta}<div><b>${h(nom)}</b>: ${orden.length} productos ordenados del <b>más eficiente</b> (1) al menos eficiente, según el grupo químico.${extra.length ? ` Al final, ${extra.length} que mencionan tu búsqueda sin un grupo específico para esta clase.` : ""}<br><span class="mini">${h(c.control)}</span></div>`;
      $$(".port-item").forEach((x) => x.classList.remove("pag-oculto")); const vm = $(".port-grupo ~ .ver-mas"); if (vm) vm.remove();
      $("#prank").hidden = false; $("#pvacio").hidden = orden.length + extra.length > 0; $("#pfiltros").hidden = true;
      return true;
    };
    const filtrar = () => {
      if (rankear($("#pbuscar").value.trim())) return;
      if (!$("#prank").hidden) restaurar();
      const t = sinTilde($("#pbuscar").value.trim()).split(/\s+/).filter(Boolean); let vis = 0;
      $$(".port-grupo").forEach((g) => {
        let n = 0;
        $$(".port-item", g).forEach((it) => { const ok = (!cat || it.dataset.cat === cat) && t.every((w) => it.dataset.txt.includes(w)); it.hidden = !ok; if (ok) n++; });
        g.hidden = !n; vis += n;
      });
      $("#pvacio").hidden = vis > 0;
      $("#pfiltros").hidden = t.length > 0; // mientras se busca, los resultados aparecen justo debajo del buscador
      $$("[data-pc]").forEach((b) => { b.classList.toggle("sel", b.dataset.pc === cat); b.setAttribute("aria-pressed", b.dataset.pc === cat); });
      const g = $(".port-grupo"); paginar(g, $$(".port-item", g), ui.portLim || 20, () => { ui.portLim = (ui.portLim || 20) + 20; filtrar(); });
    };
    const marcarCat = (k) => { cat = k; $("#pcat").value = k; };
    // al escribir, se busca en todo el portafolio sin importar la categoría marcada; al tocar una categoría se limpia la búsqueda
    $("#pbuscar").addEventListener("input", (e) => { if (e.target.value.trim() && cat) marcarCat(""); filtrar(); });
    $("#pcat").addEventListener("change", (e) => { $("#pbuscar").value = ""; marcarCat(e.target.value); filtrar(); });
    $$("[data-pc]").forEach((b) => b.addEventListener("click", () => { $("#pcat").value = b.dataset.pc; ui.portLim = 20; $("#pcat").dispatchEvent(new Event("change")); }));
    if (!fueAtras) ui.portLim = 20;
    cat = $("#pcat").value; filtrar();
    // la ficha completa se arma al abrir el producto
    $$(".port-item").forEach((d) => d.addEventListener("toggle", () => {
      const f = $(".port-ficha", d); if (!d.open || f.innerHTML) return;
      const p = P(f.dataset.id); f.innerHTML = p ? tarjetaProducto(p, null, p.categoria || "") : "";
      $$("[data-mez]", f).forEach((b) => b.addEventListener("click", () => agregarAMezcla(b.dataset.mez, b.dataset.d === "" ? null : Number(b.dataset.d))));
    }));
  }

  // ------------------------------------------------------------ FERTILIZACIÓN
  // editor de la mezcla al suelo para técnicos: simulación en memoria (no se guarda)
  function editorSim(et, c, simple) {
    const filas = filasSim(et.id), mod = !!SIM.mezcla[et.id], nv = SIM.nuevo && SIM.nuevo.eid === et.id ? SIM.nuevo : null;
    const opts = (v) => Array.from({ length: 20 }, (_, i) => (i + 1) / 2).map((n) => `<option value="${n}" ${n === v ? "selected" : ""}>${fracTxt(n)} ${n > 1 ? "sacos" : "saco"}</option>`).join("");
    if (simple) return `<div class="sim-ed f2-mezcla">
      <div class="f2-mez-cab"><b>Tu mezcla por ha</b><span class="pill ${mod ? (filas.length ? "ambar" : "claro-ambar") : "verde"}">${mod ? (filas.length ? "Mi mezcla" : "Sin fertilizantes") : "Sugerida"}</span><button class="btn chico f2-sug" id="simReset" ${mod ? "" : "disabled"}>Sugerir mezcla</button></div>
      ${filas.map((f, i) => `<div class="f2-fila"><div class="sim-prod"><input data-sp="${i}" value="${h(f.nombre || "")}" placeholder="Escribe el fertilizante" autocomplete="off" aria-label="Fertilizante">${f.ref && prodFert(f.ref) ? `<span class="mini">${h(prodFert(f.ref).concentracion || "")}${precioSacoDe(prodFert(f.ref)) !== null ? " · " + dinero(precioSacoDe(prodFert(f.ref))) + " saco" : ""}</span>` : f.nombre ? `<span class="mini" style="color:#b26a00">⚠ Elígelo de la lista para que sume</span>` : ""}<div class="asis-sug" data-ss="${i}" hidden></div></div>
        <div class="f2-paso"><button type="button" data-sqm="${i}" aria-label="Medio saco menos" ${f.sacos <= 0.5 ? "disabled" : ""}>−</button><b>${fracTxt(f.sacos)} ${f.sacos > 1 ? "sacos" : "saco"}</b><button type="button" class="mas" data-sqp="${i}" aria-label="Medio saco más" ${f.sacos >= 10 ? "disabled" : ""}>+</button></div>
        <button class="sim-x" data-sx="${i}" aria-label="Quitar ${h(f.nombre || "fertilizante")}">✕</button></div>`).join("")}
      ${mod && !filas.length ? `<span class="mini">Agrega fertilizantes o toca «Sugerir mezcla».</span>` : ""}
      <div class="grid2"><button class="btn sec chico f2-add" id="simAdd">+ Agregar</button>${(() => { const listos = filas.filter((f) => f.ref && prodFert(f.ref)).length, R = requiereEtapa(et, c);
        return `<button class="btn sec chico" id="simComp" ${listos && R ? "" : "disabled"}>Completar</button>`; })()}</div>
      ${nv ? `<div class="card sim-nuevo"><b>Nuevo fertilizante de otra marca</b><span class="mini">Se guarda en la base para que tú y otros técnicos lo encuentren después.</span>
        <label class="campo">Nombre comercial<input id="nvNom" value="${h(nv.nombre)}" maxlength="80"></label>
        <span class="mini">Fórmula (%)</span><div class="grid3"><label class="campo">N<input id="nvN" inputmode="decimal"></label><label class="campo">P₂O₅<input id="nvP" inputmode="decimal"></label><label class="campo">K₂O<input id="nvK" inputmode="decimal"></label></div>
        <div class="grid2"><label class="campo">Otros nutrientes<input id="nvOt" placeholder="Ej. 2 MgO + 8 S" maxlength="80"></label><label class="campo">Empresa<input id="nvEm" placeholder="Ej. Yara" maxlength="60"></label></div>
        <div class="grid2"><label class="campo">Saco de (kg)<input id="nvKg" inputmode="decimal" value="50"></label><label class="campo">Precio del saco $<input id="nvPr" inputmode="decimal" placeholder="Opcional"></label></div>
        <label class="campo">Sacos por ha en la mezcla<select id="nvSac">${opts(((filas[nv.i] || {}).sacos) || 0.5)}</select></label>
        <span class="error" id="nvErr"></span>
        <div class="grid2"><button class="btn sec" id="nvNo">Cancelar</button><button class="btn" id="nvSi">Guardar y usar</button></div></div>` : ""}
    </div>`;
    return `<div class="card sim-ed">
      <div class="fila"><span class="mini">${h(et.nombre)} · mezcla por ha</span><span class="pill ${mod ? (filas.length ? "ambar" : "claro-ambar") : "verde"}">${mod ? (filas.length ? "Mi mezcla" : "Sin fertilizantes") : "Sugerida por la app"}</span></div>
      ${mod && !filas.length ? `<span class="mini">Agrega fertilizantes y mira abajo si cumples la regla de la etapa, o toca «Sugerir mezcla».</span>` : ""}
      ${filas.map((f, i) => `<div class="sim-fila"><div class="sim-prod"><input data-sp="${i}" value="${h(f.nombre || "")}" placeholder="Escribe el fertilizante" autocomplete="off">${f.ref && String(f.ref).startsWith("f:") ? `<span class="mini">Otra marca · ${h((prodFert(f.ref) || {}).concentracion || "")}</span>` : ""}${f.nombre && !(f.ref && prodFert(f.ref)) ? `<span class="mini" style="color:#b26a00">⚠ No suma todavía: elígelo de la lista o agrégalo como otra marca con su fórmula.</span>` : ""}<div class="asis-sug" data-ss="${i}" hidden></div></div>
        <select data-sq="${i}" aria-label="Sacos por hectárea">${opts(f.sacos)}</select><button class="sim-x" data-sx="${i}" aria-label="Quitar">✕</button></div>`).join("")}
      <div class="grid2"><button class="btn sec chico" id="simAdd">+ Agregar fertilizante</button><button class="btn sec chico" id="simReset" ${mod ? "" : "disabled"}>✨ Sugerir mezcla</button></div>
      ${(() => { const listos = filas.filter((f) => f.ref && prodFert(f.ref)).length, R = requiereEtapa(et, c);
        return `<button class="btn chico" id="simComp" ${listos && R ? "" : "disabled"}>🧩 Completar mezcla</button>
        <span class="mini">${R ? (listos ? "Mantiene los fertilizantes que pusiste (puede cambiar sus sacos) y agrega hasta 3 más (Ecuaquímica y otras marcas) para cumplir el requerimiento con las reglas de la etapa, el tope de costo y al menos 1 saco de Soli." : "Pon uno o más fertilizantes con sus sacos y toca «Completar mezcla»: la app agrega lo que falta.") : "Esta etapa no tiene requerimiento por aplicación: usa «Sugerir mezcla»."}</span>`; })()}
      ${nv ? `<div class="card sim-nuevo"><b>Nuevo fertilizante de otra marca</b><span class="mini">Se guarda en la base para que tú y otros técnicos lo encuentren después.</span>
        <label class="campo">Nombre comercial<input id="nvNom" value="${h(nv.nombre)}" maxlength="80"></label>
        <span class="mini">Fórmula (%)</span><div class="grid3"><label class="campo">N<input id="nvN" inputmode="decimal"></label><label class="campo">P₂O₅<input id="nvP" inputmode="decimal"></label><label class="campo">K₂O<input id="nvK" inputmode="decimal"></label></div>
        <div class="grid2"><label class="campo">Otros nutrientes<input id="nvOt" placeholder="Ej. 2 MgO + 8 S" maxlength="80"></label><label class="campo">Empresa<input id="nvEm" placeholder="Ej. Yara" maxlength="60"></label></div>
        <div class="grid2"><label class="campo">Saco de (kg)<input id="nvKg" inputmode="decimal" value="50"></label><label class="campo">Precio del saco $<input id="nvPr" inputmode="decimal" placeholder="Opcional"></label></div>
        <label class="campo">Sacos por ha en la mezcla<select id="nvSac">${opts(((filas[nv.i] || {}).sacos) || 0.5)}</select></label>
        <span class="error" id="nvErr"></span>
        <div class="grid2"><button class="btn sec" id="nvNo">Cancelar</button><button class="btn" id="nvSi">Guardar y usar</button></div></div>` : ""}
      <span class="mini">Es una simulación: no se guarda. Al recargar la app la calculadora vuelve a empezar sin fertilizantes.</span>
    </div>`;
  }
  // «Completar mezcla»: los fertilizantes del técnico quedan fijos y la app agrega hasta 3 para lo que falta
  function completarSim(et, c, rv) {
    const filas = editarSim(et), R = requiereEtapa(et, c), regla = L.reglaDeEtapa(et.nombre, et.cultivo_id);
    if (!R || !regla) { toast("Esta etapa no tiene requerimiento por aplicación."); return rv(); }
    const cat = I.c, deFila = (f) => { const p = prodFert(f.ref); if (!p) return null; const kg = f.sacos * L.kgSacoDe(p);
      return { id: p.id, npk: L.npkDe(p) || null, s: L.azufreDe(p), soli: /^soli /i.test(p.nombre || ""), precioKg: precioKgFert(p), kg, fijo: esMgP(p) }; };
    // etapa crítica: ½ saco de sulfato de magnesio, como en la sugerida (si el técnico no lo puso)
    const kies = L.etapaCritica(regla) ? (cat.productos || []).find((p) => p.activo !== false && /sulfato de magnesio/i.test(p.nombre)) : null;
    let mgNuevo = false;
    if (kies && !filas.some((f) => f.ref && esMgP(prodFert(f.ref)))) { filas.push({ ref: kies.id, nombre: kies.nombre, sacos: Math.max(0.5, Math.round(L.mgKg() / L.kgSacoDe(kies) * 2) / 2) }); mgNuevo = true; }
    const fijos = filas.filter((f) => f.ref && prodFert(f.ref)).map(deFila).filter(Boolean);
    const pool = candidatosCosto(cat).filter((x) => !esMgP(prodFert(x.id)));
    const r = L.completarMezcla(regla, R, fijos, pool, { tol: L.tolKg() || 15, margen: L.costoMargen(), tope: L.costoTope(), kgMax: 600, maxAgregar: 3 });
    if (!r) { toast("No se pudo completar la mezcla."); return rv(); }
    // los fertilizantes del técnico se quedan, con los sacos que calculó la app (de ½ en ½, mínimo ½)
    let cambiados = 0;
    (r.ajustes || []).forEach((it) => { const f = filas.find((x) => x.ref && String(x.ref) === String(it.id)); if (!f) return; const p = prodFert(f.ref);
      const sac = Math.max(0.5, Math.round(it.kgHa / L.kgSacoDe(p) * 2) / 2); if (Math.abs(sac - f.sacos) > 1e-9) { f.sacos = sac; cambiados++; } });
    r.agregados.forEach((it) => { const p = prodFert(it.id); if (!p) return; filas.push({ ref: p.id, nombre: p.nombre, sacos: Math.max(0.5, Math.round(it.kgHa / L.kgSacoDe(p) * 2) / 2) }); });
    const NOM = { n: "N", p: "P₂O₅", k: "K₂O", s: "S" }, n = r.agregados.length + (mgNuevo ? 1 : 0);
    const aviso = r.fuera.length ? ` Aún queda fuera de ± ${L.fmt(L.tolKg() || 15)} kg: ${r.fuera.map((x) => NOM[x.e] + (x.d > 0 ? " sobra " : " falta ") + L.fmt(Math.abs(x.d), 1)).join(", ")}.` : "";
    const reglas = r.nkFuera ? " La mezcla no logra cumplir todas las reglas de la etapa (N:K o elemento)." : "";
    const hecho = [n ? (n === 1 ? "se agregó 1 fertilizante" : "se agregaron " + n + " fertilizantes") : "", cambiados ? (cambiados === 1 ? "se ajustaron los sacos de 1 de tus fertilizantes" : "se ajustaron los sacos de " + cambiados + " de tus fertilizantes") : ""].filter(Boolean).join(" y ");
    toast(hecho ? hecho.charAt(0).toUpperCase() + hecho.slice(1) + " para completar la mezcla." + aviso + reglas : r.fuera.length || r.nkFuera ? `Con los fertilizantes disponibles no se logró mejorar tu mezcla.${aviso}${reglas}` : "Tu mezcla ya cumple el requerimiento y las reglas: no hace falta cambiar nada.");
    rv();
  }
  const editarSim = (et) => { if (!SIM.mezcla[et.id]) SIM.mezcla[et.id] = filasSim(et.id).map((f) => Object.assign({}, f)); return SIM.mezcla[et.id]; };
  function conectarSim(et, c, rv) {
    const box = $(".sim-ed"); if (!box) return;
    const editar = () => { if (!SIM.mezcla[et.id]) SIM.mezcla[et.id] = filasSim(et.id).map((f) => Object.assign({}, f)); return SIM.mezcla[et.id]; };
    $$("[data-sq]", box).forEach((el) => el.addEventListener("change", () => { editar()[el.dataset.sq].sacos = Number(el.value); rv(); }));
    $$("[data-sqm],[data-sqp]", box).forEach((el) => el.addEventListener("click", () => { const i = Number(el.dataset.sqm !== undefined ? el.dataset.sqm : el.dataset.sqp), f = editar()[i]; if (!f) return;
      f.sacos = Math.min(10, Math.max(0.5, (Number(f.sacos) || 0.5) + (el.dataset.sqm !== undefined ? -0.5 : 0.5))); rv(); }));
    $$("[data-sx]", box).forEach((el) => el.addEventListener("click", () => { editar().splice(Number(el.dataset.sx), 1); rv(); }));
    $("#simAdd", box).addEventListener("click", () => { editar().push({ ref: null, nombre: "", sacos: 1 }); rv(); const ins = $$("[data-sp]"); if (ins.length) ins[ins.length - 1].focus(); });
    $("#simReset", box).addEventListener("click", () => { delete SIM.mezcla[et.id]; SIM.nuevo = null; rv(); });
    const bc = $("#simComp", box); if (bc) bc.addEventListener("click", () => { bc.disabled = true; bc.textContent = "Calculando…"; setTimeout(() => completarSim(et, c, rv), 30); });
    $$("[data-sp]", box).forEach((el) => {
      const i = Number(el.dataset.sp), sug = $(`[data-ss="${i}"]`, box);
      const pintarSug = () => { const t = el.value.trim(); if (!t) { sug.hidden = true; return; }
        const tf = L.fonetica(t), lista = edaficosTodos().filter((p) => L.fonetica(p.nombre).includes(tf) || L.fonetica(p.concentracion || "").includes(tf)).slice(0, 6);
        const exacto = lista.some((p) => normF(p.nombre) === normF(t));
        sug.innerHTML = lista.map((p) => `<button type="button" data-pk="${h(p.id)}"><b>${h(p.nombre)}</b><span>${h(p.concentracion || "")}${p.otra_marca ? " · otra marca" : ""}</span></button>`).join("")
          + (lista.length ? "" : `<div class="mini" style="padding:6px 10px">No está en la base</div>`)
          + (!exacto && t.length >= 3 ? `<button type="button" data-nuevo="1"><b>+ Agregar «${h(t)}» como otra marca</b><span>Con su nombre y fórmula</span></button>` : "");
        sug.hidden = false;
        // elegir con «click»: en Android el toque llega como click (mousedown llega tarde o no llega si el dedo se mueve un poco)
        $$("[data-pk]", sug).forEach((b) => b.addEventListener("click", () => { eligiendo = false; const p = prodFert(b.dataset.pk) || edaficosTodos().find((x) => String(x.id) === b.dataset.pk); if (!p) return;
          const f = editar()[i]; f.ref = p.id; f.nombre = p.nombre; rv(); }));
        const nb = $("[data-nuevo]", sug); if (nb) nb.addEventListener("click", () => { eligiendo = false; editar(); SIM.nuevo = { eid: et.id, i, nombre: t }; rv(); });
      };
      // mientras el dedo está sobre la lista, el campo no cierra la lista ni redibuja (si no, la sugerencia desaparece antes del toque)
      let eligiendo = false, tEleg = null;
      const marcarEleg = () => { eligiendo = true; clearTimeout(tEleg); tEleg = setTimeout(() => { eligiendo = false; }, 1500); };
      sug.addEventListener("pointerdown", marcarEleg); sug.addEventListener("touchstart", marcarEleg, { passive: true });
      sug.addEventListener("mousedown", (e) => e.preventDefault()); // en computadora: que el campo no pierda el foco
      el.addEventListener("input", pintarSug); el.addEventListener("focus", pintarSug);
      el.addEventListener("blur", () => setTimeout(() => { if (eligiendo || SIM.nuevo || !el.isConnected) return; sug.hidden = true;
        const t = el.value.trim(), f0 = (SIM.mezcla[et.id] || filasSim(et.id))[i]; if (!f0 || !t || normF(f0.nombre) === normF(t)) return;
        const p = edaficosTodos().find((x) => normF(x.nombre) === normF(t)), f = editar()[i];
        f.nombre = p ? p.nombre : t; f.ref = p ? p.id : null; rv(); }, 300));
    });
    const no = $("#nvNo", box); if (no) no.addEventListener("click", () => { SIM.nuevo = null; rv(); });
    const si = $("#nvSi", box); if (si) si.addEventListener("click", () => {
      const v = (id) => String($(id).value || "").trim(), num = (id) => Number(v(id).replace(",", ".")) || 0, nombre = v("#nvNom");
      if (nombre.length < 2) { $("#nvErr").textContent = "Escribe el nombre comercial."; return; }
      if (!(num("#nvN") + num("#nvP") + num("#nvK") > 0)) { $("#nvErr").textContent = "Escribe la fórmula: al menos uno de N, P₂O₅ o K₂O."; return; }
      const dato = { tipo: "fertilizante", nombre, n: num("#nvN"), p2o5: num("#nvP"), k2o: num("#nvK"), otros_nutrientes: v("#nvOt") || null, empresa: v("#nvEm") || null, kg_saco: num("#nvKg") || 50, precio_saco: v("#nvPr") ? num("#nvPr") : null };
      if (D.reportarProducto) D.reportarProducto(dato); else { D.otros = (D.otros || []).concat([dato]); }
      const id = "f:" + normF(nombre), f = editar()[SIM.nuevo.i]; if (f) { f.ref = id; f.nombre = nombre; f.sacos = Number($("#nvSac").value) || 0.5; }
      SIM.nuevo = null; toast("Guardado en la base como otra marca"); rv();
    });
  }
  function vFert(cid, calc) {
    MODO_CALC = !!calc && esTecnico(); calc = MODO_CALC;
    const c = cultivo(cid || ui.cultivo); if (!c) return vNoEncontrado();
    const etapas = etapasFert(c.id).filter((e) => (I.fert[e.id] || []).length), perfil = D.sesion.perfil;
    const et = etapas.find((e) => String(e.id) === String(ui.etapa[c.id])) || etapas[0] || null;
    ui.calc.ha = ui.calc.ha !== undefined ? ui.calc.ha : perfil.hectareas || "";
    ui.calc.pha = ui.calc.pha !== undefined ? ui.calc.pha : "";
    // calculadora del técnico: cada etapa empieza sin fertilizantes (él arma la mezcla o toca «Sugerir mezcla»)
    if (calc && et && !SIM.inicio[et.id]) { SIM.inicio[et.id] = true; if (!SIM.mezcla[et.id]) SIM.mezcla[et.id] = []; }
    const items = et ? (I.fert[et.id] || []).filter((x) => P(x.producto_id)) : [];
    const ph = parseFloat(String(ui.ph).replace(",", ".")), phAcido = Number(aj("ph_acido", 5.5));
    if (ui.fertTipo === "foliar" && simOn()) ui.fertTipo = "suelo"; // la calculadora del técnico solo trabaja al suelo y enmiendas
    const tipoSel = ui.fertTipo, tec = esTecnico();
    const haN = Number(String(ui.calc.ha || "").replace(",", ".")) || 0, phaN = Number(String(ui.calc.pha || "").replace(",", ".")) || 0;
    // al suelo: la mezcla activa (sugerida por la app o la simulación del técnico)
    const res = et && tipoSel === "suelo" ? resumenSuelo(et, c) : null;
    const visibles = tipoSel === "suelo" && res ? res.lista.map((x) => Object.assign({}, x.item || {}, { producto_id: x.ref, tipo: "suelo", dosis_kg_ha: x.kgHa, dosis_g_planta: null, _p: x.p,
      nota: x.item ? x.item.nota : x.p.otra_marca ? "Otra marca (agregado por un técnico)." : "Agregado por el técnico." })) : items.filter((x) => x.tipo === tipoSel);
    let totalCosto = 0, costoFoliar = 0; const nSuelo = visibles.filter((x) => x.tipo === "suelo").length, gMezcla = res && phaN > 0 ? g10((res.masa + res.mg) * 1000 / phaN) : 0; let kgEnm = 0;
    const filas = visibles.map((x) => {
      const p = x._p || P(x.producto_id);
      if (x.tipo === "foliar") {
        const dosis = x.dosis_tanque !== null && x.dosis_tanque !== undefined ? Number(x.dosis_tanque) : L.dosisDe(p).min;
        const pu = L.precioUnitario(p); if (pu !== null && dosis) costoFoliar += dosis * volL() / TANQUE() * pu;
        return `<div class="card"><div class="fila"><div class="tx" style="display:flex;flex-direction:column;gap:2px"><b>${h(p.nombre)}</b><span class="mini">${h(p.concentracion || p.ingrediente_activo || "")}</span></div><b style="font-size:17px;white-space:nowrap">${h(L.cantidad(dosis * volL() / TANQUE(), p.unidad))}</b></div><span class="mini">por ${h(volTxt())}${x.frecuencia_dias ? " · cada " + h(x.frecuencia_dias) + " días" : ""}${x.nota ? " · " + h(x.nota) : ""}</span></div>`;
      }
      const r = L.calcularFertSuelo(x, p, String(ui.calc.ha).replace(",", "."), String(ui.calc.pha).replace(",", "."));
      // sacos en fracción (¼, ½…) cuando es menos de uno; precio del saco y costo de lo que hay que comprar
      const fs = r.kgTotal !== null ? L.fraccionSacos(r.kgTotal * 1000, p) : null, costo = fs && fs.costo !== null ? fs.costo : r.costo;
      const pres = (p.presentaciones || []).filter((y) => (y.unidad || "g") === "g" && Number(y.cantidad) >= 10000).sort((a, b) => b.cantidad - a.cantidad)[0];
      const precioSaco = pres && pres.precio !== null && pres.precio !== undefined ? Number(pres.precio) : p.pvp !== null && p.pvp !== undefined ? Number(p.pvp) : null;
      const kgSaco = fs ? fs.kgSaco : r.sacoKg || (pres ? pres.cantidad / 1000 : 50);
      if (costo) totalCosto += costo; if (x.tipo === "enmienda" && r.kgTotal) kgEnm += r.kgTotal;
      const omitir = x.tipo === "enmienda" && !isNaN(ph) && ph >= phAcido;
      return `<div class="card" style="${omitir ? "opacity:.6" : ""}">
        <div class="fila" style="align-items:flex-start"><div style="display:flex;flex-direction:column;gap:2px"><b>${h(p.nombre)}</b><span class="mini">${h(p.concentracion || p.ingrediente_activo || "")}</span></div>
        <span class="pill ${x.tipo === "enmienda" ? "gris" : "verde"}">${x.tipo === "enmienda" ? "Enmienda" : "Al suelo"}</span></div>
        <div class="grid3"><div class="dato"><b>${r.kgTotal !== null ? L.fmt(r.kgTotal, r.kgTotal < 10 ? 1 : 0) + " kg" : "—"}</b><span>Requerimiento total / aplicación</span></div>
        <div class="dato"><b>${fs ? h(fs.fraccion) : r.sacos50 !== null ? r.sacos50 : "—"}</b><span>${fs ? (fs.sacos <= 1 ? "Saco" : "Sacos") : "Sacos"} de ${L.fmt(kgSaco)} kg</span></div>
        <div class="dato"><b>${r.gPorPlanta !== null ? L.fmt(r.gPorPlanta, 0) + " g" : "—"}</b><span>Por planta / aplicación</span></div></div>
        ${precioSaco ? `<div class="fila"><span class="mini">Precio: <b>${dinero(precioSaco)}</b> el saco de ${L.fmt(kgSaco)} kg</span></div>` : ""}
        ${precioSaco && r.kgTotal ? `<div class="fila"><span class="mini">Precio aprox. de los ${L.fmt(r.kgTotal, r.kgTotal < 10 ? 1 : 0)} kg requeridos: <b>${dinero(r.kgTotal / kgSaco * precioSaco)}</b></span></div>` : ""}
        ${x.tipo === "suelo" ? `<span class="mini"><b>Observación:</b> ${nSuelo > 1 ? `mezclar con ${nSuelo === 2 ? "el otro fertilizante recomendado" : "los otros " + (nSuelo - 1) + " fertilizantes recomendados"} y aplicar` : "aplicar"} ${gMezcla ? `<b>${L.fmt(gMezcla, 0)} g por planta</b> de la mezcla.` : "los gramos por planta del cuadro resumen (escribe las plantas por ha)."}</span>` : ""}
        ${tec || x.tipo !== "suelo" ? `<span class="mini">${x.dosis_kg_ha ? (L.npkDe(p) ? "Aporta por ha: N " + L.fmt(Number(x.dosis_kg_ha) * L.npkDe(p).n / 100, 1) + " · P₂O₅ " + L.fmt(Number(x.dosis_kg_ha) * L.npkDe(p).p / 100, 1) + " · K₂O " + L.fmt(Number(x.dosis_kg_ha) * L.npkDe(p).k / 100, 1) + " kg (" + L.fmt(Number(x.dosis_kg_ha)) + " kg de producto)" : L.fmt(Number(x.dosis_kg_ha)) + " kg de producto por ha") : ""}${x.tipo === "suelo" ? "" : (x.condicion ? " · " + h(x.condicion) : "") + (x.frecuencia_dias ? " · cada " + h(x.frecuencia_dias) + " días" : "") + (x.nota ? " · " + h(x.nota) : "")}</span>` : ""}
        ${omitir ? `<span class="mini"><b>Tu pH (${h(ui.ph)}) no es ácido:</b> no necesitas esta enmienda.</span>` : ""}
      </div>`;
    }).join("");
    const datosHTML = calc ? (() => { const iE = et ? etapas.findIndex((e) => e.id === et.id) : -1;
          return `<div class="card" style="gap:10px"><div class="grid2">
            <div class="campo busca-prod"><label for="calcCult">Cultivo</label><input id="calcCult" type="search" autocomplete="off" value="${h(c.nombre)}" placeholder="Escribe el cultivo" role="combobox" aria-expanded="false" aria-controls="sugCult"><div id="sugCult" class="sugerencias" role="listbox" hidden></div></div>
            <div class="campo"><label for="calcEt">Etapa fenológica</label><select id="calcEt">${etapas.map((e) => `<option value="${e.id}" ${et && e.id === et.id ? "selected" : ""}>${h(e.nombre)}</option>`).join("")}</select>
              ${etapas.length > 1 ? `<div class="et-flechas"><button type="button" class="icono-btn" data-etp="-1" aria-label="Etapa anterior" ${iE <= 0 ? "disabled" : ""}>‹</button><span class="mini">${iE + 1} de ${etapas.length}</span><button type="button" class="icono-btn" data-etp="1" aria-label="Etapa siguiente" ${iE >= etapas.length - 1 ? "disabled" : ""}>›</button></div>` : ""}</div></div>
            <div class="grid2"><label class="campo">Hectáreas<input id="ha" inputmode="decimal" value="${h(ui.calc.ha)}"></label><label class="campo">Plantas por ha<input id="pha" inputmode="numeric" value="${h(ui.calc.pha)}" placeholder="Ej. 1600"></label></div></div>`; })() : "";
    const reqHTML = (calc ? tipoSel === "suelo" : tipoSel !== "foliar") ? `<div class="card"><b class="tit-calc">${ic.calc || ""}${calc ? "Análisis de suelo y requerimiento" : "Calcular cantidad de fertilizante a aplicar"}</b>
          ${calc ? "" : `<div class="grid2"><label class="campo">Hectáreas<input id="ha" inputmode="decimal" value="${h(ui.calc.ha)}"></label><label class="campo">Plantas por ha<input id="pha" inputmode="numeric" value="${h(ui.calc.pha)}" placeholder="Ej. 1600"></label></div>`}
          ${calc && tipoSel === "suelo" && tieneReq(c) ? (() => { const RQ = reqCultivo(c), per = c.req_periodo === "ciclo" ? "ciclo" : "año", nv = sueloNivel(c.id), SG = reqNivel(c, nv, phaUI());
            const conS = !!(SG.s || RQ.s || ["bajo", "medio", "alto"].some((x) => numN(c["req_" + x + "_s"])));
            return `<span class="mini">Análisis de suelo</span>
              <div class="seg" role="group" aria-label="Nivel del suelo">${NIVELES.map(([k, t]) => `<button data-ns="${k}" class="${nv === k ? "sel" : ""}">${t}</button>`).join("")}</div>
              <span class="mini">Requerimiento kg/ha/${per}</span><div class="grid3" style="grid-template-columns:repeat(${conS ? 4 : 3},1fr)">${[["n", "N"], ["p", "P₂O₅"], ["k", "K₂O"]].concat(conS ? [["s", "S"]] : []).map(([k, t]) => `<label class="campo">${t}<input data-rq="${k}" inputmode="decimal" value="${h(L.fmt(RQ[k] || 0))}"></label>`).join("")}</div>
              <span class="mini">Sugerido suelo ${nv}: N ${L.fmt(SG.n)} · P₂O₅ ${L.fmt(SG.p)} · K₂O ${L.fmt(SG.k)}${conS ? " · S " + L.fmt(SG.s) : ""}${porPlanta(c) ? " (" + ["n", "p2o5", "k2o", "s"].map((e) => L.fmt(numN(c["req_" + nv + "_" + e]) || 0)).join(" / ") + " g por planta × " + L.fmt(phaDe(c, phaUI())) + " pl/ha)" : ""}${SIM.req[c.id] ? ` · <button class="enlace" id="rqReset">Usar el sugerido</button>` : ""}</span>
              ${(() => { const modo = modoDe(c.id), hayLit = etapasFert(c.id).some(tieneLit), mes = per === "ciclo" ? Number(c.ciclo_meses) || 0 : 12;
                const ets = etapasFert(c.id).filter((e) => appsEtapa(e, "asesor") > 0 || appsEtapa(e, "lit") > 0 || (SIM.apps[c.id] || {})[e.id] !== undefined); if (!ets.length) return "";
                const tot = ets.reduce((s0, e) => s0 + appsDe(e), 0), sug = ets.reduce((s0, e) => s0 + appsEtapa(e, modo), 0);
                const suma = ets.reduce((a0, e) => { const pc = pctEtapa(e, modo); a0.n += pc.n; a0.p += pc.p; a0.k += pc.k; return a0; }, { n: 0, p: 0, k: 0 });
                const fuente = modo === "lit" ? (ets.map((e) => e.fuente_lit).find(Boolean) || "") : "Criterio agronómico del asesor";
                return `<details class="rep-det" ${ui.repAbierto ? "open" : ""}><summary>Reparto del requerimiento ${per === "ciclo" ? "del ciclo" : "anual"} y fertilizaciones por etapa al ${per}</summary>
                  <div class="seg" role="group" aria-label="Reparto"><button data-rep="asesor" class="${modo === "asesor" ? "sel" : ""}">Asesor</button><button data-rep="lit" class="${modo === "lit" ? "sel" : ""}" ${hayLit ? "" : "disabled"}>Literatura</button></div>
                  ${hayLit ? "" : `<span class="mini">Literatura: sin curva publicada por etapa para ${h(c.nombre.toLowerCase())}.</span>`}
                  <table class="tabla-rep"><tr><th>Etapa</th><th>Fert. / ${per}</th><th>% N</th><th>% P₂O₅</th><th>% K₂O</th></tr>
                  ${ets.map((e) => { const v = appsDe(e), pc = pctEtapa(e, modo), cambio = v !== appsEtapa(e, modo);
                    return `<tr class="${cambio ? "cambio" : ""} ${et && e.id === et.id ? "actual" : ""}"><td>${h(e.nombre)}</td><td><select data-ap="${e.id}" aria-label="Fertilizaciones al ${per} en ${h(e.nombre)}">${Array.from({ length: 13 }, (_, i) => `<option ${i === v ? "selected" : ""}>${i}</option>`).join("")}</select></td><td>${L.fmt(pc.n)}</td><td>${L.fmt(pc.p)}</td><td>${L.fmt(pc.k)}</td></tr>`; }).join("")}
                  <tr class="total"><td><b>Total</b></td><td><b>${tot}</b></td><td>${L.fmt(suma.n)}</td><td>${L.fmt(suma.p)}</td><td>${L.fmt(suma.k)}</td></tr></table>
                  <span class="mini">${tot} ${tot === 1 ? "fertilización" : "fertilizaciones"} al suelo por ${per}${tot ? " (" + cadaCuanto(mes, tot) + ")" : ""} · Sugerido: ${sug}${SIM.apps[c.id] ? ` · <button class="enlace" id="apReset">Usar el sugerido</button>` : ""}. ${h(fuente)}. Cada etapa mantiene su parte del requerimiento: con más fertilizaciones, cada una lleva menos.</span></details>`; })()}`; })() : ""}
        </div>` : tipoSel === "foliar" ? segVol() : "";
    // calculadora del técnico, al suelo: una pantalla con resumen fijo (datos en un panel que se abre con los botones de arriba)
    if (calc && tipoSel === "suelo" && et && res) {
      const iE = etapas.findIndex((e) => e.id === et.id), nv = sueloNivel(c.id), nvTxt = (NIVELES.find(([k]) => k === nv) || [nv, nv])[1];
      const chip = (t) => `<button type="button" class="f2-chip" data-f2datos aria-label="${h(t)}: cambiar">${h(t)} ✎</button>`;
      pintar(`<header class="f2-cab"><div class="f2-fila1"><a class="f2-volver" href="#/" aria-label="Volver">${ic.atras || "‹"}</a><h1>Mezcla de fertilizantes</h1></div>
          <div class="f2-etapa"><button type="button" data-etp="-1" aria-label="Etapa anterior" ${iE <= 0 ? "disabled" : ""}>‹</button>
            <div><b>${h(c.nombre)} · ${h(et.nombre)}</b><small>Etapa ${iE + 1} de ${etapas.length}</small></div>
            <button type="button" data-etp="1" aria-label="Etapa siguiente" ${iE >= etapas.length - 1 ? "disabled" : ""}>›</button></div>
          <div class="f2-chips">${chip(haN > 0 ? L.fmt(haN) + " ha" : "Hectáreas")}${chip(phaN > 0 ? L.fmt(phaN) + " pl/ha" : "Plantas por ha")}${tieneReq(c) ? chip("Suelo " + String(nvTxt).toLowerCase()) : ""}${(() => { const n = appsDe(et) || (requiereEtapa(et, c) ? 1 : 0) || appsAparte(et), per = c.req_periodo === "ciclo" ? "ciclo" : "año";
            return n ? chip(n + " aplic./etapa/" + per) : ""; })()}</div></header>
        <main class="cont f2-cont">
          <details class="f2-datos" id="f2datos" ${ui.f2datos ? "open" : ""}><summary>Cultivo, hectáreas, suelo y requerimiento</summary>${datosHTML}${reqHTML}${cajaCultivo(c.id)}${cajaReqAplic(et, c)}</details>
          <div class="seg" role="group" aria-label="Tipo de fertilización">${[["suelo", "Al suelo"], ["enmienda", "Enmiendas"]].map(([k, t]) => `<button data-ft="${k}" class="${tipoSel === k ? "sel" : ""}">${t} (${items.filter((x) => x.tipo === k).length})</button>`).join("")}</div>
          <div class="f2-fijo">${resumenFijo(res, haN, phaN)}</div>
          ${reglasOp2(res)}
          ${editorSim(et, c, true)}
          <div class="f2-plegables">
            ${res.lista.length ? `<details><summary>Aporte de cada fertilizante y diferencia</summary>${cajaEtapa(res, haN, phaN, c.id, true)}${cajaAporteFert(res, haN)}</details>` : ""}
            ${res.lista.length ? `<details><summary>Lista de compra y costos</summary>${cajaCostoSuelo(res, haN)}</details>` : ""}
          </div>
          <div class="f2-acciones"><button class="btn" id="aMez" ${visibles.length ? "" : "disabled"}>${esTecnico() ? "Enviar a la receta" : "Agregar a mi mezcla"}</button>
            <button class="btn sec f2-ico" id="reg" aria-label="Registrar fertilización" title="Registrar fertilización">${ic.editar}</button>
            ${I.req[et.id] && res.lista.length ? `<button class="btn sec f2-ico" id="pdfMezcla" aria-label="Descargar PDF de la mezcla" title="Descargar PDF">${ic.descarga}</button>` : ""}</div>
          <a class="btn sec" href="#/fertilizacion/${h(c.id)}">Ver plan de fertilización del cultivo</a>
        </main>`, "calcular");
    } else if (op2Ag() && !calc && tipoSel === "suelo" && et && res && res.lista.length) {
      pintar(`${barra("Plan de fertilización", c.nombre + " · " + et.nombre, "#/cultivo/" + c.id)}
      <main class="cont">
        <div class="chips" role="group" aria-label="Etapa">${etapas.map((e) => `<button class="chip ${e.id === et.id ? "sel" : ""}" data-e="${e.id}">${h(e.nombre)}</button>`).join("")}</div>
        <div class="seg" role="group" aria-label="Tipo de fertilización">${[["suelo", "Al suelo"], ["foliar", "Foliar"], ["enmienda", "Enmiendas"]].filter(([k]) => !(k === "foliar" && simOn())).map(([k, t]) => `<button data-ft="${k}" class="${tipoSel === k ? "sel" : ""}">${t} (${items.filter((x) => x.tipo === k).length})</button>`).join("")}</div>
        ${reqHTML}
        <section class="op2-costos" style="padding:14px;text-align:center">${gMezcla ? `<span style="font-size:15px">Pon en cada planta</span><b style="display:block;font-size:40px;color:var(--verde)">${L.fmt(gMezcla, 0)} g</b><span style="font-size:15px">de la mezcla, en esta aplicación</span>` : `<b style="font-size:16px">Escribe las plantas por ha para saber cuánto poner en cada planta.</b>`}</section>
        <b style="font-size:17px">Qué comprar y cuánto cuesta</b>
        ${cajaCostoSuelo(res, haN)}
        <div class="acciones"><button class="btn" id="reg">Anotar fertilización</button><button class="btn sec" id="aMez">Agregar a mi mezcla</button></div>
        <details class="card"><summary>Ver detalle técnico</summary>
          ${propositoDe(c.id, et.nombre) ? `<div class="aviso verde prop-mezcla"><span class="pill verde">¿QUÉ BUSCAMOS EN LA MEZCLA?</span><div>${h(propositoDe(c.id, et.nombre))}</div></div>` : ""}
          ${cajaCultivo(c.id)}${cajaEtapa(res, haN, phaN, c.id)}${filas}</details>
        ${I.req[et.id] ? `<button class="btn sec" id="pdfMezcla">${ic.descarga}Descargar PDF de la mezcla</button>` : ""}
        <details class="card"><summary>¿Tienes análisis de suelo?</summary>
          <span class="mini">Para ajustar las dosis con el análisis completo envíaselo a tu asesor.</span>
          <a class="btn wa chico" target="_blank" rel="noopener" href="${h(waLink("Hola, le envío el análisis de suelo de mi finca de " + c.nombre + " para ajustar la fertilización."))}">${ic.wa}Enviar análisis al asesor</a>
        </details>
      </main>`, "inicio");
    } else
    pintar(`${calc ? barra("Mezclas de fertilizantes", c.nombre + (et ? " · " + et.nombre : ""), "#/") : barra("Plan de fertilización", c.nombre + (et ? " · " + et.nombre : ""), "#/cultivo/" + c.id)}
      <main class="cont">
        ${calc ? segCalc("fert") + datosHTML : ""}
        ${!calc && esTecnico() ? `<a class="btn sec" href="#/calcfert/${h(c.id)}">Calcular mi mezcla de fertilizantes</a>` : ""}
        <div class="chips" role="group" aria-label="Etapa" ${calc ? "hidden" : ""}>${etapas.map((e) => `<button class="chip ${et && e.id === et.id ? "sel" : ""}" data-e="${e.id}">${h(e.nombre)}</button>`).join("")}</div>
        <div class="seg" role="group" aria-label="Tipo de fertilización">${[["suelo", "Al suelo"], ["foliar", "Foliar"], ["enmienda", "Enmiendas"]].filter(([k]) => !(k === "foliar" && simOn())).map(([k, t]) => `<button data-ft="${k}" class="${tipoSel === k ? "sel" : ""}">${t} (${items.filter((x) => x.tipo === k).length})</button>`).join("")}</div>
        ${tipoSel === "suelo" && !calc && et && propositoDe(c.id, et.nombre) ? `<div class="aviso verde prop-mezcla"><span class="pill verde">¿QUÉ BUSCAMOS EN LA MEZCLA?</span><div>${h(propositoDe(c.id, et.nombre))}</div></div>` : ""}
        ${tipoSel === "suelo" && !calc ? cajaCultivo(c.id) + (esTecnico() ? cajaReqAplic(et, c) : "") : ""}
        ${reqHTML}
        ${tipoSel === "suelo" && calc ? cajaCultivo(c.id) + cajaReqAplic(et, c) : ""}
        ${op2Tec() && calc && tipoSel === "suelo" && et ? barrasOp2(res) : ""}
        ${calc && tipoSel === "suelo" && et ? editorSim(et, c) : ""}
        ${tipoSel === "suelo" && res ? cajaEtapa(res, haN, phaN, c.id) : ""}
        ${tipoSel === "enmienda" ? `<div class="card">
          <label class="campo">pH del suelo<input id="ph" inputmode="decimal" value="${h(ui.ph)}" placeholder="Ej. 5,2"></label>
          ${!isNaN(ph) ? `<div class="aviso ${ph < phAcido ? "ambar" : "verde"}">${ic.alerta}<div>${ph < phAcido ? `Suelo <b>ácido</b> (pH ${h(ui.ph)}): aplica primero la enmienda (${h(items.filter((x) => x.tipo === "enmienda").map((x) => P(x.producto_id).nombre).join(", ") || "cal o dolomita")}) de 21 a 30 días antes o después de fertilizar.` : `pH ${h(ui.ph)}: no necesitas encalar.`}</div></div>` : ""}
        </div>` : ""}
        ${tec && tipoSel === "suelo" && res ? cajaAporteFert(res, haN) : filas || `<div class="vacio">No hay productos de este tipo para la etapa ${et ? h(et.nombre) : ""}.</div>`}
        ${tipoSel === "suelo" && res ? cajaCostoSuelo(res, haN) : tipoSel === "enmienda" && totalCosto > 0 ? `<div class="costo-total"><span>Costo total aprox. de las enmiendas · ${haN > 0 ? L.fmt(haN) + " ha" : "1 ha"}${kgEnm ? " (" + sacosTxt(kgEnm) + ")" : ""}</span><b>${dinero(totalCosto)}</b></div>` : tipoSel === "foliar" && costoFoliar > 0 ? `<div class="costo-total"><span>Costo aprox. de los foliares por ${h(volTxt())}</span><b>${dinero(costoFoliar)}</b></div>` : ""}
        <div class="acciones"><button class="btn" id="reg">Registrar fertilización</button>
        ${visibles.length ? `<button class="btn sec" id="aMez">${esTecnico() ? "Enviar a la receta" : "Agregar a mi mezcla"}</button>` : ""}</div>
        <details class="card"><summary>¿Tienes análisis de suelo?</summary>
          <span class="mini">Para ajustar las dosis con el análisis completo (pH, materia orgánica, N, P, K, Ca, Mg) envíaselo a tu asesor.</span>
          <a class="btn wa chico" target="_blank" rel="noopener" href="${h(waLink("Hola, le envío el análisis de suelo de mi finca de " + c.nombre + " para ajustar la fertilización."))}">${ic.wa}Enviar análisis al asesor</a>
        </details>
        ${et && I.req[et.id] && resumenSuelo(et, c).lista.length ? `<button class="btn sec" id="pdfMezcla">${ic.descarga}Descargar PDF de la mezcla de fertilización</button>` : ""}
      </main>`, calc ? "calcular" : "inicio");
    $$("[data-e]").forEach((b) => b.addEventListener("click", () => { ui.etapa[c.id] = b.dataset.e; guardarUI(); vFert(c.id, calc); }));
    // PDF de la mezcla al suelo de la etapa abierta (la sugerida o la que armó el técnico): fertilizantes, aporte, sacos, g por planta y costo
    const bm = $("#pdfMezcla"); if (bm) bm.addEventListener("click", () => {
      const q = resumenSuelo(et, c), haP = haN > 0 ? haN : 1, rq = q.requiere, a = q.aporte, f1 = (v) => L.fmt(v, 1), n = appsDe(et);
      const cant = (kg, p) => { const kgS = L.kgSacoDe(p), sac = kg / kgS; return sacosN(sac, kgS) + (sac < 1 ? " (" + L.fmt(kg, 1) + " kg)" : ""); };
      let costo = 0, sinPrecio = false;
      const lista = q.lista.map((x) => { const np = x.npk || { n: 0, p: 0, k: 0 }, pr = precioSacoDe(x.p), kgS = L.kgSacoDe(x.p);
        if (pr !== null) costo += x.kgHa * haP / kgS * pr; else sinPrecio = true;
        return { nombre: x.p.nombre, ia: (x.p.concentracion || "") + ` · aporta N ${f1(x.kgHa * np.n / 100)} · P2O5 ${f1(x.kgHa * np.p / 100)} · K2O ${f1(x.kgHa * np.k / 100)} · S ${f1(x.kgHa * L.azufreDe(x.p) / 100)} kg/ha`,
          dosis: L.fmt(x.kgHa) + " kg/ha", via: "Al suelo", total: cant(x.kgHa * haP, x.p) }; });
      const kgTot = (q.masa + q.mg) * haP, g = phaN > 0 ? g10((q.masa + q.mg) * 1000 / phaN) : 0;
      const recuadro = [rq ? `Requerimiento por aplicación: N ${f1(rq.n)} · P2O5 ${f1(rq.p)} · K2O ${f1(rq.k)}${rq.s ? " · S " + f1(rq.s) : ""} kg/ha` : "",
        `Aporte de la mezcla: N ${f1(a.n)} · P2O5 ${f1(a.p)} · K2O ${f1(a.k)} · S ${f1(a.s)} kg/ha`,
        `Total por aplicación: ${kgTot / 50 > 1 ? sacosN(kgTot / 50) + " de mezcla" : sacosN(kgTot / 50) + " (" + L.fmt(kgTot, 1) + " kg) de mezcla"} (${L.fmt(haP)} ha)`,
        g ? `${q.lista.length > 1 ? "Mezclar los fertilizantes recomendados y aplicar" : "Aplicar"} ${g} g por planta` : "Escriba las plantas por ha en la app para saber los gramos por planta",
        !sinPrecio && costo ? `Costo aprox. de la mezcla: ${dinero(costo)} · promedio por saco de 50 kg: ${dinero(costo / (kgTot / 50))}` : ""].filter(Boolean);
      const sec = { titulo: et.nombre + (n ? ` · ${n} ${n === 1 ? "fertilización" : "fertilizaciones"} al suelo` : ""), colDosis: "Dosis por aplicación", colTotal: "Total a comprar", lista, recuadro,
        notas: [propositoDe(c.id, et.nombre) ? "Qué buscamos: " + propositoDe(c.id, et.nombre) : "", q.regla ? "Regla de la etapa: " + q.regla.texto + "." : ""].filter(Boolean) };
      const d = datosPlanPDF("Mezcla de fertilización", c, [L.fmt(haP) + " ha", phaN ? L.fmt(phaN) + " plantas/ha" : "", "Suelo " + sueloNivel(c.id)].filter(Boolean).join(" · "), [sec],
        ["Dosis calculadas para análisis de suelo " + sueloNivel(c.id) + ". Ajuste con su análisis de suelo y su asesor.", "Aplique al suelo húmedo, en corona alrededor de la planta, y no junte la cal con los fertilizantes: deje de 21 a 30 días entre encalado y fertilización."]);
      bajarPlanPDF(d, "Mezcla_fertilizacion_" + c.nombre + "_" + et.nombre); });
    const bn = $("#pdfNutri"); if (bn) bn.addEventListener("click", () => {
      const haP = haN > 0 ? haN : 1, R = tieneReq(c) ? reqCultivo(c) : null, per = c.req_periodo === "ciclo" ? "ciclo" : "año";
      const secs = etapas.map((e) => {
        const q = I.req[e.id] ? resumenSuelo(e, c) : null, n = appsDe(e), rq = q && q.requiere;
        const suelo = q ? q.lista.map((x) => ({ nombre: x.p.nombre, ia: x.p.concentracion || "", dosis: L.fmt(x.kgHa) + " kg/ha/aplicación", via: "Al suelo", total: sacosTxt(x.kgHa * haP) + " (" + L.fmt(haP) + " ha)" })) : [];
        const otros = (I.fert[e.id] || []).filter((x) => x.tipo !== "suelo" && P(x.producto_id)).map((x) => { const p = P(x.producto_id), fol = x.tipo === "foliar";
          return { nombre: p.nombre, ia: p.concentracion || p.ingrediente_activo || "", dosis: fol ? L.cantidad(Number(x.dosis_tanque !== null && x.dosis_tanque !== undefined ? x.dosis_tanque : L.dosisDe(p).min) * volL() / TANQUE(), p.unidad) + " por " + volTxt() : x.dosis_kg_ha ? L.fmt(Number(x.dosis_kg_ha)) + " kg/ha" : "Ver plan",
            via: fol ? "Foliar" : "Enmienda al suelo", total: [x.frecuencia_dias ? "Cada " + x.frecuencia_dias + " días" : "", x.condicion || "", x.nota || ""].filter(Boolean).join(" · ") }; });
        const g = q && phaN > 0 ? g10((q.masa + q.mg) * 1000 / phaN) : 0;
        return { titulo: e.nombre + (n ? ` · ${n} ${n === 1 ? "fertilización" : "fertilizaciones"} al suelo` : ""), colDosis: "Dosis", colTotal: "Total / frecuencia", lista: suelo.concat(otros),
          recuadro: q && q.lista.length ? [rq ? `Requerimiento por aplicación: N ${L.fmt(rq.n, 1)} · P2O5 ${L.fmt(rq.p, 1)} · K2O ${L.fmt(rq.k, 1)}${rq.s ? " · S " + L.fmt(rq.s, 1) : ""} kg/ha` : "Mezcla al suelo por aplicación",
            `Total por aplicación: ${sacosTxt((q.masa + q.mg) * haP)} de mezcla (${L.fmt(haP)} ha)`, g ? `Mezclar los fertilizantes recomendados y aplicar ${g} g por planta` : "Escribe las plantas por ha en la app para saber los gramos por planta"] : [],
          notas: propositoDe(c.id, e.nombre) ? ["Qué buscamos: " + propositoDe(c.id, e.nombre)] : [] }; }).filter((x) => x.lista.length || x.recuadro.length);
      const fp = frecPlan(c.id);
      const d = datosPlanPDF("Plan nutricional", c, [L.fmt(haP) + " ha", phaN ? L.fmt(phaN) + " plantas/ha" : "", R ? `Requerimiento N ${L.fmt(R.n)} · P2O5 ${L.fmt(R.p)} · K2O ${L.fmt(R.k)}${R.s ? " · S " + L.fmt(R.s) : ""} kg/ha/${per} (suelo ${sueloNivel(c.id)})` : ""].filter(Boolean).join(" · "), secs, [
        fp ? `Fertilizaciones al suelo: ${fp.apps} por ${fp.per} (${fp.txt}).` : "", "Dosis calculadas para análisis de suelo " + sueloNivel(c.id) + ". Ajuste con su análisis de suelo y su asesor.", "Aplique al suelo húmedo, en corona alrededor de la planta, y no junte la cal con los fertilizantes: deje de 21 a 30 días entre encalado y fertilización."].filter(Boolean));
      bajarPlanPDF(d, "Plan_nutricional_" + c.nombre); });
    // calculadora: cultivo escrito con sugerencias de los manuales; etapa con lista y flechas
    const ce = $("#calcEt"); if (ce) ce.addEventListener("change", () => { ui.etapa[c.id] = ce.value; guardarUI(); const y = window.scrollY; vFert(c.id, calc); window.scrollTo(0, y); });
    $$("[data-etp]").forEach((b) => b.addEventListener("click", () => { const i = etapas.findIndex((e) => et && e.id === et.id) + Number(b.dataset.etp); if (!etapas[i]) return; ui.etapa[c.id] = etapas[i].id; guardarUI(); const y = window.scrollY; vFert(c.id, calc); window.scrollTo(0, y); }));
    const cc = $("#calcCult"), sc = $("#sugCult");
    if (cc) { const elegirC = (id) => { ui.cultivo = id; guardarUI(); location.hash = "#/calcfert/" + id; };
      const pintarC = () => { const t = L.fonetica(cc.value), ops = cultivos().filter(tieneReq).filter((x) => !t || L.fonetica(x.nombre).split(" ").some((v) => t.split(" ").every((w) => L.fonetica(x.nombre).includes(w))));
        sc.innerHTML = ops.map((x) => `<button type="button" role="option" data-cid="${h(x.id)}"><b>${h(x.nombre)}</b></button>`).join("") || `<div class="sin">No tenemos manual de «${h(cc.value)}».</div>`;
        sc.hidden = false; cc.setAttribute("aria-expanded", "true"); $$("[data-cid]", sc).forEach((b) => b.addEventListener("click", () => elegirC(b.dataset.cid))); };
      cc.addEventListener("focus", () => { cc.select(); pintarC(); }); cc.addEventListener("input", pintarC);
      cc.addEventListener("keydown", (e) => { if (e.key === "Enter") { const b = $("[data-cid]", sc); if (b) { e.preventDefault(); elegirC(b.dataset.cid); } } });
      sc.addEventListener("mousedown", (e) => e.preventDefault());
      cc.addEventListener("blur", () => setTimeout(() => { sc.hidden = true; cc.setAttribute("aria-expanded", "false"); cc.value = c.nombre; }, 150)); }
    const rd = $(".rep-det"); if (rd) rd.addEventListener("toggle", () => { ui.repAbierto = rd.open; guardarUI(); });
    // Opción 2: los botones de arriba (ha, plantas, suelo) abren el panel de datos
    const f2d = $("#f2datos"); if (f2d) { f2d.addEventListener("toggle", () => { ui.f2datos = f2d.open; guardarUI(); });
      $$("[data-f2datos]").forEach((b) => b.addEventListener("click", () => { f2d.open = true; f2d.scrollIntoView({ block: "start", behavior: "smooth" }); })); }
    $$("[data-ft]").forEach((b) => b.addEventListener("click", () => { const y = window.scrollY; ui.fertTipo = b.dataset.ft; guardarUI(); vFert(c.id, calc); window.scrollTo(0, y); }));
    conectarVol(() => vFert(c.id, calc));
    const re = (id, k) => { const el = $("#" + id); if (el) el.addEventListener("change", () => { const y = window.scrollY; if (k === "ph") ui.ph = el.value; else ui.calc[k] = el.value; guardarUI(); vFert(c.id, calc); window.scrollTo(0, y); }); };
    re("ha", "ha"); re("pha", "pha"); re("ph", "ph");
    const rv = () => { const y = window.scrollY; vFert(c.id, calc); window.scrollTo(0, y); };
    $$("[data-rq]").forEach((el) => el.addEventListener("change", () => { const RQ = Object.assign({}, reqCultivo(c)); RQ[el.dataset.rq] = Number(String(el.value).replace(",", ".")) || 0; SIM.req[c.id] = RQ; rv(); }));
    $$("[data-ns]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.ns === nivelDefecto(c)) delete SIM.nivel[c.id]; else SIM.nivel[c.id] = b.dataset.ns; delete SIM.req[c.id]; rv(); }));
    const rqr = $("#rqReset"); if (rqr) rqr.addEventListener("click", () => { delete SIM.req[c.id]; rv(); });
    $$("[data-ap]").forEach((el) => el.addEventListener("change", () => { SIM.apps[c.id] = Object.assign({}, SIM.apps[c.id] || {}, { [el.dataset.ap]: Number(el.value) }); rv(); }));
    const apr = $("#apReset"); if (apr) apr.addEventListener("click", () => { delete SIM.apps[c.id]; rv(); });
    $$("[data-rep]").forEach((b) => b.addEventListener("click", () => { if (b.disabled) return; if (b.dataset.rep === "asesor") delete SIM.reparto[c.id]; else SIM.reparto[c.id] = b.dataset.rep; delete SIM.apps[c.id]; rv(); }));
    if (calc && tipoSel === "suelo" && et) conectarSim(et, c, rv);
    // añadir a mezcla: foliares por tanque; al suelo y enmiendas por hectárea (los de g por planta se pasan a kg/ha si hay plantas por ha)
    const am = $("#aMez"); if (am) am.addEventListener("click", () => {
      let m = S.get("mezcla", []); const pha = Number(String(ui.calc.pha || "").replace(",", ".")); let n = 0, sinPha = [];
      if (tipoSel === "suelo") m = m.filter((y) => !y.suelo); // la mezcla al suelo nueva reemplaza a la anterior
      const sueloAct = et ? resumenSuelo(et, c).lista : [], otrasF = tipoSel !== "suelo" ? [] : sueloAct.filter((x) => String(x.ref).startsWith("f:")).map((x) => x.p.nombre);
      // solo lo de la pestaña abierta (al suelo, foliar o enmiendas)
      (tipoSel === "suelo" ? [] : items.filter((x) => x.tipo === tipoSel)).concat(tipoSel !== "suelo" ? [] : sueloAct.map((x) => ({ producto_id: x.ref, tipo: "suelo", dosis_kg_ha: x.kgHa }))).forEach((x) => { const p = prodFert(x.producto_id); if (!p || m.some((y) => String(y.producto_id) === String(p.id))) return;
        if (x.tipo === "foliar") { m.push({ producto_id: Number(p.id), dosis_tanque: x.dosis_tanque !== null && x.dosis_tanque !== undefined ? Number(x.dosis_tanque) : L.dosisDe(p).min }); n++; return; }
        const kgHa = x.dosis_kg_ha ? Number(x.dosis_kg_ha) : x.dosis_g_planta && pha > 0 ? Number(x.dosis_g_planta) * pha / 1000 : null;
        if (kgHa === null) { sinPha.push(p.nombre); return; }
        m.push({ producto_id: String(p.id).startsWith("f:") ? p.id : Number(p.id), suelo: true, dosis_ha: Math.round(kgHa * 10) / 10 }); n++; });
      S.set("mezcla", m);
      if (tipoSel === "suelo" && n) { const fp = frecPlan(c.id), lst = etapasFert(c.id).filter((e) => I.req[e.id] && !/recuperaci/i.test(e.nombre)), i = et ? lst.findIndex((e) => e.id === et.id) : -1;
        const sig = i >= 0 ? lst.slice(i + 1).find((e) => appsDe(e)) : null;
        S.set("recFert", { cultivo: c.nombre, cid: c.id, etapa: et ? et.nombre : "", appsEt: et ? appsDe(et) : 0, siguiente: sig ? sig.nombre : "", proposito: et ? propositoDe(c.id, et.nombre) : "", frec: fp ? fp.txt : "", apps: fp ? fp.apps : 0, per: fp ? fp.per : "" }); }
      if (sinPha.length) toast("Escribe las plantas por ha para añadir " + sinPha.join(", "));
      else if (n) { ui.asisAbierto = false; if (esTecnico()) { ui.recModo = "propia"; ui.recPaso = 2; } guardarUI(); toast(n + (n === 1 ? " producto agregado" : " productos agregados") + (esTecnico() ? " a tu receta" : " a mi mezcla")); location.hash = "#/receta"; window.scrollTo(0, 0); }
      else toast(esTecnico() ? "Ya están en tu receta" : "Ya están en mi mezcla");
    });
    $("#reg").addEventListener("click", () => {
      const act = tipoSel === "foliar" ? "Fertilización foliar" : tipoSel === "enmienda" ? "Enmienda" : "Fertilización al suelo";
      prefill = { actividad: act, lineas: visibles.filter((x) => P(x.producto_id)).map((x) => {
        const p = P(x.producto_id);
        if (x.tipo === "foliar") return { producto_id: x.producto_id, dosis: x.dosis_tanque, unidad: (p.unidad || "cc") + "/tanque" };
        const r = L.calcularFertSuelo(x, p, ui.calc.ha, ui.calc.pha);
        return { producto_id: x.producto_id, dosis: r.gPorPlanta !== null ? Math.round(r.gPorPlanta) : x.dosis_kg_ha, unidad: r.gPorPlanta !== null ? "g/planta" : "kg/ha", total: r.kgTotal !== null ? r.kgTotal * 1000 : null };
      }) };
      location.hash = "#/registrar";
    });
  }

  // ------------------------------------------------------------ REPORTES (imagen para guardar o compartir)
  const botonesReporte = () => `<div class="acciones"><button class="btn wa" id="repCompartir" style="flex:1">${ic.wa}Compartir</button></div>`;
  function pieReporte() {
    const tel = String(aj("whatsapp_asesor", "")).replace(/^https?:\/\/wa\.me\/\+?/i, "").replace(/\D/g, "");
    return `Reporte generado con ${NOMBRE} · ${new Date().toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" })} · Recomendación técnica referencial: lea siempre la etiqueta y use equipo de protección.` +
      ` Asesor App: ${aj("asesor_app", "Geovanny Vélez / Ecuaquímica")}` + (tel ? ` · WhatsApp +${tel.startsWith("593") ? tel : "593" + tel.replace(/^0/, "")}` : "");
  }
  function conectarReporte(datos, nombreArchivo, texto) {
    const g = $("#repGuardar"), c = $("#repCompartir");
    if (g) g.addEventListener("click", async () => {
      try { await Reporte.guardar(datos(), nombreArchivo()); toast("Imagen guardada en tu teléfono (carpeta Descargas)"); }
      catch (e) { toast("No se pudo guardar la imagen en este navegador."); }
    });
    if (c) c.addEventListener("click", async () => {
      const r = await Reporte.compartir(datos(), nombreArchivo(), texto());
      if (r === "texto") toast("Tu teléfono no permite compartir imágenes: se abrió WhatsApp con el reporte en texto.");
    });
  }
  const nombreSeguro = (t) => String(t || "reporte").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]+/g, "_").slice(0, 40);

  // ------------------------------------------------------------ CALCULADORA
  // buscador de productos del portafolio (nombre, ingrediente activo, categoría o uso), sin tildes
  const sinTilde = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const textoProd = (p) => sinTilde([p.nombre, p.ingrediente_activo, p.concentracion, p.categoria, p.control].filter(Boolean).join(" "));
  // cuadro de búsqueda de producto (calculadora y mezcla); filtro opcional y productos a excluir
  // texto de búsqueda como en el portafolio: nombre, I.A., concentración, categoría, uso; el técnico además busca por
  // grupo químico (IRAC/FRAC/HRAC) y por grupo de hongos
  const multiProd = (p) => /fungic|bacteric|desinfec/i.test(p.categoria || "") && (L.esMultisitio(p) || /preventiv/i.test(p.categoria || ""));
  const _txtB = new Map();
  // coincide una palabra buscada con un texto: contiene, sin espacios («soliplex» → Soli Plex) o con un error de escritura
  const tokCoincide = (w, txt) => { if (!w) return true; if (txt.includes(w)) return true;
    const comp = txt.replace(/[\s\-\.]+/g, ""); if (w.length >= 4 && comp.includes(w.replace(/[\s\-\.]+/g, ""))) return true;
    if (w.length < 4) return false; const tol = w.length >= 8 ? 2 : 1;
    return txt.split(/[^a-z0-9ñ]+/).concat([comp]).some((v) => v.length >= w.length - 1 && L.distancia(w, v.slice(0, w.length)) <= tol); };
  const coincideBusqueda = (q, txt) => sinTilde(q).trim().split(/\s+/).every((w) => tokCoincide(w, txt));
  // texto de búsqueda «simple» (Dosis y últimos productos): nombre, ingrediente activo y grupo químico
  const _txtS = new Map();
  const textoSimple = (p) => { const k = String(p.id); if (_txtS.has(k)) return _txtS.get(k);
    const t = sinTilde([p.nombre, p.ingrediente_activo, p.concentracion, p.grupo, p.grupo ? L.textoBusquedaGrupo(p.grupo) : ""].filter(Boolean).join(" ")); _txtS.set(k, t); return t; };
  const textoBusqueda = (p) => { const k = p.id + (esTecnico() ? "t" : "a"); if (_txtB.has(k)) return _txtB.get(k);
    const base = [p.nombre, p.ingrediente_activo, p.concentracion, p.categoria, multiProd(p) ? String(p.control || "").replace(/\b(oomicet|ascomicet|basidiomicet|deuteromicet)\w*/gi, "") : p.control];
    const tec = esTecnico() ? [p.grupo, L.textoBusquedaGrupo(p.grupo), L.clasesFuncionales(p).map((x) => CLS_TXT[x] || "").join(" "), multiProd(p) ? "multisitio multisitios amplio espectro preventivo preventivos protectante protectantes de contacto" : ""] : [];
    const t = sinTilde(base.concat(tec).filter(Boolean).join(" ")); _txtB.set(k, t); return t; };
  // cuadro de búsqueda de producto (calculadora y receta); «suf» permite dos buscadores en la misma pantalla
  const cajaBuscaProd = (etiqueta, suf, ph) => { suf = suf || "P";
    return `<div class="campo busca-prod"><label for="busca${suf}">${h(etiqueta)}</label>
          <input id="busca${suf}" type="search" placeholder="${h(ph || (esTecnico() ? "Producto, I.A., grupo químico, plaga, enfermedad, etapa…" : "Producto, plaga, enfermedad o etapa…"))}" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="sug${suf}" aria-autocomplete="list">
          <div id="sug${suf}" class="sugerencias" role="listbox" hidden></div></div>`; };
  // resultados del buscador, como en «¿Qué problema tienes?» y el portafolio:
  // 1) problema de los manuales → productos recomendados en su orden; 2) clase de plaga u hongo → por eficiencia del grupo;
  // 3) etapa fenológica → productos del plan sanitario y de fertilización de esa etapa; 4) coincidencia por texto
  function buscarProductos(qTxt, prods, simple) {
    const q = sinTilde(qTxt).trim(); if (!q) return [];
    const ok = new Map(prods.map((p) => [String(p.id), p])), vistos = new Set(), grupos = [];
    const agregar = (tit, lista, numerar) => { const ps = lista.map((p) => p && ok.get(String(p.id))).filter((p) => p && !vistos.has(String(p.id)));
      if (!ps.length) return; ps.forEach((p) => vistos.add(String(p.id))); grupos.push({ tit, ps, numerar }); };
    const nomC = (id) => (cultivo(id) || {}).nombre || "";
    if (q.length >= 3 && !simple) {
      const r = L.interpretarConsulta(qTxt, I.c);
      r.problemas.slice(0, 3).forEach((pr) => agregar(pr.nombre + " · manual de " + nomC(pr.cultivo_id), (I.recs[pr.id] || []).map((x) => P(x.producto_id)), true));
      const info = L.claseDeBusqueda(qTxt);
      if (info && (esTecnico() || L.CLASES[info.clase].tipo === "plaga" || r.problemas.length || /hongo|enfermedad|plaga/i.test(qTxt)))
        agregar((CLS_NOM[info.clase] || info.clase) + " · del más eficiente al menos", L.rankearPorClase(info, prods).map((x) => x.p).slice(0, 8), true);
      // técnico recetando: si escribió una plaga o enfermedad, solo se sugiere el portafolio Ecuaquímica, del más al menos eficiente
      if (esTecnico() && grupos.length) { grupos.forEach((g) => { g.ps = g.ps.filter((p) => !p.otra_marca); }); const sinVacios = grupos.filter((g) => g.ps.length); if (sinVacios.length) return sinVacios; }
      (I.c.etapas || []).filter((e) => e.uso !== "lote" && L.coincideTexto(qTxt, e.nombre) && cultivo(e.cultivo_id)).slice(0, 3).forEach((e) => {
        const ids = planDe(e.id).map((x) => P(x.producto_id)).concat((I.fert[e.id] || []).map((x) => P(x.producto_id)));
        agregar("Etapa " + e.nombre + " · " + nomC(e.cultivo_id), ids, false); });
    }
    // Dosis: sugerencias separadas por producto, ingrediente activo y grupo químico
    if (simple) {
      const orden = (a, b) => (sinTilde(a.nombre).startsWith(q) ? 0 : 1) - (sinTilde(b.nombre).startsWith(q) ? 0 : 1) || a.nombre.localeCompare(b.nombre);
      const por = (fn) => prods.filter((p) => !vistos.has(String(p.id)) && coincideBusqueda(q, sinTilde(fn(p) || ""))).sort(orden).slice(0, 10);
      agregar("Producto", por((p) => p.nombre), false);
      agregar("Ingrediente activo", por((p) => [p.ingrediente_activo, p.concentracion].filter(Boolean).join(" ")), false);
      agregar("Grupo químico", por((p) => (p.grupo ? [p.grupo, L.textoBusquedaGrupo(p.grupo), L.nombresGrupo(p.grupo).join(" ")].join(" ") : "")), false);
      if (!grupos.length) agregar("", por(textoSimple), false);
      return grupos;
    }
    const txt = prods.filter((p) => !vistos.has(String(p.id)) && coincideBusqueda(q, simple ? textoSimple(p) : textoBusqueda(p)))
      .sort((a, b) => (sinTilde(a.nombre).startsWith(q) ? 0 : 1) - (sinTilde(b.nombre).startsWith(q) ? 0 : 1) || a.nombre.localeCompare(b.nombre)).slice(0, 12);
    agregar(grupos.length ? "Coinciden con «" + qTxt.trim() + "»" : "", txt, false);
    return grupos;
  }
  function conectarBuscaProd(elegir, filtro, suf, opc) {
    suf = suf || "P"; opc = opc || {}; const inp = $("#busca" + suf), sug = $("#sug" + suf); if (!inp) return;
    const prods = () => (I.c.productos || []).filter((p) => p.activo !== false && !SIN_DOSIS.includes(p.categoria)).filter(filtro || (() => true)).concat(opc.extra ? opc.extra() : []);
    let sel = -1, hall = [];
    const cerrar = () => { sug.hidden = true; inp.setAttribute("aria-expanded", "false"); sel = -1; };
    const marcar = () => $$("[data-id]", sug).forEach((b, i) => b.classList.toggle("act", i === sel));
    const pintarSug = () => {
      if (!inp.value.trim()) return cerrar();
      const grupos = buscarProductos(inp.value, prods(), opc.simple); hall = grupos.flatMap((g) => g.ps);
      sug.innerHTML = hall.length ? grupos.map((g) => (g.tit ? `<div class="sug-tit">${h(g.tit)}</div>` : "") + g.ps.map((p, i) => { const d = L.dosisDe(p), sin = d.min === null && d.max === null;
        return `<button type="button" role="option" data-id="${p.id}"><b>${g.numerar ? i + 1 + ". " : ""}${h(p.nombre)}</b>${p.concentracion || p.ingrediente_activo ? `<span>${h(p.concentracion || p.ingrediente_activo)}</span>` : ""}<small>${h(p.categoria || "")}${opc.simple && p.grupo && !esNutri(p) ? " · " + h(grupoTxt(p)) : esTecnico() && L.nombresGrupo(p.grupo).length ? " · " + h(p.grupo) : ""}${p.otra_marca ? " · Otra marca" : sin ? " · Dosis no cargada" : ""}</small></button>`; }).join("")).join("")
        : `<div class="sin">No hay productos con «${h(inp.value)}».</div>`;
      // Dosis: si no está en la lista, se puede usar como otra marca (queda guardado para todos los usuarios)
      if (opc.nuevo && inp.value.trim().length >= 3 && !hall.some((p) => sinTilde(p.nombre) === sinTilde(inp.value.trim()))) sug.insertAdjacentHTML("beforeend", `<button type="button" role="option" data-nuevo="1"><b>${opc.alNuevo ? "Crear" : "Usar"} «${h(inp.value.trim())}»</b><span>${opc.alNuevo ? "No está en la lista: lo registras y queda guardado como otra marca para todos" : "No está en la lista: se guarda como otra marca y escribes la dosis de su etiqueta"}</span></button>`);
      sug.hidden = false; inp.setAttribute("aria-expanded", "true"); sel = -1;
      $$("[data-id]", sug).forEach((b) => b.addEventListener("click", () => elegir(b.dataset.id)));
      $$("[data-nuevo]", sug).forEach((b) => b.addEventListener("click", () => { const nom = inp.value.trim(); if (opc.alNuevo) return opc.alNuevo(nom); if (D.reportarProducto) { try { D.reportarProducto({ nombre: nom }); } catch (er) {} } elegir("o:" + OM.norm(nom)); }));
    };
    inp.addEventListener("input", pintarSug);
    inp.addEventListener("keydown", (e) => {
      if (sug.hidden || !hall.length) return;
      if (e.key === "ArrowDown") { sel = Math.min(sel + 1, hall.length - 1); marcar(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); marcar(); e.preventDefault(); }
      else if (e.key === "Enter") { e.preventDefault(); elegir(hall[Math.max(sel, 0)].id); }
      else if (e.key === "Escape") cerrar();
    });
    sug.addEventListener("mousedown", (e) => e.preventDefault()); // que el toque en una sugerencia no cierre la lista antes de elegir
    // Android: mientras el dedo está sobre la lista no se cierra (el toque llega como click después de soltar)
    let eleg = false, tEl = null; const mk = () => { eleg = true; clearTimeout(tEl); tEl = setTimeout(() => { eleg = false; }, 1500); };
    sug.addEventListener("pointerdown", mk); sug.addEventListener("touchstart", mk, { passive: true });
    sug.addEventListener("click", () => { eleg = false; });
    inp.addEventListener("blur", () => setTimeout(() => { if (!eleg) cerrar(); }, 300));
  }
  // técnico: en Dosis elige entre calcular dosis de productos o la calculadora de fertilización
  const segCalc = (sel) => (esTecnico() ? `<div class="op-cards" role="group" aria-label="Calcular">
      <a href="#/calcular" class="op-card ${sel === "dosis" ? "sel" : ""}" ${sel === "dosis" ? 'aria-current="page"' : ""}>${ic.calc}<b>Dosis de productos</b><span>Bomba, tanque, ha o plantas</span></a>
      <a href="#/calcfert/${h(ui.cultivo || "")}" class="op-card ${sel === "fert" ? "sel" : ""}" ${sel === "fert" ? 'aria-current="page"' : ""}>${ic.hoja || ic.calc}<b>Mezclas de fertilizantes</b><span>Sacos, g por planta y costo</span></a></div>` : "");
  // litros de agua por ha: el del cultivo (admin) o el valor general
  const lhaCultivo = (cid) => { const c = cultivo(cid); return (c && Number(c.litros_agua_ha)) || Number(aj("litros_agua_ha", 400)) || 400; };
  // la cantidad de equipos se dice siempre en tanques de 200 L, aunque la dosis se calcule por bomba
  const nTanques = (litros) => { const x = litros / TANQUE(); return x < 0.5 ? { v: x, t: L.fmt(x, 2) } : { v: L.redondearEquipos(x), t: L.textoEquipos(L.redondearEquipos(x)) }; };
  const tanquesTxt = (litros) => { const t = nTanques(litros); return `${t.t} ${t.v > 1 ? "tanques" : "tanque"} de ${L.fmt(TANQUE())} L`; };
  // cuánto comprar y cuánto cuesta (agricultor); el costo por equipo solo se muestra con tanque
  const compraAg = (r, porTanque) => {
    const fila = (t, s, v) => `<div class="op2-costo"><span>${t}${s ? `<small>${s}</small>` : ""}</span><b>${v}</b></div>`;
    if (r.envases) return `<section class="op2-costos">${fila("Comprar", h(r.compraTexto || r.envases + " × " + (r.presentacion || "envase")), r.costoEnvases !== undefined ? dinero(r.costoEnvases) : "Sin precio")}${porTanque ? fila("Costo por " + h(porTanque[0]), "solo este producto", dinero(porTanque[1])) : ""}</section>`;
    return r.costoUsado !== undefined ? `<section class="op2-costos">${fila("Costo de lo que aplicas", "", dinero(r.costoUsado))}</section>` : "";
  };
  // Dosis en la Opción 2 (agricultor): producto elegido, resultado grande, equipo en un toque y «Mis datos» plegados
  function htmlCalcOp2(o) {
    const { equiposTxt, p, d, r, cc, n, esTanque, haCalc, enM2, m2v, vol, equipoTxt, supTxt, msgAsesor, bloqueDosis, bloqueDatos, costoEquipo } = o;
    const g = r.tipo === "tanque" && r.porBomba !== undefined ? { n: L.cantidad(r.porBomba, r.unidad), t: "en cada " + equipoTxt(false), s: r.bombas ? `${equiposTxt} · ${L.cantidad(r.total, r.unidad)} en total` : "" }
      : r.gPorPlanta ? { n: L.fmt(r.gPorPlanta, 0) + " g", t: "por planta", s: r.kgTotal !== undefined ? L.fmt(r.kgTotal, 1) + " kg en total" : "" }
      : r.kgTotal !== undefined ? { n: r.textoFraccion || (r.sacos50 + " sacos"), t: "para " + (cc.modo === "plantas" ? L.fmt(n(cc.pl) || 0, 0) + " plantas" : supTxt), s: L.fmt(r.kgTotal, 1) + " kg en total" } : null;
    const area = cc.modo === "plantas" ? `${L.fmt(n(cc.pl) || 0, 0)} plantas` : enM2 ? `${L.fmt(m2v || 0, 0)} m²` : `${L.fmt(haCalc || 0, 4)} ha`;
    return `<header class="op2-cab"><h1>Calcular dosis</h1></header><main class="cont op2-cont">${pasosOp2(["Producto", "Mis datos", "Resultado"], g ? 3 : 2)}
      <div class="op2-prod"><span class="pill verde">${h(p.nombre)}</span><span class="mini">${h(p.categoria || "")}${p.otra_marca ? " · otra marca" : ""}</span><button type="button" class="op2-chip-btn" id="op2Cambiar">Cambiar</button></div>
      ${cajaQueEs(p) ? `<details class="op2-det"><summary>¿Para qué sirve?</summary>${cajaQueEs(p)}</details>` : ""}
      ${g ? `<section class="op2-resultado" aria-live="polite"><b>${h(g.n)}</b><span>${h(g.t)}</span>${g.s ? `<small>Para ${h(area)}: ${h(g.s)}</small>` : ""}</section>` : ""}
      ${d.modo === "tanque" ? `<div class="op2-seg" role="group" aria-label="Equipo"><button type="button" data-op2vol="${BOMBA()}" class="${cc.equipo === "bomba" ? "sel" : ""}">${ic.bomba} Bomba ${BOMBA()} L</button><button type="button" data-op2vol="${TANQUE()}" class="${cc.equipo === "tanque" ? "sel" : ""}">${ic.tanque} Tanque ${TANQUE()} L</button></div>` : ""}
      <details class="op2-det op2-datos" ${g ? "" : "open"}><summary>Mis datos · ${h(area)}</summary>${bloqueDosis}${bloqueDatos}</details>
      ${compraAg(r, cc.equipo === "tanque" && costoEquipo !== null ? [equipoTxt(false), r.costoEnvases !== undefined && r.compraVol ? Math.round(r.porBomba * r.costoEnvases / r.compraVol * 100) / 100 : costoEquipo] : null)}
      <button class="btn op2-grande" id="mez" ${d.modo === "tanque" || d.modo === "suelo_ha" ? "" : "hidden"}>${ic.mas}Agregar a mi mezcla</button>
      ${d.modo === "tanque" || d.modo === "suelo_ha" ? "" : `<a class="btn op2-grande" href="#/fertilizacion/${h(ui.cultivo || "")}">Ver plan de fertilización</a>`}
      <button class="btn sec" id="reg">Anotar en mi lote</button>
      ${avisoSeguridad()}
      ${g ? `<a class="enlace" style="text-align:center" target="_blank" rel="noopener" href="${h(waLink(msgAsesor()))}">Verificar con mi asesor</a>` : ""}
      <button type="button" class="enlace op1-vaciar" id="vaciarCalc">Vaciar datos</button>
    </main>`;
  }
  let desdeElector = false; // el producto se eligió en el paso 1: la flecha atrás regresa a la lista de productos
  function vCalcular(q) {
    const cc = ui.calc;
    if (!q.p && desdeElector && fueAtras) { cc.p = null; cc.d = null; cc.dha = null; desdeElector = false; guardarUI(); }
    // al volver con la flecha al mismo producto se conserva la dosis que la persona cambió
    if (q.p && !(fueAtras && String(q.p) === String(cc.p))) { cc.p = q.p; cc.d = q.d || null; cc.dha = null; }
    const pDe = (id) => P(id) || (String(id || "").startsWith("o:") ? (otrasMarcas().map(pOtra).find((x) => x.id === id) || null) : null);
    if (cc.p && !pDe(cc.p)) cc.p = null;
    const esTecR = D.sesion.perfil.rol === "tecnico";
    // sin producto: el agricultor primero busca uno; el técnico puede calcular con su dosis por ha en L/ha o kg/ha
    if (!cc.p && !esTecR && op2Ag()) {
      // Opción 2: paso 1, elegir el producto (los más recomendados del cultivo como botones)
      const cnt = {}; (I.problemas[ui.cultivo] || []).forEach((pr) => (I.recs[pr.id] || []).forEach((x, i) => { if (P(x.producto_id)) cnt[x.producto_id] = (cnt[x.producto_id] || 0) + (i === 0 ? 3 : 1); }));
      const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).slice(0, 8).map((id) => P(id));
      pintar(`<header class="op2-cab"><h1>Calcular dosis</h1></header><main class="cont op2-cont">${pasosOp2(["Producto", "Mis datos", "Resultado"], 1)}
        <h2 class="op2-sub">¿Qué producto vas a usar?</h2>
        ${cajaBuscaProd("Buscar producto", "P", "Nombre o ingrediente activo…")}
        ${top.length ? `<div class="op2-chips">${top.map((x) => `<button type="button" data-pchip="${h(x.id)}">${h(x.nombre)}</button>`).join("")}</div><span class="mini">Los más usados en ${h((cultivo(ui.cultivo) || {}).nombre || "tu cultivo")}</span>` : ""}
      </main>`, "calcular");
      const elegir = (id) => { cc.p = id; cc.d = null; cc.dha = null; cc.usarMax = false; guardarUI(); desdeElector = true; const dest = "#/calcular?p=" + encodeURIComponent(id); if (location.hash === dest) vCalcular({}); else location.hash = dest; };
      conectarBuscaProd(elegir, (x) => !/ed[aá]fico/i.test(x.categoria || "") || /^(soli|solei)\b/i.test(x.nombre) || /enmienda/i.test(x.categoria || ""), "P", { simple: true, nuevo: true, extra: () => otrasMarcas().map(pOtra) });
      $$("[data-pchip]").forEach((b) => b.addEventListener("click", () => elegir(b.dataset.pchip)));
      return;
    }
    if (!cc.p && !esTecR) {
      pintar(`${barra(esTecnico() ? "Calcular dosis" : "Calcular para mi finca", "", "#/")}<main class="cont">${segCalc("dosis")}${secOp(1, "Producto")}${cajaBuscaProd("Producto", "P", "Producto, ingrediente activo o grupo químico…")}
        <div class="vacio" style="padding:18px 8px">Busca el producto por su nombre o su ingrediente activo para calcular la dosis.</div>${finOp()}</main>`, "calcular");
      conectarBuscaProd((id) => { cc.p = id; cc.d = null; cc.dha = null; cc.usarMax = false; guardarUI(); try { history.replaceState(null, "", "#/calcular?p=" + encodeURIComponent(id)); } catch (er) {} vCalcular({}); },
        (x) => !/ed[aá]fico/i.test(x.categoria || "") || /^(soli|solei)\b/i.test(x.nombre) || /enmienda/i.test(x.categoria || ""), "P", { simple: true, nuevo: true, extra: () => otrasMarcas().map(pOtra) });
      return;
    }
    const generico = !cc.p;
    const p = generico ? { id: "_gen", nombre: "tu producto", unidad: cc.uGen === "kg" ? "g" : "cc", modo_aplicacion: "tanque", categoria: "", activo: true, otra_marca: false } : pDe(cc.p);
    cc.modo = cc.modo || "ha"; cc.ha = cc.ha !== undefined ? cc.ha : D.sesion.perfil.hectareas || ""; cc.uSup = cc.uSup || "ha"; cc.m2 = cc.m2 !== undefined ? cc.m2 : ""; cc.aguaM2 = cc.aguaM2 !== undefined ? cc.aguaM2 : "";
    cc.lha = cc.lha || lhaCultivo(D.sesion.perfil.cultivo_id); cc.ppb = cc.ppb || aj("plantas_por_bomba", 60);
    // litros de la bomba o tanque que usa cada uno (antes botones 20 L / 200 L / Otro)
    if (cc.vol === undefined || cc.vol === null || cc.vol === "") cc.vol = cc.equipo === "tanque" || (cc.equipo === undefined && esTecnico()) ? TANQUE() : cc.equipo === "otro" ? 16 : BOMBA();
    { const v0 = Number(String(cc.vol).replace(",", ".")) || BOMBA(); cc.equipo = v0 === TANQUE() ? "tanque" : v0 === BOMBA() ? "bomba" : "otro"; }
    guardarUI();
    const d = L.dosisDe(p);
    const n = (v) => (v === "" || v === undefined || v === null ? null : Number(String(v).replace(",", ".")));
    // superficie en hectáreas o en metros cuadrados (1 ha = 10.000 m²); el cálculo siempre usa hectáreas
    // el técnico calcula la superficie siempre en hectáreas (sin opción m²)
    const haIn = n(cc.ha), enM2 = cc.modo === "ha" && haIn !== null && haIn > 0 && haIn < 1;
    if (enM2) cc.m2 = String(Math.round(haIn * 10000));
    const haCalc = haIn;
    const supTxt = enM2 ? `${L.fmt(n(cc.m2) || 0, 0)} m²` : `${cc.ha} ha`;
    const lhaRef = Number(lhaCultivo(D.sesion.perfil.cultivo_id)) || 400;
    // agua sugerida en esos m² (con el agua por ha de referencia) hasta que la persona escriba la suya
    if (enM2 && (cc.aguaM2 === undefined || cc.aguaM2 === "" || cc.aguaAuto !== false)) { cc.aguaM2 = String(Math.round(n(cc.m2) * (n(cc.lha) || lhaRef) / 10000 * 10) / 10).replace(".", ","); cc.aguaAuto = true; }
    // productos de bomba/tanque: se calcula con la dosis por hectárea (editable)
    // solo los técnicos calculan con dosis por hectárea editable; los agricultores usan la dosis por tanque recomendada
    // por número de plantas no se usa la dosis por hectárea ni el agua por hectárea: se usa la dosis por bomba/tanque
    // y cuántas plantas cubre el equipo elegido
    // técnico: dosis por hectárea editable también por número de plantas (se reparte con las plantas por ha)
    // por hectáreas todos calculan con la fórmula: producto por bomba = dosis por ha × litros de la bomba ÷ litros de agua por ha
    // (el técnico puede editar la dosis por ha; el agricultor usa la recomendada). Por plantas, solo el técnico usa dosis por ha.
    const esTec = D.sesion.perfil.rol === "tecnico" || !!p.otra_marca; // otra marca: no tenemos su dosis, se escribe la de la etiqueta por ha
    const esTanque = d.modo === "tanque" && (esTec || (cc.modo || "ha") === "ha");
    const dh = esTanque ? L.dosisHaDe(p, lhaRef, TANQUE()) : null;
    // técnico: la dosis por ha se escribe en L/ha o kg/ha (el producto se guarda en cc o g)
    const fU = /^(cc|ml|g)$/i.test(p.unidad || "") ? 1000 : 1, uG = fU > 1 ? (/^g$/i.test(p.unidad) ? "kg" : "L") : (p.unidad || "");
    if (esTanque && cc.d !== null && cc.d !== undefined && cc.d !== "" && !isNaN(Number(cc.d))) { cc.dha = Math.round(Number(cc.d) * lhaRef / TANQUE() * 10) / 10; cc.d = null; }
    // técnico: la dosis por ha es editable, sin botones de dosis mínima/alta (vacía = dosis mínima recomendada)
    const dhaElegida = esTanque ? (esTec && n(cc.dha) !== null && n(cc.dha) > 0 ? n(cc.dha) : cc.usarMax && !esTec ? dh.max : dh.min) : null;
    const vol0 = Number(String(cc.vol).replace(",", ".")) || BOMBA();
    const campo0 = cc.equipo === "tanque" ? "ppt" : cc.equipo === "otro" ? "ppo" : "ppb";
    // por plantas, el agua por ha equivale a: plantas por ha × litros del equipo ÷ plantas que cubre el equipo
    const ppe0 = n(cc[campo0]) || (campo0 === "ppb" ? n(cc.ppb) : Math.round((n(cc.ppb) || 60) * vol0 / BOMBA()));
    const lhaPlantas = n(cc.pha) && ppe0 ? n(cc.pha) * vol0 / ppe0 : null;
    // en m² el agricultor da el agua que gasta en esos m²; internamente se pasa a litros por ha (agua × 10.000 ÷ m²)
    const m2v = n(cc.m2), aguaM2v = n(cc.aguaM2);
    const lhaM2 = enM2 && m2v > 0 && aguaM2v > 0 ? aguaM2v * 10000 / m2v : null;
    const faltaAguaM2 = enM2 && cc.modo === "ha" && d.modo === "tanque" && m2v > 0 && !lhaM2;
    const lhaUsada = cc.modo === "plantas" ? lhaPlantas : enM2 ? lhaM2 : n(cc.lha) || lhaRef;
    const faltaPha = esTanque && cc.modo === "plantas" && !lhaPlantas;
    if (esTanque && dhaElegida !== null && lhaUsada) { d.min = d.max = dhaElegida * TANQUE() / lhaUsada; }
    else if (cc.d !== null && cc.d !== undefined && cc.d !== "" && !isNaN(Number(cc.d))) { d.min = Number(cc.d); }
    const vol = vol0;
    // plantas que se cubren con el equipo elegido (bomba, tanque u otro)
    const campoPl = cc.equipo === "tanque" ? "ppt" : cc.equipo === "otro" ? "ppo" : "ppb";
    if (cc[campoPl] === undefined || cc[campoPl] === null || cc[campoPl] === "") cc[campoPl] = campoPl === "ppb" ? cc.ppb : Math.round((n(cc.ppb) || 60) * vol / BOMBA());
    const ppe = n(cc[campoPl]);
    const r = L.calcularFinca(p, d, { modo: cc.modo, hectareas: faltaAguaM2 ? null : haCalc, plantas: n(cc.pl), plantasPorHa: n(cc.pha), litrosAguaHa: enM2 && cc.modo === "ha" ? lhaM2 : n(cc.lha), plantasPorBomba: ppe, bombaL: vol, tanqueL: TANQUE(), usarMax: esTanque && !faltaPha ? false : cc.usarMax });
    const rangoTxt = esTanque ? dh.min !== null && dh.max !== null && dh.min !== dh.max : d.min !== null && d.max !== null && d.min !== d.max;
    const equipoTxt = (plural) => cc.equipo === "tanque" ? (plural ? `Tanques de ${L.fmt(vol)} L` : `tanque de ${L.fmt(vol)} L`) : (plural ? `Bombas de ${L.fmt(vol)} L` : `bomba de ${L.fmt(vol)} L`);
    const pu = L.precioUnitario(p);
    const costoTanque = r.tipo === "tanque" && r.porTanque !== undefined && pu !== null ? Math.round(r.porTanque * pu * 100) / 100 : null;
    // costo total de aplicación = tanques o bombas a preparar × costo de producto por equipo
    const costoEquipo = r.tipo === "tanque" && r.porBomba !== undefined && pu !== null ? Math.round(r.porBomba * pu * 100) / 100 : null;
    const costoAplic = costoEquipo !== null && r.bombas ? Math.round(r.bombas * r.porBomba * pu * 100) / 100 : null;
    // menos de 1 ha: la cantidad va en el equipo elegido (bombas), como antes; desde 1 ha, en tanques de 200 L
    const chico = cc.modo === "plantas" ? (n(cc.pha) ? (n(cc.pl) || 0) / n(cc.pha) < 1 : r.litrosAgua < TANQUE()) : haCalc !== null && haCalc < 1;
    const equiposTxt = !r.bombas ? "" : chico ? `${L.textoEquipos(r.bombas)} ${((t) => t.charAt(0).toLowerCase() + t.slice(1))(equipoTxt(r.bombas !== 1))}` : tanquesTxt(r.litrosAgua);
    const msgAsesor = () => {
      const area = cc.modo === "ha" ? supTxt : `${cc.pl || ""} plantas`;
      if (r.tipo === "tanque" && r.total !== undefined) return `Hola, quiero verificar esta dosis de ${p.nombre}: ${L.cantidad(r.porBomba, r.unidad)} por ${equipoTxt(false)}${esTanque && dhaElegida !== null ? ` (${L.cantidad(dhaElegida, p.unidad)} por ha)` : ""}, para ${area}. En total ${L.cantidad(r.total, r.unidad)} en ${equiposTxt}. ¿Está bien?`;
      if (r.kgTotal !== undefined) return `Hola, quiero verificar esta dosis de ${p.nombre} para ${area}: ${L.fmt(r.kgTotal, 1)} kg en total${r.gPorPlanta ? ` (${L.fmt(r.gPorPlanta, 0)} g por planta)` : ""}. ¿Está bien?`;
      return `Hola, quiero verificar la dosis de ${p.nombre} para mi cultivo.`;
    };
    let res = "";
    if (r.tipo === "tanque" && r.total !== undefined) {
      res = `<div class="grid2"><div><div class="n">${h(L.cantidad(r.porBomba, r.unidad))}</div><small>Dosis por ${equipoTxt(false)}</small></div><div><div class="n">${L.fmt(r.litrosAgua, r.litrosAgua < 100 ? 1 : 0)} L</div><small>Agua total a aplicar</small></div>
        <div><div class="n">${h(L.cantidad(r.total, r.unidad))}</div><small>Producto requerido total</small></div>
        <div><div class="n">${chico ? L.textoEquipos(r.bombas) : nTanques(r.litrosAgua).t}</div><small>${chico ? equipoTxt(true) : `Tanques de ${L.fmt(TANQUE())} L`}${((ex, v) => Math.abs(ex - v) > 0.005 ? ` <span style="opacity:.8">(${L.fmt(ex, 2)} exactos)</span>` : "")(chico ? r.equiposExactos : r.litrosAgua / TANQUE(), chico ? r.bombas : nTanques(r.litrosAgua).v)}</small></div></div>`;
    } else if (r.kgTotal !== undefined) {
      res = `<div class="grid2"><div><div class="n">${L.fmt(r.kgTotal, 1)} kg</div><small>Producto requerido total</small></div>
        <div><div class="n">${r.textoFraccion ? h(r.textoFraccion) : r.sacos50}${r.textoFraccion && r.fraccionSaco < 1 ? ` <span class="n-kg">(${L.fmt(r.fraccionSaco * r.kgSaco, 1)} kg)</span>` : ""}</div><small>${r.textoFraccion && r.fraccionSaco < 1 ? `De saco de ${L.fmt(r.kgSaco)} kg` : r.textoFraccion && r.fraccionSaco === 1 ? `Saco de ${L.fmt(r.kgSaco)} kg` : `Sacos de ${L.fmt(r.kgSaco || 50)} kg`}</small></div>
        ${r.gPorPlanta ? `<div><div class="n">${L.fmt(r.gPorPlanta, 0)} g</div><small>Por planta</small></div>` : ""}
        ${r.sitios ? `<div><div class="n">${L.fmt(r.sitios, 0)}</div><small>Sitios / plantas</small></div>` : ""}</div>`;
    }
    const compra = r.envases ? `<div class="linea">Necesitas comprar: <b>${h(r.compraTexto || r.envases + " × " + (r.presentacion || "envase"))}</b>${r.costoEnvases !== undefined ? ` · ${dinero(r.costoEnvases)}` : ""}${costoEquipo !== null ? `<br><span style="font-size:12.5px">Costo aprox. por ${h(equipoTxt(false))}: ${dinero(costoEquipo)}</span>` + (costoAplic !== null ? `<br><span style="font-size:15px">Costo total aprox. de aplicación: <b>${dinero(costoAplic)}</b></span>` : "") : r.costoUsado !== undefined ? `<br><span style="font-size:12.5px">Costo aprox. de lo que aplicas: ${dinero(r.costoUsado)}</span>` : ""}</div>` : "";
    const bloqueDosis = `
        ${esTanque && !esTec ? `<div class="mini">Dosis por hectárea: <b>${dh.min !== null ? h(L.rango(dh.min, dh.max, p.unidad + "/ha")) : "sin dosis cargada"}</b>${dh.derivada ? ` (etiqueta: ${h(L.rango(L.dosisDe(p).min, L.dosisDe(p).max, p.unidad))} por tanque de ${TANQUE()} L)` : ""}</div>` : ""}
        ${esTanque && esTec ? `<label class="campo">Dosis por hectárea<span class="unido"><input id="dha" inputmode="decimal" value="${h(dhaElegida !== null ? L.fmt(dhaElegida / fU, 3) : "")}" placeholder="Escribe la dosis"><span>${h(uG)}/ha</span></span>
          <small>${dhaElegida !== null && fU > 1 ? `<b>${h(L.fmt(dhaElegida / fU, 3))} ${h(uG)}/ha = ${h(L.fmt(dhaElegida))} ${h(p.unidad)}/ha</b>. ` : generico ? "Ej. 0,5 L/ha = 500 cc/ha · 1 kg/ha = 1.000 g/ha. " : ""}${generico ? "" : dh.min !== null ? `Recomendada: <b>${h(L.rango(dh.min / fU, dh.max / fU, uG + "/ha"))}</b>${fU > 1 ? ` (${h(L.rango(dh.min, dh.max, p.unidad + "/ha"))})` : ""}. Puedes cambiarla.` : "Este producto no tiene dosis por hectárea cargada: escríbela según la etiqueta."}${n(cc.dha) !== null && dh.min !== null && (n(cc.dha) < dh.min * 0.999 || n(cc.dha) > dh.max * 1.001) ? ` <span style="color:var(--rojo,#b3261e)">Está fuera del rango recomendado.</span>` : ""}</small></label>` : ""}
        <div class="mini" ${esTanque ? 'style="display:none"' : ""}>Dosis de etiqueta: <b>${h(d.modo === "tanque" ? L.rango(L.dosisDe(p).min, L.dosisDe(p).max, d.unidad) + " por tanque de " + TANQUE() + " L" : d.modo === "sitio" ? L.rango(d.min, d.max, "g") + " por sitio" : L.rango(d.min, d.max, "kg") + " por ha")}</b>${p.dosis_texto && d.modo === "tanque" ? "" : ""}</div>
        ${rangoTxt && !(cc.d) && !(esTanque && esTec) ? `<div class="seg" role="group" aria-label="Dosis"><button data-dm="min" class="${!cc.usarMax ? "sel" : ""}">Dosis mínima</button><button data-dm="max" class="${cc.usarMax ? "sel" : ""}">Dosis alta</button></div>` : ""}
`;
    const bloqueDatos = `
        <div class="etq">Calcular por</div>
        <div class="seg" role="group" aria-label="Calcular por"><button data-m="ha" class="${cc.modo === "ha" ? "sel" : ""}">${ic.superficie} Superficie</button><button data-m="plantas" class="${cc.modo === "plantas" ? "sel" : ""}">${ic.plantas} N.º de plantas</button></div>
        <div class="grid2 campos-calc">
          ${cc.modo === "ha" ? `<label class="campo">Total hectáreas a fumigar (ha)<span class="unido"><input id="ha" inputmode="decimal" value="${h(cc.ha)}" placeholder="Ej. 0,5"><span>ha</span></span>${enM2 ? `<small class="conv-m2">${h(L.fmt(haIn, 4))} ha = ${h(L.fmt(haIn * 10000, 0))} m²</small>` : ""}</label>`
            : `<label class="campo">N.º de plantas<span class="unido"><input id="pl" inputmode="numeric" value="${h(cc.pl || "")}"><span>pl</span></span></label>`}
          ${(() => {
            const fPha = `<label class="campo">${esTec ? "Plantas promedio por ha" : "Plantas por ha"}<span class="unido"><input id="pha" inputmode="numeric" value="${h(cc.pha || "")}" placeholder="1600"><span>pl/ha</span></span></label>`;
            const fVol = `<label class="campo">Litros de tu bomba o tanque<span class="unido"><input id="vol" inputmode="decimal" value="${h(cc.vol)}"><span>L</span></span></label>`;
            const fCub = `<label class="campo">Plantas cubiertas por ${esTec ? "" : "tu "}${cc.equipo === "tanque" ? "tanque" : "bomba"} de ${L.fmt(vol)} L<span class="unido"><input id="${campoPl}" inputmode="numeric" value="${h(cc[campoPl])}"><span>pl</span></span></label>`;
            if (d.modo !== "tanque") return fPha;
            if (cc.modo === "ha") return (enM2 ? `<label class="campo">Agua utilizada en ${h(L.fmt(haIn * 10000, 0))} m²<span class="unido"><input id="aguaM2" inputmode="decimal" value="${h(cc.aguaM2)}" placeholder="Ej. 40"><span>L</span></span></label>` : `<label class="campo">Agua utilizada en 1 ha<span class="unido"><input id="lha" inputmode="numeric" value="${h(cc.lha)}"><span>L/ha</span></span></label>`) + fVol;
            // técnico por plantas: arriba plantas promedio por ha; abajo litros de la bomba y plantas cubiertas
            if (esTanque) return fPha + fVol + fCub;
            return fCub + fVol;
          })()}
        </div>
        ${cc.modo === "ha" && enM2 ? `<div class="aviso azul info-sup"><b>i</b><div>¿No sabes los m²? Multiplica el largo por el ancho de tu lote en metros (ej. 20 m × 50 m = 1.000 m²).${d.modo === "tanque" ? `<br>En <b>agua que usas</b> escribe los litros que gastas para fumigar bien esos m² (por ejemplo: 2 bombas de 20 litros = 40 L).` : ""}</div></div>` : ""}
        ${faltaAguaM2 ? `<div class="aviso ambar">${ic.alerta}<div>Escribe cuántos <b>litros de agua usas</b> para fumigar tus ${L.fmt(m2v, 0)} m² para calcular la dosis.</div></div>` : ""}
        ${faltaPha ? `<div class="aviso ambar">${ic.alerta}<div>Escribe las <b>plantas por hectárea</b> para repartir la dosis por hectárea en cada ${cc.equipo === "tanque" ? "tanque" : "bomba"}. Mientras tanto se usa la dosis de etiqueta por tanque.</div></div>` : ""}
        ${r.avisos.filter((a) => !(generico && /no tiene dosis cargada/.test(a))).map((a) => `<div class="aviso ambar">${ic.alerta}<div>${h(a)}</div></div>`).join("")}
`;
    if (op2Ag()) pintar(htmlCalcOp2({ costoEquipo, equiposTxt, p, d, r, cc, n, generico, esTanque, haCalc, enM2, m2v, vol, equipoTxt, supTxt, msgAsesor, bloqueDosis, bloqueDatos }), "calcular");
    else pintar(`${barra(esTecnico() ? "Calcular dosis" : "Calcular para mi finca", generico ? "Sin producto elegido" : p.nombre, "#/")}
      <main class="cont">
        ${segCalc("dosis")}
        ${secOp(1, "Producto")}
        ${cajaBuscaProd("Producto", "P", "Producto, ingrediente activo o grupo químico…")}
        ${generico ? `<div class="prod-sel"><span class="mini">Sin producto: escribe tu dosis por hectárea</span><div class="seg seg-chico" role="group" aria-label="Unidad"><button data-ug="l" class="${cc.uGen !== "kg" ? "sel" : ""}">Líquido (L/ha)</button><button data-ug="kg" class="${cc.uGen === "kg" ? "sel" : ""}">Sólido (kg/ha)</button></div></div>` : `<div class="prod-sel"><span class="mini">Producto seleccionado</span><b>${h(p.nombre)}</b>
          ${p.concentracion || p.ingrediente_activo ? `<span class="mini">Concentración: <b>${h(p.concentracion || p.ingrediente_activo)}</b></span>` : ""}
          <span class="mini">${h(p.categoria || "")}${p.otra_marca ? " · otra marca" : ""}</span>
          ${esTecR && p.grupo && /(IRAC|FRAC|HRAC)/.test(p.grupo) ? `<span class="mini">Grupo químico: <b>${h(grupoTxt(p))}</b></span>` : ""}${esTecR ? viaHtml(p) : ""}
          ${cajaMecanismo(p)}${esTecR ? cajaControla(p) : ""}${cajaPropsIA(p)}</div>${esTecR ? "" : cajaQueEs(p)}`}
        ${bloqueDosis}
        ${finOp()}${secOp(2, generico ? "Tu dosis por:" : "Tu dosis de " + p.nombre + " por:")}
        ${bloqueDatos}
        ${finOp()}
        ${res && d.modo === "tanque" ? `<div class="seg" role="group" aria-label="Equipo"><button type="button" data-op2vol="${BOMBA()}" class="${cc.equipo === "bomba" ? "sel" : ""}">${ic.bomba} Bomba ${BOMBA()} L</button><button type="button" data-op2vol="${TANQUE()}" class="${cc.equipo === "tanque" ? "sel" : ""}">${ic.tanque} Tanque ${TANQUE()} L</button></div>` : ""}
        ${res ? `<section class="resultado" aria-live="polite"><div class="etq">Resultado <span class="res-en">${h(cc.modo === "plantas" ? `en ${L.fmt(n(cc.pl) || 0, 0)} plantas` : enM2 ? `en ${L.fmt(m2v || 0, 0)} m²` : `en ${L.fmt(haCalc || 0, 4)} ${haCalc === 1 ? "hectárea" : "hectáreas"}`)}</span></div>${res}${compra}</section>` : ""}
        ${generico ? "" : `<div class="acciones"><button class="btn" id="reg">Registrar aplicación</button>${d.modo === "tanque" || d.modo === "suelo_ha" ? `<button class="btn sec" id="mez">${esTecnico() ? "Enviar a la receta" : "Agregar a mi mezcla"}</button>` : `<a class="btn sec" href="#/fertilizacion/${h(ui.cultivo || "")}">Ver plan de fertilización</a>`}</div>`}
        ${avisoSeguridad()}
        ${res ? `<a class="btn wa" target="_blank" rel="noopener" href="${h(waLink(msgAsesor()))}">${ic.wa}Verificar dosis con mi asesor</a>` : ""}
        <button type="button" class="enlace op1-vaciar" id="vaciarCalc">Vaciar datos</button>
      </main>`, "calcular");
    const re = () => { const y = window.scrollY; vCalcular({}); window.scrollTo(0, y); }; // al cambiar botones o datos, la vista se queda donde estaba
    $$("[data-op2vol]").forEach((b) => b.addEventListener("click", () => { cc.vol = b.dataset.op2vol; cc.ppo = ""; re(); }));
    const cam = $("#op2Cambiar"); if (cam) cam.addEventListener("click", () => { cc.p = null; cc.d = null; cc.dha = null; guardarUI(); const t = pila[pila.length - 1], a = pila[pila.length - 2];
      if (desdeElector && a && a.h === "#/calcular") { desdeElector = false; history.back(); return; }
      try { history.replaceState(null, "", "#/calcular"); if (t && t.h.startsWith("#/calcular")) t.h = "#/calcular"; } catch (er) {} vCalcular({}); });
    conectarBuscaProd((id) => { cc.p = id; cc.d = null; cc.dha = null; cc.usarMax = false; try { history.replaceState(null, "", "#/calcular?p=" + encodeURIComponent(id)); } catch (er) {} re(); },
      (p) => !/ed[aá]fico/i.test(p.categoria || "") || /^(soli|solei)\b/i.test(p.nombre) || /enmienda/i.test(p.categoria || ""), "P",
      { simple: true, nuevo: true, extra: () => otrasMarcas().map(pOtra) });
    $$("[data-m]").forEach((b) => b.addEventListener("click", () => { cc.modo = b.dataset.m; re(); }));
    $$("[data-ug]").forEach((b) => b.addEventListener("click", () => { cc.uGen = b.dataset.ug; cc.dha = null; re(); }));
    $("#vaciarCalc").addEventListener("click", () => { Object.keys(cc).forEach((k) => delete cc[k]); guardarUI(); try { history.replaceState(null, "", "#/calcular"); } catch (er) {} window.scrollTo(0, 0); vCalcular({}); });
    $$("[data-us]").forEach((b) => b.addEventListener("click", () => {
      // al cambiar de unidad se convierte el valor escrito (ha ↔ m²)
      const nueva = b.dataset.us; if (nueva === cc.uSup) return;
      if (nueva === "m2" && n(cc.ha) !== null) { cc.m2 = String(Math.round(n(cc.ha) * 10000)); cc.aguaM2 = String(Math.round(n(cc.m2) * (n(cc.lha) || lhaRef) / 10000 * 10) / 10).replace(".", ","); cc.aguaAuto = true; }
      if (nueva === "ha" && lhaM2) cc.lha = String(Math.round(lhaM2));
      if (nueva === "ha" && n(cc.m2) !== null) cc.ha = String(Math.round(n(cc.m2) / 10000 * 10000) / 10000).replace(".", ",");
      cc.uSup = nueva; re(); }));
    $$("[data-eq]").forEach((b) => b.addEventListener("click", () => { cc.equipo = b.dataset.eq; re(); }));
    $$("[data-dm]").forEach((b) => b.addEventListener("click", () => { cc.usarMax = b.dataset.dm === "max"; cc.dha = null; re(); }));
    ["dha", "ha", "m2", "aguaM2", "pl", "vol", "lha", "ppb", "ppt", "ppo", "pha"].forEach((k) => { const el = $("#" + k); if (el) el.addEventListener("change", () => { cc[k] = el.value; if (k === "vol") cc.ppo = "";
      if (k === "dha" && n(el.value) !== null) cc.dha = String(Math.round(n(el.value) * fU * 1000) / 1000);
      // el agua sugerida al pasar a m² se recalcula con los m² hasta que el agricultor escriba la suya
      if (k === "aguaM2") cc.aguaAuto = false;
      if (k === "m2" && cc.aguaAuto && n(cc.m2) > 0) cc.aguaM2 = String(Math.round(n(cc.m2) * (n(cc.lha) || lhaRef) / 10000 * 10) / 10).replace(".", ","); re(); }); });
    if ($("#reg")) $("#reg").addEventListener("click", () => {
      const dosisUsada = cc.usarMax ? d.max : d.min;
      prefill = { equipo: vol === TANQUE() ? "tanque" : "bomba", cargas: r.bombas ? String(r.bombas).replace(".", ",") : "", actividad: p.categoria && /Fertiliz|Enmienda|Bioestim/.test(p.categoria) ? (d.modo === "tanque" ? "Fertilización foliar" : p.categoria === "Enmienda" ? "Enmienda" : "Fertilización al suelo") : p.categoria === "Herbicida" ? "Herbicida" : "Fumigación planta",
        lineas: [{ producto_id: p.id, dosis: d.modo === "tanque" ? r.porBomba : d.modo === "sitio" ? dosisUsada : dosisUsada,
          unidad: d.modo === "tanque" ? p.unidad + "/" + (vol === TANQUE() ? "tanque" : vol === BOMBA() ? "bomba" : vol + " L") : d.modo === "sitio" ? "g/planta" : "kg/ha",
          total: r.total !== undefined ? r.total : r.kgTotal !== undefined ? r.kgTotal * 1000 : null }] };
      location.hash = "#/registrar";
    });
    const mz = $("#mez"); if (mz) mz.addEventListener("click", () => {
      // pasa también el equipo y cuántos tanques o bombas se aplicarán, para calcular la compra y el costo en Mezcla
      if (r.tipo === "tanque" && r.bombas) {
        const enBombas = cc.equipo === "otro";   // un equipo de otra capacidad se convierte a bombas de BOMBA() L
        ui.vol = cc.equipo === "tanque" ? "tanque" : "bomba";
        const n = enBombas ? Math.round(r.equiposExactos * vol / BOMBA() * 10) / 10 : r.bombas;
        ui.mezclaCargas = String(n).replace(".", ","); guardarUI();
      }
      if (d.modo === "suelo_ha") { const haM = cc.modo === "plantas" ? (n(cc.pl) && n(cc.pha) ? n(cc.pl) / n(cc.pha) : null) : n(cc.ha); if (haM) { ui.mezclaHa = String(Math.round(haM * 100) / 100).replace(".", ","); guardarUI(); } }
      agregarAMezcla(p.id, cc.usarMax ? d.max : d.min);
    });
  }

  // ------------------------------------------------------------ MEZCLA
  // ------------------------------------------------------------ "¿QUÉ LE PONGO ESTA SEMANA?" (asistente en Mezcla)
  // Pregunta lo que el asesor preguntaría y arma una mezcla de hasta 4 productos: control del problema (según el manual,
  // rotando el grupo FRAC/IRAC del último producto salvo daño alto), protectante, foliar de la etapa y coadyuvante.
  const asis = () => { ui.asis = ui.asis || {}; const a = ui.asis;
    const libre = !a.cultivo && !!a.cultivoTxt; // cultivo sin manual escrito por el agricultor
    if (!libre && (!a.cultivo || !cultivo(a.cultivo))) a.cultivo = ui.cultivo && cultivo(ui.cultivo) ? ui.cultivo : (cultivos()[0] || {}).id;
    if (libre) { if (a.etapa && !ETAPAS_GEN.some((x) => x[0] === a.etapa)) a.etapa = ""; }
    else if (!etapasFert(a.cultivo).some((e) => String(e.id) === String(a.etapa))) a.etapa = (etapaActual(a.cultivo) || {}).id;
    // varios problemas y varios productos de la última aplicación (se migra el formato anterior de uno solo)
    if (!Array.isArray(a.problemas)) a.problemas = a.problema ? [a.problema] : [];
    if (!Array.isArray(a.ultimos)) a.ultimos = a.ultimo ? [a.ultimo] : [];
    delete a.problema; delete a.ultimo; delete a.problemaTxt; delete a.ultimoTxt;
    a.problemas = a.problemas.filter((id) => String(id).startsWith("x:") ? libre && (a.libres || {})[id] : (I.problemas[a.cultivo] || []).some((p) => String(p.id) === String(id)));
    if (!a.otros || typeof a.otros !== "object") a.otros = {};
    a.ultimos = a.ultimos.filter((id) => prodUlt(id, a));
    // nivel de daño por cada plaga o enfermedad (antes era uno solo para todos)
    if (!a.niveles || typeof a.niveles !== "object") { a.niveles = {}; if (a.nivel) a.problemas.forEach((id) => { a.niveles[id] = a.nivel; }); }
    delete a.nivel; return a; };
  const nivelDe = (a, id) => (a.niveles && a.niveles[id]) || "medio";
  // producto de la última aplicación: del portafolio o de otra marca (lista de la app, reportados por agricultores o escritos por él)
  const OM = window.OtrasMarcas || { lista: [], grupoDeIA: () => "", norm: (t) => String(t || "").toLowerCase(), catDeGrupo: () => "" };
  const otrasMarcas = () => { const vistos = new Set(), out = [];
    OM.lista.concat((D.otros || []).filter((x) => x.tipo !== "fertilizante").map((x) => { const grupo = x.grupo || OM.grupoDeIA(x.ingrediente_activo); return Object.assign({ id: "o:" + OM.norm(x.nombre), nombre: x.nombre, ingrediente_activo: x.ingrediente_activo, grupo, categoria: x.categoria || OM.catDeGrupo(grupo), otra_marca: true }, x.empresa ? { empresa: x.empresa } : {}, Number(x.contenido) > 0 ? { contenido: Number(x.contenido), unidad: x.contenido_unidad === "g" ? "g" : "cc", pvp: x.pvp !== null && x.pvp !== undefined && x.pvp !== "" ? Number(x.pvp) : null } : {}); }))
      .forEach((x) => { if (!vistos.has(x.id)) { vistos.add(x.id); out.push(x); } }); return out; };
  const pOtra = (x) => Object.assign({ modo_aplicacion: "tanque", unidad: "cc", activo: true }, x, { otra_marca: true });
  function prodUlt(id, a) {
    if (!String(id).startsWith("o:")) return P(id);
    return ((a || ui.asis || {}).otros || {})[id] || otrasMarcas().find((x) => x.id === id) || null;
  }
  const CAT_PROTEGER = /fungic|insectic|acaric|bacteric|cebo|nematic|herbic|desinfec/i;
  const probDe = (id) => String(id).startsWith("x:") ? ((asis().libres || {})[id] || null) : (I.c.problemas || []).find((p) => String(p.id) === String(id)) || null;
  // cultivo sin manual: etapas generales (las reglas N:K salen del nombre) y problemas escritos por el agricultor
  const ETAPAS_GEN = [["g:inicio", "Inicio / siembra"], ["g:desarrollo", "Desarrollo / crecimiento"], ["g:floracion", "Floración y cuajado"], ["g:engrose", "Engrose / llenado de fruto"]];
  const etapaNom = (id) => (etapa(id) || {}).nombre || ((ETAPAS_GEN.find((x) => x[0] === id) || [])[1]) || "";
  const RX_FERT = /fertiliz|abon|nutri|engros|llenado|desarroll|crecim|inicio|arranque|siembra|floraci|cuaj|amarill|deficien|enraiz/i;
  const libreDe = (txt) => { const t = String(txt || "").trim(), info = L.claseDeBusqueda(t);
    if (info && L.CLASES[info.clase]) return { id: "x:" + t.toLowerCase(), nombre: t, tipo: L.CLASES[info.clase].tipo === "plaga" ? "plaga" : "enfermedad", clasificacion: info.clase, cultivo_id: null };
    if (RX_FERT.test(t)) return { id: "x:" + t.toLowerCase(), nombre: t, tipo: "nutricion", clasificacion: null, cultivo_id: null };
    return null; };
  // ---- Asesoría rápida en la Opción 2: paso a paso (agricultor) y una pantalla (técnico)
  const asisCampo = (k, etiqueta, valor, ph) => `<div class="campo asis-campo">${etiqueta ? `<span>${etiqueta}</span>` : ""}<input data-t="${k}" value="${h(valor)}" placeholder="${h(ph)}" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="asis-sug" data-sug="${k}" hidden></div></div>`;
  const asisCultivos = (a) => `<div class="a2-chips">${cultivos().map((c) => `<button type="button" class="a2-ch ${String(a.cultivo) === String(c.id) ? "sel" : ""}" data-acult="${h(c.id)}">${ICONO_CULTIVO[c.id] ? `<span class="a2-ico">${ICONO_CULTIVO[c.id]}</span>` : ""}${h(c.nombre)}</button>`).join("")}${!a.cultivo && a.cultivoTxt ? `<span class="a2-ch sel">${h(a.cultivoTxt)}</span>` : ""}</div>`;
  const asisEtapas = (a) => { const ets = a.cultivo ? etapasFert(a.cultivo).map((e) => [e.id, e.nombre]) : ETAPAS_GEN;
    return `<div class="a2-chips">${ets.map(([id, n]) => `<button type="button" class="a2-ch ${String(a.etapa) === String(id) ? "sel" : ""}" data-aet="${h(id)}">${h(n)}</button>`).join("")}</div>`; };
  const NIV_TXT = { preventivo: "Prevenir", bajo: "Bajo", medio: "Medio", alto: "Alto" };
  const asisProblemas = (a, comunes) => {
    const p0 = a.pendiente && probDe(a.pendiente);
    const lista = a.cultivo ? (I.problemas[a.cultivo] || []).filter((p) => (p.tipo === "plaga" || p.tipo === "enfermedad") && !a.problemas.map(String).includes(String(p.id))).slice(0, comunes) : [];
    return `${a.problemas.length ? `<div class="a2-chips">${a.problemas.map((id) => { const p = probDe(id) || {}, nut = p.tipo === "nutricion", nv = nivelDe(a, id);
        return `<span class="a2-prob niv-${nut ? "fert" : nv}">${nut ? `<span>${h(p.nombre || "")} · fertilización</span>` : `<button type="button" data-renivel="${h(id)}" aria-label="Cambiar el nivel de daño de ${h(p.nombre || "")}">${h(p.nombre || "")} · ${NIV_TXT[nv].toLowerCase()}</button>`}<button type="button" data-quitar="problema" data-id="${h(id)}" aria-label="Quitar ${h(p.nombre || "")}">✕</button></span>`; }).join("")}</div>` : ""}
      ${p0 ? `<div class="a2-nivel" role="group" aria-label="Nivel de daño"><span>¿Cuánto daño tiene <b>${h(p0.nombre)}</b>?</span>
        <div class="a2-nivel-bts">${["preventivo", "bajo", "medio", "alto"].map((n) => `<button type="button" class="niv-${n}" data-nv="${n}">${NIV_TXT[n]}</button>`).join("")}</div><button type="button" class="enlace" data-nv="">Cancelar</button></div>` : ""}
      ${asisCampo("problema", "", "", a.cultivo ? "Busca plaga o enfermedad…" : "Escribe la plaga, enfermedad o fertilización…")}
      ${lista.length && !p0 ? `<span class="mini">Del manual de ${h((cultivo(a.cultivo) || {}).nombre || "")}</span><div class="a2-chips">${lista.map((p) => `<button type="button" class="a2-ch" data-aprob="${h(p.id)}">${h(p.nombre)}</button>`).join("")}</div>` : ""}`; };
  const asisArea = (a) => { const haA = Number(String(a.ha || "").replace(",", ".")), menos = haA > 0 && haA < 1;
    return `<div class="grid2"><label class="campo">Hectáreas a aplicar<input data-a="ha" inputmode="decimal" value="${h(a.ha || "")}" placeholder="Ej. 0,5">${menos ? `<small class="conv-m2">${h(L.fmt(haA, 4))} ha = ${h(L.fmt(haA * 10000, 0))} m²</small>` : ""}</label>
      ${menos ? `<label class="campo"><span>Bombas de ${BOMBA()} L usadas <button type="button" class="info-i" data-info="Escribe cuántas bombas de ${BOMBA()} L gastas para fumigar bien toda la superficie (ej. 10 bombas). Con eso la app calcula la dosis de cada producto por bomba y cuánto comprar." aria-label="Ayuda">i</button></span><input data-a="bombas" inputmode="decimal" value="${h(a.bombas || "")}" placeholder="Ej. 10"></label>`
        : `<label class="campo"><span>Tanques de ${TANQUE()} L por ha <button type="button" class="info-i" data-info="Escribe cuántos tanques de ${TANQUE()} L gastas para fumigar bien una hectárea (ej. 2 tanques = 400 L por ha). Con eso la app calcula la dosis de cada producto por tanque y cuánto comprar." aria-label="Ayuda">i</button></span><input data-a="porHa" inputmode="decimal" value="${h(a.porHa || "")}" placeholder="Ej. 2"></label>`}</div>
      ${menos ? `<label class="campo">Total de plantas <input data-a="plantas" inputmode="numeric" value="${h(a.plantas || "")}" placeholder="Ej. 800"></label>` : `<label class="campo">Plantas por ha <input data-a="pha" inputmode="numeric" value="${h(a.pha || "")}" placeholder="Ej. 1600"></label>`}`; };
  const asisUltima = (a) => `${asisCampo("ultimo", "", "", a.ultimos.length ? "Agregar otro producto…" : "Ej. Score, Engeo")}
      ${a.ultimos.length ? `<div class="asis-chips">${a.ultimos.map((id) => { const x = prodUlt(id, a) || {}, nom = (x.nombre || "") + (x.otra_marca ? (x.grupo ? " · " + x.grupo : " · otra marca") : ""); return `<span class="asis-chip">${h(nom)}<button type="button" data-quitar="ultimo" data-id="${h(id)}" aria-label="Quitar ${h(nom)}">✕</button></span>`; }).join("")}</div>` : ""}
      <label class="campo">Fecha de esa aplicación<input data-a="fecha" type="date" value="${h(a.fecha || "")}"></label>`;
  const areaTxt = (a) => { const ha = Number(String(a.ha || "").replace(",", ".")); if (!(ha > 0)) return "";
    return [L.fmt(ha, 2) + " ha", ha < 1 ? (a.bombas ? L.fmt(Number(String(a.bombas).replace(",", "."))) + " bombas" : "") : (a.porHa ? L.fmt(Number(String(a.porHa).replace(",", "."))) + " tanques por ha" : "")].filter(Boolean).join(" · "); };
  const plantasTxt = (a) => { const ha = Number(String(a.ha || "").replace(",", ".")); return ha > 0 && ha < 1 ? (a.plantas ? L.fmt(Number(a.plantas)) + " plantas" : "") : a.pha ? L.fmt(Number(a.pha)) + " plantas por ha" : ""; };
  // la asesoría usa los datos guardados del lote, pero primero los confirma con el agricultor
  let asisConf = null; // { cult, lote } | { cult, lote: "otro" }
  const lotesAsis = (a) => a.cultivo ? D.lotes().filter((l) => lotePropio(l) && String(l.cultivo_id) === String(a.cultivo) && Number(l.hectareas) > 0) : [];
  const datosLoteAsis = (l) => { const ha = Number(l.hectareas), tq = Number(l.tanques_ha) > 0 ? Number(l.tanques_ha) : 0, pha = phaLote(l), num = (v) => String(Math.round(v * 100) / 100).replace(".", ",");
    return { ha: num(ha), porHa: ha >= 1 && tq ? num(tq) : "", bombas: ha < 1 && tq ? num(tq * ha * TANQUE() / BOMBA()) : "", pha: ha >= 1 && pha ? String(pha) : "", plantas: ha < 1 && pha ? String(Math.round(pha * ha)) : "" }; };
  function asisTuArea(a) {
    const ls = lotesAsis(a), conf = asisConf && asisConf.cult === String(a.cultivo) ? asisConf.lote : null;
    if (!ls.length || conf === "otro") return { listo: true, html: asisArea(a) };
    const l = ls.find((x) => String(x.id) === String(conf || ui.asisLote)) || ls[0], x = datosLoteAsis(l), chico = Number(l.hectareas) < 1;
    const fila = (t, v) => `<div><span>${t}</span><b>${v ? h(v) : "Falta"}</b></div>`;
    const datos = `<div class="a2-lote">${fila("Superficie", x.ha + " ha")}${chico ? fila(`Bombas de ${BOMBA()} L`, x.bombas) + fila("Plantas en total", x.plantas) : fila(`Tanques de ${TANQUE()} L por ha`, x.porHa) + fila("Plantas por ha", x.pha)}</div>`;
    // si al lote le falta un dato, se deja escribirlo en el mismo paso
    const falta = chico ? !x.bombas || !x.plantas : !x.porHa || !x.pha;
    if (conf && falta) return { listo: true, html: `<span class="mini">Datos de <b>${h(l.nombre)}</b>. Completa lo que falta.</span>${asisArea(a)}` };
    if (conf) return { listo: true, html: `<span class="mini">Usando los datos de <b>${h(l.nombre)}</b></span>${datos}<button type="button" class="enlace" data-lconf="otro">Cambiar datos</button>` };
    return { listo: false, html: `<span class="mini">¿Es para este lote? Revisa que los datos estén bien.</span>
      ${ls.length > 1 ? `<div class="a2-chips">${ls.map((y) => `<button type="button" class="a2-ch ${y === l ? "sel" : ""}" data-lsel="${h(y.id)}">${h(y.nombre)}</button>`).join("")}</div>` : `<b>${h(l.nombre)}</b>`}
      ${datos}<button type="button" class="btn" data-lconf="${h(l.id)}">${falta ? "Sí, completar lo que falta" : "Sí, usar estos datos"}</button>
      <button type="button" class="btn sec" data-lconf="otro">No, cambiar datos</button>` };
  }
  // agricultor: un paso a la vez
  const PASOS_ASIS = ["Cultivo", "Etapa", "Problema", "Tu área"];
  function asisPasos() {
    const a = asis(), n = Math.min(4, Math.max(1, Number(ui.asisPaso) || 1)), cNom = (cultivo(a.cultivo) || {}).nombre || a.cultivoTxt || "";
    const area = n === 4 ? asisTuArea(a) : null;
    const cuerpo = n === 1 ? `<h2 class="a2-preg">¿Qué cultivo tienes?</h2>${asisCultivos(a)}${asisCampo("cultivo", "¿Otro cultivo?", a.cultivoTxt || "", "Escribe el nombre de tu cultivo")}`
      : n === 2 ? `<h2 class="a2-preg">¿En qué etapa está?</h2>${asisEtapas(a)}`
      : n === 3 ? `<h2 class="a2-preg">¿Qué problema ves?</h2>${asisProblemas(a, 8)}<span class="mini">Si no ves ningún problema, toca Siguiente: te recomendamos prevención y la nutrición de la etapa.</span>`
      : `<h2 class="a2-preg">¿Cuánto vas a fumigar?</h2>${area.html}
        <details class="a2-opc" ${a.ultimos.length || a.fecha ? "open" : ""}><summary>Última aplicación <span class="mini">(opcional)</span></summary>${asisUltima(a)}</details>`;
    return `<div id="asis" class="a2">
      <div class="a2-paso"><b>Paso ${n} de 4</b> · ${PASOS_ASIS[n - 1]}</div>
      <div class="a2-barra">${PASOS_ASIS.map((_, i) => `<span class="${i < n ? "si" : ""}"></span>`).join("")}</div>
      ${n > 1 ? `<div class="a2-chips a2-resumen"><button type="button" class="a2-ch sel" data-ir="1">${h(cNom)}</button>${n > 2 && etapaNom(a.etapa) ? `<button type="button" class="a2-ch sel" data-ir="2">${h(etapaNom(a.etapa))}</button>` : ""}</div>` : ""}
      <section class="a2-caja">${cuerpo}</section>
      <div class="a2-nav">${n > 1 ? `<button type="button" class="btn sec" data-ir="${n - 1}">Atrás</button>` : ""}${n < 4 ? `<button type="button" class="btn" data-ir="${n + 1}">Siguiente</button>` : !area.listo ? "" : `<button class="btn" type="button" id="asisBtn">${esTecnico() ? "Recomendar receta" : "Ver sugerencia"}</button>`}</div>
      ${n === 4 ? `<button class="enlace" type="button" id="asisVaciar" style="align-self:center">Empezar de nuevo</button>` : ""}
      <div id="asisRes" class="a2-res"></div>
    </div>`;
  }
  // técnico: todo en una pantalla, por bloques
  function asisPantalla() {
    const a = asis(), at = areaTxt(a), ut = a.ultimos.map((id) => (prodUlt(id, a) || {}).nombre).filter(Boolean).join(" + ");
    const bloque = (n, t, html, extra) => `<section class="a2-caja" data-blq="${n}"><div class="a2-hd"><span class="a2-n">${n}</span>${t}${extra || ""}</div>${html}</section>`;
    return `<div id="asis" class="a2">
      ${bloque(1, "Cultivo y etapa", `${asisCultivos(a)}${asisCampo("cultivo", "", a.cultivoTxt || "", "¿Otro cultivo? Escríbelo")}${asisEtapas(a)}`)}
      ${bloque(2, "Problemas", asisProblemas(a, 6))}
      ${bloque(3, "Área", at && !ui.asisAreaEd ? `<div class="a2-fila"><span>${h(at)}<small>${h(plantasTxt(a) || "Sin plantas")}</small></span><button type="button" class="enlace" data-ed="asisAreaEd">Cambiar</button></div>` : asisArea(a))}
      ${bloque(4, "Última aplicación", (ut || a.fecha) && !ui.asisUltEd ? `<div class="a2-fila"><span>${h(ut || "Sin productos")}<small>${a.fecha ? h(fechaCorta(a.fecha)) : "Sin fecha"}</small></span><button type="button" class="enlace" data-ed="asisUltEd">Cambiar</button></div>` : asisUltima(a), ` <span class="mini" style="font-weight:400">(opcional)</span>`)}
      <div class="a2-nav"><button class="btn sec a2-vaciar" type="button" id="asisVaciar">Vaciar</button><button class="btn" type="button" id="asisBtn">${esTecnico() ? "Recomendar receta" : "Ver sugerencia"}</button></div>
      <div id="asisRes" class="a2-res"></div>
    </div>`;
  }
  // botones propios de la Opción 2 (se conectan antes que los del asistente)
  function conectarAsisOp2(box, a, re) {
    if (!box.classList.contains("a2")) return;
    $$("[data-ir]", box).forEach((b) => b.addEventListener("click", () => { const n = Number(b.dataset.ir);
      if (n > (Number(ui.asisPaso) || 1)) { if (n === 2 && !a.cultivo && !a.cultivoTxt) { toast("Elige tu cultivo"); return; } if (n === 3 && !a.etapa) { toast("Elige la etapa"); return; } }
      if (n === 4) asisConf = null;
      irAsis(n); }));
    function irAsis(n) { const ant = Number(ui.asisPaso) || 1, h0 = pasosRuta[claveRuta(rutaDe(location.hash))];
      if (n > ant) guardarPaso(() => { ui.asisPaso = ant; guardarUI(); re(); }); else if (h0) h0.pop();
      ui.asisPaso = n; re(); window.scrollTo(0, 0); }
    $$("[data-lsel]", box).forEach((b) => b.addEventListener("click", () => { ui.asisLote = b.dataset.lsel; re(); }));
    $$("[data-lconf]", box).forEach((b) => b.addEventListener("click", () => { const v = b.dataset.lconf, ls = lotesAsis(a);
      const l = ls.find((x) => String(x.id) === String(v === "otro" ? ui.asisLote : v)) || ls[0];
      // al confirmar se copian los datos del lote; al cambiar quedan escritos para corregirlos
      if (l && !(v === "otro" && asisConf)) Object.assign(a, datosLoteAsis(l));
      asisConf = { cult: String(a.cultivo), lote: v }; guardarUI(); re(); }));
    $$("[data-acult]", box).forEach((b) => b.addEventListener("click", () => { const v = b.dataset.acult;
      if (String(v) !== String(a.cultivo)) { a.cultivo = v; a.cultivoTxt = ""; a.etapa = ""; a.problemas = []; a.libres = {}; delete a.pendiente; }
      if (box.querySelector(".a2-paso")) irAsis(2); else re(); }));
    $$("[data-aet]", box).forEach((b) => b.addEventListener("click", () => { a.etapa = b.dataset.aet;
      if (box.querySelector(".a2-paso")) irAsis(3); else re(); }));
    $$("[data-aprob]", box).forEach((b) => b.addEventListener("click", () => { a.pendiente = Number(b.dataset.aprob); re(); }));
    // mientras escribe en Área o Última aplicación, el bloque queda abierto (se resume al recomendar)
    $$("[data-blq='3'] input, [data-blq='4'] input", box).forEach((el) => el.addEventListener("focus", () => { ui[el.closest("[data-blq]").dataset.blq === "3" ? "asisAreaEd" : "asisUltEd"] = true; }));
    $$("[data-ed]", box).forEach((b) => b.addEventListener("click", () => { ui[b.dataset.ed] = true; re(); }));
    const v = $("#asisVaciar", box); if (v) v.addEventListener("click", () => { delete pasosRuta[claveRuta(rutaDe(location.hash))]; ui.asisPaso = 1; ui.asisAreaEd = false; ui.asisUltEd = false; });
    const r = $("#asisBtn", box); if (r) r.addEventListener("click", () => { ui.asisAreaEd = false; ui.asisUltEd = false; guardarUI();
      setTimeout(() => { const res = $("#asisRes"); if (res && res.innerHTML) res.scrollIntoView({ behavior: "smooth", block: "start" }); }, 50); });
  }
  function asistenteSemana(abierto) {
    if (op2Ses()) return esTecnico() ? asisPantalla() : asisPasos();
    const a = asis();
    const chips = (ids, nom, k) => ids.length ? `<div class="asis-chips">${ids.map((id) => `<span class="asis-chip">${h(nom(id))}<button type="button" data-quitar="${k}" data-id="${h(id)}" aria-label="Quitar ${h(nom(id))}">✕</button></span>`).join("")}</div>` : "";
    const campo = (k, etiqueta, valor, ph) => `<div class="campo asis-campo"><span>${etiqueta}</span><input data-t="${k}" value="${h(valor)}" placeholder="${h(ph)}" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="asis-sug" data-sug="${k}" hidden></div></div>`;
    return `<details class="card" id="asis" ${abierto || ui.asisAbierto ? "open" : ""} style="gap:10px">
      <summary style="cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:16px">¿Qué le pongo esta semana?</b><span class="mini">Asesoría rápida</span></summary>
      <span class="mini">Escribe los datos y te sugerimos qué mezclar, como lo haría tu asesor.</span>
      <div class="grid2">${campo("cultivo", "Cultivo", (cultivo(a.cultivo) || {}).nombre || a.cultivoTxt || "", "Ej. Cacao, brócoli")}${campo("etapa", "Etapa", etapaNom(a.etapa), "Ej. Floración")}</div>
      ${campo("problema", "¿Problema a tratar? <details class=\"info-i\"><summary aria-label=\"Más información\">i</summary><span>Agrega todos los problemas que quieres tratar: plagas, enfermedades, fertilización, etc. Escribe uno y toca la sugerencia; luego agrega otro.</span></details>", "", a.problemas.length ? "Agregar otro problema…" : "Ej. monilia, ácaros… (vacío: solo prevención)")}
      ${a.pendiente && probDe(a.pendiente) ? `<div class="asis-nivel" role="group" aria-label="Nivel de daño"><span>¿Qué nivel de daño tiene <b>${h(probDe(a.pendiente).nombre)}</b>?</span>
        <div class="asis-nivel-bts">${["preventivo", "bajo", "medio", "alto"].map((n) => `<button type="button" class="niv-${n}" data-nv="${n}">${n[0].toUpperCase() + n.slice(1)}</button>`).join("")}<button type="button" class="enlace" data-nv="">Cancelar</button></div></div>` : ""}
      ${a.problemas.length ? `<div class="asis-chips">${a.problemas.map((id) => { const nom = (probDe(id) || {}).nombre || "", nv = nivelDe(a, id);
        if ((probDe(id) || {}).tipo === "nutricion") return `<span class="asis-chip"><span style="padding:0 4px">${h(nom)} <i class="niv-txt">(fertilización)</i></span><button type="button" data-quitar="problema" data-id="${h(id)}" aria-label="Quitar ${h(nom)}">✕</button></span>`;
        return `<span class="asis-chip"><button type="button" class="asis-renivel" data-renivel="${h(id)}" aria-label="Cambiar el nivel de daño de ${h(nom)}">${h(nom)} <i class="niv-txt niv-${nv}">(${nv})</i></button><button type="button" data-quitar="problema" data-id="${h(id)}" aria-label="Quitar ${h(nom)}">✕</button></span>`; }).join("")}</div>` : ""}
      ${(() => { const haA = Number(String(a.ha || "").replace(",", ".")), menos = haA > 0 && haA < 1;
        return `<div class="grid2"><label class="campo">Hectáreas a aplicar (ha)<input data-a="ha" inputmode="decimal" value="${h(a.ha || "")}" placeholder="Ej. 0,5">${menos ? `<small class="conv-m2">${h(L.fmt(haA, 4))} ha = ${h(L.fmt(haA * 10000, 0))} m²</small>` : ""}</label>
        ${menos ? `<label class="campo"><span>Bombas de ${BOMBA()} L usadas <button type="button" class="info-i" data-info="Escribe cuántas bombas de ${BOMBA()} L gastas para fumigar bien toda la superficie (ej. 10 bombas). Con eso la app calcula la dosis de cada producto por bomba y cuánto comprar." aria-label="Ayuda">i</button></span><input data-a="bombas" inputmode="decimal" value="${h(a.bombas || "")}" placeholder="Ej. 10"></label>`
          : `<label class="campo"><span>Tanques de ${TANQUE()} L por ha <button type="button" class="info-i" data-info="Escribe cuántos tanques de ${TANQUE()} L gastas para fumigar bien una hectárea (ej. 2 tanques = 400 L por ha). Con eso la app calcula la dosis de cada producto por tanque y cuánto comprar." aria-label="Ayuda">i</button></span><input data-a="porHa" inputmode="decimal" value="${h(a.porHa || "")}" placeholder="Ej. 2"></label>`}</div>
        ${menos ? `<label class="campo">Total de plantas <input data-a="plantas" inputmode="numeric" value="${h(a.plantas || "")}" placeholder="Ej. 800"></label>` : `<label class="campo">Plantas por ha <input data-a="pha" inputmode="numeric" value="${h(a.pha || "")}" placeholder="Ej. 1600"></label>`}`; })()}
      ${campo("ultimo", "Productos de la última aplicación", "", a.ultimos.length ? "Agregar otro producto…" : "Ej. Score, Engeo (vacío si no recuerdas)")}
      ${chips(a.ultimos, (id) => { const x = prodUlt(id, a) || {}; return (x.nombre || "") + (x.otra_marca ? (x.grupo ? " · " + x.grupo : " · otra marca") : ""); }, "ultimo")}
      <label class="campo">Fecha de esa aplicación<input data-a="fecha" type="date" value="${h(a.fecha || "")}"></label>
      <div class="acciones"><button class="btn" type="button" id="asisBtn">${esTecnico() ? "Recomendar receta" : "Ver sugerencia"}</button><button class="btn sec chico" type="button" id="asisVaciar">Vaciar</button></div>
      <div id="asisRes" style="display:flex;flex-direction:column;gap:8px"></div>
    </details>`;
  }
  const segVolAsis = () => `<div class="seg" role="group" aria-label="Equipo"><button type="button" data-avol="bomba" class="${ui.vol === "bomba" ? "sel" : ""}">Bomba ${BOMBA()} L</button><button type="button" data-avol="tanque" class="${ui.vol === "tanque" ? "sel" : ""}">Tanque ${TANQUE()} L</button></div>`;
  // sugerencias mientras escribe: nombre que empieza o contiene lo escrito (con errores de escritura, vía fonética)
  function opcionesAsis(k, txt) {
    const a = asis(), norm = (t) => L.fonetica(t), t = norm(txt);
    const filtrar = (lista, nom, sub) => { const ws = t.split(" ").filter(Boolean);
      return lista.filter((x) => !t || ws.every((w) => { const tx = norm(nom(x) + " " + (sub ? sub(x) : "")); return tx.split(" ").some((v) => v.startsWith(w) || v.includes(w)) || tokCoincide(w, tx); }))
        .sort((x, y) => (norm(nom(y)).startsWith(t) ? 1 : 0) - (norm(nom(x)).startsWith(t) ? 1 : 0)); };
    if (k === "cultivo") { const r = filtrar(cultivos(), (c) => c.nombre).map((c) => ({ v: c.id, t: c.nombre, s: "Manual técnico" }));
      return r.concat(txt.trim().length >= 3 && !r.some((o) => norm(o.t) === t) ? [{ v: "txt:" + txt.trim(), t: `Usar «${txt.trim()}»`, s: "Cultivo sin manual: control del problema y fertilización con la línea Soli" }] : []); }
    if (k === "etapa") return a.cultivo ? filtrar(etapasFert(a.cultivo), (e) => e.nombre).map((e) => ({ v: e.id, t: e.nombre })) : filtrar(ETAPAS_GEN, (e) => e[1]).map((e) => ({ v: e[0], t: e[1] }));
    if (k === "problema" && !a.cultivo) { // cultivo sin manual: se clasifica lo escrito (plaga, hongo o fertilización)
      if (!t) return []; const x = libreDe(txt);
      return x ? [{ v: x.id + "|" + txt.trim(), t: txt.trim(), s: x.tipo === "nutricion" ? "Fertilización" : (CLS_NOM[x.clasificacion] || x.clasificacion) }] : []; }
    if (k === "problema") {
      const lista = (I.problemas[a.cultivo] || []).filter((p) => (p.tipo === "plaga" || p.tipo === "enfermedad") && !a.problemas.map(String).includes(String(p.id)));
      let r = filtrar(lista, (p) => p.nombre, (p) => p.clasificacion || "");
      if (t && !r.length) r = L.interpretarConsulta(txt + " " + ((cultivo(a.cultivo) || {}).nombre || ""), I.c).problemas.filter((p) => lista.includes(p));
      return r.map((p) => ({ v: p.id, t: p.nombre, s: p.tipo === "plaga" ? "Plaga" : "Enfermedad" }));
    }
    if (k === "ultimo") {
      if (!t) return [];
      const lista = (I.c.productos || []).filter((p) => p.activo !== false && !a.ultimos.map(String).includes(String(p.id)));
      const propios = filtrar(lista, (p) => p.nombre, (p) => [p.ingrediente_activo, p.grupo].filter(Boolean).join(" ")).map((p) => ({ v: p.id, t: p.nombre, s: [p.categoria, p.grupo].filter(Boolean).join(" · ") }));
      const otras = filtrar(otrasMarcas().filter((x) => !a.ultimos.includes(x.id)), (x) => x.nombre, (x) => x.ingrediente_activo || "").map((x) => ({ v: x.id, t: x.nombre, s: "Otra marca · " + ([x.ingrediente_activo, x.grupo].filter(Boolean).join(" · ") || "ingrediente activo por confirmar") }));
      const exacto = propios.concat(otras).some((o) => norm(o.t) === t);
      return propios.slice(0, 4).concat(otras.slice(0, 4)).slice(0, 5).concat(!exacto && txt.trim().length >= 3 ? [{ v: "nuevo:" + txt.trim(), t: `Agregar «${txt.trim()}»`, s: "Producto de otra marca que no está en la lista" }] : []);
    }
    return [];
  }
  // plantas por ha de la asesoría: con menos de 1 ha se escribe el total de plantas
  const phaAsis = (a) => { const ha = Number(String(a.ha || "").replace(",", ".")); return ha > 0 && ha < 1 ? (Number(a.plantas) > 0 ? Number(a.plantas) / ha : 0) : Number(a.pha) || 0; };
  function recomendarSemana(agregarFert) {
    const a = asis(), prs = a.problemas.map(probDe).filter(Boolean);
    // técnico: la nutrición entra en la receta solo si la pidió (o la añade desde el aviso); si no, se le sugiere el plan
    const conFert = !esTecnico() || !!agregarFert || prs.some((pr) => pr.tipo === "nutricion");
    const ults = a.ultimos.map((id) => prodUlt(id, a)).filter(Boolean), avisos = [], items = [];
    ults.filter((x) => x.otra_marca && !x.grupo).forEach((x) => avisos.push(`No conocemos el ingrediente activo de <b>${h(x.nombre)}</b>, así que no se pudo evitar repetir su grupo químico. Si lo ves en la etiqueta, agrégalo de nuevo con el ingrediente activo.`));
    const codigos = (p) => L.codigosGrupo(p && p.grupo).filter((c) => /^(FRAC|IRAC) /.test(c) && !/^FRAC M/.test(c));
    const ultCod = [...new Set(ults.flatMap(codigos))], repite = (p) => codigos(p).some((c) => ultCod.includes(c));
    const ya = (p) => items.find((x) => x.p.id === p.id);
    const usable = (p) => p && p.activo !== false && !p.no_sugerir;
    const poner = (p, dosis, motivo) => { const x = ya(p); if (x) { if (!x.motivo.includes(motivo)) x.motivo += " · " + motivo; return true; }
      if (!usable(p) || items.length >= 4) return false; items.push({ p, dosis: dosis !== null && dosis !== undefined ? Number(dosis) : L.dosisDe(p).min, motivo }); return true; };
    const multisitio = (p) => L.esMultisitio(p) || /preventiv/i.test(p.categoria || "");
    const evitados = new Set();
    // multisitio preventivo más eficiente según el tipo de hongo: oomicetos y bacterias → cobre > mancozeb > clorotalonil;
    // ascomicetos, basidiomicetos y deuteromicetos → clorotalonil > mancozeb > cobre; cenicilla / oídio → azufre primero
    const multiDe = (pr) => { const cls = L.clasesDe(pr.clasificacion), oo = cls.some((k) => k === "Oomiceto" || k === "Bacteria"), oidio = /cenicill|o[ií]dio/i.test(pr.nombre);
      const ord = (oidio ? ["M02"] : []).concat(oo ? ["M01", "M03", "M05"] : ["M05", "M03", "M01"]);
      const lista = (I.c.productos || []).filter((p) => usable(p) && /fungic|bacteric/i.test(p.categoria || "") && L.esMultisitio(p));
      const pos = (p) => { const c = L.codigosGrupo(p.grupo).map((x) => x.replace(/^FRAC /, "")); const k = ord.findIndex((m) => c.includes(m)); return k < 0 ? 99 : k + (c.length > 1 ? 0.5 : 0); };
      return lista.filter((p) => pos(p) < 99).sort((a, b) => pos(a) - pos(b) || a.nombre.localeCompare(b.nombre))[0] || null; };
    // productos para el problema, del más eficiente al menos: primero los del manual (orden del asesor), luego el portafolio por grupo
    const opcionesDe = (pr) => { const recs = (I.recs[pr.id] || []).map((r) => ({ p: P(r.producto_id), dosis: r.dosis_min, manual: true })).filter((x) => usable(x.p));
      const cls = L.clasesDe(pr.clasificacion)[0], gr = L.gruposDelProblema(pr);
      // del portafolio, como en el buscador del inicio: sin tratamientos de semilla, líneas de otros cultivos (Flora, rosas, arroz)
      // ni desinfectantes de suelo, salvo que el problema sea de raíz o suelo
      const deSuelo = /ra[ií]z|suelo|cuello|damping|semiller/i.test(pr.nombre + " " + (pr.descripcion || ""));
      const apto = (p) => usable(p) && !/tratamiento de semilla|\brosas?\b|\barroz\b/i.test((p.control || "") + " " + (p.nota || "")) && !/\bflora\b/i.test(p.nombre) && (deSuelo || !/desinfecci[oó]n de suelo/i.test(p.categoria || "") && !/hongos del suelo|semilla/i.test(p.control || ""));
      const port = cls && L.CLASES[cls] && gr.length ? L.rankearPorClase({ clase: cls, grupos: gr }, (I.c.productos || []).filter(apto)).map((x) => ({ p: x.p, dosis: null, manual: false }))
        .sort((x, y) => (L.dosisDe(x.p).min === null ? 1 : 0) - (L.dosisDe(y.p).min === null ? 1 : 0)) : []; // del portafolio, primero los que tienen dosis cargada
      return recs.concat(port.filter((x) => !recs.some((y) => y.p.id === x.p.id))); };
    const especifico = (x) => !L.esMultisitio(x.p);
    // riesgo de hongos de la etapa (o de las etapas sanitarias que le corresponden); sin dato: floración y cuajado se toman como de riesgo alto
    const RANGO = { bajo: 1, medio: 2, ligero: 2, alto: 3 };
    const riesgoEtapa = (eid) => { const e = etapa(eid); if (!e) return null; if (e.riesgo_hongos) return e.riesgo_hongos;
      const rs = (e.plan_etapas || []).map((x) => (etapa(x) || {}).riesgo_hongos).filter(Boolean).sort((x, y) => RANGO[y] - RANGO[x]);
      return rs[0] || (/flor|cuaj/i.test(e.nombre) ? "alto" : null); };
    const prevs = prs.filter((pr) => nivelDe(a, pr.id) === "preventivo");
    if (prevs.length) avisos.push(`Sin daño visible en ${h(prevs.map((p) => p.nombre).join(", "))}: recomendación <b>preventiva</b>. Si aparece el problema, vuelve a consultar con el nivel de daño.`);
    const prsC = prs.filter((pr) => pr.tipo === "plaga" || pr.tipo === "enfermedad");
    prsC.forEach((pr) => {
      const nv = nivelDe(a, pr.id), enf = pr.tipo === "enfermedad", ops = opcionesDe(pr).filter(especifico);
      // preventivo: plagas solo monitoreo; enfermedades un multisitio y, si la etapa es de riesgo alto de hongos, un sistémico que rote el grupo
      if (nv === "preventivo") {
        if (!enf) { avisos.push(`<b>${h(pr.nombre)}</b> (preventivo): no se recomienda insecticida sin la plaga presente. <b>Monitorea</b> cada semana (envés de hojas, brotes, flores y frutos; trampas si las tienes) y aplica solo cuando aparezca.`); return; }
        const m0 = multiDe(pr); if (m0) poner(m0, null, `Preventivo multisitio para ${pr.nombre}`);
        if (riesgoEtapa(a.etapa) === "alto") { const sis = ops.find((x) => !repite(x.p) && !ya(x.p));
          if (sis) { poner(sis.p, sis.dosis, `Sistémico preventivo para ${pr.nombre}: etapa de riesgo alto de hongos`); avisos.push(`La etapa <b>${h((etapa(a.etapa) || {}).nombre || "")}</b> es de riesgo alto de hongos: al multisitio se suma un sistémico preventivo para ${h(pr.nombre)}.`); } }
        return;
      }
      if (!ops.length) { if (enf && nv !== "bajo") { const m0 = multiDe(pr); if (m0) poner(m0, null, `Preventivo multisitio para ${pr.nombre}`); } return; }
      let main;
      if (nv === "alto") {
        // daño alto: el más eficiente aunque repita el grupo de la última fumigación (por la urgencia)
        main = ops[0];
        if (repite(main.p)) avisos.push(`Daño <b>alto</b> en ${h(pr.nombre)}: por la urgencia se recomienda <b>${h(main.p.nombre)}</b>, el más eficiente, aunque repite el grupo ${h(codigos(main.p).filter((c) => ultCod.includes(c)).join(", "))} de la última fumigación. <b>En la siguiente aplicación rota</b> a otro grupo químico.`);
      } else {
        // daño medio o bajo: se prioriza la rotación: el más eficiente que no repite el grupo de la última fumigación
        main = ops.find((x) => !repite(x.p) && !ya(x.p)) || ops.find((x) => !repite(x.p));
        if (main && ops[0] !== main && repite(ops[0].p)) codigos(ops[0].p).filter((c) => ultCod.includes(c)).forEach((c) => evitados.add(c));
        if (main && !main.manual && pr.cultivo_id) avisos.push(`Para ${h(pr.nombre)} las opciones del manual repiten el grupo de la última fumigación; se eligió <b>${h(main.p.nombre)}</b> (${h(codigos(main.p).join(" + "))}) del portafolio para rotar.`);
        if (!main) { main = ops[0]; avisos.push(`Para ${h(pr.nombre)} no hay otro grupo disponible: <b>${h(main.p.nombre)}</b> repite el grupo de la última fumigación. Consulta con tu asesor para rotar.`); }
      }
      poner(main.p, main.dosis, `${enf ? "Fungicida específico" : "Control"} para ${pr.nombre} (daño ${nv})`);
      // enfermedad con daño alto o medio: además un preventivo multisitio (el más eficiente para ese tipo de hongo)
      if (enf && nv !== "bajo") { const m0 = multiDe(pr); if (m0) poner(m0, null, `Preventivo multisitio para ${pr.nombre} (daño ${nv})`); }
    });
    if (evitados.size) avisos.push(`Se evitó repetir el grupo ${h([...evitados].join(", "))} de la última fumigación para prevenir resistencia.`);
    const prev = (I.problemas[a.cultivo] || []).find((p) => /amplio espectro|multisitio/i.test(p.clasificacion || ""));
    const protect = (prev ? (I.recs[prev.id] || []).map((r) => P(r.producto_id)) : []).concat([(I.c.productos || []).find((p) => /daconil/i.test(p.nombre))]).filter((p) => p && multisitio(p));
    if (!prsC.length && a.cultivo) {
      const plan = planDe(a.etapa).map((x) => ({ x, p: P(x.producto_id) })).filter((y) => y.p && !/coadyuv|fertiliz|bioestim/i.test(y.p.categoria || ""));
      const elegidos = plan.filter((y) => !repite(y.p)).slice(0, 2);
      elegidos.forEach((y) => poner(y.p, y.x.dosis_tanque, "Plan sanitario de la etapa"));
      if (!elegidos.length && protect[0]) poner(protect[0], null, "Prevención de hongos (multisitio)");
    }
    const fol = (I.fert[a.etapa] || []).find((f) => f.tipo === "foliar" && P(f.producto_id));
    if (fol && conFert) poner(P(fol.producto_id), fol.dosis_tanque, "Nutrición foliar de la etapa");
    const coad = ((planDe(a.etapa) || []).map((x) => ({ x, p: P(x.producto_id) })).find((y) => y.p && /coadyuv/i.test(y.p.categoria || ""))) || null;
    const coadP = coad ? coad.p : (I.c.productos || []).find((p) => /silwet/i.test(p.nombre) && p.activo !== false);
    if (coadP && items.length) poner(coadP, coad ? coad.x.dosis_tanque : null, "Coadyuvante: mejora la cobertura");
    if (prs.length > 2 && items.length >= 4) avisos.push("La mezcla llegó al máximo de 4 productos; si falta controlar algún problema, consúltalo con tu asesor.");
    if (a.fecha) { const hoy = new Date(), dias = Math.round((new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - new Date(a.fecha + "T00:00:00")) / 864e5); // días calendario
      if (dias >= 0 && dias < 7) avisos.push(prs.some((pr) => nivelDe(a, pr.id) === "alto") ? `Aplicaste hace ${dias} día(s); con daño alto puedes aplicar, pero respeta el máximo de aplicaciones de la etiqueta.` : `Aplicaste hace ${dias} día(s): espera al menos 7 días entre aplicaciones, salvo que el daño sea alto.`); }
    // plan de fertilización de la etapa fenológica: lo que va al suelo (y enmiendas) se recomienda aparte de la mezcla
    const fert = (I.fert[a.etapa] || []).filter((f) => prodFert(f.producto_id) && (f.tipo === "suelo" || f.tipo === "enmienda" || (f.tipo === "foliar" && !ya(P(f.producto_id))))).sort((x, y) => (x.orden || 0) - (y.orden || 0));
    // cultivo sin manual: fertilización solo si escribió algo de fertilización; mezcla de la línea Soli con la dosis de etiqueta por aplicación
    let fertLibre = null;
    const nut = prs.filter((pr) => pr.tipo === "nutricion");
    if (!a.cultivo && (nut.length || (esTecnico() && a.etapa))) {
      const nomEt = etapaNom(a.etapa) || nut.map((x) => x.nombre).join(" "), regla = L.reglaDeEtapa(nomEt, null) || L.reglaDeEtapa("desarrollo", null);
      const solis = candidatosFert(I.c).filter((x) => x.soli), masa = Number(aj("dosis_soli_kg_ha", 150)) || 150;
      let mz = L.mezclaPorRegla(regla, masa, solis, null); const ajC = mz ? ajustarCosto(regla, masa, mz, 0, null, I.c) : null; if (ajC) mz = ajC.mezcla;
      if (mz) fertLibre = { regla, etapa: nomEt, masa, items: mz.items.map((x) => ({ p: prodFert(x.id), kgHa: x.kgHa })).filter((x) => x.p), aporte: mz.aporte, ratio: mz.ratio, costo: ajC ? ajC.info : null };
    }
    return { items, avisos, prs, fert, fertLibre, conFert };
  }
  // asesoría rápida: resumen de la fertilización al suelo de la etapa (total de sacos y g por planta), elemento, balance y propósito;
  // el técnico además ve el cuadro de aportes en un desplegable
  function cajaEtapaAsis(e, ha, pha) {
    const cul = cultivo(e.cultivo_id); if (!cul || !I.req[e.id]) return { arriba: "", abajo: "" };
    const q = resumenSuelo(e, cul); if (!q || !q.lista.length) return { arriba: "", abajo: "" };
    const a = q.aporte, rg = q.regla, tec = esTecnico(), haN = ha > 0 ? ha : 1, tot = q.masa + q.mg, varios = q.lista.length > 1;
    const okMayor = !rg || (!rg.mayor ? !rg.pnMin || (a.n > 0 ? a.p / a.n : 99) >= rg.pnMin - 1e-6 : a[q.mayor] > 0 && q.mayor === rg.mayor || a[rg.mayor] >= a[q.mayor] - 1e-6);
    const okRatio = !rg || (isFinite(q.ratio) && q.ratio >= rg.min - 1e-6 && q.ratio <= rg.max + 1e-6);
    const pk = a.k > 0 ? a.p / a.k : a.p > 0 ? Infinity : 0, okPK = !rg || !rg.pkMin || (pk >= rg.pkMin - 1e-6 && pk <= rg.pkMax + 1e-6), okBal = okRatio && okPK;
    // el agricultor solo ve el ✓ (la sugerencia de la app cumple la regla); el técnico ve también si no cumple
    const chk = (ok, si, no) => rg && rg.porReq ? "" : ok ? `<span class="a2-ok">✓ ${si}</span>` : tec ? `<span class="a2-al">⚠ ${no}</span>` : "";
    const tile = (t, v, extra) => `<div class="a2-dato"><span>${t}</span><b>${v}</b>${extra || ""}</div>`;
    const tiles = `<div class="grid2">${tile("Elemento más presente", NOMBRE_EL[q.mayor], tec ? chk(okMayor, "Es el que pide la etapa", "Revisa la regla de la etapa") : "")}${rg && rg.pkMin ? tile("Relación N:P:K", txtNPK(a), chk(okBal, "Mezcla balanceada", "Mezcla NO balanceada")) : tile("Relación N:K", txtRatio(q.ratio), chk(okBal, "Mezcla balanceada", "Mezcla NO balanceada"))}</div>${tec ? avisoKMg(a) : ""}`;
    const prop = propositoDe(cul.id, e.nombre);
    const propHtml = prop ? `<div class="a2-prop">${ic.hoja}<div><b>${tec ? "Propósito de la mezcla" : "¿Para qué sirve esta mezcla?"}</b><span>${h(prop)}</span></div></div>` : "";
    const arriba = `<div class="a2-fert-res"><small>${h(e.nombre)} · ${ha > 0 ? "para " + L.fmt(ha, 2) + " ha" : "por hectárea"} en cada aplicación</small>
      <b>Total: ${h(sacosTxt(tot * haN))} de ${varios ? "mezcla de fertilizantes" : "fertilizante"}</b>
      <span class="a2-gpl">${pha > 0 ? `${varios ? "Mezclar los fertilizantes recomendados y aplicar" : "Aplicar"} <b>${g10(tot * 1000 / pha)} g por planta</b>` : "Escribe las plantas por ha para saber los gramos por planta"}</span></div>`;
    const abajo = tec ? `${propHtml}<details class="a2-aportes"><summary>Cuadro de aportes</summary>${cajaEtapa(q, ha, pha, cul.id, true)}${tiles}</details>`
      : `<div class="a2-caja a2-bal">${tiles}${propHtml}</div>`;
    return { arriba, abajo };
  }
  function fertAsis(r, a) {
    if (!a.cultivo) { const fl = r.fertLibre; if (!fl) return "";
      const ha = Number(String(a.ha || "").replace(",", ".")), pha = phaAsis(a), tot = fl.items.reduce((s0, x) => s0 + x.kgHa, 0), g = pha > 0 ? g10(tot * 1000 / pha) : 0;
      return `<div class="etq">Fertilización al suelo · ${h(fl.etapa)}</div>
        ${fl.items.map((x) => `<div class="item" style="cursor:default"><div class="tx"><b>${h(x.p.nombre)} <span class="pill verde" style="font-size:11px">Al suelo</span></b><span>${L.fmt(x.kgHa)} kg/ha por aplicación${ha > 0 ? " · Para " + L.fmt(ha, 2) + " ha: <b>" + h(sacosTxt(x.kgHa * ha)) + "</b>" : ""} · ${h(x.p.concentracion || "")}</span></div></div>`).join("")}
        <div class="aviso verde" style="flex-direction:column;align-items:flex-start;gap:4px"><b>Mezcla de ${L.fmt(tot)} kg/ha por aplicación${ha > 0 ? " · total " + h(sacosTxt(tot * ha)) : ""}</b>
          <span>${g ? `Mezclar los fertilizantes y aplicar <b>${g} g por planta</b>.` : "Escribe las plantas para saber los gramos por planta."} Aporta N ${L.fmt(fl.aporte.n, 1)} · P₂O₅ ${L.fmt(fl.aporte.p, 1)} · K₂O ${L.fmt(fl.aporte.k, 1)} kg/ha.</span>
          <span class="mini">Cultivo sin manual: dosis de etiqueta de la línea Soli (${L.fmt(fl.masa)} kg/ha por aplicación), repartida según la regla de la etapa (${h(fl.regla.texto || "")}). Ajústala con un análisis de suelo y tu asesor.</span></div>`; }
    const et = etapa(a.etapa), ha = Number(String(a.ha || "").replace(",", "."));
    if (!et) return `<div class="aviso azul" style="padding:8px 10px">${ic.alerta}<div>Escribe la <b>etapa</b> del cultivo para recomendarte también la fertilización.</div></div>`;
    if (!r.fert.length) return "";
    const eq = ui.vol === "tanque" ? "tanque" : "bomba", fv = (ui.vol === "tanque" ? TANQUE() : BOMBA()) / TANQUE();
    const cx = op2Ses() ? cajaEtapaAsis(et, ha, phaAsis(a)) : null;
    return `<div class="etq">Fertilización para la etapa ${h(et.nombre)}</div>${cx ? cx.arriba : cajaReq(et.id, a.ha)}
      ${r.fert.map((x) => { const p = prodFert(x.producto_id), dz = x.dosis_kg_ha ? Number(x.dosis_kg_ha) : null;
        const fs = dz && ha > 0 ? L.fraccionSacos(dz * ha * 1000, p) : null;
        const fol = x.tipo === "foliar", dt = x.dosis_tanque !== null && x.dosis_tanque !== undefined ? Number(x.dosis_tanque) : L.dosisDe(p).min;
        const dosis = fol ? (dt !== null && !isNaN(dt) ? L.cantidad(dt * fv, p.unidad) + " por " + eq : "Dosis: ver etiqueta") + (r.items.length >= 4 ? " · no cupo en la mezcla de 4: aplícalo en la próxima" : "") : dz ? L.fmt(dz) + " kg/ha por aplicación" : x.dosis_g_planta ? L.fmt(Number(x.dosis_g_planta)) + " g por planta" : "Dosis: ver plan";
        return `<div class="item" style="cursor:default"><div class="tx"><b>${h(p.nombre)} <span class="pill ${x.tipo === "enmienda" ? "gris" : fol ? "azul" : "verde"}" style="font-size:11px">${x.tipo === "enmienda" ? "Enmienda" : fol ? "Foliar" : "Al suelo"}</span></b><span>${h(dosis)}${fs ? " · Para " + L.fmt(ha, 2) + " ha: <b>" + h(fs.texto) + "</b>" : ""}${x.condicion ? " · " + h(x.condicion) : ""}${x.frecuencia_dias ? " · cada " + h(x.frecuencia_dias) + " días" : ""}${x.nota ? " · " + h(x.nota) : ""}</span></div></div>`; }).join("")}
      ${cx ? cx.abajo : ""}`;
  }
  // técnico que no pidió nutrición: aviso corto; el plan se abre ahí mismo y solo entra en la receta si él lo añade
  const textoSugFert = (a) => `También te sugerimos el plan de fertilización para la etapa de ${etapaNom(a.etapa).toLowerCase()} de tu cultivo.`;
  function sugFert(r, a) {
    if (!a.etapa) return `<div class="aviso azul" style="padding:8px 10px">${ic.alerta}<div>Elige la <b>etapa</b> del cultivo para sugerirte también el plan de fertilización.</div></div>`;
    if (!r.fert.length && !r.fertLibre) return "";
    return `<div class="aviso verde" style="flex-direction:column;align-items:flex-start;gap:8px"><span>${h(textoSugFert(a))}</span>
      <details style="width:100%"><summary class="btn sec chico">Ver plan de fertilización</summary><div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">${fertAsis(r, a)}
      <button type="button" class="btn chico" id="asisFert">Añadir a la receta</button></div></details></div>`;
  }
  function conectarAsistente() {
    const box = $("#asis"); if (!box) return;
    box.addEventListener("toggle", () => { ui.asisAbierto = box.open; guardarUI(); });
    const a = asis();
    const re = (foco) => { const y = window.scrollY; guardarUI(); (vistaAsis || vMezcla)(); window.scrollTo(0, y); if (foco && !$("#asis.a2")) { const el = $(`#asis [data-t="${foco}"]`); if (el) el.focus(); } };
    conectarAsisOp2(box, a, re);
    $$("[data-a]", box).forEach((el) => el.addEventListener("change", () => { a[el.dataset.a] = el.value; guardarUI();
      if (el.dataset.a === "ha") { const v = Number(String(el.value).replace(",", ".")), eq = v > 0 && v < 1 ? "bomba" : "tanque"; ui.vol = eq; guardarUI(); re(); } }));
    $$("[data-info]", box).forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); UI.avisar(b.dataset.info); }));
    // sugerencias debajo del cuadro mientras escribe; al tocar una se elige
    $$("[data-t]", box).forEach((el) => {
      const k = el.dataset.t, sug = $(`[data-sug="${k}"]`, box);
      const mostrar = () => {
        // problemas y productos: sugerencias solo cuando empieza a escribir (vacío taparía la pantalla)
        const ops = (k === "problema" || k === "ultimo") && !el.value.trim() ? [] : opcionesAsis(k, el.value).slice(0, 6);
        sug.innerHTML = ops.map((o) => `<button type="button" data-v="${h(o.v)}"><b>${h(o.t)}</b>${o.s ? `<span>${h(o.s)}</span>` : ""}</button>`).join("") || (el.value.trim() ? `<span class="mini" style="padding:8px 10px">Sin coincidencias${k === "problema" ? " en el manual de este cultivo" : ""}</span>` : "");
        sug.hidden = !sug.innerHTML;
      };
      // producto de otra marca que no conocemos: se pide el ingrediente activo (opcional) y se guarda en la base
      const agregarOtra = async (nombre) => {
        $(`[data-sug="ultimo"]`, box).hidden = true;
        const ia = await UI.pedirOpcional(`¿Qué ingrediente activo tiene «${nombre}»? Míralo en la etiqueta. Si no lo sabes, déjalo vacío y toca Agregar.`, "Ej. tebuconazol, mancozeb…", "Agregar");
        if (ia === null) return;
        const grupo = OM.grupoDeIA(ia), id = "o:" + OM.norm(nombre);
        a.otros[id] = { id, nombre, ingrediente_activo: ia ? ia.toUpperCase() : "", grupo, categoria: OM.catDeGrupo(grupo), otra_marca: true };
        if (!a.ultimos.includes(id)) a.ultimos.push(id);
        if (D.reportarProducto) D.reportarProducto({ nombre, ingrediente_activo: ia || null, grupo: grupo || null });
        toast(!ia ? "Guardado en Otras marcas. Tu asesor completará su ingrediente activo." : grupo ? "Guardado: " + grupo : "Guardado. Revisaremos el grupo de ese ingrediente.");
        re("ultimo");
      };
      const elegir = (v) => {
        if (k === "cultivo") { const libre = String(v).startsWith("txt:"), nv = libre ? null : v;
          if (nv !== a.cultivo || (libre && a.cultivoTxt !== String(v).slice(4))) { a.cultivo = nv; a.cultivoTxt = libre ? String(v).slice(4) : ""; a.etapa = ""; a.problemas = []; a.libres = {}; } }
        if (k === "etapa") a.etapa = v;
        if (k === "problema" && String(v).startsWith("x:")) { const x = libreDe(String(v).split("|").slice(1).join("|")); if (x) { a.libres = a.libres || {}; a.libres[x.id] = x;
          if (x.tipo === "nutricion") { if (!a.problemas.includes(x.id)) a.problemas.push(x.id); } else a.pendiente = x.id; } }
        else if (k === "problema") a.pendiente = Number(v); // primero se pregunta el nivel de daño; luego se agrega
        if (k === "ultimo" && String(v).startsWith("nuevo:")) { agregarOtra(String(v).slice(6)); return; }
        if (k === "ultimo" && !a.ultimos.map(String).includes(String(v))) a.ultimos.push(String(v).startsWith("o:") ? String(v) : Number(v));
        re(k === "problema" || k === "ultimo" ? k : null);
      };
      el.addEventListener("input", mostrar);
      el.addEventListener("focus", () => { if (k === "cultivo" || k === "etapa") el.select(); mostrar(); });
      el.addEventListener("blur", () => setTimeout(() => { sug.hidden = true; }, 200));
      el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const b = $("button", sug); if (b) elegir(b.dataset.v); } });
      sug.addEventListener("mousedown", (e) => e.preventDefault()); // que no se pierda el foco antes de elegir
      sug.addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) elegir(b.dataset.v); });
    });
    $$("[data-quitar]", box).forEach((b) => b.addEventListener("click", () => {
      const lista = b.dataset.quitar === "problema" ? a.problemas : a.ultimos, i = lista.map(String).indexOf(b.dataset.id);
      if (i >= 0) lista.splice(i, 1); re();
    }));
    $$("[data-nv]", box).forEach((b) => b.addEventListener("click", () => { const id = a.pendiente; delete a.pendiente;
      if (b.dataset.nv && id) { a.niveles[id] = b.dataset.nv; if (!a.problemas.map(String).includes(String(id))) a.problemas.push(id); }
      re("problema"); }));
    $$("[data-renivel]", box).forEach((b) => b.addEventListener("click", () => { a.pendiente = String(b.dataset.renivel).startsWith("x:") ? b.dataset.renivel : Number(b.dataset.renivel); re(); }));
    $$("[data-avol]", box).forEach((b) => b.addEventListener("click", () => { ui.vol = b.dataset.avol; re(); }));
    // vaciar: borra todo lo escrito en la asesoría rápida (queda el cultivo elegido en el inicio)
    if ($("#asisVaciar")) $("#asisVaciar").addEventListener("click", () => { ui.asis = {}; ui.asisAbierto = true; re(); toast("Datos borrados"); });
    if ($("#asisBtn")) $("#asisBtn").addEventListener("click", () => {
      if (a.cultivo && a.etapa) { ui.etapa[a.cultivo] = a.etapa; guardarUI(); } // el plan completo abre en la misma etapa
      if (phaAsis(a) > 0) { ui.calc.pha = String(Math.round(phaAsis(a))); guardarUI(); }
      const agregar = box.dataset.fert === "1"; delete box.dataset.fert;
      const r = recomendarSemana(agregar), res = $("#asisRes"), ha = Number(String(a.ha || "").replace(",", ".")), por = Number(String(a.porHa || "").replace(",", "."));
      if (ha > 0) ui.vol = ha < 1 ? "bomba" : "tanque";
      const nBombas = Number(String(a.bombas || "").replace(",", ".")), cargas = ha > 0 && ha < 1 ? (nBombas > 0 ? nBombas : null) : ha > 0 && por > 0 ? ha * por : null, eq = ui.vol === "tanque" ? "tanque" : "bomba", f = (ui.vol === "tanque" ? TANQUE() : BOMBA()) / TANQUE();
      const bloqueFert = () => r.conFert ? fertAsis(r, a) : sugFert(r, a);
      if (!r.items.length && !r.fertLibre && !(a.cultivo && (r.fert || []).length)) { res.innerHTML = `<div class="aviso ambar">${ic.alerta}<div>${!a.cultivo && !r.prs.length ? "Escribe el problema que ves (plaga, enfermedad) o la fertilización que necesitas (inicio, desarrollo, engrose…)." : "No encontramos una recomendación con estos datos. Consulta a tu asesor."}</div></div>`; return; }
      res.innerHTML = !r.items.length ? `${bloqueFert()}${r.conFert ? `<div class="acciones"><button class="btn" type="button" id="asisUsar">${ic.descarga}${esTecnico() ? "Recetar PDF" : "Descargar mi mezcla (PDF)"}</button></div>` : ""}` : `<div class="etq">Recomendación para esta semana</div>
        ${r.items.map((x, i) => `<div class="item" style="cursor:default"><div class="tx"><b>${h(x.p.nombre)}</b><span>${x.dosis !== null && !isNaN(x.dosis) ? h(L.cantidad(x.dosis * f, x.p.unidad)) + " por " + eq : "Dosis: ver etiqueta"} · ${h(x.motivo)}</span></div></div>`).join("")}
        ${cargas ? `<span class="mini">${eq === "bomba" ? `Para ${L.fmt(ha, 2)} ha (${L.fmt(ha * 10000, 0)} m²)` : `Para ${L.fmt(ha, 2)} ha a ${L.fmt(por)} tanques por ha`}: <b>${L.fmt(cargas, 1)} ${eq}s</b> en total.</span>` : `<span class="mini">Escribe las hectáreas y ${ha > 0 && ha < 1 ? "las bombas usadas" : "los tanques por hectárea"} para calcular cuánto comprar.</span>`}
        ${r.avisos.map((t) => `<div class="aviso azul" style="padding:8px 10px">${ic.alerta}<div>${t}</div></div>`).join("")}
        ${bloqueFert()}
        <div class="acciones"><button class="btn" type="button" id="asisUsar">${ic.descarga}${esTecnico() ? "Recetar PDF" : "Descargar mi mezcla (PDF)"}</button>
        <a class="btn wa chico" target="_blank" rel="noopener" href="${h(waLink("Hola " + aj("nombre_asesor", "") + ", la app me sugiere para " + ((cultivo(a.cultivo) || {}).nombre || "") + (r.prs.length ? " (" + r.prs.map((p) => p.nombre + " daño " + nivelDe(a, p.id)).join(", ") + ")" : "") + ": " + r.items.map((x) => x.p.nombre).join(", ") + ". ¿Está bien?"))}">${ic.wa}Confirmar con mi asesor</a></div>`;
      const bf = $("#asisFert"); if (bf) bf.addEventListener("click", () => { box.dataset.fert = "1"; $("#asisBtn").click(); });
      const usar = $("#asisUsar"); if (usar) usar.addEventListener("click", () => { ui.recOrigen = "asesoria";
        // la sugerencia del plan va en las indicaciones de la receta (el técnico puede editarla o borrarla)
        if (esTecnico()) { const resto = String(ui.recInd || "").split("\n").filter((l) => !/^También te sugerimos el plan de fertilización/.test(l)).join("\n").trim();
          ui.recInd = !r.conFert && a.etapa && (r.fert.length || r.fertLibre) ? [resto, textoSugFert(a)].filter(Boolean).join("\n") : resto; }
        // agroquímicos de la recomendación + fertilización de la etapa (al suelo y enmiendas por ha; foliares que no cupieron, por tanque)
        const mz = r.items.map((x) => Object.assign(itemMezcla(x.p, isNaN(x.dosis) ? null : x.dosis), x.motivo ? { para: String(x.motivo).split(" · ")[0] } : {})), pha = Number(String(ui.calc.pha || "").replace(",", ".")), sinPha = [];
        (r.conFert ? r.fert || [] : []).forEach((x) => { const p = prodFert(x.producto_id); if (!p || mz.some((y) => String(y.producto_id) === String(p.id))) return;
          if (x.tipo === "foliar") { mz.push({ producto_id: Number(p.id), dosis_tanque: x.dosis_tanque !== null && x.dosis_tanque !== undefined ? Number(x.dosis_tanque) : L.dosisDe(p).min }); return; }
          const kgHa = x.dosis_kg_ha ? Number(x.dosis_kg_ha) : x.dosis_g_planta && pha > 0 ? Number(x.dosis_g_planta) * pha / 1000 : null;
          if (kgHa === null) { sinPha.push(p.nombre); return; }
          mz.push({ producto_id: String(p.id).startsWith("f:") ? p.id : Number(p.id), suelo: true, dosis_ha: Math.round(kgHa * 10) / 10 }); });
        (r.conFert && r.fertLibre ? r.fertLibre.items : []).forEach((x) => { if (!mz.some((y) => String(y.producto_id) === String(x.p.id))) mz.push({ producto_id: String(x.p.id).startsWith("f:") ? x.p.id : Number(x.p.id), suelo: true, dosis_ha: x.kgHa }); });
        S.set("mezcla", mz); S.set("recFert", a.cultivo && etapa(a.etapa) ? { cultivo: (cultivo(a.cultivo) || {}).nombre || "", cid: a.cultivo, etapa: etapaNom(a.etapa), appsEt: appsDe(etapa(a.etapa)), siguiente: "", proposito: propositoDe(a.cultivo, etapaNom(a.etapa)), frec: (frecPlan(a.cultivo) || {}).txt || "", apps: (frecPlan(a.cultivo) || {}).apps || 0, per: (frecPlan(a.cultivo) || {}).per || "" } : null);
        // la receta abre con todo lo que se escribió en la asesoría (cultivo, etapa, problemas, hectáreas, plantas, equipo y última aplicación)
        delete ui.recTot; ui.recPha = phaAsis(a) > 0 ? String(Math.round(phaAsis(a))) : "";
        const cNomA = (cultivo(a.cultivo) || {}).nombre || a.cultivoTxt || "";
        if (esTecnico()) { if (!(ui.recCult || "").trim()) ui.recCult = cNomA; }
        else { ui.recLote = ""; ui.recCultivo = a.cultivo || ""; ui.recCultTxt = a.cultivo ? "" : a.cultivoTxt || ""; if (!a.cultivo && a.cultivoTxt) ui.recCult = a.cultivoTxt; }
        const ultA = a.ultimos.map((id) => (prodUlt(id, a) || {}).nombre).filter(Boolean).join(" + ");
        ui.recAsis = { etapa: etapaNom(a.etapa), problemas: r.prs.map((p) => p.nombre + (p.tipo === "nutricion" ? "" : " (daño " + nivelDe(a, p.id) + ")")).join(", "), ultima: [ultA, a.fecha ? fechaCorta(a.fecha) : ""].filter(Boolean).join(" · ") };
        ui.autoPDF = true;
        if (sinPha.length) setTimeout(() => toast(sinPha.join(", ") + " va por planta: agrégalo desde el plan de fertilización con tus plantas por ha"), 1800);
        if (cargas) ui.mezclaCargas = String(Math.round(cargas * 10) / 10).replace(".", ",");
        else if (ha > 0 && ui.vol === "tanque") ui.mezclaCargas = String(Math.round(ha * 100) / 100).replace(".", ","); // sin tanques por ha: 1 tanque por ha
        if (ha > 0) ui.mezclaHa = String(ha).replace(".", ",");
        ui.asisAbierto = false; ui.recModo = "propia"; guardarUI(); vistaAsis = null;
        if (location.hash.startsWith("#/receta")) vMezcla(); else location.hash = "#/receta";
        window.scrollTo(0, 0);
      });
    });
  }
  // ------------------------------------------------------------ RECETA (agricultor) / RECETAR (técnico)
  // asesoría rápida («¿Qué le pongo esta semana?»): pantalla propia para el agricultor; en el técnico, opción de Recetar
  let vistaAsis = null;
  function vAsesoria() {
    vistaAsis = vAsesoria;
    pintar(`${esTecnico() ? barra("Asesoría rápida", "¿Qué le pongo esta semana?", "#/") : barra("¿Qué le pongo?", "Sugerencia para esta semana", "#/")}
      <main class="cont">${asistenteSemana(true)}</main>`, "inicio");
    conectarAsistente();
  }
  function vMezcla() {
    // productos de la receta: del portafolio o de otras marcas (agroquímicos «o:» y fertilizantes «f:»)
    const PR0 = (id) => P(id) || (String(id).startsWith("f:") ? prodFert(id) : String(id).startsWith("o:") ? prodUlt(id) && pOtra(prodUlt(id)) : null);
    const PR = (id) => { const p = PR0(id), u = p && p.otra_marca && !p.contenido && (ui.recUnidad || {})[id]; return u ? Object.assign({}, p, { unidad: u }) : p; }; // otra marca sin presentación: el técnico elige cc o g
    const tec = esTecnico(), modo = tec && ui.recModo === "rapida" ? "rapida" : "propia";
    const nEmit = tec ? D.recetasEmitidas().length : 0;
    const segRec = tec ? `<div class="seg" role="group" aria-label="Recetar"><button data-rm="rapida" class="${modo === "rapida" ? "sel" : ""}">Asesoría de la app</button><button data-rm="propia" class="${modo === "propia" ? "sel" : ""}">Asesoría propia</button></div>
      <a class="tc-fila" href="#/emitidas">${Iconos.anotar}<span><b>Recetas emitidas y seguimiento</b><small>${nEmit ? nEmit + " guardadas · repetir o marcar aplicada" : "Aquí quedan las que compartas"}</small></span>${ic.flecha}</a>` : "";
    const conectarSeg = () => $$("[data-rm]").forEach((b) => b.addEventListener("click", () => { ui.recModo = b.dataset.rm; guardarUI(); vMezcla(); window.scrollTo(0, 0); }));
    if (modo === "rapida") {
      vistaAsis = vMezcla;
      pintar(`${barra("Recetar", "Asesoría de la app", "#/")}<main class="cont">${segRec}${asistenteSemana(true)}</main>`, "mezcla");
      conectarSeg(); conectarAsistente(); return;
    }
    const m = S.get("mezcla", []).filter((x) => PR(x.producto_id));
    const prods = m.map((x) => PR(x.producto_id));
    const f = volL() / TANQUE();
    const esSuelo = (x) => !!x.suelo || (PR(x.producto_id) || {}).modo_aplicacion === "suelo_ha";
    const tanqueM = m.filter((x) => !esSuelo(x)), sueloM = m.filter(esSuelo);
    // el drench al suelo no va en la mezcla foliar: su orden de mezcla y su alerta de más de 4 productos se cuentan aparte
    const esDrench = (x) => (ui.recVia || {})[x.producto_id] === "Drench al suelo";
    const prodsT = tanqueM.filter((x) => !esDrench(x)).map((x) => PR(x.producto_id)), prodsD = tanqueM.filter(esDrench).map((x) => PR(x.producto_id));
    let rev = L.revisarMezcla(prodsT, I.c.compatibilidad || [], "foliar").concat(prodsD.length > 1 ? L.revisarMezcla(prodsD, I.c.compatibilidad || [], "drench") : []);
    // técnico: avisa si se repite un código FRAC / IRAC / HRAC y propone un cambio
    if (esTecnico()) rev = rev.filter((r) => !r.mismoGrupo).concat(L.gruposRepetidos(prodsT).map((x) => {
      const alt = L.sugerirCambio(x.b, prodsT, I.c.productos);
      return { nivel: "precaucion", a: x.a.id, b: x.b.id, nota: `Repiten ${x.codigos.join(" y ")} (riesgo de resistencia). ` + (alt.length ? `Sugerencia: cambia ${x.b.nombre} por ${alt.map((p) => p.nombre + " (" + p.grupo + ")").join(" o ")}.` : `Cambia ${x.b.nombre} por un producto de otro grupo.`) };
    }));
    // agricultor: más de 2 insecticidas o más de 2 fungicidas en el mismo tanque
    if (!esTecnico()) [["insecticidas", /insectic/i], ["fungicidas", /fungic/i]].forEach(([tipo, re]) => { const g = prodsT.filter((p) => re.test(p.categoria || ""));
      if (g.length > 2) rev.push({ nivel: "precaucion", a: null, b: null, nota: `Estás mezclando ${g.length} ${tipo} (${g.map((p) => p.nombre).join(", ")}). Usa máximo 2 y consulta a tu técnico.` }); });
    rev.sort((x, y) => (x.nivel === "incompatible" ? 0 : x.nivel === "precaucion" ? 1 : 2) - (y.nivel === "incompatible" ? 0 : y.nivel === "precaucion" ? 1 : 2));
    const orden = L.ordenMezcla(prodsT);
    const nombre = (id) => (PR(id) || {}).nombre || "";
    const dzDe = (x) => { const v = esSuelo(x) ? x.dosis_ha : x.dosis_tanque; if (v !== null && v !== undefined) return v; const r = L.dosisDe(PR(x.producto_id)).min; return r === null && esSuelo(x) ? L.kgSacoDe(PR(x.producto_id)) / 2 : r; };
    const fmtD = (x) => { const p = PR(x.producto_id), dz = dzDe(x); return dz === null ? "Ver etiqueta" : esSuelo(x) ? L.fmt(dz) + " kg" : L.cantidad(dz * f, p.unidad); };
    const num = (v) => Number(String(v === undefined || v === null ? "" : v).replace(",", ".")) || 0;
    // datos: el agricultor puede partir de uno de sus lotes (cultivo, hectáreas y plantas por ha)
    const lotes = D.lotes(), lote = lotes.find((l) => String(l.id) === String(ui.recLote)) || null;
    const cargas = num(ui.mezclaCargas || "1");
    const haSuelo = num(ui.mezclaHa || D.sesion.perfil.hectareas || "1");
    // en Recetar se escribe el total de plantas del lote; las plantas por ha se calculan solas
    if (num(ui.recTot) > 0 && haSuelo > 0) ui.recPha = String(num(ui.recTot) / haSuelo);
    const pha = num(ui.recPha), totPl = num(ui.recTot) || Math.round(pha * haSuelo) || "";
    // con tanque se pide cuántos tanques se usan en 1 ha; internamente se guarda el total (tanques/ha × hectáreas)
    const esTq = ui.vol === "tanque", tqHa = haSuelo > 0 ? cargas / haSuelo : cargas;
    const coma = (v) => String(Math.round(v * 100) / 100).replace(".", ",");
    const haySuelo = sueloM.length > 0, hayTanque = tanqueM.length > 0;
    // vía de aplicación de cada producto (técnico): follaje, drench al suelo o al suelo
    const VIAS = ["Foliar", "Drench al suelo", "Al suelo (voleo / corona)"];
    ui.recVia = ui.recVia || {};
    const viaDe = (x) => ui.recVia[x.producto_id] || (esSuelo(x) ? VIAS[2] : VIAS[0]);
    const compra = m.map((x) => {
      const p = PR(x.producto_id), dz = dzDe(x);
      if (dz === null) return { p, total: null };
      if (esSuelo(x)) { // fertilizante al suelo: kg/ha × hectáreas, se compra en sacos
        const g = dz * haSuelo * 1000, fs = L.fraccionSacos(g, p);
        if (fs) return { p, total: g, unidad: "g", envases: fs.sacos, texto: fs.texto, costo: fs.costo, costoTanque: null };
        const c = L.compraOptima(g, "g", p.presentaciones);
        if (c) return { p, total: g, unidad: "g", envases: c.envases, texto: c.texto, costo: c.costo, costoTanque: null };
        const cont = Number(p.contenido) || null, envases = cont ? Math.ceil(g / cont - 1e-9) : null;
        return { p, total: g, unidad: "g", envases, texto: envases ? envases + " × " + (p.presentacion || "saco") : null, costo: envases && p.pvp !== null && p.pvp !== undefined ? envases * Number(p.pvp) : null, costoTanque: null };
      }
      const total = dz * f * cargas, pu = L.precioUnitario(p);
      const costoTanque = pu !== null ? dz * pu : null;
      const c = L.compraOptima(total, p.unidad, p.presentaciones);
      if (c) return { p, total, envases: c.envases, texto: c.texto, costo: c.costo, costoTanque };
      const cont = Number(p.contenido) || null, envases = cont ? Math.ceil(total / cont - 1e-9) : null;
      return { p, total, envases, texto: envases ? envases + " × " + (p.presentacion || "envase") : null, costo: envases && p.pvp !== null && p.pvp !== undefined ? envases * Number(p.pvp) : null, costoTanque };
    });
    const costoProd = compra.reduce((a, c, i) => a + (!esSuelo(m[i]) ? c.costo || 0 : 0), 0), costoFert = compra.reduce((a, c, i) => a + (esSuelo(m[i]) ? c.costo || 0 : 0), 0);
    const sinPrecio = compra.filter((c) => c.costo === null || c.costo === undefined).map((c) => c.p.nombre);
    const costoCompra = compra.reduce((a, c) => a + (c.costo || 0), 0), costoTanqueMezcla = compra.reduce((a, c) => a + (c.costoTanque || 0), 0);
    const costoEquipoMezcla = ui.vol === "tanque" ? costoTanqueMezcla : costoTanqueMezcla * BOMBA() / TANQUE();
    const txtCostoEquipo = ui.vol === "tanque" ? `Costo aprox. por tanque de ${TANQUE()} L de aplicación` : `Costo aprox. por bomba de ${BOMBA()} L de aplicación`;
    // próxima fertilización: si la etapa lleva más de una, se repite esta misma mezcla; si no, la siguiente es con la mezcla de la otra etapa
    const proxFert = (rf) => { const cuando = rf.frec && rf.frec !== "según la etapa" ? rf.frec.replace(/^cada /, "dentro de ") : "";
      if (!rf.etapa) return "Próxima fertilización: según el plan de fertilización del cultivo";
      const luego = rf.siguiente ? `la mezcla de la etapa «${rf.siguiente}»` : "la mezcla de la etapa en que esté el cultivo";
      if (rf.appsEt > 1) return `Próxima fertilización${cuando ? " " + cuando : ""}: repetir esta misma mezcla (la etapa «${rf.etapa}» lleva ${rf.appsEt} fertilizaciones). Al terminar esta etapa, usar ${luego}, según el plan de fertilización`;
      return `Próxima fertilización${cuando ? " " + cuando : ""}: no repetir esta mezcla (la etapa «${rf.etapa}» lleva una sola fertilización). Usar ${luego}, según el plan de fertilización`; };
    const kgHaSuelo = sueloM.reduce((a, x) => a + (dzDe(x) || 0), 0), gPlanta = pha > 0 && kgHaSuelo > 0 ? g10(kgHaSuelo * 1000 / pha) : 0;
    const rf = S.get("recFert", null) || {};
    const resSuelo = !haySuelo || !kgHaSuelo ? [] : [
      `Total a aplicar: ${sacosTxt(kgHaSuelo * haSuelo)} ${sueloM.length > 1 ? "de mezcla de fertilizantes" : "de fertilizante"} (${L.fmt(haSuelo, 2)} ha)`,
      gPlanta ? `${sueloM.length > 1 ? "Mezclar los fertilizantes recomendados y aplicar" : "Aplicar"} ${gPlanta} g por planta` : `${sueloM.length > 1 ? "Mezclar los fertilizantes recomendados y aplicar" : "Aplicar"} ${L.fmt(kgHaSuelo)} kg por ha (escribe las plantas por ha para saber los gramos por planta)`,
      proxFert(rf)];
    const obsSuelo = haySuelo && rf.proposito ? `Etapa: ${rf.etapa}${rf.cultivo ? " (" + rf.cultivo.toLowerCase() + ")" : ""}. ${rf.proposito}` : "";
    const idx = (x) => m.indexOf(x);
    const sec = (n, t, cuerpo) => `<section class="card rec-sec"><div class="rec-tit"><i>${n}</i>${t}</div>${cuerpo}</section>`;
    const quitar = (x) => `<button class="icono-btn" data-q="${idx(x)}" aria-label="Quitar ${h(nombre(x.producto_id))}">✕</button>`;
    // sacos por ha (½, 1, 1½…) de un fertilizante al suelo: los elige el técnico; en otras marcas, cualquiera (no hay dosis cargada)
    const selSacos = (x) => { const p = PR(x.producto_id); if (!(tec || p.otra_marca)) return ""; const kgS = L.kgSacoDe(p), dz = Number(dzDe(x)) || 0, v = dz / kgS;
      return `<div class="campo dosis-otra"><span>Sacos por ha <small>(saco de ${h(L.fmt(kgS))} kg)${dz > 0 ? " · " + h(sacosTxt(dz * haSuelo)).replace(/ de 50 kg$/, "") + " para " + h(L.fmt(haSuelo, 2)) + " ha" : ""}</small></span><span class="unido"><input data-sac="${idx(x)}" inputmode="decimal" value="${h(dz > 0 ? coma(v) : "")}" placeholder="Ej. 2,5" aria-label="Sacos por ha de ${h(p.nombre)}"></span></div>`; };
    // otra marca: el técnico escribe la dosis de la etiqueta por bomba o tanque
    const selDosis = (x) => { const p = PR(x.producto_id); if (!p || esSuelo(x) || !(tec || p.otra_marca)) return ""; const dz = dzDe(x), val = dz === null || dz === undefined ? "" : coma(dz * f), id = h(String(x.producto_id)), d = p.otra_marca ? { min: null, max: null } : L.dosisDe(p),
        rec = d.min !== null || d.max !== null ? `Recomendada: ${L.rango(d.min, d.max, p.unidad, f)}` : "";
      return `<div class="campo dosis-otra"><span>Dosis por ${h(volTxt())} <small>(${p.unidad === "g" ? "g" : "cc"})${rec ? " · " + h(rec) : ""}</small></span><span class="unido"><input data-dosis="${idx(x)}" inputmode="decimal" value="${h(val)}" placeholder="${p.otra_marca ? "Según la etiqueta" : "Recomendada"}" aria-label="Dosis de ${h(p.nombre)}">${p.otra_marca && !p.contenido ? `<select data-uni="${id}" aria-label="Unidad"><option value="cc" ${p.unidad !== "g" ? "selected" : ""}>cc</option><option value="g" ${p.unidad === "g" ? "selected" : ""}>g</option></select>` : ""}</span></div>`; };
    const selVia = (x) => (tec ? `<select data-via="${PR(x.producto_id).id}" aria-label="Vía de aplicación">${VIAS.map((o) => `<option ${o === viaDe(x) ? "selected" : ""}>${o}</option>`).join("")}</select>` : "");
    const cultSel = tec ? "" : (ui.recCultivo && cultivo(ui.recCultivo) ? ui.recCultivo : ui.recCultTxt ? "" : (lote && lote.cultivo_id) || ui.cultivo || "");
    const cultNom = (cultivo(cultSel) || {}).nombre || (tec ? "" : ui.recCultTxt || "");
    const ra = ui.recOrigen === "asesoria" && ui.recAsis ? ui.recAsis : null; // lo que escribió en la asesoría rápida
    let n = 0;
    // receta del agricultor (Opción 2): lista numerada con para qué es cada producto, dosis, total y PDF
    const paraDe = (x) => { const p = PR(x.producto_id) || {}; if (x.para) return x.para; if (esSuelo(x)) return "Al suelo";
      const c = String(p.control || "").split(/[,;.\n]| y /)[0].trim(); return c ? c.charAt(0).toUpperCase() + c.slice(1) : (p.categoria || ""); };
    function htmlRecetaOp2() {
      const items = m, nOrd = { v: 0 };
      const alertaMez = prodsT.length >= 2 || prodsD.length >= 2 ? (rev.length ? rev.map((r) => `<div class="aviso ${r.nivel === "incompatible" ? "rojo" : r.nivel === "precaucion" ? "ambar" : "verde"}"><span class="pill ${r.nivel === "incompatible" ? "rojo" : r.nivel === "precaucion" ? "ambar" : "verde"}">${r.nivel === "incompatible" ? "NO MEZCLAR" : r.nivel === "precaucion" ? "CUIDADO" : "OK"}</span><div>${r.a ? `<b>${h(nombre(r.a))} + ${h(nombre(r.b))}</b>: ` : ""}${h(r.nota || "")}</div></div>`).join("")
        : `<div class="op2-ok">${ic.check}Se pueden mezclar</div>`) : "";
      return `<header class="op2-cab"><h1>${esTecnico() ? "Mi receta" : "Mi mezcla"}</h1>${m.length ? `<button type="button" class="op2-chip-btn" id="vaciar">Vaciar</button>` : ""}</header>
      <main class="cont op2-cont">
        ${bloqueMisDatos}
        ${items.length ? `<div class="op2-lista">${items.map((x, i) => { const p = PR(x.producto_id), suelo = esSuelo(x), c = compra[idx(x)];
          return `<div class="op2-item"><span class="op2-num ${suelo ? "suelo" : "fum"}">${i + 1}</span><div class="tx"><b>${h(p.nombre)}</b><span>${h(paraDe(x))}</span></div>
            <b class="op2-dosis">${h(suelo ? (c && c.texto ? c.texto : fmtD(x)) : fmtD(x))}</b>${quitar(x)}${!esTecnico() && cajaQueEs(p) ? `<details class="op2-para"><summary>¿Para qué sirve?</summary>${cajaQueEs(p)}</details>` : ""}</div>`; }).join("")}</div>
          <span class="mini op2-nota">${hayTanque ? `Dosis por ${h(volTxt())}` : ""}${hayTanque && haySuelo ? " · " : ""}${haySuelo ? `Al suelo: total para ${L.fmt(haSuelo, 2)} ha` : ""}</span>` : `<div class="vacio">${esTecnico() ? "Tu receta está vacía." : "Mi mezcla está vacía."} Agrega los productos que vas a usar.</div>`}
        ${alertaMez}
        <details class="op2-agregar" ${items.length && !ui.op2Add ? "" : "open"}><summary>${ic.mas}Agregar producto</summary>
          ${cajaBuscaProd("Para fumigar", "P", "Producto, plaga o enfermedad…")}${bloqueNuevo("agro")}
          ${cajaBuscaProd("Al suelo", "F", "Fertilizante o fórmula…")}${bloqueNuevo("fert")}</details>
        ${items.some((x) => PR(x.producto_id).otra_marca && !esSuelo(x)) ? `<div class="card" style="gap:6px"><b>Dosis de otras marcas</b>${items.filter((x) => PR(x.producto_id).otra_marca && !esSuelo(x)).map((x) => `<span class="mini"><b>${h(PR(x.producto_id).nombre)}</b></span>${selDosis(x)}`).join("")}</div>` : ""}
        ${resSuelo.length ? `<div class="aviso verde" style="flex-direction:column;align-items:flex-start;gap:4px">${resSuelo.slice(0, 2).map((t, i) => i ? `<span>${h(t)}.</span>` : `<b>${h(t)}.</b>`).join("")}</div>` : ""}
        ${prodsT.length ? `<details class="op2-det"><summary>Orden de mezcla</summary>
          ${orden.pasos.filter((p) => p.productos.length || p === orden.pasos[0] || p === orden.pasos[orden.pasos.length - 1]).map((p) => `<div class="paso"><span class="num">${++nOrd.v}</span><div>${p.productos.length ? `<b>${p.productos.map((x) => h(x.nombre)).join(", ")}</b> · ${h(p.texto)}` : h(p.texto)}</div></div>`).join("")}</details>` : ""}
        ${m.length ? `<details class="op2-det"><summary>Para comprar</summary>
          ${compra.map((c) => `<div class="fila" style="font-size:14px"><span><b>${h(c.p.nombre)}</b></span><span style="text-align:right">${c.texto ? h(c.texto) : "Ver etiqueta"}${c.costo !== null && c.costo !== undefined ? "<br><b>" + dinero(c.costo) + "</b>" : ""}</span></div>`).join("")}
          <span class="mini">Costos aproximados según el PVP; pueden variar en el almacén.</span></details>
        <div class="op2-total"><span>Costo total</span><b>${dinero(costoCompra)}</b></div>
        <div class="grid2"><button class="btn" id="recBajar">${ic.descarga}PDF</button>
          <a class="btn wa" target="_blank" rel="noopener" href="${h(waLink("Hola, quiero validar esta mezcla: " + m.map((x) => PR(x.producto_id).nombre + " " + fmtD(x) + (esSuelo(x) ? "" : " por " + volTxt())).join(", ") + ". ¿Está bien?"))}">${ic.wa}WhatsApp</a></div>
        <button class="btn sec" id="reg">Anotar en mi lote</button>
        ${avisoSeguridad()}` : ""}
      </main>`;
    }
    // visita de campo: ¿se está haciendo en el predio? (con Sí se guarda la visita de hoy en el lote y se programa la próxima)
    const visSi = tec && ui.recVisita === "si";
    const bloqueVisita = !tec ? "" : `<div class="vis-blq" id="visBlq"><b>¿Es visita de campo al predio?</b>
      <div class="op2-seg" role="group" aria-label="Visita de campo"><button type="button" data-vis="si" class="${visSi ? "sel" : ""}">Sí</button><button type="button" data-vis="no" class="${visSi ? "" : "sel"}">No</button></div>
      ${visSi ? (lote ? `<span class="mini vis-ok">Visita de hoy: <b>${h(fechaLarga(hoy()))}</b> · se guarda en ${h([agrLote(lote), lote.nombre].filter(Boolean).join(" · "))}</span>`
        : `<div class="aviso ambar">${ic.alerta}<div>Si el agricultor ya está en Mis lotes, elígelo${op2Tec() ? " en la lista" : " arriba"}. Si es nuevo, llena ${op2Tec() ? "en «Escribir o ajustar los datos» " : ""}los datos del <b>lote nuevo</b> y toca «Guardar agricultor y lote»${op2Tec() ? " (o Siguiente)" : ""}: queda en Mis lotes.</div></div>`) : ""}</div>`;
    // agricultor nuevo en visita de campo: datos para crear su lote en Mis lotes (obligatorios: nombre, celular, cultivo y hectáreas)
    const loteNuevo = visSi && !lote;
    const camposLoteNuevo = !loteNuevo ? "" : `<div class="lote-nuevo"><span class="etq" style="margin:0">Lote nuevo para Mis lotes</span>
        <div class="grid2"><label class="campo">Cédula (opcional)<input id="nlCed" inputmode="numeric" maxlength="10" value="${h(ui.nlCed || "")}"></label>
        <label class="campo">Nombre del lote<input id="nlNom" value="${h(ui.nlNom || "")}" placeholder="Lote 1"></label></div>
        <div class="grid2"><label class="campo">Etapa actual<select id="nlEt"><option value="">—</option>${ETAPAS_LOTE.map((e) => `<option ${ui.nlEt === e ? "selected" : ""}>${h(e)}</option>`).join("")}</select></label>
        <label class="campo">Provincia<select id="nlProv"><option value="">—</option>${PROVINCIAS.map((x) => `<option ${(ui.nlProv || D.sesion.perfil.provincia) === x ? "selected" : ""}>${h(x)}</option>`).join("")}</select></label></div>
        <label class="campo">Sector<input id="nlSec" value="${h(ui.nlSec !== undefined ? ui.nlSec : D.sesion.perfil.sector || "")}" placeholder="Ej. San José"></label>
        ${bloqueUbicacion(ui.nlGps, { titulo: "Ubicación del lote (opcional)", texto: "Si estás dentro del lote, toca el botón para guardar su punto GPS. Funciona sin internet.", boton: "Estoy en el lote: tomar ubicación" })}
        <span class="mini">Obligatorios: agricultor, celular, cultivo y hectáreas.</span>
        <button type="button" class="btn" id="nlGuardar">Guardar agricultor y lote</button></div>`;
    const bloqueProx = visSi ? `<div class="vis-blq" id="visProxBlq">${selProxVisita(ui.recProx || "", ui.recProxF || "")}</div>`
      : tec && lote ? `<div class="vis-blq" id="visProxBlq">${selProxVisita(ui.recProx || "", ui.recProxF || "", null, "Próxima visita (opcional)")}<span class="mini">Se guarda en tu Agenda al enviar la receta.</span></div>` : "";
    // Recetar del técnico (Opción 2): 3 pasos — Agricultor → Productos → Enviar
    function htmlRecetarOp2Tec() {
      const paso = ui.autoPDF ? 3 : Math.min(3, Math.max(1, Number(ui.recPaso) || (lote || m.length ? 2 : 1))); ui.recPaso = paso;
      const items = m, nOrd = { v: 0 }, ags = agricultoresTec();
      const pasos = `<div class="op2-pasos">${["Agricultor", "Productos", "Enviar"].map((t, i) => `<button type="button" data-paso="${i + 1}" class="${i + 1 <= paso ? "hecho" : ""} ${i + 1 === paso ? "act" : ""}"><i></i>${t}</button>`).join("")}</div>`;
      const agrTxt = (ui.recAgr || "").trim();
      const faltaTq = !!(ui.sinCargas && lote && String(lote.id) === String(ui.sinCargas) && hayTanque);
      const pideTq = !faltaTq ? "" : `<div class="card pide-tq"><label class="campo">Falta un dato: ¿cuántos tanques de ${TANQUE()} L usa en 1 ha?<span class="unido"><input id="pideTq" inputmode="decimal" placeholder="Ej. 2"><span>tanques</span></span><small>Con las ${L.fmt(haSuelo, 2)} ha del lote se calcula el total y el costo.</small></label><button type="button" class="btn" id="pideTqOk">Calcular</button></div>`;
      const cab = `<header class="op2-cab"><h1>Recetar</h1><a class="op2-chip-btn" href="#/emitidas" style="display:flex;align-items:center">Emitidas${nEmit ? " " + nEmit : ""}</a></header>`;
      const tarjAgr = agrTxt || lote ? `<button type="button" class="op2-agr-sel" data-paso="1"><span class="av">${h(iniciales(agrTxt || "?"))}</span><span class="tx"><b>${h(agrTxt || "Sin nombre")}</b><small>${h([lote ? lote.nombre : "", (ui.recCult || "").split(" · ")[0], L.fmt(haSuelo, 2) + " ha", hayTanque && !faltaTq ? L.fmt(cargas, 1) + (esTq ? (cargas === 1 ? " tanque" : " tanques") : (cargas === 1 ? " bomba" : " bombas")) : ""].filter(Boolean).join(" · "))}</small></span>${ic.editar}</button>` : "";
      let cuerpo = "";
      if (paso === 1) cuerpo = `<h2 class="op2-sub">¿Para qué agricultor?</h2>
        ${ags.length ? `<input id="recBuscaAgr" class="op2-input" type="search" placeholder="Buscar agricultor, sector o lote" autocomplete="off" aria-label="Buscar agricultor"><div class="vacio" id="recSinAgr" hidden>Ningún agricultor coincide.</div><div class="op2-lista">${ags.map((a) => a.lotes.map((l) => `<button type="button" class="op2-item op2-pick ${lote && l.id === lote.id ? "sel" : ""}" data-rlote="${h(l.id)}" data-busca="${h(sinTilde([a.nombre || "Mis lotes", a.cedula, a.telefono, l.nombre, l.sector, cultLote(l)].filter(Boolean).join(" ")))}"><span class="op2-num ${a.nombre ? "fum" : "propio"}">${a.nombre ? h(iniciales(a.nombre)) : IC.finca}</span><span class="tx"><b>${h(a.nombre || "Mis lotes propios")}</b><span>${h([l.nombre, cultLote(l), l.hectareas ? L.fmt(Number(l.hectareas)) + " ha" : ""].filter(Boolean).join(" · "))}</span></span></button>`).join("")).join("")}</div>`
          : `<div class="vacio">Crea en «Mis lotes» los lotes de los agricultores que visitas para elegirlos aquí. <a href="#/lotes?nuevo=1">+ Crear lote</a></div>`}
        ${bloqueVisita}
        <details class="op2-det" ${ags.length && !(visSi && !lote) ? "" : "open"}><summary>Escribir o ajustar los datos</summary>${bloqueMisDatos}</details>
        <button type="button" class="btn op2-grande" data-paso="2">Siguiente</button>`;
      if (paso === 2) cuerpo = `${tarjAgr}${pideTq}
        <div class="op2-seg" role="group" aria-label="Recetar"><button type="button" data-rm="propia" class="sel">Asesoría propia</button><button type="button" data-rm="rapida">De la app</button></div>
        ${items.length ? `<div class="op2-lista op2-rec">${items.map((x, i) => { const p = PR(x.producto_id), suelo = esSuelo(x), c = compra[idx(x)], inf = infoProdOp2(p, suelo);
          return `<details class="op2-prodinfo"><summary><span class="op2-num ${suelo ? "suelo" : "fum"}">${i + 1}</span><span class="tx"><b>${h(p.nombre)}</b><span>${inf.controla ? "Controla: " + h(inf.controla) : h(p.categoria || "")}</span>
              <span class="op2-grupos">${inf.grupos.map((g) => `<em class="g-${g.k}">${h(g.t)}</em>`).join("")}</span></span><b class="op2-dosis">${h(suelo ? (c && c.texto ? c.texto : fmtD(x)) : fmtD(x))}</b></summary>
            <div class="op2-detalle">${inf.detalle ? `<span>${h(inf.detalle)}</span>` : ""}${inf.claseCtrl && inf.claseCtrl !== inf.controla ? `<span class="mini">Clase: ${h(inf.claseCtrl)}</span>` : ""}
              ${selVia(x)}<button type="button" class="enlace peligro-txt" data-q="${idx(x)}">${esTecnico() ? "Quitar de la receta" : "Quitar de mi mezcla"}</button></div></details>${suelo ? selSacos(x) : selDosis(x)}`; }).join("")}</div>
          <span class="mini op2-nota">${hayTanque ? `Dosis por ${h(volTxt())}` : ""}${hayTanque && haySuelo ? " · " : ""}${haySuelo ? `Al suelo: total para ${L.fmt(haSuelo, 2)} ha` : ""} · toca un producto para ver más</span>` : `<div class="vacio">Agrega los productos de la receta.</div>`}
        <details class="op2-agregar" ${items.length && !ui.op2Add ? "" : "open"}><summary>${ic.mas}Agregar producto</summary>
          ${cajaBuscaProd("Para fumigar", "P", "Producto, I.A., grupo, plaga o enfermedad…")}${bloqueNuevo("agro")}
          ${cajaBuscaProd("Al suelo", "F", "Fertilizante, fórmula o etapa…")}${bloqueNuevo("fert")}</details>
        ${prodsT.length >= 2 || prodsD.length >= 2 ? (rev.length ? rev.map((r) => `<div class="aviso ${r.nivel === "incompatible" ? "rojo" : r.nivel === "precaucion" ? "ambar" : "verde"}"><span class="pill ${r.nivel === "incompatible" ? "rojo" : r.nivel === "precaucion" ? "ambar" : "verde"}">${r.nivel === "incompatible" ? "NO MEZCLAR" : r.nivel === "precaucion" ? "CUIDADO" : "OK"}</span><div>${r.a ? `<b>${h(nombre(r.a))} + ${h(nombre(r.b))}</b>: ` : ""}${h(r.nota || "")}</div></div>`).join("")
          : `<div class="op2-ok">${ic.check}Se pueden mezclar${(() => { const gs = prodsT.map((p) => infoProdOp2(p).grupos.map((g) => g.t.split(" · ").pop())).flat(); return gs.length && new Set(gs).size === gs.length ? " · grupos distintos" : ""; })()}</div>`) : ""}
        ${resSuelo.length ? `<div class="aviso verde" style="flex-direction:column;align-items:flex-start;gap:4px">${resSuelo.slice(0, 2).map((t, i) => i ? `<span>${h(t)}.</span>` : `<b>${h(t)}.</b>`).join("")}</div>` : ""}
        ${bloqueNK}
        <button type="button" class="btn op2-grande" data-paso="3" ${m.length ? "" : "disabled"}>Siguiente</button>`;
      if (paso === 3) cuerpo = `${tarjAgr}${pideTq}${lote ? bloqueVisita : ""}
        <section class="op2-prev"><div class="pc"><span><b>Receta técnica</b><small>${h(new Date().toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" }))}</small></span>${logoPDF() ? `<img src="${h(logoPDF())}" alt="Logo">` : `<a href="#/perfil" class="sin-logo">+ Tu logo</a>`}</div>
          <div class="pb"><span><b>Agricultor:</b> ${h([agrTxt, (ui.recTel || "").trim()].filter(Boolean).join(" · ") || "—")}</span><span><b>Lote:</b> ${h((ui.recCult || "").trim() || "—")}</span><span><b>Productos:</b> ${h(items.map((x) => PR(x.producto_id).nombre).join(", ") || "—")}</span></div></section>
        <label class="campo">Indicaciones<textarea id="recInd" rows="3" placeholder="Ej. Aplicar en la tarde, cubrir bien el envés. Repetir a los 8 días.">${h(ui.recInd || "")}</textarea></label>
        ${bloqueProx}
        ${prodsT.length ? `<details class="op2-det"><summary>Orden de mezcla</summary>${orden.pasos.filter((p) => p.productos.length || p === orden.pasos[0] || p === orden.pasos[orden.pasos.length - 1]).map((p) => `<div class="paso"><span class="num">${++nOrd.v}</span><div>${p.productos.length ? `<b>${p.productos.map((x) => h(x.nombre)).join(", ")}</b> · ${h(p.texto)}` : h(p.texto)}</div></div>`).join("")}</details>` : ""}
        ${m.length && !faltaTq ? `<details class="op2-det"><summary>Para comprar · ${faltaTq ? "falta el número de tanques" : dinero(costoCompra)}</summary>${compra.map((c) => `<div class="fila" style="font-size:14px"><span><b>${h(c.p.nombre)}</b></span><span style="text-align:right">${c.texto ? h(c.texto) : "Ver etiqueta"}${c.costo !== null && c.costo !== undefined ? "<br><b>" + dinero(c.costo) + "</b>" : ""}</span></div>`).join("")}</details>` : ""}
        <div class="op2-total"><span>Total${hayTanque && !faltaTq ? ` <small>· para ${L.fmt(cargas, 1)} ${esTq ? (cargas === 1 ? "tanque" : "tanques") : (cargas === 1 ? "bomba" : "bombas")}</small>` : ""}</span><b>${faltaTq ? "—" : dinero(costoCompra)}</b></div>
        ${casillaCostos()}${casillaVerVisita()}
        <div class="rec-acc"><button class="btn wa" id="recetar" ${m.length && !faltaTq ? "" : "disabled"}>${ic.wa}Enviar receta${agrTxt ? " a " + h(agrTxt.split(" ")[0]) : ""}</button><button class="btn sec" id="recGuardar" ${m.length && !faltaTq ? "" : "disabled"}>Guardar</button><button class="btn sec" id="vaciar">Nueva receta</button></div>`;
      return `${cab}<main class="cont op2-cont">${pasos}${cuerpo}</main>`;
    }
    // relación N:K de la mezcla al suelo contra el propósito elegido (técnico), con sugerencias para cumplirla
    const aporteSuelo = () => { const a = { n: 0, p: 0, k: 0, mgo: 0 }; sueloM.forEach((x) => { const p = PR(x.producto_id), np = p && L.npkDe(p), kg = Number(dzDe(x)) || 0; if (p) a.mgo += kg * L.mgoDe(p) / 100; if (np) { a.n += kg * np.n / 100; a.p += kg * np.p / 100; a.k += kg * np.k / 100; } }); return a; };
    const cumpleReg = (rg, a) => { const r = a.k > 0 ? a.n / a.k : a.n > 0 ? Infinity : 0, mayor = ["n", "p", "k"].reduce((mm, e) => (a[e] > a[mm] ? e : mm), "n");
      if (rg.porReq) return { ok: true, r, mayor }; // maíz: sin N:K fijo
      const okMayor = rg.mayor ? (a[mayor] > 0 && mayor === rg.mayor) || a[rg.mayor] >= a[mayor] - 1e-6 : !rg.pnMin || (a.n > 0 ? a.p / a.n : 99) >= rg.pnMin - 1e-6;
      const okR = isFinite(r) && r >= rg.min - 1e-6 && r <= rg.max + 1e-6, pk = a.k > 0 ? a.p / a.k : a.p > 0 ? Infinity : 0, okPK = !rg.pkMin || (pk >= rg.pkMin - 1e-6 && pk <= rg.pkMax + 1e-6);
      return { ok: okMayor && okR && okPK, r, mayor }; };
    const sugerirAjuste = (rg, a) => { const out = [];
      edaficosTodos().filter((p) => L.npkDe(p) && !esMgP(p)).forEach((p) => { const np = L.npkDe(p), kgS = L.kgSacoDe(p);
        for (let sc = 0.5; sc <= 6; sc += 0.5) { const kg = sc * kgS; if (cumpleReg(rg, { n: a.n + kg * np.n / 100, p: a.p + kg * np.p / 100, k: a.k + kg * np.k / 100 }).ok) { out.push({ p, sc, kg }); break; } } });
      return out.sort((x, y) => x.kg - y.kg).slice(0, 3); };
    let nkRes = null;
    const bloqueNK = !tec || !haySuelo ? "" : (() => {
      const a = aporteSuelo(), r = a.k > 0 ? a.n / a.k : a.n > 0 ? Infinity : 0, cid = (lote && lote.cultivo_id) || cultivoDeTexto(ui.recCult) || rf.cid || "", f1 = (v) => L.fmt(v, 1);
      const ops = [["siembra", "Establecimiento / arranque"], ["desarrollo", "Desarrollo / crecimiento"]].concat(cid === "maiz" ? [["prefloracion", "Prefloración"], ["llenado", "Llenado de grano"]] : [["floracion", "Floración / producción"], ["engrose", "Engrose / llenado"]]).concat(cid === "pitahaya" ? [["recuperacion", "Recuperación de plantas amarillas"]] : []);
      let sel = ui.recProp; if (sel === undefined) { const rr = rf.etapa ? L.reglaDeEtapa(rf.etapa, cid) : null; const o = rr && ops.find(([w]) => (L.reglaDeEtapa(w, cid) || {}).clave === rr.clave); sel = o ? o[0] : ""; }
      const rg = sel ? L.reglaDeEtapa(sel, cid) : null, c = rg ? cumpleReg(rg, a) : null;
      const sug = c && !c.ok ? sugerirAjuste(rg, a) : [];
      nkRes = { prop: (ops.find(([w]) => w === sel) || [])[1] || "", a, r, rg, c, sug };
      return `<div class="card nk-blq" id="nkBlq"><b>Relación N:K de la mezcla</b>
        <span class="mini">N ${f1(a.n)} · P₂O₅ ${f1(a.p)} · K₂O ${f1(a.k)} kg/ha · N:K ${h(txtRatio(r))}</span>
        ${a.k > 0 ? avisoKMg(a) : ""}
        <label class="campo">Propósito de la fertilización<select id="recProp"><option value="">— Elige el propósito —</option>${ops.map(([w, t]) => `<option value="${w}" ${sel === w ? "selected" : ""}>${h(t)}</option>`).join("")}</select></label>
        ${rg ? reglasOp2({ regla: rg, aporte: a, ratio: r, mayor: c.mayor, lista: sueloM }) + `<span class="mini">Pide: ${h(rg.texto)}.</span>` : ""}
        ${c && !c.ok ? `<div class="aviso ambar">${ic.alerta}<div><b>Para cumplir el propósito</b>${sug.length ? sug.map((x) => `<button type="button" class="btn sec chico" style="margin-top:6px;width:100%" data-nk="${h(String(x.p.id))}|${x.kg}">+ ${fracTxt(x.sc)} ${x.sc > 1 ? "sacos" : "saco"} de ${h(x.p.nombre)} por ha</button>`).join("") : `<div class="mini">Con un solo fertilizante más no se logra: ajusta los sacos de los que ya tienes.</div>`}</div></div>` : ""}</div>`; })();
    // formulario para crear un producto de otra marca (agroquímico o fertilizante) desde Recetar
    const bloqueNuevo = (tipo) => { const rn = ui.recNuevo; if (!rn || rn.tipo !== tipo) return "";
      return `<div class="card nuevo-prod" id="nvBox"><b>Nuevo producto de otra marca</b><span class="mini">Se guarda en la base de CampoGuía: tú y los demás usuarios lo encontrarán al buscar.</span>
        <label class="campo">Nombre comercial<input id="npNom" value="${h(rn.nombre)}"></label>
        ${tipo === "fert" ? `<div class="grid2"><label class="campo">N (%)<input id="npN" inputmode="decimal"></label><label class="campo">P₂O₅ (%)<input id="npP" inputmode="decimal"></label></div>
          <div class="grid2"><label class="campo">K₂O (%)<input id="npK" inputmode="decimal"></label><label class="campo">Kg por saco<input id="npKg" inputmode="decimal" value="50"></label></div>
          <div class="grid2"><label class="campo">Precio del saco (opcional)<input id="npPre" inputmode="decimal"></label><label class="campo">Empresa (opcional)<input id="npEmp"></label></div>`
        : `<label class="campo">Ingrediente activo (en la etiqueta)<input id="npIa" placeholder="Ej. tebuconazol, mancozeb…"></label>
          <div class="grid2"><label class="campo">Presentación<input id="npCant" inputmode="decimal" placeholder="Ej. 1"></label><label class="campo">Unidad<select id="npUni"><option>L</option><option>cc</option><option>kg</option><option>g</option></select></label></div>
          <div class="grid2"><label class="campo">Precio (opcional)<input id="npPre" inputmode="decimal" placeholder="USD"></label><label class="campo">Empresa (opcional)<input id="npEmp"></label></div>
          <label class="campo">Dosis por ${h(volTxt())} (cc o g)<input id="npDos" inputmode="decimal" placeholder="Según la etiqueta"></label>`}
        <span class="mini" id="npErr" style="color:#a1281c"></span>
        <div class="acciones"><button type="button" class="btn sec" id="npNo">Cancelar</button><button type="button" class="btn" id="npSi">Guardar y agregar</button></div></div>`; };
    const bloqueMisDatos = !tec && op2Ag() && !ui.recEditar ? `<button type="button" class="op2-datos-chips" id="recEdit">${[cultNom, ra && ra.etapa ? ra.etapa : "", L.fmt(haSuelo, 2) + " ha", hayTanque || !haySuelo ? (esTq ? L.fmt(cargas, 1) + " tanques" : L.fmt(cargas, 1) + " " + (cargas === 1 ? "bomba" : "bombas")) : "", pha ? L.fmt(pha, 0) + " pl/ha" : ""].filter(Boolean).map((t, i) => `<span class="${i ? "" : "v"}">${h(t)}</span>`).join("")}${ic.editar}</button>${ra && (ra.problemas || ra.ultima) ? `<div class="op2-asis-datos">${ra.problemas ? `<span><b>Problemas:</b> ${h(ra.problemas)}</span>` : ""}${ra.ultima ? `<span><b>Última aplicación:</b> ${h(ra.ultima)}</span>` : ""}</div>` : ""}`
      : !tec && op1() && !ui.recEditar ? sec(1, "Mis datos", `<div class="op1-resumen"><span>${h([lote ? lote.nombre : "", (cultivo(cultSel) || {}).nombre || "", L.fmt(haSuelo, 2) + " ha", pha ? L.fmt(pha, 0) + " pl/ha" : "", esTq ? L.fmt(tqHa, 1) + " tanques de " + TANQUE() + " L por ha" : "Bomba " + BOMBA() + " L × " + L.fmt(cargas, 1)].filter(Boolean).join(" · "))}</span><button type="button" class="btn sec chico" id="recEdit">Editar</button></div>`) :
        sec(1, tec ? "Datos del agricultor" : "Mis datos", `
          ${tec ? `${lotes.length ? `<label class="campo">Lote del agricultor<select id="recLoteT"><option value="">— Escribir los datos a mano —</option>${agricultoresTec().map((a) => `<optgroup label="${h(a.nombre || "Mis lotes")}">${a.lotes.map((l) => `<option value="${h(l.id)}" ${lote && String(l.id) === String(lote.id) ? "selected" : ""}>${h([l.nombre, cultLote(l), l.hectareas ? L.fmt(Number(l.hectareas)) + " ha" : ""].filter(Boolean).join(" · "))}</option>`).join("")}</optgroup>`).join("")}</select><small>Llena agricultor, cultivo, hectáreas y plantas por ha. <a href="#/lotes?nuevo=1">+ Crear lote de un agricultor</a></small></label>`
            : `<span class="mini">Crea en «Mis lotes» los lotes de los agricultores que visitas y aquí los eliges para llenar la receta rápido. <a href="#/lotes?nuevo=1">+ Crear lote</a></span>`}
            <div class="grid2"><label class="campo">Agricultor<input id="recAgr" value="${h(ui.recAgr || "")}" placeholder="Nombre"></label>
            <label class="campo">Celular del agricultor<input id="recTel" type="tel" inputmode="tel" value="${h(ui.recTel || "")}" placeholder="09…"></label></div>
            <label class="campo">${loteNuevo ? "Cultivo" : "Cultivo / lote"}<input id="recCult" value="${h(ui.recCult || "")}" placeholder="${loteNuevo ? "Ej. Pitahaya" : "Ej. Pitahaya, lote 2"}"></label>${op2Tec() ? "" : bloqueVisita}`
          : `<div class="grid2"><label class="campo">Lote<select id="recLote"><option value="">—</option>${lotes.map((l) => `<option value="${h(l.id)}" ${lote && String(l.id) === String(lote.id) ? "selected" : ""}>${h(l.nombre)}</option>`).join("")}</select></label>
            <label class="campo">Cultivo<select id="recCultivo"><option value="">—</option>${cultivos().map((c) => `<option value="${h(c.id)}" ${c.id === cultSel ? "selected" : ""}>${h(c.nombre)}</option>`).join("")}</select></label></div>`}
          <div class="grid2"><label class="campo">Hectáreas<input id="haSuelo" inputmode="decimal" value="${h(ui.mezclaHa || (tec && loteNuevo ? "" : D.sesion.perfil.hectareas || "1"))}" ${tec && loteNuevo ? 'placeholder="Ej. 1,5"' : ""}></label>
          <label class="campo"><span>Total de plantas del lote</span><input id="recTot" inputmode="numeric" value="${h(totPl)}" placeholder="Ej. 600">${pha > 0 && haSuelo > 0 ? `<small>= ${L.fmt(Math.round(pha), 0)} plantas por ha</small>` : ""}</label></div>
          ${tec ? camposLoteNuevo : ""}
          ${segVol()}
          ${esTq ? `<label class="campo"><span>Tanques de ${TANQUE()} L usados en 1 ha <button type="button" class="info-i" data-info="Escribe cuántos tanques de ${TANQUE()} L gastas para fumigar bien 1 hectárea de tu cultivo, mojando todas las plantas sin que escurra (ej. 2 tanques = ${L.fmt(TANQUE() * 2)} L por ha). Depende del tamaño de las plantas y del equipo: plantas pequeñas o recién sembradas usan menos; plantas grandes o en producción usan más. Pon siempre lo de 1 ha, aunque tu lote sea más grande o más pequeño: con este dato y las hectáreas, la app calcula cuántos tanques aplicarás en total, cuánto producto comprar y su costo." aria-label="Ayuda">i</button></span><span class="unido"><input id="cargasHa" inputmode="decimal" value="${h(coma(tqHa))}" placeholder="Ej. 2"><span>tanques/ha</span></span>${haSuelo > 0 ? `<small>Para ${L.fmt(haSuelo, 2)} ha: <b>${L.fmt(cargas, 1)} ${cargas === 1 ? "tanque" : "tanques"}</b> en total.</small>` : ""}</label>`
            : `<label class="campo">Bombas de ${BOMBA()} L a aplicar<span class="unido"><input id="cargas" inputmode="decimal" value="${h(ui.mezclaCargas || "1")}"><span>bombas</span></span></label>`}
          ${!tec && op1() ? `<button type="button" class="btn sec chico" id="recListo">Listo</button>` : ""}`);
    if (op2Ag()) pintar(htmlRecetaOp2(), "mezcla"); else if (op2Tec()) pintar(htmlRecetarOp2Tec(), "mezcla"); else
    pintar(`${barra(tec ? "Recetar" : "Mi mezcla", tec ? "Asesoría propia" : "Compatibilidad, orden y costos", "#/")}
      <main class="cont">
        ${segRec}
        ${bloqueMisDatos}
        ${sec(2, "Productos para fumigar", `
          ${cajaBuscaProd("Buscar producto", "P")}${bloqueNuevo("agro")}
          ${tanqueM.map((x) => { const p = PR(x.producto_id); return `<div class="rec-item"><div class="tx"><b>${h(p.nombre)}</b><span class="mini">${h(fmtD(x))} por ${h(volTxt())}${p.formulacion && L.ORDEN_FORMULACION[p.formulacion] ? " · " + h(p.formulacion) : ""}${p.otra_marca ? " · otra marca" : ""}</span>${selDosis(x)}</div><span style="display:flex;gap:6px;align-items:center">${selVia(x)}${quitar(x)}</span></div>`; }).join("") || `<span class="mini">Busca por producto${tec ? ", ingrediente activo, grupo químico" : ""}, plaga, enfermedad o etapa.</span>`}
          ${prodsT.length >= 2 || prodsD.length >= 2 ? (rev.length ? rev.map((r) => `<div class="aviso ${r.nivel === "incompatible" ? "rojo" : r.nivel === "precaucion" ? "ambar" : "verde"}"><span class="pill ${r.nivel === "incompatible" ? "rojo" : r.nivel === "precaucion" ? "ambar" : "verde"}">${r.nivel === "incompatible" ? "NO MEZCLAR" : r.nivel === "precaucion" ? "PRECAUCIÓN" : "OK"}</span><div>${r.a ? `<b>${h(nombre(r.a))} + ${h(nombre(r.b))}:</b> ` : ""}${h(r.nota || "")}</div></div>`).join("")
            : `<div class="aviso verde"><span class="pill verde">SIN ALERTAS</span><div>No hay incompatibilidades registradas. Igual haz la <b>prueba del frasco</b> antes de llenar el tanque.</div></div>`) : ""}
          ${prodsT.length ? `${op1() ? `<details class="op1-orden"><summary>Orden de mezcla</summary>` : `<div class="etq">Orden de mezcla</div>`}
            ${orden.pasos.filter((p) => p.productos.length || p === orden.pasos[0] || p === orden.pasos[orden.pasos.length - 1]).map((p) => `<div class="paso"><span class="num">${++n}</span><div>${p.productos.length ? `<b>${p.productos.map((x) => h(x.nombre)).join(", ")}</b> · ${h(p.texto)}` : h(p.texto)}</div></div>`).join("")}
            <span class="mini">Agrega un producto a la vez y espera que se disuelva antes del siguiente. Usa agua con pH entre 5 y 6.</span>${op1() ? "</details>" : ""}` : ""}`)}
        ${sec(3, "Fertilización al suelo", `
          ${cajaBuscaProd("Buscar fertilizante", "F", "Fertilizante, fórmula o etapa…")}${bloqueNuevo("fert")}
          ${sueloM.map((x) => { const p = PR(x.producto_id), c = compra[idx(x)]; return `<div class="rec-item"><div class="tx"><b>${h(p.nombre)}</b>${p.otra_marca ? `<span class="mini">Otra marca${p.concentracion ? " · " + h(p.concentracion) : ""}</span>` : ""}<span class="mini">Dosis requerida por ha por aplicación: <b>${h(fmtD(x))}</b>${c && c.texto ? " · " + h(c.texto) + " para " + L.fmt(haSuelo, 2) + " ha" : ""}</span>${selSacos(x)}</div><span style="display:flex;gap:6px;align-items:center">${quitar(x)}</span></div>`; }).join("") || `<span class="mini">Agrega fertilizantes al suelo o envíalos desde el plan de fertilización.</span>`}
          ${resSuelo.length ? `<div class="aviso verde" style="flex-direction:column;align-items:flex-start;gap:4px">${resSuelo.map((t, i) => i ? `<span>${h(t)}.</span>` : `<b>${h(t)}.</b>`).join("")}</div>` : ""}
          ${obsSuelo ? `<span class="mini"><b>Detalles de la mezcla:</b> ${h(obsSuelo)}</span>` : ""}${bloqueNK}`)}
        ${m.length ? sec(4, "Costos", `
          ${compra.map((c) => `<div class="fila" style="font-size:14px;border-top:1px solid var(--borde);padding-top:8px"><span><b>${h(c.p.nombre)}</b><br><span class="mini">${c.total !== null ? h(L.cantidad(c.total, c.unidad || c.p.unidad)) + " en total" : "Ver etiqueta"}</span></span><span style="text-align:right">${c.texto ? h(c.texto) : "—"}${c.costo !== null && c.costo !== undefined ? `<br><b>${dinero(c.costo)}</b>` : ""}</span></div>`).join("")}
          ${hayTanque ? `<div class="fila" style="border-top:1px solid var(--borde);padding-top:8px"><span>Productos para fumigar aprox.</span><b>${dinero(costoProd)}</b></div>` : ""}
          ${haySuelo ? `<div class="fila"${hayTanque ? "" : ` style="border-top:1px solid var(--borde);padding-top:8px"`}><span>Fertilizantes aprox.${` · ${L.fmt(haSuelo, 2)} ha`}</span><b>${dinero(costoFert)}</b></div>` : ""}
          <div class="fila" style="border-top:1px solid var(--borde);padding-top:8px"><span><b>Costo total aprox.</b>${haySuelo ? ` · ${L.fmt(haSuelo, 2)} ha` : ""}</span><b>${dinero(costoCompra)}</b></div>
          ${sinPrecio.length ? `<div class="aviso ambar">${ic.alerta}<div>No incluido en el total por falta de precio: <b>${h(sinPrecio.join(", "))}</b>. El costo final será mayor.</div></div>` : ""}
          ${hayTanque ? `<div class="fila"><span class="mini">${txtCostoEquipo}</span><b>${dinero(costoEquipoMezcla)}</b></div>` : ""}
          <span class="mini">Costos referenciales y aproximados según el PVP; pueden variar según el punto de venta o el almacén.</span>`) : ""}
        ${m.length ? sec(5, tec ? "Indicaciones y receta" : "Mi mezcla", tec ? `
          <label class="campo">Indicaciones y recomendaciones<textarea id="recInd" rows="3" placeholder="Ej. Aplicar en la tarde, cubrir bien el envés. Repetir a los 8 días.">${h(ui.recInd || "")}</textarea></label>
          ${bloqueProx}
          <span class="mini">Se crea un PDF con la receta, el orden, las dosis y tus indicaciones para enviarlo por WhatsApp.</span>
          ${casillaCostos()}${casillaVerVisita()}
          <div class="rec-acc"><button class="btn wa" id="recetar">${ic.wa}Enviar receta</button><button class="btn sec" id="recGuardar">Guardar</button><button class="btn sec" id="vaciar">Nueva receta</button></div>` : `
          <button class="btn" id="recBajar">${ic.descarga}Descargar mi mezcla (PDF)</button>
          <a class="btn wa" target="_blank" rel="noopener" href="${h(waLink("Hola, quiero validar esta mezcla: " + m.map((x) => PR(x.producto_id).nombre + " " + fmtD(x) + (esSuelo(x) ? "" : " por " + volTxt())).join(", ") + ". ¿Está bien?"))}">${ic.wa}Validar mezcla con mi asesor</a>
          ${op1() ? `<div class="acciones"><button class="btn sec" id="reg">Registrar en mi lote</button></div><button type="button" class="enlace op1-vaciar" id="vaciar">Vaciar mi mezcla</button>` : `<div class="acciones"><button class="btn sec" id="reg">Registrar en mi lote</button><button class="btn peligro" id="vaciar">Vaciar</button></div>`}`) : ""}
      </main>`, "mezcla");
    conectarSeg();
    conectarVol(vMezcla);
    $$(".op2-agregar").forEach((d) => d.addEventListener("toggle", () => { if (!d.open && ui.op2Add) { ui.op2Add = false; guardarUI(); } }));
    // lote nuevo: qué dato obligatorio falta (vacío si está completo)
    const faltaLoteNuevo = () => { if (!loteNuevo) return ""; const agr = (ui.recAgr || "").trim(), tel = (ui.recTel || "").replace(/\D/g, ""), ced = (ui.nlCed || "").replace(/\D/g, "");
      if (!agr) return "Escribe el nombre del agricultor"; if (tel.length < 9) return "Escribe el celular del agricultor"; if (!(ui.recCult || "").trim()) return "Escribe el cultivo";
      if (!(Number(String(ui.mezclaHa || "").replace(",", ".")) > 0)) return "Escribe las hectáreas del lote"; if (ced && D.cedulaValida && !D.cedulaValida(ced)) return "La cédula no es válida: revisa los 10 dígitos o déjala vacía"; return ""; };
    const crearLoteNuevo = () => {
      const agr = (ui.recAgr || "").trim().replace(/\s+/g, " "), ct = (ui.recCult || "").trim(), tc = sinTilde(ct);
      const cm = cultivos().find((c) => tc === sinTilde(c.nombre) || tc === sinTilde(c.id) || tc.includes(sinTilde(c.nombre)) || tc.includes(sinTilde(c.nombre).split(" ")[0]));
      const ya = agricultoresTec().find((a) => a.nombre && sinTilde(a.nombre) === sinTilde(agr)); // si ya existe, el lote se suma a ese agricultor
      const haL = Number(String(ui.mezclaHa || "").replace(",", ".")), phaL = Number(ui.recPha) || 0, k = ETAPAS_LOTE.indexOf(ui.nlEt || ""), lst = cm ? I.etapasLote[cm.id] || [] : [];
      const g = ui.nlGps && ui.nlGps.latitud ? { latitud: ui.nlGps.latitud, longitud: ui.nlGps.longitud, precision_m: ui.nlGps.precision_m, ubicacion_fecha: ui.nlGps.ubicacion_fecha } : {};
      const n0 = D.lotes().filter((x) => sinTilde(agrLote(x)) === sinTilde(agr)).length;
      const nuevo = D.guardarLote(Object.assign(g, { nombre: (ui.nlNom || "").trim() || "Lote " + (n0 + 1), cultivo_id: cm ? cm.id : null, cultivo_texto: ct || null,
        etapa_txt: ui.nlEt || null, etapa_id: k >= 0 && lst.length ? Number(lst[Math.min(k, lst.length - 1)].id) : null, provincia: ui.nlProv || D.sesion.perfil.provincia || null,
        sector: (ui.nlSec !== undefined ? ui.nlSec : D.sesion.perfil.sector || "").trim() || null, hectareas: haL, plantas: phaL ? Math.round(phaL * haL) : null,
        tanques_ha: ui.vol === "tanque" && haL > 0 && Number(String(ui.mezclaCargas || "").replace(",", ".")) > 0 ? Math.round(Number(String(ui.mezclaCargas).replace(",", ".")) / haL * 100) / 100 : null,
        agricultor_nombre: ya ? ya.nombre : agr, agricultor_cedula: (ui.nlCed || "").replace(/\D/g, "") || (ya && ya.cedula) || null, agricultor_telefono: (ui.recTel || "").trim() || (ya && ya.telefono) || null }));
      ["nlCed", "nlNom", "nlEt", "nlProv", "nlSec", "nlGps"].forEach((x) => { delete ui[x]; });
      aplicarLoteReceta(nuevo); guardarUI(); toast("Lote guardado en Mis lotes"); return nuevo; };
    const pasoReceta = (n) => { const ant = Number(ui.recPaso) || 1, h0 = pasosRuta[claveRuta(rutaDe(location.hash))];
      if (n > ant) guardarPaso(() => { ui.recPaso = ant; ui.op2Add = false; guardarUI(); vMezcla(); }); else if (n < ant && h0) h0.pop(); };
    $$("[data-paso]").forEach((b) => b.addEventListener("click", () => { if (loteNuevo && Number(b.dataset.paso) > 1 && (Number(ui.recPaso) || 1) === 1) { const fl = faltaLoteNuevo(); if (fl) { toast(fl); return; } crearLoteNuevo(); } pasoReceta(Number(b.dataset.paso)); ui.recPaso = Number(b.dataset.paso); ui.op2Add = false; guardarUI(); vMezcla(); window.scrollTo(0, 0); }));
    // Recetar: buscar al agricultor en la lista (por nombre, cédula, teléfono, sector, lote o cultivo)
    const rba = $("#recBuscaAgr"); if (rba) rba.addEventListener("input", () => { const pal = sinTilde(rba.value).trim().split(/\s+/); let n = 0;
      $$("[data-busca]").forEach((b) => { const si = pal.every((p) => b.dataset.busca.includes(p)); b.style.display = si ? "" : "none"; if (si) n++; });
      $("#recSinAgr").hidden = n > 0; });
    $$("[data-rlote]").forEach((b) => b.addEventListener("click", () => { const l = lotes.find((x) => String(x.id) === b.dataset.rlote); if (!l) return; aplicarLoteReceta(l); pasoReceta(2); ui.recPaso = 2; guardarUI(); vMezcla(); window.scrollTo(0, 0); }));
    const rEd = $("#recEdit"); if (rEd) rEd.addEventListener("click", () => { ui.recEditar = true; guardarUI(); vMezcla(); });
    const rLi = $("#recListo"); if (rLi) rLi.addEventListener("click", () => { ui.recEditar = false; guardarUI(); vMezcla(); });
    const re = () => { const y = window.scrollY; vMezcla(); window.scrollTo(0, y); };
    const cCos = $("#recCostos"); if (cCos) cCos.addEventListener("change", () => { ui.recCostos = cCos.checked ? "si" : "no"; guardarUI(); });
    $$("[data-q]").forEach((b) => b.addEventListener("click", () => { m.splice(Number(b.dataset.q), 1); S.set("mezcla", m); re(); }));
    $$("[data-sac]").forEach((sl) => sl.addEventListener("change", () => { const x = m[Number(sl.dataset.sac)], v = num(sl.value); if (!x) return;
      if (v > 0) { x.dosis_ha = Math.round(v * L.kgSacoDe(PR(x.producto_id)) * 100) / 100; S.set("mezcla", m); } re(); }));
    const agregar = (id, dosis) => { const p = PR(id); if (!p || m.some((x) => String(x.producto_id) === String(p.id))) return toast(esTecnico() ? "Ese producto ya está en tu receta" : "Ese producto ya está en mi mezcla"); m.push(itemMezcla(p, dosis !== undefined ? dosis : p.otra_marca ? null : L.dosisDe(p).min)); S.set("mezcla", m); ui.op2Add = true; guardarUI(); re(); };
    const nuevoProd = (nombre, tipo) => { ui.recNuevo = { nombre, tipo }; ui.op2Add = true; guardarUI(); re(); setTimeout(() => { const b = $("#nvBox"); if (b) b.scrollIntoView({ block: "center" }); }, 60); };
    const esFert = (p) => p.modo_aplicacion === "suelo_ha" || /ed[aá]fico|enmienda/i.test(p.categoria || "");
    conectarBuscaProd((id) => agregar(id), (p) => (p.modo_aplicacion || "tanque") === "tanque" && !esFert(p), "P", { nuevo: true, extra: () => otrasMarcas().map(pOtra), alNuevo: (n) => nuevoProd(n, "agro") });
    conectarBuscaProd((id) => agregar(id), (p) => p.modo_aplicacion === "suelo_ha" || (esFert(p) && (p.modo_aplicacion || "") !== "tanque"), "F", { extra: fertOtros, nuevo: true, alNuevo: (n) => nuevoProd(n, "fert") });
    // propósito y sugerencias N:K
    const rpSel = $("#recProp"); if (rpSel) rpSel.addEventListener("change", () => { ui.recProp = rpSel.value; guardarUI(); re(); });
    $$("[data-nk]").forEach((b) => b.addEventListener("click", () => { const [id, kg] = b.dataset.nk.split("|"), p = PR(id); if (!p) return; const ex = m.find((x) => String(x.producto_id) === String(p.id));
      if (ex) ex.dosis_ha = Math.round((Number(dzDe(ex)) + Number(kg)) * 10) / 10; else m.push(itemMezcla(p, Number(kg))); S.set("mezcla", m); re(); }));
    // dosis de otras marcas
    $$("[data-dosis]").forEach((el) => el.addEventListener("change", () => { const x = m[Number(el.dataset.dosis)]; if (!x) return; const v = num(el.value); x.dosis_tanque = v > 0 ? v / f : null; S.set("mezcla", m); re(); }));
    $$("[data-uni]").forEach((el) => el.addEventListener("change", () => { ui.recUnidad = ui.recUnidad || {}; ui.recUnidad[el.dataset.uni] = el.value; guardarUI(); re(); }));
    // crear un producto de otra marca que no está en la base: queda guardado para todos los usuarios
    const npNo = $("#npNo"); if (npNo) npNo.addEventListener("click", () => { ui.recNuevo = null; guardarUI(); re(); });
    const npSi = $("#npSi"); if (npSi) npSi.addEventListener("click", () => {
      const rn = ui.recNuevo || {}, v = (id) => String(($(id) || {}).value || "").trim(), nn = (id) => Number(v(id).replace(",", ".")) || 0, err = (t) => { $("#npErr").textContent = t; };
      const nombre = v("#npNom"); if (nombre.length < 2) return err("Escribe el nombre comercial.");
      if (rn.tipo === "fert") {
        if (!(nn("#npN") + nn("#npP") + nn("#npK") > 0)) return err("Escribe la fórmula: al menos uno de N, P₂O₅ o K₂O.");
        D.reportarProducto({ tipo: "fertilizante", nombre, n: nn("#npN"), p2o5: nn("#npP"), k2o: nn("#npK"), empresa: v("#npEmp") || null, kg_saco: nn("#npKg") || 50, precio_saco: v("#npPre") ? nn("#npPre") : null });
        ui.recNuevo = null; toast("Guardado como otra marca"); return agregar("f:" + normF(nombre));
      }
      const ia = v("#npIa"), grupo = OM.grupoDeIA(ia), cant = nn("#npCant"), uni = v("#npUni"), dato = { nombre, ingrediente_activo: ia || null, grupo: grupo || null, empresa: v("#npEmp") || null };
      if (cant > 0) Object.assign(dato, { contenido: cant * (uni === "L" || uni === "kg" ? 1000 : 1), contenido_unidad: uni === "kg" || uni === "g" ? "g" : "cc", pvp: v("#npPre") ? nn("#npPre") : null });
      try { D.reportarProducto(dato); } catch (er) {}
      const dos = nn("#npDos"); ui.recNuevo = null;
      toast("Guardado como otra marca: otros usuarios y tú lo encontrarán al buscar");
      agregar("o:" + OM.norm(nombre), dos > 0 ? dos / f : null);
    });
    const cambio = (id, k, cb) => { const el = $("#" + id); if (el) el.addEventListener("change", () => { ui[k] = el.value; if (cb) cb(el.value); guardarUI(); re(); }); };
    const tqOk = () => { const i = $("#pideTq"), v = num(i && i.value), l = lotes.find((x) => String(x.id) === String(ui.recLote)); if (!(v > 0)) { toast("Escribe cuántos tanques usa en 1 ha"); return; }
      ui.vol = "tanque"; ui.mezclaCargas = coma(v * (haSuelo > 0 ? haSuelo : 1)); ui.sinCargas = ""; if (l) D.guardarLote(Object.assign({}, l, { tanques_ha: v })); guardarUI(); re(); };
    const bTq = $("#pideTqOk"); if (bTq) bTq.addEventListener("click", tqOk);
    cambio("cargas", "mezclaCargas", () => { ui.sinCargas = ""; });
    cambio("haSuelo", "mezclaHa", (v) => { if (esTq) ui.mezclaCargas = coma(tqHa * num(v)); });   // con tanque se mantienen los tanques por ha
    const cHa = $("#cargasHa"); if (cHa) cHa.addEventListener("change", () => { ui.sinCargas = ""; ui.mezclaCargas = coma(num(cHa.value) * (haSuelo > 0 ? haSuelo : 1)); guardarUI(); re(); });
    const iTq = cHa ? cHa.closest("label").querySelector("[data-info]") : null; if (iTq) iTq.addEventListener("click", (e) => { e.preventDefault(); UI.avisar(iTq.dataset.info); }); cambio("recTot", "recTot", (v) => { if (!num(v)) ui.recPha = ""; }); cambio("recCultivo", "recCultivo", () => { ui.recCultTxt = ""; });
    cambio("recLote", "recLote", (v) => { const l = lotes.find((x) => String(x.id) === String(v)); if (!l) return; ui.recCultTxt = "";
      if (l.cultivo_id) ui.recCultivo = l.cultivo_id; if (l.hectareas) ui.mezclaHa = String(l.hectareas);
      delete ui.recTot; if (l.plantas && Number(l.hectareas)) ui.recPha = String(Math.round(Number(l.plantas) / Number(l.hectareas)));
      if (Number(l.tanques_ha) > 0 && Number(l.hectareas) > 0) { ui.vol = "tanque"; ui.mezclaCargas = String(Math.round(Number(l.tanques_ha) * Number(l.hectareas) * 100) / 100).replace(".", ","); } });
    const rlt = $("#recLoteT"); if (rlt) rlt.addEventListener("change", () => { const l = lotes.find((x) => String(x.id) === String(rlt.value));
      if (l) aplicarLoteReceta(l); else ui.recLote = ""; guardarUI(); re(); });
    [["recAgr", "recAgr"], ["recTel", "recTel"], ["recCult", "recCult"], ["recInd", "recInd"]].forEach(([id, k]) => { const el = $("#" + id); if (el) el.addEventListener("input", () => { ui[k] = el.value; guardarUI(); }); });
    $$("[data-via]").forEach((sl) => sl.addEventListener("change", () => { ui.recVia[sl.dataset.via] = sl.value; guardarUI(); re(); }));
    // visita de campo
    $$("[data-vis]").forEach((b) => b.addEventListener("click", () => { ui.recVisita = b.dataset.vis; if (ui.recVisita === "si" && !ui.recProx) ui.recProx = "15"; guardarUI(); re(); }));
    const vpb = $("#visProxBlq"); if (vpb) conectarProxVisita(vpb, "recProx", "recProxF", re);
    // lote nuevo (visita de campo a un agricultor que no está en Mis lotes)
    [["nlCed", "nlCed"], ["nlNom", "nlNom"], ["nlSec", "nlSec"]].forEach(([id, k]) => { const el = $("#" + id); if (el) el.addEventListener("input", () => { ui[k] = el.value; guardarUI(); }); });
    [["nlEt", "nlEt"], ["nlProv", "nlProv"]].forEach(([id, k]) => { const el = $("#" + id); if (el) el.addEventListener("change", () => { ui[k] = el.value; guardarUI(); }); });
    if (loteNuevo) conectarUbicacion({ alGuardar: (u) => { ui.nlGps = u; guardarUI(); } });
    const nlg = $("#nlGuardar"); if (nlg) nlg.addEventListener("click", () => { const fl = faltaLoteNuevo(); if (fl) { toast(fl); return; } crearLoteNuevo(); re(); });

    const va = $("#vaciar"); if (va) va.addEventListener("click", () => { S.set("mezcla", []); S.set("recFert", null); delete ui.recOrigen; delete ui.recAsis; delete ui.recCultTxt; delete ui.recTot; ["recVisita", "recProx", "recProxF", "recVisitaId", "recUid", "nlCed", "nlNom", "nlEt", "nlProv", "nlSec", "nlGps"].forEach((k) => { delete ui[k]; }); if (op2Tec()) { ui.recPaso = 1; ui.recLote = ""; ui.recAgr = ""; ui.recTel = ""; ui.recCult = ""; ui.recInd = ""; } guardarUI(); re(); });
    const reg = $("#reg"); if (reg) reg.addEventListener("click", () => {
      prefill = { actividad: hayTanque ? "Fumigación planta" : "Fertilización al suelo", lineas: m.map((x) => { const dz = dzDe(x);
        return esSuelo(x) ? { producto_id: x.producto_id, dosis: dz, unidad: "kg/ha" } : { producto_id: x.producto_id, dosis: dz !== null ? Math.round(dz * f * 10) / 10 : null, unidad: PR(x.producto_id).unidad + "/" + volL() + " L" }; }) };
      location.hash = "#/registrar" + (lote ? "?lote=" + encodeURIComponent(lote.id) : "");
    });
    if (!m.length) return;
    // receta en PDF: el técnico la comparte por WhatsApp; el agricultor la descarga
    const pasos = orden.pasos.filter((p) => p.productos.length || p === orden.pasos[0] || p === orden.pasos[orden.pasos.length - 1])
      .map((p, i) => `${i + 1}. ${p.productos.length ? p.productos.map((x) => x.nombre).join(", ") + " · " + p.texto : p.texto}`);
    const equipo = ui.vol === "tanque" ? `tanques de ${TANQUE()} L` : `bombas de ${BOMBA()} L`;
    const avisos = prodsT.length >= 2 || prodsD.length >= 2 ? (rev.length ? rev.map((r) => ({ nivel: r.nivel === "incompatible" ? "rojo" : r.nivel === "precaucion" ? "ambar" : "verde", texto: (r.nivel === "incompatible" ? "NO MEZCLAR. " : r.nivel === "precaucion" ? "PRECAUCIÓN. " : "") + (r.a ? nombre(r.a) + " + " + nombre(r.b) + ": " : "") + (r.nota || "") })) : [{ nivel: "verde", texto: "Sin incompatibilidades registradas. Haga la prueba del frasco antes de llenar el tanque." }]) : [];
    const conCostos = () => !tec || ui.recCostos !== "no";
    const texto = () => [`*${NOMBRE} · ${tec ? "Receta" : "Mi mezcla de campo"}*`, hayTanque ? `${L.fmt(cargas, 1)} ${equipo}` : "", "", hayTanque ? `*Dosis por ${volTxt()}:*` : ""].concat(tanqueM.map((x) => `• ${PR(x.producto_id).nombre}: ${fmtD(x)}`))
      .concat(haySuelo ? ["", "*Al suelo (dosis requerida por ha por aplicación):*"].concat(sueloM.map((x) => `• ${PR(x.producto_id).nombre}: ${fmtD(x)}`)).concat(resSuelo.map((t) => t + ".")).concat(obsSuelo ? ["_Detalles de la mezcla:_ " + obsSuelo] : []) : [])
      .concat(conCostos() ? ["", "*Para comprar:*"].concat(compra.map((c) => `• ${c.p.nombre}: ${c.texto || "ver etiqueta"}`)).concat([`Costo total aprox.: ${dinero(costoCompra)}`]).concat(sinPrecio.length ? [`Nota: no incluido en el total (sin precio): ${sinPrecio.join(", ")}.`] : []) : []).concat(pasos.length ? ["", "*Orden de mezcla:*"].concat(pasos) : []).filter((x, i, l) => x !== "" || l[i - 1] !== "").join("\n");
    const armar = () => { const per = D.sesion.perfil, ahora = new Date(), tel = String(per.telefono || "").replace(/\D/g, "");
      const nomPer = [per.nombres, per.apellidos].filter(Boolean).join(" ");
      return { marca: NOMBRE, logo: tec ? logoPDF() : null, institucion: tec ? per.institucion || "" : "", titulo: tec ? "Receta técnica" : "Mi mezcla de campo", deAgricultor: !tec, fecha: ahora.toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" }),
        tecnico: tec ? nomPer : "", telefonoTecnico: tec && tel ? "Cel. " + tel : "", agricultor: tec ? [(ui.recAgr || "").trim(), (ui.recTel || "").trim() ? "Cel. " + (ui.recTel || "").trim() : ""].filter(Boolean).join(" · ") : nomPer,
        cultivo: tec ? (ui.recCult || "").trim() : [lote ? lote.nombre : "", cultNom, ra && ra.etapa ? "etapa " + ra.etapa.toLowerCase() : ""].filter(Boolean).join(" · "),
        extra: (haSuelo > 0 ? [["Superficie", L.fmt(haSuelo, 2) + " ha" + (pha ? " · " + L.fmt(Math.round(pha * haSuelo), 0) + " plantas" : "")]] : []).concat(ra ? [tec && ra.etapa ? ["Etapa", ra.etapa] : null, ra.problemas ? ["Problemas", ra.problemas] : null, ra.ultima ? ["Última aplic.", ra.ultima] : null].filter(Boolean) : [])
          .concat(visSi ? [["Visita de campo", fechaMedia(hoy()) + (proxFechaDe(ui.recProx, ui.recProxF) ? " · Próxima visita: " + fechaMedia(proxFechaDe(ui.recProx, ui.recProxF)) : "")]] : []),
        equipo: [hayTanque ? `${L.fmt(cargas, 1)} ${cargas === 1 ? equipo.replace(/^tanques/, "tanque").replace(/^bombas/, "bomba") : equipo}` : "", haySuelo ? "Fertilización al suelo" : ""].filter(Boolean).join(" · "),
        productos: tanqueM.map((x) => { const p = PR(x.producto_id), c = compra[idx(x)];
          return { nombre: p.nombre, ia: p.concentracion || p.ingrediente_activo || "", dosis: `${fmtD(x)} por ${volTxt()}`, tipo: tipoUsoProd(p), via: viaDe(x), total: c.total !== null ? L.cantidad(c.total, p.unidad) + " en total" : "Ver etiqueta" }; }),
        fertilizantes: sueloM.map((x) => { const p = PR(x.producto_id), c = compra[idx(x)], dz = dzDe(x);
          return { nombre: p.nombre, ia: p.concentracion || p.ingrediente_activo || "", dosis: dz === null ? "Ver etiqueta" : L.fmt(dz) + " kg/ha", tipo: tipoUsoProd(p), via: viaDe(x), total: dz === null ? "Ver etiqueta" : sacosRec(dz * haSuelo, L.kgSacoDe(p)), porPlanta: gPlanta && dz !== null ? L.fmt(Math.round(gPlanta * dz / kgHaSuelo), 0) + " g" : "-" }; }),
        totalSuelo: haySuelo && kgHaSuelo ? { total: sacosRec(kgHaSuelo * haSuelo, 50), porPlanta: gPlanta ? L.fmt(gPlanta, 0) + " g" : "-" } : null, haTxt: L.fmt(haSuelo, 2) + " ha",
        resumenSuelo: resSuelo.concat(gPlanta ? [`Cómo se calcula: ${L.fmt(kgHaSuelo * haSuelo)} kg de mezcla para ${L.fmt(haSuelo, 2)} ha ÷ ${L.fmt(Math.round(pha * haSuelo), 0)} plantas = ${L.fmt(gPlanta, 0)} g por planta (redondeado de 10 en 10)`] : []), obsSuelo,
        notaSuelo: haySuelo && gPlanta ? `${sueloM.length > 1 ? "Mezclar los fertilizantes en fórmula y aplicar" : "Aplicar"} ${L.fmt(gPlanta, 0)} g por planta.` : "",
        pasos, avisos,
        precauciones: prods.filter((p) => !esNutri(p)).filter((p) => L.carenciaDe(p, (lote && lote.cultivo_id) || ui.cultivo) || L.notaHerbicida(p, (lote && lote.cultivo_id) || ui.cultivo) || (p.reingreso_horas !== null && p.reingreso_horas !== undefined))
          .map((p) => L.notaHerbicida(p, (lote && lote.cultivo_id) || ui.cultivo) ? `${p.nombre}: ${L.notaHerbicida(p, (lote && lote.cultivo_id) || ui.cultivo)}` : `${p.nombre}: ${L.carenciaDe(p, (lote && lote.cultivo_id) || ui.cultivo) ? "carencia " + L.carenciaDe(p, (lote && lote.cultivo_id) || ui.cultivo).dias + " días" + (L.carenciaDe(p, (lote && lote.cultivo_id) || ui.cultivo).estimada ? " (estimada, confirme en la etiqueta)" : "") : ""}${L.carenciaDe(p, (lote && lote.cultivo_id) || ui.cultivo) && p.reingreso_horas !== null && p.reingreso_horas !== undefined ? " · " : ""}${p.reingreso_horas !== null && p.reingreso_horas !== undefined ? "reingreso " + p.reingreso_horas + " h" : ""}`)
          .concat(["Lea siempre la etiqueta. Use equipo de protección personal (guantes, mascarilla, gafas y ropa larga).", "No fumigue con viento fuerte ni antes de lluvia. Lave el equipo y no contamine fuentes de agua."]),
        compras: (conCostos() ? compra : []).map((c) => [c.p.nombre, c.texto ? `${c.texto}${c.costo !== null && c.costo !== undefined ? " · " + dinero(c.costo) : ""}` : "Ver etiqueta"]),
        notaCostos: conCostos() && sinPrecio.length ? `No incluido en el total por falta de precio: ${sinPrecio.join(", ")}. El costo final será mayor; confirme el valor en el almacén.` : "",
        totales: !conCostos() ? [] : (hayTanque ? [["Productos para fumigar aprox.", dinero(costoProd)]] : []).concat(haySuelo ? [[`Fertilizantes aprox. (${L.fmt(haSuelo, 2)} ha)`, dinero(costoFert)]] : []).concat([["Costo total aprox.", dinero(costoCompra)]]).concat(hayTanque ? [[txtCostoEquipo, dinero(costoEquipoMezcla)]] : []),
        indicaciones: tec ? (ui.recInd || "").trim() : "", pie: pieReporte().replace(/^Reporte generado/, tec ? "Receta generada" : "Mezcla generada") }; };
    // registro para el admin: quién, cultivo y productos de cada receta descargada o compartida
    const logReceta = (d, origen, loteDest) => { try { const lt = loteDest || lote;
      const prod = (x) => { const id = x.producto_id, r = String(id).startsWith("f:") ? prodFert(id) : String(id).startsWith("o:") ? prodUlt(id) : PR(id); return r ? { id: String(id), nombre: r.nombre, otra_marca: !!r.otra_marca, tipo: esSuelo(x) ? "suelo" : "fumigar" } : null; };
      const base = { rol: D.sesion.perfil.rol, nombre: D.sesion.perfil.nombres, cultivo: d.cultivo || (S.get("recFert", null) || {}).cultivo || "", origen: ui.recOrigen === "asesoria" ? "asesoria" : origen, productos: m.map(prod).filter(Boolean) };
      // técnico: la receta completa queda en «Recetas emitidas» (PDF de nuevo, compartir o usarla otra vez)
      if (tec) { const dd = Object.assign({}, d); delete dd.logo;
        dd.app = { mezcla: JSON.parse(JSON.stringify(m)), texto: texto(), ui: ["recAgr", "recTel", "recCult", "recLote", "recTot", "recPha", "recCultivo", "mezclaHa", "mezclaCargas", "recInd", "vol"].reduce((o, k) => { if (ui[k] !== undefined) o[k] = ui[k]; return o; }, { recVia: Object.assign({}, ui.recVia || {}) }) };
        const kUid = (lt ? lt.id : "") + "|" + (ui.recAgr || "").trim(); if (!ui.recUid || ui.recUidK !== kUid) { ui.recUid = nuevoId(); ui.recUidK = kUid; guardarUI(); } // mismo uid = misma receta (no se duplica al enviar y descargar)
        Object.assign(base, { uid: ui.recUid, creado: new Date().toISOString(), datos: dd, lote_id: lt ? lt.id : null, agricultor_receta: (ui.recAgr || "").trim() }); }
      if (D.registrarReceta) D.registrarReceta(base);
    } catch (er) {} };
    const nomArch = (d) => `${tec ? "Receta" : "Mi_mezcla"}_${nombreSeguro((tec ? (ui.recAgr || "").trim() : d.agricultor) || (tec ? "receta" : "campo"))}_${new Date().toISOString().slice(0, 10)}.pdf`;
    const bRec = $("#recetar");
    if (bRec) bRec.addEventListener("click", async () => {
      const falta = faltaLoteNuevo();
      if (falta) { toast(falta); if (op2Tec()) ui.recPaso = 1; guardarUI(); re(); setTimeout(() => { const v = $(".lote-nuevo") || $("#visBlq"); if (v) v.scrollIntoView({ block: "center" }); }, 80); return; }
      const loteV = loteNuevo ? crearLoteNuevo() : lote;
      if (visSi && loteV) { const id = ui.recVisitaId || nuevoId(); ui.recVisitaId = id; guardarUI();
        D.guardarRegistros([{ id, lote_id: loteV.id, fecha: hoy(), actividad: VISITA, objetivo: "Receta", producto_nombre: m.map((x) => (PR(x.producto_id) || {}).nombre).filter(Boolean).join(" + ").slice(0, 150) || null, observaciones: (ui.recInd || "").trim().slice(0, 1000) || null, proxima_fecha: proxFechaDe(ui.recProx, ui.recProxF), clima: marcaVisita() }]); }
      else if (!visSi && lote && proxFechaDe(ui.recProx, ui.recProxF)) { const id = ui.recVisitaId || nuevoId(); ui.recVisitaId = id; guardarUI();
        D.guardarRegistros([{ id, lote_id: lote.id, fecha: hoy(), actividad: VISITA, objetivo: "Agendada", observaciones: ("Receta: " + (m.map((x) => (PR(x.producto_id) || {}).nombre).filter(Boolean).join(" + ") || "seguimiento")).slice(0, 300), proxima_fecha: proxFechaDe(ui.recProx, ui.recProxF), clima: marcaVisita() }]); }
      const d = armar(); bRec.disabled = true;
      logReceta(d, "recetar", loteV);
      try { const tAg = (ui.recTel || (lote && lote.agricultor_telefono) || "").trim(), r = await Receta.compartir(d, nomArch(d), texto(), tAg, msgWa("receta", { agricultor: primerNombre(ui.recAgr), asesor: nombreAsesor(), cultivo: (ui.recCult || "").trim() })); if (r === "descargado") toast("PDF descargado. Adjúntalo en el chat de WhatsApp del agricultor."); else if (r === "chat") toast("Se abrió el chat del agricultor. Adjunta el PDF descargado (clip → Documento)."); else if (r === "pdf") toast("Elige el chat del agricultor para enviarle la receta."); else if (r === "reintentar") toast("El PDF ya está listo: toca «Enviar receta» otra vez para compartirlo."); }
      catch (e) { toast("No se pudo crear el PDF en este teléfono."); }
      bRec.disabled = false;
    });
    // guardar la receta en la ficha del agricultor sin enviarla ni descargarla
    const bGu = $("#recGuardar");
    if (bGu) bGu.addEventListener("click", () => {
      const falta = faltaLoteNuevo();
      if (falta) { toast(falta); if (op2Tec()) ui.recPaso = 1; guardarUI(); re(); return; }
      const loteV = loteNuevo ? crearLoteNuevo() : lote;
      logReceta(armar(), "guardada", loteV);
      toast("Receta guardada en la ficha de " + (primerNombre(ui.recAgr) || "tu agricultor") + " (Recetas emitidas)");
    });
    // desde la asesoría rápida: la receta se arma y se descarga (agricultor) o se comparte (técnico) de una vez
    if (ui.autoPDF) { delete ui.autoPDF; guardarUI(); setTimeout(() => { const b = $(tec ? "#recetar" : "#recBajar"); if (b) b.click(); }, 300); }
    const bBaj = $("#recBajar");
    if (bBaj) bBaj.addEventListener("click", () => {
      const d = armar();
      logReceta(d, "descarga");
      try { Receta.descargar(d, nomArch(d)); toast((tec ? "Receta descargada" : "Mezcla descargada") + " en tu teléfono (carpeta Descargas)"); }
      catch (e) { toast("No se pudo crear el PDF en este teléfono."); }
    });
  }

  // ------------------------------------------------------------ ELIMINAR LOTE DESLIZANDO
  // la tarjeta del lote se desliza hacia la izquierda y detrás aparece «Eliminar» (agricultor y técnico, Opción 2)
  const deslizable = (id, html) => `<div class="desl" data-desl="${h(id)}"><button type="button" class="desl-del" aria-label="Eliminar lote">${ic.basura}Eliminar</button><div class="desl-cd">${html}</div></div>`;
  function activarDeslizar(alBorrar) {
    const ANCHO = 104;
    $$("[data-desl]").forEach((w) => {
      const cd = w.querySelector(".desl-cd"); let x0 = null, y0 = 0, dx = 0, abierto = false, arrastre = false, horiz = null;
      const mover = (v, anim) => { cd.style.transition = anim ? "transform .2s" : "none"; cd.style.transform = v ? `translateX(${v}px)` : ""; };
      const cerrar = () => { abierto = false; mover(0, true); };
      w._cerrar = cerrar;
      cd.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button !== 0) return; x0 = e.clientX; y0 = e.clientY; dx = abierto ? -ANCHO : 0; arrastre = false; horiz = null; });
      cd.addEventListener("pointermove", (e) => {
        if (x0 === null) return; const mx = e.clientX - x0, my = e.clientY - y0;
        if (horiz === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) { horiz = Math.abs(mx) > Math.abs(my); if (horiz) { try { cd.setPointerCapture(e.pointerId); } catch (er) { /* sin captura */ } $$("[data-desl]").forEach((o) => { if (o !== w && o._cerrar) o._cerrar(); }); } }
        if (!horiz) return; arrastre = true; dx = Math.min(0, Math.max(-ANCHO - 30, (abierto ? -ANCHO : 0) + mx)); mover(dx, false); });
      const soltar = () => { if (x0 === null) return; x0 = null; if (!arrastre) return; abierto = dx < -ANCHO / 2; mover(abierto ? -ANCHO : 0, true); };
      cd.addEventListener("pointerup", soltar); cd.addEventListener("pointercancel", soltar);
      // después de deslizar no se abre el enlace de la tarjeta; con la tarjeta abierta, un toque la cierra
      cd.addEventListener("click", (e) => { if (arrastre || abierto) { e.preventDefault(); e.stopPropagation(); if (!arrastre) cerrar(); arrastre = false; } }, true);
      w.querySelector(".desl-del").addEventListener("click", async () => {
        if (await UI.confirmar("¿Eliminar este lote? Sus registros dejarán de verse.", { ok: "Eliminar", peligro: true })) { D.borrarLote(w.dataset.desl); toast("Lote eliminado."); alBorrar(w.dataset.desl); }
        else cerrar(); });
    });
  }

  // ------------------------------------------------------------ RECETAS EMITIDAS (técnico)
  const nRecLote = (id) => D.recetasEmitidas().filter((r) => r.datos && String(r.lote_id) === String(id)).length;
  let emitidasSrv = null;
  function vEmitidas(q) {
    const todas = emitidasSrv || D.recetasEmitidas(), loteF = q.lote ? D.lotes().find((l) => String(l.id) === String(q.lote)) : null;
    const fechaHora = (iso) => { const f = new Date(iso); return isNaN(f) ? "" : f.toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" }) + " · " + f.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" }); };
    const agrDe = (r) => r.agricultor_receta || String((r.datos && r.datos.agricultor) || "").split(" · ")[0] || "";
    const busca = (r) => sinTilde([agrDe(r), r.cultivo, (r.datos && r.datos.cultivo) || "", (r.productos || []).map((p) => p.nombre).join(" "), (r.datos && r.datos.agricultor) || ""].join(" "));
    const meses = new Map();
    todas.filter((r) => r.datos && (!loteF || String(r.lote_id) === String(loteF.id))).forEach((r) => { const f = new Date(r.creado), k = isNaN(f) ? "" : f.toLocaleDateString("es-EC", { month: "long", year: "numeric" });
      if (!meses.has(k)) meses.set(k, []); meses.get(k).push(r); });
    const tarjeta = (r) => { const d = r.datos || {}, prods = (r.productos || []).map((p) => p.nombre);
      return `<div class="card emit" data-busca="${h(busca(r))}" style="gap:6px">
        <div class="fila" style="align-items:flex-start"><span style="display:flex;flex-direction:column;gap:2px;min-width:0"><b>${h(agrDe(r) || "Sin nombre de agricultor")}</b><span class="mini">${h([d.cultivo || r.cultivo, d.equipo].filter(Boolean).join(" · "))}</span></span><span class="mini" style="white-space:nowrap">${h(fechaHora(r.creado))}</span></div>
        ${prods.length ? `<div class="chips" style="gap:4px">${prods.slice(0, 8).map((n) => `<span class="pill gris">${h(n)}</span>`).join("")}${prods.length > 8 ? `<span class="pill gris">+${prods.length - 8}</span>` : ""}</div>` : ""}
        ${d.indicaciones ? `<span class="mini">📝 ${h(d.indicaciones.slice(0, 140))}${d.indicaciones.length > 140 ? "…" : ""}</span>` : ""}
        <div class="tc-est">${[["", "Enviada"], ["aplicada", "Aplicada"], ["resultado", "Con resultado"]].map(([k, t]) => `<button type="button" data-est="${k}" data-uid="${h(r.uid)}" class="${D.estadoReceta(r.uid) === k ? "sel" : ""}" aria-pressed="${D.estadoReceta(r.uid) === k}">${t}</button>`).join("")}</div>
        <div class="grid2"><button type="button" class="btn chico" data-epdf="${h(r.uid)}">${ic.wa}PDF / Compartir</button><button type="button" class="btn sec chico" data-eusar="${h(r.uid)}">↺ Usar de nuevo</button></div>
        <button type="button" class="btn sec chico" data-eborrar="${h(r.uid)}" style="color:var(--rojo)">Eliminar receta</button></div>`; };
    const lista = [...meses.entries()].map(([mes, l]) => `<section class="emit-mes" style="display:flex;flex-direction:column;gap:10px"><span class="etq">${h(mes.charAt(0).toUpperCase() + mes.slice(1))} · ${l.length} receta${l.length === 1 ? "" : "s"}</span>${l.map(tarjeta).join("")}</section>`).join("");
    pintar(`${barra("Recetas emitidas", loteF ? (agrLote(loteF) ? agrLote(loteF) + " · " : "") + loteF.nombre : "Historial de tus recetas", loteF ? "#/lote/" + encodeURIComponent(loteF.id) : "#/receta")}
      <main class="cont">${loteF ? tabsLote(loteF, "rec") + `<button type="button" class="btn" data-recetar="${h(loteF.id)}">${ic.mezcla}Nueva receta para este lote</button>` : ""}
        <details class="card" id="msgBlq"><summary><b>Mensajes de WhatsApp</b></summary>
          <label class="campo">Al enviar la receta<textarea id="msgReceta" rows="3">${h(((S.get("msgWa", null) || {}).receta) || MSG_DEF.receta)}</textarea></label>
          <label class="campo">Al agendar una visita<textarea id="msgVisita" rows="3">${h(((S.get("msgWa", null) || {}).visita) || MSG_DEF.visita)}</textarea></label>
          <span class="mini">Puedes usar {agricultor}, {asesor}, {cultivo}, {fecha} y {motivo}. Se guardan en este teléfono.</span>
          <button type="button" class="btn sec chico" id="msgReset">Volver a los mensajes originales</button></details>
        <div class="card" style="gap:6px"><label class="campo">Buscar<input id="emBusca" type="search" placeholder="Agricultor, cultivo o producto…" value="${h(ui.emBusca || "")}" autocomplete="off"></label>
          <span class="mini" id="emInfo">${emitidasSrv ? "" : "Buscando las recetas guardadas en la base…"}</span></div>
        ${lista || `<div class="vacio"><b>Aún no hay recetas emitidas${loteF ? " para este lote" : ""}</b><span class="mini">${loteF ? "Toca «Recetar» en el lote: cada receta en PDF que compartes o descargas queda guardada aquí, en su lote." : "Cada receta que compartes o descargas en «Recetar» queda aquí con su fecha, para volver a enviarla o usarla otra vez."}</span>${loteF ? "" : `<a class="btn" href="#/receta">Ir a Recetar</a>`}</div>`}
      </main>`, "mezcla");
    [["msgReceta", "receta"], ["msgVisita", "visita"]].forEach(([id, k]) => { const el = $("#" + id); if (el) el.addEventListener("input", () => { const o = Object.assign({}, S.get("msgWa", null) || {}); o[k] = el.value; S.set("msgWa", o); }); });
    const mr = $("#msgReset"); if (mr) mr.addEventListener("click", () => { S.set("msgWa", {}); $("#msgReceta").value = MSG_DEF.receta; $("#msgVisita").value = MSG_DEF.visita; toast("Mensajes originales"); });
    const bu = $("#emBusca"), filtrar = () => { const t = sinTilde(bu.value).trim(), ws = t ? t.split(/\s+/) : [];
      $$(".emit").forEach((c) => { c.hidden = ws.length && !ws.every((w) => c.dataset.busca.includes(w)); });
      $$(".emit-mes").forEach((sec) => { sec.hidden = !$$(".emit", sec).some((c) => !c.hidden); }); };
    bu.addEventListener("input", () => { ui.emBusca = bu.value; guardarUI(); filtrar(); }); filtrar();
    const porUid = (u) => todas.find((r) => String(r.uid) === String(u));
    $$("[data-est]").forEach((b) => b.addEventListener("click", () => { D.marcarReceta(b.dataset.uid, b.dataset.est); $$("[data-est]").filter((x) => x.dataset.uid === b.dataset.uid).forEach((x) => { x.classList.toggle("sel", x === b); x.setAttribute("aria-pressed", x === b); }); }));
    if (!estadosPedidos) D.cargarEstadosRecetas().then((cambio) => { if (cambio && location.hash.startsWith("#/emitidas")) vEmitidas(q); });
    $$("[data-recetar]").forEach((b) => b.addEventListener("click", () => recetarLote(b.dataset.recetar)));
    $$("[data-epdf]").forEach((b) => b.addEventListener("click", async () => { const r = porUid(b.dataset.epdf); if (!r) return; b.disabled = true;
      const d = Object.assign({}, r.datos, { logo: logoPDF() }), tx = (r.datos.app && r.datos.app.texto) || "";
      try { const mt = String(d.agricultor || "").match(/Cel\.\s*([+\d][\d\s-]{7,})/), res = await Receta.compartir(d, `Receta_${nombreSeguro(agrDe(r) || "receta")}_${String(r.creado).slice(0, 10)}.pdf`, tx, mt ? mt[1] : "", msgWa("receta", { agricultor: primerNombre(agrDe(r)), asesor: nombreAsesor(), cultivo: d.cultivo || "" })); if (res === "descargado") toast("PDF descargado. Adjúntalo en el chat de WhatsApp del agricultor."); else if (res === "chat") toast("Se abrió el chat del agricultor. Adjunta el PDF descargado (clip → Documento)."); }
      catch (e) { toast("No se pudo crear el PDF en este teléfono."); }
      b.disabled = false; }));
    $$("[data-eusar]").forEach((b) => b.addEventListener("click", () => { const r = porUid(b.dataset.eusar), a = r && r.datos && r.datos.app;
      if (!a || !Array.isArray(a.mezcla)) return toast("Esta receta no se puede volver a abrir para editar; usa «PDF / Compartir».");
      S.set("mezcla", a.mezcla); S.set("recFert", null); delete ui.recTot; Object.assign(ui, a.ui || {}); ui.recVia = Object.assign({}, (a.ui || {}).recVia || {});
      ui.recModo = "propia"; ui.recEditar = false; delete ui.recOrigen; guardarUI(); toast("Receta cargada: revísala y actualiza lo que haga falta."); location.hash = "#/receta"; window.scrollTo(0, 0); }));
    $$("[data-eborrar]").forEach((b) => b.addEventListener("click", async () => { const u = b.dataset.eborrar;
      if (!(await UI.confirmar("¿Eliminar esta receta del historial? Ya no aparecerá en el lote.", { ok: "Eliminar", peligro: true }))) return;
      D.borrarReceta(u); if (emitidasSrv) emitidasSrv = emitidasSrv.filter((r) => String(r.uid) !== String(u));
      const y = window.scrollY; vEmitidas(q); window.scrollTo(0, y); toast("Receta eliminada."); }));
    // trae de la base las recetas de otros teléfonos o más antiguas (una vez por visita)
    if (!emitidasSrv) D.cargarRecetasEmitidas().then((l) => { emitidasSrv = l; if (location.hash.startsWith("#/emitidas")) vEmitidas(q); setTimeout(() => { emitidasSrv = null; }, 60000); });
  }

  // ------------------------------------------------------------ LOTES
  const ETAPAS_LOTE = ["Inicio", "Desarrollo / crecimiento", "Producción"];
  const etLote = (l) => l.etapa_txt || ((etapa(l.etapa_id) || {}).nombre) || "";
  // en la base se guarda el total de plantas del lote; en pantalla se pide y se muestra por hectárea
  const phaLote = (l) => { const ha = Number(l.hectareas), pl = Number(l.plantas); return ha > 0 && pl > 0 ? Math.round(pl / ha) : null; };
  const cultLote = (l) => ((cultivo(l.cultivo_id) || {}).nombre) || l.cultivo_texto || "";
  // técnico: cada lote puede ser de un agricultor que visita (nombre, cédula y celular guardados en el lote)
  const agrLote = (l) => String((l && l.agricultor_nombre) || "").trim();
  // ---- Visitas de campo del técnico: se guardan como registros «Visita de campo» del lote (no suman a los costos ni las ve el agricultor)
  const VISITA = "Visita de campo";
  const visitasLote = (id) => (D.visitas ? D.visitas() : []).filter((r) => r.lote_id === id).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.creado || "").localeCompare(String(a.creado || "")));
  const proxVisita = (id) => { const v = visitasLote(id)[0]; return v && v.proxima_fecha ? { fecha: v.proxima_fecha, dias: L.diasEntre(hoy(), v.proxima_fecha), ult: v } : null; };
  const visitasPend = () => D.lotes().map((l) => ({ l, p: proxVisita(l.id) })).filter((x) => x.p).sort((a, b) => a.p.dias - b.p.dias);
  const diasVisTxt = (d) => (d < 0 ? "atrasada " + -d + (d === -1 ? " día" : " días") : d === 0 ? "hoy" : "en " + d + (d === 1 ? " día" : " días"));
  const pillVis = (d) => `<span class="pill ${d < 0 ? "claro-ambar" : d === 0 ? "op2-hoy" : "verde"}" style="white-space:nowrap">${diasVisTxt(d)}</span>`;
  const fechaLarga = (iso) => new Date(String(iso).slice(0, 10) + "T12:00:00").toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
  const fechaMedia = (iso) => new Date(String(iso).slice(0, 10) + "T12:00:00").toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });
  // las visitas se programan de lunes a viernes: si cae sábado o domingo, pasa al lunes
  const diaHabil = (iso) => { if (!iso) return iso; const w = new Date(iso + "T12:00:00").getDay(); return w === 6 ? L.sumarDias(iso, 2) : w === 0 ? L.sumarDias(iso, 1) : iso; };
  const proxFechaDe = (sel, otra, desde) => (sel === "otra" ? (esFecha(otra) ? otra : null) : Number(sel) > 0 ? diaHabil(L.sumarDias(desde || hoy(), Number(sel))) : null);
  // botones de próxima visita: 7, 15, 30 días u otra fecha
  const selProxVisita = (sel, otra, desde, titulo) => { const pf = proxFechaDe(sel, otra, desde), crudo = sel !== "otra" && Number(sel) > 0 ? L.sumarDias(desde || hoy(), Number(sel)) : null, movida = crudo && pf && crudo !== pf;
    return `<div class="vis-prox"><b>${titulo || "Próxima visita"}</b><div class="a2-chips">${["7", "15", "30"].map((d) => `<button type="button" class="a2-ch ${String(sel) === d ? "sel" : ""}" data-pv="${d}">${d} días</button>`).join("")}<button type="button" class="a2-ch ${sel === "otra" ? "sel" : ""}" data-pv="otra">${ic.calendario || ""}Otra fecha</button></div>
      ${sel === "otra" ? `<label class="campo">Fecha de la próxima visita<input type="date" data-pvf value="${h(otra || "")}" min="${h(hoy())}"></label>` : ""}
      <span class="mini">${pf ? "Volverás el <b>" + h(fechaLarga(pf)) + "</b>" + (movida ? " · cae en fin de semana, se agenda el lunes" : "") : "Elige cuándo vuelves al predio."}</span></div>`; };
  const conectarProxVisita = (box, k, kOtra, re) => {
    $$("[data-pv]", box).forEach((b) => b.addEventListener("click", () => { ui[k] = ui[k] === b.dataset.pv ? "" : b.dataset.pv; guardarUI(); re(); }));
    const f = $("[data-pvf]", box); if (f) f.addEventListener("change", () => { ui[kOtra] = f.value; guardarUI(); re(); });
  };
  // aviso del inicio del técnico: visitas para hoy o atrasadas
  const avisoVisitas = () => { const v = visitasPend().filter((x) => x.p.dias <= 0); if (!v.length) return "";
    const at = v.filter((x) => x.p.dias < 0).length, hy = v.length - at;
    return `<a href="#/lotes" class="aviso ambar vis-aviso" style="text-decoration:none">${ic.alerta}<div><b>${v.length} ${v.length === 1 ? "visita pendiente" : "visitas pendientes"}</b> · ${[at ? at + (at === 1 ? " atrasada" : " atrasadas") : "", hy ? hy + " para hoy" : ""].filter(Boolean).join(" y ")}<br><span class="mini">${h(v.slice(0, 3).map((x) => agrLote(x.l) || x.l.nombre).join(", "))}${v.length > 3 ? "…" : ""} · Ver en Mis lotes</span></div></a>`; };
  // lista «Próximas visitas» (arriba de Mis lotes del técnico)
  const listaVisitas = () => { const v = visitasPend(); if (!v.length) return "";
    const fila = (x) => `<a class="vis-fila" href="#/lote/${h(x.l.id)}"><span class="tx"><b>${h([agrLote(x.l), x.l.nombre].filter(Boolean).join(" · "))}</b><small>${x.p.dias < 0 ? "Tocaba el " : ""}${h(fechaMedia(x.p.fecha))}${cultLote(x.l) ? " · " + h(cultLote(x.l)) : ""}</small></span>${pillVis(x.p.dias)}</a>`;
    return `<section class="vis-lista"><div class="op2-sec"><span>Próximas visitas</span></div><div class="vis-caja">${v.slice(0, 5).map(fila).join("")}${v.length > 5 ? `<details><summary>Ver ${v.length - 5} más</summary>${v.slice(5).map(fila).join("")}</details>` : ""}</div></section>`; };
  // última y próxima visita en la tarjeta del lote
  const lineaVisita = (l) => { const u = visitasHechas(l.id)[0], p = proxVisita(l.id);
    return `<div class="vis-lin"><span>Última visita<b>${u ? h(fechaCorta(u.fecha)) : "—"}</b></span><span>Próxima visita<b>${p ? h(fechaCorta(p.fecha)) + " " + pillVis(p.dias) : "—"}</b></span></div>`; };
  // detalle del lote: visitas e historial
  const cajaVisitasLote = (l) => { const vs = visitasHechas(l.id);
    return `<section class="card vis-det" style="gap:8px"><div class="fila"><span class="etq" style="margin:0">Visitas de campo</span><a class="btn sec chico" href="#/visita?lote=${encodeURIComponent(l.id)}">Registrar visita</a></div>${lineaVisita(l)}
      ${vs.length ? `<details class="vis-hist"><summary>Historial de visitas (${vs.length})</summary>${vs.map((v) => `<div class="vis-h"><span><b>${h(fechaCorta(v.fecha))}</b> · ${v.objetivo === "Receta" ? "Receta: " + h(v.producto_nombre || "—") : "Visita sin receta" + (v.observaciones ? ": «" + h(v.observaciones) + "»" : "")}${v.proxima_fecha ? `<small>Próxima programada: ${h(fechaCorta(v.proxima_fecha))}</small>` : ""}</span><button type="button" class="enlace peligro-txt" data-delvis="${h(v.id)}">Eliminar</button></div>`).join("")}</details>` : `<span class="mini">Aún no hay visitas registradas en este lote.</span>`}</section>`; };
  // registrar una visita sin receta
  function vVisita(q) {
    const l = D.lotes().find((x) => x.id === q.lote); if (!l) return vNoEncontrado();
    const fecha = esFecha(ui.visFecha) ? ui.visFecha : hoy();
    pintar(`${barra("Registrar visita", [agrLote(l), l.nombre].filter(Boolean).join(" · "), "#/lote/" + encodeURIComponent(l.id))}
      <main class="cont"><section class="card" id="visForm" style="gap:12px">
        <label class="campo">Fecha de la visita<input type="date" id="visFecha" value="${h(fecha)}" max="${h(hoy())}"></label>
        <div class="campo">¿Qué viste? <span class="mini">(opcional)</span><div class="ag-acts">${[["Plaga", "plaga"], ["Enfermedad", "enfermedad"], ["Maleza", "maleza"], ["Nutrición", "nutricion"], ["Todo bien", "plan"], ["Otro", "otra"]].map(([t, i]) => `<button type="button" class="ag-tile ${(ui.visVio || []).includes(t) ? "sel" : ""}" data-vio="${t}" aria-pressed="${(ui.visVio || []).includes(t)}">${Iconos[i]}${t}</button>`).join("")}</div></div>
        <label class="campo">Nota de la visita <span class="mini">(opcional)</span><textarea id="visNota" rows="3" maxlength="1000" placeholder="Ej. Plantas sanas, sin plagas. Revisar drenaje.">${h(ui.visNota || "")}</textarea></label>
        ${selProxVisita(ui.visProx || "", ui.visProxF || "", fecha)}
        ${casillaVerVisita()}
        <button type="button" class="btn" id="visGuardar">Guardar visita</button></section></main>`, "lotes");
    const box = $("#visForm"), re = () => vVisita(q);
    $("#visFecha").addEventListener("change", (e) => { ui.visFecha = e.target.value; guardarUI(); re(); });
    $("#visNota").addEventListener("input", (e) => { ui.visNota = e.target.value; guardarUI(); });
    conectarProxVisita(box, "visProx", "visProxF", re);
    $$("[data-vio]").forEach((b) => b.addEventListener("click", () => { const t = b.dataset.vio, v = ui.visVio || []; ui.visVio = v.includes(t) ? v.filter((x) => x !== t) : v.concat(t); guardarUI(); b.classList.toggle("sel"); b.setAttribute("aria-pressed", b.classList.contains("sel")); }));
    $("#visGuardar").addEventListener("click", () => {
      const f = esFecha(ui.visFecha) ? ui.visFecha : hoy();
      D.guardarRegistros([{ id: nuevoId(), lote_id: l.id, fecha: f, actividad: VISITA, objetivo: "Sin receta", observaciones: [(ui.visVio || []).join(", "), (ui.visNota || "").trim()].filter(Boolean).join(". ").slice(0, 1000) || null, proxima_fecha: proxFechaDe(ui.visProx, ui.visProxF, f), clima: marcaVisita() }]);
      ["visFecha", "visNota", "visProx", "visProxF", "visVio"].forEach((k) => { delete ui[k]; }); guardarUI();
      toast("Visita guardada"); location.hash = "#/lote/" + encodeURIComponent(l.id);
    });
  }
  // técnico: descargar en Excel sus agricultores, lotes, actividades y visitas (sin costos ni ventas)
  function excelAgricultores() {
    const ags = carteraTec().ags; if (!ags.length) return toast("Aún no hay agricultores para descargar.");
    const hojas = { Agricultores: [], Lotes: [], Actividades: [], Visitas: [] };
    ags.forEach((a) => { const nom = a.nombre || "Sin agricultor";
      hojas.Agricultores.push({ Agricultor: nom, "Cédula": a.cedula || "", Celular: a.telefono || "", Lotes: a.lotes.length, "Hectáreas": a.lotes.reduce((t, l) => t + (Number(l.hectareas) || 0), 0) });
      a.lotes.forEach((l) => {
        hojas.Lotes.push({ Agricultor: nom, Lote: l.nombre, Cultivo: cultLote(l), "Hectáreas": l.hectareas || "", Plantas: l.plantas || "", Provincia: l.provincia || "", Sector: l.sector || "", Latitud: l.latitud || "", Longitud: l.longitud || "" });
        D.registros().filter((r) => !r.borrado && r.lote_id === l.id).forEach((r) => hojas.Actividades.push({ Agricultor: nom, Lote: l.nombre, Fecha: r.fecha, Actividad: r.actividad, Producto: r.producto_nombre || "", Dosis: r.dosis || "", Unidad: r.unidad || "", "Próxima": r.proxima_fecha || "", "Carencia hasta": r.carencia_hasta || "" }));
        visitasLote(l.id).forEach((v) => hojas.Visitas.push({ Agricultor: nom, Lote: l.nombre, Fecha: v.fecha, Tipo: v.objetivo || "", Nota: v.observaciones || "", "Próxima visita": v.proxima_fecha || "" }));
      });
    });
    const wb = XLSX.utils.book_new();
    Object.entries(hojas).forEach(([n, f]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(f.length ? f : [{ "Sin datos": "" }]), n));
    try { XLSX.writeFile(wb, "Mis_agricultores_" + hoy() + ".xlsx"); toast("Excel descargado"); } catch (e) { toast("Tu navegador no permitió la descarga."); }
  }
  // técnico: enviar una copia de un agricultor (lotes y actividades, sin costos) a otro técnico
  const formCompartir = () => `<details class="op2-det" id="compBlq"><summary>Compartir con otro técnico</summary>
    <span class="mini">Recibe una copia de sus datos, lotes y actividades, sin costos. El agricultor sigue siendo tuyo.</span>
    <label class="campo">Cédula del otro técnico<input id="compCed" inputmode="numeric" maxlength="10" placeholder="10 dígitos"></label>
    <label style="display:flex;gap:10px;align-items:flex-start;font-size:13px"><input type="checkbox" id="compOk" style="width:22px;height:22px;margin:0;accent-color:var(--verde)"> El agricultor está de acuerdo en que comparta sus datos.</label>
    <button type="button" class="btn" id="compEnviar">Compartir</button><p class="mini" id="compMsg" role="status" style="margin:0"></p></details>`;
  function conectarCompartir(a) {
    const b = $("#compEnviar"); if (!b) return;
    b.addEventListener("click", async () => {
      const msg = (t) => { $("#compMsg").textContent = t; }, ced = $("#compCed").value.replace(/\D/g, "");
      if (ced.length !== 10) return msg("Escribe la cédula de 10 dígitos del otro técnico.");
      if (!$("#compOk").checked) return msg("Marca que el agricultor está de acuerdo.");
      b.disabled = true; msg("Buscando…");
      try {
        const d = await D.buscarTecnico(ced);
        if (!d || !d.encontrado) msg("No hay un técnico registrado con esa cédula.");
        else if (b.dataset.ced !== ced) { b.dataset.ced = ced; b.textContent = "Sí, compartir con " + d.nombre; msg("Confirma: " + d.nombre + (d.institucion ? " · " + d.institucion : "")); }
        else { const r = await D.compartirAgricultor(ced, a.lotes.map((l) => l.id));
          msg(r.copiados ? "Listo: " + r.nombre + " ya tiene " + r.copiados + (r.copiados === 1 ? " lote." : " lotes.") : r.omitidos ? r.nombre + " ya tenía esos lotes." : "No se copió nada: espera a que tus datos se sincronicen."); }
      } catch (e) { msg("No se pudo. Revisa tu señal e intenta otra vez."); }
      b.disabled = false;
    });
  }
  // agricultor: visitas que su técnico le agendó
  function avisoMisVisitas() {
    if (!D.sesion || esTecnico()) return;
    const pintarV = (l) => { const c = $("#misVis"); if (!c) return; c.innerHTML = (l || []).filter((v) => v.fecha >= hoy()).map((v) => `<div class="aviso verde"><div><b>Visita técnica agendada: ${h(fechaMedia(v.fecha))}</b><br><span class="mini">${h([v.tecnico, v.lote].filter(Boolean).join(" · "))}</span></div></div>`).join(""); };
    pintarV(S.get("mis_visitas", []));
    D.misVisitas().then((l) => { if (!Array.isArray(l)) return; S.set("mis_visitas", l); pintarV(l); }, () => {});
  }
  // casilla: mostrar o no la fecha de visita al agricultor (se recuerda la elección)
  const casillaVerVisita = () => `<label style="display:flex;gap:10px;align-items:center;font-size:13px"><input type="checkbox" data-vervis ${ui.verVisita === "no" ? "" : "checked"} style="width:22px;height:22px;margin:0;accent-color:var(--verde)"> El agricultor puede ver la fecha en su app (necesita su cédula en el lote)</label>`;
  const marcaVisita = () => (ui.verVisita === "no" ? "sin_aviso" : null);
  document.addEventListener("change", (e) => { if (e.target && e.target.matches && e.target.matches("[data-vervis]")) { ui.verVisita = e.target.checked ? "si" : "no"; guardarUI(); } });
  function agricultoresTec() {
    const m = new Map();
    D.lotes().forEach((l) => { const n = agrLote(l), k = n ? sinTilde(n) : ""; const a = m.get(k) || { nombre: n, cedula: "", telefono: "", lotes: [] };
      a.cedula = a.cedula || l.agricultor_cedula || ""; a.telefono = a.telefono || l.agricultor_telefono || ""; a.lotes.push(l); m.set(k, a); });
    return [...m.values()].sort((a, b) => (!a.nombre) - (!b.nombre) || a.nombre.localeCompare(b.nombre));
  }
  const telWa = (t) => { const d = String(t || "").replace(/\D/g, ""); return d.length < 9 ? "" : d.startsWith("593") ? d : "593" + d.replace(/^0/, ""); };
  // datos de la receta del técnico a partir de un lote (agricultor, cultivo, hectáreas y plantas por ha)
  function aplicarLoteReceta(l) {
    if (!l) { ui.recLote = ""; return; }
    ui.recLote = l.id;
    if (agrLote(l)) ui.recAgr = agrLote(l); ui.recTel = l.agricultor_telefono || "";
    ui.recCult = [cultLote(l), l.nombre].filter(Boolean).join(" · ");
    if (l.cultivo_id) ui.recCultivo = l.cultivo_id;
    if (Number(l.hectareas)) { const haAnt = Number(String(ui.mezclaHa || "1").replace(",", ".")) || 1, tq = (Number(String(ui.mezclaCargas || "1").replace(",", ".")) || 1) / haAnt;
      ui.mezclaHa = String(l.hectareas); if (ui.vol === "tanque") ui.mezclaCargas = String(Math.round(tq * Number(l.hectareas) * 100) / 100); }
    delete ui.recTot; if (Number(l.plantas) > 0) ui.recTot = String(l.plantas); if (phaLote(l)) ui.recPha = String(phaLote(l));
    if (Number(l.tanques_ha) > 0 && Number(l.hectareas) > 0) { ui.vol = "tanque"; ui.mezclaCargas = String(Math.round(Number(l.tanques_ha) * Number(l.hectareas) * 100) / 100).replace(".", ","); }
    ui.sinCargas = esTecnico() && !(Number(l.tanques_ha) > 0) ? String(l.id) : "";
  }
  function formLote(l, pre) {
    const tecL = esTecnico(), pr = pre || {}, agrs = tecL ? agricultoresTec().filter((a) => a.nombre) : [];
    const lo = l || {}, cTxt = cultLote(lo) || (l ? "" : ((cultivo(ui.cultivo) || {}).nombre || ""));
    const etTxt = lo.etapa_txt || (() => { const e = etapa(lo.etapa_id); if (!e) return ""; const lst = I.etapasLote[lo.cultivo_id] || []; const k = lst.findIndex((x) => x.id === e.id); return k >= 0 ? ETAPAS_LOTE[Math.min(k, 2)] : ""; })();
    const per = D.sesion.perfil || {}, corto = !l && (op2Ag() || op2Tec());
    const haPl = `<div class="grid2"><label class="campo">Hectáreas<input name="hectareas" inputmode="decimal" value="${h(lo.hectareas !== undefined && lo.hectareas !== null ? lo.hectareas : "")}"></label>
      <label class="campo"><span>Plantas por ha <button type="button" class="info-i" data-info="Escribe el número promedio de plantas que tienes en 1 hectárea de este lote, según tu distancia de siembra (ej. pitahaya a 3 × 2 m ≈ 1.600 plantas por ha). Aunque el lote sea más grande o más pequeño, pon siempre lo que habría en 1 ha: con ese dato y las hectáreas, la app calcula el total de plantas del lote y las dosis por planta." aria-label="Ayuda">i</button></span><input name="pha" inputmode="numeric" placeholder="Ej. 1600" value="${h(phaLote(lo) || "")}"></label></div>`;
    const etapaSel = `<label class="campo">Etapa actual<select name="etapa_txt"><option value="">—</option>${ETAPAS_LOTE.map((e) => `<option ${etTxt === e ? "selected" : ""}>${e}</option>`).join("")}</select></label>`;
    const campoCed = `<label class="campo">Cédula (opcional)<input name="agr_cedula" inputmode="numeric" maxlength="10" value="${h(lo.agricultor_cedula || pr.ced || "")}"></label>`;
    const campoTq = `<label class="campo"><span>Tanques de ${TANQUE()} L usados en 1 ha (opcional) <button type="button" class="info-i" data-info="Cuántos tanques de ${TANQUE()} L gastas para fumigar bien 1 hectárea de este lote, mojando todas las plantas sin que escurra. La receta usa este dato para calcular los tanques, el producto a comprar y el costo. Pon siempre lo de 1 ha, aunque el lote sea más grande o más pequeño." aria-label="Ayuda">i</button></span><input name="tanques_ha" inputmode="decimal" placeholder="Ej. 3" value="${h(lo.tanques_ha || "")}"></label>`;
    return `<form class="card" id="fl">
      <b>${l ? "Editar lote" : "Nuevo lote"}</b>
      ${tecL && pr.propio ? `<div class="card agr-lote" style="gap:6px"><span class="etq">Lote propio</span><span class="mini">Este lote queda como tu propia finca, en «Mis lotes propios».</span>
        <input type="hidden" name="agr_nombre" value=""><input type="hidden" name="agr_cedula" value=""><input type="hidden" name="agr_tel" value=""></div>` : tecL ? `<div class="card agr-lote" style="gap:8px"><span class="etq">Agricultor del lote</span>
        <label class="campo">Nombres del agricultor<input name="agr_nombre" list="agrLista" autocomplete="off" value="${h(lo.agricultor_nombre || pr.agr || "")}" placeholder="Escribe o elige un agricultor"></label>
        <datalist id="agrLista">${agrs.map((a) => `<option value="${h(a.nombre)}">`).join("")}</datalist>
        <div class="grid2" ${corto ? 'style="grid-template-columns:1fr"' : ""}>${corto ? "" : campoCed}
        <label class="campo">Celular<input name="agr_tel" type="tel" inputmode="tel" maxlength="15" value="${h(lo.agricultor_telefono || pr.tel || "")}" placeholder="09…"></label></div>
        <span class="mini">El lote queda a nombre del agricultor y lo eliges rápido en «Recetar». Si es tu propio lote, deja el nombre vacío.</span></div>` : ""}
      <label class="campo">Nombre del lote<input name="nombre" required value="${h(lo.nombre || "Lote " + ((tecL && pr.agr ? D.lotes().filter((x) => sinTilde(agrLote(x)) === sinTilde(pr.agr)).length : D.lotes().length) + 1))}"></label>
      <div class="grid2" ${corto ? 'style="grid-template-columns:1fr"' : ""}><div class="campo busca-prod"><label for="loteCult">Cultivo</label><input id="loteCult" name="cultivo_txt" autocomplete="off" placeholder="Escribe el cultivo" value="${h(cTxt)}"><div id="sugLoteC" class="sugerencias" hidden></div></div>
      ${corto ? "" : etapaSel}</div>
      ${corto ? `${haPl}${campoTq}<details class="op2-para"><summary>Más datos (opcional)</summary><div style="display:flex;flex-direction:column;gap:10px;padding-top:8px">${etapaSel}${tecL && !pr.propio ? campoCed : ""}` : ""}
      <label class="campo">Fecha de siembra (opcional)<input name="fecha_siembra" type="date" value="${h(lo.fecha_siembra || "")}" max="${hoy()}"></label>
      <div class="grid2"><label class="campo">Provincia<select name="provincia"><option value="">—</option>${PROVINCIAS.map((x) => `<option ${(lo.provincia || (l ? "" : per.provincia)) === x ? "selected" : ""}>${h(x)}</option>`).join("")}</select></label>
      <label class="campo">Sector<input name="sector" value="${h(lo.sector || (l ? "" : per.sector || ""))}" placeholder="Ej. San José"></label></div>
      ${corto ? "" : haPl}
      ${corto ? "" : campoTq}
      ${bloqueUbicacion(lo.latitud ? lo : null, { titulo: "Ubicación del lote (opcional)", texto: "Párate dentro del lote y toca el botón para guardar su punto GPS. Funciona sin internet; se envía cuando tengas señal.", boton: lo.latitud ? "Estoy en el lote: actualizar ubicación" : "Estoy en el lote: guardar ubicación" })}
      ${corto ? "</div></details>" : ""}
      ${lo.latitud ? `<div class="card" style="gap:8px"><button type="button" class="btn sec chico" id="ajMapa">Ajustar el punto en el mapa</button><div id="mapaAj" class="mapa-aj" hidden></div><span class="mini" id="ajTxt" hidden>Mueve el marcador o toca el mapa donde está el lote. Se guarda al tocar «Guardar lote».</span></div>` : ""}
      <div class="acciones"><button class="btn" type="submit">Guardar lote</button>${l ? `<button class="btn peligro" type="button" id="borrarLote">Eliminar lote</button>` : `<button class="btn sec" type="button" id="cancelar">Cancelar</button>`}</div>
    </form>`;
  }
  function conectarFormLote(l, despues) {
    const f = $("#fl"); if (!f) return;
    // cultivo: escribir o elegir uno de los manuales
    const ic0 = $("#loteCult"), sg = $("#sugLoteC");
    const pintarC = () => { const t = ic0.value.trim(), r = cultivos().filter((c) => !t || coincideBusqueda(t, sinTilde(c.nombre)));
      sg.innerHTML = r.map((c) => `<button type="button" data-cn="${h(c.nombre)}"><b>${h(c.nombre)}</b><span>Manual técnico</span></button>`).join(""); sg.hidden = !r.length;
      $$("[data-cn]", sg).forEach((b) => b.addEventListener("click", () => { ic0.value = b.dataset.cn; sg.hidden = true; })); };
    ic0.addEventListener("input", pintarC); ic0.addEventListener("focus", pintarC); sg.addEventListener("mousedown", (e) => e.preventDefault()); ic0.addEventListener("blur", () => setTimeout(() => { sg.hidden = true; }, 150));
    $$("[data-info]", f).forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); UI.avisar(b.dataset.info); }));
    if (f.agr_nombre) f.agr_nombre.addEventListener("change", () => { const a = agricultoresTec().find((x) => x.nombre && sinTilde(x.nombre) === sinTilde(f.agr_nombre.value.trim())); if (!a) return;
      if (!f.agr_cedula.value) f.agr_cedula.value = a.cedula || ""; if (!f.agr_tel.value) f.agr_tel.value = a.telefono || "";
      const l0 = a.lotes[0]; if (l0 && !l) { if (!f.provincia.value && l0.provincia) f.provincia.value = l0.provincia; if (!f.sector.value && l0.sector) f.sector.value = l0.sector; } });
    const ub = {}; conectarUbicacion(ub);
    const bm = $("#ajMapa"); if (bm) bm.addEventListener("click", async () => {
      bm.disabled = true; const div = $("#mapaAj"); div.hidden = false; $("#ajTxt").hidden = false;
      try { const LF = await cargarLeaflet(), lat = Number(ub.latitud || l.latitud), lon = Number(ub.longitud || l.longitud);
        const mapa = LF.map(div, { attributionControl: true }).setView([lat, lon], 18);
        LF.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Esri" }).addTo(mapa);
        const mk = LF.marker([lat, lon], { draggable: true, icon: LF.icon({ iconUrl: "css/images/marker-icon.png", iconRetinaUrl: "css/images/marker-icon-2x.png", shadowUrl: "css/images/marker-shadow.png", iconSize: [25, 41], iconAnchor: [12, 41] }) }).addTo(mapa);
        const fijar = (ll) => { mk.setLatLng(ll); Object.assign(ub, { latitud: ll.lat, longitud: ll.lng, precision_m: Number(ub.precision_m || l.precision_m) || null, ubicacion_fecha: new Date().toISOString() });
          $("#ubicEstado").textContent = `Ajustada en el mapa: ${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}`; };
        mk.on("dragend", () => fijar(mk.getLatLng())); mapa.on("click", (e) => fijar(e.latlng));
      } catch (er) { div.hidden = true; toast(er.message); bm.disabled = false; }
    });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const haV = f.hectareas.value ? Number(f.hectareas.value.replace(",", ".")) : null, phaV = f.pha.value ? parseInt(f.pha.value.replace(/[.,\s]/g, ""), 10) : null;
      if (phaV && !(haV > 0)) { toast("Escribe también las hectáreas del lote para usar las plantas por ha"); f.hectareas.focus(); return; }
      let agr = {};
      if (f.agr_nombre) { const ced = f.agr_cedula.value.replace(/\D/g, ""), tel = f.agr_tel.value.replace(/[^\d+]/g, "");
        if (ced && !D.cedulaValida(ced)) { toast("La cédula del agricultor no es válida. Revisa los 10 dígitos o déjala vacía."); f.agr_cedula.focus(); return; }
        if (tel && tel.replace(/\D/g, "").length < 9) { toast("Revisa el celular del agricultor."); f.agr_tel.focus(); return; }
        agr = { agricultor_nombre: f.agr_nombre.value.trim().replace(/\s+/g, " ") || null, agricultor_cedula: ced || null, agricultor_telefono: tel || null }; }
      const gps = ub.latitud ? { latitud: ub.latitud, longitud: ub.longitud, precision_m: ub.precision_m, ubicacion_fecha: ub.ubicacion_fecha } : {};
      const txt = f.cultivo_txt.value.trim(), cm = cultivos().find((c) => sinTilde(c.nombre) === sinTilde(txt) || sinTilde(c.id) === sinTilde(txt));
      const etx = f.etapa_txt.value, k = ETAPAS_LOTE.indexOf(etx), lst = cm ? I.etapasLote[cm.id] || [] : [];
      const lote = D.guardarLote(Object.assign({}, l || {}, gps, { nombre: f.nombre.value.trim() || "Lote", cultivo_id: cm ? cm.id : null, cultivo_texto: txt || null,
        etapa_txt: etx || null, etapa_id: k >= 0 && lst.length ? Number(lst[Math.min(k, lst.length - 1)].id) : null, provincia: f.provincia.value || null, sector: f.sector.value.trim() || null,
        hectareas: haV, plantas: phaV && haV ? Math.round(phaV * haV) : null, fecha_siembra: f.fecha_siembra.value || null, tanques_ha: Number(String(f.tanques_ha.value).replace(",", ".")) > 0 ? Number(String(f.tanques_ha.value).replace(",", ".")) : null }, agr));
      toast("Lote guardado"); despues(lote);
    });
    const c = $("#cancelar"); if (c) c.addEventListener("click", () => despues(null));
    const b = $("#borrarLote"); if (b) b.addEventListener("click", async () => { if (await UI.confirmar("¿Eliminar este lote? Sus registros dejarán de verse.", { ok: "Eliminar", peligro: true })) { D.borrarLote(l.id); location.hash = "#/lotes"; } });
  }
  // costo por ha: perennes en los últimos 12 meses (por año); cíclicos, todo lo registrado del ciclo
  function costoHaLote(l, regs) { const ha = Number(l.hectareas) || 0; if (!ha) return null; const c = cultivo(l.cultivo_id), ciclo = c && c.req_periodo === "ciclo";
    const desde = ciclo ? "" : L.sumarDias(hoy(), -365), rs = regs.filter((r) => r.lote_id === l.id && !r.borrado && (!desde || r.fecha >= desde));
    const t = L.resumenCostos(rs).total; return t ? { v: t / ha, per: ciclo ? "por ciclo" : "por año" } : null; }
  // Mis lotes en la Opción 2 (agricultor): un lote a la vez, sus próximas actividades y los últimos 3 registros
  // ubicación GPS del lote a la mano: abrir en Google Maps o compartir por WhatsApp
  function bloqueUbicLote(l) {
    const hay = l.latitud !== null && l.latitud !== undefined && l.latitud !== "" && l.longitud !== null && l.longitud !== undefined && l.longitud !== "";
    if (!hay) return `<div class="card" style="gap:8px"><b>Ubicación del lote</b><span class="mini">Aún no está guardada.</span><a class="btn sec" href="#/lote/${h(l.id)}?v=editar">${ic.pin || ""}Guardar ubicación</a></div>`;
    const url = mapaURL(l.latitud, l.longitud), pre = Number(l.precision_m);
    return `<div class="card" style="flex-direction:row;align-items:center;gap:10px;padding:10px 12px"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px">
      <b style="font-size:14px">Ubicación GPS del lote</b><span class="mini">${h([l.sector, l.provincia].filter(Boolean).join(", "))}</span>
      <span class="mini">${Number(l.latitud).toFixed(5)}, ${Number(l.longitud).toFixed(5)}${pre > 0 ? " · precisión ±" + L.fmt(pre, 0) + " m" : ""}</span></div>
      <a class="op2-chip-btn" style="white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;min-height:38px" target="_blank" rel="noopener" href="${h(url)}">${esTecnico() ? "Ver en el mapa" : "Cómo llegar"}</a></div>`;
  }
  function vLotesOp2() {
    const lotes = D.lotes(), regs = D.registros(), al = L.alertas(regs, lotes, hoy());
    const uno = lotes.find((x) => String(x.id) === String(ui.loteSel)) || (lotes.length === 1 && ui.loteSel !== "todos" ? lotes[0] : null);
    const l = uno || {}, todos = !uno, ids = todos ? "" : l.id;
    const c = cultivo(l.cultivo_id) || null, rl = todos ? regs : regs.filter((r) => r.lote_id === l.id), costo = L.resumenCostos(rl).total;
    const nomL = (id) => (lotes.find((x) => x.id === id) || {}).nombre || "";
    const haT = lotes.reduce((t, x) => t + (Number(x.hectareas) || 0), 0), plT = lotes.reduce((t, x) => t + (Number(x.plantas) || 0), 0);
    const q = ids ? "?lote=" + encodeURIComponent(ids) : "";
    const grupos = []; rl.slice().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).forEach((r) => { const k = grupoReg(r), g = grupos.find((x) => x.k === k); if (g) g.r.push(r); else grupos.push({ k, r: [r] }); });
    // próximas actividades del lote (la más urgente primero)
    const prox = (todos ? lotes.flatMap((x) => ultimasActividades(regs.filter((r) => r.lote_id === x.id))) : ultimasActividades(rl)).filter((r) => r.proxima_fecha).map((r) => ({ r, dias: L.diasEntre(hoy(), r.proxima_fecha), cada: L.diasEntre(r.fecha, r.proxima_fecha) })).sort((a, b) => a.dias - b.dias);
    const colG = (a) => { const g = L.grupoActividad ? L.grupoActividad(a) : ""; return g === "fertilizacion" ? "suelo" : g === "fumigacion" ? "fum" : "lab"; };
    const alL = al.filter((a) => (todos || a.lote_id === l.id) && a.tipo === "carencia");
    pintar(`${cabAg("Mi finca", lotes.length + " lote" + (lotes.length === 1 ? "" : "s"), `<span class="ag-cab-ic">${Iconos.finca}</span>`)}
      <main class="cont op2-cont">
        <div class="ag-sel"><label class="campo">Lote<select id="fincaLote"><option value="todos">Toda la finca</option>${lotes.map((x) => `<option value="${h(x.id)}" ${x.id === ids ? "selected" : ""}>${h(x.nombre)}</option>`).join("")}</select></label>
          <a href="#/lotes?nuevo=1" class="op2-nuevo" aria-label="Nuevo lote">${ic.mas}</a></div>
        ${todos ? `<div class="op2-hero"><span class="ico">${Iconos.finca}</span>
          <div><small>Toda la finca · ${lotes.length} lote${lotes.length === 1 ? "" : "s"}</small><span><b>${haT ? L.fmt(haT) : "—"}</b>hectáreas</span><span><b>${dinero(costo)}</b>invertido</span>${plT ? `<span><b>${L.fmt(plT, 0)}</b>plantas</span>` : ""}</div></div>
        <div class="op2-lista">${lotes.map((x) => `<button type="button" class="op2-item ag-lote" data-lsel="${h(x.id)}"><span class="op2-num ag">${icoCult(x.cultivo_id)}</span><div class="tx"><b>${h(x.nombre)}</b><span>${h([cultLote(x), x.hectareas ? L.fmt(Number(x.hectareas)) + " ha" : ""].filter(Boolean).join(" · "))}</span></div><b class="op2-dosis">${dinero(L.resumenCostos(regs.filter((r) => r.lote_id === x.id)).total)}</b></button>`).join("")}</div>`
        : `${deslizable(l.id, `<a class="op2-hero" href="#/lote/${h(l.id)}"><span class="ico">${c && ICONO_CULTIVO[c.id] ? ICONO_CULTIVO[c.id] : ic.hoja}</span>
          <div><small>${h(cultLote(l) || "Sin cultivo")}${etLote(l) ? " · " + h(etLote(l)) : ""}${edadCultivo(l) ? " · " + edadCultivo(l) : ""}</small><span><b>${l.hectareas ? L.fmt(Number(l.hectareas)) : "—"}</b>hectáreas</span><span><b>${dinero(costo)}</b>invertido</span>${Number(l.plantas) > 0 ? `<span><b>${L.fmt(Number(l.plantas), 0)}</b>plantas</span>` : ""}</div></a>`)}
        <span class="desl-pista">Desliza el lote a la izquierda para eliminarlo</span>`}
        ${todos ? "" : bloqueUbicLote(l)}
        ${alL.map((a) => `<div class="op2-alerta ${a.tipo === "carencia" ? "rojo" : ""}"><b>${a.tipo === "carencia" ? "En carencia" : "Recordatorio"}${todos ? " · " + h(a.lote) : ""}</b><span>${a.tipo === "carencia" ? "No cosechar hasta el " + fechaCorta(a.fecha) : h(a.actividad) + " " + (a.dias === 0 ? "hoy" : a.dias > 0 ? "en " + a.dias + " días" : "atrasada")}</span></div>`).join("")}
        ${!todos ? `<div class="ag-grid">${c ? tileAg("#/cultivo/" + h(c.id), Iconos.manual, "Manual del cultivo", "") : ""}${tileAg("#/lote/" + h(l.id) + "?v=editar", Iconos.finca, "Editar lote", "")}</div>
        <div class="card clima" id="climaBox"></div>
        <a class="btn sec op2-grande" href="#/solicitar-visita?lote=${h(l.id)}">${ic.pin || ic.mas}Solicitar visita técnica</a>` : `<a class="btn sec op2-grande" href="#/solicitar-visita">${ic.pin || ic.mas}Solicitar visita técnica</a>`}
        <div class="op2-sec"><span>Próximas actividades</span>${prox.length && !todos ? `<a href="#/lote/${h(l.id)}?v=prox">Ver todas</a>` : ""}</div>
        <div class="op2-lista">${prox.slice(0, 3).map(({ r, dias, cada }) => `<a class="op2-item" href="#/lote/${h(r.lote_id)}?v=prox"><span class="op2-num ag">${Iconos.actividad(r.actividad)}</span><div class="tx"><b>${h(r.actividad)}${L.grupoActividad(r.actividad) === "labor" && r.producto_nombre ? " · " + h(r.producto_nombre) : ""}</b><span>${todos ? h(nomL(r.lote_id)) + " · " : ""}${h(fechaCorta(r.proxima_fecha))}${cada > 0 ? " · cada " + cada + " días" : ""}</span></div><span class="pill ${dias < 0 ? "claro-ambar" : dias === 0 ? "op2-hoy" : "verde"}" style="white-space:nowrap">${dias < 0 ? "atrasada " + -dias + (dias === -1 ? " día" : " días") : dias === 0 ? "hoy" : "en " + dias + (dias === 1 ? " día" : " días")}</span></a>`).join("") || `<div class="vacio">Sin actividades programadas. Marca «Recordarme la próxima» al anotar una actividad.</div>`}</div>
        <div class="op2-sec"><span>Últimos registros</span>${grupos.length ? (todos ? `<a href="#/cuentas">Ver cuentas</a>` : `<a href="#/lote/${h(l.id)}">Ver todo y costos</a>`) : ""}</div>
        <div class="op2-lista">${grupos.slice(0, 3).map((g) => { const r0 = g.r[0], prods = g.r.map((x) => x.producto_nombre).filter(Boolean).slice(0, 2).join(" + "), cg = colG(r0.actividad);
          return `<a class="op2-item" href="#/lote/${h(r0.lote_id)}"><span class="op2-num ag">${Iconos.actividad(r0.actividad)}</span><div class="tx"><b>${h(r0.actividad)}</b><span>${h([todos ? nomL(r0.lote_id) : "", prods, cargasDe(g.r), fechaCorta(r0.fecha)].filter(Boolean).join(" · "))}</span></div><b class="op2-dosis">${r0.actividad === COSECHA && r0.ingreso ? "+" + dinero(r0.ingreso) : dinero(L.resumenCostos(g.r).total)}</b></a>`; }).join("") || `<div class="vacio">Aún no anotas actividades aquí.</div>`}</div>
        <a class="btn op2-grande" href="#/registrar${q}">${ic.mas}Anotar actividad</a>
        <a class="btn sec op2-grande" href="#/cosecha${q}">${ic.mas}Anotar cosecha o venta</a>
      </main>`, "lotes");
    $$('a[href^="#/cultivo/"]').forEach((a) => a.addEventListener("click", () => { if (l.etapa_id && c) { ui.cultivo = c.id; ui.etapa[c.id] = l.etapa_id; guardarUI(); } }));
    if (!todos) pintarClima(l);
    const elegir = (v) => { ui.loteSel = v; guardarUI(); vLotesOp2(); };
    $$("[data-lsel]").forEach((b) => b.addEventListener("click", () => elegir(b.dataset.lsel)));
    $("#fincaLote").addEventListener("change", (e) => elegir(e.target.value));
    activarDeslizar(() => { ui.loteSel = null; guardarUI(); router(); });
  }
  // Clima de la semana por el GPS del lote (Open-Meteo): se actualiza al abrir con internet; sin señal se muestra lo último guardado
  const CLIMA_COD = (c) => c === 0 ? ["☀️", "Despejado"] : c <= 2 ? ["🌤️", "Poco nublado"] : c === 3 ? ["☁️", "Nublado"] : c <= 48 ? ["🌫️", "Neblina"] : c <= 57 ? ["🌦️", "Llovizna"] : c <= 67 ? ["🌧️", "Lluvia"] : c <= 77 ? ["🌨️", "Nieve"] : c <= 82 ? ["🌧️", "Aguaceros"] : c <= 86 ? ["🌨️", "Nieve"] : ["⛈️", "Tormenta"];
  async function pintarClima(l) {
    const box = document.getElementById("climaBox"); if (!box) return;
    if (!l.latitud || !l.longitud) { box.innerHTML = `<b>Clima de la semana</b><span class="mini">Guarda la ubicación GPS del lote para ver el clima de tu finca. <a href="#/lote/${h(l.id)}?v=editar">Guardar ubicación</a></span>`; return; }
    const k = "clima_" + l.id, pone = (c, vivo) => {
      const b = document.getElementById("climaBox"); if (!b || !c || !c.d) return;
      const d = c.d, hoy0 = hoy(), cuando = new Date(c.t).toLocaleString("es-EC", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      b.innerHTML = `<b>Clima de la semana · ${h(l.nombre)}</b><div class="clima-dias">${d.time.map((f, i) => { const [e, t] = CLIMA_COD(d.weather_code[i]), p = d.precipitation_probability_max ? d.precipitation_probability_max[i] : null;
        return `<div class="clima-d ${f === hoy0 ? "hoy" : ""}" title="${h(t)}"><b>${h(new Date(f + "T12:00:00").toLocaleDateString("es-EC", { weekday: "short" }).replace(".", ""))}</b><span class="e">${e}</span><span class="mx">${Math.round(d.temperature_2m_max[i])}°</span><small>${Math.round(d.temperature_2m_min[i])}°</small><small class="ll">${p === null || p === undefined ? "" : p + "%"}</small></div>`; }).join("")}</div>
        <span class="mini">${vivo ? "Actualizado " + h(cuando) : "Sin señal: datos guardados del " + h(cuando)}. Lluvia = probabilidad. Fuente: Open-Meteo.</span>`; };
    const g = S.get(k, null), igual = g && Math.abs(g.lat - Number(l.latitud)) < 0.01 && Math.abs(g.lon - Number(l.longitud)) < 0.01;
    if (igual) pone(g, false); else box.innerHTML = `<b>Clima de la semana</b><span class="mini">Cargando…</span>`;
    if (igual && Date.now() - g.t < 30 * 60 * 1000) { pone(g, true); return; }
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${Number(l.latitud).toFixed(4)}&longitude=${Number(l.longitud).toFixed(4)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`;
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000); const r = await fetch(u, { signal: ctl.signal }); clearTimeout(to);
      const j = await r.json(); if (!j || !j.daily || !j.daily.time) throw new Error("sin datos");
      const c = { t: Date.now(), lat: Number(l.latitud), lon: Number(l.longitud), d: j.daily }; S.set(k, c); pone(c, true);
    } catch (e) { if (!igual) { const b = document.getElementById("climaBox"); if (b) b.innerHTML = `<b>Clima de la semana</b><span class="mini">No se pudo cargar. Se mostrará cuando abras la app con señal.</span>`; } }
  }
  // Solicitar visita técnica (agricultor): se guarda en la base para que el técnico la vea y se abre WhatsApp al asesor con los datos
  function vSolicitarVisita(q) {
    const lotes = D.lotes(), l = lotes.find((x) => String(x.id) === String(q.lote)) || lotes[0] || null, ult = S.get("visita_ult", {}), per = D.sesion.perfil || {};
    const c = l && (cultLote(l) || ""), gps = !!(l && l.latitud && l.longitud);
    pintar(`${cabAg("Solicitar visita", "Un asesor técnico te visita", "")}
      <main class="cont op2-cont"><form class="card" id="fv">
        ${lotes.length > 1 ? `<label class="campo">Lote a visitar<select name="lote">${lotes.map((x) => `<option value="${h(x.id)}" ${l && x.id === l.id ? "selected" : ""}>${h(x.nombre)}</option>`).join("")}</select></label>` : `<b>${h(l ? l.nombre : "Mi finca")}${c ? " · " + h(c) : ""}</b>`}
        <div class="grid2"><label class="campo">Provincia<input name="provincia" maxlength="60" value="${h((l && l.provincia) || ult.provincia || per.provincia || "")}" required></label>
        <label class="campo">Cantón<input name="canton" maxlength="60" value="${h(ult.canton || "")}" required></label></div>
        <div class="grid2"><label class="campo">Parroquia<input name="parroquia" maxlength="60" value="${h(ult.parroquia || "")}"></label>
        <label class="campo">Sector o comunidad<input name="sector" maxlength="100" value="${h((l && l.sector) || ult.sector || per.sector || "")}" required></label></div>
        <label class="campo">¿Para qué necesitas la visita? (opcional)<input name="motivo" maxlength="300" placeholder="Ej. Manchas en las hojas"></label>
        ${gps ? `<label class="campo" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="gps" checked style="width:auto"> Enviar la ubicación GPS del lote</label>` : `<span class="mini">Este lote no tiene ubicación GPS. Puedes guardarla en «Editar lote» para que el técnico llegue más fácil.</span>`}
        <button class="btn" type="submit">${ic.wa}Enviar solicitud</button>
        <span class="mini">Se avisa al asesor y se abre su WhatsApp con tus datos.</span>
      </form></main>`, "lotes");
    $("#fv").addEventListener("submit", async (e) => {
      e.preventDefault(); const f = e.target, lt = lotes.find((x) => String(x.id) === String(f.lote ? f.lote.value : (l && l.id))) || l, ubi = !!(f.gps && f.gps.checked && lt && lt.latitud);
      const p = { lote_id: lt ? lt.id : "", lote_nombre: lt ? lt.nombre : "", cultivo: lt ? cultLote(lt) : "", provincia: f.provincia.value.trim(), canton: f.canton.value.trim(), parroquia: f.parroquia.value.trim(), sector: f.sector.value.trim(), motivo: f.motivo.value.trim(), latitud: ubi ? lt.latitud : "", longitud: ubi ? lt.longitud : "" };
      S.set("visita_ult", { provincia: p.provincia, canton: p.canton, parroquia: p.parroquia, sector: p.sector });
      let guardada = true; try { await D.solicitarVisita(p); } catch (er) { guardada = false; if (er && er.message === "demasiadas_solicitudes") { toast("Ya tienes 5 solicitudes pendientes. Espera a que te visiten."); return; } }
      const msg = "Hola " + aj("nombre_asesor", "") + ", soy " + (per.nombres || "agricultor") + ". Solicito una visita técnica a mi " + (p.cultivo ? "cultivo de " + p.cultivo : "finca") + (p.lote_nombre ? " (lote " + p.lote_nombre + ")" : "") + ". Ubicación: " + [p.sector, p.parroquia, p.canton, p.provincia].filter(Boolean).join(", ") + "." + (p.motivo ? " Motivo: " + p.motivo + "." : "") + (ubi ? " Mi ubicación: " + mapaURL(p.latitud, p.longitud) : "");
      toast(guardada ? "Solicitud enviada" : "Sin señal: la solicitud va por WhatsApp"); window.open(waLink(msg), "_blank", "noopener"); location.hash = "#/lotes";
    });
  }
  // Solicitudes de visita que llegan al técnico
  async function cargarSolicitudesVisita() {
    const box = document.getElementById("solVisitas"); if (!box) return;
    let lista; try { lista = await D.solicitudesVisita(); } catch (e) { return; } if (!Array.isArray(lista)) return;
    const pend = lista.filter((x) => x.estado === "pendiente"); if (!pend.length) return;
    box.innerHTML = `<div class="op2-sec"><span>Visitas solicitadas (${pend.length})</span></div>` + pend.map((x) => { const wa = telWa(x.telefono), ub = [x.sector, x.parroquia, x.canton, x.provincia].filter(Boolean).join(", ");
      return `<div class="card" style="gap:6px"><b>${h(x.agricultor || "Agricultor")}</b><span class="mini">${h([x.cultivo, x.lote].filter(Boolean).join(" · "))}</span><span>${h(ub)}</span>${x.motivo ? `<span class="mini">${h(x.motivo)}</span>` : ""}
        <div class="ag-botones">${wa ? `<a class="btn sec" target="_blank" rel="noopener" href="https://wa.me/${h(wa)}?text=${encodeURIComponent("Hola " + String(x.agricultor || "").split(" ")[0] + ", recibí su solicitud de visita. ¿Qué día le conviene que lo visite?")}">${ic.wa}WhatsApp</a>` : ""}${x.latitud ? `<a class="btn sec" target="_blank" rel="noopener" href="${h(mapaURL(x.latitud, x.longitud))}">Ubicación</a>` : ""}<button type="button" class="btn sec" data-atendida="${h(x.id)}">Marcar atendida</button></div></div>`; }).join("");
    $$("[data-atendida]", box).forEach((b) => b.addEventListener("click", async () => { try { await D.atenderVisita(b.dataset.atendida); toast("Solicitud atendida"); box.innerHTML = ""; cargarSolicitudesVisita(); } catch (e) { toast("No se pudo. Intenta con señal."); } }));
  }
  // Mis lotes del técnico (Opción 2): contadores arriba, pestaña Agenda (visitas) y pestaña Agricultores (lista desplegable)
  let mlTab = null; const mlAbiertos = new Set(); // se reinicia al salir de Mis lotes
  function vLotes(q) {
    const lotes = D.lotes(), regs = D.registros(), al = L.alertas(regs, lotes, hoy());
    const nuevo = q.nuevo === "1" || !lotes.length;
    if (op2Ses() && !nuevo) return esTecnico() ? vAgricultores({}) : vLotesOp2();
    if (op2Ag() || (op2Tec() && nuevo)) { // nuevo lote: solo el formulario, sin la lista ni el botón de salir
      const tecN = esTecnico(), volver = tecN ? "#/agricultores" : lotes.length ? "#/lotes" : "#/";
      pintar(`${barra("Nuevo lote", tecN ? (q.propio ? "Mi finca" : q.agr || "Agricultor nuevo") : "Mi finca", volver)}<main class="cont">${formLote(null, tecN ? { agr: q.agr || "", ced: q.ced || "", tel: q.tel || "", propio: !!q.propio } : {})}</main>`, "lotes");
      conectarFormLote(null, (nuevoL) => {
        if (!tecN) { location.hash = "#/lotes"; vLotes({}); return; }
        if (!nuevoL) return volverAtras("#/agricultores");
        const { ags } = carteraTec(), a = ags.find((x) => x.lotes.some((l) => l.id === nuevoL.id));
        const destino = "#/agricultor?a=" + encodeURIComponent(a ? a.k : "__mios"), ant = pila[pila.length - 2];
        if (ant && ant.h === destino) history.back(); else location.replace(destino);
      });
      return;
    }
    const totalHa = lotes.reduce((s, l) => s + (Number(l.hectareas) || 0), 0);
    const tecLotes = esTecnico();
    function tarjetaLote(l) {
          const ult = regs.find((r) => r.lote_id === l.id), et = etLote(l) ? { nombre: etLote(l) } : null, c = cultivo(l.cultivo_id) || (l.cultivo_texto ? { id: "", nombre: l.cultivo_texto } : null);
          const cHa = costoHaLote(l, regsVista(regs.filter((r) => r.lote_id === l.id), l));
          const enCar = al.some((a) => a.tipo === "carencia" && a.lote_id === l.id);
          const costoLote = L.resumenCostos(regsVista(regs.filter((r) => r.lote_id === l.id), l)).total;
          if (tecLotes) return `<div class="card lote-tec" style="gap:6px;box-shadow:none;border:1px solid var(--borde)">
            <a href="#/lote/${h(l.id)}" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;gap:4px"><div style="display:flex;align-items:center;gap:10px"><span class="ico-lote" style="display:flex;align-items:center;justify-content:center;flex-shrink:0;width:36px;height:36px;color:var(--verde)">${c && ICONO_CULTIVO[c.id] ? ICONO_CULTIVO[c.id] : ic.hoja}</span><span style="display:flex;flex-direction:column;gap:2px;min-width:0"><b>${h(l.nombre)}${c ? " · " + h(c.nombre) : ""}</b><span class="mini">${l.hectareas ? L.fmt(Number(l.hectareas)) + " ha" : ""}${phaLote(l) ? " · " + L.fmt(phaLote(l), 0) + " pl/ha" : ""}${plantasLote(l) ? " · " + plantasLote(l) : ""}</span></span></div>
            <div class="chips" style="gap:6px">${et ? `<span class="pill verde">${h(et.nombre)}</span>` : ""}${enCar ? `<span class="pill claro-rojo">En carencia</span>` : ""}${l.sector ? `<span class="pill gris">${h(l.sector)}</span>` : ""}<span class="pill gris">${ult ? "Última: " + h(ult.actividad) + " · " + fechaCorta(ult.fecha) : "Sin registros"}</span>${lotePropio(l) ? `<span class="pill claro-ambar">Costo: ${dinero(costoLote || 0)}</span>` : ""}</div></a>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px"><a class="btn sec chico" href="#/registrar?lote=${encodeURIComponent(l.id)}">+ Agregar</a><button type="button" class="btn chico" data-recetar="${h(l.id)}">Recetar</button><a class="btn sec chico" href="#/emitidas?lote=${encodeURIComponent(l.id)}">Recetas${nRecLote(l.id) ? " (" + nRecLote(l.id) + ")" : ""}</a></div>
            ${lineaVisita(l)}<a class="btn sec chico vis-btn" href="#/visita?lote=${encodeURIComponent(l.id)}">Registrar visita</a></div>`;
          if (op1()) return `<div class="card op1-lote">
            <a class="op1-lote-cab" href="#/lote/${h(l.id)}"><span class="op1-ico">${c && ICONO_CULTIVO[c.id] ? ICONO_CULTIVO[c.id] : ic.hoja}</span><span class="op1-tx"><b>${h(l.nombre)}</b><span class="mini">${c ? h(c.nombre) : ""}${l.hectareas ? " · " + L.fmt(Number(l.hectareas)) + " ha" : ""}${phaLote(l) ? " · " + L.fmt(phaLote(l), 0) + " pl/ha" : ""}${plantasLote(l) ? " · " + plantasLote(l) : ""}</span></span></a>
            <div class="chips" style="gap:6px">${et ? `<span class="pill verde">${h(et.nombre)}</span>` : ""}${enCar ? `<span class="pill claro-rojo">En carencia</span>` : ""}<span class="pill gris">${ult ? "Última: " + h(ult.actividad) + " · " + fechaCorta(ult.fecha) : "Sin registros"}</span><span class="pill claro-ambar">Costo actual: ${dinero(costoLote)}</span>${cHa ? `<span class="pill claro-ambar">${dinero(cHa.v)}/ha ${cHa.per}</span>` : ""}</div>
            <div class="grid2"><a class="btn sec chico" href="#/registrar?lote=${encodeURIComponent(l.id)}">+ Registrar actividad</a><a class="btn sec chico" href="#/lote/${h(l.id)}">Ver costos</a></div></div>`;
          return `<a class="card" href="#/lote/${h(l.id)}" style="text-decoration:none;color:inherit">
            <div class="fila"><b style="font-size:16px">${h(l.nombre)}${c ? " · " + h(c.nombre) : ""}</b><span class="mini">${l.hectareas ? L.fmt(Number(l.hectareas)) + " ha" : ""}${phaLote(l) ? " · " + L.fmt(phaLote(l), 0) + " pl/ha" : ""}${plantasLote(l) ? " · " + plantasLote(l) : ""}</span></div>
            <div class="chips" style="gap:6px">${et ? `<span class="pill verde">${h(et.nombre)}</span>` : ""}${enCar ? `<span class="pill claro-rojo">En carencia</span>` : ""}${l.latitud ? `<span class="pill gris">GPS ✓</span>` : ""}<span class="pill gris">${ult ? "Última: " + h(ult.actividad) + " · " + fechaCorta(ult.fecha) : "Sin registros"}</span><span class="pill claro-ambar">Costo actual: ${dinero(costoLote || 0)}</span>${cHa ? `<span class="pill claro-ambar">${dinero(cHa.v)}/ha ${cHa.per}</span>` : ""}</div></a>`;
    }
    pintar(`<div class="top con-logo"><div class="fila"><div style="display:flex;flex-direction:column;gap:2px"><p>${h(D.sesion.perfil.nombres)}</p><h1>Mis lotes</h1>${tecLotes ? `<p>Lotes de mis agricultores</p>` : ""}</div><span class="top-iconos"><button type="button" class="icono-btn" data-salir aria-label="Salir de la app">${ic.salir}</button><a class="icono-btn" href="#/perfil" aria-label="Mi cuenta">${ic.persona}</a></span></div></div>
      <main class="cont">
        ${al.map((a) => a.tipo === "carencia"
          ? `<div class="aviso rojo"><span class="pill rojo">CARENCIA</span><div><b>${h(a.lote)}:</b> no cosechar hasta el <b>${fechaCorta(a.fecha)}</b> (${a.dias} días)${a.producto ? " · " + h(a.producto) : ""}</div></div>`
          : `<div class="aviso ambar"><span class="pill ambar">RECORDATORIO</span><div><b>${h(a.lote)}:</b> ${h(a.actividad)}${a.producto ? " (" + h(a.producto) + ")" : ""} ${a.dias === 0 ? "hoy" : a.dias > 0 ? "en " + a.dias + " días" : "atrasada " + -a.dias + " días"}</div></div>`).join("")}
        ${nuevo ? formLote(null, { agr: q.agr || "", ced: q.ced || "", tel: q.tel || "", propio: !!q.propio }) : ""}
        ${tecLotes && !nuevo ? listaVisitas() : ""}
        ${op1() && lotes.length ? `<div class="op1-resumen-lotes"><div><b>${lotes.length}</b><span>lote${lotes.length === 1 ? "" : "s"}</span></div><div><b>${L.fmt(totalHa)} ha</b><span>sembradas</span></div>${tecLotes ? "" : `<div><b>${dinero(L.resumenCostos(regs).total)}</b><span>costo</span></div>`}</div>` : ""}
        <div class="fila" ${op1() ? "hidden" : ""}><div class="etq">${lotes.length} lote${lotes.length === 1 ? "" : "s"}${totalHa ? " · " + L.fmt(totalHa) + " ha" : ""}</div>${!nuevo ? `<a class="btn sec chico" href="#/lotes?nuevo=1">+ Nuevo lote</a>` : ""}</div>
        ${tecLotes ? `<div class="card" style="gap:6px"><span class="mini">Lotes de los agricultores que visitas: créalos con sus datos y luego elígelos en «Recetar» para llenar la receta rápido.</span>
          <label class="campo">Buscar<input id="buscaAgr" type="search" placeholder="Agricultor, cédula, lote o sector…" autocomplete="off" value="${h(ui.buscaAgr || "")}"></label></div>` : ""}
        <div class="lista">${tecLotes ? agricultoresTec().map((a) => { const ha = a.lotes.reduce((t, l) => t + (Number(l.hectareas) || 0), 0), wa = telWa(a.telefono);
          const qn = a.nombre ? "&agr=" + encodeURIComponent(a.nombre) + (a.cedula ? "&ced=" + encodeURIComponent(a.cedula) : "") + (a.telefono ? "&tel=" + encodeURIComponent(a.telefono) : "") : "";
          return `<section class="card agr-grupo" data-busca="${h(sinTilde([a.nombre, a.cedula, a.telefono].concat(a.lotes.map((l) => [l.nombre, cultLote(l), l.sector, l.provincia].join(" "))).join(" ")))}" style="gap:8px">
            <div class="fila" style="align-items:flex-start"><div style="display:flex;flex-direction:column;gap:2px"><b style="font-size:16px">${h(a.nombre || "Mis lotes (sin agricultor)")}</b>
              <span class="mini">${[a.cedula ? "C.I. " + h(a.cedula) : "", a.telefono ? h(a.telefono) : "", a.lotes.length + " lote" + (a.lotes.length === 1 ? "" : "s"), ha ? L.fmt(ha) + " ha" : ""].filter(Boolean).join(" · ")}</span></div>
              ${wa ? `<a class="btn wa chico" target="_blank" rel="noopener" href="https://wa.me/${h(wa)}" aria-label="WhatsApp del agricultor">${ic.wa}WhatsApp</a>` : ""}</div>
            ${a.lotes.map((l) => tarjetaLote(l)).join("")}
            ${a.nombre ? `<a class="btn sec chico" href="#/lotes?nuevo=1${qn}">+ Otro lote de ${h(a.nombre.split(" ")[0])}</a>` : ""}</section>`; }).join("") : lotes.map((l) => tarjetaLote(l)).join("")}</div>
        ${op1() && !nuevo ? `<a class="op1-agregar" href="#/lotes?nuevo=1">+ Agregar otro lote</a>` : ""}
        ${lotes.length && !op1() ? `<a class="btn" href="#/registrar">+ Registrar aplicación</a>` : ""}
      </main>`, "lotes");
    conectarFormLote(null, () => { location.hash = "#/lotes"; vLotes({}); });
    // técnico: buscar agricultor y recetar desde el lote
    const ba = $("#buscaAgr"); if (ba) { const filtrar = () => { const t = sinTilde(ba.value).trim(); $$(".agr-grupo").forEach((g) => { g.hidden = !!t && !t.split(/\s+/).every((w) => g.dataset.busca.includes(w)); }); };
      ba.addEventListener("input", () => { ui.buscaAgr = ba.value; guardarUI(); filtrar(); }); filtrar(); }
    $$("[data-recetar]").forEach((b) => b.addEventListener("click", () => recetarLote(b.dataset.recetar)));
  }
  function recetarLote(id) { const l = D.lotes().find((x) => String(x.id) === String(id)); if (!l) return;
    aplicarLoteReceta(l); ui.recModo = "propia"; ui.recEditar = false; ui.recPaso = 2; guardarUI(); location.hash = "#/receta"; window.scrollTo(0, 0); }

  function exportarExcel(regs, nombreArchivo, hectareas) {
    if (!window.XLSX) { toast("No se pudo cargar el exportador."); return; }
    const lote = (id) => D.lotes().find((l) => l.id === id) || {};
    const vacio = (v) => (v === null || v === undefined || v === "" ? "" : Number(v));
    const ordenados = regs.filter((r) => !r.borrado).slice().sort((x, y) => (x.fecha < y.fecha ? -1 : x.fecha > y.fecha ? 1 : 0));
    const filas = ordenados.map((r) => ({ Fecha: r.fecha, Lote: lote(r.lote_id).nombre || "", Actividad: r.actividad, Objetivo: r.objetivo || "", "Producto o labor": r.producto_nombre || "",
      Dosis: vacio(r.dosis), Unidad: r.unidad || "", "Tanques o bombas": vacio(r.cargas), Equipo: r.cargas ? r.equipo_carga || "tanque" : "", "Quién aplicó / trabajó": r.aplicador || "", Clima: r.clima || "",
      Personas: vacio(r.personas), "Pago diario $": vacio(r.pago_diario), "Días trabajados": vacio(r.costo_mano_obra ? r.dias_trabajo || 1 : ""),
      "Costo insumos $": vacio(r.costo), "Costo mano de obra $": vacio(r.costo_mano_obra), "Costo total $": Math.round(((Number(r.costo) || 0) + (Number(r.costo_mano_obra) || 0)) * 100) / 100,
      "Carencia hasta": r.carencia_hasta || "", "Próxima aplicación": r.proxima_fecha || "", Observaciones: r.observaciones || "",
      "Cantidad cosechada": vacio(r.cantidad), "Unidad cosecha": r.cantidad_unidad || "", "Venta $": vacio(r.ingreso),
      "Ubicación lote": lote(r.lote_id).latitud ? mapaURL(lote(r.lote_id).latitud, lote(r.lote_id).longitud) : "" }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(filas);
    ws["!cols"] = [10, 14, 20, 22, 22, 7, 10, 10, 8, 18, 10, 8, 10, 9, 11, 13, 11, 12, 14, 30, 26].map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, "Registros");
    const lt = ordenados.length ? lote(ordenados[0].lote_id) : {};
    if (lt.id && !lotePropio(lt)) { // lote de un agricultor: sin columnas ni hoja de costos
      const limpio = filas.map((x) => { const y = Object.assign({}, x); Object.keys(y).filter((k) => /^Costo/.test(k)).forEach((k) => delete y[k]); return y; });
      wb.Sheets.Registros = XLSX.utils.json_to_sheet(limpio);
      try { XLSX.writeFile(wb, nombreArchivo.replace(/^Costos_y_/, "")); } catch (e) { toast("Tu navegador no permitió la descarga."); }
      return;
    }
    // hoja de costos de producción
    const rc = L.resumenCostos(ordenados), ha = Number(hectareas) || 0;
    const res = Object.entries(rc.por).sort((x, y) => y[1].costo - x[1].costo).map(([k, v]) => [k, v.insumos, v.mano_obra, v.costo, rc.total ? Math.round((v.costo / rc.total) * 1000) / 10 : 0]);
    const fechas = ordenados.map((r) => r.fecha);
    const aoa = [["Costos de producción"], [fechas.length ? `Del ${fechas[0]} al ${fechas[fechas.length - 1]}` : "Sin registros"], [],
      ["Actividad", "Insumos $", "Mano de obra $", "Total $", "% del total"], ...res,
      ["TOTAL", rc.insumos, rc.mano_obra, rc.total, rc.total ? 100 : 0], [],
      ["Jornales registrados (personas × días)", rc.jornales]];
    if (ha) aoa.push(["Hectáreas", ha], ["Costo de producción por ha $", Math.round((rc.total / ha) * 100) / 100], ["Insumos por ha $", Math.round((rc.insumos / ha) * 100) / 100], ["Mano de obra por ha $", Math.round((rc.mano_obra / ha) * 100) / 100]);
    const ws2 = XLSX.utils.aoa_to_sheet(aoa);
    ws2["!cols"] = [34, 12, 15, 12, 11].map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws2, "Costos de producción");
    try { XLSX.writeFile(wb, nombreArchivo); } catch (e) { toast("Tu navegador no permitió la descarga."); }
  }

  const FILTROS_LOTE = [["todo", "Todo"], ["fum", "Fumigación"], ["fer", "Fertilización"], ["mo", "Mano de obra"], ["maq", "Maquinaria"], ["otra", "Otra"]];
  const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  function periodos() {
    const t = hoy(), y = t.slice(0, 4), m = t.slice(5, 7);
    const hace = (meses) => { const d = new Date(Number(y), Number(m) - 1 - meses, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-01"; };
    return [["", "", "Todo"], [y + "-" + m + "-01", t, "Este mes"], [hace(2), t, "Últimos 3 meses"], [y + "-01-01", t, "Este año"]];
  }
  const cargasTxt = (t) => [["tanque", t.tanque], ["bomba", t.bomba]].filter((x) => x[1]).map(([k, n]) => `${L.fmt(n, 1)} ${k}${n === 1 ? "" : "s"}`).join(" y ");
  const cargasDe = (rs) => cargasTxt(L.totalCargas(rs, grupoReg));
  const plantasLote = (l) => (Number(l.plantas) > 0 ? L.fmt(Number(l.plantas), 0) + " plantas" : "");
  function detalleMO(r) {
    if (!r.costo_mano_obra) return "";
    const d = Number(r.dias_trabajo) || 1;
    return `Mano de obra: ${dinero(r.costo_mano_obra)} (${L.fmt(Number(r.personas) || 0)} persona${Number(r.personas) === 1 ? "" : "s"} × ${dinero(r.pago_diario)} × ${L.fmt(d)} día${d === 1 ? "" : "s"})`;
  }
  const tabsLote = (l, sel) => `<div class="seg" role="group" aria-label="Lote"><a href="#/lote/${h(encodeURIComponent(l.id))}" class="${sel === "reg" ? "sel" : ""}" style="text-decoration:none;text-align:center">${esTecnico() ? "Historial" : "Registros"}</a><a href="#/lote/${h(encodeURIComponent(l.id))}?v=prox" class="${sel === "prox" ? "sel" : ""}" style="text-decoration:none;text-align:center">${esTecnico() ? "Pendientes" : "Próximas actividades"}</a>${esTecnico() ? `<a href="#/emitidas?lote=${h(encodeURIComponent(l.id))}" class="${sel === "rec" ? "sel" : ""}" style="text-decoration:none;text-align:center">Recetas</a>` : ""}</div>`;
  // próximas actividades del lote: la última fecha «próxima» que se puso al registrar cada actividad (y producto o labor)
  function vLoteProx(l) {
    const items = [];
    ultimasActividades(D.registros().filter((r) => r.lote_id === l.id)).forEach((r) => { if (r.proxima_fecha) items.push({ r, dias: L.diasEntre(hoy(), r.proxima_fecha), cada: L.diasEntre(r.fecha, r.proxima_fecha) }); });
    items.sort((a, b) => a.dias - b.dias);
    const ico = (a) => (/Fumig|Herbic/.test(a) ? ic.gota : /Fertil|Enmienda/.test(a) ? ic.hoja : ic.calc);
    pintar(`${barra(l.nombre, [cultLote(l), l.hectareas ? L.fmt(Number(l.hectareas)) + " ha" : "", plantasLote(l), etLote(l)].filter(Boolean).join(" · "), "#/lotes")}
      <main class="cont">${tabsLote(l, "prox")}
        <div class="lista">${items.map(({ r, dias, cada }) => {
          // última vez que se hizo esta actividad: todos sus productos, mano de obra y costo
          const rs = regsVista(D.registros().filter((x) => x.lote_id === l.id && !x.borrado && grupoReg(x) === grupoReg(r)), l), r0 = rs.find((x) => x.costo_mano_obra) || r;
          const ci = rs.reduce((t, x) => t + (Number(x.costo) || 0), 0), cm = rs.reduce((t, x) => t + (Number(x.costo_mano_obra) || 0), 0), lab = L.grupoActividad(r.actividad) === "labor";
          const car = rs.map((x) => x.carencia_hasta).filter(Boolean).sort().pop();
          return `<details class="card prox-det" style="gap:0"><summary style="display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;list-style:none">
          <div style="display:flex;gap:10px;align-items:center;min-width:0"><span style="color:var(--verde)">${ico(r.actividad)}</span><div style="display:flex;flex-direction:column;min-width:0"><b style="font-size:14.5px">${h(r.actividad)}${r.producto_nombre && rs.length === 1 ? " · " + h(r.producto_nombre) : ""}</b>
          <span class="mini">${h(fechaCorta(r.proxima_fecha))}${cada > 0 ? " · cada " + cada + " días" : ""} · última: ${h(fechaCorta(r.fecha))}</span></div></div>
          <span style="display:flex;align-items:center;gap:6px"><span class="pill ${dias < 0 ? "claro-ambar" : "verde"}" style="white-space:nowrap">${dias < 0 ? "atrasada " + -dias + (dias === -1 ? " día" : " días") : dias === 0 ? "hoy" : "en " + dias + (dias === 1 ? " día" : " días")}</span><span class="prox-fl" aria-hidden="true">▾</span></span></summary>
          <div class="prox-cuerpo"><div class="fila"><span class="etq">Última vez · ${h(fechaCorta(r.fecha))}</span><b>${ci + cm ? dinero(ci + cm) : ""}</b></div>
            ${r0.objetivo ? `<span class="mini">Objetivo: <b>${h(r0.objetivo)}</b></span>` : ""}
            <div class="act-prods">${rs.map((x) => `<div class="fila" style="font-size:14px"><span><b>${h(x.producto_nombre || "—")}</b>${x.dosis !== null && x.dosis !== undefined && x.dosis !== "" ? " · " + h(L.fmt(Number(x.dosis))) + " " + h(x.unidad || "") : ""}</span><span class="mini">${Number(x.costo) ? dinero(Number(x.costo)) : ""}</span></div>`).join("")}</div>
            ${cargasDe(rs) ? `<span class="mini">Aplicado: <b>${h(cargasDe(rs))}</b></span>` : ""}
            ${ci && cm ? `<span class="mini">Insumos: ${dinero(ci)}</span>` : ""}
            ${cm ? `<span class="mini">${h(detalleMO(r0))}</span>` : ""}
            <span class="mini">${[r0.aplicador && (lab ? "Trabajó: " : "Aplicó: ") + r0.aplicador, r0.clima, car && "Carencia hasta " + fechaCorta(car)].filter(Boolean).map(h).join(" · ")}</span>
            ${r0.observaciones ? `<span class="mini">“${h(r0.observaciones)}”</span>` : ""}
            <div class="fila" style="justify-content:flex-end"><a class="btn sec chico" href="#/registrar?lote=${h(encodeURIComponent(l.id))}">Registrar ahora</a></div></div></details>`; }).join("")
          || `<div class="vacio">No hay actividades programadas. Al registrar una actividad marca «Recordarme la próxima» y pon en cuántos días.</div>`}</div>
      </main>`, "lotes");
  }
  function vLote(id, q) {
    const l = D.lotes().find((x) => x.id === id); if (!l) return vNoEncontrado();
    if (q.v === "prox") return vLoteProx(l);
    // agricultor: «Editar lote» muestra solo los datos del lote; las actividades se ven al tocar el lote
    if (q.v === "editar" && !esTecnico()) {
      const volver = () => { ui.loteSel = l.id; guardarUI(); location.hash = "#/lotes"; };
      pintar(`${barra("Editar lote", h(l.nombre), "#/lotes")}
      <main class="cont">${formLote(l)}</main>`, "lotes");
      conectarFormLote(l, volver); return;
    }
    if (q.v === "editar") setTimeout(() => { const d = document.getElementById("detEditar"); if (d) { d.open = true; d.scrollIntoView({ block: "start" }); } }, 60);
    const desde = esFecha(q.d) ? q.d : "", hasta = esFecha(q.h) ? q.h : "";
    const todosLote = regsVista(D.registros().filter((r) => r.lote_id === id && !r.borrado), l), propioL = lotePropio(l);
    const todos = todosLote.filter((r) => (!desde || r.fecha >= desde) && (!hasta || r.fecha <= hasta));
    const filtro = FILTROS_LOTE.some(([k]) => k === q.f) ? q.f : "todo";
    const g = (r) => L.grupoActividad(r.actividad);
    const regs = todos.filter((r) => filtro === "todo" ? true : filtro === "fum" ? g(r) === "fumigacion" : filtro === "fer" ? g(r) === "fertilizacion" : filtro === "otra" ? g(r) === "otra" : filtro === "maq" ? g(r) === "maquinaria" : Number(r.costo_mano_obra) > 0);
    const porFechas = q.p === "f" || !!desde || !!hasta; // sin elegir nada se ve todo
    const url = (cambios) => { const o = Object.assign({ f: filtro === "todo" ? "" : filtro, d: desde, h: hasta, p: porFechas ? "f" : "" }, cambios); return `#/lote/${encodeURIComponent(id)}?` + Object.entries(o).filter(([, v]) => v).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"); };
    const rc = L.resumenCostos(todos), et = etLote(l) ? { nombre: etLote(l) } : null, c = cultLote(l) ? { nombre: cultLote(l) } : null, ha = Number(l.hectareas) || 0;
    const colores = ["#1F5E3B", "#7FB08F", "#C9A574", "#163C5C", "#B0306A", "#4A5650", "#8A6D3B", "#5B7FA6"];
    const acts = Object.entries(rc.por).filter(([, v]) => v.costo > 0).sort((a, b) => b[1].costo - a[1].costo);
    const fechas = todos.map((r) => r.fecha).sort();
    const totalFiltro = filtro === "mo" ? regs.reduce((a, r) => a + (Number(r.costo_mano_obra) || 0), 0) : regs.reduce((a, r) => a + (Number(r.costo) || 0) + (Number(r.costo_mano_obra) || 0), 0);
    // una tarjeta por actividad (todos sus productos, mano de obra y costo total)
    const grupos = []; const gi = new Map();
    regs.forEach((r) => { const k = grupoReg(r); if (!gi.has(k)) { gi.set(k, grupos.length); grupos.push([]); } grupos[gi.get(k)].push(r); });
    const tarjetaG = (rs) => {
      if (rs.length === 1) return tarjeta(rs[0]);
      const r0 = rs.find((r) => r.costo_mano_obra) || rs[0], esLabor = L.grupoActividad(r0.actividad) === "labor";
      const ci = rs.reduce((a, r) => a + (Number(r.costo) || 0), 0), cm = rs.reduce((a, r) => a + (Number(r.costo_mano_obra) || 0), 0), monto = filtro === "mo" ? cm : ci + cm;
      const prox = rs.map((r) => r.proxima_fecha).filter(Boolean)[0], car = rs.map((r) => r.carencia_hasta).filter(Boolean).sort().pop();
      return `<div class="card" style="gap:6px">
        <div class="fila"><span style="font-size:12px;font-weight:700;color:var(--verde);text-transform:uppercase">${h(r0.actividad)} · ${fechaCorta(r0.fecha)}</span><b>${monto ? dinero(monto) : ""}</b></div>
        ${r0.objetivo ? `<span class="mini">Objetivo: <b>${h(r0.objetivo)}</b></span>` : ""}
        <div class="act-prods">${rs.map((r) => `<div class="fila" style="font-size:14px"><span><b>${h(r.producto_nombre || "—")}</b>${r.dosis !== null && r.dosis !== undefined && r.dosis !== "" ? " · " + h(L.fmt(Number(r.dosis))) + " " + h(r.unidad || "") : ""}</span><span class="mini">${Number(r.costo) ? dinero(Number(r.costo)) : ""}</span></div>`).join("")}</div>
        ${cargasDe(rs) ? `<span class="mini">Aplicado: <b>${h(cargasDe(rs))}</b></span>` : ""}
        ${filtro !== "mo" && ci ? `<span class="mini">Insumos: ${dinero(ci)}</span>` : ""}
        ${cm ? `<span class="mini">${h(detalleMO(r0))}</span>` : ""}
        <span class="mini">${[r0.aplicador && (esLabor ? "Trabajó: " : "Aplicó: ") + r0.aplicador, r0.clima, car && "Carencia hasta " + fechaCorta(car), prox && "Próxima: " + fechaCorta(prox)].filter(Boolean).map(h).join(" · ")}</span>
        ${r0.observaciones ? `<span class="mini">“${h(r0.observaciones)}”</span>` : ""}
        <div class="fila" style="justify-content:flex-end;gap:8px"><a class="btn sec chico" href="#/registrar?editar=${encodeURIComponent(r0.id)}">Editar</a><button class="btn peligro chico" data-delg="${h(rs.map((r) => r.id).join(","))}">Eliminar</button></div>
      </div>`; };
    const tarjeta = (r) => {
      if (r.actividad === COSECHA) return `<div class="card" style="gap:4px">
        <div class="fila"><span style="font-size:12px;font-weight:700;color:var(--verde);text-transform:uppercase">Cosecha · ${fechaCorta(r.fecha)}</span><b style="color:var(--verde)">${r.ingreso ? "+" + dinero(r.ingreso) : ""}</b></div>
        <b style="font-size:14.5px">${h(L.fmt(Number(r.cantidad)))} ${h(plural(r.cantidad_unidad || "unidad", Number(r.cantidad)))}</b>
        ${r.costo_mano_obra ? `<span class="mini">Jornales: ${dinero(r.costo_mano_obra)}</span>` : ""}
        ${r.observaciones ? `<span class="mini">“${h(r.observaciones)}”</span>` : ""}
        <div class="fila" style="justify-content:flex-end;gap:8px">${esTecnico() ? "" : `<a class="btn sec chico" href="#/cosecha?editar=${encodeURIComponent(r.id)}">Editar</a>`}<button class="btn peligro chico" data-del="${h(r.id)}">Eliminar</button></div>
      </div>`;
      const ci = Number(r.costo) || 0, cm = Number(r.costo_mano_obra) || 0, monto = filtro === "mo" ? cm : ci + cm;
      const esLabor = L.grupoActividad(r.actividad) === "labor";
      return `<div class="card" style="gap:4px">
        <div class="fila"><span style="font-size:12px;font-weight:700;color:var(--verde);text-transform:uppercase">${h(r.actividad)} · ${fechaCorta(r.fecha)}</span><b>${monto ? dinero(monto) : ""}</b></div>
        <b style="font-size:14.5px">${h(r.producto_nombre || "—")}${r.dosis !== null && r.dosis !== undefined && r.dosis !== "" ? " · " + h(L.fmt(Number(r.dosis))) + " " + h(r.unidad || "") : ""}</b>
        ${r.objetivo ? `<span class="mini">Objetivo: <b>${h(r.objetivo)}</b></span>` : ""}
        ${cargasDe([r]) ? `<span class="mini">Aplicado: <b>${h(cargasDe([r]))}</b></span>` : ""}
        ${filtro !== "mo" && ci && cm ? `<span class="mini">Insumos: ${dinero(ci)}</span>` : ""}
        ${cm ? `<span class="mini">${h(detalleMO(r))}</span>` : ""}
        <span class="mini">${[r.aplicador && (esLabor ? "Trabajó: " : "Aplicó: ") + r.aplicador, r.clima, r.carencia_hasta && "Carencia hasta " + fechaCorta(r.carencia_hasta), r.proxima_fecha && "Próxima: " + fechaCorta(r.proxima_fecha)].filter(Boolean).map(h).join(" · ")}</span>
        ${r.observaciones ? `<span class="mini">“${h(r.observaciones)}”</span>` : ""}
        <div class="fila" style="justify-content:flex-end;gap:8px"><a class="btn sec chico" href="#/registrar?editar=${encodeURIComponent(r.id)}">Editar</a><button class="btn peligro chico" data-del="${h(r.id)}">Eliminar</button></div>
      </div>`;
    };
    // agricultor: resumen corto arriba, registros por mes en una línea (se abren al tocar) y lo secundario al final
    const htmlLoteAg = () => {
      const cu = L.cuentas(todos.filter((r) => !r.borrado)), periodo = desde || hasta ? (desde ? fechaCorta(desde) : "Inicio") + " – " + (hasta ? fechaCorta(hasta) : "hoy") : "";
      const suma = (rs) => rs.reduce((t, r) => t + (filtro === "mo" ? 0 : Number(r.costo) || 0) + (Number(r.costo_mano_obra) || 0), 0);
      const mesTxt = (m) => { const t = new Date(m + "-15T12:00:00").toLocaleDateString("es-EC", { month: "long" }); return t.charAt(0).toUpperCase() + t.slice(1) + (m.slice(0, 4) === hoy().slice(0, 4) ? "" : " " + m.slice(0, 4)); };
      const linea = (rs) => {
        const cos = rs[0].actividad === COSECHA, r0 = rs.find((r) => r.costo_mano_obra) || rs[0], esLabor = L.grupoActividad(r0.actividad) === "labor";
        const prods = rs.map((r) => r.producto_nombre).filter(Boolean), cant = cos ? L.fmt(Number(r0.cantidad)) + " " + plural(r0.cantidad_unidad || "unidad", Number(r0.cantidad)) : "";
        const monto = cos ? (r0.ingreso ? "+" + dinero(r0.ingreso) : "") : suma(rs) ? dinero(suma(rs)) : "";
        const ci = rs.reduce((t, r) => t + (Number(r.costo) || 0), 0), cm = rs.reduce((t, r) => t + (Number(r.costo_mano_obra) || 0), 0);
        const prox = rs.map((r) => r.proxima_fecha).filter(Boolean)[0], car = rs.map((r) => r.carencia_hasta).filter(Boolean).sort().pop();
        const datos = [
          r0.objetivo ? "Objetivo: " + r0.objetivo : "",
          ...(cos ? [] : rs.filter((r) => r.producto_nombre).map((r) => r.producto_nombre + (r.dosis !== null && r.dosis !== undefined && r.dosis !== "" ? " · " + L.fmt(Number(r.dosis)) + " " + (r.unidad || "") : "") + (Number(r.costo) ? " · " + dinero(Number(r.costo)) : ""))),
          cargasDe(rs) ? "Aplicado: " + cargasDe(rs) : "",
          filtro !== "mo" && ci && cm ? "Insumos: " + dinero(ci) : "",
          cm ? (Number(r0.personas) > 0 ? detalleMO(r0) : "Mano de obra: " + dinero(cm)) : "",
          r0.aplicador ? (esLabor ? "Trabajó: " : "Aplicó: ") + r0.aplicador : "", r0.clima || "",
          car ? "Carencia hasta " + fechaCorta(car) : "", prox ? "Próxima: " + fechaCorta(prox) : "",
          r0.observaciones ? "“" + r0.observaciones + "”" : ""].filter(Boolean);
        const editar = cos ? "#/cosecha?editar=" : "#/registrar?editar=";
        return `<details class="card reg-ag"><summary><span class="ico">${Iconos.actividad(r0.actividad)}</span><span class="tx"><b>${h(cos ? "Cosecha" : r0.actividad)}</b><small>${h([fechaCorta(r0.fecha), cos ? cant : prods.join(" + ")].filter(Boolean).join(" · "))}</small></span><b class="val${cos ? " mas" : ""}">${monto}</b></summary>
          <div class="det">${datos.map((t) => `<span>${h(t)}</span>`).join("")}
          <div class="fila" style="justify-content:flex-end;gap:8px">${cos && esTecnico() ? "" : `<a class="btn sec chico" href="${editar}${encodeURIComponent(r0.id)}">Editar</a>`}${rs.length > 1 ? `<button class="btn peligro chico" data-delg="${h(rs.map((r) => r.id).join(","))}">Eliminar</button>` : `<button class="btn peligro chico" data-del="${h(r0.id)}">Eliminar</button>`}</div></div></details>`;
      };
      const meses = new Map(); grupos.forEach((rs) => { const m = String(rs[0].fecha).slice(0, 7); if (!meses.has(m)) meses.set(m, []); meses.get(m).push(rs); });
      const lista = Array.from(meses.keys()).sort().reverse().map((m) => { const gs = meses.get(m), t = suma(gs.flat());
        return `<div class="reg-mes"><span>${h(mesTxt(m))}</span><span>${t ? dinero(t) : ""}</span></div>${gs.slice().sort((x, y) => String(y[0].fecha).localeCompare(String(x[0].fecha))).map(linea).join("")}`; }).join("");
      const ult = [["Fumigación", "fumigacion"], ["Fertilización", "fertilizacion"], ["Labores", "labor"]].map(([t, gr]) => { const f0 = todosLote.filter((r) => g(r) === gr).map((r) => r.fecha).sort().pop(), d = f0 ? L.diasEntre(f0, hoy()) : null;
        return `<div><small>${t}</small><b>${f0 ? fechaCorta(f0) : "—"}</b><small>${f0 ? (d <= 0 ? "hoy" : d === 1 ? "ayer" : "hace " + d + " días") : "sin registros"}</small></div>`; }).join("");
      return `${!propioL ? `<section class="card" style="gap:6px"><span class="etq">Últimas aplicaciones</span><div class="reg-tot">${ult}</div></section>` : `<section class="card" style="gap:8px">
          <div class="reg-tot"><div><small>Invertido</small><b>${dinero(rc.total)}</b></div><div><small>Vendido</small><b>${dinero(cu.ingreso)}</b></div><div><small>${cu.ganancia >= 0 ? "Ganancia" : "Pérdida"}</small><b style="color:${cu.ganancia >= 0 ? "var(--verde)" : "var(--rojo)"}">${dinero(Math.abs(cu.ganancia))}</b></div></div>
          <details class="reg-det"><summary>Ver detalle de costos</summary><div class="det">
            <span>${h(["Insumos: " + dinero(rc.insumos), "Mano de obra: " + dinero(rc.mano_obra), ha && ha !== 1 && rc.total ? dinero(rc.total / ha) + " por ha" : ""].filter(Boolean).join(" · "))}</span>
            ${rc.total > 0 ? `<div class="barra-costos" aria-hidden="true">${acts.map(([k, v], i) => `<span style="width:${(v.costo / rc.total) * 100}%;background:${colores[i % colores.length]}"></span>`).join("")}</div>` : ""}
            ${acts.map(([k, v], i) => `<div class="fila"><span style="display:flex;align-items:center;gap:8px"><span style="width:10px;height:10px;border-radius:3px;background:${colores[i % colores.length]}"></span>${h(k)}</span><b>${dinero(v.costo)}</b></div>`).join("")}
            ${cargasDe(todos) ? `<span>Total aplicado: <b>${h(cargasDe(todos))}</b></span>` : ""}
            ${cu.costoUnidad !== null ? `<span>Te cuesta producir 1 ${h(cu.unidad)}: <b>${dinero(cu.costoUnidad)}</b>${cu.precioUnidad !== null ? " · lo vendes a " + dinero(cu.precioUnidad) : ""}</span>` : ""}
            <a class="mini" href="#/cuentas">Ver cuentas</a></div></details></section>`}
        <div class="grid2 reg-filtros"><select id="fPer" aria-label="Periodo"><option value="">Todo el periodo</option><option value="f" ${porFechas ? "selected" : ""}>${h(periodo || "Elegir fechas")}</option></select>
          <select id="fTipo" aria-label="Tipo de actividad">${FILTROS_LOTE.filter(([k]) => propioL || (k !== "mo" && k !== "maq")).map(([k, t]) => `<option value="${k}" ${filtro === k ? "selected" : ""}>${k === "todo" ? "Todas" : t}</option>`).join("")}</select></div>
        ${porFechas ? `<div class="grid2"><label class="campo">Desde<input type="date" id="fDesde" value="${h(desde)}" max="${hoy()}"></label><label class="campo">Hasta<input type="date" id="fHasta" value="${h(hasta)}" max="${hoy()}"></label></div>` : ""}
        ${lista || `<div class="vacio">${(desde || hasta) && todosLote.length ? "No hay registros de este tipo en el periodo elegido." : "Sin registros" + (filtro !== "todo" ? " de este tipo" : "") + "."}</div>`}
        ${propioL ? `<a class="btn sec" href="#/cosecha?lote=${encodeURIComponent(l.id)}">${ic.mas}Anotar cosecha o venta</a>` : ""}
        ${esTecnico() ? cajaVisitasLote(l) : ""}
        <button class="btn sec" id="xls">${ic.descarga}Exportar Excel</button>`;
    };
    const esAg = op2Ag() || (esTecnico() && op2Tec());
    pintar(`${barra(l.nombre, [esTecnico() ? agrLote(l) : "", c && c.nombre, ha ? L.fmt(ha) + " ha" : "", plantasLote(l), et && et.nombre].filter(Boolean).join(" · "), "#/lotes")}
      <main class="cont">${tabsLote(l, "reg")}${op2Ag() ? `<a class="btn op2-grande" href="#/registrar?lote=${encodeURIComponent(l.id)}">${ic.mas}Anotar actividad</a>` : ""}${esTecnico() && esAg ? `${agrLote(l) && !propioL ? `<div class="card" style="gap:8px"><div class="fila"><span><b>${h(agrLote(l))}</b><br><span class="mini">${h(l.agricultor_telefono || "Agricultor del lote")}</span></span>${telWa(l.agricultor_telefono) ? `<a class="btn wa chico" target="_blank" rel="noopener" href="https://wa.me/${h(telWa(l.agricultor_telefono))}">${ic.wa}WhatsApp</a>` : ""}</div></div>` : ""}
        <div class="ag-grid tres">${tileAg("#/visita?lote=" + encodeURIComponent(l.id), IC.anotar, "Registrar visita", "")}<button type="button" class="ag-tile dest" data-recetar="${h(l.id)}">${IC.fumigar}<b>Recetar</b></button>${tileAg("#/registrar?lote=" + encodeURIComponent(l.id), IC.actividad("Labor cultural"), "Anotar", "")}</div>` : ""}
        ${esTecnico() && !esAg ? `<div class="card" style="gap:8px">${agrLote(l) ? `<div class="fila"><span><b>${h(agrLote(l))}</b><br><span class="mini">${[l.agricultor_cedula ? "C.I. " + h(l.agricultor_cedula) : "", l.agricultor_telefono ? h(l.agricultor_telefono) : ""].filter(Boolean).join(" · ") || "Agricultor del lote"}</span></span>${telWa(l.agricultor_telefono) ? `<a class="btn wa chico" target="_blank" rel="noopener" href="https://wa.me/${h(telWa(l.agricultor_telefono))}">${ic.wa}WhatsApp</a>` : ""}</div>` : ""}
          <span class="mini">Lo que hace el agricultor en este lote queda guardado aquí como base de datos e historial de aplicaciones.</span>
          <a class="btn" href="#/registrar?lote=${encodeURIComponent(l.id)}">${ic.mas}Anotar actividad del agricultor</a>
          <span class="mini" style="text-align:center">Fumigación, abono, labor o cosecha</span>
          <button type="button" class="btn sec" data-recetar="${h(l.id)}">${ic.mezcla}Recetar para este lote</button></div>
        ${(() => { const dias = (f) => { const d = L.diasEntre(f, hoy()); return d <= 0 ? "hoy" : d === 1 ? "ayer" : "hace " + d + " días"; };
          const fila = (tit, gr) => { const rs = todosLote.filter((r) => g(r) === gr).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))); if (!rs.length) return `<div class="fila" style="padding:6px 0;border-top:1px solid var(--borde)"><b>${tit}</b><span class="mini">Sin registros</span></div>`;
            const f0 = rs[0].fecha, nom = [...new Set(rs.filter((r) => r.fecha === f0).map((r) => r.producto_nombre).filter(Boolean))].slice(0, 3).join(" + ");
            return `<div class="fila" style="padding:6px 0;border-top:1px solid var(--borde)"><span><b>${tit}</b><br><span class="mini">${h(nom || "—")}</span></span><span style="text-align:right"><b>${fechaCorta(f0)}</b><br><span class="mini">${dias(f0)}</span></span></div>`; };
          return `<section class="card" style="gap:0"><span class="etq" style="margin-bottom:4px">Últimas aplicaciones</span>${fila("Fumigación", "fumigacion")}${fila("Fertilización", "fertilizacion")}${fila("Labores", "labor")}</section>`; })()}
        ${esAg ? "" : cajaVisitasLote(l)}
        <div class="etq" style="margin-top:4px">Historial completo</div>` : ""}
        ${esAg ? htmlLoteAg() : `<label class="campo">Periodo<select id="fPer"><option value="">Todo</option><option value="f" ${porFechas ? "selected" : ""}>Elegir fechas</option></select></label>
        ${porFechas ? `<div class="grid2"><label class="campo">Desde<input type="date" id="fDesde" value="${h(desde)}" max="${hoy()}"></label><label class="campo">Hasta<input type="date" id="fHasta" value="${h(hasta)}" max="${hoy()}"></label></div>` : ""}
        ${cargasDe(todos) ? `<section class="card" style="gap:4px"><div class="fila"><span class="etq">Total aplicado</span><b>${h(cargasDe(todos))}</b></div></section>` : ""}
        ${propioL ? `<section class="card">
          <div class="fila"><span class="etq">Costo de producción</span><span class="mini">${desde || hasta ? (desde ? fechaCorta(desde) : "Inicio") + " – " + (hasta ? fechaCorta(hasta) : "hoy") : fechas.length ? fechaCorta(fechas[0]) + " – " + fechaCorta(fechas[fechas.length - 1]) : ""}</span></div>
          <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="grande" style="color:var(--texto)">${dinero(rc.total)}</span>${ha ? `<span class="mini">${ha === 1 ? "por ha" : dinero(rc.total / ha) + " por ha"}</span>` : ""}</div>
          <div class="grid2">
            <div class="dato"><span>Insumos</span><b>${dinero(rc.insumos)}</b>${ha ? `<span class="mini">${ha === 1 ? "por ha" : dinero(rc.insumos / ha) + "/ha"}</span>` : ""}</div>
            ${propioL ? `<div class="dato"><span>Mano de obra</span><b>${dinero(rc.mano_obra)}</b><span class="mini">${rc.jornales ? L.fmt(rc.jornales) + " jornal" + (rc.jornales === 1 ? "" : "es") : "Sin jornales"}${ha && rc.mano_obra ? " · " + (ha === 1 ? "por ha" : dinero(rc.mano_obra / ha) + "/ha") : ""}</span></div>` : ""}
          </div>
          ${rc.total > 0 ? `<div class="barra-costos" aria-hidden="true">${acts.map(([k, v], i) => `<span style="width:${(v.costo / rc.total) * 100}%;background:${colores[i % colores.length]}"></span>`).join("")}</div>` : ""}
          ${acts.map(([k, v], i) => `<div class="fila" style="font-size:13.5px"><span style="display:flex;align-items:center;gap:8px"><span style="width:10px;height:10px;border-radius:3px;background:${colores[i % colores.length]};flex-shrink:0"></span>${h(k)}</span><span><b>${dinero(v.costo)}</b> <span class="mini">· ${L.fmt((v.costo / rc.total) * 100, 1)} %</span></span></div>`).join("") || `<span class="mini">${desde || hasta ? "No hay registros con costos en este periodo." : "Aún no hay registros con costos en este lote."}</span>`}
        </section>
        ${(() => { const cu = L.cuentas(todos.filter((r) => !r.borrado)); return `<section class="card" style="gap:8px"><div class="fila"><span class="etq">Ventas y resultado</span><a class="mini" href="#/cuentas">Ver cuentas</a></div>
          <div class="grid2"><div class="dato"><span>Ventas</span><b>${dinero(cu.ingreso)}</b></div><div class="dato"><span>${cu.ganancia >= 0 ? "Ganancia" : "Pérdida"}</span><b style="color:${cu.ganancia >= 0 ? "var(--verde)" : "var(--rojo)"}">${dinero(Math.abs(cu.ganancia))}</b></div></div>
          ${cu.costoUnidad !== null ? `<span class="mini">Te cuesta producir 1 ${h(cu.unidad)}: <b>${dinero(cu.costoUnidad)}</b>${cu.precioUnidad !== null ? " · lo vendes a " + dinero(cu.precioUnidad) : ""}</span>` : ""}
          <a class="btn sec" href="#/cosecha?lote=${encodeURIComponent(l.id)}">${ic.mas}Anotar cosecha o venta</a></section>`; })()}` : ""}
        <div class="mini">${l.latitud ? `Ubicación del lote: ${h(Number(l.latitud).toFixed(5))}, ${h(Number(l.longitud).toFixed(5))} (±${h(l.precision_m)} m) · <a href="${h(mapaURL(l.latitud, l.longitud))}" target="_blank" rel="noopener">Ver en el mapa</a> · <a href="${h("https://wa.me/?text=" + encodeURIComponent(`Ubicación del lote «${l.nombre}»${cultLote(l) ? " (" + cultLote(l) + ")" : ""}${[l.sector, l.provincia].filter(Boolean).length ? " · " + [l.sector, l.provincia].filter(Boolean).join(", ") : ""}: ${mapaURL(l.latitud, l.longitud)}`))}" target="_blank" rel="noopener">Compartir por WhatsApp</a>` : `Este lote no tiene ubicación GPS. Guárdala en «${op2Ag() ? "Editar lote" : "Editar datos del lote"}» cuando estés en él.`}</div>
        <div class="acciones"><button class="btn sec" id="xls">${ic.descarga}Exportar Excel</button></div>
        <label class="campo">Tipo de actividad<select id="fTipo">${FILTROS_LOTE.filter(([k]) => propioL || (k !== "mo" && k !== "maq")).map(([k, t]) => `<option value="${k}" ${filtro === k ? "selected" : ""}>${k === "todo" ? "Todas" : t}</option>`).join("")}</select></label>
        ${filtro !== "todo" && regs.length ? `<div class="fila mini"><span>${grupos.length} actividad${grupos.length === 1 ? "" : "es"}</span><span>${propioL ? `${filtro === "mo" ? "Mano de obra" : "Total"}: <b>${dinero(totalFiltro)}</b>` : ""}</span></div>` : ""}
        <div class="lista">${grupos.map(tarjetaG).join("") || `<div class="vacio">${(desde || hasta) && todosLote.length ? "No hay registros de este tipo en el periodo elegido." : filtro === "mo" ? "Aún no hay registros con mano de obra. Al registrar una actividad, llena personas y pago diario." : "Sin registros" + (filtro !== "todo" ? " de este tipo" : "") + "."}</div>`}</div>`}
        ${!op2Ag() ? `<details class="card" id="detEditar"><summary>Editar datos del lote</summary>${formLote(l).replace('class="card"', 'class=""')}</details>` : ""}
      </main>`, "lotes");
    $("#xls").addEventListener("click", () => exportarExcel(todos, `Costos_y_registros_${l.nombre.replace(/[^\w-]+/g, "_")}${desde || hasta ? "_" + (desde || "inicio") + "_a_" + (hasta || hoy()) : ""}.xlsx`, ha));
    const cambiarFechas = () => { const d0 = $("#fDesde").value, h0 = $("#fHasta").value; if (d0 && h0 && d0 > h0) { toast("La fecha «Desde» debe ser anterior a «Hasta»."); return; } mantenerScroll = window.scrollY; location.hash = url({ d: d0, h: h0 }); };
    const irSin = (cambios) => { mantenerScroll = window.scrollY; setTimeout(() => { mantenerScroll = null; }, 600); location.hash = url(cambios); };
    $("#fPer").addEventListener("change", (e) => irSin(e.target.value ? { p: "f" } : { p: "", d: "", h: "" }));
    $("#fTipo").addEventListener("change", (e) => irSin({ f: e.target.value === "todo" ? "" : e.target.value }));
    ["#fDesde", "#fHasta"].forEach((x) => { const e = $(x); if (e) e.addEventListener("change", cambiarFechas); });
    $$("[data-delg]").forEach((b) => b.addEventListener("click", async () => { const ids = b.dataset.delg.split(",");
      if (await UI.confirmar(`¿Eliminar esta actividad con sus ${ids.length} productos?`, { ok: "Eliminar", peligro: true })) { ids.forEach((x) => D.borrarRegistro(x)); vLote(id, q); } }));
    $$("[data-del]").forEach((b) => b.addEventListener("click", async () => { if (await UI.confirmar("¿Eliminar este registro?", { ok: "Eliminar", peligro: true })) { D.borrarRegistro(b.dataset.del); vLote(id, q); } }));
    conectarFormLote(l, () => vLote(id, q));
    $$("[data-recetar]").forEach((b) => b.addEventListener("click", () => recetarLote(b.dataset.recetar)));
  }

  // ------------------------------------------------------------ REGISTRAR APLICACIÓN
  // técnico: un lote es suyo solo si está registrado con su cédula; en los lotes de sus agricultores no se anotan mano de obra, clima, aplicador ni maquinaria
  const cedDig = (c) => String(c || "").replace(/\D/g, "");
  // propio = a nombre de la cédula del técnico, o sin agricultor (el formulario dice «si es tu propio lote, deja el nombre vacío»)
  const lotePropio = (l) => !esTecnico() || !!(l && ((cedDig(l.agricultor_cedula) && cedDig(l.agricultor_cedula) === cedDig(D.sesion.perfil.cedula)) || (!agrLote(l) && !cedDig(l.agricultor_cedula))));
  const sinMO = (r) => Object.assign({}, r, { costo: null, personas: null, pago_diario: null, dias_trabajo: null, costo_mano_obra: null, aplicador: null, clima: null });
  const regsVista = (regs, l) => (lotePropio(l) ? regs : regs.map(sinMO));
  const ACTIVIDADES = ["Fumigación planta", "Fumigación suelo", "Fertilización al suelo", "Fertilización foliar", "Enmienda", "Herbicida", "Labor cultural", "Maquinaria y equipos", "Otra"];
  const esMaq = (a) => /^(Máquinas|Maquinas|Maquinaria) y equipos$/i.test(a || "");
  const nuevoId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (Math.random() * 16) >> (c / 4)).toString(16)));
  // la última vez que se hizo cada actividad de un lote (si tiene varios productos, el que lleva la próxima fecha)
  const ultimasActividades = (regs) => { const m = new Map();
    regs.filter((r) => !r.borrado).forEach((r) => { const k = r.lote_id + "|" + r.actividad + "|" + (L.grupoActividad(r.actividad) === "labor" ? r.producto_nombre || "" : ""), p = m.get(k);
      if (!p || String(r.fecha) > String(p.fecha) || (String(r.fecha) === String(p.fecha) && r.proxima_fecha && !p.proxima_fecha)) m.set(k, r); });
    return Array.from(m.values()); };
  // aviso de próxima actividad: cuántos días antes avisar (se guarda en este teléfono, por registro)
  const ANTES = [["", "No avisar"], ["0", "El mismo día"], ["1", "1 día antes"], ["2", "2 días antes"], ["3", "3 días antes"], ["5", "5 días antes"], ["7", "7 días antes"]];
  const avisoDe = (id) => { const m = S.get("avisos", {}); return m && m[id] !== undefined ? String(m[id]) : ""; };
  const guardarAviso = (id, antes) => { const m = S.get("avisos", {}) || {}; if (antes === "" || antes === null || antes === undefined) delete m[id]; else m[id] = Number(antes); S.set("avisos", m); };
  function pedirPermisoAvisos() { try { if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().then(() => notificarPendientes()); } catch (e) { /* el navegador no lo permite */ } }
  // notificaciones del teléfono: una por actividad y por día, cuando la app se abre o vuelve a primer plano
  function notificarPendientes() {
    try {
      if (!D.sesion || !("Notification" in window) || Notification.permission !== "granted") return;
      const m = S.get("avisos", {}) || {}, vistos = S.get("avisos_vistos", []) || [], lotes = D.lotes(), nuevos = [];
      ultimasActividades(D.registros()).forEach((r) => {
        if (!r.proxima_fecha || m[r.id] === undefined) return;
        const dias = L.diasEntre(hoy(), r.proxima_fecha), clave = r.id + "|" + hoy();
        if (dias > m[r.id] || dias < -3 || vistos.includes(clave)) return;
        const lote = (lotes.find((x) => x.id === r.lote_id) || {}).nombre || "tu lote";
        nuevos.push({ clave, titulo: "CampoGuía · " + r.actividad, cuerpo: lote + ": " + (dias === 0 ? "te toca hoy" : dias > 0 ? "te toca en " + dias + (dias === 1 ? " día" : " días") : "está atrasada " + -dias + (dias === -1 ? " día" : " días")) + " (" + fechaCorta(r.proxima_fecha) + ")" });
      });
      L.alertas(D.registros(), lotes, hoy()).filter((a) => a.tipo === "carencia").forEach((a) => { const clave = "car|" + a.lote_id + "|" + a.fecha + "|" + hoy(); if (vistos.includes(clave)) return;
        nuevos.push({ clave, titulo: "CampoGuía · No cosechar", cuerpo: a.lote + ": en carencia hasta el " + fechaCorta(a.fecha) + (a.producto ? " (" + a.producto + ")" : "") }); });
      if (!nuevos.length) return;
      S.set("avisos_vistos", vistos.concat(nuevos.map((n) => n.clave)).slice(-200));
      const mostrar = (reg) => nuevos.forEach((n) => { const o = { body: n.cuerpo, icon: "icons/icon-192.png", badge: "icons/favicon.png", tag: n.clave, data: { url: "./#/lotes" } }; if (reg && reg.showNotification) reg.showNotification(n.titulo, o); else new Notification(n.titulo, o); });
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(mostrar, () => mostrar(null)); else mostrar(null);
    } catch (e) { /* sin permiso o sin soporte */ }
  }
  // grupo de una actividad registrada: los registros nuevos lo traen; los anteriores se agrupan por lote, fecha, actividad, objetivo, quién y clima
  const grupoReg = (r) => r.grupo || ["v", r.lote_id, r.fecha, r.actividad, r.objetivo || "", r.aplicador || "", r.clima || ""].join("|");
  const esSacos = (a) => a === "Fertilización al suelo" || a === "Enmienda"; // se registra la cantidad (sacos o kg), no la dosis
  // lista propia de sugerencias bajo un cuadro de texto (no la del teclado): portafolio + otras marcas
  function sugerirProducto(inp, fert, alElegir) {
    const caja = document.createElement("div"); caja.className = "sugerencias"; caja.hidden = true; inp.parentNode.style.position = "relative"; inp.parentNode.appendChild(caja);
    inp.setAttribute("autocomplete", "off");
    const lista = () => (I.c.productos || []).filter((p) => p.activo !== false && (!fert || /fertiliz|enmienda|bioestim/i.test(p.categoria || ""))).map((p) => ({ nombre: p.nombre, sub: [p.categoria, p.concentracion || p.ingrediente_activo].filter(Boolean).join(" · ") }))
      .concat((fert ? fertOtros() : otrasMarcas()).map((x) => ({ nombre: x.nombre, sub: "Otra marca" + (x.concentracion || x.ingrediente_activo ? " · " + (x.concentracion || x.ingrediente_activo) : "") })));
    const pintarS = () => { const t = inp.value.trim(); if (t.length < 2) { caja.hidden = true; return; }
      const r = lista().filter((x) => coincideBusqueda(t, sinTilde(x.nombre + " " + x.sub))).slice(0, 7);
      const exacto = r.some((x) => sinTilde(x.nombre) === sinTilde(t));
      caja.innerHTML = r.map((x) => `<button type="button" data-n="${h(x.nombre)}"><b>${h(x.nombre)}</b><span>${h(x.sub)}</span></button>`).join("") + (exacto ? "" : `<button type="button" data-n="${h(t)}" data-nuevo="1"><b>Usar «${h(t)}»</b><span>No está en la lista: se guarda como otra marca</span></button>`);
      caja.hidden = false;
      $$("button", caja).forEach((b) => b.addEventListener("click", () => { inp.value = b.dataset.n; caja.hidden = true; inp.dispatchEvent(new Event("change")); if (alElegir) alElegir(b.dataset.n, !!b.dataset.nuevo); })); };
    inp.addEventListener("input", pintarS); caja.addEventListener("mousedown", (e) => e.preventDefault()); inp.addEventListener("blur", () => setTimeout(() => { caja.hidden = true; }, 150));
  }
  const CLIMAS = ["Despejado", "Nublado", "Soleado", "Llovizna"];
  const LABORES = ["Poda", "Deshierbe manual", "Limpieza de plantas", "Polinización", "Amarre y tutoreo", "Raleo de frutos", "Embolsado de frutos", "Cosecha", "Riego", "Siembra", "Mantenimiento de postes"];
  const esLabor = (a) => a === "Labor cultural";
  // sugerencias para el campo «Objetivo» según el tipo de actividad (el agricultor puede escribir lo que quiera)
  function objetivosPara(actividad, loteId) {
    const g = L.grupoActividad(actividad), lo = D.lotes().find((l) => l.id === loteId), cid = lo ? lo.cultivo_id : null;
    const probs = (I.c.problemas || []).filter((p) => (!cid || p.cultivo_id === cid));
    if (g === "fumigacion") {
      if (/Herbic/.test(actividad)) return probs.filter((p) => p.tipo === "maleza").map((p) => "Control de " + p.nombre.toLowerCase()).concat(["Control de malezas"]);
      return ["Prevención de hongos"].concat(probs.filter((p) => p.tipo === "plaga" || p.tipo === "enfermedad").map((p) => "Control de " + p.nombre.replace(/\s*\(.*?\)/g, "").toLowerCase()), ["Protección de flores", "Protección de frutos"]);
    }
    if (g === "fertilizacion") return ["Enraizamiento", "Desarrollo de pencas", "Brotación", "Floración", "Cuajado", "Engrose de fruto", "Recuperación de estrés", "Corregir acidez del suelo", "Mantenimiento"];
    if (g === "labor") return ["Sanidad del cultivo", "Mejorar la floración", "Control de malezas", "Mejorar la ventilación", "Mejorar el tamaño del fruto", "Cosecha"];
    return [];
  }
  const porNombre = (t) => { const n = String(t || "").trim().toLowerCase(); return n ? (I.c.productos || []).find((p) => p.nombre.toLowerCase() === n) || null : null; };
  // presentación y precio: del catálogo o, si es de otra marca, los que escribió algún usuario
  const otroReg = (nom) => (D.otros || []).find((o) => o.tipo !== "fertilizante" && sinTilde(o.nombre) === sinTilde(String(nom || "").trim())) || null;
  const numTxt = (v) => Number(String(v === undefined || v === null ? "" : v).replace(",", ".")) || 0;
  function envaseDe(x) {
    const p = P(x.producto_id) || porNombre(x.producto_nombre);
    if (p && p.contenido) return { contenido: Number(p.contenido), pvp: Number(p.pvp) || 0, unidad: p.unidad || "cc" };
    const o = otroReg(x.producto_nombre);
    if (o && o.contenido) return { contenido: Number(o.contenido), pvp: Number(o.pvp) || 0, unidad: o.contenido_unidad || "cc" };
    const c = numTxt(x.presCant), u = x.presUni || "g";
    return c ? { contenido: c * (u === "kg" || u === "L" ? 1000 : 1), pvp: numTxt(x.presPrecio), unidad: u === "kg" || u === "g" ? "g" : "cc" } : null;
  }
  const esNuevo = (x, fert) => { const n = String(x.producto_nombre || "").trim(); return !!n && !porNombre(n) && !(fert ? fertOtros() : otrasMarcas()).some((o) => sinTilde(o.nombre) === sinTilde(n) && (fert || o.ingrediente_activo)); };
  const sinEnvase = (x) => { const n = String(x.producto_nombre || "").trim(); return !!n && !porNombre(n) && !(otroReg(n) || {}).contenido; };
  // envases más convenientes de la lista de precios, igual que en Calcular dosis
  function compraDe(x) {
    const p = P(x.producto_id) || porNombre(x.producto_nombre);
    return p ? L.compraOptima(numTxt(x.total), p.modo_aplicacion === "tanque" ? p.unidad || "cc" : "g", p.presentaciones) : null;
  }
  function costoAuto(x) {
    const c = compraDe(x); if (c) return c.costo.toFixed(2);
    const e = envaseDe(x), r = e && L.envasesCompletos(numTxt(x.total), e.contenido, e.pvp);
    return r && r.costo !== null ? r.costo.toFixed(2) : "";
  }
  function textoEnvases(x) {
    const c = compraDe(x); if (c) { const p = P(x.producto_id) || porNombre(x.producto_nombre); return `${c.texto} · usas ${L.cantidad(numTxt(x.total), p.modo_aplicacion === "tanque" ? p.unidad || "cc" : "g")}`; }
    const e = envaseDe(x), r = e && L.envasesCompletos(numTxt(x.total), e.contenido, e.pvp); if (!r) return "";
    const g = e.unidad === "g", nom = g ? (r.envases === 1 ? "funda" : "fundas") : r.envases === 1 ? "envase" : "envases";
    return `${r.envases} ${nom} de ${L.cantidad(e.contenido, e.unidad)} · usas ${L.cantidad(numTxt(x.total), e.unidad)}`;
  }
  function vRegistrar(q) {
    const lotes = D.lotes();
    if (!lotes.length) { toast("Primero crea un lote"); location.hash = "#/lotes?nuevo=1"; return; }
    const pf = prefill || {}; prefill = null;
    if (q.p) pf.lineas = [{ producto_id: Number(q.p) }];
    const st = { cargas: pf.cargas || "", actividad: ACTIVIDADES.includes(pf.actividad) ? pf.actividad : "Fumigación planta", clima: "Despejado", lineas: (pf.lineas && pf.lineas.length ? pf.lineas : [{}]).map((x) => { const y = Object.assign({ manual: false }, x); if (y.costo === undefined) y.costo = costoAuto(y); return y; }) };
    st.tipoEq = pf.equipo || (pf.lineas && pf.lineas.some((x) => /\/bomba/.test(x.unidad || "")) ? "bomba" : S.get("ultimo_equipo_carga", "tanque"));
    // edición de un registro ya guardado (cada producto de una mezcla es un registro aparte)
    // una actividad = todos los registros del mismo grupo (un registro por producto de la mezcla)
    const ed0 = q.editar ? D.registros().find((r) => r.id === q.editar && !r.borrado) : null;
    const eds = ed0 ? D.registros().filter((r) => !r.borrado && grupoReg(r) === grupoReg(ed0)).sort((a, b) => (Number(b.costo_mano_obra) || 0) - (Number(a.costo_mano_obra) || 0) || String(a.creado || "").localeCompare(String(b.creado || ""))) : [];
    const ed = eds.find((r) => r.costo_mano_obra || r.proxima_fecha) || eds[0] || null;
    if (q.editar && !ed) { toast("Ese registro ya no existe."); location.hash = q.lote ? "#/lote/" + q.lote : "#/lotes"; return; }
    if (ed) {
      Object.assign(st, { cargas: ed.cargas ? String(ed.cargas).replace(".", ",") : "", tipoEq: ed.equipo_carga || (eds.some((r) => /\/bomba/.test(r.unidad || "")) ? "bomba" : "tanque"), actividad: esMaq(ed.actividad) ? "Maquinaria y equipos" : ed.actividad || "Otra", clima: ed.clima || "", objetivo: ed.objetivo || "", aplicador: ed.aplicador || "",
        personas: ed.personas !== null && ed.personas !== undefined ? String(ed.personas) : "", pago: ed.pago_diario !== null && ed.pago_diario !== undefined ? String(ed.pago_diario) : "",
        diasT: ed.dias_trabajo ? String(ed.dias_trabajo) : "1", labor: esLabor(ed.actividad) ? ed.producto_nombre || "" : "", equipo: esMaq(ed.actividad) ? ed.producto_nombre || "" : "", costoMaq: esMaq(ed.actividad) && ed.costo !== null && ed.costo !== undefined ? String(ed.costo) : "", tipoGasto: esMaq(ed.actividad) ? ed.objetivo || "Mantenimiento" : undefined, moMaq: esMaq(ed.actividad) && Number(ed.costo_mano_obra) > 0,
        lineas: eds.map((r) => ({ producto_id: r.producto_id, producto_nombre: r.producto_nombre || "", dosis: r.dosis, unidad: r.unidad || "", costo: r.costo !== null && r.costo !== undefined ? r.costo : "", manual: true })) });
    }
    let loteSel = ed ? ed.lote_id : q.lote || (lotes.length === 1 ? lotes[0].id : "");
    const propioSel = () => lotePropio(lotes.find((x) => x.id === loteSel));
    const volver = ed ? "#/lote/" + ed.lote_id : q.lote ? "#/lote/" + q.lote : "#/lotes";
    function linea(x, i) {
      const p = P(x.producto_id);
      return `<div class="card" data-l="${i}" style="gap:8px;background:#FAFBF8">
        <div class="fila"><b style="font-size:13.5px">${"Producto " + (i + 1)}</b>${st.lineas.length > 1 ? `<button type="button" class="icono-btn" data-quitar="${i}" aria-label="Quitar producto ${i + 1}">✕</button>` : ""}</div>
        <div class="campo busca-prod"><span class="sr">Producto</span><input data-k="producto_nombre" autocomplete="off" placeholder="${esSacos(st.actividad) ? "¿Qué fertilizante aplicaste?" : "Escribe el nombre del producto"}" value="${h(x.producto_nombre || (p ? p.nombre : ""))}"></div>
        ${bloqueNuevo(x)}
        ${esSacos(st.actividad) ? `<div class="grid2"><label class="campo">Cantidad aplicada<input data-k="dosis" inputmode="decimal" value="${h(x.dosis !== undefined && x.dosis !== null ? x.dosis : "")}" placeholder="Ej. 3"></label>
        <label class="campo">Unidad<select data-k="unidad">${["sacos de 50 kg", "kg"].map((u) => `<option ${(x.unidad || "sacos de 50 kg") === u ? "selected" : ""}>${u}</option>`).join("")}</select></label></div>
        ${propioSel() ? `<label class="campo">Costo total $<input data-k="costo" inputmode="decimal" value="${h(x.costo)}" placeholder="0,00"></label>` : ""}` : `<div class="grid2"><label class="campo">Dosis<input data-k="dosis" inputmode="decimal" value="${h(x.dosis !== undefined && x.dosis !== null ? Math.round(x.dosis * 100) / 100 : "")}"></label>
        <label class="campo">Unidad<input data-k="unidad" list="unidades" value="${h(x.unidad || (p ? (p.modo_aplicacion === "suelo_ha" ? "g/planta" : (p.unidad || "cc") + "/" + st.tipoEq) : ""))}" placeholder="g/${st.tipoEq}"></label></div>
        ${op2Ag() ? `<details class="op2-para" data-tc ${x.ver ? "open" : ""}><summary>Total y costo (se calculan solos)</summary>` : ""}<div class="grid2"><label class="campo">Total usado<span class="unido"><input data-k="total" inputmode="decimal" value="${h(x.total !== undefined && x.total !== null ? Math.round(x.total) : "")}"><span>${p ? (p.modo_aplicacion === "tanque" ? h(p.unidad || "cc") : "g") : h((envaseDe(x) || {}).unidad || "")}</span></span></label>
        ${propioSel() ? `<label class="campo">Costo $<input data-k="costo" inputmode="decimal" value="${h(x.costo)}" placeholder="0,00"></label>` : ""}</div>
        <span class="mini" data-env>${h(textoEnvases(x))}</span>${op2Ag() ? "</details>" : ""}`}
        ${p && L.carenciaDe(p, ((lotes.find((l) => l.id === loteSel) || {}).cultivo_id) || ui.cultivo) && L.carenciaDe(p, ((lotes.find((l) => l.id === loteSel) || {}).cultivo_id) || ui.cultivo).dias && !esNutri(p) ? `<span class="mini">Carencia: ${h(L.carenciaDe(p, ((lotes.find((l) => l.id === loteSel) || {}).cultivo_id) || ui.cultivo).dias)} días${L.carenciaDe(p, ((lotes.find((l) => l.id === loteSel) || {}).cultivo_id) || ui.cultivo).estimada ? " (estimada por ingrediente activo: confirma en la etiqueta)" : ""}</span>` : p && !esNutri(p) && L.notaHerbicida(p, ((lotes.find((l) => l.id === loteSel) || {}).cultivo_id) || ui.cultivo) ? `<span class="mini">${h(L.notaHerbicida(p, ((lotes.find((l) => l.id === loteSel) || {}).cultivo_id) || ui.cultivo))}</span>` : ""}
      </div>`;
    }
    // datos que se piden cuando el producto no está en la base
    function bloqueNuevo(x) {
      const fert = esSacos(st.actividad), nuevo = esNuevo(x, fert), falta = !fert && sinEnvase(x);
      if (!nuevo && !falta) return "";
      return `<div class="aviso azul" style="display:block">${nuevo ? "Producto nuevo: completa sus datos." : "Para calcular fundas, completa la presentación."}</div>
        ${nuevo ? `<label class="campo">Ingrediente activo<input data-k="ia" autocomplete="off" value="${h(x.ia || "")}" placeholder="${fert ? "Ej. Nitrógeno 46 % o 15-15-15" : "Ej. Nicosulfuron"}"></label>` : ""}
        ${fert ? (propioSel() ? `<label class="campo">Precio por saco $<input data-k="presPrecio" inputmode="decimal" value="${h(x.presPrecio || "")}"></label>` : "")
        : `<div class="grid2" style="grid-template-columns:repeat(${propioSel() ? 3 : 2},minmax(0,1fr))"><label class="campo">Contenido<input data-k="presCant" inputmode="decimal" value="${h(x.presCant || "")}" placeholder="Ej. 500"></label>
          <label class="campo">Medida<select data-k="presUni">${["g", "kg", "cc", "L"].map((u) => `<option ${(x.presUni || "g") === u ? "selected" : ""}>${u}</option>`).join("")}</select></label>
          ${propioSel() ? `<label class="campo">Precio $<input data-k="presPrecio" inputmode="decimal" value="${h(x.presPrecio || "")}" placeholder="0,00"></label>` : ""}</div>`}`;
    }
    let primera = true;
    const pasos = op2Ag() && !ed; let paso = 1;
    function irPaso(n, subir, atras) {
      const ant = paso, h0 = pasosRuta[claveRuta(rutaDe(location.hash))];
      paso = Math.min(3, Math.max(1, n));
      if (subir && !atras && paso > ant) guardarPaso(() => irPaso(ant, true, true)); else if (subir && !atras && paso < ant && h0) h0.pop();
      $$("#fr [data-paso]").forEach((e) => { e.hidden = pasos && Number(e.dataset.paso) !== paso; });
      $$("[data-ir]").forEach((b) => { const k = Number(b.dataset.ir); b.classList.toggle("hecho", k <= paso); b.classList.toggle("act", k === paso); });
      const at = $("#pAtras"), sg = $("#pSig"), gd = $("#fr button[type=submit]");
      if (at) { at.hidden = paso === 1; sg.hidden = paso === 3; gd.hidden = paso !== 3; }
      if (subir) window.scrollTo(0, 0);
    }
    function pintarForm() {
      const y0 = window.scrollY, lab = esLabor(st.actividad) || esMaq(st.actividad), propio = propioSel();
      const acts = propio ? ACTIVIDADES : ACTIVIDADES.filter((a) => !esMaq(a));
      pintar(`${barra(ed ? "Editar registro" : op2Ag() ? "Anotar" : "Nuevo registro", "Actividades y costos de la finca", volver)}
        <form class="cont" id="fr" novalidate>
          ${pasos ? `<div class="ag-pasos">${["¿Qué hiciste?", lab ? "Detalle" : "¿Qué usaste?", "Guardar"].map((t, i) => `<button type="button" data-ir="${i + 1}"><i></i>${t}</button>`).join("")}</div>` : ""}
          <datalist id="lista-productos">${(I.c.productos || []).slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map((p) => `<option value="${h(p.nombre)}">`).join("")}</datalist>
          <datalist id="unidades"><option value="cc/bomba"><option value="g/bomba"><option value="cc/tanque"><option value="g/tanque"><option value="g/planta"><option value="kg/ha"><option value="L/ha"></datalist>
          <datalist id="labores">${LABORES.map((x) => `<option value="${h(x)}">`).join("")}</datalist>
          <div class="grid2" data-paso="1"><label class="campo">Lote<select name="lote" required><option value="">Elige…</option>${lotes.map((l) => `<option value="${h(l.id)}" ${l.id === loteSel ? "selected" : ""}>${h(l.nombre)}</option>`).join("")}</select></label>
          <label class="campo">Fecha<input name="fecha" type="date" value="${hoy()}" max="${hoy()}" required></label></div>
          <div class="campo" data-paso="1">${pasos ? "Toca lo que hiciste" : "Actividad"}${op2Ag() ? `<div class="ag-acts" role="group" aria-label="Actividad">${ACT_AG.filter(([a]) => acts.includes(a) || a === st.actividad).map(([a, t]) => `<button type="button" class="chip ag-tile ${st.actividad === a ? "sel" : ""}" data-act="${h(a)}" aria-pressed="${st.actividad === a}">${Iconos.actividad(a)}${h(t)}</button>`).join("")}${ed ? "" : `<a class="ag-tile" href="#/cosecha${loteSel ? "?lote=" + encodeURIComponent(loteSel) : ""}">${Iconos.cosecha}Cosecha y venta</a>`}</div>` : `<div class="chips" role="group" aria-label="Actividad">${acts.concat(acts.includes(st.actividad) ? [] : [st.actividad]).map((a) => `<button type="button" class="chip ${st.actividad === a ? "sel" : ""}" data-act="${h(a)}" aria-pressed="${st.actividad === a}">${h(a)}</button>`).join("")}</div>`}</div>
          <label class="campo" data-paso="3">Objetivo de la ${lab ? "labor" : "aplicación"}<input name="objetivo" list="objetivos" autocomplete="off" value="${h(st.objetivo || "")}" placeholder="${lab ? "Ej. Sanidad del cultivo" : L.grupoActividad(st.actividad) === "fertilizacion" ? "Ej. Floración" : "Ej. Control de avispas"}"><small>Opcional. Escribe para qué la hiciste.</small></label>
          <datalist id="objetivos">${objetivosPara(st.actividad, loteSel).map((x) => `<option value="${h(x)}">`).join("")}</datalist>
          <div data-paso="2" style="display:contents"></div><div class="ag-paso2" data-paso="2">
          ${esMaq(st.actividad) ? `<label class="campo">¿Qué máquina o equipo?<input name="equipo" autocomplete="off" placeholder="Ej. Motoguadaña, bomba de mochila, motofumigadora" value="${h(st.equipo || "")}"></label>
          <div class="campo">Tipo de gasto<div class="chips">${["Compra", "Mantenimiento", "Reparación", "Combustible", "Repuestos"].map((t) => `<button type="button" class="chip ${(st.tipoGasto || "Mantenimiento") === t ? "sel" : ""}" data-tg="${t}">${t}</button>`).join("")}</div></div>
          <label class="campo">Costo total $<input name="costoMaq" inputmode="decimal" value="${h(st.costoMaq || "")}" placeholder="0,00"><small>Si el taller te cobró todo en un solo pago, ponlo aquí.</small></label>` : lab ? `<label class="campo">¿Qué labor hiciste?<input name="labor" list="labores" autocomplete="off" placeholder="Ej. Poda, deshierbe, cosecha" value="${h(st.labor || "")}"></label>` : `
          ${esSacos(st.actividad) ? "" : `<div class="campo">¿Con qué aplicaste?<div class="seg" role="group" aria-label="Equipo">${[["tanque", "Tanque de " + L.fmt(TANQUE()) + " L"], ["bomba", "Bomba de " + L.fmt(BOMBA()) + " L"]].map(([k, t]) => `<button type="button" data-eq="${k}" class="${st.tipoEq === k ? "sel" : ""}" aria-pressed="${st.tipoEq === k}">${t}</button>`).join("")}</div></div>
          <label class="campo">${st.tipoEq === "bomba" ? "¿Cuántas bombas" : "¿Cuántos tanques"} aplicaste?<span class="unido"><input name="cargas" inputmode="decimal" value="${h(st.cargas || "")}" placeholder="Ej. 3"><span>${st.tipoEq}s</span></span><small>Con esto y la dosis se calculan el total usado y las fundas o envases.</small></label>`}
          <div class="etq">Productos aplicados</div>
          <div class="lista" id="lineas">${st.lineas.map(linea).join("")}</div>
          <button type="button" class="btn sec chico" id="masLinea">+ Agregar otro producto de la mezcla</button>`}
          </div>
          ${propio ? `<div class="card" data-paso="3" style="gap:10px">
            <div class="fila"><b style="font-size:14px">Mano de obra</b><span class="mini">${lab && !esMaq(st.actividad) ? "" : "Opcional"}</span></div>
            ${esMaq(st.actividad) ? `<div class="campo">¿Pagaste mano de obra aparte?<div class="seg" role="group" aria-label="Mano de obra aparte">${[["", "No"], ["si", "Sí"]].map(([k, t]) => `<button type="button" data-momaq="${k}" class="${(st.moMaq ? "si" : "") === k ? "sel" : ""}" aria-pressed="${(st.moMaq ? "si" : "") === k}">${t}</button>`).join("")}</div></div>` : ""}
            <div id="moCampos" style="display:${esMaq(st.actividad) && !st.moMaq ? "none" : "flex"};flex-direction:column;gap:10px">
            <label class="campo">${lab ? "¿Quién trabajó?" : "¿Quién aplicó?"}<input name="aplicador" value="${h(st.aplicador !== undefined ? st.aplicador : S.get("ultimo_aplicador", ""))}" placeholder="Nombre o nombres"></label>
            <div class="grid2" style="grid-template-columns:repeat(3,minmax(0,1fr))">
              <label class="campo">Personas<input name="personas" inputmode="numeric" value="${h(st.personas || "")}" placeholder="Ej. 2"></label>
              <label class="campo">Pago diario<span class="unido"><span>$</span><input name="pago" inputmode="decimal" value="${h(st.pago !== undefined ? st.pago : S.get("ultimo_pago", ""))}" placeholder="15"></span></label>
              <label class="campo">Días<input name="diasT" inputmode="decimal" value="${h(st.diasT || "1")}"></label>
            </div>
            <div class="fila" style="font-size:14px"><span>Costo de mano de obra</span><b id="costoMO">—</b></div>
            <small class="mini">Pago diario por persona. Si trabajaron medio día, pon 0,5 en días.</small>
            </div>
          </div>
          <div class="campo" data-paso="3">${lab ? "Clima" : "Clima al aplicar"}<div class="grid2" style="grid-template-columns:repeat(4,minmax(0,1fr))">${CLIMAS.map((c) => `<button type="button" class="chip ${st.clima === c ? "sel" : ""}" data-clima="${c}" aria-pressed="${st.clima === c}" style="padding:8px 2px;font-size:13px">${c}</button>`).join("")}</div></div>` : ""}
          <label class="campo" data-paso="3">Observaciones<textarea name="obs" placeholder="Ej.: se vio menos daño en flores"></textarea></label>
          <div class="card" data-paso="3"><label class="fila" style="font-weight:600;font-size:14px">Recordarme la próxima ${lab ? "labor" : "aplicación"}<input type="checkbox" name="rec" checked style="width:24px;height:24px;accent-color:var(--verde)"></label>
            <label class="campo">En cuántos días<span class="unido"><input name="dias" inputmode="numeric" value="${h(S.get("ultimos_dias", 7))}"><span>días</span></span></label>
            <label class="campo">Avisarme en el teléfono<select name="antes">${ANTES.map(([v, t]) => `<option value="${v}" ${(ed ? avisoDe(ed.id) : String(S.get("ultimo_antes", "1"))) === v ? "selected" : ""}>${t}</option>`).join("")}</select><small>Te llega una notificación cuando abras la app ese día. Permite las notificaciones cuando el teléfono te lo pida.</small></label></div>
          <p class="mini" id="err" role="alert" style="color:var(--rojo);margin:0"></p>
          ${pasos ? `<div class="ag-botones"><button type="button" class="btn sec" id="pAtras">Atrás</button><button type="button" class="btn" id="pSig">Siguiente</button></div>` : ""}
          <button class="btn" type="submit">${ed ? "Guardar cambios" : "Guardar registro"}</button>
        </form>`, op2Ag() ? "anotar" : "lotes");
      if (!primera) window.scrollTo(0, y0); primera = false; // al agregar o quitar productos la pantalla no salta
      conectarForm();
      if (pasos) {
        $$("[data-ir]").forEach((b) => b.addEventListener("click", () => irPaso(Number(b.dataset.ir), true)));
        $("#pAtras").addEventListener("click", () => irPaso(paso - 1, true));
        $("#pSig").addEventListener("click", () => { if (!$("#fr").lote.value) { $("#err").textContent = "Elige el lote."; return; } $("#err").textContent = ""; irPaso(paso + 1, true); });
        irPaso(paso);
      }
    }
    function leerLineas() {
      $$("#lineas [data-l]").forEach((card) => { const i = Number(card.dataset.l); $$("[data-k]", card).forEach((el) => { st.lineas[i][el.dataset.k] = el.value; }); });
    }
    function conectarForm() {
      const f = $("#fr");
      $$("[data-tg]").forEach((b) => b.addEventListener("click", () => { st.tipoGasto = b.dataset.tg; $$("[data-tg]").forEach((x) => x.classList.toggle("sel", x === b)); }));
      $$("#lineas [data-l]").forEach((card) => { const inp = $('[data-k="producto_nombre"]', card), i = Number(card.dataset.l);
        sugerirProducto(inp, esSacos(st.actividad), (nom, nuevo) => { st.lineas[i].nuevaMarca = nuevo; }); });
      $$("[data-act]").forEach((b) => b.addEventListener("click", () => {
        leerLineas(); const forma = (a) => (esMaq(a) ? "m" : esLabor(a) ? "l" : esSacos(a) ? "s" : "p"), antes = forma(st.actividad); st.actividad = b.dataset.act;
        if (antes !== forma(st.actividad)) { guardarCampos(); pintarForm(); restaurarCampos(); return; }
        $$("[data-act]").forEach((x) => { x.classList.toggle("sel", x === b); x.setAttribute("aria-pressed", x === b); });
        refrescarObjetivos();
      }));
      function refrescarObjetivos() {
        $("#objetivos").innerHTML = objetivosPara(st.actividad, f.lote.value).map((x) => `<option value="${h(x)}">`).join("");
        f.objetivo.placeholder = L.grupoActividad(st.actividad) === "fertilizacion" ? "Ej. Floración" : esLabor(st.actividad) ? "Ej. Sanidad del cultivo" : "Ej. Control de avispas";
      }
      // al cambiar de lote: si pasa de un lote propio a uno de agricultor (o al revés) cambian los campos
      f.lote.addEventListener("change", () => { const antes = propioSel(); loteSel = f.lote.value;
        if (propioSel() !== antes) { leerLineas(); guardarCampos(); if (!propioSel() && esMaq(st.actividad)) st.actividad = "Fumigación planta"; pintarForm(); restaurarCampos(); return; }
        refrescarObjetivos(); });
      const pintarMO = () => { if (!f.personas) return; const c = L.costoManoObra(f.personas.value, f.pago.value, f.diasT.value); $("#costoMO").textContent = c !== null ? dinero(c) : "—"; };
      $$("[data-momaq]").forEach((b) => b.addEventListener("click", () => { st.moMaq = !!b.dataset.momaq; $("#moCampos").style.display = st.moMaq ? "flex" : "none";
        $$("[data-momaq]").forEach((x) => { x.classList.toggle("sel", x === b); x.setAttribute("aria-pressed", x === b); }); }));
      if (f.personas) ["personas", "pago", "diasT"].forEach((k) => f[k].addEventListener("input", pintarMO)); pintarMO();
      $$("[data-clima]").forEach((b) => b.addEventListener("click", () => { st.clima = b.dataset.clima; $$("[data-clima]").forEach((x) => x.classList.toggle("sel", x === b)); }));
      // total, fundas y costo se recalculan sin importar en qué orden se llene el formulario
      function recalcular(card) {
        const x = st.lineas[Number(card.dataset.l)];
        if (!esSacos(st.actividad)) {
          const uso = L.usoPorCargas(x.dosis, x.unidad, st.cargas);
          if (uso !== null) { x.total = uso; $('[data-k="total"]', card).value = uso; }
          $("[data-env]", card).textContent = textoEnvases(x);
          if (!x.manual) { x.costo = costoAuto(x); const c = $('[data-k="costo"]', card); if (c) c.value = x.costo; }
        }
      }
      if (f.cargas) f.cargas.addEventListener("input", () => {
        leerLineas(); st.cargas = f.cargas.value;
        if (ed && numTxt(st.cargas) > 0) st.lineas.forEach((x) => { x.manual = false; });
        $$("#lineas [data-l]").forEach(recalcular);
      });
      $$("[data-eq]").forEach((b) => b.addEventListener("click", () => {
        leerLineas(); guardarCampos(); const antes = st.tipoEq; st.tipoEq = b.dataset.eq; if (antes === st.tipoEq) return;
        st.lineas.forEach((x) => { x.unidad = String(x.unidad || "").replace("/" + antes, "/" + st.tipoEq);
          if (x.auto && x.dosis) x.dosis = Math.round(numTxt(x.dosis) * (st.tipoEq === "tanque" ? TANQUE() / BOMBA() : BOMBA() / TANQUE()) * 100) / 100;
          const uso = L.usoPorCargas(x.dosis, x.unidad, st.cargas); if (uso !== null) { x.total = uso; if (!x.manual) x.costo = costoAuto(x); } });
        pintarForm(); restaurarCampos();
      }));
      if ($("#masLinea")) $("#masLinea").addEventListener("click", () => { leerLineas(); st.lineas.push({ costo: "", manual: false }); guardarCampos(); pintarForm(); restaurarCampos(); });
      $$("[data-quitar]").forEach((b) => b.addEventListener("click", () => { leerLineas(); st.lineas.splice(Number(b.dataset.quitar), 1); guardarCampos(); pintarForm(); restaurarCampos(); }));
      $$("#lineas [data-l]").forEach((card) => {
        const i = Number(card.dataset.l);
        $('[data-k="producto_nombre"]', card).addEventListener("change", (e) => { leerLineas(); const x = st.lineas[i], p = porNombre(e.target.value); x.producto_id = p ? p.id : null; x.manual = false;
          if (p && !x.dosis && !esSacos(st.actividad)) { const d = L.dosisDe(p); x.dosis = d.modo === "tanque" && d.min !== null ? d.min * (st.tipoEq === "bomba" ? BOMBA() / TANQUE() : 1) : d.min; x.auto = d.modo === "tanque" && d.min !== null; x.unidad = d.modo === "tanque" ? p.unidad + "/" + st.tipoEq : d.modo === "sitio" ? "g/planta" : "kg/ha"; }
          if (!p && !x.unidad && !esSacos(st.actividad)) x.unidad = ((envaseDe(x) || {}).unidad || "g") + "/" + st.tipoEq;
          const uso = esSacos(st.actividad) ? null : L.usoPorCargas(x.dosis, x.unidad, st.cargas); if (uso !== null) x.total = uso;
          x.costo = esSacos(st.actividad) ? "" : costoAuto(x); guardarCampos(); pintarForm(); restaurarCampos(); });
        ["dosis", "unidad", "presCant", "presUni", "presPrecio"].forEach((k) => { const el = $(`[data-k="${k}"]`, card); if (el) el.addEventListener("input", () => { const x = st.lineas[i]; leerLineas(); if (k === "dosis") x.auto = false; if (k === "presUni") { const u = x.presUni === "g" || x.presUni === "kg" ? "g" : "cc"; x.unidad = String(x.unidad || "").replace(/^(g|cc)\//, u + "/"); $('[data-k="unidad"]', card).value = x.unidad; } recalcular(card); }); });
        const tc = $("[data-tc]", card); if (tc) tc.addEventListener("toggle", () => { st.lineas[i].ver = tc.open; });
        const inTot = $('[data-k="total"]', card); if (inTot) inTot.addEventListener("input", () => { const x = st.lineas[i]; x.total = inTot.value; $("[data-env]", card).textContent = textoEnvases(x); if (!x.manual) { x.costo = costoAuto(x); const c = $('[data-k="costo"]', card); if (c) c.value = x.costo; } });
        const inC = $('[data-k="costo"]', card); if (inC) inC.addEventListener("input", () => { st.lineas[i].manual = true; });
      });
      f.addEventListener("submit", (e) => {
        e.preventDefault(); leerLineas();
        if (pasos && paso < 3) { $("#pSig").click(); return; }
        const err = $("#err");
        if (!f.lote.value) { err.textContent = "Elige el lote."; return; }
        st.lineas.forEach((x) => { const p = porNombre(x.producto_nombre); x.producto_id = p ? p.id : null; });
        const maq = esMaq(st.actividad), lab = esLabor(st.actividad) || maq;
        const lineas = lab ? [] : st.lineas.filter((x) => String(x.producto_nombre || "").trim());
        if (maq && !f.equipo.value.trim()) { err.textContent = "Escribe qué máquina o equipo."; return; }
        if (!maq && lab && !f.labor.value.trim()) { err.textContent = "Escribe qué labor hiciste."; return; }
        // productos que no están en la base: se piden sus datos y quedan como otras marcas para todos los usuarios
        const fert = esSacos(st.actividad);
        for (const x of lineas) {
          const nom = String(x.producto_nombre || "").trim(), nuevo = esNuevo(x, fert), falta = !fert && sinEnvase(x);
          if (nuevo && !String(x.ia || "").trim()) { err.textContent = `Escribe el ingrediente activo de «${nom}».`; return; }
          if (nuevo && !fert && (!numTxt(x.presCant) || (propioSel() && !numTxt(x.presPrecio)))) { err.textContent = `Completa la presentación${propioSel() ? " y el precio" : ""} de «${nom}».`; return; }
          if (nuevo && fert && propioSel() && !numTxt(x.presPrecio)) { err.textContent = `Escribe el precio por saco de «${nom}».`; return; }
          if ((nuevo || (falta && numTxt(x.presCant))) && D.reportarProducto) {
            const d = { nombre: nom }; if (String(x.ia || "").trim()) d.ingrediente_activo = x.ia.trim();
            if (fert) { const m = String(x.ia).match(/(\d+)\s*-\s*(\d+)\s*-\s*(\d+)/); Object.assign(d, { tipo: "fertilizante", precio_saco: numTxt(x.presPrecio) || null }, m ? { n: Number(m[1]), p2o5: Number(m[2]), k2o: Number(m[3]) } : {}); }
            else { const e = envaseDe(x); if (e) Object.assign(d, { contenido: e.contenido, contenido_unidad: e.unidad, pvp: e.pvp || null }); }
            try { D.reportarProducto(d); } catch (er) {}
          }
          if (fert && !String(x.costo || "").trim() && numTxt(x.presPrecio) && numTxt(x.dosis)) x.costo = (Math.round((x.unidad === "kg" ? numTxt(x.dosis) / 50 : numTxt(x.dosis)) * numTxt(x.presPrecio) * 100) / 100).toFixed(2);
        }
        // fertilización al suelo: costo por sacos si no se escribió
        if (esSacos(st.actividad)) lineas.forEach((x) => { if (String(x.costo || "").trim()) return; const p = porNombre(x.producto_nombre), c = Number(String(x.dosis || "").replace(",", "."));
          if (p && p.pvp && c > 0) x.costo = (Math.round((/kg/.test(x.unidad || "") && !/sacos/.test(x.unidad || "") ? c / 50 : c) * Number(p.pvp) * 100) / 100).toFixed(2); });
        if (!lab && !lineas.length && st.actividad !== "Otra") { err.textContent = "Escribe al menos un producto."; return; }
        const conMO = !!f.personas && !(maq && !st.moMaq), mo = conMO ? L.costoManoObra(f.personas.value, f.pago.value, f.diasT.value) : null;
        if (conMO && f.personas.value.trim() && mo === null) { err.textContent = "Para la mano de obra llena personas, pago diario y días con números."; return; }
        const n = (v) => (v === "" || v === undefined || v === null ? null : Number(String(v).replace(",", ".")));
        const dias = f.rec.checked ? parseInt(f.dias.value, 10) : null;
        if (conMO) { S.set("ultimo_aplicador", f.aplicador.value); if (f.pago.value.trim()) S.set("ultimo_pago", f.pago.value.trim()); } if (dias) S.set("ultimos_dias", dias);
        const base = { lote_id: f.lote.value, fecha: f.fecha.value || hoy(), actividad: st.actividad, objetivo: f.objetivo.value.trim() || null, aplicador: conMO ? f.aplicador.value.trim() || null : null, clima: f.personas ? st.clima : null, observaciones: f.obs.value.trim() || null };
        if (f.cargas) { const nc = numTxt(f.cargas.value) || null; base.cargas = nc; base.equipo_carga = nc ? st.tipoEq : null; S.set("ultimo_equipo_carga", st.tipoEq); }
        else { base.cargas = null; base.equipo_carga = null; }
        const manoObra = !conMO ? { personas: null, pago_diario: null, dias_trabajo: null, costo_mano_obra: null } : mo !== null ? { personas: n(f.personas.value), pago_diario: n(f.pago.value), dias_trabajo: n(f.diasT.value) || 1, costo_mano_obra: mo } : {};
        if (maq) { base.objetivo = st.tipoGasto || "Mantenimiento"; }
        const lista = (lineas.length ? lineas : [maq ? { producto_nombre: f.equipo.value.trim(), costo: f.costoMaq.value } : lab ? { producto_nombre: f.labor.value.trim() } : {}]).map((x, i) => {
          const p = lab ? null : P(x.producto_id);
          return Object.assign({}, base, { producto_id: p ? Number(p.id) : null, producto_nombre: p ? p.nombre : (String(x.producto_nombre || "").trim() || null), dosis: n(x.dosis), unidad: x.unidad || null, costo: n(x.costo),
            carencia_hasta: p && (L.carenciaDe(p, ((lotes.find((l) => l.id === f.lote.value) || {}).cultivo_id) || ui.cultivo) || {}).dias ? L.sumarDias(base.fecha, L.carenciaDe(p, ((lotes.find((l) => l.id === f.lote.value) || {}).cultivo_id) || ui.cultivo).dias) : null, proxima_fecha: i === 0 && dias ? L.sumarDias(base.fecha, dias) : null }, i === 0 ? manoObra : {});
        });
        const grupo = (ed && ed.grupo) || nuevoId();
        lista.forEach((r) => { r.grupo = grupo; });
        if (!ed) lista[0].id = nuevoId();
        const idProx = ed ? ed.id : lista[0].id; guardarAviso(idProx, dias ? f.antes.value : ""); if (dias) { S.set("ultimo_antes", f.antes.value); if (f.antes.value !== "") pedirPermisoAvisos(); }
        if (lista.some((x) => x.carencia_hasta)) pedirPermisoAvisos();
        if (ed) {
          // se reutilizan los registros de la actividad; los que sobran se eliminan
          const orden = [ed].concat(eds.filter((r) => r !== ed));
          const nuevos = lista.map((r, i) => { const o = orden[i]; const x = Object.assign({}, r, o ? { id: o.id, creado: o.creado } : {}, { borrado: false });
            ["personas", "pago_diario", "dias_trabajo", "costo_mano_obra", "proxima_fecha", "carencia_hasta", "cargas", "equipo_carga"].forEach((k) => { if (!(k in x)) x[k] = null; }); return x; });
          D.guardarRegistros(nuevos);
          orden.slice(lista.length).forEach((r) => D.borrarRegistro(r.id));
          toast(navigator.onLine === false ? "Cambios guardados. Se enviarán cuando tengas señal." : "Cambios guardados");
          location.hash = "#/lote/" + base.lote_id; return;
        }
        D.guardarRegistros(lista);
        toast(navigator.onLine === false ? "Guardado. Se enviará cuando tengas señal." : "Registro guardado");
        location.hash = "#/lote/" + base.lote_id;
      });
    }
    let campos = {};
    function guardarCampos() {
      const f = $("#fr"); if (!f) return;
      if (f.cargas) st.cargas = f.cargas.value; if (f.labor) st.labor = f.labor.value; if (f.equipo) { st.equipo = f.equipo.value; st.costoMaq = f.costoMaq.value; }
      st.objetivo = f.objetivo.value; if (f.personas) { st.aplicador = f.aplicador.value; st.personas = f.personas.value; st.pago = f.pago.value; st.diasT = f.diasT.value; }
      campos = { lote: f.lote.value, fecha: f.fecha.value, obs: f.obs.value, rec: f.rec.checked, dias: f.dias.value, antes: f.antes.value };
    }
    function restaurarCampos() { const f = $("#fr"); if (!f || !campos.fecha) return; f.lote.value = campos.lote; f.fecha.value = campos.fecha; f.obs.value = campos.obs; f.rec.checked = campos.rec; f.dias.value = campos.dias; if (campos.antes !== undefined) f.antes.value = campos.antes; }
    if (ed) campos = { lote: ed.lote_id, fecha: ed.fecha, obs: ed.observaciones || "", rec: !!ed.proxima_fecha, dias: ed.proxima_fecha ? String(L.diasEntre(ed.fecha, ed.proxima_fecha)) : String(S.get("ultimos_dias", 7)) };
    pintarForm(); restaurarCampos();
  }

  // ------------------------------------------------------------ PERFIL
  // tipo de cuenta: pasar a técnico agrícola necesita aprobación del administrador; volver a agricultor es inmediato
  function cardTipoCuenta(p) {
    const fecha = p.rol_solicitado_fecha ? new Date(p.rol_solicitado_fecha).toLocaleDateString("es-EC", { dateStyle: "medium" }) : "";
    let cuerpo;
    if (p.rol === "tecnico") cuerpo = `<p class="mini" style="margin:0">Ves la información técnica: grupos químicos funcionales y otras opciones de productos.</p>
      <button class="btn sec chico" data-rol="agricultor">Cambiar a agricultor</button>`;
    else if (p.rol_solicitado === "tecnico") cuerpo = `<div class="aviso azul" style="padding:8px 10px">${ic.alerta}<div>Pediste cambiar a <b>Técnico agrícola</b>${fecha ? " el " + h(fecha) : ""}${p.institucion ? " (" + h(p.institucion) + ")" : ""}. El administrador lo aprueba en un plazo de 24 horas; mientras tanto tienes acceso como agricultor.</div></div>
      <button class="btn sec chico" data-rol="cancelar">Cancelar solicitud</button>`;
    else cuerpo = `<p class="mini" style="margin:0">Si eres técnico agrícola puedes pedir el cambio. El administrador lo revisa y lo aprueba en un plazo de 24 horas.</p>
      <button class="btn sec chico" data-rol="tecnico">${D.sesion.perfil.cambio_rol_libre ? "Cambiar a técnico agrícola" : "Solicitar cambio a técnico agrícola"}</button>`;
    return `<section class="card"><div class="fila"><span class="mini">Tipo de cuenta</span><b>${p.rol === "tecnico" ? "Técnico agrícola" : "Agricultor"}</b></div>${cuerpo}</section>`;
  }
  const perfAb = new Set(["datos"]);
  function vPerfil() {
    const p = D.sesion.perfil, cat = D.catalogo || {}, ub = {};
    const sec = (k, ico, tit, res, cuerpo) => `<details class="perf-sec" data-k="${k}" ${perfAb.has(k) ? "open" : ""}><summary><span class="perf-ic">${ico}</span><span class="perf-t"><b>${tit}</b><small>${h(res)}</small></span><span class="perf-fl">${ic.flecha}</span></summary><div class="perf-body">${cuerpo}</div></details>`;
    const sync = D.ultimaSync ? new Date(D.ultimaSync).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" }) : "—", pend = D.hayPendientes();
    const rolTxt = p.rol === "tecnico" ? "Técnico agrícola" : "Agricultor";
    pintar(`${barra("Mi cuenta", rolTxt, "#/")}
      <main class="cont perf">
        <section class="card perf-res"><div class="perf-id"><span class="perf-av">${h((p.nombres || "?").trim().charAt(0).toUpperCase())}</span><div><b>${h(p.nombres)}</b><small>${h(rolTxt)} · Cédula ${h(p.cedula)}</small></div></div>
          <div class="perf-sync"><span class="mini">Última sincronización: <b>${h(sync)}</b>${pend ? ` · <b style="color:var(--ambar,#b7791f)">${pend} sin enviar</b>` : ""}</span><button class="btn sec chico" id="sync" type="button">Sincronizar</button></div></section>
        ${sec("datos", ic.persona, "Mis datos", esTecnico() ? "Nombre, celular y provincia" : "Nombre, celular, cultivo y hectáreas", `<form id="fp">
          <label class="campo">Nombres<input name="nombres" value="${h(p.nombres)}"></label>
          <div class="grid2"><label class="campo">Edad<input name="edad" inputmode="numeric" maxlength="3" value="${h(p.edad || "")}" placeholder="Años"></label>
          <label class="campo">Celular<input name="telefono" type="tel" value="${h(p.telefono || "")}"></label></div>
          <div class="grid2"><label class="campo">Provincia<select name="provincia"><option value="">—</option>${PROVINCIAS.map((x) => `<option ${x === p.provincia ? "selected" : ""}>${h(x)}</option>`).join("")}</select></label>
          <label class="campo" ${esTecnico() ? "hidden" : ""}>Sector del cultivo<input name="sector" value="${h(p.sector || "")}"></label></div>
          ${esTecnico() ? `<label class="campo">Empresa o institución<input name="institucion" maxlength="150" value="${h(p.institucion || "")}" placeholder="Ej. MAG, GAD, empresa, almacén" autocomplete="off"><small>Aparece en tus recetas en PDF. Puedes cambiarla cuando quieras.</small></label>` : ""}
          <div class="grid2" ${esTecnico() ? "hidden" : ""}><label class="campo">Cultivo principal<input name="cultivo_texto" maxlength="80" value="${h(p.cultivo_texto || (cultivo(p.cultivo_id) || {}).nombre || "")}" autocomplete="off"></label>
          <label class="campo">Hectáreas<input name="hectareas" inputmode="decimal" value="${h(p.hectareas === null || p.hectareas === undefined ? "" : p.hectareas)}"></label></div>
          <label style="display:${esTecnico() ? "none" : "flex"};gap:10px;align-items:flex-start;font-size:13px;color:var(--suave)"><input type="checkbox" name="acepta" ${p.acepta_seguimiento !== false ? "checked" : ""} style="width:22px;height:22px;margin:0;accent-color:var(--verde)"> Compartir la ubicación de mi lote y mis actividades para que mi asesor haga seguimiento del lote.</label>
          <button class="btn" type="submit">Guardar cambios</button></form>`)}
        ${sec("finca", IC.finca || ic.lotes, "Mi finca", "Ubicación de la finca", bloqueUbicacion(p))}
        ${sec("cuenta", ic.escudo, "Cuenta y seguridad", (p.tiene_clave ? "Clave creada" : "Sin clave") + " · " + rolTxt, `${cardTipoCuenta(p)}
          <section class="card"><div class="fila"><span class="mini">Clave de ingreso</span><b>${p.tiene_clave ? "Creada" : "Sin clave"}</b></div>
          <p class="mini" style="margin:0">${p.tiene_clave ? "Ingresas con tu cédula y tu clave." : "Hoy ingresas con tu celular. Crea una clave para proteger tu cuenta."}</p>
          <a class="btn sec chico" href="#/clave">${p.tiene_clave ? "Cambiar mi clave" : "Crear mi clave"}</a></section>
          ${p.rol === "tecnico" || p.rol_solicitado === "tecnico" ? bloqueLogo(D.logo ? D.logo() : null) : ""}`)}
        ${sec("info", ic.hoja, "Información y app", "Versión " + (cat.version || "—"), `<section class="card"><div class="fila"><span class="mini">Información técnica</span><b>Versión ${h(cat.version || "—")}</b></div>
          <div class="fila"><span class="mini">Pendientes de enviar</span><b>${pend}</b></div></section>
          ${D.modoDemo ? `<a class="btn azul" href="admin.html">Abrir panel del administrador (demo)</a>` : ""}${cardInstalar(true)}`)}
        ${sec("ayuda", IC.anotar || ic.editar, "Sugerencias y errores", "Cuéntanos qué mejorar o qué falló", `<form id="fsug">
          <div class="perf-tipo" role="group" aria-label="Tipo de mensaje"><button type="button" data-st="sugerencia" class="sel" aria-pressed="true">Sugerencia</button><button type="button" data-st="error" aria-pressed="false">Reportar un error</button></div>
          <label class="campo"><span id="sugEt">¿Qué te gustaría que mejoremos?</span><textarea name="mensaje" rows="4" maxlength="1000" placeholder="Escribe aquí con tus palabras…" required></textarea></label>
          <span class="mini">Se envía junto con la versión de la app y tu teléfono. Gracias por ayudarnos a mejorar.</span>
          <button class="btn" type="submit">Enviar</button></form>`)}
        <button class="btn peligro" id="salir">Cerrar sesión</button>
        <p class="mini" style="text-align:center">${h(NOMBRE)} · Asesoría técnica Ecuaquímica. Recomendaciones referenciales: lee siempre la etiqueta del producto.</p>
      </main>`, null);
    $$(".perf-sec").forEach((d) => d.addEventListener("toggle", () => { if (d.open) perfAb.add(d.dataset.k); else perfAb.delete(d.dataset.k); }));
    let tipoSug = "sugerencia";
    $$("[data-st]").forEach((b) => b.addEventListener("click", () => { tipoSug = b.dataset.st; $$("[data-st]").forEach((x) => { x.classList.toggle("sel", x === b); x.setAttribute("aria-pressed", x === b); }); $("#sugEt").textContent = tipoSug === "error" ? "¿Qué falló? Cuéntanos en qué pantalla y qué pasó" : "¿Qué te gustaría que mejoremos?"; }));
    $("#fsug").addEventListener("submit", async (e) => { e.preventDefault(); const f = e.target, msg = f.mensaje.value.trim(); if (msg.length < 5) return toast("Escribe un poco más para que te entendamos");
      try { await D.enviarSugerencia({ tipo: tipoSug, mensaje: msg, version: String(cat.version || ""), dispositivo: String(navigator.userAgent || "").replace(/^Mozilla\/5\.0 /, "").slice(0, 150) }); f.reset(); toast(tipoSug === "error" ? "Reporte enviado. ¡Gracias!" : "Sugerencia enviada. ¡Gracias!"); }
      catch (er) { toast(er.codigo === "red" ? "Necesitas internet para enviar tu mensaje." : er.message === "demasiadas_sugerencias" ? "Ya enviaste varios mensajes hoy. Inténtalo mañana." : "No se pudo enviar. Inténtalo de nuevo."); } });
    conectarLogo($(".logo-tec"), async (d) => { const est = $(".logo-tec .logo-estado"); await D.guardarLogo(d);
      const enBase = !D.logoPendiente(); est.textContent = d ? (enBase ? "Logo guardado. Aparecerá en tus recetas en PDF." : "Logo guardado en este teléfono; se enviará cuando tengas señal.") : "Logo quitado.";
      if (d && p.rol !== "tecnico") est.textContent += " Se verá en las recetas cuando el administrador apruebe tu acceso de técnico."; });
    ub.alGuardar = async (u) => {
      try { await D.actualizarPerfil(u); toast("Ubicación de la finca guardada"); }
      catch (er) { toast(er.codigo === "red" ? "Ubicación tomada, pero necesitas internet para guardarla. Vuelve a tocar el botón cuando tengas señal." : er.message); }
    };
    conectarUbicacion(ub);
    $$("[data-rol]").forEach((b) => b.addEventListener("click", async () => {
      const rol = b.dataset.rol;
      const libre = !!D.sesion.perfil.cambio_rol_libre; // cuenta de prueba del administrador: cambia sin avisos ni institución
      if (!libre && rol === "agricultor" && !(await UI.confirmar("Dejarás de ver la información técnica de grupos químicos. Para volver a ser técnico agrícola necesitarás otra aprobación. ¿Cambiar a agricultor?", { ok: "Cambiar a agricultor" }))) return;
      if (!libre && rol === "tecnico") { // la institución es obligatoria para pedir el acceso de técnico
        const inst = await UI.pedir("¿A qué institución perteneces?", "Ej. MAG, GAD, empresa, almacén, universidad", "Enviar solicitud");
        if (!inst) return;
        try { await D.actualizarPerfil({ institucion: inst }); } catch (er) { toast(er.codigo === "red" ? "Necesitas internet para enviar la solicitud." : er.message); return; }
      }
      try {
        await D.solicitarRol(rol);
        if (rol === "tecnico" && D.sesion.perfil.rol !== "tecnico") UI.avisar("Solicitud enviada. Tu acceso al panel de técnico agrícola necesita la aprobación del administrador. Se aprueba en un plazo de 24 horas. Mientras tanto tienes acceso como agricultor.");
        else toast(rol === "tecnico" ? "Ahora tu cuenta es de técnico agrícola" : rol === "cancelar" ? "Solicitud cancelada" : "Ahora tu cuenta es de agricultor");
        vPerfil();
      } catch (er) { toast(er.codigo === "red" ? "Necesitas internet para cambiar el tipo de cuenta." : er.message); }
    }));
    $("#fp").addEventListener("submit", async (e) => {
      e.preventDefault(); const f = e.target;
      try { await D.actualizarPerfil({ nombres: f.nombres.value, edad: f.elements.namedItem("edad").value, telefono: f.telefono.value, provincia: f.provincia.value, sector: f.sector.value, cultivo_texto: f.elements.namedItem("cultivo_texto").value.trim(), cultivo_id: cultivoDeTexto(f.elements.namedItem("cultivo_texto").value) || "", hectareas: f.hectareas.value.replace(",", "."), acepta_seguimiento: f.acepta.checked, ...(f.elements.namedItem("institucion") ? { institucion: f.elements.namedItem("institucion").value.trim() } : {}) }); toast("Datos guardados"); }
      catch (er) { toast(er.codigo === "red" ? "Necesitas internet para cambiar tus datos." : er.message); }
    });
    $("#sync").addEventListener("click", async () => { if (navigator.onLine === false) return toast("Sin conexión"); await D.actualizarCatalogo(); await D.sincronizar(); toast("Todo sincronizado"); vPerfil(); });
    $("#salir").addEventListener("click", async () => {
      if (D.hayPendientes() && navigator.onLine === false && !(await UI.confirmar("Tienes registros sin enviar. Si cierras sesión sin internet se perderán. ¿Cerrar igual?", { ok: "Cerrar sesión", peligro: true }))) return;
      await D.salir(); location.hash = "#/entrar"; router();
    });
  }

  function vNoEncontrado() { pintar(`${barra("No encontrado", "", "#/")}<main class="cont"><div class="vacio">Esta información ya no está disponible. Puede que tu asesor la haya actualizado.</div><a class="btn" href="#/">Ir al inicio</a></main>`, "inicio"); }

  // ------------------------------------------------------------ router
  // borra lo que se estaba trabajando: calculadora de dosis, mezclas de fertilizantes, asesoría rápida (vuelve al paso 1) y receta
  function limpiarTrabajo() {
    ui.calc = {}; ui.fertTipo = "suelo"; ui.recVia = {};
    ["asis", "asisAbierto", "ph", "recPaso", "recInd", "recAgr", "recTel", "recCult", "recLote", "recTot", "recPha", "recCultivo", "sinCargas", "recEditar", "recOrigen", "autoPDF", "mezclaHa", "mezclaCargas", "recAsis", "recCultTxt", "asisPaso", "asisAreaEd", "asisUltEd", "recVisita", "recProx", "recProxF", "recVisitaId", "nlCed", "nlNom", "nlEt", "nlProv", "nlSec", "nlGps", "visFecha", "visNota", "visProx", "visProxF"].forEach((k) => { delete ui[k]; });
    guardarUI();
    S.set("mezcla", []); S.set("recFert", null);
    ["mezcla", "req", "apps", "reparto", "nivel", "inicio"].forEach((k) => { SIM[k] = {}; }); SIM.nuevo = null;
  }
  async function salirApp() {
    if (!(await UI.confirmar("¿Salir de la app? Se borrarán los datos de la calculadora de dosis, las mezclas de fertilizantes y la receta.", { ok: "Salir" }))) return;
    limpiarTrabajo(); try { window.close(); } catch (er) {}
    $("#app").innerHTML = `<main class="cont" style="min-height:80vh;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:14px;text-align:center">
      <h1 style="font-size:22px">Hasta pronto</h1><p class="mini">Los datos de cálculo se borraron. Puedes cerrar la app.</p><a class="btn" href="#/" id="volverApp">Volver a la app</a></main>`;
    $("#volverApp").addEventListener("click", (e) => { e.preventDefault(); location.hash = "#/"; router(); });
  }
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("[data-salir]")) salirApp(); });
  // si algo falla al pintar una pantalla, no se queda en blanco: se avisa y se puede recargar
  function router() {
    try { routerInterno(); }
    catch (e) { console.error(e); D.reportarError(e && e.message); const a = $("#app"); if (a) a.innerHTML = `<div class="cargando">No se pudo abrir esta pantalla.<br><small>Toca para intentar de nuevo.</small><br><br><a class="btn" href="#/" onclick="location.reload();return false">Recargar</a></div>`; }
  }
  function routerInterno() {
    if (!D.catalogo) { $("#app").innerHTML = `<div class="cargando">Cargando información técnica…<br><small>La primera vez necesitas internet.</small></div>`; return; }
    if (!I || I.c !== D.catalogo) indexar();
    const [ruta, qs] = (location.hash.slice(1) || "/").split("?");
    const q = Object.fromEntries(new URLSearchParams(qs || ""));
    if (!/^\/(lotes?|registrar|visita|emitidas)\b/.test(ruta)) { mlTab = null; mlAbiertos.clear(); } // al salir de Mis lotes (y sus pantallas) se reinicia
    const seg = ruta.split("/").filter(Boolean).map(decodeURIComponent);
    // quien nunca ha entrado en este celular ve primero la invitación a crear su cuenta
    if (!D.sesion) return vBienvenida(seg[0] === "registro" || seg[0] === "entrar" ? seg[0] : S.get("ya_entro", false) ? "entrar" : "inicio");
    if (!S.get("ya_entro", false)) S.set("ya_entro", true);
    if (D.sesion.perfil && (D.sesion.perfil.clave_temporal || faltaClaveTecnico(D.sesion.perfil)) && seg[0] !== "clave") { location.hash = "#/clave"; return; } // clave temporal o técnico sin clave: primero crea la tuya
    MODO_CALC = false; // la simulación del técnico solo vale dentro de la calculadora de fertilización
    switch (seg[0]) {
      case undefined: return vInicio();
      case "entrar": case "registro": location.hash = "#/"; return vInicio();
      case "cultivo": return vCultivo(seg[1]);
      case "problema": return vProblema(seg[1], q);
      case "producto": return vProducto(seg[1], q);
      case "plan": return vPlan(seg[1]);
      case "fertilizacion": return vFert(seg[1]);
      case "calcfert": return esTecnico() ? vFert(seg[1] && cultivo(seg[1]) ? seg[1] : ui.cultivo, true) : vFert(seg[1]);
      case "calcular": return vCalcular(q);
      case "mezcla": case "receta":
        // acceso rápido «Asesoría rápida»: abre la receta con el asistente desplegado
        if (q.asis) { if (esTecnico()) { ui.recModo = "rapida"; guardarUI(); } else { location.hash = "#/asesoria"; return; } }
        vistaAsis = null; return vMezcla();
      case "emitidas": return esTecnico() ? vEmitidas(q) : vNoEncontrado();
      case "asesoria": return esTecnico() ? (ui.recModo = "rapida", guardarUI(), (location.hash = "#/receta")) : vAsesoria();
      case "portafolio": return esTecnico() ? vPortafolio() : vNoEncontrado();
      case "lotes": return vLotes(q);
      case "lote": return vLote(seg[1], q);
      case "registrar": return vRegistrar(q);
      case "ayuda": return esTecnico() ? vNoEncontrado() : vAyuda();
      case "cuentas": return vCuentas();
      case "cosecha": return vCosecha(q);
      case "agricultores": return esTecnico() ? vAgricultores(q) : vNoEncontrado();
      case "agricultor": return esTecnico() ? vAgricultor(q) : vNoEncontrado();
      case "solicitar-visita": return esTecnico() ? vNoEncontrado() : vSolicitarVisita(q);
      case "agenda": return esTecnico() ? vAgenda() : vNoEncontrado();
      case "agendar": return esTecnico() ? vAgendar(q) : vNoEncontrado();
      case "consultas": return esTecnico() ? vConsultas() : vNoEncontrado();
      case "grupos": return esTecnico() ? vGrupos() : vNoEncontrado();
      case "nutricion": return esTecnico() ? vNutricion() : vNoEncontrado();
      case "deficiencia": return vDeficiencia(seg[1], seg[2]);
      case "mi-planta": return vPlanta(q);
      case "buscar": return esTecnico() ? vBuscar(q) : vNoEncontrado();
      case "visita": return vVisita(q);
      case "perfil": return vPerfil();
      case "clave": return vClave();
      default: return vNoEncontrado();
    }
  }
  window.addEventListener("hashchange", anotarRuta);
  window.addEventListener("hashchange", router);
  // tocar "Inicio" en la barra de abajo siempre deja el inicio limpio: borra la búsqueda de problemas y vuelve arriba
  document.addEventListener("click", (e) => {
    const a = e.target.closest(".nav a[href='#/']"); if (!a) return;
    ui.consulta = ""; guardarUI();
    if ((location.hash || "#/") === "#/") { e.preventDefault(); vInicio(); window.scrollTo(0, 0); }
  });
  D.alCambiar((que) => {
    if (que === "catalogo" || que === "catalogo_actualizado") {
      indexar(); precargarFotos();
      if (!/^#\/registrar/.test(location.hash)) router();
      if (que === "catalogo_actualizado") toast("Tu asesor actualizó la información técnica");
    }
    if (que === "sesion" && !D.sesion) router();
  });
  window.addEventListener("online", () => { D.actualizarCatalogo(); D.sincronizar(); D.actualizarOtros && D.actualizarOtros(); D.enviarBorradasRecetas && D.enviarBorradasRecetas(); precargarFotos(); const e = $(".estado"); if (e) { e.classList.remove("off"); e.lastChild.textContent = "En línea"; } });
  window.addEventListener("offline", () => { const e = $(".estado"); if (e) { e.classList.add("off"); e.lastChild.textContent = "Sin conexión"; } });

  // el buscador del inicio empieza vacío al abrir la app y al volver a ella (después de 30 s fuera)
  const PAUSA_BUSQUEDA = 30 * 1000; let ocultaDesde = 0;
  const limpiarBusqueda = () => { if (!ui.consulta) return false; ui.consulta = ""; guardarUI(); return true; };
  document.addEventListener("click", async (e) => { const b = e.target.closest && e.target.closest("[data-delvis]"); if (!b) return;
    if (!(await UI.confirmar("¿Eliminar esta visita?", { ok: "Eliminar", peligro: true }))) return;
    D.borrarRegistro(b.dataset.delvis); toast("Visita eliminada"); router(); });
  (async function iniciar() {
    limpiarBusqueda();
    if (abrirLimpio) limpiarTrabajo();
    // la última vez que se usó la app: si pasa más de 1 hora en segundo plano, al volver la calculadora y la receta empiezan vacías
    const marcar = () => S.set("ultima_actividad", Date.now()); marcar();
    window.addEventListener("hashchange", marcar); document.addEventListener("input", marcar, { passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") { marcar(); ocultaDesde = Date.now(); return; }
      if (ocultaDesde && Date.now() - ocultaDesde >= PAUSA_BUSQUEDA && limpiarBusqueda() && (location.hash || "#/") === "#/") { router(); window.scrollTo(0, 0); }
      ocultaDesde = 0;
      const ult = Number(S.get("ultima_actividad", 0)) || 0; marcar();
      if (ult && Date.now() - ult > PAUSA_LIMPIA) { limpiarTrabajo(); if (/^#\/(calcular|calcfert|receta|mezcla|asesoria)/.test(location.hash)) { router(); window.scrollTo(0, 0); } }
    });
    router();
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      // cuando se publica una versión nueva, la app se recarga sola para usarla
      const habiaVersion = !!navigator.serviceWorker.controller; let recargado = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => { if (habiaVersion && !recargado) { recargado = true; location.reload(); } });
      navigator.serviceWorker.register("sw.js").then((reg) => { reg.update().catch(() => {}); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); }); }).catch(() => {});
    }
    notificarPendientes(); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") notificarPendientes(); });
    await D.actualizarCatalogo();
    if (D.actualizarOtros) D.actualizarOtros();
    if (!I || I.c !== D.catalogo) { indexar(); router(); }
    precargarFotos(); // completa las fotos que falten de la vez anterior
    D.sincronizar();
    setInterval(() => { D.actualizarCatalogo(); D.sincronizar(); }, 5 * 60 * 1000);
  })();
})();
