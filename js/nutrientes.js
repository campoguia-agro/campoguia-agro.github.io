/* Nutrición de la planta (panel técnico → Consultas): los 14 elementos minerales esenciales.
   Base fisiológica general para trabajar sin internet. Orientativa: los síntomas se confunden con plagas, enfermedades,
   sequía, encharcamiento, salinidad o fitotoxicidad; confirma con análisis de suelo y foliar.
   Fuentes: Cornell NRCCA (transporte y movilidad de nutrientes), Michigan State Univ. Extension, Kansas State Univ. MF-3028,
   ICA e INPOFOS (cacao), Cenicafé (síntomas visuales), estudios DRIS de pitahaya en Ecuador (UTMachala), Marschner (Mineral Nutrition of Higher Plants).
   mec: fm flujo de masas · di difusión · ir intercepción radicular (p principal, s secundario)
   donde: vie hojas viejas · med hojas medias · jov hojas jóvenes
   patrón: uni amarillamiento general · ent clorosis entre nervaduras · bor bordes y puntas quemados · man manchas
           mor tonos morados o rojizos · def deformación u hojas pequeñas · yem muerte de yema o brote · ena enanismo · fru frutos (rajadura, pudrición, mal cuajado) */
(function () {
  const MEC = { fm: "Flujo de masas", di: "Difusión", ir: "Intercepción radicular" };
  const DONDE = { vie: "Hojas viejas (abajo)", med: "Hojas medias", jov: "Hojas jóvenes (arriba)" };
  const PATRON = { uni: "Amarillamiento general", ent: "Amarillo entre nervaduras (nervaduras verdes)", bor: "Bordes y puntas quemados", man: "Manchas necróticas o bronceadas", mor: "Morado o rojizo", def: "Deformación u hojas pequeñas", yem: "Muerte de yema o brote", ena: "Enanismo, entrenudos cortos", fru: "Frutos: rajadura, pudrición o mal cuajado" };
  const GRUPOS = { p: "Primarios", s: "Secundarios", m: "Microelementos" };
  const E = [];
  const e = (o) => E.push(o);

  e({ id: "N", sim: "N", nombre: "Nitrógeno", g: "p", ion: "Nitrato (NO₃⁻) y amonio (NH₄⁺)",
    funcion: "Forma parte de aminoácidos, proteínas, clorofila, enzimas y ácidos nucleicos. Impulsa el crecimiento vegetativo, el verdor y la formación de hojas y brotes.",
    suelo: { mov: "Nitrato muy móvil · amonio poco móvil", txt: "El nitrato se pierde con lluvias fuertes y en suelos arenosos; también por desnitrificación en suelos encharcados. El amonio queda retenido por arcillas y materia orgánica y con calor y humedad se transforma en nitrato (nitrificación). La materia orgánica lo libera de a poco (mineralización). Por eso se aplica fraccionado." },
    abs: { mec: [["fm", "p"]], txt: "Casi todo llega a la raíz arrastrado por el agua que la planta transpira (flujo de masas). Entra de forma activa por los pelos radiculares y raíces jóvenes. También se absorbe por la hoja en aplicaciones foliares (urea, nitratos)." },
    pl: { mov: "Muy móvil", donde: ["vie"], txt: "Se mueve fácil por xilema y floema. Cuando falta, la planta lo saca de las hojas viejas y lo manda a hojas nuevas, brotes y frutos." },
    def: { donde: ["vie"], patron: ["uni", "ena"],
      fisio: "Baja la síntesis de clorofila y proteínas: menos fotosíntesis y crecimiento lento. La planta recicla el N de las hojas viejas, por eso se amarillean primero. Los azúcares sobran y pueden formar pigmentos rojizos en tallos y peciolos.",
      sint: "Amarillamiento parejo que empieza en las hojas más viejas (las de abajo), normalmente desde la punta y a lo largo de la nervadura central en forma de «V»; luego la hoja se seca y cae. Plantas pálidas, hojas pequeñas, poca ramificación y floración; frutos pequeños y maduración temprana." },
    exc: "Follaje verde oscuro y blando, crecimiento vegetativo exagerado, retraso de floración y cuajado, más plagas chupadoras y enfermedades, menos calidad y poscosecha. El nitrato sobrante contamina el agua.",
    ant: "El amonio compite con K⁺, Ca²⁺ y Mg²⁺ y acidifica la rizosfera. Mucho N sin K descompensa la relación N:K y sube la demanda de P, K, Cu y Zn.",
    corr: { via: "Suelo, fraccionado, o foliar para una corrección rápida.", fuentes: "Urea (46 %), nitrato de amonio, sulfato de amonio (aporta S), nitrato de calcio y de potasio, fórmulas NPK. Aplica con humedad en el suelo; evita suelo seco o encharcado.",
      prods: ["Urea Granulada", "Nitrato de Amonio", "Sulfato de Amonio Granulado", "Soli Nitro", "Solei Nitroz 44", "Agronitrógeno"] },
    cult: { pitahaya: "Tallos (cladodios) verde pálido o amarillentos, delgados y de crecimiento lento. En un estudio DRIS en Ecuador el N fue de los nutrientes más limitantes.",
      cacao: "Hojas viejas pálidas a amarillas, planta poco vigorosa, hojas pequeñas y pocos brotes nuevos. Se confunde con S (el S afecta hojas nuevas).",
      maiz: "Amarillamiento en «V» desde la punta de las hojas de abajo, a lo largo de la nervadura central.",
      malanga: "Hojas bajeras amarillas y pálidas, hojas pequeñas y poco desarrollo del cormo (orientativo)." } });

  e({ id: "P", sim: "P", nombre: "Fósforo", g: "p", ion: "Fosfato (H₂PO₄⁻ y HPO₄²⁻)",
    funcion: "Forma el ATP (energía), los ácidos nucleicos y las membranas. Clave para enraizar, florecer, cuajar y formar semillas y frutos.",
    suelo: { mov: "Inmóvil", txt: "Se fija con fuerza: en suelos ácidos se une al hierro y aluminio, y en suelos alcalinos al calcio. La mejor disponibilidad está entre pH 6 y 7. Casi no se lava; se pierde por erosión. Conviene aplicarlo cerca de la raíz y mantener un pH adecuado. La materia orgánica y las micorrizas ayudan." },
    abs: { mec: [["di", "p"]], txt: "Llega casi todo por difusión: está poco disuelto y casi no se mueve con el agua, así que solo se absorbe el que está a pocos milímetros de la raíz. Por eso importan las raíces finas, los pelos radiculares y las micorrizas. La absorción es activa, sobre todo como H₂PO₄⁻." },
    pl: { mov: "Muy móvil", donde: ["vie"], txt: "Se redistribuye fácil por el floema desde las hojas viejas hacia los puntos de crecimiento, los frutos y las semillas." },
    def: { donde: ["vie"], patron: ["mor", "ena"],
      fisio: "Falta energía (ATP) y se frenan la síntesis de proteínas y la división celular. Se acumulan azúcares que estimulan pigmentos antocianinos (tonos morados). Raíz y brotes crecen poco y se retrasa la floración.",
      sint: "Plantas pequeñas, de crecimiento lento, con hojas verde oscuro o azuladas que luego toman tonos morados o rojizos, primero en hojas viejas (punta, bordes y peciolo). En casos fuertes puntas y bordes se secan. Pocas raíces, floración y cuajado tardíos, frutos pequeños y maduración tardía." },
    exc: "Rara vez da síntomas directos. Se acumula en el suelo y puede contaminar el agua.",
    ant: "Mucho P reduce la absorción de Zn, Fe, Mn y Cu (más P, menos Zn). El exceso de Ca (suelos calcáreos) precipita fosfatos; en suelos ácidos el Fe y el Al lo fijan.",
    corr: { via: "Suelo, localizado cerca de la raíz al sembrar o al inicio; el foliar solo como apoyo.", fuentes: "Fosfato diamónico (DAP) y monoamónico (MAP), superfosfatos, fosfato de urea; en foliar, fosfatos solubles. Si el suelo es muy ácido, corrige el pH (encalado) para liberar el P fijado.",
      prods: ["Urea Phosphate UP", "Radical Phos", "Soli Phos", "Solugro 12-48-8", "Rayphos", "Vitafol 10-40-10"] },
    cult: { pitahaya: "Tallos de crecimiento lento y poco enraizamiento. Importante en enraizamiento, floración y cuajado.",
      cacao: "Crecimiento lento y hojas pequeñas que no terminan de desarrollar (INPOFOS).",
      maiz: "Hojas bajeras y bordes morados o rojizos en plantas jóvenes, sobre todo con frío; plántulas pequeñas.",
      malanga: "Crecimiento lento, hojas verde oscuro con tonos morados o bronceados en las viejas; menos cormos (orientativo)." } });

  e({ id: "K", sim: "K", nombre: "Potasio", g: "p", ion: "Potasio (K⁺)",
    funcion: "Regula la apertura de estomas y el agua de la planta, activa más de 60 enzimas, mueve los azúcares por el floema y mejora tamaño, color, sabor y poscosecha del fruto. Da resistencia a sequía, frío y enfermedades.",
    suelo: { mov: "Poco a moderadamente móvil", txt: "Se retiene en arcillas y materia orgánica (complejo de cambio), pero se lava en suelos arenosos y con mucha lluvia. Parte queda atrapada entre láminas de arcilla. Los suelos ácidos y de baja capacidad de cambio suelen ser pobres. El exceso de Ca o Mg lo desplaza." },
    abs: { mec: [["di", "p"], ["fm", "s"]], txt: "Llega por difusión (principal) y por flujo de masas (secundario). Se absorbe rápido y de forma activa como K⁺. También entra bien por la hoja en aplicaciones foliares." },
    pl: { mov: "Muy móvil", donde: ["vie"], txt: "Se mueve por xilema y floema; es el catión más abundante en la savia y se redistribuye de hojas viejas a hojas jóvenes, frutos y raíces." },
    def: { donde: ["vie"], patron: ["bor", "man"],
      fisio: "Se pierde el control de estomas y de agua, se frena la síntesis de proteínas y azúcares y su transporte al fruto. Las células de los bordes mueren por falta de turgencia y se acumulan compuestos tóxicos (putrescina) que causan las manchas y la necrosis.",
      sint: "Hojas viejas con clorosis en puntas y bordes que avanza hacia dentro y luego se vuelve necrosis (quemazón marrón en el borde), a veces con manchas. Bordes curvados o enrollados. Frutos pequeños, de poca calidad y maduración despareja; más caída y más sensibilidad a sequía, frío y enfermedades." },
    exc: "No suele verse directo. Con KCl, el cloruro aumenta la salinidad.",
    ant: "Compite con Ca²⁺, Mg²⁺ y NH₄⁺: mucho K, falta Mg (hojas viejas) y Ca (frutos); mucho Ca o Mg, falta K. Vigila las relaciones Ca:Mg:K del análisis de suelo.",
    corr: { via: "Suelo, fraccionado (sobre todo en suelos arenosos), o foliar; clave en el llenado del fruto.", fuentes: "Sulfato de potasio, nitrato de potasio, muriato (KCl; ojo con el cloruro en cultivos sensibles) y fórmulas con K. En foliar, sulfato o nitrato de potasio.",
      prods: ["Sulfato de Potasio GR", "Nitrato de Potasio GR", "Muriato de Potasio GR Blanco", "Soli K", "Agropotasion", "Solei K 44 NT", "Nutriq. Cosecha", "Sugar Express 4-10-40"] },
    cult: { pitahaya: "Estudios en Ecuador reportan al K como el elemento más abundante en los tallos. Falta de K: tallos débiles, menos calidad y menos °Brix en el fruto.",
      cacao: "Hojas viejas con clorosis y quemazón en bordes y puntas, a veces con manchas necróticas; frutos pequeños (INPOFOS).",
      maiz: "Quemazón de bordes y puntas en hojas bajeras; mazorca con puntas sin llenar y tallos débiles (vuelco).",
      malanga: "Cultivo muy demandante de K: bordes de hojas viejas amarillos que se queman y se enrollan; menos y más pequeños cormos. En ñame (tubérculo tropical) es la carencia con síntomas más marcados." } });

  e({ id: "Ca", sim: "Ca", nombre: "Calcio", g: "s", ion: "Calcio (Ca²⁺)",
    funcion: "Forma la pared celular (pectatos de calcio) y da firmeza a tejidos y frutos; mantiene las membranas y participa en señales celulares. Clave para meristemos, puntas de raíz y polen.",
    suelo: { mov: "Poco móvil", txt: "Se retiene en el complejo de cambio; se lava en suelos ácidos y arenosos. Se corrige con encalado (cal agrícola, dolomita) o con yeso (sulfato de calcio, que lleva Ca hacia abajo sin subir el pH). El exceso de K, Mg y NH₄⁺ reduce su absorción." },
    abs: { mec: [["fm", "p"], ["ir", "s"]], txt: "Llega con el agua (flujo de masas) y por contacto al crecer las raíces (intercepción). Solo se absorbe en las puntas jóvenes de la raíz y sube únicamente por el xilema con la transpiración: va a las hojas que más transpiran y llega poco a frutos, brotes y órganos poco transpirantes (humedad alta, noches húmedas)." },
    pl: { mov: "Inmóvil", donde: ["jov"], txt: "Casi no se mueve por el floema: una vez depositado en la pared celular no se reutiliza. Los tejidos nuevos y los frutos dependen del Ca que llega en ese momento por el xilema." },
    def: { donde: ["jov"], patron: ["def", "yem", "bor", "fru"],
      fisio: "Las paredes celulares se debilitan y las membranas pierden integridad. Mueren los meristemos y las puntas de raíz, y los tejidos quedan blandos, necróticos o rajados.",
      sint: "Hojas jóvenes pequeñas, deformadas, con puntas dobladas o en gancho y necrosis de borde y punta; muerte de la yema terminal y de las puntas de raíz (raíces cortas y oscuras). En frutos: pudrición apical, «bitter pit», rajaduras, frutos blandos y mala poscosecha; flores que caen y mal cuajado." },
    exc: "Por sí solo casi no se ve; sube el pH del suelo (encalado excesivo o suelos calcáreos).",
    ant: "Compite con K⁺, Mg²⁺ y NH₄⁺: mucho Ca causa deficiencias de Mg, K, B, Zn, Fe y Mn; mucho K o Mg dificulta absorber Ca. El Ca y el B trabajan juntos en la pared celular.",
    corr: { via: "Suelo con enmiendas según pH y análisis; foliar dirigido a brotes y frutos nuevos, repetido.", fuentes: "Cal agrícola, dolomita (aporta también Mg), yeso agrícola, nitrato de calcio, cloruro de calcio o quelatos foliares. Al ser inmóvil, el foliar debe repetirse en brotes y frutos en crecimiento.",
      prods: ["Nitrato de Calcio + Boro", "Calbit", "Solei CaO 20", "Alcaplant", "Caldolomita", "Calcimend granulado", "Calcimend polvo", "Granumax", "Azufertil 2E"] },
    cult: { pitahaya: "En un estudio DRIS en Ecuador el calcio fue de los nutrientes más limitantes. También se reportan costras blanco-grisáceas con cristales de oxalato de calcio en tallos maduros de Hylocereus (no siempre es deficiencia). Más Ca en el fruto mejora su duración.",
      cacao: "Brotes y hojas nuevas deformadas con puntas y bordes necróticos, raíces cortas. Revisa el pH y el balance Ca:Mg:K (orientativo).",
      maiz: "Hojas nuevas que no se despliegan, pegadas entre sí y con puntas blancas o secas.",
      malanga: "Hojas nuevas deformes, bordes secos y pecíolos quebradizos, en suelos ácidos con poco Ca (orientativo)." } });

  e({ id: "Mg", sim: "Mg", nombre: "Magnesio", g: "s", ion: "Magnesio (Mg²⁺)",
    funcion: "Es el átomo central de la clorofila; activa enzimas de la fotosíntesis y del uso de la energía (ATP), ayuda al transporte de azúcares y a la absorción de fósforo.",
    suelo: { mov: "Moderadamente móvil", txt: "Lo retienen las arcillas y la materia orgánica; se lava en suelos arenosos y ácidos con mucha lluvia. Compite con K, Ca y NH₄⁺. Se corrige con dolomita (encalado + Mg) o con sales de magnesio." },
    abs: { mec: [["fm", "p"], ["ir", "s"]], txt: "Llega con el agua (flujo de masas) y por intercepción radicular. Su absorción está muy competida por K⁺, Ca²⁺ y NH₄⁺. Entra bien por la hoja en aplicaciones foliares (sulfato de magnesio)." },
    pl: { mov: "Móvil", donde: ["vie", "med"], txt: "Se mueve por el floema hacia hojas jóvenes y frutos cuando falta, aunque menos que N, P y K. Los síntomas empiezan en hojas viejas o medias." },
    def: { donde: ["vie", "med"], patron: ["ent"],
      fisio: "Se degrada la clorofila y baja la fotosíntesis. Se acumulan azúcares en la hoja y se frena su transporte; con mucha luz el cloroplasto se daña más.",
      sint: "Amarillamiento entre las nervaduras, que se quedan verdes. Empieza en el borde y avanza al centro, a veces con tonos bronce o rojizos, y puede llegar a necrosis. Queda una zona verde junto a la nervadura y la base de la hoja. Caída temprana de hojas, menos rendimiento y calibre." },
    exc: "Raro. Compacta los suelos con alta relación Mg:Ca.",
    ant: "Competencia de doble vía con K y Ca: mucho K, falta Mg (muy común en hojas viejas con fertilización pesada de K); mucho Mg reduce K y Ca. El NH₄⁺ también la reduce.",
    corr: { via: "Suelo (dolomita o sulfato de magnesio) o foliar para respuesta rápida.", fuentes: "Dolomita o cal dolomítica (si hay que subir el pH), sulfato de magnesio (kieserita o epsomita), óxido de magnesio. En foliar, sulfato de magnesio en dosis bajas y repetido.",
      prods: ["Sulfato de Magnesio GR Kieserite", "Tigsamag 1E", "Tigsamag 4E", "Caldolomita", "Granumax", "Granumax 2.1 S"] },
    cult: { pitahaya: "En los tallos se ve como pérdida de verde; vigila el equilibrio K:Mg si fertilizas fuerte con potasio (orientativo).",
      cacao: "Clorosis entre nervaduras en hojas medias y viejas, común en suelos ácidos con exceso de K.",
      maiz: "Bandas amarillas entre las nervaduras, con aspecto de rosario o rayas, en hojas bajeras y medias.",
      malanga: "Clorosis entre nervaduras en hojas bajeras (orientativo). En ñame, sin Mg las plantas crecieron bien pero no formaron tubérculos." } });

  e({ id: "S", sim: "S", nombre: "Azufre", g: "s", ion: "Sulfato (SO₄²⁻)",
    funcion: "Forma los aminoácidos cisteína y metionina, proteínas, vitaminas y compuestos de olor y sabor (ajo, cebolla, crucíferas). También ayuda a formar clorofila y a fijar N en leguminosas.",
    suelo: { mov: "Móvil (como sulfato)", txt: "El sulfato se lava con la lluvia, sobre todo en suelos arenosos; el S orgánico se libera lento con la mineralización. Suelos pobres en materia orgánica y con lluvias fuertes pueden ser deficientes. El azufre elemental se oxida despacio y acidifica." },
    abs: { mec: [["fm", "p"]], txt: "Llega a la raíz con el agua (flujo de masas) y se absorbe de forma activa como SO₄²⁻. En zonas con contaminación también entra por la hoja como SO₂." },
    pl: { mov: "Poco móvil (intermedia)", donde: ["jov"], txt: "Se mueve poco por el floema, por eso los síntomas salen en hojas jóvenes o en toda la planta; en deficiencias avanzadas también en hojas medias." },
    def: { donde: ["jov"], patron: ["uni", "ena"],
      fisio: "Baja la síntesis de proteínas (cisteína, metionina) y de clorofila; se acumulan N no proteico y nitratos.",
      sint: "Amarillamiento parejo y pálido que empieza en las hojas jóvenes (parece deficiencia de N, pero arriba) y puede abarcar toda la planta. Tallos delgados y duros, poco desarrollo, madurez retrasada y menos proteína." },
    exc: "Raramente tóxico. Puede acidificar el suelo y subir la salinidad.",
    ant: "Compite con Mo (molibdato). Mucho N sin S reduce la eficiencia del N (relación N:S).",
    corr: { via: "Suelo o foliar.", fuentes: "Sulfato de amonio, sulfato de potasio, sulfato de magnesio, yeso, sulfatos de microelementos, tiosulfato; o azufre elemental (lento).",
      prods: ["Sulfato de Amonio Granulado", "Azufertil 2E", "Azufertil 5E", "Sulfato de Potasio GR", "Sulfato de Magnesio GR Kieserite", "Soli Nitro", "Urea+S Active"] },
    cult: { pitahaya: "Tallos nuevos con verde pálido general; se confunde con N (el N afecta lo viejo, el S lo nuevo) (orientativo).",
      cacao: "Síntomas parecidos al N y difíciles de distinguir (INPOFOS); fíjate en que aparecen en hojas jóvenes.",
      maiz: "Clorosis general en hojas nuevas, con rayas pálidas entre nervaduras en las superiores.",
      malanga: "Hojas nuevas pálidas y parejas (orientativo)." } });

  e({ id: "Fe", sim: "Fe", nombre: "Hierro", g: "m", ion: "Hierro ferroso (Fe²⁺); la raíz reduce el Fe³⁺ antes de absorberlo",
    funcion: "Necesario para formar clorofila y para la fotosíntesis y la respiración (citocromos, ferredoxina); participa en la fijación de N.",
    suelo: { mov: "Inmóvil; poco disponible a pH alto", txt: "Con pH alto, suelos calcáreos o muy encharcados se vuelve insoluble o queda bloqueado (exceso de bicarbonatos, P, Mn, Zn y Cu). En suelos ácidos y mal drenados hay mucho Fe soluble y puede ser tóxico. La materia orgánica y los quelatos lo mantienen disponible." },
    abs: { mec: [["di", "p"], ["ir", "s"]], txt: "Llega sobre todo por difusión y también por intercepción. Las raíces lo reducen de Fe³⁺ a Fe²⁺ (dicotiledóneas) o liberan fitosideróforos (gramíneas) antes de absorberlo." },
    pl: { mov: "Poco móvil", donde: ["jov"], txt: "Se mueve poco por el floema; no se reubica desde las hojas viejas, por eso los síntomas salen en hojas jóvenes." },
    def: { donde: ["jov"], patron: ["ent"],
      fisio: "Se frena la formación de clorofila (hojas amarillas o casi blancas) y bajan la fotosíntesis y la respiración. También crecen menos las raíces.",
      sint: "Hojas jóvenes con amarillamiento entre nervaduras muy fino (red verde sobre fondo amarillo claro), que puede llegar a blanco-amarillento con quemadura del borde; las hojas viejas siguen verdes. Brotes cortos. Es frecuente con pH alto o exceso de cal, mal drenaje, raíces dañadas (nematodos) o exceso de P, Mn, Zn y Cu." },
    exc: "Toxicidad en suelos ácidos y anegados: bronceado y puntos marrones en hojas viejas, raíces oscuras.",
    ant: "El exceso de P, Zn, Mn, Cu y bicarbonato reduce su disponibilidad; mucho Fe puede inducir falta de Mn, Zn y P. El nitrato favorece la clorosis; el amonio la reduce.",
    corr: { via: "Quelatos al suelo o foliar; corrige también drenaje y pH.", fuentes: "Quelatos de hierro (EDDHA o HBED estables en pH alto; EDTA o DTPA en pH menores), sulfato ferroso foliar con acidificante; mejora la materia orgánica y el drenaje.",
      prods: ["Magma HQ-Massó", "Grow Combi 1"] },
    cult: { pitahaya: "Aclaramiento general de tallos nuevos en suelos calcáreos o encharcados (orientativo).",
      cacao: "Hojas nuevas amarillas con nervaduras verdes en suelos con poco drenaje o pH alto.",
      maiz: "Rayas amarillo-blanquecinas entre nervaduras en hojas nuevas, a todo lo largo.",
      malanga: "Hojas nuevas pálidas con nervaduras verdes (orientativo)." } });

  e({ id: "Mn", sim: "Mn", nombre: "Manganeso", g: "m", ion: "Manganeso (Mn²⁺)",
    funcion: "Activa enzimas de la fotosíntesis (rotura del agua), de la síntesis de lignina y de la defensa contra radicales libres; ayuda a la absorción de nitrato.",
    suelo: { mov: "Poco móvil; más disponible a pH bajo", txt: "Con pH menor de 5,5 o suelos anegados es muy soluble (puede ser tóxico). Con pH alto (mayor de 6,5), suelos calcáreos u orgánicos queda poco disponible por oxidación." },
    abs: { mec: [["di", "p"], ["fm", "s"]], txt: "Llega por difusión y flujo de masas. Se absorbe como Mn²⁺ por transportadores compartidos con Fe, Zn, Cu, Mg y Ca, por eso hay competencia." },
    pl: { mov: "Poco móvil", donde: ["jov", "med"], txt: "Movilidad limitada en el floema; los síntomas salen en hojas jóvenes o medias." },
    def: { donde: ["jov", "med"], patron: ["ent", "man"],
      fisio: "Se afecta la fotosíntesis (fotosistema II) y la síntesis de clorofila y lignina: la hoja queda con menos pigmento entre las nervaduras.",
      sint: "Hojas jóvenes o medias con clorosis entre nervaduras en red (nervaduras verdes más gruesas que en Fe), con motas amarillo-grisáceas y pequeñas manchas necróticas o puntos marrones." },
    exc: "Hojas viejas con puntos marrón-negros, quemazón y arrugamiento (suelos ácidos y anegados).",
    ant: "Compite con Fe, Mg, Ca, Zn y Cu: exceso de Mn, falta de Fe (clorosis), Mg y Ca; exceso de Fe, falta de Mn.",
    corr: { via: "Foliar (rápido) o suelo; corrige el pH con cuidado.", fuentes: "Sulfato de manganeso, quelatos de Mn en foliar, fórmulas de microelementos. Si el pH es muy alto, acidifica con azufre o fertilizantes acidificantes.",
      prods: ["Soli Plex", "Magma HQ-Massó", "Grow Combi 1"] },
    cult: { pitahaya: "En un estudio DRIS en Ecuador se encontró acumulación excesiva de Mn en pitahaya: es más probable el exceso que la falta. Manchas oscuras en suelo ácido, piensa en exceso.",
      cacao: "Hojas jóvenes con moteado y nervaduras verdes, a veces con puntos necróticos, en suelos de pH alto.",
      maiz: "Rayas cortas y pálidas entre nervaduras en hojas medias y nuevas.",
      malanga: "Hojas con clorosis entre nervaduras y puntos necróticos (orientativo)." } });

  e({ id: "Zn", sim: "Zn", nombre: "Zinc", g: "m", ion: "Zinc (Zn²⁺) o quelato",
    funcion: "Activa enzimas, interviene en la síntesis de auxinas (AIA) y proteínas y en la formación de ribosomas y membranas. Responsable del alargamiento de entrenudos y hojas.",
    suelo: { mov: "Inmóvil; poco disponible a pH alto", txt: "Se retiene en arcillas y materia orgánica. La disponibilidad baja con pH alto (mayor de 7), exceso de P, suelos arenosos, calcáreos o muy lavados y cuando se removió la capa superficial." },
    abs: { mec: [["di", "p"]], txt: "Llega a la raíz casi solo por difusión, así que se absorbe de la zona cercana a las raíces. Entra como Zn²⁺ o como quelato, con competencia de Cu, Fe, Mn y Ca." },
    pl: { mov: "Poco móvil (intermedia)", donde: ["jov", "med"], txt: "Movilidad limitada en el floema; una deficiencia leve se ve en hojas jóvenes o medias." },
    def: { donde: ["jov", "med"], patron: ["def", "ent", "ena"],
      fisio: "Baja la síntesis de auxinas y proteínas, y se acortan entrenudos y hojas: crecimiento en roseta, hojas pequeñas y estrechas.",
      sint: "Entrenudos cortos y hojas jóvenes pequeñas, estrechas y agrupadas en roseta («hoja pequeña»), con clorosis entre nervaduras o bandas amarillas junto a la nervadura central, a veces con manchas bronceadas. Brotes pequeños, poca floración y cuajado." },
    exc: "Toxicidad en suelos ácidos contaminados: manchas marrones y poco desarrollo de raíces.",
    ant: "El exceso de P es la principal causa de deficiencia de Zn (P-Zn). También compiten Ca, Fe, Cu y Mn; mucho Zn induce clorosis por falta de Fe; el N alto aumenta la demanda de Zn.",
    corr: { via: "Foliar para respuesta rápida y suelo en lotes con historial de deficiencia.", fuentes: "Sulfato de zinc (suelo y foliar), quelato Zn-EDTA, óxido de zinc (lento) y fertilizantes con Zn. Evita dosis altas de P.",
      prods: ["Sulfato de Zinc Granulado", "Boro Zinc 10-10", "Soli Tec", "Azufertil 5E", "Tigsamag 4E", "Solei Nitroz 44"] },
    cult: { pitahaya: "Tallos nuevos finos o de crecimiento corto (orientativo).",
      cacao: "Hojas estrechas, en forma de hoz o lanceoladas, con clorosis, en brotes que forman rosetas.",
      maiz: "Bandas blanquecinas anchas a cada lado de la nervadura central en hojas jóvenes; plantas enanas con entrenudos cortos.",
      malanga: "Hojas jóvenes pequeñas con clorosis entre nervaduras (orientativo)." } });

  e({ id: "Cu", sim: "Cu", nombre: "Cobre", g: "m", ion: "Cobre (Cu²⁺)",
    funcion: "Parte de enzimas de la fotosíntesis (plastocianina) y de la lignificación; participa en la formación del polen y en la resistencia a enfermedades.",
    suelo: { mov: "Inmóvil; se une a la materia orgánica", txt: "Se fija muy fuerte a la materia orgánica y a las arcillas. Es deficiente en suelos orgánicos, arenosos o con mucho P y N. Con años de fungicidas cúpricos se acumula en suelos ácidos y puede ser tóxico." },
    abs: { mec: [["di", "p"], ["ir", "s"]], txt: "Llega por difusión y por contacto con la raíz, en cantidades muy pequeñas. La absorción por la hoja (fungicidas cúpricos) es alta." },
    pl: { mov: "Poco móvil", donde: ["jov"], txt: "Movilidad baja o intermedia: se reubica poco desde las hojas viejas, y los síntomas salen en hojas jóvenes y brotes." },
    def: { donde: ["jov"], patron: ["def", "yem", "uni"],
      fisio: "Se afecta la lignificación y la formación del polen: los tejidos nuevos se doblan y quedan débiles, y baja la fotosíntesis.",
      sint: "Hojas jóvenes pálidas con puntas blanquecinas que se enrollan, tallos débiles que se doblan, torcedura y secado de brotes (muerte regresiva). En cereales, puntas blancas y espigas vacías por esterilidad del polen." },
    exc: "Raíces oscuras y con pocos pelos, crecimiento detenido; frecuente tras años de aspersiones cúpricas en suelos ácidos.",
    ant: "Compite con Fe, Zn y Mn: mucho Cu induce clorosis por falta de Fe; mucho N, P o Zn inducen deficiencia de Cu.",
    corr: { via: "Foliar con sulfato o quelato en dosis bajas; revisa el historial de fungicidas cúpricos.", fuentes: "Sulfato de cobre, oxicloruro, quelato de cobre y fórmulas de microelementos. Evita dosis altas (fitotoxicidad).",
      prods: ["Grow Combi 1"] },
    cult: { pitahaya: "Poco documentado; los fungicidas cúpricos ya aportan Cu, revisa antes de añadir más.",
      cacao: "Poco frecuente; brotes que se secan desde la punta (muerte regresiva) y hojas con borde enrollado.",
      maiz: "Hojas jóvenes retorcidas con puntas amarillas o secas; poca polinización.",
      malanga: "Hojas nuevas pálidas y enrolladas; poco documentado." } });

  e({ id: "B", sim: "B", nombre: "Boro", g: "m", ion: "Ácido bórico (H₃BO₃, sin carga) y borato",
    funcion: "Estructura la pared celular (une pectinas), alarga raíces y brotes, permite germinar el polen y crecer el tubo polínico, y ayuda a transportar azúcares. Clave en floración y cuajado.",
    suelo: { mov: "Móvil (se lava); escaso en suelos arenosos y ácidos", txt: "El ácido bórico se lava fácil en suelos arenosos y con mucha lluvia; es poco en suelos ácidos y pobres en materia orgánica. La sequía reduce su disponibilidad y el pH alto lo fija. El margen entre deficiencia y toxicidad es muy estrecho." },
    abs: { mec: [["fm", "p"]], txt: "Llega con el agua (flujo de masas) y entra como ácido bórico sin carga, por difusión pasiva a través de la membrana y por canales. Casi todo se absorbe con la transpiración. También entra por la hoja, pero se mueve poco." },
    pl: { mov: "Inmóvil (en la mayoría de las especies)", donde: ["jov"], txt: "No se redistribuye por el floema en casi todas las especies (solo en las que transportan polioles, como manzano, durazno y apio). Por eso sufren primero los tejidos nuevos y los órganos de baja transpiración." },
    def: { donde: ["jov"], patron: ["def", "yem", "fru", "ena"],
      fisio: "Las paredes celulares quedan frágiles, los meristemos de brotes y raíces dejan de dividirse y alargarse, falla la polinización y el cuajado y los tejidos se vuelven quebradizos.",
      sint: "Muerte de la yema terminal y brotes con entrenudos cortos; hojas jóvenes pequeñas, gruesas, quebradizas y deformadas; raíces cortas y engrosadas. Flores que abortan o cuajan mal; frutos deformes, con rajaduras, corchosidad interna o manchas; tallos y pecíolos agrietados." },
    exc: "Rango muy estrecho: quemazón y necrosis en borde y punta de hojas viejas (el B se acumula en los bordes), amarillamiento y manchas marrones. Las plántulas son muy sensibles.",
    ant: "El exceso de Ca puede inducir deficiencia de B. Mucho N o K y la sequía aumentan la deficiencia.",
    corr: { via: "Foliar (preventivo antes de floración) o suelo en dosis muy bajas; cuidado con la toxicidad.", fuentes: "Ácido bórico, bórax, solubor (octaborato) y fertilizantes con B. Aplica en dosis bajas y bien repartidas, antes de la floración; una sobredosis daña.",
      prods: ["Newfol Boro", "Ácido Bórico", "Boro Zinc 10-10", "Nitrato de Calcio + Boro", "Soli Plex", "Soli Tec"] },
    cult: { pitahaya: "Clave en floración y cuajado; falta de B se asocia a flores que abortan, frutos deformes y tallos nuevos quebradizos (orientativo).",
      cacao: "Brotes nuevos deformados y hojas jóvenes pequeñas y coriáceas; flores que no cuajan.",
      maiz: "Hojas nuevas pegadas con rayas translúcidas; mazorcas con mal llenado de granos.",
      malanga: "Hojas nuevas deformes y pecíolos con rajaduras (orientativo)." } });

  e({ id: "Mo", sim: "Mo", nombre: "Molibdeno", g: "m", ion: "Molibdato (MoO₄²⁻)",
    funcion: "Forma parte de las enzimas nitrato reductasa y nitrogenasa: convierte el nitrato en amonio dentro de la planta y fija N en leguminosas.",
    suelo: { mov: "Móvil como molibdato; más disponible a pH alto", txt: "A diferencia de los otros micros, se hace más disponible con pH alto y menos en suelos ácidos (se fija con Fe y Al); el encalado lo corrige. Los suelos ácidos, lavados y ricos en óxidos de Fe y Al suelen ser deficientes." },
    abs: { mec: [["fm", "p"]], txt: "Llega con el agua (flujo de masas) y se absorbe como molibdato, en cantidades muy bajas. Compite con sulfato y fosfato." },
    pl: { mov: "Medianamente móvil", donde: ["vie", "med"], txt: "Movilidad moderada; los síntomas salen en hojas medias y viejas (como el N) y a veces en las jóvenes si la deficiencia es severa." },
    def: { donde: ["vie", "med"], patron: ["uni", "ent", "man"],
      fisio: "Sin nitrato reductasa el nitrato se acumula y baja la síntesis de proteínas; parece falta de N aunque haya N en el suelo.",
      sint: "Amarillamiento pálido, parejo o entre nervaduras, en hojas viejas o medias, con bordes enrollados hacia arriba (forma de copa) y manchas necróticas. En crucíferas, hojas deformes («cola de látigo»); en leguminosas, nódulos pálidos y poco N fijado." },
    exc: "Rara vez da síntomas en la planta; los forrajes con exceso de Mo pueden intoxicar al ganado.",
    ant: "Compite con sulfato y fosfato; el S alto reduce el Mo y el pH bajo lo bloquea.",
    corr: { via: "Si el pH es bajo, primero encalar; si se confirma, tratar la semilla o foliar en dosis mínimas.", fuentes: "Molibdato de sodio o de amonio (dosis de gramos por hectárea) y fórmulas de microelementos con Mo. Prioriza corregir el pH.",
      prods: ["Grow Combi 1"] },
    cult: { pitahaya: "Poco documentado; no suele ser limitante.",
      cacao: "Poco frecuente; piensa en Mo si hay hojas viejas pálidas, suelo ácido y N suficiente (orientativo).",
      maiz: "Poco frecuente.",
      malanga: "Poco documentado." } });

  e({ id: "Cl", sim: "Cl", nombre: "Cloro", g: "m", ion: "Cloruro (Cl⁻)",
    funcion: "Participa en la rotura del agua de la fotosíntesis, regula estomas y el balance osmótico y activa enzimas. Se necesita poco, pero la planta lo absorbe en cantidad.",
    suelo: { mov: "Muy móvil", txt: "Se lava con facilidad con las lluvias. Normalmente se aporta con KCl, agua de riego y lluvia. En suelos salinos hay exceso." },
    abs: { mec: [["fm", "p"]], txt: "Llega con el agua (flujo de masas) y se absorbe rápido y de forma activa como Cl⁻. Las deficiencias son poco frecuentes." },
    pl: { mov: "Móvil", donde: ["jov"], txt: "Se mueve libre en xilema y floema; en deficiencia los síntomas salen en hojas jóvenes y medias por la alta demanda." },
    def: { donde: ["jov"], patron: ["uni", "man"],
      fisio: "Hay menos rotura del agua en la fotosíntesis y el estoma se regula mal: la planta pierde turgencia.",
      sint: "Poco frecuente: marchitez de hojas jóvenes, clorosis moteada entre nervaduras, bronceado y manchas necróticas, hojas pequeñas en forma de copa y raíces cortas y engrosadas." },
    exc: "Es más frecuente que la deficiencia: quemazón de bordes y puntas (parecida a la de K), amarillamiento y caída prematura, y menor calidad de fruto. Cultivos sensibles (cacao, aguacate, cítricos, frutales, papa) con KCl o agua salina.",
    ant: "Compite con nitrato y sulfato en la absorción; mucho Cl reduce N y S. El KCl aporta Cl.",
    corr: { via: "Casi nunca hace falta; con KCl, lluvia o riego suele alcanzar.", fuentes: "El muriato de potasio (KCl) lo aporta. Si hay exceso, usa fuentes sin cloruro (sulfato o nitrato de potasio) y lava con agua de buena calidad.",
      prods: ["Muriato de Potasio GR Blanco", "Sulfato de Potasio GR", "Nitrato de Potasio GR"] },
    cult: { pitahaya: "Para suelos con sales, prefiere fuentes de potasio sin cloruro; revisa la conductividad (orientativo).",
      cacao: "Sensible al exceso de cloruro: en suelos con sales prefiere sulfato o nitrato de potasio.",
      maiz: "Tolerante; el KCl suele ir bien.",
      malanga: "Poco documentado." } });

  e({ id: "Ni", sim: "Ni", nombre: "Níquel", g: "m", ion: "Níquel (Ni²⁺)",
    funcion: "Parte de la ureasa (descompone la urea en amonio); activa el metabolismo del N. Se requiere en cantidades ínfimas.",
    suelo: { mov: "Poco móvil; más disponible a pH bajo", txt: "Se une a óxidos de hierro y manganeso y a la materia orgánica; es más disponible a pH bajo. Normalmente basta con el que aportan el suelo, el agua y las impurezas de fertilizantes y semillas." },
    abs: { mec: [["di", "p"], ["fm", "s"]], txt: "Se absorbe en cantidades muy pequeñas como Ni²⁺ por los mismos transportadores de Zn, Fe y Cu; llega por difusión y con el agua." },
    pl: { mov: "Móvil", donde: ["jov"], txt: "Se mueve bien por el floema; los síntomas salen en puntas de hojas jóvenes por la alta demanda del ápice." },
    def: { donde: ["jov"], patron: ["bor", "man"],
      fisio: "Sin ureasa la urea se acumula en la punta de la hoja y causa necrosis; baja el uso del N y germina peor la semilla.",
      sint: "Rara en campo: puntas de hojas jóvenes necróticas con halo amarillo (por acumulación de urea), hojas jóvenes redondeadas («oreja de ratón» en nogal pecán), brotes en roseta y germinación pobre. Aparece donde se aplica mucha urea foliar; confirma con análisis." },
    exc: "Tóxico en suelos serpentínicos o contaminados: clorosis y manchas.",
    ant: "Compite con Zn, Fe, Cu y Mn; el exceso reduce Fe y Zn e induce clorosis de Fe.",
    corr: { via: "Casi no se corrige: confirma con análisis y descarta otras causas.", fuentes: "Sulfato de níquel foliar (cantidades mínimas) solo con diagnóstico y casos documentados.", prods: [] },
    cult: { pitahaya: "No documentado en pitahaya.", cacao: "No documentado.", maiz: "No documentado.", malanga: "No documentado." } });

  // ---------------- dibujos de hoja (simulación del síntoma) ----------------
  const HOJA = "M60 8C98 40 104 98 60 152C16 98 22 40 60 8Z";
  const VERDE = "#3f9142";
  const venas = (col, w) => `<g stroke="${col}" stroke-width="${w}" fill="none" stroke-linecap="round"><path d="M60 14V150"/><path d="M60 40L84 26M60 62L92 44M60 84L96 64M60 106L92 88M60 128L80 114M60 40L36 26M60 62L28 44M60 84L24 64M60 106L28 88M60 128L40 114"/></g>`;
  const circ = (pts, r, col, op) => pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" opacity="${op || 1}"/>`).join("");
  function hoja(id) {
    const u = "nh" + id; let path = HOJA, fondo = VERDE, vc = "#2c6e36", vw = 1.8, a = "", b = "";
    switch (id) {
      case "N": fondo = "#d9db52"; vc = "#c4c83c"; a = `<path d="M60 150C28 124 36 100 60 92C84 100 92 124 60 150Z" fill="#79b04a" opacity=".85"/>`; break;
      case "P": fondo = "#2d6a3d"; vc = "#22522f"; a = `<ellipse cx="60" cy="26" rx="42" ry="36" fill="#7b3f86" opacity=".6"/><path d="${HOJA}" fill="none" stroke="#7b3f86" stroke-width="18" opacity=".45"/>`; break;
      case "K": fondo = VERDE; b = `<path d="${HOJA}" fill="none" stroke="#e3d24a" stroke-width="28"/><path d="${HOJA}" fill="none" stroke="#8a5a2b" stroke-width="13"/>` + circ([[44, 60], [78, 74], [50, 100]], 2.4, "#7a5230", .9); break;
      case "Mg": fondo = "#e1d94d"; vc = "#4aa040"; vw = 3.2; a = `<path d="M60 14V150" stroke="#4aa040" stroke-width="16"/>`; b = `<path d="${HOJA}" fill="none" stroke="#b5833a" stroke-width="12" opacity=".4"/>`; break;
      case "Fe": fondo = "#eff18e"; vc = "#4aa040"; vw = 2; break;
      case "Mn": fondo = "#9cc94c"; vc = "#2f7a36"; vw = 2.8; a = circ([[40, 50], [82, 60], [46, 90], [78, 100], [60, 122]], 6, "#e4e18c", .75); b = circ([[44, 62], [74, 56], [50, 96], [82, 94], [62, 116], [38, 84]], 1.7, "#6b4a2b"); break;
      case "Zn": path = "M60 10C82 44 84 100 60 152C36 100 38 44 60 10Z"; fondo = VERDE; a = `<path d="M50 24V150M70 24V150" stroke="#e8df52" stroke-width="12" fill="none"/>`; break;
      case "Cu": fondo = "#7fae55"; vc = "#5d8c42"; b = `<path d="M60 8C84 30 92 50 94 70L26 70C28 50 36 30 60 8Z" fill="#ebe9cb" opacity=".92"/><path d="M60 20C52 40 50 58 56 70" stroke="#a5a37c" stroke-width="2" fill="none"/>`; break;
      case "B": path = "M60 14C86 24 98 52 98 74C110 92 94 120 78 132C72 146 52 150 46 138C28 126 16 100 26 80C20 56 34 26 60 14Z"; fondo = "#2d6a3d"; vc = "#22522f"; vw = 2.4;
        b = `<path d="M60 14C74 20 82 30 86 42L34 42C40 28 50 20 60 14Z" fill="#6b4a2b" opacity=".9"/><path d="M30 70C40 66 44 76 54 72M70 96C80 92 86 102 94 98M36 110C46 106 50 116 60 112" stroke="#8fc07f" stroke-width="2" fill="none" opacity=".7"/>`; break;
      case "Ca": path = "M72 10C88 12 96 24 88 34C102 56 100 98 60 150C18 100 20 46 52 26C60 20 66 14 72 10Z"; fondo = VERDE;
        b = `<path d="${path}" fill="none" stroke="#7a5230" stroke-width="12"/><path d="M72 10C88 12 96 24 88 34L50 34C58 24 66 16 72 10Z" fill="#6b4a2b"/>`; break;
      case "S": fondo = "#e4e66e"; vc = "#cbd24c"; break;
      case "Mo": fondo = "#9bc653"; a = `<ellipse cx="42" cy="56" rx="12" ry="18" fill="#e3de62" opacity=".85"/><ellipse cx="80" cy="66" rx="12" ry="18" fill="#e3de62" opacity=".85"/><ellipse cx="46" cy="104" rx="10" ry="16" fill="#e3de62" opacity=".85"/><ellipse cx="78" cy="108" rx="10" ry="16" fill="#e3de62" opacity=".85"/>`;
        b = `<path d="${HOJA}" fill="none" stroke="#8a5a2b" stroke-width="6" stroke-dasharray="6 5"/>`; break;
      case "Cl": fondo = "#8fbf55"; a = `<ellipse cx="38" cy="50" rx="14" ry="20" fill="#b58a3a" opacity=".65"/><ellipse cx="84" cy="70" rx="14" ry="22" fill="#b58a3a" opacity=".65"/><ellipse cx="50" cy="112" rx="12" ry="18" fill="#b58a3a" opacity=".6"/>`; b = circ([[40, 52], [86, 72], [52, 114]], 2.2, "#5a3d1d"); break;
      case "Ni": fondo = VERDE; b = `<path d="M60 8C84 30 94 50 96 66L24 66C26 50 36 30 60 8Z" fill="#e0d84c" opacity=".85"/><path d="M60 8C78 24 84 36 86 48L34 48C36 36 42 24 60 8Z" fill="#7a5230"/>`; break;
    }
    return `<svg class="nu-hoja" viewBox="0 0 120 160" role="img" aria-label="Hoja con deficiencia de ${id}"><defs><clipPath id="${u}"><path d="${path}"/></clipPath></defs><path d="${path}" fill="${fondo}"/><g clip-path="url(#${u})">${a}${venas(vc, vw)}${b}</g><path d="${path}" fill="none" stroke="#1f4d26" stroke-opacity=".35" stroke-width="1.5"/></svg>`;
  }
  // esquema de planta: en rojo, la zona donde aparece primero
  function planta(zonas) {
    const niveles = { vie: 118, med: 84, jov: 50 }, sel = (k) => zonas.includes(k);
    const hoj = (y, hl) => { const f = hl ? "#ff6a00" : "#d6dfd0", st = hl ? "#8f3600" : "#9fae98", w = hl ? 1.8 : 1; return `<ellipse cx="25" cy="${y}" rx="16" ry="7" transform="rotate(-22 25 ${y})" fill="${f}" stroke="${st}" stroke-width="${w}"/><ellipse cx="65" cy="${y}" rx="16" ry="7" transform="rotate(22 65 ${y})" fill="${f}" stroke="${st}" stroke-width="${w}"/>${hl ? `<path d="M3 ${y}l9 -6v12z" fill="#ff6a00" stroke="#8f3600" stroke-width="1.2"/>` : ""}`; };
    return `<svg class="nu-planta" viewBox="0 0 90 140" role="img" aria-label="Zona de la planta donde aparece primero (en naranja)"><path d="M45 134V22" stroke="#7d9a68" stroke-width="3.5" fill="none"/><ellipse cx="45" cy="16" rx="8" ry="11" fill="${sel("jov") ? "#ff6a00" : "#d6dfd0"}" stroke="${sel("jov") ? "#8f3600" : "#9fae98"}" stroke-width="${sel("jov") ? 1.8 : 1}"/>${hoj(niveles.jov, sel("jov"))}${hoj(niveles.med, sel("med"))}${hoj(niveles.vie, sel("vie"))}<path d="M30 134H60" stroke="#8a6a3b" stroke-width="3"/></svg>`;
  }
  // tallo (cladodio) de pitahaya: no tiene hojas, el síntoma se ve en el tallo
  function tallo(n) {
    const pt = n.def.patron, u = "nt" + n.id;
    const TALLO = "M44 6C52 2 68 2 76 6C80 20 76 30 80 44C76 58 80 72 76 86C80 100 76 112 80 126C72 134 50 134 40 126C44 112 40 100 44 86C40 72 44 58 44 44C40 30 44 20 44 6Z";
    let fondo = "#4d9a45", a = "", b = "";
    if (pt.includes("uni") || pt.includes("ent")) fondo = pt.includes("uni") ? "#d3d86a" : "#a9cf5c";
    if (pt.includes("mor")) a += `<ellipse cx="60" cy="10" rx="30" ry="26" fill="#7b3f86" opacity=".5"/>`;
    if (pt.includes("bor")) b += `<path d="${TALLO}" fill="none" stroke="#8a5a2b" stroke-width="9"/>`;
    if (pt.includes("man") || pt.includes("fru")) b += [[54, 40], [68, 62], [52, 90], [66, 108]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="#6b4a2b" opacity=".9"/>`).join("");
    if (pt.includes("yem") || pt.includes("def")) b += `<path d="M44 6C52 2 68 2 76 6L78 26L42 26Z" fill="#6b4a2b" opacity=".85"/>`;
    const areolas = [[44, 30], [76, 30], [44, 60], [76, 60], [44, 90], [76, 90], [44, 118], [76, 118]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#e8e2c8"/>`).join("");
    return `<svg class="nu-hoja nu-tallo" viewBox="0 0 120 140" role="img" aria-label="Tallo de pitahaya con deficiencia de ${n.id}"><defs><clipPath id="${u}"><path d="${TALLO}"/></clipPath></defs><path d="${TALLO}" fill="${fondo}"/><g clip-path="url(#${u})">${a}<path d="M60 4V132" stroke="#2f6e36" stroke-width="2.5" opacity=".6"/>${b}</g>${areolas}<path d="${TALLO}" fill="none" stroke="#1f4d26" stroke-opacity=".4" stroke-width="1.5"/></svg>`;
  }
  // % del elemento que llega a la raíz por [intercepción, flujo de masas, difusión] (maíz). Macros: Havlin et al. 2005 (en Spectrum Analytic); Mn calculado de Barber (Univ. de Florida, IFAS).
  const REP = { N: [1, 99, 0], P: [2, 4, 94], K: [2, 20, 78], Ca: [12, 88, 0], Mg: [27, 73, 0], S: [4, 94, 2], Mn: [43, 22, 35] };
  const REP_EST = { Mn: true };
  const REP_COL = ["#8a5a2b", "#2f7fc1", "#e0a526"], REP_NOM = ["Intercepción", "Flujo de masas", "Difusión"];
  function repTxt(id, corto) { const r = REP[id]; if (!r) return ""; const o = r.map((v, i) => [v, i]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0]); return o.map(([v, i]) => (corto ? REP_NOM[i].toLowerCase() : REP_NOM[i]) + " " + v + " %").join(" · "); }
  function repBarra(id) { const r = REP[id]; if (!r) return ""; return `<div class="nu-rep" role="img" aria-label="${repTxt(id)}">${r.map((v, i) => v > 0 ? `<span style="flex:${v};background:${REP_COL[i]}">${v >= 12 ? v + " %" : ""}</span>` : "").join("")}</div><div class="nu-rep-l">${r.map((v, i) => v > 0 ? `<span><i style="background:${REP_COL[i]}"></i>${REP_NOM[i]} ${v} %</span>` : "").join("")}</div>`; }
  window.Nutri = { lista: E, MEC, DONDE, PATRON, GRUPOS, hoja, planta, tallo, REP, REP_EST, repTxt, repBarra };
})();
