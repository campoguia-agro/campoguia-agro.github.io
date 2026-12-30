/* Carencia ESTIMADA (días entre la última aplicación y la cosecha) por ingrediente activo.
   Se usa solo cuando el producto no tiene la carencia de su ficha. Son valores referenciales y prudentes
   (se tomó el intervalo más largo que suele aparecer en etiquetas); siempre se debe confirmar en la etiqueta.
   Clave = parte del nombre del ingrediente activo, en minúsculas y sin tildes. En mezclas rige la más larga. */
window.CarenciasEst = {
  // fungicidas
  "azoxistrobin": 14, "metalaxil": 14, "mefenoxam": 14, "mancozeb": 14, "cimoxanil": 14, "clorotalonil": 14, "chlorothalonil": 14,
  "ciproconazol": 14, "difenoconazol": 14, "propiconazol": 21, "penconazol": 14, "epoxiconazol": 21, "fenpropidina": 14,
  "fluazinam": 14, "fosetil": 14, "isopyrazam": 14, "mandipropamid": 7, "oxatiapiprolina": 7, "pidiflumetofen": 14, "fludioxonil": 14,
  "piraclostrobin": 14, "pyraclostrobin": 14, "boscalid": 14, "ciprodinil": 14, "tiabendazol": 14, "kasugamicina": 14,
  "cobre": 7, "azufre": 3, "thiram": 14,
  // insecticidas y acaricidas
  "abamectina": 14, "tiametoxam": 14, "thiametoxan": 14, "acefato": 14, "azadirachtina": 3, "ciantraniliprol": 7, "clorantraniliprol": 7,
  "cipermetrina": 14, "clorpirifos": 21, "ciromazina": 7, "diafentiuron": 14, "diazinon": 14, "emamectina": 14, "lufenuron": 14,
  "flonicamid": 14, "imidacloprid": 14, "tiodicarb": 21, "isocicloseram": 14, "lambdachialotrina": 14, "lambda": 14, "malation": 7,
  "profenofos": 14, "thiocyclam": 14, "bifenazate": 7, "cyenopyrafen": 7, "propargite": 14, "tetradifon": 21, "metaldehido": 7,
  // herbicidas (uso dirigido a la maleza; en preemergencia no aplica)
  "2,4": 30, "ametrina": 30, "atrazina": 60, "bispyribac": 60, "diquat": 7, "glifosato": 14, "glufosinato": 14, "metsulfuron": 30,
  "nicosulfuron": 45, "oxifluorfen": 30, "paraquat": 7, "propanil": 45, "quinclorac": 45
};
// productos que no se aplican al follaje de la planta en producción (semilla, suelo o preemergencia): no llevan carencia estimada
window.CarenciasExcluir = ["carbovax", "helix adva", "curanza", "adengo", "dual gold", "rifit", "attakill"];
