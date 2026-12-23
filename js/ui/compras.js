"use strict";

// El seguimiento es a mano, con el estado. Las fechas y alertas se muestran solo si se piden.
let comprasConFechas=false;
function verFechasCompras(){comprasConFechas=!comprasConFechas;renderPurchases();}
// El orden (por paquete) se fija al entrar a la página: si se cambia el paquete de una
// compra, la fila no salta de lugar mientras se está trabajando. Las nuevas van arriba.
let ordenCompras=null;
function reordenarCompras(){ordenCompras=null;renderPurchases();}
function comprasEnOrden(){
 if(ordenCompras?.obra!==project.project.id){
  const paquetes=project.packages.map(p=>p.name);
  const lugar=p=>{const i=paquetes.indexOf(p.package);return i<0?paquetes.length:i;};
  const ids=[...project.purchases].sort((a,b)=>lugar(a)-lugar(b)||String(purchaseDisplayId(a)).localeCompare(String(purchaseDisplayId(b)),"es",{numeric:true})).map(p=>p.id);
  ordenCompras={obra:project.project.id,pos:new Map(ids.map((id,i)=>[id,i]))};
 }
 const pos=p=>ordenCompras.pos.get(p.id)??-1;
 return [...project.purchases].sort((a,b)=>pos(a)-pos(b));
}
function renderPurchases(){
 const el=$("#page-purchases"); if(!el)return;
 const paquetes=project.packages.map(p=>p.name);
 const lista=comprasEnOrden();
 el.innerHTML=`
 <div class="page-head"><div><h2>Compras</h2><p>${comprasConFechas?"Fecha recomendada = fecha necesaria − plazo del proveedor − margen.":"Marcá en qué está cada compra."}</p></div><div class="toolbar"><button class="btn" onclick="verFechasCompras()">${comprasConFechas?"Ocultar fechas":"Ver fechas"}</button> <button class="btn primary" onclick="newPurchase()">+ Nueva compra</button></div></div>
 <div class="table-wrap"><table><thead><tr><th>ID</th><th>Elemento y paquete</th>${comprasConFechas?"<th>Necesario</th><th>Plazo</th><th>Margen</th><th>Iniciar gestión</th><th>Alerta</th>":""}<th>Estado</th><th>Responsable</th></tr></thead><tbody>
 ${lista.map(p=>{const start=purchaseStartDate(p),a=purchaseAlert(p);return`<tr>
  <td class="cell-intrinsic">${esc(purchaseDisplayId(p))}</td><td class="cell-editable"><input class="compra-item" data-compra="${p.id}" aria-label="Elemento ${esc(purchaseDisplayId(p))}" value="${esc(p.item)}" title="${esc(p.comment||p.item)}" onchange="updatePurchase('${p.id}','item',this.value)">
   <select class="compra-paquete" aria-label="Paquete de ${esc(purchaseDisplayId(p))}" onchange="updatePurchase('${p.id}','package',this.value)">${(paquetes.includes(p.package)?paquetes:[...paquetes,p.package]).map(n=>`<option value="${esc(n)}" ${p.package===n?"selected":""}>${esc(legible(n))}</option>`).join("")}</select></td>
  ${comprasConFechas?`<td class="cell-editable"><input style="width:125px" type="date" value="${esc(p.neededDate||"")}" onchange="updatePurchase('${p.id}','neededDate',this.value)"></td>
  <td class="cell-editable"><input style="width:65px" type="number" value="${esc(p.leadDays??"")}" onchange="updatePurchase('${p.id}','leadDays',this.value)"></td>
  <td class="cell-editable"><input style="width:65px" type="number" value="${esc(p.bufferDays??"")}" onchange="updatePurchase('${p.id}','bufferDays',this.value)"></td>
  <td class="cell-computed">${fmtDate(start)}</td><td class="cell-computed"><span class="badge ${a.cls}">${esc(a.label)}</span></td>`:""}
  <td class="cell-editable"><select class="compra-estado estado-${({Pedido:"pedido",Recibido:"recibido",Cancelado:"nova"})[estadoCompra(p)]||"falta"}" aria-label="Estado de ${esc(purchaseDisplayId(p))}" onchange="updatePurchase('${p.id}','status',this.value)">${ESTADOS_COMPRA.map(([v,texto])=>`<option value="${v}" ${estadoCompra(p)===v?"selected":""}>${texto}</option>`).join("")}</select></td>
  <td class="cell-editable"><select onchange="updatePurchase('${p.id}','owner',this.value)">${opcionesPersona(p.owner)}</select></td>
 </tr>`}).join("")}</tbody></table></div>`;
}
async function updatePurchase(id,k,v){
 const p=project.purchases.find(x=>x.id===id);if(!p)return;
 const value=["leadDays","bufferDays"].includes(k)?(v===""?"":num(v)):v;
 const campos={[k]:value};
 if(k==="status") campos.arrived=value==="Recibido"?"Sí":"No";
 const preview={...p,...campos};
 campos.startDate=purchaseStartDate(preview);
 enSegundoPlano(Repositorio.actualizarCompra(id,campos));
 renderDashboard();renderPurchases();
}
async function newPurchase(){
 const id=uid();
 const p={id,displayId:shortRecordId("C",id),item:"Nueva compra",package:project.packages[0]?.name||"",type:"Material",neededDate:"",leadDays:"",bufferDays:"",startDate:"",status:"A definir",owner:"Juan",arrived:"No",comment:""};
 enSegundoPlano(Repositorio.crearCompra(p));renderPurchases();
 const campo=$(`#page-purchases [data-compra="${id}"]`); campo?.focus(); campo?.select();
}
