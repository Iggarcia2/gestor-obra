"use strict";

// Valores de referencia publicados en internet (consultados el 23/12/2026), para
// mampostería de ladrillo cerámico hueco. Se muestran mientras la obra no tenga un
// valor propio; lo que cargue el usuario siempre manda y esto no se guarda solo.
const REFERENCIAS_COEF = {
  "Ladrillos por m² de muro":{valor:15,detalle:"Ladrillo cerámico hueco 8, 12 o 18 × 18 × 33 cm.",
    fuente:"Cerámica Ctibor",url:"https://ceramicactibor.com.ar/ladrillo-hueco-12x18x33/"},
  "Mortero de asiento por m²":{valor:3.9,unidad:"kg/m²",detalle:"Cemento de albañilería (Plasticor) para hueco de 12, más arena. Hueco de 8: 2,6. Hueco de 18: 5,9.",
    fuente:"Loma Negra",url:"https://www.lomanegra.com/wp-content/uploads/2021/05/LN_Plasticor-A5_30mar21_.pdf"},
  "Revoque grueso":{valor:31,detalle:"Premezclado 2 en 1 (grueso y fino) de 1,5 cm; 20 a 22 kg/m² por cada cm.",
    fuente:"Weber Mix I",url:"https://www.ar.weber/files/ar/2018-09/FP_weber_mix_I.pdf"},
  "Revoque fino":{valor:4.5,detalle:"Fino a la cal de 3 mm; 1,5 kg/m² por cada mm.",
    fuente:"Parex (Sika)",url:"https://ury.sika.com/dms/getdocument.get/a16c4fe8-bb43-4592-b33b-396d9fe2cfad/fino-a-la-cal-parex.pdf"},
  "Rendimiento pintura":{valor:12,detalle:"Látex interior: rinde de 12 a 16. Se toma el menor.",
    fuente:"Alba",url:"https://msp.images.akzonobel.com/prd/dh/laralb/documents/76/3f/dd/ba/tds_albalatex_extra_mate_.pdf"},
  "Adhesivo cerámico":{valor:5,detalle:"Pieza de hasta 30 × 30 con llana de 10 mm. Hasta 20 × 20: 4. Mayor a 30 × 30: 6.",
    fuente:"Klaukol",url:"https://arg.sika.com/dam/dms/ar-klaukol/s/klaukol-impermeablepotenciado.pdf"},
  "Pastina":{valor:0.33,detalle:"Pieza de 30 × 30 con junta de 3 mm.",
    fuente:"Klaukol",url:"https://arg.sika.com/dam/dms/ar-klaukol/i/klaukol-pastina-altaperformance1-15mm.pdf"},
  "Merma cerámicos / revestimientos":{valor:10,detalle:"Colocación recta. En diagonal: 15.",
    fuente:"Servidos.ar",url:"https://servidos.ar/calculadora-ceramicos"}
};
