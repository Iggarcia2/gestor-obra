"use strict";

// El seguimiento es a mano, con el estado. Las fechas y alertas se muestran solo si se piden.
let comprasConFechas=false;
function verFechasCompras(){comprasConFechas=!comprasConFechas;renderPurchases();}
// La lista va siempre en el orden de la obra (por paquete); para buscar algo, se filtra.
let filtroCompras={paquete:"",estado:""};
function filtrarCompras(k,v){filtroCompras[k]=v;renderPurchases();}
function verTodasLasCompras(){filtroCompras={paquete:"",estado:""};renderPurchases();}
const resumenCompras=lista=>`${lista.length} de ${project.purchases.length} compras · Gastado: <b>${pesos(sumaMontos(lista))}</b>`;
const comprasVisibles=()=>project.purchases.filter(p=>(!filtroCompras.paquete||p.package===filtroCompras.paquete)&&(!filtroCompras.estado||estadoCompra(p)===filtroCompras.estado));
function renderPurchases(){
 const el=$("#page-purchases"); if(!el)return;
 if(escribiendo(el,renderPurchases))return;
 const paquetes=project.packages.map(p=>p.name);
 const lugar=p=>{const i=paquetes.indexOf(p.package);return i<0?paquetes.length:i;};
 const lista=comprasVisibles()
  .sort((a,b)=>lugar(a)-lugar(b)||String(purchaseDisplayId(a)).localeCompare(String(purchaseDisplayId(b)),"es",{numeric:true}));
 const opcion=(v,texto,actual)=>`<option value="${esc(v)}" ${actual===v?"selected":""}>${esc(texto)}</option>`;
 el.innerHTML=`
 <div class="page-head"><div><h2>Compras</h2><p>${comprasConFechas?"Fecha recomendada = fecha necesaria − plazo del proveedor − margen.":"Marcá en qué está cada compra."}</p></div><div class="toolbar"><button class="btn" onclick="verFechasCompras()">${comprasConFechas?"Ocultar fechas":"Ver fechas"}</button> <button class="btn primary" onclick="newPurchase()">+ Nueva compra</button></div></div>
 <div class="compra-filtros">
  <select data-filtro-compra="paquete" aria-label="Filtrar por paquete" onchange="filtrarCompras('paquete',this.value)">${opcion("","Todos los paquetes",filtroCompras.paquete)}${paquetes.filter(n=>project.purchases.some(p=>p.package===n)).map(n=>opcion(n,legible(n),filtroCompras.paquete)).join("")}</select>
  <select data-filtro-compra="estado" aria-label="Filtrar por estado" onchange="filtrarCompras('estado',this.value)">${opcion("","Todos los estados",filtroCompras.estado)}${ESTADOS_COMPRA.map(([v,texto])=>opcion(v,texto,filtroCompras.estado)).join("")}</select>
  ${filtroCompras.paquete||filtroCompras.estado?`<button class="btn" onclick="verTodasLasCompras()">Ver todas ✕</button>`:""}
  <span id="comprasResumen">${resumenCompras(lista)}</span>
 </div>
 <div class="table-wrap"><table><thead><tr><th>ID</th><th>Elemento y paquete</th>${comprasConFechas?"<th>Necesario</th><th>Plazo</th><th>Margen</th><th>Iniciar gestión</th><th>Alerta</th>":""}<th>Estado</th><th>Monto</th><th>Responsable</th></tr></thead><tbody>
 ${lista.map(p=>{const start=purchaseStartDate(p),a=purchaseAlert(p);return`<tr>
  <td class="cell-intrinsic">${esc(purchaseDisplayId(p))}</td><td class="cell-editable"><input class="compra-item" data-compra="${p.id}" aria-label="Elemento ${esc(purchaseDisplayId(p))}" value="${esc(p.item)}" title="${esc(p.comment||p.item)}" onchange="updatePurchase('${p.id}','item',this.value)">
   <select class="compra-paquete" aria-label="Paquete de ${esc(purchaseDisplayId(p))}" onchange="updatePurchase('${p.id}','package',this.value)">${(paquetes.includes(p.package)?paquetes:[...paquetes,p.package]).map(n=>`<option value="${esc(n)}" ${p.package===n?"selected":""}>${esc(legible(n))}</option>`).join("")}</select></td>
  ${comprasConFechas?`<td class="cell-editable"><input style="width:125px" type="date" value="${esc(p.neededDate||"")}" onchange="updatePurchase('${p.id}','neededDate',this.value)"></td>
  <td class="cell-editable"><input style="width:65px" type="number" value="${esc(p.leadDays??"")}" onchange="updatePurchase('${p.id}','leadDays',this.value)"></td>
  <td class="cell-editable"><input style="width:65px" type="number" value="${esc(p.bufferDays??"")}" onchange="updatePurchase('${p.id}','bufferDays',this.value)"></td>
  <td class="cell-computed">${fmtDate(start)}</td><td class="cell-computed"><span class="badge ${a.cls}">${esc(a.label)}</span></td>`:""}
  <td class="cell-editable"><select class="compra-estado estado-${({Pedido:"pedido",Recibido:"recibido",Cancelado:"nova"})[estadoCompra(p)]||"falta"}" aria-label="Estado de ${esc(purchaseDisplayId(p))}" onchange="updatePurchase('${p.id}','status',this.value)">${ESTADOS_COMPRA.map(([v,texto])=>`<option value="${v}" ${estadoCompra(p)===v?"selected":""}>${texto}</option>`).join("")}</select></td>
  <td class="cell-editable"><input class="anotar monto" inputmode="decimal" placeholder="$" aria-label="Monto de ${esc(purchaseDisplayId(p))}" value="${montoTexto(p.monto)}" onchange="updatePurchase('${p.id}','monto',this.value);this.value=montoTexto(leerMonto(this.value))"></td>
  <td class="cell-editable"><select onchange="updatePurchase('${p.id}','owner',this.value)">${opcionesPersona(p.owner)}</select></td>
 </tr>`}).join("")||'<tr><td colspan="10" class="empty">No hay compras con ese filtro.</td></tr>'}</tbody></table></div>`;
}
async function updatePurchase(id,k,v){
 const p=project.purchases.find(x=>x.id===id);if(!p)return;
 const value=k==="monto"?leerMonto(v):["leadDays","bufferDays"].includes(k)?(v===""?"":num(v)):v;
 const campos={[k]:value};
 if(k==="status") campos.arrived=value==="Recibido"?"Sí":"No";
 const preview={...p,...campos};
 campos.startDate=purchaseStartDate(preview);
 enSegundoPlano(Repositorio.actualizarCompra(id,campos));
 renderDashboard();renderPurchases();
 const resumen=$("#comprasResumen"); if(resumen)resumen.innerHTML=resumenCompras(comprasVisibles());
}
async function newPurchase(){
 const id=uid();
 const p={id,displayId:shortRecordId("C",id),item:"Nueva compra",package:filtroCompras.paquete||project.packages[0]?.name||"",type:"Material",neededDate:"",leadDays:"",bufferDays:"",startDate:"",status:"A definir",owner:"Juan",arrived:"No",comment:""};
 // La compra nueva tiene que quedar a la vista.
 if(filtroCompras.estado!=="A definir") filtroCompras.estado="";
 enSegundoPlano(Repositorio.crearCompra(p));renderPurchases();
 const campo=$(`#page-purchases [data-compra="${id}"]`); campo?.focus(); campo?.select();
}
