"use strict";

function uniqueTask(key){return [...new Set(project.tasks.map(t=>t[key]).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),"es"));}
function quickStatusClass(status){
  if(status==="Bloqueada 🔴")return"status-blocked";
  if(status==="Espera control ⚠️")return"status-review";
  if(status==="Terminada ✅")return"status-done";
  if(status==="Lista 🟢")return"status-ready";
  if(status==="En curso")return"status-progress";
  if(status==="No aplica")return"status-na";
  return"";
}
async function updateTaskStatusQuick(id,value){
  const t=project.tasks.find(x=>x.id===id); if(!t)return;
  const campos={status:value};
  if(value==="No aplica") campos.applies="No";
  else if(t.applies==="No" || value!=="Pendiente") campos.applies="Sí"; // también saca de «A definir»
  if(value==="Terminada ✅" && t.requiresReview==="Sí" && t.reviewed!=="Sí"){
    campos.status="Espera control ⚠️";
    toast("La tarea requiere visto antes de marcarla Terminada.");
  }
  const preview={...t,...campos};
  campos.ready=taskReady(preview).ok?"Sí":"No";
  enSegundoPlano(Repositorio.actualizarTarea(id,campos));
  renderDashboard();renderTasks();
}
function updateTaskOwnerQuick(id,value){
  enSegundoPlano(Repositorio.actualizarTarea(id,{owner:value}));
  renderDashboard();renderTasks();
  const t=project.tasks.find(x=>x.id===id);
  if(t&&!esDeLaPersona(t))toast(`${taskDisplayId(t)} pasó a ${value}: sale de las tareas de ${persona}.`);
}
function anotarEnTarea(id,campo,input){
  const value=campo==="monto"?leerMonto(input.value):input.value.trim();
  input.value=campo==="monto"?montoTexto(value):value;
  enSegundoPlano(Repositorio.actualizarTarea(id,{[campo]:value}));
  renderDashboard();renderTaskList();
}
function verGasto(nombre){
  if(persona!=="Ambos")verComo("Ambos"); // el total es de toda la obra
  filters={...filtrosVacios(),gasto:nombre};taskPage=1;
  renderTasks();irAPagina("tasks");window.scrollTo(0,0);
}
function tareasFiltradas(){
 const q=filters.q.trim().toLowerCase(), vista=VISTAS_TAREAS[filters.vista];
 return project.tasks.filter(t=>
   (!q || [taskDisplayId(t),t.id,t.name,t.package,legible(t.package),t.subpackage,t.executor,t.currentComment].some(v=>String(v||"").toLowerCase().includes(q)))
    &&(!filters.package||t.package===filters.package)&&(!filters.status||t.status===filters.status)
    &&(!filters.owner||t.owner===filters.owner)&&(!filters.zone||t.zone===filters.zone)
    &&(!vista||vista.test(t))&&esDeLaPersona(t)
    &&(filters.gasto===null||(num(t.monto)>0&&(t.executor||"")===filters.gasto)));
}
// El buscador y los filtros se crean una sola vez y después solo se actualiza la
// lista: si se redibujaran, el campo perdería el cursor con cada letra.
function renderTasks(){
 const el=$("#page-tasks"); if(!el)return;
 if(!$("#taskList")){
  el.innerHTML=`
 <div class="page-head"><div><h2>Tareas / EDT</h2><p id="taskCount"></p></div><div class="toolbar"><button class="btn primary" onclick="openNewTask()">+ Tarea imprevista</button></div></div>
 <div class="filters">
  <input id="taskSearch" aria-label="Buscar tareas" placeholder="Buscar tarea, ID, paquete..." oninput="setTaskFilter('q',this.value)">
  ${["package","status","owner","zone"].map(k=>`<select data-filtro="${k}" onchange="setTaskFilter('${k}',this.value)"></select>`).join("")}
 </div>
 <div id="taskVista"></div>
 <div id="taskList"></div>`;
  wireArrastre($("#taskList"));
 }
 $("#taskCount").textContent=`${project.tasks.length} tareas de ${project.project.name}.`;
 renderTaskFilters();
 renderTaskList();
}
function renderTaskFilters(){
 const buscador=$("#taskSearch"); if(buscador.value!==filters.q)buscador.value=filters.q;
 const opciones={package:["Todos los paquetes",uniqueTask("package")],status:["Todos los estados",STATUSES],owner:["Responsable",uniqueTask("owner")],zone:["Ambiente / zona",uniqueTask("zone")]};
 Object.entries(opciones).forEach(([k,[todos,valores]])=>{
  const sel=$(`[data-filtro="${k}"]`);
  const html=`<option value="">${todos}</option>`+valores.map(v=>`<option value="${esc(v)}">${esc(k==="status"?etiquetaEstado(v):legible(v))}</option>`).join("");
  if(sel.dataset.html!==html){sel.innerHTML=html;sel.dataset.html=html;}
  sel.value=filters[k];
 });
 const vista=VISTAS_TAREAS[filters.vista];
 const gasto=filters.gasto===null?"":`<button class="btn vista-chip" onclick="setTaskFilter('gasto',null)">Gastos de <b>${esc(filters.gasto||"sin contratista")}</b> · Ver todas ✕</button>`;
 $("#taskVista").innerHTML=avisoPersona()+gasto+(vista?`<button class="btn vista-chip" onclick="setTaskFilter('vista','')">Mostrando: <b>${esc(vista.titulo)}</b> · Ver todas ✕</button>`:"");
}
let arrastrando=null, listaPendiente=false;
function renderTaskList(){
 if(escribiendo($("#taskList"),renderTaskList))return;
 // Un cambio de otra persona no debe cortar un arrastre en curso.
 if(arrastrando){listaPendiente=true;return;}
 const list=tareasFiltradas();
 const pages=Math.max(1,Math.ceil(list.length/taskPageSize)); if(taskPage>pages)taskPage=pages;
 const start=(taskPage-1)*taskPageSize; const page=list.slice(start,start+taskPageSize);
 $("#taskList").innerHTML=`
 <div class="table-wrap"><table class="task-table"><thead><tr><th class="col-orden">Orden${page.length?`<button class="insertar" title="Insertar una tarea antes de ${esc(taskDisplayId(page[0]))}" aria-label="Insertar una tarea antes de ${esc(taskDisplayId(page[0]))}" onclick="openNewTask('${page[0].id}','antes')">+</button>`:""}</th><th>ID</th><th>Paquete</th><th>Tarea</th><th>Zona</th><th>Responsable</th><th>Fecha</th><th>Estado</th><th>Contratista y monto</th><th>Control</th><th>¿Se puede hacer?</th></tr></thead><tbody>
 ${page.map((t,i)=>{const r=taskReady(t),n=start+i,cod=esc(taskDisplayId(t));return`<tr class="clickable" data-id="${esc(t.id)}" onclick="openTask('${t.id}')">
  <td class="col-orden" onclick="event.stopPropagation()"><div class="orden">
   <span class="agarre" draggable="true" title="Arrastrar para mover">⠿</span>
   <button title="Subir" aria-label="Subir ${cod}" ${n===0?"disabled":""} onclick="moverUnLugar('${t.id}',-1)">▲</button>
   <button title="Bajar" aria-label="Bajar ${cod}" ${n===list.length-1?"disabled":""} onclick="moverUnLugar('${t.id}',1)">▼</button>
   <button title="Mover a…" aria-label="Mover ${cod} a otro lugar" onclick="openMover('${t.id}')">⇅</button>
  </div><button class="insertar" title="Insertar una tarea después de ${cod}" aria-label="Insertar una tarea después de ${cod}" onclick="openNewTask('${t.id}','despues')">+</button></td>
  <td class="cell-intrinsic nowrap"><b>${cod}</b></td><td class="cell-intrinsic">${esc(legible(t.package))}</td><td class="cell-intrinsic">${esc(t.name)}</td>
  <td class="cell-editable">${esc(t.zone||"—")}</td><td class="cell-editable" onclick="event.stopPropagation()"><select class="quick-owner" aria-label="Responsable de ${cod}" onchange="updateTaskOwnerQuick('${t.id}',this.value)">${t.owner?"":'<option selected value="">—</option>'}${opcionesPersona(t.owner)}</select></td><td class="cell-editable">${fmtDate(t.targetDate)}</td>
  <td class="cell-editable" onclick="event.stopPropagation()"><select class="quick-status ${quickStatusClass(t.status)}" aria-label="Estado de ${cod}" onchange="updateTaskStatusQuick('${t.id}',this.value)">${opcionesEstado(t.status)}</select></td>
  <td class="cell-editable gasto-tarea" onclick="event.stopPropagation()"><input class="anotar monto" inputmode="decimal" placeholder="$ monto" aria-label="Monto de ${cod}" value="${montoTexto(t.monto)}" onchange="anotarEnTarea('${t.id}','monto',this)"><input class="anotar contratista" list="contratistas" placeholder="Contratista" aria-label="Contratista de ${cod}" value="${esc(t.executor||"")}" onchange="anotarEnTarea('${t.id}','executor',this)"></td><td class="cell-editable">${t.requiresReview==="Sí"?`⚠️ ${t.reviewed==="Sí"?"Visto":"Pendiente"}`:"—"}</td>
  <td class="cell-computed">${r.ok?'<span class="badge ready">Sí</span>':`<span class="badge pending">No</span>`}</td></tr>`}).join("")||'<tr><td colspan="11" class="empty">No hay resultados.</td></tr>'}
 </tbody></table></div>
 <datalist id="contratistas">${uniqueTask("executor").map(v=>`<option value="${esc(v)}">`).join("")}</datalist>
 <div class="pagination"><span>Mostrando ${list.length?start+1:0}–${Math.min(start+taskPageSize,list.length)} de ${list.length}</span><div><button onclick="changeTaskPage(-1)">Anterior</button> <span style="padding:0 7px">Página ${taskPage}/${pages}</span> <button onclick="changeTaskPage(1)">Siguiente</button></div></div>`;
}
function setTaskFilter(k,v){filters[k]=v;taskPage=1;renderTaskFilters();renderTaskList();}
function changeTaskPage(d){taskPage=Math.max(1,taskPage+d);renderTaskList();}
function verVista(vista){
 filters={...filtrosVacios(),vista};taskPage=1;
 renderTasks();irAPagina("tasks");window.scrollTo(0,0);
}

