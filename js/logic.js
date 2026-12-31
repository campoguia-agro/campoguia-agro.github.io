/* CampoGuía · cálculos (sin dependencias; se prueban con node) */
(function (root) {
  const ORDEN_FORMULACION = {
    corrector_ph: { rango: 1, texto: "Corrector de pH" },
    polvo: { rango: 2, texto: "Polvo / granulado dispersable (premezclar en un balde)" },
    suspension: { rango: 3, texto: "Suspensión concentrada (SC)" },
    liquido: { rango: 3, texto: "Líquido" },
    emulsion: { rango: 4, texto: "Concentrado emulsionable (EC)" },
    soluble: { rango: 5, texto: "Concentrado soluble (SL)" },
    liquido_foliar: { rango: 6, texto: "Fertilizantes foliares y bioestimulantes (los polvos, disueltos aparte antes de agregarlos)" },
    aceite_adherente: { rango: 7, texto: "Aceite / adherente" },
    siliconado: { rango: 8, texto: "Dispersante siliconado (siempre al final)" },
    granulado: { rango: 99, texto: "Aplicación al suelo (no va al tanque)" },
    cebo: { rango: 99, texto: "Cebo (no va al tanque)" },
  };

  const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;

  function fmt(v, dec) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    const d = dec === undefined ? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2) : dec;
    return Number(v).toLocaleString("es-EC", { maximumFractionDigits: d, minimumFractionDigits: 0 });
  }

  /** Cantidad legible: 1500 cc -> "1,5 L", 2500 g -> "2,5 kg" */
  function cantidad(v, unidad) {
    if (v === null || v === undefined) return "—";
    if (unidad === "cc" && v >= 1000) return fmt(v / 1000) + " L";
    if (unidad === "g" && v >= 1000) return fmt(v / 1000) + " kg";
    return fmt(v) + " " + (unidad || "");
  }

  function rango(min, max, unidad, factor) {
    const f = factor || 1;
    if (min === null && max === null) return "—";
    const a = min !== null ? min * f : max * f, b = max !== null ? max * f : a;
    if (Math.abs(a - b) < 1e-9) return cantidad(a, unidad);
    if (unidad === "cc" && b >= 1000) return fmt(a / 1000) + " – " + fmt(b / 1000) + " L";
    if (unidad === "g" && b >= 1000) return fmt(a / 1000) + " – " + fmt(b / 1000) + " kg";
    return fmt(a) + " – " + fmt(b) + " " + (unidad || "");
  }

  /** Dosis efectiva de un producto (la recomendación puede sobreescribirla) */
  function dosisDe(producto, rec) {
    const min = rec && num(rec.dosis_min) !== null ? num(rec.dosis_min) : num(producto.dosis_min);
    const max = rec && num(rec.dosis_max) !== null ? num(rec.dosis_max) : num(producto.dosis_max);
    return { min, max: max === null ? min : max, unidad: producto.unidad, modo: producto.modo_aplicacion || "tanque" };
  }

  /**
   * Dosis por hectárea de un producto que se aplica con bomba o tanque.
   * Usa la dosis/ha cargada en el producto; si no tiene, la calcula desde la dosis por tanque
   * con el agua de referencia por hectárea (ajuste litros_agua_ha).
   */
  function dosisHaDe(producto, litrosRef, tanqueL, rec) {
    const u = producto.unidad || "cc";
    let min = num(producto.dosis_ha_min), max = num(producto.dosis_ha_max);
    if (min !== null || max !== null) return { min: min !== null ? min : max, max: max !== null ? max : min, unidad: u, derivada: false };
    const d = dosisDe(producto, rec), f = (num(litrosRef) || 400) / (tanqueL || 200);
    if (d.min === null && d.max === null) return { min: null, max: null, unidad: u, derivada: true };
    return { min: d.min !== null ? r1(d.min * f) : null, max: d.max !== null ? r1(d.max * f) : null, unidad: u, derivada: true };
  }

  /** Dosis por volumen de agua (dosis de etiqueta expresada por tanque de 200 L) */
  function porVolumen(dosis, litros, tanqueL) {
    const f = litros / (tanqueL || 200);
    return { min: dosis.min === null ? null : dosis.min * f, max: dosis.max === null ? null : dosis.max * f, unidad: dosis.unidad };
  }

  /**
   * Cálculo para la finca.
   * opts: { modo:'ha'|'plantas', hectareas, plantas, plantasPorHa, litrosAguaHa, plantasPorBomba, bombaL, tanqueL, usarMax }
   */
  /**
   * Cuántos tanques o bombas preparar (regla del asesor):
   * decimal menor a 0,2 → se baja al entero; de 0,2 a 0,69 → «y medio»; desde 0,7 → se sube al entero.
   * Nunca menos de medio equipo.
   */
  function redondearEquipos(x) {
    x = num(x); if (x === null || !isFinite(x) || x <= 0) return 0;
    const ent = Math.floor(x + 1e-9), dec = x - ent;
    let v = dec >= 0.7 - 1e-9 ? ent + 1 : dec >= 0.2 - 1e-9 ? ent + 0.5 : ent;
    return Math.max(v, 0.5);
  }
  const textoEquipos = (v) => (v % 1 ? (Math.floor(v) ? Math.floor(v) + "½" : "½") : String(v));

  // cantidad en sacos redondeada hacia arriba al ¼ de saco; solo para productos cuya presentación más pequeña es un saco (≥ 10 kg)
  const FRAC = { 0: "", 0.25: "¼", 0.5: "½", 0.75: "¾" };
  function textoSacos(v) { const ent = Math.floor(v + 1e-9), fr = Math.round((v - ent) * 4) / 4; return (ent ? String(ent) : "") + FRAC[fr] || "0"; }
  function fraccionSacos(totalG, producto) {
    totalG = num(totalG); if (!totalG || totalG <= 0) return null;
    const pres = (producto.presentaciones || []).filter((x) => num(x.cantidad));
    let saco = null;
    if (pres.length) {
      const menor = pres.reduce((m, x) => (num(x.cantidad) < num(m.cantidad) ? x : m));
      if ((menor.unidad || "g") === "g" && num(menor.cantidad) >= 10000) saco = { cantidad: num(menor.cantidad), precio: num(menor.precio) };
    } else if (num(producto.contenido) >= 10000 && (producto.contenido_unidad || "g") === "g") saco = { cantidad: num(producto.contenido), precio: num(producto.pvp) };
    if (!saco) return null;
    const kgSaco = saco.cantidad / 1000;
    // menos de un saco: en cuartos (¼, ½, ¾, 1); desde un saco: en sacos enteros y medios (1½, 2, 2½…)
    const ex = totalG / saco.cantidad;
    const sacos = ex <= 1 + 1e-9 ? Math.max(0.25, Math.ceil(ex * 4 - 1e-9) / 4) : Math.ceil(ex * 2 - 1e-9) / 2;
    const fr = textoSacos(sacos);
    const texto = sacos < 1 ? `${fr} de saco de ${fmt(kgSaco)} kg (${fmt(sacos * kgSaco, 1)} kg)` : `${fr} ${sacos === 1 ? "saco" : "sacos"} de ${fmt(kgSaco)} kg`;
    const precio = saco.precio !== null ? saco.precio : num(producto.pvp);
    return { sacos, kgSaco, fraccion: fr, texto, costo: precio !== null ? r2(sacos * precio) : null };
  }
  function calcularFinca(producto, dosis, opts) {
    const o = Object.assign({ bombaL: 20, tanqueL: 200, litrosAguaHa: 400, plantasPorBomba: 60, plantasPorHa: null }, opts);
    const d = o.usarMax ? dosis.max : dosis.min !== null ? dosis.min : dosis.max;
    const res = { tipo: dosis.modo, avisos: [] };
    const ha = num(o.hectareas), pl = num(o.plantas), pha = num(o.plantasPorHa);
    if (d === null) { res.avisos.push("Este producto no tiene dosis cargada. Consulta la etiqueta o a tu asesor."); return res; }

    if (dosis.modo === "tanque") {
      let litros = null;
      if (o.modo === "plantas") litros = pl !== null ? (pl / num(o.plantasPorBomba)) * o.bombaL : null;
      else litros = ha !== null ? ha * num(o.litrosAguaHa) : null;
      if (litros === null || !isFinite(litros)) return res;
      res.litrosAgua = litros;
      res.equiposExactos = litros / o.bombaL;
      res.bombas = redondearEquipos(res.equiposExactos);
      res.tanques = r1(litros / o.tanqueL);
      res.porBomba = d * (o.bombaL / o.tanqueL);
      res.porTanque = d;
      res.total = d * (litros / o.tanqueL);
      res.unidad = dosis.unidad;
    } else if (dosis.modo === "suelo_ha") {
      // dosis en kg/ha
      let hectareas = ha;
      if (o.modo === "plantas") {
        if (pl === null) return res;
        if (!pha) { res.avisos.push("Indica cuántas plantas tienes por hectárea para pasar la dosis a gramos por planta."); return res; }
        hectareas = pl / pha;
      }
      if (hectareas === null) return res;
      res.kgTotal = d * hectareas;
      res.sacos50 = Math.ceil(res.kgTotal / 50 - 1e-9);
      res.unidad = "kg";
      const plantasTot = o.modo === "plantas" ? pl : pha ? pha * hectareas : null;
      if (plantasTot) res.gPorPlanta = (res.kgTotal * 1000) / plantasTot;
    } else if (dosis.modo === "sitio") {
      let sitios = pl;
      if (o.modo !== "plantas") sitios = pha && ha !== null ? pha * ha : null;
      if (sitios === null) { res.avisos.push("Este producto se aplica por sitio o planta: indica el número de plantas (o plantas por hectárea)."); return res; }
      res.sitios = sitios;
      res.gPorSitio = d;
      res.kgTotal = (d * sitios) / 1000;
      res.sacos50 = Math.ceil(res.kgTotal / 50 - 1e-9);
      res.unidad = "kg";
    }
    // compra y costo
    const cont = num(producto.contenido), pvp = num(producto.pvp);
    const totalBase = res.total !== undefined ? res.total : res.kgTotal !== undefined ? res.kgTotal * 1000 : null; // cc o g
    const unidadCompra = res.total !== undefined ? dosis.unidad : "g";
    const cOpt = totalBase !== null ? compraOptima(totalBase, unidadCompra, producto.presentaciones) : null;
    const pu = precioUnitario(producto);
    if (cOpt) {
      res.compraTexto = cOpt.texto; res.compraItems = cOpt.items; res.compraVol = cOpt.volumen; res.envases = cOpt.envases; res.costoEnvases = cOpt.costo;
      if (pu !== null) res.costoUsado = r2(totalBase * pu);
    } else if (cont && totalBase !== null) {
      res.envases = Math.ceil(totalBase / cont - 1e-9);
      res.presentacion = producto.presentacion; res.compraVol = res.envases * cont;
      if (pvp !== null) { res.costoEnvases = r2(res.envases * pvp); res.costoUsado = r2((totalBase / cont) * pvp); }
    }
    // fertilizantes en saco: menos de un saco en cuartos; desde un saco, en enteros y medios
    if (res.kgTotal !== undefined && totalBase > 0) {
      const fs = fraccionSacos(totalBase, producto);
      if (fs) { res.fraccionSaco = fs.sacos; res.kgSaco = fs.kgSaco; res.textoFraccion = fs.fraccion; res.compraTexto = fs.texto; res.envases = fs.sacos; if (fs.costo !== null) res.costoEnvases = fs.costo; }
    }
    return res;
  }

  /**
   * Lista de compra con las presentaciones reales del producto (lista de precios oficial).
   * Elige la combinación MÁS BARATA que cubre lo requerido; si otra con menos envases cuesta
   * hasta 5 % más, prefiere esa (es más práctico comprar 1 litro que 6 frascos pequeños).
   * presentaciones: [{empaque, cantidad (cc o g), unidad, precio}]
   */
  function nombrePresentacion(x) {
    const q = Number(x.cantidad), u = x.unidad;
    if (u === "cc") return q >= 1000 ? fmt(q / 1000) + " L" : fmt(q, 0) + " cc";
    return q >= 1000 ? fmt(q / 1000) + " kg" : fmt(q, 0) + " g";
  }
  function compraOptima(total, unidad, presentaciones) {
    const pres = (presentaciones || []).filter((x) => x.unidad === unidad && Number(x.cantidad) > 0 && x.precio !== null && x.precio !== undefined)
      .map((x) => Object.assign({}, x, { cantidad: Number(x.cantidad), precio: Number(x.precio) })).sort((a, b) => b.cantidad - a.cantidad);
    if (!total || total <= 0 || !pres.length) return null;
    let mejor = null;
    const evaluar = (combo, costo, n) => {
      if (!mejor || costo < mejor.costo - 1e-9 || (Math.abs(costo - mejor.costo) < 1e-9 && n < mejor.n)) mejor = { combo: combo.slice(), costo, n };
    };
    const buscar = (i, resto, combo, costo, n) => {
      if (mejor && costo > mejor.costo + 1e-9) return;
      if (resto <= 1e-9) return evaluar(combo, costo, n);
      if (i >= pres.length) return;
      const x = pres[i], max = Math.ceil(resto / x.cantidad - 1e-9);
      if (i === pres.length - 1) { combo.push([x, max]); buscar(i + 1, resto - max * x.cantidad, combo, costo + max * x.precio, n + max); combo.pop(); return; }
      for (let k = max; k >= 0; k--) {
        if (k) combo.push([x, k]);
        buscar(i + 1, resto - k * x.cantidad, combo, costo + k * x.precio, n + k);
        if (k) combo.pop();
      }
    };
    buscar(0, total, [], 0, 0);
    if (!mejor) return null;
    // Practicidad: si hay una opción con menos envases que cuesta hasta 5 % más, se prefiere esa.
    const limite = mejor.costo * 1.05 + 1e-9, base = mejor;
    mejor = null;
    const evaluar2 = (combo, costo, n) => {
      if (costo > limite) return;
      if (!mejor || n < mejor.n || (n === mejor.n && costo < mejor.costo - 1e-9)) mejor = { combo: combo.slice(), costo, n };
    };
    const buscar2 = (i, resto, combo, costo, n) => {
      if (costo > limite) return;
      if (resto <= 1e-9) return evaluar2(combo, costo, n);
      if (i >= pres.length) return;
      const x = pres[i], max = Math.ceil(resto / x.cantidad - 1e-9);
      for (let k = max; k >= (i === pres.length - 1 ? max : 0); k--) {
        if (k) combo.push([x, k]);
        buscar2(i + 1, resto - k * x.cantidad, combo, costo + k * x.precio, n + k);
        if (k) combo.pop();
      }
    };
    buscar2(0, total, [], 0, 0);
    if (!mejor) mejor = base;
    const items = mejor.combo.map(([x, k]) => ({ empaque: x.empaque, codigo: x.codigo, cantidad: x.cantidad, unidad: x.unidad, precio: x.precio, n: k }));
    return { items, envases: mejor.n, costo: r2(mejor.costo), volumen: items.reduce((a, x) => a + x.cantidad * x.n, 0),
      texto: items.map((x) => `${x.n} × ${nombrePresentacion(x)}`).join(" + ") };
  }
  /** Precio por cc o g de referencia (presentación de 1 L / 1 kg, o la más cercana) */
  function precioUnitario(producto) {
    const pres = (producto.presentaciones || []).filter((x) => x.precio !== null && x.precio !== undefined);
    if (pres.length) {
      const ref = pres.find((x) => Number(x.cantidad) === 1000) || pres.slice().sort((a, b) => Math.abs(a.cantidad - 1000) - Math.abs(b.cantidad - 1000))[0];
      return Number(ref.precio) / Number(ref.cantidad);
    }
    return producto.pvp !== null && producto.pvp !== undefined && producto.contenido ? Number(producto.pvp) / Number(producto.contenido) : null;
  }

  /** Fertilización al suelo: dosis_g_planta o dosis_kg_ha -> totales */
  function calcularFertSuelo(item, producto, hectareas, plantasPorHa) {
    const ha = num(hectareas), pha = num(plantasPorHa);
    const out = { gPorPlanta: null, kgTotal: null, sacos50: null };
    if (num(item.dosis_g_planta) !== null) {
      out.gPorPlanta = num(item.dosis_g_planta);
      if (ha !== null && pha) out.kgTotal = (out.gPorPlanta * pha * ha) / 1000;
    } else if (num(item.dosis_kg_ha) !== null) {
      if (ha !== null) out.kgTotal = num(item.dosis_kg_ha) * ha;
      if (pha) out.gPorPlanta = (num(item.dosis_kg_ha) * 1000) / pha;
    }
    const sacoMax = producto && (producto.presentaciones || []).filter((x) => x.unidad === "g").sort((a, b) => b.cantidad - a.cantidad)[0];
    const saco = sacoMax ? Number(sacoMax.cantidad) / 1000 : producto && num(producto.contenido) && producto.contenido_unidad === "g" ? num(producto.contenido) / 1000 : 50;
    if (out.kgTotal !== null) { out.sacos50 = Math.ceil(out.kgTotal / saco - 1e-9); out.sacoKg = saco; }
    if (out.kgTotal !== null && producto && (producto.presentaciones || []).length) {
      const c = compraOptima(out.kgTotal * 1000, "g", producto.presentaciones);
      if (c) { out.costo = c.costo; out.compraTexto = c.texto; }
    } else if (out.sacos50 !== null && producto && num(producto.pvp) !== null) out.costo = r2(out.sacos50 * num(producto.pvp));
    return out;
  }

  /** Orden de mezcla en el tanque */
  function ordenMezcla(productos) {
    const enTanque = [], fuera = [];
    productos.forEach((p) => {
      let f = ORDEN_FORMULACION[p.formulacion] || ORDEN_FORMULACION.liquido;
      // fertilizantes foliares y bioestimulantes (aunque sean polvos): siempre al final, antes del aceite / adherente
      if (f.rango < 99 && /foliar|bioestim/i.test(p.categoria || "") && !/ed[aá]fico/i.test(p.categoria || "")) f = ORDEN_FORMULACION.liquido_foliar;
      (f.rango >= 99 ? fuera : enTanque).push({ p, f });
    });
    enTanque.sort((a, b) => a.f.rango - b.f.rango);
    const pasos = [{ texto: "Llena el tanque hasta la mitad con agua limpia y enciende la agitación.", productos: [] }];
    let ultimo = null;
    enTanque.forEach(({ p, f }) => {
      if (ultimo && ultimo.rango === f.rango) ultimo.productos.push(p);
      else { ultimo = { rango: f.rango, texto: f.texto, productos: [p] }; pasos.push(ultimo); }
    });
    pasos.push({ texto: "Completa con agua hasta el volumen final, agitando siempre.", productos: [] });
    return { pasos, fuera: fuera.map((x) => x.p) };
  }

  /** Revisión de compatibilidad */
  function revisarMezcla(productos, reglas, via) {
    const out = [];
    const ids = productos.map((p) => Number(p.id));
    (reglas || []).forEach((r) => {
      const a = Number(r.producto_a), b = Number(r.producto_b);
      if (ids.includes(a) && ids.includes(b) && a !== b) out.push({ nivel: r.nivel, nota: r.nota, a, b });
    });
    // mismo grupo IRAC/FRAC (no aporta y favorece resistencia)
    for (let i = 0; i < productos.length; i++) for (let j = i + 1; j < productos.length; j++) {
      const g1 = (productos[i].grupo || "").toUpperCase().trim(), g2 = (productos[j].grupo || "").toUpperCase().trim();
      const skip = ["", "S/C", "MULTISITIO", "HORMONAL", "FERTILIZANTE", "ENMIENDA", "EDAFICO", "…"];
      if (g1 && g1 === g2 && !skip.includes(g1) && productos[i].categoria === productos[j].categoria)
        out.push({ mismoGrupo: true, nivel: "precaucion", nota: `Mismo grupo de modo de acción (${productos[i].grupo}): no suman control y favorecen la resistencia.`, a: Number(productos[i].id), b: Number(productos[j].id) });
    }
    const enTanque = productos.filter((p) => !["granulado", "cebo"].includes(p.formulacion));
    if (enTanque.length > 4) out.push({ nivel: "precaucion", nota: via === "drench" ? "Más de 4 productos en el drench aumenta el riesgo de incompatibilidad y de dañar la raíz." : "Más de 4 productos foliares en un tanque aumenta el riesgo de incompatibilidad y quemaduras.", a: null, b: null });
    const peso = { incompatible: 0, precaucion: 1, compatible: 2 };
    out.sort((x, y) => peso[x.nivel] - peso[y.nivel]);
    return out;
  }

  function sumarDias(fechaISO, dias) {
    if (!fechaISO || dias === null || dias === undefined || dias === "") return null;
    const d = new Date(fechaISO + "T12:00:00");
    d.setDate(d.getDate() + Number(dias));
    return d.toISOString().slice(0, 10);
  }

  function diasEntre(aISO, bISO) {
    const a = new Date(aISO + "T12:00:00"), b = new Date(bISO + "T12:00:00");
    return Math.round((b - a) / 86400000);
  }

  /** Grupo de una actividad para los filtros y el resumen de costos */
  function grupoActividad(a) {
    a = String(a || "");
    if (/Fumig|Herbic/i.test(a)) return "fumigacion";
    if (/Fertil|Enmienda/i.test(a)) return "fertilizacion";
    if (/Labor/i.test(a)) return "labor";
    if (/Maquin|Máquin/i.test(a)) return "maquinaria";
    return "otra";
  }

  /** Costo de mano de obra: personas × pago diario × días */
  function costoManoObra(personas, pagoDiario, dias) {
    const c = (v) => num(typeof v === "string" ? v.trim().replace(",", ".") : v);
    const p = c(personas), pg = c(pagoDiario), d = c(dias === undefined || dias === null || dias === "" ? 1 : dias);
    if (!p || !pg || !d) return null;
    return r2(p * pg * d);
  }

  /** Costos de producción: insumos (productos) + mano de obra, en total y por actividad */
  /** Cantidad usada en una mezcla: dosis por bomba o tanque × número de cargas, en la unidad del envase (g o cc) */
  function usoPorCargas(dosis, unidad, cargas) {
    const d = num(dosis), n = num(cargas), u = String(unidad || "").toLowerCase();
    if (!d || !n || /planta|\bha\b|\/ha/.test(u)) return null;
    const f = /^\s*(kg|l|lt|litro)s?\b/.test(u) ? 1000 : 1;
    return Math.round(d * f * n * 10) / 10;
  }
  /** Se compra por fundas o envases completos */
  function envasesCompletos(total, contenido, precio) {
    const t = num(total), c = num(contenido), p = num(precio);
    if (!t || !c) return null;
    const envases = Math.ceil(t / c - 1e-9);
    return { envases, costo: p ? Math.round(envases * p * 100) / 100 : null };
  }
  /** Tanques y bombas aplicados: una sola vez por actividad (cada producto de la mezcla es un registro) */
  function totalCargas(registros, claveGrupo) {
    const vistos = new Set(), t = { tanque: 0, bomba: 0 };
    registros.forEach((r) => { const n = num(r.cargas), k = claveGrupo(r); if (r.borrado || !n || vistos.has(k)) return; vistos.add(k); t[r.equipo_carga === "bomba" ? "bomba" : "tanque"] += n; });
    return t;
  }
  function resumenCostos(registros) {
    const por = {}; let insumos = 0, mano = 0, jornales = 0;
    registros.forEach((r) => {
      if (r.borrado) return;
      const ci = num(r.costo) || 0, cm = num(r.costo_mano_obra) || 0;
      const k = r.actividad || "Otra";
      por[k] = por[k] || { n: 0, insumos: 0, mano_obra: 0, costo: 0 };
      if (r.producto_nombre) por[k].n++;
      por[k].insumos += ci; por[k].mano_obra += cm; por[k].costo += ci + cm;
      insumos += ci; mano += cm;
      if (cm) jornales += (num(r.personas) || 0) * (num(r.dias_trabajo) || 1);
    });
    Object.values(por).forEach((v) => { v.insumos = r2(v.insumos); v.mano_obra = r2(v.mano_obra); v.costo = r2(v.costo); });
    return { total: r2(insumos + mano), insumos: r2(insumos), mano_obra: r2(mano), jornales: r2(jornales), por };
  }

  /** Cuentas del agricultor: gastos (insumos + mano de obra), ventas, ganancia y costo por unidad cosechada */
  function cuentas(registros) {
    const gasto = resumenCostos(registros).total; let ingreso = 0; const u = {};
    registros.forEach((r) => {
      if (r.borrado) return;
      ingreso += num(r.ingreso) || 0;
      const c = num(r.cantidad); if (c) { const k = r.cantidad_unidad || "unidad"; u[k] = u[k] || { cantidad: 0, ingreso: 0 }; u[k].cantidad += c; u[k].ingreso += num(r.ingreso) || 0; }
    });
    const claves = Object.keys(u), una = claves.length === 1 ? claves[0] : null; // costo por unidad solo si todo se anotó en la misma
    return { gasto, ingreso: r2(ingreso), ganancia: r2(ingreso - gasto), unidades: u, unidad: una,
      cantidad: una ? r2(u[una].cantidad) : null, costoUnidad: una && gasto ? r2(gasto / u[una].cantidad) : null, precioUnidad: una && u[una].ingreso ? r2(u[una].ingreso / u[una].cantidad) : null };
  }

  /** Carencia en días de un producto: la de su ficha; si no tiene, una estimada por ingrediente activo (tabla CarenciasEst, la más larga si es mezcla). */
  // cultivos cíclicos donde el herbicida puede tocar el cultivo (maíz, malanga): llevan carencia según etiqueta o estimada
  const herbAnual = (c) => ((typeof window !== "undefined" && window.CarenciasHerbCultivos) || ["maiz"]).includes(c);
  function carenciaDe(p, cultivoId) {
    if (!p) return null;
    if (p.carencia_dias !== null && p.carencia_dias !== undefined && p.carencia_dias !== "") return { dias: Number(p.carencia_dias), estimada: false };
    const T = (typeof window !== "undefined" && window.CarenciasEst) || null; if (!T) return null;
    const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (/herbic/.test(norm(p.categoria))) {
      const HM = (typeof window !== "undefined" && window.CarenciasHerbMaiz) || {}, iah = norm(p.ingrediente_activo || p.concentracion || "");
      const k = herbAnual(cultivoId) ? Object.keys(HM).filter((x) => iah.includes(x)) : [];
      return k.length ? { dias: Math.max.apply(null, k.map((x) => HM[x])), estimada: true } : null;
    }
    const ex = (typeof window !== "undefined" && window.CarenciasExcluir) || []; if (ex.some((x) => norm(p.nombre).includes(x))) return null;
    const ia = norm(p.ingrediente_activo || p.concentracion || ""); if (!ia) return null;
    let mx = null; Object.keys(T).forEach((k) => { if (ia.includes(k) && (mx === null || T[k] > mx)) mx = T[k]; });
    if (mx === null) return null;
    const FC = (typeof window !== "undefined" && window.CarenciasFactor) || {}, f = cultivoId && FC[cultivoId] !== undefined ? FC[cultivoId] : 1;
    if (f !== 1) { const esc = (typeof window !== "undefined" && window.CarenciasEscala) || [3, 7, 14, 21, 28, 30], v = mx * f; mx = esc.find((x) => x >= v - 1e-9) || mx; }
    return { dias: mx, estimada: true };
  }

  /** Nota para herbicidas: no llevan carencia numérica salvo paraquat/diquat en maíz */
  function notaHerbicida(p, cultivoId) {
    if (!p || !/herbic/i.test(String(p.categoria || ""))) return "";
    if (carenciaDe(p, cultivoId)) return "";
    const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), ia = norm(p.ingrediente_activo || p.concentracion || "");
    const PRE = (typeof window !== "undefined" && window.CarenciasHerbPre) || [];
    if (herbAnual(cultivoId)) return PRE.some((x) => ia.includes(x)) ? "Aplicar antes de la siembra o en preemergencia: sin carencia, respeta el intervalo hasta la siembra de la etiqueta." : "Carencia según etiqueta: confírmala antes de cosechar.";
    return "Aplicar dirigido a la maleza, sin tocar el cultivo ni la fruta. Carencia: no aplica según etiquetas; confirma en la etiqueta.";
  }

  /** Alertas de carencia y recordatorios para hoy */
  function alertas(registros, lotes, hoyISO) {
    const out = [];
    const nombreLote = (id) => (lotes.find((l) => l.id === id) || {}).nombre || "Sin lote";
    registros.filter((r) => !r.borrado).forEach((r) => {
      if (r.carencia_hasta && r.carencia_hasta >= hoyISO)
        out.push({ tipo: "carencia", lote_id: r.lote_id, lote: nombreLote(r.lote_id), fecha: r.carencia_hasta, dias: diasEntre(hoyISO, r.carencia_hasta), producto: r.producto_nombre });
      if (r.proxima_fecha) {
        const dd = diasEntre(hoyISO, r.proxima_fecha);
        if (dd >= -3 && dd <= 7) out.push({ tipo: "recordatorio", lote_id: r.lote_id, lote: nombreLote(r.lote_id), fecha: r.proxima_fecha, dias: dd, actividad: r.actividad, producto: r.producto_nombre });
      }
    });
    // solo la carencia más larga por lote
    const car = {};
    out.filter((a) => a.tipo === "carencia").forEach((a) => { if (!car[a.lote_id] || car[a.lote_id].fecha < a.fecha) car[a.lote_id] = a; });
    return Object.values(car).concat(out.filter((a) => a.tipo === "recordatorio").sort((a, b) => a.dias - b.dias));
  }

  // ---------------- grupo de resistencia según IRAC / FRAC / HRAC (clasificaciones oficiales por modo de acción; no editable)
  const CLAS_RESIST = [
    // [patrón del ingrediente activo, ente, código]
    [/lambda|cihalotr|cyhalothr/, "IRAC", "3A"], [/cipermetr|cypermethr/, "IRAC", "3A"],
    [/tiametox|thiametox/, "IRAC", "4A"], [/clorantranil|chlorantranil/, "IRAC", "28"], [/abamect/, "IRAC", "6"],
    [/azadirac/, "IRAC", "UN"], [/profenof|diazin|clorpirif|chlorpyrif|malat/, "IRAC", "1B"], [/tiocicl|thiocycl/, "IRAC", "14"],
    [/sulflur/, "IRAC", "13"], [/emamectin/, "IRAC", "6"], [/diafentiur|diafenthiur/, "IRAC", "12A"], [/lufenur/, "IRAC", "15"],
    [/ciromaz|cyromaz/, "IRAC", "17"], [/acefat|acephat/, "IRAC", "1B"], [/foxim|phoxim/, "IRAC", "1B"], [/thuringiensis/, "IRAC", "11A"],
    [/isociclos|isocyclos/, "IRAC", "30"], [/ciantranil|cyantranil/, "IRAC", "28"],
    [/imidacl/, "IRAC", "4A"], [/tiodicarb|thiodicarb/, "IRAC", "1A"], [/flonicam/, "IRAC", "29"], [/tetradif/, "IRAC", "12D"], [/propargit/, "IRAC", "12C"], [/bifenaz/, "IRAC", "20D"], [/cyenopyr|cienopir/, "IRAC", "25A"],
    [/cobre|copper/, "FRAC", "M01"], [/clorotal|chlorothal/, "FRAC", "M05"], [/thiram|tiram/, "FRAC", "M03"], [/captan/, "FRAC", "M04"],
    [/difenocon|propicon|epoxicon|tebucon/, "FRAC", "3"], [/azoxistrob|azoxystrob|piraclostrob|pyraclostrob/, "FRAC", "11"],
    [/metalax|mefenox/, "FRAC", "4"], [/boscal|carboxin/, "FRAC", "7"], [/tiabend|thiabend/, "FRAC", "1"], [/ciprodin|cyprodin/, "FRAC", "9"],
    [/kasug/, "FRAC", "24"], [/fluazinam/, "FRAC", "29"], [/ciprocon|cyprocon|penconaz/, "FRAC", "3"], [/isopyraz|isopiraz|pidiflumet|pydiflumet/, "FRAC", "7"],
    [/mandipropam/, "FRAC", "40"], [/fludioxon/, "FRAC", "12"], [/cimoxan|cymoxan/, "FRAC", "27"], [/mancozeb/, "FRAC", "M03"], [/fosetil|fosetyl/, "FRAC", "P07"],
    [/azufre|\bsulfur\b/, "FRAC", "M02"], [/fenpropid/, "FRAC", "5"], [/etridiaz/, "FRAC", "14"],
    [/oxat[h]?iapiprol/, "FRAC", "49"], [/subtilis/, "FRAC", "BM02"], [/pentacloronitro|quintoc|pcnb/, "FRAC", "14"],
    [/metaldeh/, null, "Molusquicida: sin grupo IRAC"],
    [/glufos/, "HRAC", "10"], [/metolacl|pretilacl/, "HRAC", "15"], [/atrazin/, "HRAC", "5"], [/oxifluorf|oxyfluorf/, "HRAC", "14"],
    [/isoxaflut/, "HRAC", "27"], [/tiencarbaz|thiencarbaz/, "HRAC", "2"],
    [/metsulf|bispyrib|bispirib/, "HRAC", "2"], [/ametrin/, "HRAC", "5"], [/propanil/, "HRAC", "5"], [/diquat/, "HRAC", "22"], [/glifos|glyphos/, "HRAC", "9"], [/paraquat/, "HRAC", "22"], [/nicosulf/, "HRAC", "2"], [/2,?4[- ]?d\b|2,4 dim|2,4-d/, "HRAC", "4"],
  ];
  const CAT_PLAGUICIDA = /insectic|acaric|cebo|fungic|desinfecc|herbic|bactericida|nematic/i;
  // Devuelve { grupo, aplica, faltan } — grupo: "IRAC 3A + 4A" / "FRAC 7 + M03"; faltan: componentes sin clasificar
  function grupoResistencia(ia, categoria) {
    const aplica = categoria ? CAT_PLAGUICIDA.test(categoria) : true;
    if (!aplica) return { grupo: null, aplica: false, faltan: [] };
    const txt = String(ia || "").trim();
    if (!txt) return { grupo: null, aplica: true, faltan: ["(sin ingrediente activo)"] };
    const partes = txt.split(/\s*\+\s*/).filter(Boolean), porEnte = {}, orden = [], faltan = [];
    partes.forEach((p) => {
      const n = p.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      const m = CLAS_RESIST.find(([re]) => re.test(n));
      if (!m) { faltan.push(p); return; }
      const ente = m[1] || "";
      if (!porEnte[ente]) { porEnte[ente] = []; orden.push(ente); }
      if (!porEnte[ente].includes(m[2])) porEnte[ente].push(m[2]);
    });
    const grupo = orden.length ? orden.map((e) => (e ? e + " " : "") + porEnte[e].join(" + ")).join(" · ") : null;
    return { grupo, aplica: true, faltan };
  }

  // ---------------- clasificación agronómica de plagas (aparato bucal) y enfermedades (clase del hongo, taxonomía clásica)
  // Cada clase define los grupos químicos que suelen ser funcionales. c = código del grupo tal como aparece en el
  // campo "grupo" del producto (IRAC/FRAC); ia = patrón del ingrediente activo cuando no hay código.
  const G = (c, n, ia) => ({ c, n, ia });
  const CLASES = {
    "Masticador": { tipo: "plaga", resumen: "Muerde, corta y tritura el tejido con mandíbulas.",
      control: "Funcionan mejor los insecticidas de contacto y de ingestión aplicados sobre el órgano que come.",
      grupos: [G("IRAC 28", "Diamidas"), G("IRAC 5", "Espinosinas"), G("IRAC 6", "Avermectinas (emamectina, abamectina)"), G("IRAC 22A", "Oxadiazinas (indoxacarb)"),
        G("IRAC 30", "Meta-diamidas e isoxazolinas"), G("IRAC 3A", "Piretroides"), G("IRAC 1B", "Organofosforados"), G("IRAC 13", "Desacopladores (sulfluramida, clorfenapir)"),
        G("IRAC 2B", "Fenilpirazoles (fipronil)"), G("IRAC 1A", "Carbamatos"), G("IRAC 4A", "Neonicotinoides (contacto e ingestión)"), G("IRAC 14", "Nereistoxinas (tiociclam)"), G("IRAC UN", "Botánicos (azadiractina)")] },
    "Masticador-lamedor": { tipo: "plaga", resumen: "Raspa el tejido con mandíbulas y lame los jugos que brotan.",
      control: "No succiona savia, por eso los sistémicos actúan poco: funcionan mejor los de contacto e ingestión sobre botones, flores y frutos.",
      grupos: [G("IRAC 5", "Espinosinas (spinosad, spinetoram)"), G("IRAC 6", "Avermectinas (abamectina)"), G("IRAC 14", "Nereistoxinas (tiociclam)"), G("IRAC 4A", "Neonicotinoides (contacto e ingestión)"),
        G("IRAC 3A", "Piretroides"), G("IRAC 1B", "Organofosforados"), G("IRAC UN", "Botánicos (azadiractina, repelente)")] },
    "Picador-chupador": { tipo: "plaga", resumen: "Clava un estilete en el tejido y succiona la savia o los jugos.",
      control: "Funcionan los sistémicos y translaminares que viajan en la savia; los de contacto ayudan a bajar la población.",
      grupos: [G("IRAC 4A", "Neonicotinoides (sistémicos)"), G(null, "Diamidas sistémicas (ciantraniliprol)", /ciantranil|cyantranil/), G(null, "Avermectinas (abamectina, translaminar)", /abamect/),
        G("IRAC 4C", "Sulfoximinas (sulfoxaflor)"), G("IRAC 29", "Flonicamid"), G("IRAC 9B", "Piridinas azometinas (pimetrozina)"), G("IRAC 23", "Ácidos tetrónicos (spirotetramat)"),
        G("IRAC 12A", "Diafentiurón"), G("IRAC 1B", "Organofosforados (acefato, dimetoato)"), G("IRAC 3A", "Piretroides (contacto)")] },
    "Picador-chupador (quelíceros)": { tipo: "plaga", resumen: "Ácaro: perfora las células con quelíceros en forma de estilete y succiona su contenido.",
      control: "Necesita acaricidas específicos. Evita piretroides solos: pueden aumentar los ácaros.",
      grupos: [G("IRAC 20D", "Bifenazato"), G("IRAC 25A", "Beta-cetonitrilos (cienopirafén)"), G("IRAC 12C", "Propargite"), G("IRAC 12D", "Tetradifón"),
        G(null, "Avermectinas (abamectina)", /abamect/), G("IRAC 21A", "METI (piridabén, fenpiroximato)"), G("IRAC 23", "Ácidos tetrónicos (spiromesifén)"), G("IRAC 10A", "Hexitiazox / clofentezina"),
        G("IRAC 10B", "Etoxazol"), G("IRAC 12B", "Organoestánnicos"), G("FRAC M02", "Azufre (acción acaricida)")] },
    "Picador-chupador (estilete)": { tipo: "plaga", resumen: "Nematodo: perfora las células de la raíz con un estilete y succiona su contenido.",
      control: "Se controla con nematicidas al suelo o productos con acción nematicida, junto con materia orgánica y biológicos.",
      grupos: [G(null, "Carbamatos nematicidas (oxamil, carbofurán)", /oxamil|oxamyl|carbofur/), G(null, "Organofosforados nematicidas (etoprofos, fenamifós, cadusafós)", /etoprof|ethoprop|fenamif|cadusaf|terbuf|fostiaz/),
        G(null, "Avermectinas (abamectina)", /abamect/),
        G(null, "Fluopyram (SDHI nematicida)", /fluopyr/), G(null, "Biológicos (Paecilomyces, Purpureocillium)", /paecilom|purpureoc/)] },
    "Raspador (rádula)": { tipo: "plaga", resumen: "Molusco: raspa el tejido tierno con la rádula, una lengua con dientecillos.",
      control: "Los insecticidas comunes no funcionan: se usan cebos molusquicidas.",
      grupos: [G(null, "Metaldehído", /metaldeh/), G(null, "Fosfato férrico", /fosfato ferric|ferric phosph/), G(null, "Carbamatos molusquicidas (metiocarb)", /metiocarb|methiocarb/), G("IRAC 14", "Nereistoxinas (tiociclam, efecto de contacto)")] },

    "Oomiceto": { tipo: "enfermedad", resumen: "Lanchas: falsos hongos que avanzan muy rápido con lluvia, mucha humedad y clima fresco.\n• Qué se ve: manchas grandes, irregulares, verde oscuro a café y con aspecto mojado. En mildiu, manchas amarillas por el haz, a menudo angulares porque las frenan las nervaduras.\n• Seña clave: moho blanco a grisáceo en el envés, en el borde de la lesión, sobre todo por la mañana.\n• Ejemplos: Phytophthora, Pythium, mildiu velloso.\n• No confundir con el oídio, que es un polvo blanco sobre la hoja sin aspecto mojado.\nSon las diferencias más comunes; hay excepciones.",
      control: "Metalaxil (fenilamidas) tiene excelente actividad; fosfonatos (fosetil-Al), carbamatos (propamocarb) y cimoxanil son específicos para oomicetos; las estrobilurinas tienen buena actividad. Los inhibidores del ergosterol (triazoles, FRAC 3), los bencimidazoles (FRAC 1) y la mayoría de carboxamidas (FRAC 7) no lo controlan, porque el oomiceto no tiene ergosterol.",
      grupos: [G("FRAC 4", "Fenilamidas (metalaxil)"), G("FRAC 40", "Amidas CAA (dimetomorf, mandipropamid)"), G("FRAC 49", "Oxatiapiprolina"),
        G("FRAC 27", "Cianoacetamida-oximas (cimoxanil)"), G("FRAC P07", "Fosfonatos (fosetil-Al), sistemia hacia la raíz"), G("FRAC 28", "Carbamatos (propamocarb)"),
        G("FRAC 43", "Benzamidas (fluopicolide)"), G("FRAC 21", "QiI (ciazofamida)"),
        G("FRAC 45", "QoSI (ametoctradina)"), G("FRAC 11", "Estrobilurinas (azoxistrobina, piraclostrobina)"), G("FRAC 29", "Fluazinam"),
        G(null, "Etridiazol (FRAC 14, al suelo)", /etridiaz/)] },
    "Ascomiceto": { tipo: "enfermedad", resumen: "Oídios o polvos: la seña principal es el moho o polvo blanco a la vista.\n• Oídio: polvo blanco en manchas redondas sobre hojas, brotes, flores o frutos, casi siempre por el haz; se desprende al pasar el dedo y luego la hoja amarillea. No necesita que la hoja esté mojada.\n• Sclerotinia: moho blanco algodonoso con bolitas negras (esclerocios) y pudrición blanda.\n• Monilia del cacao: polvo blanco a crema sobre la mazorca (en campo se maneja como oídio o polvo).\n• No confundir con lanchas, cuyo moho sale por el envés junto a una lesión mojada.\nSon las diferencias más comunes; hay excepciones.",
      control: "Los inhibidores del ergosterol (triazoles, FRAC 3) tienen excelente actividad y acción curativa hasta unos 4 días después de la infección; las estrobilurinas y los bencimidazoles también son eficientes. Los multisitio (mancozeb, clorotalonil, captan, cobre) protegen antes de la infección. Rota modos de acción para evitar resistencia.",
      grupos: [G("FRAC 3", "Triazoles (difenoconazol, propiconazol, tebuconazol)"), G("FRAC 11", "Estrobilurinas"), G("FRAC 7", "Carboxamidas SDHI (boscalid, fluxapiroxad)"),
        G("FRAC 1", "Bencimidazoles (tiabendazol, carbendazim)"), G("FRAC 9", "Anilinopirimidinas (ciprodinil)"), G("FRAC 12", "Fenilpirroles (fludioxonil)"),
        G("FRAC 5", "Aminas (spiroxamina, fenpropidin)"), G("FRAC 2", "Dicarboximidas (iprodiona)"), G("FRAC 17", "Hidroxianilidas (fenhexamida)"), G("FRAC 29", "Fluazinam"),
        G("FRAC BM02", "Biológicos (Bacillus subtilis)")] },
    "Deuteromiceto": { tipo: "enfermedad", especiales: "Botrytis, Fusarium y Rhizoctonia se manejan como deuteromicetos especiales: no siguen la recomendación general de grupos químicos ni se tratan con triazoles; responden a ingredientes activos específicos. Botrytis: fenhexamida, ciprodinil, fludioxonil, iprodiona y boscalid. Fusarium: tiabendazol, carbendazim, tiofanato metil, procloraz (imidazol) y fludioxonil. Rhizoctonia: PCNB, carboxin, flutolanil y azoxistrobina.", resumen: "Manchas foliares: afectaciones secas que suelen empezar en hojas viejas y avanzan más despacio que las lanchas.\n• Qué se ve: manchas pequeñas, café a negras, redondas u ovaladas, muchas con halo amarillo.\n• Seña clave: anillos concéntricos (tiro al blanco) en Alternaria; no hay moho blanco, a veces puntos negros en el centro.\n• Ejemplos: Alternaria, Colletotrichum, Cercospora, Septoria y Sigatoka.\n• No confundir con lanchas (mojadas e irregulares) ni con royas (pústulas que sueltan polvo).\nClasificación práctica de campo, con excepciones.",
      control: "Manchas foliares: triazoles y estrobilurinas, con multisitio para rotar; no usar bencimidazoles en antracnosis ni Alternaria. Botrytis: fenhexamida, ciprodinil, fludioxonil, iprodiona, boscalid. Fusarium: tiabendazol, carbendazim o tiofanato metil, procloraz (imidazol) y fludioxonil. Rhizoctonia: PCNB, carboxin o flutolanil y azoxistrobina. Los bencimidazoles son eficientes para deuteromicetos, pero generan resistencia: rota grupos, sobre todo con Botrytis.",
      grupos: [G("FRAC 3", "Triazoles (difenoconazol, propiconazol, tebuconazol)"), G("FRAC 1", "Bencimidazoles (tiabendazol, carbendazim)"), G(null, "Imidazoles (procloraz, para Fusarium)", /procloraz|prochloraz/), G("FRAC 7", "Carboxamidas SDHI (boscalid, fluopyram, carboxin, flutolanil)"), G("FRAC 12", "Fenilpirroles (fludioxonil)"),
        G("FRAC 9", "Anilinopirimidinas (ciprodinil, pirimetanil)"), G("FRAC 17", "Hidroxianilidas (fenhexamida)"),
        G("FRAC 2", "Dicarboximidas (iprodiona)"), G(null, "Hidrocarburos aromáticos (PCNB / quintoceno, al suelo)", /pentacloronitro|quintoceno|pcnb/), G("FRAC 11", "Estrobilurinas (azoxistrobina)"), G("FRAC 29", "Fluazinam"), G("FRAC 24", "Kasugamicina (con cobre)"), G("FRAC BM02", "Biológicos (Bacillus subtilis)")] },
    "Basidiomiceto": { tipo: "enfermedad", resumen: "Royas y carbones: la seña principal es un polvo de color que sale del tejido.\n• Roya: pústulas (granitos levantados) anaranjadas, rojizas o café, sobre todo en el envés, con un punto amarillo por el haz; al pasar el dedo queda polvo color óxido.\n• Carbón (Ustilago): agallas o tumores que revientan y sueltan polvo negro.\n• No confundir con manchas foliares, que son planas y no sueltan polvo de color.\nSon las diferencias más comunes; hay excepciones.",
      control: "Estrobilurinas e inhibidores del ergosterol (triazoles) son los sistémicos más activos; las carboxamidas (carboxin, oxicarboxin) son selectivas para basidiomicetos como royas y carbones. Los cobres y el clorotalonil protegen la mazorca o el tejido antes de la infección. Los bencimidazoles no son eficientes en esta clase.",
      grupos: [G("FRAC 11", "Estrobilurinas (azoxistrobina, piraclostrobina)"), G("FRAC 3", "Triazoles (tebuconazol, propiconazol, difenoconazol)"), G("FRAC 5", "Morfolinas y aminas (spiroxamina, fenpropimorf)"), G("FRAC 7", "Carboxamidas SDHI (carboxin, flutolanil)")] },
    "Bacteria": { tipo: "enfermedad", resumen: "No es un hongo: es una bacteria que entra por heridas y aberturas y se multiplica con humedad y calor.",
      control: "Los fungicidas no la controlan. Funcionan los cobres y los antibióticos agrícolas, junto con eliminar el tejido enfermo y desinfectar herramientas.",
      grupos: [G("FRAC 24", "Kasugamicina"), G("FRAC 25", "Estreptomicina"), G("FRAC 41", "Oxitetraciclina"), G("FRAC M01", "Cobres"), G("FRAC BM02", "Biológicos (Bacillus subtilis)")] },
    "Amplio espectro (multisitio)": { tipo: "enfermedad", resumen: "Protección preventiva contra hongos de todas las clases.",
      control: "Los multisitio actúan en varios puntos de la célula del hongo: casi no generan resistencia y sirven de base para rotar con los sistémicos.",
      grupos: [G("FRAC M05", "Clorotalonil"), G("FRAC M03", "Ditiocarbamatos (mancozeb)"), G("FRAC M04", "Ftalimidas (captan)"), G("FRAC M01", "Cobres"), G("FRAC M02", "Azufre")] },
    "No selectivo (control total)": { tipo: "maleza", resumen: "Herbicidas que eliminan toda la vegetación que tocan: se aplican dirigidos a las calles, sin mojar el cultivo.",
      control: "Rota entre sistémicos (glifosato) y de contacto (glufosinato, paraquat, diquat). Usa pantalla o campana y nunca toques tallos ni hojas del cultivo.",
      grupos: [G("HRAC 9", "Glicinas (glifosato, sistémico)"), G("HRAC 10", "Glufosinato (contacto)"), G("HRAC 22", "Bipiridilos (paraquat, diquat; contacto)")] },
    "Hoja ancha": { tipo: "maleza", resumen: "Malezas dicotiledóneas: hojas anchas con nervaduras en red.",
      control: "Herbicidas selectivos para hoja ancha, aplicados dirigidos. Revisa en la etiqueta que el cultivo tolere el producto.",
      grupos: [G("HRAC 4", "Auxinas sintéticas (2,4-D)"), G("HRAC 14", "Inhibidores PPO (oxifluorfén)"), G(null, "Triazinas (ametrina)", /ametrin/), G(null, "Inhibidores ALS (metsulfurón)", /metsulf/)] },
    "Gramíneas": { tipo: "maleza", resumen: "Pastos: hojas angostas con nervaduras paralelas y tallos con nudos.",
      control: "Graminicidas selectivos o preemergentes para pastos. Revisa en la etiqueta que el cultivo tolere el producto.",
      grupos: [G("HRAC 1", "Inhibidores ACCasa (fluazifop, cletodim)"), G(null, "Inhibidores ALS (nicosulfurón)", /nicosulf/), G(null, "Cloroacetamidas (S-metolacloro, preemergente)", /metolacl/)] },
  };
  const OPC_CLASE = { plaga: Object.keys(CLASES).filter((k) => CLASES[k].tipo === "plaga"), enfermedad: Object.keys(CLASES).filter((k) => CLASES[k].tipo === "enfermedad"), maleza: Object.keys(CLASES).filter((k) => CLASES[k].tipo === "maleza") };
  // "Oomiceto + Deuteromiceto" → varias clases. Taxonomía actual; Botrytis, Fusarium y Rhizoctonia se mantienen como Deuteromicetos
  // ---------------- búsqueda por plaga, enfermedad o clase de hongo en el portafolio: qué clase es y en qué orden de
  // eficiencia van los grupos. "orden" (opcional) reemplaza el orden de la clase para plagas muy específicas.
  // manchas foliares y afectaciones secas: se tratan con los mismos grupos que antes (triazoles, estrobilurinas…)
  const MANCHAS = ["FRAC 3", "FRAC 11", "FRAC 7", "FRAC 1", "FRAC 9", "FRAC 12", "FRAC 2", "FRAC 29", "FRAC BM02"];
  const BUSCA_CLASE = [
    // enfermedades: géneros, especies y nombres comunes → clase del aplicativo (Botrytis, Fusarium y Rhizoctonia como Deuteromicetos)
    { re: /\boomicet|\boomycet|pseudohongo|phytophthora|pythium|peronospora|plasmopara|bremia|pseudoperonospora|albugo|mildiu velloso|mildeo velloso|mazorca negra|pudricion parda|lancha|tizon tardio|gota\b|damping|mal del talluelo/, clase: "Oomiceto" },
    { re: /botrytis|moho gris/, clase: "Deuteromiceto", orden: ["FRAC 9", "FRAC 12", "FRAC 17", "FRAC 7", "FRAC 2", "FRAC 11", "FRAC 1"], solo: true, noOom: true },
    { re: /rhizoctonia|thanatephorus/, clase: "Deuteromiceto", orden: ["Hidrocarburos aromáticos (PCNB / quintoceno, al suelo)", "FRAC 7", "FRAC 11", "FRAC 12", "FRAC 1"], solo: true, noOom: true },
    { re: /deuteromicet|deuteromycet|deutero|imperfect|fusarium|fusariosis|punto rojo|mal de panama|marchitez vascular|pudricion basal|pie negro/, clase: "Deuteromiceto", solo: true, noOom: true, orden: ["FRAC 1", "Imidazoles (procloraz, para Fusarium)", "FRAC 7", "FRAC 12", "FRAC 9", "FRAC 11", "FRAC 29", "FRAC BM02"] },
    { re: /monilia|moniliophthora roreri|moniliasis/, clase: "Ascomiceto", solo: true, orden: ["FRAC 11", "FRAC 3", "FRAC 7"] },
    { re: /sigatoka|pseudocercospora|mycosphaerella (fijiensis|musicola)/, clase: "Deuteromiceto", solo: true, orden: ["FRAC 3", "FRAC 5", "FRAC 9", "FRAC 7", "FRAC 11", "FRAC 1", "FRAC BM02"] },
    { re: /ojo de gallo|mycena citricolor/, clase: "Deuteromiceto", solo: true, orden: ["FRAC 3", "FRAC 11"] },
    { re: /antracnosis|colletotrichum|glomerella|alternaria|cercospora|septoria|helminthosporium|bipolaris|stemphylium|phyllosticta|cladosporium|curvularia|corynespora|exserohilum|turcicum|phyllachora|mancha de asfalto|tizon foliar|ojo de pollo|mancha foliar|ascochyta|phoma|mycosphaerella|pyricularia|magnaporthe|pestalotiopsis/, clase: "Deuteromiceto", solo: true, orden: MANCHAS },
    { re: /basidiomicet|basidiomycet|basidio|roya|hemileia|puccinia|uromyces|phragmidium|melampsora/, clase: "Basidiomiceto" },
    { re: /sclerotium|athelia/, clase: "Basidiomiceto", solo: true, orden: ["FRAC 11", "FRAC 3", "FRAC 7", "Hidrocarburos aromáticos (PCNB / quintoceno, al suelo)"] },
    { re: /escoba de bruja|ustilago|carbon\b|ceratobasidium|mal de hilachas|marasmius|crinipellis|corticium|mal rosado/, clase: "Basidiomiceto", solo: true, orden: ["FRAC 11", "FRAC 3", "FRAC 7"] },
    { re: /ascomicet|ascomycet|oidio|oidium|erysiphe|sphaerotheca|leveillula|cenicilla|mildiu polvoso|sclerotinia|moho blanco|monilinia|lasiodiplodia|botryodiplodia|botryosphaeria|neofusicoccum|neoscytalidium|diplodia|stenocarpella|acremonium|verticillium|ceratocystis|mal del machete|diplocarpon|capnodium|fumagina|venturia|sarna|nectria|trichothecium/, clase: "Ascomiceto" },
    { re: /bacteri|erwinia|pectobacterium|dickeya|xanthomonas|pseudomonas|ralstonia|moko|clavibacter|agrobacterium|pudricion blanda|chancro bacteriano/, clase: "Bacteria" },
    // plagas: nombres comunes y géneros → tipo de aparato bucal
    { re: /acaro|aranita|arana roja|arañita|tetranychus|polyphagotarsonemus|eriofido|phyllocoptruta|brevipalpus|oligonychus/, clase: "Picador-chupador (quelíceros)" },
    { re: /nematod|meloidogyne|radopholus|pratylenchus|helicotylenchus|agallas en raiz/, clase: "Picador-chupador (estilete)" },
    { re: /babosa|caracol|molusco|limax|sarasinula/, clase: "Raspador (rádula)" },
    { re: /trips|thrips|frankliniella|selenothrips/, clase: "Masticador-lamedor" },
    { re: /hormiga arriera|arriera|\batta\b|acromyrmex|cortadora/, clase: "Masticador", orden: ["IRAC 13", "IRAC 2B", "IRAC 1B", "IRAC 3A"] },
    // mosca del botón floral de la pitahaya (Dasiops, Lonchaeidae): criterio agronómico del asesor (dic 2026): en botones tempranos y de forma
    // preventiva van primero los translaminares y sistémicos: diamidas (ciantraniliprol), espinosinas y neonicotinoides; luego avermectinas,
    // piretroides y organofosforados (estos últimos sobre todo como cebo para el adulto)
    { re: /mosca del boton|mosca de(l)? (los )?botones|dasiops|lonchae/, clase: "Masticador", orden: ["IRAC 28", "IRAC 5", "IRAC 4A", "IRAC 6", "IRAC 3A", "IRAC 1B"] },
    { re: /avispa|muruja|polybia|trigona/, clase: "Masticador-lamedor", orden: ["IRAC 3A", "IRAC 1B", "IRAC 14", "IRAC 4A", "IRAC 6"] },
    { re: /hormiga|solenopsis|comejen|termita/, clase: "Masticador", orden: ["IRAC 3A", "IRAC 1B", "IRAC 4A", "IRAC 2B", "IRAC 13", "IRAC 14"] },
    { re: /moscas? blancas?|bemisia|trialeurodes|aleurodido|pulgon|afido|aphis|myzus|cochinilla|planococcus|dysmicoccus|pseudococcus|escama|queresa|chinche|monalonion|leptoglossus|chicharrita|empoasca|salivazo|psilido|diaphorina|mosquilla|chupador/, clase: "Picador-chupador" },
    { re: /gusano|oruga|larva|cogollero|spodoptera|helicoverpa|heliothis|tuta|polilla|minador|liriomyza|leucoptera|barrenador|diatraea|perforador|broca|hypothenemus|gallina ciega|phyllophaga|grillo|picudo|cosmopolites|rhynchophorus|metamasius|cucarron|escarabajo|langosta|saltamontes|tierrero|trozador|agrotis|defoliador|masticador|crisomelido|diabrotica|lorito|vaquita|mosca de la fruta|anastrepha|ceratitis/, clase: "Masticador" },
  ];
  const quitarTildes = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // escritura parecida: Phytophthora = fitoftora, Botrytis = botritis, Pyricularia = piricularia, Xanthomonas = xantomonas,
  // Colletotrichum = coletotricum: se comparan sin ph/th/y/k/z ni letras dobles
  const fonetica = (x) => quitarTildes(x).replace(/ph/g, "f").replace(/th/g, "t").replace(/rh/g, "r").replace(/ch(?=[aou])/g, "c").replace(/y/g, "i").replace(/k/g, "c").replace(/z/g, "s").replace(/([a-z])\1+/g, "$1");
  BUSCA_CLASE.forEach((b) => { b.rf = new RegExp(fonetica(b.re.source)); b.rw = new RegExp("(?<![a-z])(?:" + b.rf.source + ")"); }); // rw: el término debe empezar al inicio de una palabra («blanca» no es «lancha»)
  // términos en inglés (enfermedades y plagas) → como se buscan en la app
  const EN_ES = [["(?:o[ií]dos?|odio|oideo|o idio)", "oidio"], ["late blight", "lancha"], ["early blight", "alternaria"], ["downy mildew", "mildiu velloso"], ["powdery mildew", "oidio"], ["gr[ae]y mou?ld", "botrytis"], ["white mou?ld", "moho blanco"],
    ["anthracnose", "antracnosis"], ["(?:mildiu|mildeo)(?! (?:velloso|polvoso))", "mildiu velloso"], ["(apple |citrus )?scab", "sarna"], ["ro[ñn]a", "sarna"], ["black rot", "pudricion negra"], ["wilt", "marchitez"], ["blast", "pyricularia"], ["canker", "cancer"], ["rusts?", "roya"], ["(corn )?smut", "carbon"], ["leaf ?spots?", "mancha foliar"], ["black sigatoka", "sigatoka negra"], ["frosty pod( rot)?", "monilia"], ["witches.? ?broom", "escoba de bruja"],
    ["black pod( rot)?", "mazorca negra"], ["damping[ -]off", "damping"], ["fusarium wilt", "fusarium"], ["root rot", "pudricion radicular"], ["soft rot", "pudricion blanda"], ["bacterial", "bacteria"],
    ["white ?fl(y|ies)", "mosca blanca"], ["aphids?", "pulgon"], ["mealy ?bugs?", "cochinilla"], ["(spider )?mites?", "acaro"], ["(fall )?army ?worm", "cogollero"], ["cut ?worm", "trozador"], ["(stem )?borers?", "barrenador"],
    ["leaf ?miners?", "minador"], ["caterpillars?", "oruga"], ["weevils?", "picudo"], ["root[ -]knot( nematodes?)?", "nematodos"], ["nematodes?", "nematodos"], ["slugs?", "babosa"], ["snails?", "caracol"],
    ["(leaf ?cutt(er|ing) )ants?", "hormiga arriera"], ["ants?", "hormiga"], ["fruit ?fl(y|ies)", "mosca de la fruta"], ["(white )?grubs?", "gallina ciega"], ["leaf ?hoppers?", "chicharrita"], ["stink ?bugs?", "chinche"]]
    .map(([en, es]) => [new RegExp("\\b(?:" + en + ")\\b", "gi"), es]);
  const traducir = (texto) => EN_ES.reduce((t, [re, es]) => t.replace(re, es), String(texto || ""));
  function claseDeBusqueda(texto) {
    texto = traducir(texto);
    if (String(texto || "").trim().length < 4) return null;
    const t = fonetica(texto).trim();
    let x = BUSCA_CLASE.find((b) => b.rw.test(t)), termino = x ? t.match(x.rw)[0] : null;
    if (!x) { // nombres científicos con un error de escritura (fusariun, moniliopthora, sclerotina)
      const ws = t.split(/[^a-z]+/).filter((w) => w.length >= 6);
      let mejor = 9;
      for (const b of BUSCA_CLASE) {
        const alt = b.rf.source.split("|").map((a) => a.replace(/\\b/g, "")).filter((a) => /^[a-z]{6,}$/.test(a));
        ws.forEach((w) => alt.forEach((a) => { const d = a[0] === w[0] ? distancia(w, a) : 9;
          if (d <= (a.length >= 9 ? 2 : 1) && d < mejor) { mejor = d; x = b; termino = w; } }));
      }
      if (!x) return null;
    }
    const gf = CLASES[x.clase].grupos, es = (g, c) => g.c === c || g.n === c;
    const orden = x.orden ? x.orden.map((c) => gf.find((g) => es(g, c)) || G(c, NOMBRE_GRUPO[c] || c)).concat(x.solo ? [] : gf.filter((g) => !x.orden.some((c) => es(g, c)))) : gf;
    const quitar = new Set(EXCLUSIONES.filter((e) => new RegExp(fonetica(e.patron.source)).test(t)).flatMap((e) => e.quitar));
    return { clase: x.clase, grupos: orden.filter((g) => !quitar.has(g.c)).map((g) => x.noOom ? Object.assign({}, g, { noOom: true }) : g), termino, propio: !!x.orden };
  }
  // ---------------- "¿Qué problema tienes?" (inicio del agricultor): interpreta lo que escribe y lo lleva a los manuales
  const PALABRAS_VACIAS = new Set("el la los las un una unos unas de del en mi mis tu y o a al con para por que se me hay tengo tiene tienen problema problemas cultivo cultivos planta plantas mata matas finca lote como hago hacer controlar control combatir eliminar quitar curar ataque atacando atacan esta estan muy mucho mucha sale salen".split(" "));
  const raiz = (w) => w.length > 4 ? w.replace(/(es|s)$/, "") : w;
  function distancia(a, b) { // Levenshtein, para errores al escribir (monilla → monilia)
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  const parecida = (w, v) => { if (w === v) return true; if (w.length >= 4 && v.length >= 4 && (v.startsWith(w) || w.startsWith(v))) return true;
    return w.length >= 5 && w[0] === v[0] && distancia(w, v) <= (w.length >= 8 ? 2 : 1); };
  const palabras = (t) => fonetica(t).replace(/[^a-z0-9ñ ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w)).map(raiz);
  // ---------------- requerimiento de N, P₂O₅ y K₂O por etapa → cuántos sacos de cada fertilizante al suelo
  // fórmula del producto al inicio de la concentración: «12-24-12-7S», «15,5-0-0+26(CaO)», «46-0-0»
  function npkDe(p) {
    const m = String((p && (p.concentracion || p.ingrediente_activo)) || "").match(/^\s*(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)/);
    if (!m) return null; const v = m.slice(1).map((x) => Number(x.replace(",", ".")));
    return v.some((x) => x > 0) ? { n: v[0], p: v[1], k: v[2] } : null;
  }
  // azufre (S %) en la concentración: «-22S», «+24(S)», «6S»; el sulfato «46(SO4)» se pasa a S (× 0,334)
  function azufreDe(p) {
    const t = String((p && p.concentracion) || ""); let s = 0;
    const m = t.match(/(\d+(?:[.,]\d+)?)\s*\(?\s*S\s*\)?(?![A-Za-z0-9])/); if (m) s = Number(m[1].replace(",", "."));
    else { const o = t.match(/(\d+(?:[.,]\d+)?)\s*\(?\s*SO4/); if (o) s = Number(o[1].replace(",", ".")) * 32.06 / 96.06; }
    return s || 0;
  }
  const kgSacoDe = (p) => { const pres = (p.presentaciones || []).filter((x) => (x.unidad || "g") === "g" && num(x.cantidad) >= 10000).sort((a, b) => b.cantidad - a.cantidad)[0];
    return pres ? num(pres.cantidad) / 1000 : num(p.contenido) >= 10000 && (p.contenido_unidad || "g") === "g" ? num(p.contenido) / 1000 : 50; };
  // busca la combinación (hasta 3 productos, en medios sacos por hectárea) que más se acerca al requerimiento;
  // cada elemento pesa en proporción a lo que se pide. Con «preferido» (línea Solei) se prefieren esos productos
  // cuando cumplen igual de bien; a igual resultado, la que usa menos producto.
  function repartirNPK(req, productos, maxSacos) {
    const R = { n: num(req.n) || 0, p: num(req.p) || 0, k: num(req.k) || 0 }, lista = productos.filter((x) => x.npk);
    if (!lista.length || !(R.n + R.p + R.k)) return null;
    const pasos = Math.round((maxSacos || 6) * 2), escala = Math.max(R.n, R.p, R.k, 1);
    const error = (a) => ["n", "p", "k"].reduce((s, e) => s + Math.pow((a[e] - R[e]) / escala, 2) + (R[e] === 0 ? 0 : Math.pow((a[e] - R[e]) / Math.max(R[e], 1), 2) * 0.25), 0);
    let mejor = null;
    const probar = (grupo, sacos) => { const a = { n: 0, p: 0, k: 0 }; let kg = 0, kgNo = 0;
      grupo.forEach((x, i) => { const q = sacos[i] * x.kgSaco; kg += q; if (!x.preferido) kgNo += q; a.n += q * x.npk.n / 100; a.p += q * x.npk.p / 100; a.k += q * x.npk.k / 100; });
      if (!kg) return; const score = error(a) + (kgNo / kg) * 0.03;
      if (!mejor || score < mejor.score - 1e-9 || (Math.abs(score - mejor.score) < 1e-9 && kg < mejor.kg)) mejor = { score, kg, aporte: a, grupo, sacos: sacos.slice() }; };
    const combinar = (grupo) => { const sacos = grupo.map(() => 0);
      const rec = (i) => { if (i === grupo.length) return probar(grupo, sacos); for (let s = 1; s <= pasos; s++) { sacos[i] = s / 2; rec(i + 1); } }; rec(0); };
    for (let i = 0; i < lista.length; i++) { combinar([lista[i]]);
      for (let j = i + 1; j < lista.length; j++) { combinar([lista[i], lista[j]]);
        for (let k = j + 1; k < lista.length; k++) combinar([lista[i], lista[j], lista[k]]); } }
    if (!mejor) return null;
    return { aporte: mejor.aporte, kgTotal: mejor.kg, items: mejor.grupo.map((x, i) => ({ id: x.id, sacos: mejor.sacos[i], kgHa: mejor.sacos[i] * x.kgSaco })) };
  }
  // ---------------- reglas del asesor por etapa: elemento de mayor demanda y relación N:K (N ÷ K₂O)
  const REGLAS_FERT = {
    arranque:   { re: /siembra|arranque|tra[n]?splante|inicio|establec|vivero/, mayor: "p", min: 0.85, max: 1.15, ideal: 1, texto: "mayor demanda de fósforo, relación N:K 1:1" },
    engrose:    { re: /engros|llenado|maduraci/, mayor: "k", min: 1 / 5.5, max: 1 / 3, ideal: 1 / 4, texto: "mayor demanda de potasio, relación N:K de 1:3 a 1:5,5" },
    desarrollo: { re: /desarrollo|crecimiento|pencas|recuperaci|vegetativ/, mayor: "n", min: 3, max: 5, ideal: 4, texto: "mayor demanda de nitrógeno, relación N:K de 3:1 a 5:1" },
    // floración (todos los cultivos menos maíz, que tiene reglas propias; incluye formación de cormos de malanga):
    // fósforo igual o mayor que nitrógeno (con 10 % de holgura: P desde 0,9 × N); el potasio puede ser el más alto
    floracion:  { re: /flor|brotaci|producci|tuberizaci|cormo/, mayor: null, pnMin: 0.9, min: 0.5, max: 1, ideal: 1 / 1.5, texto: "fósforo igual o mayor que nitrógeno, relación N:K de 1:1 a 1:2 (mejor 1:1,5)" },
  };
  const ORDEN_REGLAS = ["arranque", "engrose", "desarrollo", "floracion"];
  // reglas propias de un cultivo (manda sobre la general)
  const REGLAS_CULTIVO = {
    // pitahaya, recuperación de plantas amarillas: nitrógeno el más presente, N:K 3:1 a 5:1 y fósforo igual o mayor que potasio (sin tope)
    // (ej. 3 : 2 : 1 o 3 : 1,5 : 1); en pantalla se muestra la relación N:P:K
    pitahaya: [
      { clave: "recuperacion_pitahaya", re: /recuperaci/, mayor: "n", min: 3, max: 5, ideal: 4, pkMin: 1, pkMax: Infinity, texto: "mayor demanda de nitrógeno, relación N:K de 3:1 a 5:1 y fósforo igual o mayor que potasio" },
    ],
    // maíz (cultivo cíclico): no lleva relación N:K fija. Cada etapa del plan ya trae su propio reparto de N, P₂O₅ y K₂O
    // (según la fisiología del maíz duro), así que la mezcla solo debe cubrir ese requerimiento (± kg por elemento).
    maiz: [
      // crecimiento vegetativo: conserva el sulfato de magnesio de las etapas críticas (antes entraba por la regla general de desarrollo)
      { clave: "maiz_vegetativo", re: /vegetativ|crecimiento|desarrollo/, porReq: true, mayor: null, min: 0.02, max: 50, ideal: 1, texto: "sigue el requerimiento de N, P₂O₅ y K₂O de la etapa (en maíz no se usa relación N:K fija)" },
      { clave: "maiz_requerimiento", re: /fertilizaci|siembra|emergencia|prefloraci|flor|llenado|panoj/, porReq: true, mayor: null, min: 0.02, max: 50, ideal: 1, texto: "sigue el requerimiento de N, P₂O₅ y K₂O de la etapa (en maíz no se usa relación N:K fija)" },
    ],
    // papa china / malanga: programa según curva de absorción (TEC, Costa Rica); igual que el maíz, manda el requerimiento de la etapa
    malanga: [
      { clave: "malanga_desarrollo", re: /desarrollo|foliar/, porReq: true, mayor: null, min: 0.02, max: 50, ideal: 1, texto: "sigue el requerimiento de N, P₂O₅ y K₂O de la etapa (según la curva de absorción; sin N:K fija)" },
      { clave: "malanga_engrose", re: /engros|cosecha/, porReq: true, mayor: null, min: 0.02, max: 50, ideal: 1, texto: "sigue el requerimiento de N, P₂O₅ y K₂O de la etapa (según la curva de absorción; sin N:K fija)" },
      { clave: "malanga_requerimiento", re: /siembra|brotaci|cormo|formaci|flor|producci|tuberizaci/, porReq: true, mayor: null, min: 0.02, max: 50, ideal: 1, texto: "sigue el requerimiento de N, P₂O₅ y K₂O de la etapa (según la curva de absorción; sin N:K fija)" },
    ],
  };
  const reglaDeEtapa = (nombre, cultivoId) => { const t = quitarTildes(nombre);
    const propia = (REGLAS_CULTIVO[cultivoId] || []).find((x) => x.re.test(t)); if (propia) return Object.assign({}, propia);
    const k = ORDEN_REGLAS.find((x) => REGLAS_FERT[x].re.test(t)); return k ? Object.assign({ clave: k }, REGLAS_FERT[k]) : null; };
  let CRITICAS = ["desarrollo", "engrose", "maiz_vegetativo", "malanga_desarrollo", "malanga_engrose", "recuperacion_pitahaya"], MG_KG = 25;
  // regla del costo: promedio máximo por saco de 50 kg de la mezcla al suelo y holgura permitida en N:K / P:K para cumplirlo
  let COSTO_TOPE = 50, COSTO_MARGEN = 0.1, TOL_KG = 15;
  // Cultivos perennes (pitahaya, cacao): sus % por etapa vienen del criterio del asesor, no de una curva de absorción. El requerimiento
  // de la etapa da solo la cantidad total (N + P₂O₅ + K₂O); el reparto sigue la relación N:K ideal de la regla (guía), cuidando que el
  // elemento mayor, P ≥ N (floración) o P ≥ K (recuperación) se cumplan. El P pedido se respeta salvo que la regla exija más.
  function repartoGuia(regla, R) {
    if (!regla || regla.porReq || !R) return R;
    const n0 = num(R.n) || 0, p0 = num(R.p) || 0, k0 = num(R.k) || 0, S = n0 + p0 + k0; if (!(S > 0) || !(regla.ideal > 0)) return R;
    const r = regla.ideal; let pMin = 0;
    if (regla.mayor === "p") pMin = Math.max(pMin, S * Math.max(r, 1) / (1 + r + Math.max(r, 1)));
    if (regla.pnMin) { const q = regla.pnMin * r / (1 + r); pMin = Math.max(pMin, S * q / (1 + q)); }
    if (regla.pkMin) { const w = regla.pkMin / (1 + r); pMin = Math.max(pMin, S * w / (1 + w)); }
    const P = Math.min(S, Math.max(p0, pMin)), rest = S - P, N = rest * r / (1 + r), K = rest / (1 + r), f = (x) => Math.round(x * 100) / 100;
    return Object.assign({}, R, { n: f(N), p: f(P), k: f(K), guia: true });
  }
  // magnesio de la garantía del producto, en % de MgO: «2Mg», «3,5Mg», «26(MgO)»
  function mgoDe(p) {
    const t = String((p && (p.concentracion || p.ingrediente_activo)) || "");
    const o = t.match(/(\d+(?:[.,]\d+)?)\s*\(?\s*MgO\s*\)?/i); if (o) return Number(o[1].replace(",", "."));
    const m = t.match(/(\d+(?:[.,]\d+)?)\s*\(?\s*Mg\s*\)?(?![A-Za-z])/); return m ? Number(m[1].replace(",", ".")) * 1.658 : 0;
  }
  // alerta de potasio frente a magnesio (antagonismo): K₂O:MgO máximo recomendado en la mezcla al suelo
  // (solo si la mezcla lleva al menos KMG_K_MIN kg/ha de K₂O: con poco potasio el antagonismo no es relevante)
  const KMG_MAX = 8, KMG_K_MIN = 40;
  function alertaKMg(a) { if (!a || !(a.k >= KMG_K_MIN)) return null; const mg = a.mgo || 0, r = mg > 0 ? a.k / mg : Infinity; return r > KMG_MAX ? { ratio: r, mgo: mg, max: KMG_MAX } : null; }
  const etapaCritica = (regla) => !!regla && CRITICAS.includes(regla.clave);
  // regla del elemento de la etapa (obligatoria, como N:K): el elemento «mayor» debe ser el más presente (empate vale) y, en
  // floración, fósforo ≥ pnMin × nitrógeno. Devuelve 0 si cumple; si no, cuánto falla (escala logarítmica)
  function fallaElemento(regla, a) {
    if (!regla) return 0; let f = 0;
    if (regla.mayor) { const m = a[regla.mayor] || 0; ["n", "p", "k"].forEach((e) => { if (e !== regla.mayor && a[e] > m + 1e-6) f += m > 0 ? Math.log(a[e] / m) : 5; }); }
    if (regla.pnMin) { const pn = a.n > 0 ? a.p / a.n : a.p > 0 ? 99 : 0; if (pn < regla.pnMin - 1e-9) f += pn > 0 ? Math.log(regla.pnMin / pn) : 5; }
    return f;
  }
  // ---- reglas editables desde el admin (ajuste «reglas_fert»): se guardan como lista y aquí se rearman
  const NOM_EL = { n: "nitrógeno", p: "fósforo", k: "potasio" };
  const txtNK = (r) => { r = Number(r); if (!isFinite(r) || r <= 0) return ""; const f = (x) => String(Math.round(x * 100) / 100).replace(".", ","); return r >= 1 ? f(r) + ":1" : "1:" + f(1 / r); };
  const textoRegla = (x) => { const a = txtNK(x.min), b = txtNK(x.max);
    return [x.mayor ? "mayor demanda de " + NOM_EL[x.mayor] : x.pnMin ? "fósforo igual o mayor que nitrógeno" + (x.pnMin < 1 ? " (P desde " + String(Math.round(x.pnMin * 100) / 100).replace(".", ",") + " × N)" : "") : "nitrógeno y potasio parejos", a && b ? (a === b ? "relación N:K " + a : "relación N:K de " + a + " a " + b) : "", x.pkMin ? (x.pkMax && isFinite(x.pkMax) ? "fósforo igual o mayor que potasio (P:K de " + txtNK(x.pkMin) + " a " + txtNK(x.pkMax) + ")" : x.pkMin === 1 ? "fósforo igual o mayor que potasio" : "P:K desde " + txtNK(x.pkMin)) : ""].filter(Boolean).join(", "); };
  const fuenteRe = (re) => re.source.split("|").join(", ");
  const reRe = (palabras) => new RegExp(String(palabras || "").split(",").map((w) => quitarTildes(w).trim()).filter(Boolean).map((w) => w.replace(/[.*+(){}^$\\|]/g, "")).join("|") || "^$");
  function reglasConfig() {
    const fila = (clave, x, cultivo) => ({ clave, cultivo: cultivo || "", palabras: fuenteRe(x.re), mayor: x.mayor || "", min: x.min, max: x.max, ideal: x.ideal, pkMin: x.pkMin || null, pkMax: x.pkMax && isFinite(x.pkMax) ? x.pkMax : null, pnMin: x.pnMin || null, porReq: !!x.porReq, magnesio: CRITICAS.includes(clave), texto: x.texto });
    return { mg_kg: MG_KG, costo_tope: COSTO_TOPE, costo_margen: COSTO_MARGEN, tol_kg: TOL_KG, reglas: Object.entries(REGLAS_CULTIVO).flatMap(([c, l]) => l.map((x) => fila(x.clave, x, c))).concat(ORDEN_REGLAS.map((k) => fila(k, REGLAS_FERT[k]))) };
  }
  function configurarReglas(cfg) {
    if (!cfg || !Array.isArray(cfg.reglas) || !cfg.reglas.length) return false;
    const ok = (x) => x && x.clave && isFinite(Number(x.min)) && isFinite(Number(x.max)) && Number(x.min) > 0 && Number(x.max) >= Number(x.min);
    const lista = cfg.reglas.filter(ok); if (!lista.length) return false;
    const arma = (x) => { const r = { re: reRe(x.palabras), mayor: x.mayor || null, min: Number(x.min), max: Number(x.max), ideal: isFinite(Number(x.ideal)) && Number(x.ideal) > 0 ? Number(x.ideal) : Math.sqrt(Number(x.min) * Number(x.max)) };
      if (Number(x.pkMin) > 0) { r.pkMin = Number(x.pkMin); r.pkMax = Number(x.pkMax) >= r.pkMin ? Number(x.pkMax) : Infinity; } // P:K sin «hasta» = sin tope
      if (Number(x.pnMin) > 0) r.pnMin = Number(x.pnMin);
      if (x.porReq) r.porReq = true;
      r.texto = String(x.texto || "").trim() || textoRegla(r); return r; };
    Object.keys(REGLAS_FERT).forEach((k) => delete REGLAS_FERT[k]); ORDEN_REGLAS.length = 0; Object.keys(REGLAS_CULTIVO).forEach((k) => delete REGLAS_CULTIVO[k]);
    lista.forEach((x) => { const r = arma(x); if (x.cultivo) (REGLAS_CULTIVO[x.cultivo] = REGLAS_CULTIVO[x.cultivo] || []).push(Object.assign({ clave: x.clave }, r)); else { REGLAS_FERT[x.clave] = r; ORDEN_REGLAS.push(x.clave); } });
    CRITICAS = lista.filter((x) => x.magnesio).map((x) => x.clave);
    if (isFinite(Number(cfg.mg_kg)) && Number(cfg.mg_kg) >= 0) MG_KG = Number(cfg.mg_kg);
    if (cfg.costo_tope !== undefined) COSTO_TOPE = Number(cfg.costo_tope) > 0 ? Number(cfg.costo_tope) : 0;   // 0 = sin regla de costo
    if (isFinite(Number(cfg.costo_margen)) && Number(cfg.costo_margen) >= 0) COSTO_MARGEN = Number(cfg.costo_margen);
    if (cfg.tol_kg !== undefined && isFinite(Number(cfg.tol_kg)) && Number(cfg.tol_kg) >= 0) TOL_KG = Number(cfg.tol_kg);   // 0 = sin regla de ajuste
    return true;
  }
  // mezcla de hasta 3 fertilizantes que suma «masa» kg/ha (en partes de 25 kg), con al menos 1 saco (50 kg) de un Soli;
  // busca que el elemento de la regla sea el mayor y que N:K quede en el rango (lo más cerca del ideal), con la menor
  // cantidad posible de productos que no son Soli
  // opts.costo (regla del costo promedio por saco): { tope ($ por saco de 50 kg), margen (0,1 = 10 % de holgura en N:K y P:K),
  // extraKg / extraCosto (sulfato de magnesio que también entra en el promedio) }. Cada producto trae «precioKg».
  // Entre las mezclas que quedan dentro de la regla con holgura y no pasan el tope, gana la técnicamente mejor;
  // si ninguna baja del tope, la más barata dentro de la holgura (marcada «excede»).
  function mezclaPorRegla(regla, masa, productos, req, opts) {
    const co = opts && opts.costo;
    const sReq = req ? (num(req.n) || 0) + (num(req.p) || 0) + (num(req.k) || 0) : 0;
    const lista = productos.filter((x) => x.npk && (!co || x.precioKg > 0)), partes = Math.round(masa / 25);
    if (!regla || !lista.length || partes < 2) return null;
    const ln = Math.log; let mejor = null, barata = null;
    const mg = co ? 1 + (Number(co.margen) || 0) : 1, kgExtra = co ? Number(co.extraKg) || 0 : 0, cExtra = co ? Number(co.extraCosto) || 0 : 0;
    const evaluar = (grupo, q) => {
      if (!grupo.some((x, i) => x.soli && q[i] >= 2)) return;
      const a = { n: 0, p: 0, k: 0 }; let kgNo = 0;
      grupo.forEach((x, i) => { const kg = q[i] * 25; if (!x.soli) kgNo += kg; a.n += kg * x.npk.n / 100; a.p += kg * x.npk.p / 100; a.k += kg * x.npk.k / 100; });
      let pen = 0;
      if (regla.mayor) { const m = a[regla.mayor]; pen = ["n", "p", "k"].filter((e) => e !== regla.mayor).reduce((s, e) => s + Math.max(0, a[e] - m) / (m + 1) * 6, 0); }
      const fe = fallaElemento(regla, a); if (fe > 0) pen += 10 + fe * 20; // regla del elemento: obligatoria
      const r = a.k > 0 ? a.n / a.k : a.n > 0 ? 99 : 0;
      if (regla.porReq && sReq > 0) { /* maíz: sin N:K fijo, manda el requerimiento de la etapa */ }
      else if (r <= 0) pen += 20; else { if (r < regla.min) pen += ln(regla.min / r) * 4; else if (r > regla.max) pen += ln(r / regla.max) * 4; pen += Math.abs(ln(r / regla.ideal)) * 0.4; }
      // regla interna P:K (recuperación de pitahaya): fósforo igual o ligeramente mayor que potasio
      if (regla.pkMin) { const pk = a.k > 0 ? a.p / a.k : a.p > 0 ? 99 : 0;
        if (pk <= 0) pen += 20; else if (pk < regla.pkMin) pen += ln(regla.pkMin / pk) * 6; else if (pk > regla.pkMax) pen += ln(pk / regla.pkMax) * 8; }
      // regla P:N (floración): fósforo igual o mayor que nitrógeno (pnMin ya trae la holgura)
      if (regla.pnMin) { const pn = a.n > 0 ? a.p / a.n : a.p > 0 ? 99 : 0; if (pn <= 0) pen += 20; else if (pn < regla.pnMin) pen += ln(regla.pnMin / pn) * 6; }
      pen += (kgNo / masa) * 1.2 + (grupo.length - 1) * 0.05;
      // con requerimiento de la etapa: que cada elemento se acerque a lo que se pide (evita sobrar fósforo, por ejemplo)
      if (sReq > 0) pen += ["n", "p", "k"].reduce((s, e) => s + Math.abs(a[e] - (num(req[e]) || 0)), 0) / sReq * 1.5;
      const arma = () => ({ pen, aporte: a, ratio: r, items: grupo.map((x, i) => ({ id: x.id, kgHa: q[i] * 25 })).filter((x) => x.kgHa > 0) });
      if (co) {
        // dentro de la regla con la holgura permitida (N:K y, si la hay, P:K)
        if (!regla.porReq && !(r >= regla.min / mg - 1e-9 && r <= regla.max * mg + 1e-9)) return;
        if (regla.pkMin) { const pk = a.k > 0 ? a.p / a.k : a.p > 0 ? 99 : 0; if (!(pk >= regla.pkMin / mg - 1e-9 && pk <= regla.pkMax * mg + 1e-9)) return; }
        if (fallaElemento(regla, a) > 0) return;
        const costo = grupo.reduce((s, x, i) => s + q[i] * 25 * x.precioKg, 0) + cExtra, prom = costo / ((masa + kgExtra) / 50);
        if (prom <= co.tope + 1e-6) { if (!mejor || pen < mejor.pen - 1e-9 || (Math.abs(pen - mejor.pen) < 1e-9 && prom < mejor.prom)) mejor = Object.assign(arma(), { costo, prom }); }
        else if (!barata || prom < barata.prom - 1e-9) barata = Object.assign(arma(), { costo, prom, excede: true });
        return;
      }
      if (!mejor || pen < mejor.pen - 1e-9) mejor = arma();
    };
    const reparto = (n, k, pref, cb) => { if (k === 1) return cb(pref.concat([n])); for (let i = 1; i <= n - (k - 1); i++) reparto(n - i, k - 1, pref.concat([i]), cb); };
    for (let i = 0; i < lista.length; i++) { reparto(partes, 1, [], (q) => evaluar([lista[i]], q));
      for (let j = i + 1; j < lista.length; j++) { if (!co || lista[i].soli || lista[j].soli) reparto(partes, 2, [], (q) => evaluar([lista[i], lista[j]], q));
        for (let k = j + 1; k < lista.length; k++) { if (co && !lista[i].soli && !lista[j].soli && !lista[k].soli) continue; reparto(partes, 3, [], (q) => evaluar([lista[i], lista[j], lista[k]], q)); } } }
    return mejor || barata;
  }
  // ---- regla de ajuste al requerimiento: cada elemento (N, P₂O₅, K₂O, S) dentro de ± tol kg/ha de lo que pide la aplicación.
  // Prioridad: 1) ± tol kg, 2) relación N:K (y P:K) de la etapa con holgura, 3) saco promedio ≤ tope. Siempre ≥ 1 saco de Soli.
  // Se prueba con 3 fertilizantes y, si ninguna mezcla queda dentro de ± tol, con 4. Los kg totales pueden cambiar en
  // partes de 25 kg (de 50 a 500 kg/ha). Para cada grupo se resuelve por mínimos cuadrados cuántas partes de 25 kg de cada
  // producto acercan N, P₂O₅, K₂O y S al requerimiento, y se prueban los redondeos vecinos.
  // productos: { id, npk:{n,p,k}, s (% S), soli, precioKg }; extra: { n, p, k, s, kg, costo } (sulfato de magnesio)
  function claveMezcla(c, regla, req, o) {
    const tol = o.tol, mg = 1 + (o.margen || 0), a = c.aporte, d = {};
    let exc = 0; ["n", "p", "k", "s"].forEach((e) => { d[e] = a[e] - (num(req[e]) || 0); exc += Math.max(0, Math.abs(d[e]) - tol); });
    const r = a.k > 0 ? a.n / a.k : a.n > 0 ? 99 : 0, ln = Math.log;
    let nk = regla.porReq ? 0 : r <= 0 ? 20 : r < regla.min / mg ? ln(regla.min / mg / r) : r > regla.max * mg ? ln(r / (regla.max * mg)) : 0;
    if (regla.pkMin) { const pk = a.k > 0 ? a.p / a.k : a.p > 0 ? 99 : 0; nk += pk <= 0 ? 20 : pk < regla.pkMin / mg ? ln(regla.pkMin / mg / pk) : pk > regla.pkMax * mg ? ln(pk / (regla.pkMax * mg)) : 0; }
    nk += fallaElemento(regla, a);
    const okCosto = !(o.tope > 0) || (c.prom !== null && c.prom <= o.tope + 1e-6);
    // penalización técnica (desempate): elemento mayor, cercanía al ideal N:K, uso de Soli y número de productos
    let pen = 0; if (regla.mayor) { const m = a[regla.mayor]; pen += ["n", "p", "k"].filter((e) => e !== regla.mayor).reduce((t, e) => t + Math.max(0, a[e] - m) / (m + 1) * 6, 0); }
    if (r > 0 && regla.ideal && !regla.porReq) pen += Math.abs(ln(r / regla.ideal)) * 0.4;
    const sReq = (num(req.n) || 0) + (num(req.p) || 0) + (num(req.k) || 0), difAbs = ["n", "p", "k", "s"].reduce((t, e) => t + Math.abs(d[e]), 0);
    // cultivos con curva de absorción (sin N:K fija): la cercanía a lo que pide la etapa pesa en proporción al requerimiento
    pen += (c.kgNo / c.masa) * 1.2 + (c.items.length - 1) * 0.05 + (regla.porReq && sReq > 0 ? difAbs / sReq * 2 : difAbs / 100);
    return { exc, nk, okCosto, pen, prom: c.prom === null ? 1e9 : c.prom, d, ratio: r };
  }
  // compara dos claves: devuelve < 0 si a es mejor
  function compararClave(a, b) {
    const okA = a.exc < 1e-6, okB = b.exc < 1e-6; if (okA !== okB) return okA ? -1 : 1;
    if (!okA && Math.abs(a.exc - b.exc) > 1e-6) return a.exc - b.exc;
    const nA = a.nk < 1e-9, nB = b.nk < 1e-9; if (nA !== nB) return nA ? -1 : 1;
    if (!nA && Math.abs(a.nk - b.nk) > 1e-9) return a.nk - b.nk;
    if (a.okCosto !== b.okCosto) return a.okCosto ? -1 : 1;
    if (!a.okCosto && Math.abs(a.prom - b.prom) > 1e-6) return a.prom - b.prom;
    if (Math.abs(a.pen - b.pen) > 1e-9) return a.pen - b.pen;
    return a.prom - b.prom;
  }
  // arma la mezcla (aporte, costo, promedio por saco) a partir de partes de 25 kg por producto
  function armarMezcla(grupo, q, extra) {
    const ex = extra || {}, a = { n: ex.n || 0, p: ex.p || 0, k: ex.k || 0, s: ex.s || 0 }; let kg = 0, kgNo = 0, costo = ex.costo || 0, sinPrecio = false;
    grupo.forEach((x, i) => { const k = q[i] * 25; kg += k; if (!x.soli) kgNo += k; a.n += k * x.npk.n / 100; a.p += k * x.npk.p / 100; a.k += k * x.npk.k / 100; a.s += k * (x.s || 0) / 100;
      if (x.precioKg > 0) costo += k * x.precioKg; else sinPrecio = true; });
    const tot = kg + (ex.kg || 0);
    return { aporte: a, masa: kg, kgNo, costo, prom: sinPrecio || !tot ? null : costo / (tot / 50), ratio: a.k > 0 ? a.n / a.k : a.n > 0 ? 99 : 0,
      items: grupo.map((x, i) => ({ id: x.id, kgHa: q[i] * 25 })).filter((x) => x.kgHa > 0) };
  }
  // mínimos cuadrados con nudo de cresta: (AᵀA + λI) q = Aᵀ b
  function resolverMC(A, b) {
    const n = A[0].length, M = [], v = [];
    for (let i = 0; i < n; i++) { M.push([]); for (let j = 0; j < n; j++) M[i].push(A.reduce((t, f) => t + f[i] * f[j], 0) + (i === j ? 1e-6 : 0)); v.push(A.reduce((t, f, k) => t + f[i] * b[k], 0)); }
    for (let c = 0; c < n; c++) { let pv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[pv][c])) pv = r;
      [M[c], M[pv]] = [M[pv], M[c]]; [v[c], v[pv]] = [v[pv], v[c]]; const d = M[c][c]; if (Math.abs(d) < 1e-12) return null;
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; if (f) { for (let k = c; k < n; k++) M[r][k] -= f * M[c][k]; v[r] -= f * v[c]; } } }
    return v.map((x, i) => x / M[i][i]);
  }
  function mezclaAjustada(regla, req, productos, o) {
    const lista = productos.filter((x) => x.npk), R = { n: num(req.n) || 0, p: num(req.p) || 0, k: num(req.k) || 0, s: num(req.s) || 0 }, ex = o.extra || {};
    if (!regla || !lista.length) return null;
    const minP = Math.max(2, Math.round((o.kgMin || 50) / 25)), maxP = Math.round((o.kgMax || 500) / 25);
    const objetivo = ["n", "p", "k", "s"].map((e) => R[e] - (ex[e] || 0));
    let mejor = null;
    const probar = (grupo, q) => { const tot = q.reduce((t, x) => t + x, 0); if (tot < minP || tot > maxP) return;
      if (!grupo.some((x, i) => x.soli && q[i] >= 2)) return;
      const c = armarMezcla(grupo, q, ex), k = claveMezcla(c, regla, R, o);
      if (!mejor || compararClave(k, mejor.clave) < 0) mejor = Object.assign(c, { clave: k }); };
    const grupoMC = (grupo, rango) => {
      const A = ["n", "p", "k", "s"].map((e) => grupo.map((x) => 25 * (e === "s" ? x.s || 0 : x.npk[e]) / 100));
      let q = resolverMC(A, objetivo); if (!q) return;
      q = q.map((x, i) => Math.max(grupo[i].soli ? 2 : 1, x));
      const ops = q.map((x, i) => { const f = Math.floor(x), lo = grupo[i].soli ? 2 : 1, s0 = new Set(); for (let d = -rango + 1; d <= rango; d++) if (f + d >= lo) s0.add(f + d); return [...s0]; });
      const rec = (i, act) => { if (i === grupo.length) return probar(grupo, act); for (const v of ops[i]) { act.push(v); rec(i + 1, act); act.pop(); } }; rec(0, []);
    };
    const tam = (k, rango) => { const sel = []; const rec = (desde) => { if (sel.length === k) { if (sel.some((x) => x.soli)) grupoMC(sel.slice(), rango); return; }
      for (let i = desde; i < lista.length; i++) { sel.push(lista[i]); rec(i + 1); sel.pop(); } }; rec(0); };
    for (let k = 1; k <= 3; k++) tam(k, 2);
    if ((!mejor || mejor.clave.exc > 1e-6) && (o.maxProductos || 4) >= 4) tam(4, 1);
    return mejor;
  }
  // ---- completar la mezcla del técnico: sus fertilizantes se mantienen (nunca se quitan ni se cambian por otros), pero sus
  // sacos pueden subir o bajar de ½ en ½ (mínimo ½ saco); se agregan hasta «maxAgregar» (3) fertilizantes. Prioridades, como en
  // la sugerida: 1) ± tol kg por elemento, 2) reglas de la etapa (N:K, P:K, elemento más presente / P ≥ N) con holgura,
  // 3) saco promedio ≤ tope; siempre ≥ 1 saco de Soli (sumando el del técnico). Los fijos con «fijo: true» (sulfato de
  // magnesio de etapas críticas) no cambian.
  // fijos: [{ id, npk, s, soli, precioKg, kg, fijo }]; productos: candidatos { id, npk, s, soli, precioKg }; o: { tol, margen, tope, kgMax, maxAgregar }
  function completarMezcla(regla, req, fijos, productos, o) {
    if (!regla || !req) return null;
    const R = { n: num(req.n) || 0, p: num(req.p) || 0, k: num(req.k) || 0, s: num(req.s) || 0 };
    const ex = { n: 0, p: 0, k: 0, s: 0, kg: 0, costo: 0 }; let sinPrecio = false;
    const quietos = fijos.filter((x) => x.fijo), suyos = fijos.filter((x) => !x.fijo && x.npk);
    // sin fórmula NPK (no se puede ajustar): queda igual, como extra
    fijos.filter((x) => !x.fijo && !x.npk).forEach((x) => quietos.push(x));
    quietos.forEach((x) => { const kg = Number(x.kg) || 0, np = x.npk || { n: 0, p: 0, k: 0 }; ex.kg += kg; ex.n += kg * np.n / 100; ex.p += kg * np.p / 100; ex.k += kg * np.k / 100; ex.s += kg * (x.s || 0) / 100;
      if (x.precioKg > 0) ex.costo += kg * x.precioKg; else sinPrecio = true; });
    if (suyos.some((x) => !(x.precioKg > 0))) sinPrecio = true;
    const oo = Object.assign({}, o, { tope: sinPrecio ? 0 : o.tope }); // si un fertilizante puesto no tiene precio, no se aplica el tope de costo
    const soliQuieto = quietos.filter((x) => x.soli).reduce((t, x) => t + (Number(x.kg) || 0), 0);
    const usados = new Set(fijos.map((x) => String(x.id)));
    const lista = productos.filter((x) => x.npk && !usados.has(String(x.id)));
    const maxP = Math.max(2, Math.floor(((o.kgMax || 600) - ex.kg) / 25)), maxN = o.maxAgregar || 3;
    const hayCandSoli = suyos.some((x) => x.soli) || lista.some((x) => x.soli) || soliQuieto >= 50 - 1e-6;
    const evaluar = (grupo, q) => { const c = armarMezcla(grupo, q, ex); c.masa += ex.kg; c.kgNo += quietos.filter((x) => !x.soli).reduce((t, x) => t + (Number(x.kg) || 0), 0);
      return Object.assign(c, { clave: claveMezcla(c, regla, R, oo), q: q.slice(), grupo }); };
    const soliOk = (grupo, q) => soliQuieto + grupo.reduce((t, x, i) => t + (x.soli ? q[i] * 25 : 0), 0) >= 50 - 1e-6;
    // punto de partida: lo que puso el técnico, tal cual
    const q0 = suyos.map((x) => Math.max(1, Math.round((Number(x.kg) || 25) / 25)));
    let mejor = evaluar(suyos, q0); const inicial = mejor;
    if (!soliOk(suyos, q0)) mejor.clave.exc += 1e3; // sin 1 saco de Soli no cumple: cualquier opción con Soli gana
    const probar = (grupo, q) => { const tot = q.reduce((t, x) => t + x, 0); if (!tot || tot > maxP) return;
      if (hayCandSoli && !soliOk(grupo, q)) return;
      const c = evaluar(grupo, q); if (compararClave(c.clave, mejor.clave) < 0) mejor = c; };
    const objetivo = ["n", "p", "k", "s"].map((e) => Math.max(0, R[e] - ex[e]));
    // los del técnico van siempre en el grupo (mínimo 1 parte = ½ saco); se prueban los redondeos vecinos del ajuste por mínimos cuadrados
    const grupoMC = (grupo, rango) => {
      const A = ["n", "p", "k", "s"].map((e) => grupo.map((x) => 25 * (e === "s" ? x.s || 0 : x.npk[e]) / 100));
      let q = resolverMC(A, objetivo); if (!q) q = grupo.map(() => 1);
      const ops = q.map((x, i) => { const f = Math.floor(Math.max(1, x)), s0 = new Set(), rg = i < suyos.length ? 1 : rango;
        for (let d = -rg + 1; d <= rg; d++) if (f + d >= 1) s0.add(f + d);
        if (i < suyos.length) s0.add(q0[i]); // también su cantidad original
        if (grupo[i].soli) s0.add(Math.max(1, Math.ceil((50 - soliQuieto) / 25)));
        s0.add(1); return [...s0]; });
      const rec = (i, act) => { if (i === grupo.length) return probar(grupo, act.slice()); for (const v of ops[i]) { act.push(v); rec(i + 1, act); act.pop(); } }; rec(0, []);
    };
    if (suyos.length) grupoMC(suyos.slice(), 2);
    // 1 fertilizante agregado: se prueban todos y se ordenan por lo bien que completan; para 2 y 3 se usan los mejores
    // (así el cálculo tarda poco en el celular aunque haya muchos fertilizantes de otras marcas)
    const puntaje = new Map();
    lista.forEach((x) => { const antes = mejor; mejor = { clave: { exc: 1e9, nk: 1e9, okCosto: false, pen: 1e9, prom: 1e9 } };
      grupoMC(suyos.concat([x]), 2); puntaje.set(x, mejor); mejor = compararClave(mejor.clave, antes.clave) < 0 ? mejor : antes; });
    const orden = lista.slice().sort((x, y) => compararClave(puntaje.get(x).clave, puntaje.get(y).clave));
    const perfecta = () => mejor.clave.exc < 1e-6 && mejor.clave.nk < 1e-9 && mejor.clave.okCosto;
    const tam = (k, rango, top) => { const base = orden.slice(0, top), sel = []; const rec = (desde) => { if (sel.length === k) { grupoMC(suyos.concat(sel), rango); return; }
      for (let i = desde; i < base.length; i++) { sel.push(base[i]); rec(i + 1); sel.pop(); } }; rec(0); };
    if (maxN >= 2) tam(2, 2, suyos.length > 1 ? 14 : 20);
    if (maxN >= 3 && !perfecta()) tam(3, 1, suyos.length > 1 ? 9 : 12);
    const kgDe = (i) => mejor.q[i] * 25;
    const ajustes = suyos.map((x, i) => ({ id: x.id, kgHa: kgDe(i), antes: Number(x.kg) || 0 }));
    const agregados = mejor.grupo.slice(suyos.length).map((x, j) => ({ id: x.id, kgHa: kgDe(suyos.length + j) })).filter((x) => x.kgHa > 0);
    const fuera = ["n", "p", "k", "s"].filter((e) => Math.abs(mejor.clave.d[e]) > (o.tol || 0) + 1e-6).map((e) => ({ e, d: mejor.clave.d[e] }));
    return { agregados, ajustes, aporte: mejor.aporte, prom: mejor.prom, clave: mejor.clave, fuera, nkFuera: mejor.clave.nk > 1e-9, okCosto: mejor.clave.okCosto,
      sinSoli: !soliOk(mejor.grupo, mejor.q), igual: mejor === inicial };
  }
  // costo promedio por saco de 50 kg de una mezcla (kg/ha por producto) + extra (magnesio): null si falta algún precio
  function promedioSaco(items, precioKg, extraKg, extraCosto) {
    let kg = Number(extraKg) || 0, c = Number(extraCosto) || 0;
    for (const x of items) { const pk = precioKg(x.id); if (!(pk > 0)) return null; kg += x.kgHa; c += x.kgHa * pk; }
    return kg > 0 ? { costo: c, kg, prom: c / (kg / 50) } : null;
  }
  // ¿lo escrito aparece en el texto? sin tildes, con errores de escritura (acaros = ácaros, monilla = monilia) y palabras a medias
  function coincideTexto(q, texto) {
    const ws = palabras(q); if (!ws.length) return fonetica(texto).includes(fonetica(q).trim());
    const vs = palabras(texto); return ws.every((w) => vs.some((v) => parecida(w, v) || v.startsWith(w)));
  }
  function interpretarConsulta(texto, cat) {
    texto = traducir(texto);
    const t = quitarTildes(texto), ws = palabras(texto);
    const cultivos = (cat.cultivos || []).filter((c) => c.activo !== false && palabras(c.nombre).some((v) => ws.some((w) => parecida(w, v)))).map((c) => c.id);
    const quedan = ws.filter((w) => !(cat.cultivos || []).some((c) => palabras(c.nombre).some((v) => parecida(w, v))));
    const intencion = /fertiliz|abon|nutric|nutrient|fertil|engros|crecimiento|amarill|deficien/.test(t) ? "fertilizacion" : /plan sanitario|calendario|programa de fumig|que aplicar|cronograma/.test(t) ? "plan" : null;
    const tipo = /hongo|enfermedad|pudr|mancha|podrid|marchit|seca/.test(t) ? "enfermedad" : /plaga|insecto|bicho|gusano/.test(t) ? "plaga" : /maleza|monte|hierba|yerba|pasto/.test(t) ? "maleza" : null;
    const clase = claseDeBusqueda(texto);
    const enCultivo = (p) => !cultivos.length || cultivos.includes(p.cultivo_id);
    const problemas = (cat.problemas || []).filter(enCultivo).map((p) => {
      const nom = palabras(p.nombre), resto = palabras([p.descripcion, p.como_actua].join(" "));
      let score = 0, directo = false;
      quedan.forEach((w) => { if (nom.some((v) => parecida(w, v))) { score += 10; directo = true; } else if (resto.some((v) => v === w)) score += 2; });
      if (clase && clasesDe(p.clasificacion).includes(clase.clase)) score += 5;
      else if (clase) { directo = false; score = Math.min(score, 2); } // "sigatoka negra" no es "mazorca negra": otra clase
      if (tipo && p.tipo === tipo) score += 4;
      return { p, score, directo };
    }).filter((x) => x.score >= 4).sort((a, b) => b.score - a.score || (a.p.orden || 0) - (b.p.orden || 0));
    // si algo coincide por nombre, los demás solo se muestran si están muy relacionados
    const hayDirecto = problemas.some((x) => x.directo);
    const lista = problemas.filter((x) => !hayDirecto || x.directo || x.score >= 6);
    return { cultivos, intencion, tipo, clase, problemas: lista.filter((x) => x.directo).map((x) => x.p), relacionados: lista.filter((x) => !x.directo).map((x) => x.p), palabras: quedan };
  }

  // ordena los productos que sirven para la clase, del más eficiente al menos: mejor grupo, segundo grupo, más grupos
  // Fusarium: los triazoles no se sugieren (ni solos ni en mezcla); del grupo 3 solo el imidazol procloraz. Decisión del asesor (dic 2026).
  const esTriazol = (p) => /conazol|triadim|flutriafol/i.test((p && p.ingrediente_activo) || "");
  const esFusarium = (texto) => /fusari|punto rojo|mal de panam/i.test(String(texto || ""));
  const sinTriazol = (gs) => (gs || []).some((g) => /procloraz/i.test(g.n)) && !(gs || []).some((g) => g.c === "FRAC 3");
  function rankearPorClase(info, productos) {
    if (sinTriazol(info && info.grupos)) productos = productos.filter((p) => !esTriazol(p));
    const k = info.clase, tipo = CLASES[k].tipo, pos = new Map(info.grupos.map((g, i) => [g.c || g.n, i]));
    const cat = tipo === "plaga" ? (CAT_ESPECIAL[k] || /insectic|acaric|cebo|nematic/i) : /fungic|bacteric|desinfec/i;
    return productos.filter((p) => p.activo !== false && cat.test(p.categoria || "") && (tipo !== "enfermedad" || clasesFuncionales(p).includes(k)))
      .map((p) => { const idx = coincideGrupos(p, info.grupos).map((g) => pos.get(g.c || g.n)).sort((a, b) => a - b); return { p, idx }; })
      .filter((x) => x.idx.length)
      .sort((a, b) => a.idx[0] - b.idx[0] || (a.idx[1] ?? 99) - (b.idx[1] ?? 99) || b.idx.length - a.idx.length || a.p.nombre.localeCompare(b.p.nombre))
      .map((x) => ({ p: x.p, grupo: info.grupos[x.idx[0]] }));
  }

  // clases de enfermedad (hongo o bacteria) para las que el producto tiene al menos un grupo funcional
  const CLASES_HONGO = ["Oomiceto", "Ascomiceto", "Basidiomiceto", "Deuteromiceto", "Bacteria"];
  // Los multisitio (FRAC M) y los fungicidas preventivos controlan todas las clases: no llevan especificidad por clase
  // de hongo; en productos mixtos (p. ej. mancozeb + cimoxanil) cuenta solo el componente específico.
  const esMultisitio = (producto) => { const c = codigosGrupo(producto && producto.grupo).filter((x) => /^FRAC/.test(x)); return c.length > 0 && c.every((x) => /^FRAC M/.test(x)); };
  const tieneMultisitio = (producto) => codigosGrupo(producto && producto.grupo).some((x) => /^FRAC M/.test(x));
  const clasesFuncionales = (producto) => {
    if (!/fungic|bacteric|desinfec/i.test((producto && producto.categoria) || "")) return [];
    const preventivo = /preventiv/i.test(producto.categoria || "") || esMultisitio(producto);
    return CLASES_HONGO.filter((k) => (k === "Bacteria" || !preventivo) && coincideGrupos(producto, CLASES[k].grupos).length);
  };
  const clasesDe = (txt) => String(txt || "").split(/\s*\+\s*/).map((s) => s.trim()).filter((s) => CLASES[s]);
  function gruposFuncionales(txt) {
    const out = [], vistos = new Set();
    clasesDe(txt).forEach((k) => CLASES[k].grupos.forEach((g) => { const id = g.c || g.n; if (!vistos.has(id)) { vistos.add(id); out.push(g); } }));
    return out;
  }
  // Excepciones por patógeno: grupos de la clase que no se recomiendan para ciertos géneros (se buscan en el nombre,
  // la descripción y la explicación del problema). Bencimidazoles (FRAC 1): nunca para antracnosis (Colletotrichum,
  // cualquier especie) ni Alternaria, en cualquier cultivo. Decisión del asesor (nov 2026).
  const EXCLUSIONES = [
    { patron: /colletotrichum|antracnosis|alternaria/i, quitar: ["FRAC 1"] },
  ];
  // Clasificación práctica del asesor (dic 2026): los problemas guardados con la taxonomía anterior se reubican por el nombre
  function clasePractica(p) {
    const c = String((p && p.clasificacion) || "");
    if (!p || p.tipo !== "enfermedad" || !/^(Ascomiceto|Basidiomiceto|Deuteromiceto)$/.test(c)) return c;
    const x = claseDeBusqueda(p.nombre);
    return x && /miceto$/.test(x.clase) && x.clase !== "Oomiceto" ? x.clase : c;
  }
  function gruposDelProblema(problema) {
    if (!problema) return [];
    const texto = [problema.nombre, problema.descripcion, problema.como_actua].filter(Boolean).join(" ");
    const quitar = new Set(EXCLUSIONES.filter((x) => x.patron.test(texto)).flatMap((x) => x.quitar));
    // orden propio de eficiencia para plagas o patógenos puntuales (Botrytis, Rhizoctonia, arrieras, hormigas…)
    const cl = clasesDe(problema.clasificacion), esp = cl.length === 1 ? claseDeBusqueda(problema.nombre) : null;
    if (esp && esp.propio && esp.clase === cl[0]) return esp.grupos.filter((g) => !quitar.has(g.c));
    return gruposFuncionales(problema.clasificacion).filter((g) => !quitar.has(g.c));
  }
  // "FRAC 1 + 12 + 4 · IRAC 4A" → ["FRAC 1","FRAC 12","FRAC 4","IRAC 4A"]
  // nombre del grupo químico por código FRAC / IRAC / HRAC (para buscar en el portafolio por "triazoles", "piretroides"…)
  const NOMBRE_GRUPO = {
    "FRAC 1": "Bencimidazoles", "FRAC 2": "Dicarboximidas", "FRAC 3": "Triazoles (IBE / DMI, conazoles, imidazoles)", "FRAC 4": "Fenilamidas (metalaxil)",
    "FRAC 5": "Aminas / morfolinas (espiroxamina)", "FRAC 7": "Carboxamidas SDHI", "FRAC 9": "Anilinopirimidinas", "FRAC 11": "Estrobilurinas (QoI)",
    "FRAC 12": "Fenilpirroles (fludioxonil)", "FRAC 14": "Hidrocarburos aromáticos", "FRAC 17": "Hidroxianilidas", "FRAC 21": "QiI (ciazofamida)",
    "FRAC 24": "Antibióticos (kasugamicina)", "FRAC 27": "Cianoacetamida oximas (cimoxanil)", "FRAC 28": "Carbamatos (propamocarb)", "FRAC 29": "Fluazinam (desacoplador)",
    "FRAC 40": "Amidas del ácido carboxílico CAA (dimetomorf, mandipropamid)", "FRAC 43": "Benzamidas (fluopicolide)", "FRAC 45": "QoSI (ametoctradina)",
    "FRAC 49": "OSBPI (oxatiapiprolina)", "FRAC M01": "Cúpricos (cobres, inorgánicos)", "FRAC M02": "Azufres (inorgánicos)", "FRAC M03": "Ditiocarbamatos (mancozeb)",
    "FRAC M04": "Ftalimidas (captan)", "FRAC M05": "Cloronitrilos (clorotalonil)", "FRAC P07": "Fosfonatos", "FRAC BM01": "Extractos de plantas (biológico)",
    "FRAC BM02": "Microbianos (biológico)",
    "IRAC 1A": "Carbamatos", "IRAC 1B": "Organofosforados", "IRAC 2A": "Ciclodienos organoclorados", "IRAC 2B": "Fenilpirazoles (fipronil)", "IRAC 3A": "Piretroides",
    "IRAC 4A": "Neonicotinoides", "IRAC 5": "Espinosinas", "IRAC 6": "Avermectinas y milbemicinas (abamectina, emamectina)", "IRAC 7": "Juvenoides",
    "IRAC 9": "Piridina azometinas (pimetrozina)", "IRAC 10": "Inhibidores de crecimiento de ácaros", "IRAC 11A": "Bacillus thuringiensis (biológico)",
    "IRAC 12A": "Diafentiurón", "IRAC 12C": "Propargita", "IRAC 12D": "Tetradifón", "IRAC 13": "Desacopladores (clorfenapir, sulfluramida)",
    "IRAC 14": "Nereistoxinas (cartap, tiociclam)", "IRAC 15": "Benzoilureas (reguladores de crecimiento)", "IRAC 16": "Buprofezina", "IRAC 17": "Ciromazina",
    "IRAC 18": "Diacilhidrazinas", "IRAC 20D": "Bifenazato", "IRAC 21A": "METI (acaricidas)", "IRAC 22": "Oxadiazinas (indoxacarb)",
    "IRAC 23": "Ácidos tetrónicos y tetrámicos (espirotetramat)", "IRAC 25A": "Beta-cetonitrilos", "IRAC 28": "Diamidas", "IRAC 29": "Flonicamida",
    "IRAC 30": "Metadiamidas e isoxazolinas", "IRAC UN": "Modo de acción desconocido (botánicos, azadiractina)",
    "HRAC 1": "Inhibidores ACCasa (fop, dim)", "HRAC 2": "Inhibidores ALS (sulfonilureas, imidazolinonas)", "HRAC 3": "Dinitroanilinas",
    "HRAC 4": "Auxinas sintéticas (fenoxis, 2,4-D)", "HRAC 5": "Triazinas y ureas (fotosistema II)", "HRAC 6": "Nitrilos / benzotiadiazinas (fotosistema II)",
    "HRAC 9": "Glicinas (glifosato, EPSPS)", "HRAC 10": "Fosfinicos (glufosinato)", "HRAC 13": "Isoxazolidinonas (clomazona)", "HRAC 14": "Inhibidores PPO (difeniléteres)",
    "HRAC 15": "Cloroacetamidas (VLCFA)", "HRAC 22": "Bipiridilos (paraquat, diquat)", "HRAC 27": "Inhibidores HPPD (tricetonas, isoxazoles)", "HRAC 29": "Alquilazinas (indaziflam)",
  };
  // variantes comunes al escribir, para que la búsqueda igual encuentre
  const ALIAS_GRUPO = { "FRAC 11": "estrobirulinas", "FRAC 3": "triasoles conazol", "IRAC 3A": "piretrinas piretroide", "IRAC 1B": "fosforados", "IRAC 4A": "neonicotinoide", "FRAC M01": "cobre", "FRAC M02": "azufre" };
  const nombresGrupo = (grupo) => codigosGrupo(grupo).map((c) => NOMBRE_GRUPO[c]).filter(Boolean);
  const textoBusquedaGrupo = (grupo) => codigosGrupo(grupo).map((c) => [NOMBRE_GRUPO[c], ALIAS_GRUPO[c]].filter(Boolean).join(" ")).join(" ");
  function codigosGrupo(grupo) {
    const out = [];
    String(grupo || "").split("·").forEach((seg) => {
      const m = seg.trim().match(/^(IRAC|FRAC|HRAC)\s+(.+)$/); if (!m) return;
      m[2].split("+").forEach((c) => { c = c.trim(); if (c) out.push(m[1] + " " + c); });
    });
    return out;
  }
  // mecanismo de acción por código: [corto, explicación]
  const MECANISMO = {
    "FRAC 1": ["Inhibe la división celular (β-tubulina)", "Impide que se forme el huso en la mitosis y el hongo no puede multiplicar sus células."],
    "FRAC 2": ["Altera la señal osmótica (MAP quinasa)", "Desajusta el control de agua de la célula; frena germinación y crecimiento del micelio."],
    "FRAC 3": ["Inhibidor de la síntesis de ergosterol (DMI)", "Sin ergosterol el hongo no puede formar bien su membrana y deja de crecer."],
    "FRAC 4": ["Inhibe la síntesis de ARN", "Bloquea la ARN polimerasa I de los oomicetos y frena su crecimiento."],
    "FRAC 5": ["Inhibidor de la síntesis de esteroles (aminas)", "Altera la membrana del hongo en pasos distintos a los de los triazoles."],
    "FRAC 7": ["Inhibidor de la respiración, complejo II (SDHI)", "Bloquea la enzima succinato deshidrogenasa y el hongo se queda sin energía."],
    "FRAC 9": ["Inhibe la síntesis de metionina y proteínas", "Frena la producción de aminoácidos que el hongo necesita para crecer e invadir."],
    "FRAC 11": ["Inhibidor de la respiración, complejo III (QoI)", "Corta la producción de energía; actúa sobre todo al germinar las esporas."],
    "FRAC 12": ["Altera la señal osmótica (MAP quinasa)", "Interfiere en el control de agua de la célula y detiene el micelio."],
    "FRAC 13": ["Altera la señal celular (oídios)", "Impide que la espora del oídio reconozca la hoja y forme la estructura de infección."],
    "FRAC 14": ["Daña lípidos de la membrana", "Provoca oxidación de las membranas del hongo."],
    "FRAC 17": ["Inhibidor de la síntesis de esteroles (3-ceto reductasa)", "Altera la membrana y frena el tubo germinativo y el micelio."],
    "FRAC 20": ["Inhibe la división celular", "Bloquea la mitosis, con acción específica sobre Rhizoctonia."],
    "FRAC 21": ["Inhibidor de la respiración, complejo III (QiI)", "Corta la energía del oomiceto en un sitio distinto al de las estrobilurinas."],
    "FRAC 22": ["Inhibe la división celular (β-tubulina)", "Detiene la mitosis de los oomicetos."],
    "FRAC 24": ["Inhibe la síntesis de proteínas", "Actúa en los ribosomas y frena el desarrollo del patógeno."],
    "FRAC 25": ["Inhibe la síntesis de proteínas (bacterias)", "Altera los ribosomas bacterianos."],
    "FRAC 27": ["Modo de acción no definido", "Es translaminar, con acción preventiva y curativa corta sobre oomicetos."],
    "FRAC 28": ["Afecta la permeabilidad de la membrana", "Reduce el crecimiento del micelio y la formación de esporas de oomicetos."],
    "FRAC 29": ["Desacopla la producción de energía", "El hongo respira pero no logra producir ATP."],
    "FRAC 32": ["Inhibe la síntesis de ADN y ARN", "Frena el crecimiento de hongos de suelo."],
    "FRAC 40": ["Inhibe la formación de la pared celular (celulosa)", "El oomiceto no puede construir su pared al germinar y crecer."],
    "FRAC 41": ["Inhibe la síntesis de proteínas (bacterias)", "Bloquea los ribosomas bacterianos."],
    "FRAC 43": ["Deslocaliza proteínas del citoesqueleto", "Desorganiza la estructura interna de la célula del oomiceto."],
    "FRAC 45": ["Inhibidor de la respiración, complejo III (QoSI)", "Corta la energía en un sitio distinto al de las estrobilurinas."],
    "FRAC 49": ["Inhibe una proteína transportadora de lípidos (OSBP)", "Altera membranas y almacenamiento de lípidos en oomicetos."],
    "FRAC 50": ["Altera el citoesqueleto (actina)", "Impide el desarrollo normal del micelio del oídio."],
    "FRAC M01": ["Multisitio de contacto", "El cobre daña muchas proteínas y enzimas a la vez; protege antes de la infección."],
    "FRAC M02": ["Multisitio de contacto", "El azufre interfiere en varios procesos, sobre todo la respiración."],
    "FRAC M03": ["Multisitio de contacto", "Inactiva muchas enzimas a la vez; protege antes de la infección."],
    "FRAC M04": ["Multisitio de contacto", "Reacciona con muchas enzimas; evita que las esporas germinen."],
    "FRAC M05": ["Multisitio de contacto", "Inactiva muchas enzimas a la vez; protege antes de la infección."],
    "FRAC P01": ["Activa las defensas de la planta", "No mata directamente al patógeno: prepara a la planta para resistirlo."],
    "FRAC P07": ["Fosfonatos: acción directa y de defensa", "Frenan al oomiceto y estimulan las defensas de la planta."],
    "FRAC BM01": ["Biológico de múltiples efectos", "Extractos que afectan paredes y membranas e inducen defensas."],
    "FRAC BM02": ["Biológico de múltiples efectos", "Compite por espacio, produce sustancias antimicrobianas e induce defensas."],
    "FRAC U06": ["Modo de acción desconocido", "Se usa en rotación contra oídios."],
    "FRAC U18": ["Modo de acción no definido", "Frena el crecimiento de Rhizoctonia."],
    "IRAC 1A": ["Inhibidor de la acetilcolinesterasa", "El impulso nervioso no se apaga: el insecto se sobreexcita y muere."],
    "IRAC 1B": ["Inhibidor de la acetilcolinesterasa", "El impulso nervioso no se apaga: el insecto se sobreexcita y muere."],
    "IRAC 2A": ["Bloquea el canal de cloro (GABA)", "El sistema nervioso se sobreexcita."],
    "IRAC 2B": ["Bloquea el canal de cloro (GABA)", "El sistema nervioso se sobreexcita."],
    "IRAC 3A": ["Modulador del canal de sodio", "Mantiene abierto el canal del nervio: parálisis rápida (efecto de volteo)."],
    "IRAC 4A": ["Modulador del receptor nicotínico", "Imita a la acetilcolina y sobreestimula el sistema nervioso."],
    "IRAC 4C": ["Modulador del receptor nicotínico", "Sobreestimula el sistema nervioso en el mismo receptor que el grupo 4."],
    "IRAC 5": ["Activador alostérico del receptor nicotínico", "Excita el sistema nervioso en un sitio distinto al de los neonicotinoides."],
    "IRAC 6": ["Modulador del canal de cloro (glutamato)", "Paraliza músculos y nervios; el insecto o ácaro deja de alimentarse."],
    "IRAC 7B": ["Imita la hormona juvenil", "Impide que el insecto complete su desarrollo."],
    "IRAC 7C": ["Imita la hormona juvenil", "Impide la muda a adulto y la eclosión de huevos."],
    "IRAC 9B": ["Afecta órganos sensoriales (canal TRPV)", "El insecto deja de alimentarse."],
    "IRAC 10A": ["Inhibidor del crecimiento de ácaros", "Afecta huevos y estados jóvenes (síntesis de quitina)."],
    "IRAC 10B": ["Inhibidor del crecimiento de ácaros", "Afecta huevos y mudas (síntesis de quitina)."],
    "IRAC 11A": ["Rompe la pared del intestino", "Las toxinas de Bt perforan el intestino de la larva; debe ingerirlas."],
    "IRAC 12A": ["Inhibe la producción de energía (ATP sintasa)", "La plaga se queda sin energía."],
    "IRAC 12B": ["Inhibe la producción de energía (ATP sintasa)", "El ácaro se queda sin energía."],
    "IRAC 12C": ["Inhibe la producción de energía (ATP sintasa)", "El ácaro se queda sin energía."],
    "IRAC 12D": ["Inhibe la producción de energía (ATP sintasa)", "El ácaro se queda sin energía."],
    "IRAC 13": ["Desacopla la producción de energía", "La célula gasta reservas sin producir ATP."],
    "IRAC 14": ["Bloquea el canal del receptor nicotínico", "El impulso nervioso no pasa y la plaga se paraliza."],
    "IRAC 15": ["Inhibidor de la síntesis de quitina", "La larva no logra mudar; no mata adultos."],
    "IRAC 16": ["Inhibidor de la síntesis de quitina (chupadores)", "Las ninfas no logran mudar."],
    "IRAC 17": ["Altera la muda (dípteros)", "Las larvas de moscas no completan su desarrollo."],
    "IRAC 18": ["Imita la hormona de la muda", "Provoca una muda adelantada y mortal en larvas."],
    "IRAC 19": ["Agonista del receptor de octopamina", "Altera el comportamiento y la alimentación."],
    "IRAC 20B": ["Inhibe la respiración, complejo III", "El ácaro se queda sin energía."],
    "IRAC 20D": ["Inhibe la respiración, complejo III", "El ácaro se queda sin energía."],
    "IRAC 21A": ["Inhibe la respiración, complejo I (METI)", "El ácaro se queda sin energía."],
    "IRAC 22A": ["Bloquea el canal de sodio", "El insecto deja de comer y se paraliza."],
    "IRAC 22B": ["Bloquea el canal de sodio", "El insecto deja de comer y se paraliza."],
    "IRAC 23": ["Inhibe la síntesis de lípidos", "Frena el desarrollo y la reproducción."],
    "IRAC 25A": ["Inhibe la respiración, complejo II", "El ácaro se queda sin energía."],
    "IRAC 28": ["Modulador del receptor de rianodina", "Vacía el calcio de los músculos: la plaga deja de comer y se paraliza."],
    "IRAC 29": ["Altera órganos sensoriales", "El insecto chupador deja de alimentarse."],
    "IRAC 30": ["Modulador alostérico del canal de cloro (GABA)", "Sobreexcita el sistema nervioso en un sitio nuevo."],
    "IRAC UN": ["Modo de acción desconocido", "Productos como azadiractina: repelencia, menor alimentación y alteración de la muda."],
    "IRAC UNF": ["Hongo entomopatógeno", "El hongo penetra e infecta a la plaga."],
    "IRAC N-UN": ["Nematicida de acción no definida", "Paraliza al nematodo y reduce su alimentación."],
    "HRAC 1": ["Inhibidor de la ACCasa (síntesis de lípidos)", "La gramínea no puede formar membranas nuevas."],
    "HRAC 2": ["Inhibidor de la ALS (aminoácidos)", "La maleza no produce valina, leucina e isoleucina y detiene su crecimiento."],
    "HRAC 3": ["Inhibe la división celular (microtúbulos)", "Detiene el desarrollo de raíces de plántulas."],
    "HRAC 4": ["Auxina sintética", "Desordena el crecimiento: tallos y hojas se retuercen."],
    "HRAC 5": ["Inhibidor de la fotosíntesis (fotosistema II)", "Bloquea el transporte de electrones y se queman las hojas."],
    "HRAC 6": ["Inhibidor de la fotosíntesis (fotosistema II)", "Bloquea la fotosíntesis, principalmente por contacto."],
    "HRAC 9": ["Inhibidor de la EPSPS (aminoácidos)", "La planta no produce aminoácidos aromáticos y muere lentamente."],
    "HRAC 10": ["Inhibidor de la glutamina sintetasa", "Acumula compuestos tóxicos y quema el tejido tratado."],
    "HRAC 13": ["Inhibe la síntesis de pigmentos (carotenoides)", "Las malezas nacen blancas."],
    "HRAC 14": ["Inhibidor de la PPO", "Rompe las membranas con la luz: quemado rápido."],
    "HRAC 15": ["Inhibe ácidos grasos de cadena muy larga", "Impide que emerjan las plántulas."],
    "HRAC 22": ["Desvía electrones del fotosistema I", "Quema en pocas horas el tejido verde."],
    "HRAC 27": ["Inhibidor de la HPPD (pigmentos)", "Blanquea las hojas."],
    "HRAC 29": ["Inhibe la síntesis de celulosa", "Frena la germinación y el crecimiento de raíces."],
  };
  const mecanismos = (grupo) => codigosGrupo(grupo).map((c) => { const m = MECANISMO[c]; return m ? { codigo: c, corto: m[0], explica: m[1] } : null; }).filter(Boolean);
  // pares de productos que repiten código de modo de acción (multisitios y biológicos no cuentan)
  const codigosRiesgo = (p) => codigosGrupo(p && p.grupo).filter((c) => !/^(FRAC (M|BM)|IRAC (UN|11))/.test(c));
  function gruposRepetidos(productos) {
    const out = [];
    for (let i = 0; i < productos.length; i++) for (let j = i + 1; j < productos.length; j++) {
      const c = codigosRiesgo(productos[i]).filter((x) => codigosRiesgo(productos[j]).includes(x));
      if (c.length) out.push({ a: productos[i], b: productos[j], codigos: Array.from(new Set(c)) });
    }
    return out;
  }
  // cambios posibles para «sale»: misma categoría y mismo objetivo, sin repetir códigos de lo que queda (no aplica a herbicidas)
  function sugerirCambio(sale, mezcla, productos) {
    if (/herbic/i.test(sale.categoria || "")) return [];
    const usados = new Set(); mezcla.filter((p) => p !== sale).forEach((p) => codigosGrupo(p.grupo).forEach((c) => usados.add(c)));
    // objetivo: clase de hongo en fungicidas; en plagas, el tipo escrito en «controla»
    const objetivos = (p) => { const k = clasesFuncionales(p); return k.length ? k : ["chupador", "masticador", "raspador", "acaro", "hormiga"].filter((w) => String(p.control || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(w)); };
    const clases = objetivos(sale), ids = new Set(mezcla.map((p) => String(p.id)));
    if (!clases.length) return [];
    const conDosis = (p) => [p.dosis_min, p.dosis_max].some((v) => v !== null && v !== undefined && v !== "");
    return (productos || []).filter((p) => p.activo !== false && !p.no_sugerir && !ids.has(String(p.id)) && p.categoria === sale.categoria && conDosis(p) && codigosRiesgo(p).length && !codigosGrupo(p.grupo).some((c) => usados.has(c)))
      .map((p) => ({ p, n: objetivos(p).filter((k) => clases.includes(k)).length })).filter((x) => x.n === clases.length)
      .sort((x, y) => x.p.nombre.localeCompare(y.p.nombre)).slice(0, 2).map((x) => x.p);
  }
  // grupos funcionales que cumple el producto (vacío = no aplica)
  function coincideGrupos(producto, grupos) {
    const cods = codigosGrupo(producto && producto.grupo), ia = String((producto && producto.ingrediente_activo) || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    // Fusarium, Botrytis y Rhizoctonia: no se sugieren productos con ingredientes solo de lanchas (oomicetos)
    if (grupos.some((g) => g.noOom) && cods.some((c) => /^FRAC (4|14|27|28|P07|40|43|21|22|33|P)$/.test(c))) return [];
    return grupos.filter((g) => (g.c && cods.includes(g.c)) || (g.ia && g.ia.test(ia)));
  }


  // ---------------- alternativas sugeridas para un problema: grupos químicos funcionales de su clase + portafolio
  // Mantiene la opción recomendada y elige hasta n alternativas que sumen grupos distintos (rotación), ordenadas de la
  // más eficiente (1) a la menos según el orden de grupos de cada clase, prefiriendo
  // productos con dosis cargada. Evita productos de uso específico en otro cultivo (arroz, rosas), de tratamiento
  // de semilla o de la línea para flores.
  const CAT_CLASE = { plaga: /insectic|acaric|cebo|nematic/i, enfermedad: /fungic|desinfecc|bactericida/i, maleza: /herbic/i };
  const CAT_ESPECIAL = { "Picador-chupador (quelíceros)": /acaric|insectic/i, "Raspador (rádula)": /cebo|molusc|insectic/i, "Picador-chupador (estilete)": /nematic|insectic|acaric|bioestim/i };
  // previos: productos que el asesor ya recomendaba para ese problema (se prefieren si aportan rotación)
  function sugerirAlternativas(problema, productos, principalId, n, cultivoNombre, previos) {
    const prev = new Set((previos || []).map(String));
    n = n || 4;
    const gf = gruposDelProblema(problema); if (!gf.length) return [];
    const clases = clasesDe(problema.clasificacion);
    const cat = clases.map((k) => CAT_ESPECIAL[k]).find(Boolean) || CAT_CLASE[problema.tipo] || /./;
    const cult = String(cultivoNombre || problema.cultivo_id || "").toLowerCase();
    const ajeno = (p) => { const t = ((p.control || "") + " " + (p.nota || "")).toLowerCase();
      return (/\barroz\b/.test(t) && !cult.includes("arroz")) || (/\brosas?\b/.test(t) && !cult.includes("rosa")) || /tratamiento de semilla/.test(t) || /\bflora\b/i.test(p.nombre || ""); };
    const tieneDosis = (p) => [p.dosis_min, p.dosis_max, p.dosis_ha_min, p.dosis_ha_max].some((v) => v !== null && v !== undefined && v !== "");
    const principal = productos.find((p) => String(p.id) === String(principalId));
    const cubiertos = new Set(principal ? coincideGrupos(principal, gf).map((g) => g.c || g.n) : []);
    let cand = productos.filter((p) => p.activo !== false && !p.no_sugerir && String(p.id) !== String(principalId) && cat.test(p.categoria || "") && !ajeno(p))
      .map((p) => ({ p, g: coincideGrupos(p, gf).map((g) => g.c || g.n), dosis: tieneDosis(p) })).filter((x) => x.g.length);
    // eficiencia: los grupos de cada clase están ordenados del más eficiente al menos; vale el mejor grupo del producto
    const pos = new Map(gf.map((g, i) => [g.c || g.n, i]));
    cand.forEach((x) => { const idx = x.g.map((g) => pos.get(g)).sort((a, b) => a - b); x.ef = idx[0]; x.ef2 = idx.length > 1 ? idx[1] : 99; });
    // mismo grupo químico exacto que la principal no aporta rotación
    const firmaPrincipal = principal ? codigosGrupo(principal.grupo).sort().join("|") : null;
    const elegidos = [], firmas = new Set(firmaPrincipal ? [firmaPrincipal] : []);
    while (elegidos.length < n && cand.length) {
      cand.forEach((x) => { const nuevos = x.g.filter((g) => !cubiertos.has(g)).length, firma = codigosGrupo(x.p.grupo).sort().join("|");
        x.score = (x.dosis ? 100 : 0) + nuevos * 12 + (firmas.has(firma) ? -30 : 0) + Math.min(x.g.length, 2) * 2 + (prev.has(String(x.p.id)) ? 15 : 0) + Math.max(0, 10 - x.ef); });
      cand.sort((a, b) => b.score - a.score || a.p.nombre.localeCompare(b.p.nombre));
      const x = cand.shift(); elegidos.push(x); x.g.forEach((g) => cubiertos.add(g)); firmas.add(codigosGrupo(x.p.grupo).sort().join("|"));
    }
    return ordenarPorEficiencia(problema, elegidos.map((x) => x.p));
  }
  // ordena productos de la más eficiente (1) a la menos para la clase del problema: mejor grupo funcional, luego el
  // segundo grupo, más grupos funcionales y con dosis cargada. Sin clasificación o sin grupo funcional, van al final
  // en el orden recibido.
  function ordenarPorEficiencia(problema, lista) {
    const gf = gruposDelProblema(problema), pos = new Map(gf.map((g, i) => [g.c || g.n, i]));
    const tieneDosis = (p) => [p.dosis_min, p.dosis_max, p.dosis_ha_min, p.dosis_ha_max].some((v) => v !== null && v !== undefined && v !== "");
    return lista.map((p, i) => { const g = coincideGrupos(p, gf).map((x) => x.c || x.n), idx = g.map((x) => pos.get(x)).sort((a, b) => a - b);
      return { p, i, n: g.length, ef: idx.length ? idx[0] : 999, ef2: idx.length > 1 ? idx[1] : 999, dosis: tieneDosis(p) }; })
      .sort((a, b) => a.ef - b.ef || a.ef2 - b.ef2 || b.n - a.n || (b.dosis ? 1 : 0) - (a.dosis ? 1 : 0) || (a.ef === 999 ? a.i - b.i : a.p.nombre.localeCompare(b.p.nombre)))
      .map((x) => x.p);
  }
  const api = { mecanismos, gruposRepetidos, sugerirCambio, fraccionSacos, textoSacos, ORDEN_FORMULACION, num, fmt, cantidad, rango, dosisDe, porVolumen, calcularFinca, calcularFertSuelo, nombresGrupo, textoBusquedaGrupo, compraOptima, precioUnitario, nombrePresentacion,
    redondearEquipos, textoEquipos, dosisHaDe, ordenMezcla, revisarMezcla, sumarDias, diasEntre, carenciaDe, notaHerbicida, resumenCostos, cuentas, usoPorCargas, envasesCompletos, totalCargas, costoManoObra, grupoActividad, alertas, grupoResistencia,
    distancia, fonetica, fallaElemento, CLASES, OPC_CLASE, CLASES_HONGO, clasePractica, traducir, clasesFuncionales, claseDeBusqueda, rankearPorClase, interpretarConsulta, coincideTexto, npkDe, azufreDe, kgSacoDe, repartirNPK, REGLAS_FERT, reglaDeEtapa, mezclaPorRegla, etapaCritica, repartoGuia, mgoDe, alertaKMg, KMG_MAX, reglasConfig, configurarReglas, textoRegla, txtNK, mgKg: () => MG_KG, costoTope: () => COSTO_TOPE, costoMargen: () => COSTO_MARGEN, tolKg: () => TOL_KG, promedioSaco, mezclaAjustada, completarMezcla, armarMezcla, claveMezcla, compararClave, palabrasDe: (t) => palabras(t), fonetica: (t) => fonetica(t).replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim(), esMultisitio, tieneMultisitio, esTriazol, esFusarium, clasesDe, gruposFuncionales, codigosGrupo, coincideGrupos, sugerirAlternativas, ordenarPorEficiencia, gruposDelProblema };
  if (typeof module !== "undefined") module.exports = api; else root.Logic = api;
})(typeof window !== "undefined" ? window : globalThis);
