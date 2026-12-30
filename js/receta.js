/* CampoGuía · receta técnica en PDF (mezcla + recomendaciones) para compartir por WhatsApp */
(function () {
  const VERDE = [31, 94, 59], TEXTO = [28, 36, 32], SUAVE = [74, 86, 80], BORDE = [225, 228, 220], CLARO = [227, 239, 231];
  const AVISO = { rojo: [[253, 236, 234], [161, 40, 28]], ambar: [[255, 246, 229], [122, 71, 6]], verde: [[227, 239, 231], [21, 63, 40]] };
  // las fuentes estándar del PDF solo tienen letras latinas: se cambian símbolos que no existen
  const limpio = (t) => String(t === null || t === undefined ? "" : t).replace(/[⚠✓✔•]/g, "").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "").trim();

  /**
   * d: { marca, titulo, fecha, tecnico, telefonoTecnico, agricultor, cultivo, equipo,
   *      productos:[{ nombre, ia, dosis, total }] (al tanque), fertilizantes:[{ nombre, ia, dosis, total }] (al suelo), pasos:[texto], avisos:[{nivel, texto}],
   *      precauciones:[texto], compras:[[producto, detalle]], totales:[[etiqueta, valor]], indicaciones, pie }
   */
  function crear(d) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const W = 210, H = 297, M = 15, AN = W - M * 2;
    let y = 0;
    const K = 1.15; // letra más grande en toda la receta
    const color = (c) => doc.setTextColor(c[0], c[1], c[2]);
    const fill = (c) => doc.setFillColor(c[0], c[1], c[2]);
    const fuente = (peso, tam) => { doc.setFont("helvetica", peso); doc.setFontSize(tam * K); };
    const lineas = (t, ancho) => doc.splitTextToSize(limpio(t), ancho);
    const alto = (n, tam) => n * tam * K * 0.3528 * 1.25;
    const espacio = (mm) => { if (y + mm > H - 16) { doc.addPage(); y = M; } };

    // cabecera
    fill(VERDE); doc.rect(0, 0, W, 30, "F");
    // logo institucional del técnico: recuadro blanco a la derecha de la cabecera (la fecha pasa debajo del título)
    let logoOk = false;
    if (d.logo) { try { const pr = doc.getImageProperties(d.logo), bw = 50, bh = 24, bx = W - M - bw, by = 3;
      const k = Math.min((bw - 4) / pr.width, (bh - 4) / pr.height), iw = pr.width * k, ih = pr.height * k;
      fill([255, 255, 255]); doc.roundedRect(bx, by, bw, bh, 2, 2, "F");
      doc.addImage(d.logo, pr.fileType || "JPEG", bx + (bw - iw) / 2, by + (bh - ih) / 2, iw, ih); logoOk = true; } catch (e) { logoOk = false; } }
    const anchoTit = logoOk ? AN - 56 : AN - 40;
    color([255, 255, 255]); fuente("bold", logoOk ? 16 : 18); doc.text((doc.splitTextToSize(limpio(d.titulo || "Receta técnica"), anchoTit)[0]) || "", M, 13);
    fuente("normal", 10); doc.text(limpio(d.marca || "CampoGuía") + " · Manual técnico de cultivos", M, 20);
    if (logoOk) { fuente("bold", 9); doc.text(limpio(d.fecha || ""), M, 26.5); }
    else { fuente("bold", 10); doc.text(limpio(d.fecha || ""), W - M, 14, { align: "right" }); }
    y = 38;

    // datos de la receta
    const datos = (d.deAgricultor ? [] : [["Asesor técnico", d.tecnico + (d.telefonoTecnico ? " · " + d.telefonoTecnico : "")]].concat(d.institucion ? [["Institución", d.institucion]] : [])).concat([["Agricultor", d.agricultor || "________________________________"],
      ["Cultivo / lote", d.cultivo || "________________________________"], ["Aplicación", d.equipo || ""]]).concat(Array.isArray(d.extra) ? d.extra : []);
    fill([245, 246, 241]); doc.roundedRect(M, y, AN, datos.length * 7.2 + 4, 2, 2, "F");
    let yy = y + 7;
    datos.forEach(([k, v]) => { fuente("bold", 11); color(SUAVE); doc.text(k + ":", M + 4, yy); fuente("normal", 11); color(TEXTO); doc.text(lineas(v, AN - 46)[0] || "", M + 42, yy); yy += 7.2; });
    y += datos.length * 7.2 + 10;

    const titulo = (t) => { espacio(14); fuente("bold", 12); color(VERDE); doc.text(limpio(t), M, y); y += 2; doc.setDrawColor(VERDE[0], VERDE[1], VERDE[2]); doc.setLineWidth(0.4); doc.line(M, y, W - M, y); y += 5; };

    // cuerpo de la receta: tabla de productos (mezcla al tanque y/o fertilización al suelo)
    const tabla = (tit, lista, colTotal, colDosis, suelo) => {
      titulo(tit);
      const conTipo = lista.some((p) => p.tipo);
      const cols = conTipo ? [{ k: "n", t: "#", w: 6 }, { k: "p", t: "Producto e ingrediente activo", w: 46 }, { k: "t", t: "Tipo / uso", w: 36 }, { k: "d", t: colDosis || "Dosis", w: 33 }, { k: "v", t: "Vía de aplicación", w: 24 }, { k: "o", t: colTotal, w: AN - 145 }]
        : [{ k: "n", t: "#", w: 7 }, { k: "p", t: "Producto e ingrediente activo", w: 60 }, { k: "d", t: colDosis || "Dosis", w: 44 }, { k: "v", t: "Vía de aplicación", w: 32 }, { k: "o", t: colTotal, w: AN - 143 }];
      if (suelo) cols.forEach((cc) => { if (cc.k === "v") cc.t = "Por planta"; });
      const c = {}; cols.forEach((cc) => { c[cc.k] = cc; });
      fuente("bold", 9); const lh = cols.map((cc) => lineas(cc.t, cc.w - 3)), hh = Math.max(...lh.map((l) => l.length)) * 3.9 * K + 3.4;
      espacio(10 + hh); fill(CLARO); doc.rect(M, y - 4, AN, hh, "F"); color(TEXTO);
      let x = M; cols.forEach((cc, i) => { doc.text(lh[i], x + 2, y + 0.5); x += cc.w; }); y += hh - 1;
      lista.forEach((p, i) => {
        fuente("bold", 10.5); const ln = lineas(p.nombre, c.p.w - 4); fuente("normal", 9); const li = p.ia ? lineas(p.ia, c.p.w - 4) : [], lp = c.t ? lineas(p.tipo || "", c.t.w - 4) : [];
        fuente("bold", 10.5); const ld = lineas(p.dosis, c.d.w - 4); fuente("normal", 10.5); const lt = lineas(p.total, c.o.w - 4); fuente("bold", 9.5); const lv = lineas(p.via || "", c.v.w - 4);
        const h = Math.max(alto(ln.length, 10.5) + alto(li.length, 9), alto(lp.length, 9), alto(ld.length, 10.5), alto(lv.length, 9.5), alto(lt.length, 10.5)) + 2;
        espacio(h + 2);
        x = M;
        cols.forEach((cc) => {
          if (cc.k === "n") { fuente("bold", 10.5); color(VERDE); doc.text(String(i + 1), x + 2, y + 1); }
          else if (cc.k === "p") { fuente("bold", 10.5); color(TEXTO); doc.text(ln, x + 2, y + 1); if (li.length) { fuente("normal", 9); color(SUAVE); doc.text(li, x + 2, y + 1 + alto(ln.length, 10.5)); } }
          else if (cc.k === "t") { fuente("normal", 9); color(TEXTO); doc.text(lp, x + 2, y + 1); }
          else if (cc.k === "d") { fuente("bold", 10.5); color(TEXTO); doc.text(ld, x + 2, y + 1); }
          else if (cc.k === "v") { fuente("bold", 9.5); color(VERDE); doc.text(lv, x + 2, y + 1); }
          else { fuente("normal", 10.5); color(TEXTO); doc.text(lt, x + 2, y + 1); }
          x += cc.w; });
        y += h; doc.setDrawColor(BORDE[0], BORDE[1], BORDE[2]); doc.setLineWidth(0.2); doc.line(M, y - 2, W - M, y - 2); y += 1;
      });
      y += 4;
    };
    const texto = (t, tam, peso, c, sangria) => { fuente(peso || "normal", tam || 10); const l = lineas(t, AN - (sangria || 0)); espacio(alto(l.length, tam || 10) + 1); color(c || TEXTO); doc.text(l, M + (sangria || 0), y); y += alto(l.length, tam || 10) + 1.5; };
    // la mezcla que arma el agricultor no es una receta: se avisa antes de la tabla
    if (d.deAgricultor && !d.sinAviso) { texto("Referencial. No es una receta agronómica: consulte a su técnico.", 9, "italic", SUAVE); y += 2; }
    const sub = (t) => { espacio(10); y += 1; fuente("bold", 10.5); color(TEXTO); doc.text(limpio(t), M, y); y += 5; };
    // recuadro destacado (resumen de la fertilización)
    const recuadro = (lineasTxt) => { fuente("normal", 10); const ls = lineasTxt.map((t) => lineas(t, AN - 10)); const h = ls.reduce((a, l) => a + alto(l.length, 10) + 1.5, 0) + 3;
      espacio(h + 3); fill([235, 245, 238]); doc.roundedRect(M, y - 3, AN, h, 2, 2, "F"); let yy = y + 2;
      ls.forEach((l, i) => { fuente(i === 0 ? "bold" : "normal", 10); color(i === 0 ? VERDE : TEXTO); doc.text(l, M + 5, yy); yy += alto(l.length, 10) + 1.5; }); y += h + 3; };
    let nSec = 0;

    // planes completos del manual (sanitario o nutricional): una sección por etapa
    (d.secciones || []).forEach((sc) => {
      if ((sc.lista || []).length) tabla(`${++nSec}. ${sc.titulo}`, sc.lista, sc.colTotal || "Frecuencia", sc.colDosis || "Dosis"); else titulo(`${++nSec}. ${sc.titulo}`);
      if ((sc.recuadro || []).length) recuadro(sc.recuadro);
      (sc.notas || []).forEach((t) => texto(t, 9.5, "normal", SUAVE, 0));
      y += 3;
    });

    // 1) insumos para fumigar y, debajo, cómo prepararlos y aplicarlos
    if ((d.productos || []).length) {
      tabla(`${++nSec}. Insumos para fumigar`, d.productos, "Total a usar", "Dosis por equipo");
      if ((d.pasos || []).length) { sub("Orden de mezcla en el tanque"); d.pasos.forEach((p) => texto(p, 10, "normal", TEXTO, 3)); texto("Agregue un producto a la vez y espere que se disuelva antes del siguiente. Agua con pH entre 5 y 6.", 9, "italic", SUAVE, 3); y += 1; }
      if ((d.avisos || []).length) {
        sub("Compatibilidad");
        d.avisos.forEach((a) => {
          const [fondo, tinta] = AVISO[a.nivel] || AVISO.verde; fuente("normal", 9.5); const l = lineas(a.texto, AN - 8), h = alto(l.length, 9.5) + 4;
          espacio(h + 2); fill(fondo); doc.roundedRect(M, y - 4, AN, h, 1.5, 1.5, "F"); color(tinta); doc.text(l, M + 4, y + 0.5); y += h + 2;
        });
        y += 2;
      }
      if ((d.precauciones || []).length) { sub("Equipo de protección y precauciones"); d.precauciones.forEach((p) => texto("- " + p, 9.5, "normal", TEXTO, 3)); }
      y += 3;
    }

    // 2) fertilización al suelo y, debajo, el resumen: total de sacos, gramos por planta y próxima aplicación
    if ((d.fertilizantes || []).length) {
      espacio(Math.min(70 + d.fertilizantes.length * 14, 200)); // el cuadro de fertilización no se parte en dos páginas
      tabla(`${++nSec}. Fertilización al suelo`, d.fertilizantes.map((p) => Object.assign({}, p, { via: p.porPlanta || p.via })), "Total" + (d.haTxt ? " (" + d.haTxt + ")" : ""), "Dosis", !!d.totalSuelo);
      if (d.totalSuelo) { fuente("bold", 10.5); const lt = lineas(d.totalSuelo.total, 30), hF = alto(lt.length, 10.5) + 3; espacio(hF + 2); y -= 4; fill(CLARO); doc.rect(M, y - 4, AN, hF, "F"); color(VERDE);
        doc.text("TOTAL MEZCLA", M + 9, y + 1); doc.text(d.totalSuelo.porPlanta, M + 123, y + 1); doc.text(lt, M + 147, y + 1); y += hF + 3; }
      if ((d.resumenSuelo || []).length) recuadro(d.resumenSuelo); else if (limpio(d.notaSuelo)) recuadro([d.notaSuelo]);
      if (limpio(d.obsSuelo)) { sub("Detalles de la mezcla"); texto(d.obsSuelo, 10, "normal", TEXTO, 3); }
      y += 2;
    }

    if (limpio(d.indicaciones)) { titulo(`${++nSec}. Indicaciones del asesor técnico`); texto(d.indicaciones, 10.5); y += 2; }


    if ((d.compras || []).length) {
      espacio(14 + (d.compras.length + (d.totales || []).length) * 5.5 + 12); // el bloque de costos no se parte entre páginas
      titulo(`${++nSec}. Para comprar (costos aprox.)`);
      d.compras.concat(d.totales || []).forEach(([a, b], i) => {
        // subtotales (productos / fertilizantes) en normal; el costo total y por equipo en verde y negrita
        const esTot = i >= d.compras.length, fuerte = esTot && /^Costo/.test(a);
        if (i === d.compras.length) { doc.setDrawColor(BORDE[0], BORDE[1], BORDE[2]); doc.setLineWidth(0.2); doc.line(M, y - 3.5, W - M, y - 3.5); y += 1; }
        fuente(fuerte || esTot ? "bold" : "normal", 11); const la = lineas(a, AN * 0.55), lb = lineas(b, AN * 0.42);
        const h = Math.max(alto(la.length, 11), alto(lb.length, 11)) + 1.5; espacio(h);
        color(fuerte ? VERDE : TEXTO); doc.text(la, M, y); doc.text(lb, W - M, y, { align: "right" }); y += h;
      });
      if (limpio(d.notaCostos)) { const [fo, ti] = AVISO.ambar; fuente("bold", 10); const l = lineas(d.notaCostos, AN - 8), hh = alto(l.length, 10) + 4; espacio(hh + 2); fill(fo); doc.roundedRect(M, y - 4, AN, hh, 1.5, 1.5, "F"); color(ti); doc.text(l, M + 4, y + 0.5); y += hh + 2; }
      y += 2;
    }

    // firma (solo la receta del técnico)
    if (!d.deAgricultor) { espacio(17); y += 8; doc.setDrawColor(TEXTO[0], TEXTO[1], TEXTO[2]); doc.setLineWidth(0.3); doc.line(M, y, M + 70, y);
    fuente("bold", 10); color(TEXTO); doc.text(limpio(d.tecnico || ""), M, y + 4.5); fuente("normal", 9); color(SUAVE); doc.text("Asesor técnico responsable", M, y + 8.5); y += 12; }

    // nota final sobre los costos
    if ((d.compras || []).length) { y += 6; texto("Nota: los costos de esta " + (d.deAgricultor ? "mezcla" : "receta") + " son referenciales y aproximados, calculados con el PVP (precio de venta al público) de los insumos. Pueden variar de acuerdo al punto de venta o al almacén.", 8.5, "italic", SUAVE); }

    // pie en todas las páginas
    const pags = doc.getNumberOfPages();
    for (let i = 1; i <= pags; i++) {
      doc.setPage(i); fuente("normal", 7.5); color(SUAVE);
      doc.text(lineas(d.pie || "", AN - 20), M, H - 12); doc.text(`Pág. ${i} de ${pags}`, W - M, H - 12, { align: "right" });
    }
    return doc;
  }

  // comparte el PDF (WhatsApp, etc.); si el teléfono no puede compartir archivos, lo descarga y abre WhatsApp con el texto
  const telWa = (t) => { const n = String(t || "").replace(/\D/g, ""); return !n ? "" : n.startsWith("593") && n.length >= 12 ? n : n.startsWith("0") && n.length === 10 ? "593" + n.slice(1) : n.length === 9 && n[0] === "9" ? "593" + n : n.length >= 11 ? n : ""; };
  // el PDF se guarda listo: si el teléfono pide un toque nuevo para compartir (tardó en armarse), el segundo toque lo comparte al instante
  let _listo = { k: "", archivo: null };
  async function compartir(d, nombre, textoPlano, tel, mensaje) {
    const msg = mensaje || textoPlano || "", numero = telWa(tel), k = nombre + "|" + JSON.stringify(d).length + "|" + msg.length;
    let archivo = _listo.k === k ? _listo.archivo : null, blob = null;
    if (!archivo) { blob = crear(d).output("blob"); archivo = new File([blob], nombre, { type: "application/pdf" }); _listo = { k, archivo }; }
    // 1) compartir el PDF junto con el mensaje (adjunto real); se copia el mensaje por si WhatsApp ignora el texto
    try {
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        if (msg && navigator.clipboard) navigator.clipboard.writeText(msg).catch(() => {});
        await navigator.share({ files: [archivo], text: msg || "Receta técnica" }); return "pdf";
      }
    } catch (e) { if (e && e.name === "AbortError") return "cancelado"; if (e && e.name === "NotAllowedError") return "reintentar"; }
    // 2) sin compartir archivos: se descarga el PDF y se abre WhatsApp (chat del agricultor si hay celular) con el mensaje
    const url = URL.createObjectURL(archivo), a = document.createElement("a");
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (msg) window.open("https://wa.me/" + numero + "?text=" + encodeURIComponent(msg), "_blank", "noopener");
    return numero ? "chat" : "descargado";
  }

  // descarga el PDF directo al teléfono (receta del agricultor)
  function descargar(d, nombre) {
    const blob = crear(d).output("blob"), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    return "descargado";
  }
  window.Receta = { crear, compartir, descargar };
})();