// ---------- Orden ----------
// Devuelve los campos para ubicar una tarea en el índice `i` de `lista` (ordenada y sin ella).
function camposEnIndice(lista,i){
 let orden=ordenEnIndice(lista,i);
 if(orden===null){
  // Se agotó el espacio entre dos posiciones: se renumera la obra una vez.
  enSegundoPlano(Repositorio.actualizarTareas(lista.map((t,n)=>({id:t.id,campos:{orden:(n+1)*PASO_ORDEN}}))));
  orden=ordenEnIndice(lista,i);
 }
 return {orden};
}
function moverTarea(id,i){
 const t=project.tasks.find(x=>x.id===id); if(!t)return;
 const lista=project.tasks.filter(x=>x.id!==id);
 const campos=camposEnIndice(lista,i);
 // Entre tareas de otro paquete, pasa a ese paquete.
 const vecinos=[lista[i-1],lista[i]].filter(Boolean);
 let aviso="Tarea movida";
 if(vecinos.length && !vecinos.some(v=>v.package===t.package)){
  campos.package=vecinos[0].package;campos.subpackage=vecinos[0].subpackage||"";
  aviso=`Tarea movida al paquete ${campos.package}`;
 }
 guardarPosicion(t,campos,aviso);
}
function guardarPosicion(t,campos,aviso){
 enSegundoPlano(Repositorio.actualizarTarea(t.id,campos));
 ordenarTareas(project.tasks);
 renderDashboard();mostrarTarea(t.id);toast(aviso);
}
// Mueve junto a otra tarea; con filtros activos, "otra" es la vecina visible.
function moverJuntoA(id,refId,lado){
 if(id===refId)return;
 const i=project.tasks.filter(x=>x.id!==id).findIndex(x=>x.id===refId);
 if(i>=0)moverTarea(id,lado==="antes"?i:i+1);
}
function moverUnLugar(id,d){
 const visibles=tareasFiltradas(), vecina=visibles[visibles.findIndex(t=>t.id===id)+d];
 if(vecina)moverJuntoA(id,vecina.id,d<0?"antes":"despues");
}
// Lleva la lista a la página de la tarea y la resalta.
function mostrarTarea(id){
 let n=tareasFiltradas().findIndex(t=>t.id===id);
 if(n<0){
  filters=filtrosVacios();
  const t=project.tasks.find(x=>x.id===id); if(t&&!esDeLaPersona(t))verComo("Ambos");
  n=tareasFiltradas().findIndex(t=>t.id===id);
 }
 taskPage=Math.floor(n/taskPageSize)+1;
 renderTasks();
 const fila=$$("#taskList tr[data-id]").find(x=>x.dataset.id===id);
 if(fila){fila.classList.add("resaltada");fila.scrollIntoView({block:"nearest"});}
}
function openMover(id){
 const t=project.tasks.find(x=>x.id===id); if(!t)return;
 $("#modalTitle").textContent=`Mover ${taskDisplayId(t)} · ${t.name}`;
 $("#modalBody").innerHTML=`<form id="moverForm" class="mover-form" onsubmit="event.preventDefault()">
  <div class="field"><label for="moverPaquete">Paquete</label><select id="moverPaquete" onchange="opcionesMover('${t.id}')">${project.packages.map(p=>`<option value="${esc(p.name)}" ${p.name===t.package?"selected":""}>${esc(legible(p.name))}</option>`).join("")}</select></div>
  <div class="field"><label for="moverDespues">Ubicar</label><select id="moverDespues"></select></div>
 </form>`;
 $("#modalActions").innerHTML=`<button class="btn" onclick="closeModal()">Cancelar</button><button class="btn primary" onclick="confirmarMover('${t.id}')">Mover</button>`;
 opcionesMover(id);openModal();
}
function opcionesMover(id){
 const paquete=$("#moverPaquete").value;
 const otras=project.tasks.filter(t=>t.id!==id&&t.package===paquete);
 $("#moverDespues").innerHTML=`<option value="">Al principio del paquete</option>`+otras.map((t,i)=>`<option value="${esc(t.id)}" ${i===otras.length-1?"selected":""}>Después de ${esc(taskDisplayId(t))} · ${esc(t.name)}</option>`).join("");
}
function confirmarMover(id){
 const t=project.tasks.find(x=>x.id===id), paquete=$("#moverPaquete").value, ref=$("#moverDespues").value;
 const lista=project.tasks.filter(x=>x.id!==id);
 const primera=lista.findIndex(x=>x.package===paquete);
 const i=ref?lista.findIndex(x=>x.id===ref)+1:primera>=0?primera:finDePaquete(lista,paquete);
 const campos=camposEnIndice(lista,i);
 if(paquete!==t.package){campos.package=paquete;campos.subpackage=(lista.find(x=>x.id===ref)||lista[primera])?.subpackage||"";}
 closeModal();guardarPosicion(t,campos,"Tarea movida");
}
function wireArrastre(cont){
 const limpiar=()=>cont.querySelectorAll(".soltar-antes,.soltar-despues").forEach(x=>x.classList.remove("soltar-antes","soltar-despues"));
 const destino=e=>{
  const fila=e.target.closest?.("tr[data-id]"); if(!fila)return null;
  const r=fila.getBoundingClientRect();
  return {fila,lado:e.clientY<r.top+r.height/2?"antes":"despues"};
 };
 cont.addEventListener("dragstart",e=>{
  const fila=e.target.closest?.(".agarre")?.closest("tr[data-id]"); if(!fila)return;
  arrastrando=fila.dataset.id;fila.classList.add("arrastrada");
  e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",arrastrando);
  e.dataTransfer.setDragImage(fila,20,20);
 });
 cont.addEventListener("dragover",e=>{
  if(!arrastrando)return;
  limpiar();const d=destino(e); if(!d)return;
  e.preventDefault();d.fila.classList.add("soltar-"+d.lado);
 });
 const terminar=()=>{
  arrastrando=null;limpiar();cont.querySelector(".arrastrada")?.classList.remove("arrastrada");
  if(listaPendiente){listaPendiente=false;renderTaskList();}
 };
 cont.addEventListener("drop",e=>{
  const d=destino(e), id=arrastrando; if(!id||!d)return;
  e.preventDefault();terminar();moverJuntoA(id,d.fila.dataset.id,d.lado);
 });
 cont.addEventListener("dragend",terminar);
}

