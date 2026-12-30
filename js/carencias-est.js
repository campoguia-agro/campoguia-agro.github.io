/* Carencia ESTIMADA (días entre la última aplicación y la cosecha) por ingrediente activo.
   Se usa solo cuando el producto no tiene la carencia de su ficha. Son valores referenciales y prudentes
   (se tomó el intervalo más largo que suele aparecer en etiquetas); siempre se debe confirmar en la etiqueta.
   Clave = parte del nombre del ingrediente activo, en minúsculas y sin tildes. En mezclas rige la más larga. */
window.CarenciasEst = {
  // fungicidas
  "azoxistrobin": 14, "metalaxil": 14, "mefenoxam": 14, "mancozeb": 30, "cimoxanil": 14, "clorotalonil": 30, "chlorothalonil": 30,
  "ciproconazol": 21, "difenoconazol": 28, "propiconazol": 21, "penconazol": 21, "epoxiconazol": 21, "fenpropidina": 14,
  "fluazinam": 21, "fosetil": 14, "isopyrazam": 21, "mandipropamid": 14, "oxatiapiprolina": 14, "pidiflumetofen": 14, "fludioxonil": 21,
  "piraclostrobin": 21, "pyraclostrobin": 21, "boscalid": 14, "ciprodinil": 21, "tiabendazol": 14, "kasugamicina": 14,
  "cobre": 7, "azufre": 7, "thiram": 14,
  // insecticidas y acaricidas
  "abamectina": 14, "tiametoxam": 14, "thiametoxan": 14, "acefato": 14, "azadirachtina": 14, "ciantraniliprol": 14, "clorantraniliprol": 14,
  "cipermetrina": 21, "clorpirifos": 21, "ciromazina": 14, "diafentiuron": 21, "diazinon": 14, "emamectina": 14, "lufenuron": 21,
  "flonicamid": 14, "imidacloprid": 14, "tiodicarb": 21, "isocicloseram": 21, "lambdachialotrina": 14, "lambda": 21, "malation": 14,
  "profenofos": 14, "thiocyclam": 14, "bifenazate": 14, "cyenopyrafen": 14, "propargite": 21, "tetradifon": 28, "metaldehido": 14,
  // herbicidas (uso dirigido a la maleza; en preemergencia no aplica)
  "2,4": 30, "ametrina": 30, "atrazina": 60, "bispyribac": 60, "diquat": 14, "glifosato": 14, "glufosinato": 14, "metsulfuron": 30,
  "nicosulfuron": 45, "oxifluorfen": 30, "paraquat": 14, "propanil": 45, "quinclorac": 45
};
// productos que no se aplican al follaje de la planta en producción (semilla, suelo o preemergencia): no llevan carencia estimada
// Factor por cultivo (base = pitahaya, mínimo 14 d). Criterio agronómico: cultivos de fruto o grano protegido y de crecimiento rápido bajan la carencia.
window.CarenciasFactor = { pitahaya: 1, malanga: 1, cacao: 0.7, maiz: 0.5 };
window.CarenciasEscala = [3, 7, 14, 21, 28, 30];
window.CarenciasExcluir = ["carbovax", "helix adva", "curanza", "adengo", "dual gold", "rifit", "attakill"];
