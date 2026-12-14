/* Productos de otras marcas (no son del portafolio) y grupo químico por ingrediente activo.
   Sirve para la asesoría rápida: si el agricultor aplicó un producto de otra marca, la app sabe su grupo
   FRAC / IRAC y evita repetirlo. Los que el agricultor agrega se guardan en la base (otros_productos). */
(function (g) {
  "use strict";
  // ingrediente activo → grupo (FRAC fungicidas, IRAC insecticidas/acaricidas, HRAC herbicidas)
  const IA = {
    // FRAC
    "mancozeb": "FRAC M03", "maneb": "FRAC M03", "propineb": "FRAC M03", "metiram": "FRAC M03", "zineb": "FRAC M03", "ziram": "FRAC M03", "thiram": "FRAC M03", "tiram": "FRAC M03",
    "clorotalonil": "FRAC M05", "chlorothalonil": "FRAC M05", "captan": "FRAC M04", "folpet": "FRAC M04", "azufre": "FRAC M02", "sulfur": "FRAC M02",
    "cobre": "FRAC M01", "oxicloruro": "FRAC M01", "hidroxido de cobre": "FRAC M01", "sulfato de cobre": "FRAC M01", "oxido cuproso": "FRAC M01",
    "difenoconazol": "FRAC 3", "propiconazol": "FRAC 3", "tebuconazol": "FRAC 3", "epoxiconazol": "FRAC 3", "ciproconazol": "FRAC 3", "cyproconazol": "FRAC 3",
    "hexaconazol": "FRAC 3", "flutriafol": "FRAC 3", "triadimenol": "FRAC 3", "triadimefon": "FRAC 3", "flusilazol": "FRAC 3", "metconazol": "FRAC 3", "protioconazol": "FRAC 3", "prothioconazol": "FRAC 3",
    "tetraconazol": "FRAC 3", "miclobutanil": "FRAC 3", "penconazol": "FRAC 3", "procloraz": "FRAC 3", "prochloraz": "FRAC 3", "imazalil": "FRAC 3", "bromuconazol": "FRAC 3", "fenbuconazol": "FRAC 3", "mefentrifluconazol": "FRAC 3",
    "azoxistrobin": "FRAC 11", "pyraclostrobin": "FRAC 11", "piraclostrobin": "FRAC 11", "trifloxistrobin": "FRAC 11", "kresoxim": "FRAC 11", "picoxistrobin": "FRAC 11", "fluoxastrobin": "FRAC 11", "famoxadona": "FRAC 11",
    "metalaxil": "FRAC 4", "mefenoxam": "FRAC 4", "benalaxil": "FRAC 4",
    "boscalid": "FRAC 7", "fluopyram": "FRAC 7", "fluxapiroxad": "FRAC 7", "fluxapyroxad": "FRAC 7", "bixafen": "FRAC 7", "isopirazam": "FRAC 7", "pidiflumetofen": "FRAC 7", "carboxin": "FRAC 7", "flutolanil": "FRAC 7", "penflufen": "FRAC 7", "sedaxano": "FRAC 7",
    "carbendazim": "FRAC 1", "benomil": "FRAC 1", "benomyl": "FRAC 1", "tiabendazol": "FRAC 1", "tiofanato": "FRAC 1", "thiophanate": "FRAC 1",
    "cimoxanil": "FRAC 27", "cymoxanil": "FRAC 27", "dimetomorf": "FRAC 40", "dimethomorph": "FRAC 40", "mandipropamid": "FRAC 40", "iprovalicarb": "FRAC 40", "bentiavalicarb": "FRAC 40",
    "propamocarb": "FRAC 28", "fosetil": "FRAC P07", "fosfito": "FRAC P07", "fosfonato": "FRAC P07", "acido fosforoso": "FRAC P07",
    "fluopicolide": "FRAC 43", "oxatiapiprolina": "FRAC 49", "ametoctradina": "FRAC 45", "ciazofamida": "FRAC 21", "cyazofamid": "FRAC 21", "amisulbrom": "FRAC 21",
    "fluazinam": "FRAC 29", "iprodiona": "FRAC 2", "iprodione": "FRAC 2", "procimidona": "FRAC 2", "fludioxonil": "FRAC 12", "ciprodinil": "FRAC 9", "cyprodinil": "FRAC 9", "pirimetanil": "FRAC 9", "pyrimethanil": "FRAC 9",
    "fenhexamida": "FRAC 17", "fenhexamid": "FRAC 17", "pencicuron": "FRAC 20", "pencycuron": "FRAC 20", "validamicina": "FRAC U18", "kasugamicina": "FRAC 24", "estreptomicina": "FRAC 25", "oxitetraciclina": "FRAC 41",
    "quintozeno": "FRAC 14", "pentacloronitrobenceno": "FRAC 14", "tolclofos": "FRAC 14", "himexazol": "FRAC 32", "hymexazol": "FRAC 32", "spiroxamina": "FRAC 5", "fenpropimorf": "FRAC 5", "dodemorf": "FRAC 5", "tridemorf": "FRAC 5",
    "quinoxifen": "FRAC 13", "metrafenona": "FRAC 50", "ciflufenamid": "FRAC U06", "zoxamida": "FRAC 22", "fenamidona": "FRAC 11", "acibenzolar": "FRAC P01",
    "bacillus subtilis": "FRAC BM02", "bacillus pumilus": "FRAC BM02", "bacillus amyloliquefaciens": "FRAC BM02", "trichoderma": "FRAC BM02",
    // IRAC
    "clorpirifos": "IRAC 1B", "chlorpyrifos": "IRAC 1B", "profenofos": "IRAC 1B", "diazinon": "IRAC 1B", "malation": "IRAC 1B", "malathion": "IRAC 1B", "dimetoato": "IRAC 1B", "acefato": "IRAC 1B", "metamidofos": "IRAC 1B", "etoprofos": "IRAC 1B", "terbufos": "IRAC 1B", "fenamifos": "IRAC 1B", "triclorfon": "IRAC 1B", "metil paration": "IRAC 1B",
    "carbofuran": "IRAC 1A", "carbaril": "IRAC 1A", "metomil": "IRAC 1A", "methomyl": "IRAC 1A", "tiodicarb": "IRAC 1A", "oxamil": "IRAC 1A", "carbosulfan": "IRAC 1A",
    "cipermetrina": "IRAC 3A", "cypermethrin": "IRAC 3A", "lambdacialotrina": "IRAC 3A", "lambda cihalotrina": "IRAC 3A", "lambda cyhalothrin": "IRAC 3A", "deltametrina": "IRAC 3A", "bifentrina": "IRAC 3A", "permetrina": "IRAC 3A",
    "alfacipermetrina": "IRAC 3A", "zetacipermetrina": "IRAC 3A", "betaciflutrina": "IRAC 3A", "ciflutrina": "IRAC 3A", "fenvalerato": "IRAC 3A", "esfenvalerato": "IRAC 3A", "fenpropatrin": "IRAC 3A", "teflutrina": "IRAC 3A", "gamma cihalotrina": "IRAC 3A",
    "imidacloprid": "IRAC 4A", "tiametoxam": "IRAC 4A", "thiamethoxam": "IRAC 4A", "acetamiprid": "IRAC 4A", "clotianidina": "IRAC 4A", "dinotefuran": "IRAC 4A", "tiacloprid": "IRAC 4A", "sulfoxaflor": "IRAC 4C", "flupiradifurona": "IRAC 4D",
    "spinosad": "IRAC 5", "spinetoram": "IRAC 5", "abamectina": "IRAC 6", "abamectin": "IRAC 6", "emamectina": "IRAC 6", "milbemectina": "IRAC 6", "lepimectina": "IRAC 6",
    "piriproxifen": "IRAC 7C", "fenoxicarb": "IRAC 7B", "pimetrozina": "IRAC 9B", "flonicamid": "IRAC 29", "clofentezina": "IRAC 10A", "hexitiazox": "IRAC 10A", "etoxazol": "IRAC 10B",
    "bacillus thuringiensis": "IRAC 11A", "diafentiuron": "IRAC 12A", "propargite": "IRAC 12C", "tetradifon": "IRAC 12D", "clorfenapir": "IRAC 13", "sulfluramida": "IRAC 13", "cartap": "IRAC 14", "tiociclam": "IRAC 14", "thiocyclam": "IRAC 14",
    "lufenuron": "IRAC 15", "novaluron": "IRAC 15", "teflubenzuron": "IRAC 15", "triflumuron": "IRAC 15", "diflubenzuron": "IRAC 15", "flufenoxuron": "IRAC 15", "buprofezin": "IRAC 16", "ciromazina": "IRAC 17",
    "metoxifenozida": "IRAC 18", "tebufenozida": "IRAC 18", "amitraz": "IRAC 19", "bifenazate": "IRAC 20D", "acequinocil": "IRAC 20B", "fenpiroximato": "IRAC 21A", "piridaben": "IRAC 21A", "tebufenpirad": "IRAC 21A", "fenazaquin": "IRAC 21A",
    "indoxacarb": "IRAC 22A", "metaflumizona": "IRAC 22B", "spirotetramat": "IRAC 23", "spiromesifen": "IRAC 23", "spirodiclofen": "IRAC 23", "cienopirafen": "IRAC 25A", "cyenopyrafen": "IRAC 25A", "ciflumetofen": "IRAC 25A",
    "clorantraniliprol": "IRAC 28", "chlorantraniliprole": "IRAC 28", "ciantraniliprol": "IRAC 28", "flubendiamida": "IRAC 28", "ciclaniliprol": "IRAC 28", "fipronil": "IRAC 2B", "endosulfan": "IRAC 2A",
    "azadiractina": "IRAC UN", "azadirachtina": "IRAC UN", "neem": "IRAC UN", "beauveria": "IRAC UNF", "metarhizium": "IRAC UNF", "fluensulfona": "IRAC N-UN",
    // HRAC
    "glifosato": "HRAC 9", "glyphosate": "HRAC 9", "glufosinato": "HRAC 10", "paraquat": "HRAC 22", "diquat": "HRAC 22", "2 4 d": "HRAC 4", "2,4-d": "HRAC 4", "2 4d": "HRAC 4", "picloram": "HRAC 4", "triclopir": "HRAC 4", "fluroxipir": "HRAC 4", "dicamba": "HRAC 4", "aminopiralid": "HRAC 4",
    "atrazina": "HRAC 5", "ametrina": "HRAC 5", "diuron": "HRAC 5", "propanil": "HRAC 5", "metribuzina": "HRAC 5", "nicosulfuron": "HRAC 2", "metsulfuron": "HRAC 2", "bispiribac": "HRAC 2", "imazetapir": "HRAC 2", "halosulfuron": "HRAC 2",
    "oxifluorfen": "HRAC 14", "fomesafen": "HRAC 14", "saflufenacil": "HRAC 14", "pendimetalina": "HRAC 3", "metolaclor": "HRAC 15", "fluazifop": "HRAC 1", "cletodim": "HRAC 1", "haloxifop": "HRAC 1", "quizalofop": "HRAC 1", "isoxaflutol": "HRAC 27", "mesotriona": "HRAC 27", "clomazona": "HRAC 13", "bentazona": "HRAC 6", "cihalofop": "HRAC 1", "cyhalofop": "HRAC 1", "butaclor": "HRAC 15", "butachlor": "HRAC 15", "terbutrina": "HRAC 5", "terbutryn": "HRAC 5", "mcpa": "HRAC 4", "florpirauxifen": "HRAC 4", "rinskor": "HRAC 4",
  };
  const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ph/g, "f").replace(/th/g, "t").replace(/y/g, "i").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  const CLAVES = Object.keys(IA).map((k) => ({ k: norm(k), g: IA[k] })).sort((a, b) => b.k.length - a.k.length);

  // «Mancozeb + Cimoxanil» → «FRAC M03 + 27»; «Imidacloprid + Ciflutrina» → «IRAC 4A + 3A»; vacío si no se conoce
  // distancia de edición (Levenshtein) entre dos palabras
  function dist(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length]; }
  function grupoDeIA(ia) {
    const partes = String(ia || "").split(/\+|\/|;|,(?!\s*\d)|\by\b/i).map(norm).filter(Boolean), por = {};
    partes.forEach((p) => {
      // primero el ingrediente escrito completo; si no, el escrito a medias (≥ 6 letras) que empieza igual
      // y por último con un error de escritura (manzoceb = mancozeb, imidacloprit = imidacloprid)
      const c = CLAVES.find((x) => p.includes(x.k)) || CLAVES.find((x) => p.length >= 6 && x.k.startsWith(p))
        || CLAVES.filter((x) => x.k.length >= 6).find((x) => p.split(" ").some((w) => w.length >= 6 && Math.abs(w.length - x.k.length) <= 2 && dist(w, x.k) <= (x.k.length >= 8 ? 2 : 1))); if (!c) return;
      const [pre, cod] = c.g.split(" "); por[pre] = por[pre] || []; if (!por[pre].includes(cod)) por[pre].push(cod);
    });
    return ["FRAC", "IRAC", "HRAC"].filter((p) => por[p]).map((p) => p + " " + por[p].join(" + ")).join(" · ");
  }
  const catDeGrupo = (gr) => /FRAC/.test(gr) ? "Fungicida" : /IRAC/.test(gr) ? "Insecticida" : /HRAC/.test(gr) ? "Herbicida" : "";

  // marcas comerciales frecuentes en el campo ecuatoriano que no están en el portafolio
  const LISTA = [
    ["Coragen", "Clorantraniliprol", "FMC"], ["Benevia", "Ciantraniliprol", "FMC"], ["Talstar", "Bifentrina", "FMC"], ["Furadan", "Carbofuran", "FMC"], ["Rovral", "Iprodiona", "FMC"],
    ["Manzate", "Mancozeb", "UPL"], ["Mancozeb", "Mancozeb", ""], ["Oxicloruro de cobre", "Oxicloruro de cobre", ""], ["Cupravit", "Oxicloruro de cobre", ""], ["Benomil", "Benomil", ""], ["Carbendazim", "Carbendazim", ""], ["Derosal", "Carbendazim", ""], ["Bavistin", "Carbendazim", ""],
    ["Cymoxanil", "Cimoxanil + Mancozeb", ""], ["Phostrol", "Fosfito de potasio", ""], ["Bumper", "Propiconazol", "Adama"], ["Orius", "Tebuconazol", "Adama"], ["Mospilan", "Acetamiprid", ""], ["Rescate", "Acetamiprid", ""],
    ["Cipermetrina", "Cipermetrina", ""], ["Clorpirifos", "Clorpirifos", ""], ["Malathion", "Malation", ""], ["Dimetoato", "Dimetoato", ""], ["Sevin", "Carbaril", ""], ["Mocap", "Etoprofos", ""], ["Counter", "Terbufos", ""],
    ["Abamectina", "Abamectina", ""], ["Proclaim", "Emamectina benzoato", ""], ["Imidacloprid", "Imidacloprid", ""], ["Thiodan", "Endosulfan", ""], ["Sulfocop", "Azufre + Cobre", ""], ["Validacin", "Validamicina", ""], ["Agry-gent", "Estreptomicina + Oxitetraciclina", ""],
    ["Cyperpac", "Cipermetrina", "Agripac"], ["Clorpilaq 48", "Clorpirifos", "Agripac"], ["Profenopac", "Profenofos", "Agripac"], ["Imidalaq", "Imidacloprid", "Agripac"],
    ["Siganex", "Pirimetanil", ""], ["Volley", "Fenpropimorf", ""], ["Tega", "Trifloxistrobin", ""],
    ["Engeo Plus", "Lambdacialotrina + Tiametoxam", ""], ["Evito", "Fluoxastrobin", ""], 
    // Farmagro (catálogo farmagro.com, nov 2026)
    ["Crelyon", "Mefentrifluconazol + Piraclostrobin", "Farmagro"], ["Arado", "Clorotalonil + Dimetomorf", "Farmagro"], ["Canciller 250 EC", "Difenoconazol", "Farmagro"], ["Dalac", "Pirimetanil", "Farmagro"], ["Deluxe", "Tiabendazol", "Farmagro"], ["Glory 75 WG", "Azoxistrobin + Mancozeb", "Farmagro"], ["Investor", "Fenhexamida + Fludioxonil", "Farmagro"], ["Copper Green 25 WG", "Oxicloruro de cobre", "Farmagro"], ["Ionicc 52 SL", "Cobre iónico", "Farmagro"], ["Bacilltic", "Bacillus subtilis + Bacillus amyloliquefaciens", "Farmagro"], ["Kodazo", "Imidacloprid + Bifentrina + Lambdacialotrina", "Farmagro"], ["Antípoda", "Acetamiprid + Piriproxifen", "Farmagro"], ["Premio", "Clorantraniliprol", "Farmagro"], ["Miterra", "Tiametoxam + Lambdacialotrina", "Farmagro"], ["Zero", "Lambdacialotrina", "Farmagro"], ["Acción", "Glifosato", "Farmagro"], ["Arca", "Bispiribac sodio", "Farmagro"], ["Farmaprim", "Atrazina", "Farmagro"], ["Armaize", "Atrazina + Mesotriona", "Farmagro"], ["Clincher EC", "Cihalofop butil", "Farmagro"], ["Desplome", "Glufosinato de amonio", "Farmagro"], ["Divixton Neo", "Florpirauxifen bencil", "Farmagro"], ["Dupla", "Fomesafen + Fluazifop", "Farmagro"], ["Herbix Gold", "Bentazona + MCPA", "Farmagro"], ["Malexone", "Paraquat", "Farmagro"], ["Mazeta", "Imazetapir", "Farmagro"], ["Mazo D", "2,4-D + Aminopiralid", "Farmagro"], ["Metsul", "Metsulfuron metil", "Farmagro"], ["Rabon", "Butaclor", "Farmagro"], ["Rainboturbo", "Terbutrina", "Farmagro"], ["Stam M-4", "Propanil", "Farmagro"], ["Tordon XT", "Aminopiralid + 2,4-D", "Farmagro"], ["Tumbler", "2,4-D", "Farmagro"], ["Verdict Gold", "Haloxifop", "Farmagro"], ["Zeamax Gold", "Nicosulfuron", "Farmagro"],
    ["Glifosato", "Glifosato", ""], ["Paraquat", "Paraquat", ""], ["Amina 2,4-D", "2,4-D", ""], ["Gesapax", "Ametrina", ""], ["Karmex", "Diuron", ""],
    // Agrota (catálogo agricola.agrota.com.ec y Edifarm, dic 2026)
    ["Agrothane", "Dimetomorf + Mancozeb", "Agrota"], ["Bucaner", "Oxicloruro de cobre", "Agrota"], ["Comestar", "Clorotalonil", "Agrota"], ["Docus", "Azoxistrobin + Flutriafol", "Agrota"], ["Fungimaster", "Tebuconazol", "Agrota"], ["Icaro", "Azoxistrobin + Clorotalonil", "Agrota"], ["Legasus", "Azoxistrobin + Dimetomorf", "Agrota"], ["Letal", "Miclobutanil", "Agrota"], ["Paraguas", "Procloraz", "Agrota"], ["Redentor", "Propamocarb", "Agrota"], ["Scoba", "Difenoconazol", "Agrota"], ["Zeol", "Azufre", "Agrota"], ["Siti", "Propineb", "Agrota"], ["Aniquilador", "Deltametrina", "Agrota"], ["Depredador", "Cartap", "Agrota"], ["Estampida", "Fipronil + Lambdacialotrina", "Agrota"], ["Fulminante", "Ciromazina", "Agrota"], ["Kenshi", "Imidacloprid + Lambdacialotrina", "Agrota"], ["Lorfos", "Emamectina benzoato + Lufenuron", "Agrota"], ["Sinodafen", "Diafentiuron", "Agrota"], ["Sinoprid", "Imidacloprid", "Agrota"], ["Skemata", "Lambdacialotrina", "Agrota"], ["Sinozine", "Clofentezina", "Agrota"], ["Sinozox", "Hexitiazox", "Agrota"], ["Yoga", "Abamectina", "Agrota"], ["Atramix", "Nicosulfuron + Mesotriona + Atrazina", "Agrota"],
    // Eurofert (eurofert.com.ec, dic 2026)
    ["Zahyn", "Propamocarb", "Eurofert"], ["Pilarzox", "Ciazofamida + Cimoxanil", "Eurofert"], ["Topsin", "Tiofanato metil", "Eurofert"], ["Opera", "Epoxiconazol + Piraclostrobin", "Eurofert"], ["Elmus", "Fluxapiroxad + Piraclostrobin", "Eurofert"], ["Lonselor", "Fluxapiroxad", "Eurofert"], ["Thala", "Tiametoxam + Lambdacialotrina", "Eurofert"], ["Imida", "Imidacloprid", "Eurofert"], ["Sunfire", "Clorfenapir", "Eurofert"], ["Pilargedon", "Clotianidina + Lambdacialotrina", "Eurofert"], ["Menes", "Hexitiazox", "Eurofert"], ["Prizma", "Tetradifon", "Eurofert"], ["Gluguardian", "Glufosinato de amonio", "Eurofert"], ["Forum DC", "Dimetomorf", "Eurofert"], ["Forum WP", "Dimetomorf", "Eurofert"], ["Acrobat MZ", "Dimetomorf + Mancozeb", "Eurofert"], ["Zampro", "Ametoctradina + Dimetomorf", "Eurofert"], ["Cabrio Top", "Metiram + Piraclostrobin", "Eurofert"], ["Collis", "Boscalid + Kresoxim metil", "Eurofert"], ["Cantus", "Boscalid", "Eurofert"], ["Kumulus DF", "Azufre", "Eurofert"], ["Vivando", "Metrafenona", "Eurofert"], ["Belanty", "Mefentrifluconazol", "Eurofert"], ["Stroby", "Kresoxim metil", "Eurofert"], ["Meltatox", "Dodemorf", "Eurofert"], ["Aviso", "Cimoxanil + Metiram", "Eurofert"], ["Fastac Duo", "Alfacipermetrina + Acetamiprid", "Eurofert"], ["Nomolt", "Teflubenzuron", "Eurofert"], ["Dimilin", "Diflubenzuron", "Eurofert"], ["Danadim", "Dimetoato", "Eurofert"],
  ];
  const OTRAS = LISTA.map(([nombre, ia, empresa]) => { const grupo = grupoDeIA(ia); return { id: "o:" + norm(nombre), nombre, ingrediente_activo: ia.toUpperCase(), grupo, categoria: catDeGrupo(grupo), empresa, otra_marca: true }; });

  g.OtrasMarcas = { grupoDeIA, catDeGrupo, norm, lista: OTRAS };
})(typeof window !== "undefined" ? window : globalThis);