function selectHtml(name,value,options,cls=""){
 return `<select name="${name}" class="${cls}">${options.map(o=>`<option value="${esc(o)}" ${String(value)===String(o)?"selected":""}>${esc(legible(o))}</option>`).join("")}</select>`;
}
function inputHtml(name,value,type="text"){return `<input name="${name}" type="${type}" value="${esc(value??"")}">`;}
function openTask(id){
 const t=project.tasks.find(x=>x.id===id); if(t)openTaskForm(t);
}
// Una tarea nueva se guarda recién al confirmar la ficha: cancelar no deja restos.
let borrador=null;
function openTaskForm(t,nueva=false){
 const manual=t.origin==="Agregada durante obra"; const ready=taskReady(t);
 $("#modalTitle").textContent=nueva?"Nueva tarea":`${taskDisplayId(t)} · ${t.name}`;
 $("#modalBody").innerHTML=`
 ${nueva&&borrador.lugar?`<div class="alert info" style="margin-bottom:12px">Se inserta ${esc(borrador.lugar)}.</div>`:""}
 <form id="taskForm" onsubmit="event.preventDefault()"><div class="form-grid">
  <div class="field readonly"><label>ID visible</label><div class="readonly-box">${esc(taskDisplayId(t))}</div></div>
  <div class="field readonly"><label>Origen</label><div class="readonly-box">${esc(t.origin)}</div></div>
  <div class="field"><label>Evaluar para plantilla futura</label>${selectHtml("evaluateForTemplate",t.evaluateForTemplate||"No",YESNO)}</div>

  <div class="field ${manual?"":"readonly"}"><label>Paquete (Nivel 1)</label>${manual?selectHtml("package",t.package||"",project.packages.map(p=>p.name)): `<div class="readonly-box">${esc(legible(t.package))}</div>`}</div>
  <div class="field ${manual?"":"readonly"}"><label>Subpaquete (Nivel 2)</label>${manual?inputHtml("subpackage",t.subpackage):`<div class="readonly-box">${esc(t.subpackage||"")}</div>`}</div>
  <div class="field ${manual?"":"readonly"}"><label>Tipo</label>${manual?selectHtml("type",t.type||"Ejecución",["Ejecución","Definición","💡 Decidir","Gestión / Resolver","Control ⚠️","Compra / Material","Espera / Secado","Limpieza / Preparación"]):`<div class="readonly-box">${esc(t.type)}</div>`}</div>

  <div class="field span3 ${manual?"":"readonly"}"><label>Tarea</label>${manual?inputHtml("name",t.name):`<div class="readonly-box">${esc(t.name)}</div>`}</div>

  <div class="field"><label>Aplica</label>${selectHtml("applies",t.applies||"Sí",t.applies==="A definir"?[...YESNO,"A definir"]:YESNO)}</div>
  <div class="field"><label>Ambiente / Zona</label>${inputHtml("zone",t.zone)}</div>
  <div class="field"><label>Contratista / quién ejecuta</label>${inputHtml("executor",t.executor)}</div>
  <div class="field"><label>Monto ($)</label><input name="monto" inputmode="decimal" value="${montoTexto(t.monto)}"></div>

  <div class="field"><label>Responsable gestión</label>${selectHtml("owner",t.owner||"Ambos",PERSONAS)}</div>
  <div class="field"><label>Fecha objetivo</label>${inputHtml("targetDate",t.targetDate,"date")}</div>
  <div class="field"><label>Estado</label><select name="status">${opcionesEstado(t.status||"Pendiente")}</select></div>

  <div class="field"><label>Requiere visto</label>${selectHtml("requiresReview",t.requiresReview||"No",YESNO)}</div>
  <div class="field"><label>Visto</label>${selectHtml("reviewed",t.reviewed||"No",YESNO)}</div>
  <div class="field"><label>¿Lista para hacer? (automático)</label><div class="computed-box">${ready.ok?"🟢 Sí":"🔴 No"} · ${esc(ready.reason)}</div></div>

  <div class="field"><label>Compra anticipada</label>${selectHtml("advancePurchase",t.advancePurchase||"No",YESNO)}</div>
  <div class="field"><label>Fecha necesaria material</label>${inputHtml("materialNeededDate",t.materialNeededDate,"date")}</div>
  <div class="field"><label>Anticipación (días)</label>${inputHtml("anticipationDays",t.anticipationDays,"number")}</div>

  <div class="field span3"><label>Motivo / bloqueo</label>${inputHtml("blockReason",t.blockReason)}</div>
  <div class="field span3"><label>Nota actual</label><textarea name="currentComment">${esc(t.currentComment||"")}</textarea></div>
  <div class="field span3 readonly"><label>Evidencia / Fotos</label><div class="readonly-box">Campo reservado. Esta versión todavía no almacena fotografías.</div></div>
  ${manual?`<div class="field span3 readonly"><label>ID interno</label><div class="readonly-box" style="font-family:monospace;font-size:11px">${esc(t.id)}</div></div>`:""}
 </div></form>
 ${nueva?"":`<hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
 <div class="grid2">
  <div><h4 style="margin:0 0 8px">Agregar comentario al historial</h4><div class="field"><textarea id="newTaskComment" placeholder="Escribí el comentario..."></textarea></div><button class="btn" onclick="addCommentToTask('${t.id}')">Agregar comentario</button></div>
  <div><h4 style="margin:0 0 8px">Historial</h4><div class="comment-stream" id="taskComments">${historialHtml(t.id)}</div></div>
 </div>`}`;
 $("#modalActions").innerHTML=`${manual&&!nueva?`<button class="btn danger" onclick="deleteTask('${t.id}')">Eliminar tarea</button>`:""}<button class="btn" onclick="closeModal()">Cancelar</button><button class="btn primary" onclick="${nueva?"crearTareaNueva()":`saveTask('${t.id}')`}">${nueva?"Crear tarea":"Guardar tarea"}</button>`;
 openModal();
 if(nueva){const n=$("#taskForm [name=name]");n.focus();n.select();}
}
function historialHtml(id){
 return taskComments(id).map(c=>`<div class="comment"><div class="meta">${fmtDate((c.date||"").slice(0,10))} · ${esc(c.author)} · ${esc(legible(c.package))}</div>${esc(c.text)}</div>`).join("")||'<div class="empty">Sin comentarios.</div>';
}
function leerFicha(t){
 const f=new FormData($("#taskForm"));
 const campos={};
 ["evaluateForTemplate","package","subpackage","type","name","applies","zone","executor","monto","owner","targetDate","status","requiresReview","reviewed","advancePurchase","materialNeededDate","anticipationDays","blockReason","currentComment"].forEach(k=>{
   if(f.has(k))campos[k]=f.get(k);
 });
 if("monto" in campos) campos.monto=leerMonto(campos.monto);
 if(campos.applies==="No") campos.status="No aplica";
 if(campos.applies==="Sí"&&campos.status==="No aplica")campos.status="Pendiente";
 campos.manageStartDate=campos.materialNeededDate?addDays(campos.materialNeededDate,-num(campos.anticipationDays)):"";
 const preview={...t,...campos};
 campos.ready=taskReady(preview).ok?"Sí":"No";
 return campos;
}
async function saveTask(id){
 const t=project.tasks.find(x=>x.id===id); if(!t)return;
 const campos=leerFicha(t);
 // Al cambiar de paquete, la tarea pasa al final del nuevo.
 if(campos.package && campos.package!==t.package){
  const lista=project.tasks.filter(x=>x.id!==id);
  Object.assign(campos,camposEnIndice(lista,finDePaquete(lista,campos.package)));
 }
 enSegundoPlano(Repositorio.actualizarTarea(id,campos));
 ordenarTareas(project.tasks);
 closeModal();renderAll();toast("Tarea actualizada");
}
// refId + lado ("antes" | "despues"): inserta junto a esa tarea, con su paquete y zona.
function openNewTask(refId="",lado="despues"){
 const id=uid(), ref=project.tasks.find(x=>x.id===refId);
 const t={id,displayId:shortRecordId("M",id),package:ref?.package||filters.package||project.packages[0]?.name||"",subpackage:ref?.subpackage||"Imprevistos / manual",name:"Nueva tarea",type:"Gestión / Resolver",applies:"Sí",zone:ref?.zone||"Toda la obra",executor:"",owner:"Ambos",targetDate:"",status:"Pendiente",requiresReview:"No",reviewed:"No",advancePurchase:"No",materialNeededDate:"",anticipationDays:"",manageStartDate:"",ready:"No",blockReason:"",currentComment:"",evidence:"",origin:"Agregada durante obra",evaluateForTemplate:"Sí"};
 borrador={t,refId:ref?.id||"",lado,lugar:ref?`${lado==="antes"?"antes":"después"} de ${taskDisplayId(ref)} · ${ref.name}`:""};
 openTaskForm(t,true);
}
function crearTareaNueva(){
 if(!borrador)return;
 const {t,refId,lado}=borrador, campos=leerFicha(t);
 const n=project.tasks.findIndex(x=>x.id===refId);
 const i=n>=0&&campos.package===t.package?(lado==="antes"?n:n+1):finDePaquete(project.tasks,campos.package);
 Object.assign(t,campos,camposEnIndice(project.tasks,i));
 t.name=t.name.trim()||"Nueva tarea";
 borrador=null;
 enSegundoPlano(Repositorio.crearTarea(t));
 closeModal();renderAll();mostrarTarea(t.id);toast("Tarea creada");
}
async function deleteTask(id){
 if(!confirm("¿Eliminar esta tarea manual?"))return;
 enSegundoPlano(Repositorio.eliminarTarea(id));closeModal();renderAll();
}
async function addCommentToTask(id){
 const area=$("#newTaskComment"), text=area?.value.trim(); if(!text)return;
 const t=project.tasks.find(x=>x.id===id);
 const c={id:uid(),date:nowISO(),author:persona,taskId:id,taskDisplayId:taskDisplayId(t),package:t?.package||"",text};
 enSegundoPlano(Repositorio.agregarComentario(c));
 area.value=""; $("#taskComments").innerHTML=historialHtml(id); renderComments(); toast("Comentario agregado");
}
