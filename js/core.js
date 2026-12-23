"use strict";

const STORAGE_PREFIX = "gestorObra.v04";
const LEGACY_STORAGE_KEY = "gestorObraV01.currentProject";
const STATUSES = ["Pendiente","Lista 🟢","En curso","Bloqueada 🔴","Espera control ⚠️","Terminada ✅","No aplica"];
const YESNO = ["Sí","No"];
// Texto en pantalla de cada estado. El valor guardado no cambia.
const etiquetaEstado = s => s==="Lista 🟢" ? "Para empezar 🟢" : s;
const opcionesEstado = actual => STATUSES.map(s=>`<option value="${s}" ${actual===s?"selected":""}>${etiquetaEstado(s)}</option>`).join("");
// Cuatro estados, [valor guardado, texto]. Los intermedios de antes se muestran en el que corresponde
// y no se reescriben hasta que alguien elige otro.
const ESTADOS_COMPRA = [["A definir","A definir"],["Pedido","Pedido / fabricación"],["Recibido","Recibido"],["Cancelado","No aplica"]];
function estadoCompra(p){
  if(p.status==="Cancelado") return "Cancelado";
  if(p.status==="Recibido"||p.arrived==="Sí") return "Recibido";
  return ["Pedido","En fabricación","Listo para retirar/entregar"].includes(p.status) ? "Pedido" : "A definir";
}

let project = null;
let currentFileHandle = null;
let currentPage = "dashboard";
let dirty = false;
let taskPage = 1;
let taskPageSize = 25;
let filters = filtrosVacios();
let templateFallbackResolver = null;

function filtrosVacios(){return {q:"", package:"", status:"", owner:"", zone:"", vista:"", gasto:null};}

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clone = o => JSON.parse(JSON.stringify(o));
const todayISO = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
  return d.toISOString().slice(0,10);
};
const nowISO = () => new Date().toISOString();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "p-"+Date.now()+"-"+Math.random().toString(16).slice(2));
const esc = v => String(v ?? "").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c]));
const slug = s => (s||"proyecto").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const parseDate = s => s ? new Date(s+"T12:00:00") : null;
const addDays = (dateStr, delta) => {
  if(!dateStr) return "";
  const d=parseDate(dateStr); d.setDate(d.getDate()+delta); return d.toISOString().slice(0,10);
};
const daysBetween = (a,b) => Math.round((parseDate(b)-parseDate(a))/86400000);
function fmtDate(s){ if(!s) return "—"; const d=parseDate(s); return d.toLocaleDateString("es-AR"); }
function num(v){ const n=Number(v); return Number.isFinite(n)?n:0; }
function pct(v){ return `${Math.round(num(v))}%`; }
function jsq(s){return String(s).replace(/\\/g,"\\\\").replace(/'/g,"\\'");}
function taskDisplayId(t){ return t?.displayId || t?.id || ""; }
function purchaseDisplayId(p){ return p?.displayId || p?.id || ""; }
function shortRecordId(prefix, id){ return `${prefix}-${String(id).replace(/-/g,"").slice(0,4).toUpperCase()}`; }

const PERSONAS = ["Juan","Igna","Ambos"];
const opcionesPersona = actual => (PERSONAS.includes(actual)||!actual?PERSONAS:[...PERSONAS,actual])
  .map(p=>`<option ${actual===p?"selected":""}>${esc(p)}</option>`).join("");
// Quien figuraba como «Vos» ahora es «Igna»: se traduce al leer, también lo que guarde una versión vieja.
const aIgna = v => typeof v==="string" ? v.replace(/\bVos\b/g,"Igna") : v;
function conNombres(x){
  ["owner","executor","author","activeUser"].forEach(k=>{if(typeof x[k]==="string")x[k]=aIgna(x[k]);});
  if(x.controlType==="Responsable")x.value=aIgna(x.value);
  return x;
}

// Cada obra tiene su color, según el orden en que se crearon, para no confundirlas.
const COLORES_OBRA = ["#b4540a","#1d4ed8","#7e22ce","#be185d","#0e7490","#475569"];
let colorDeObra = {};
function asignarColores(obras){
  colorDeObra={};
  [...obras].sort((a,b)=>String(a.createdAt||"").localeCompare(String(b.createdAt||""))||String(a.id).localeCompare(String(b.id)))
    .forEach((o,i)=>{colorDeObra[o.id]=COLORES_OBRA[i%COLORES_OBRA.length];});
}
function pintarObra(){
  const id=project?.project?.id; if(!id)return;
  $(".topbar")?.style.setProperty("--obra",colorDeObra[id]||COLORES_OBRA[0]);
  const opcion=[...($("#projectSelect")?.options||[])].find(o=>o.value===id);
  // El nombre puede cambiar desde Configuración u otro equipo. Si hay dos iguales se conserva el sufijo.
  if(opcion && !opcion.textContent.includes(" · "))opcion.textContent=project.project.name||"Proyecto";
}

// El selector de arriba: de quién son las tareas que se ven. Se recuerda en cada
// equipo y no en la obra, que es compartida: elegir acá no le cambia la vista a nadie más.
const PERSONA_KEY = `${STORAGE_PREFIX}.persona`;
let persona = localStorage.getItem(PERSONA_KEY);
if(!PERSONAS.includes(persona)) persona="Ambos";
// «Ambos» muestra todo; Juan o Igna ven las suyas, las compartidas y las que no tienen responsable.
const esDeLaPersona = t => persona==="Ambos" || !t.owner || t.owner===persona || t.owner==="Ambos";
const avisoPersona = () => persona==="Ambos" ? "" :
  `<button class="btn vista-chip" onclick="verComo('Ambos')">Solo las tareas de <b>${persona}</b> y de Ambos · Ver todas ✕</button>`;
function verComo(nombre){
  persona=PERSONAS.includes(nombre)?nombre:"Ambos";
  localStorage.setItem(PERSONA_KEY,persona);
  const u=$("#activeUser"); if(u)u.value=persona;
  taskPage=1;renderDashboard();renderTasks();
}

// «HºAº» se muestra escrito completo. Los datos guardados no cambian: el nombre
// del paquete es la clave con la que se agrupan tareas, compras y pesos.
const legible = s => String(s??"").replace(/\s*H[º°]\s?A[º°]/g," de hormigón armado");

// Montos en pesos, escritos como acá: 150000, 150.000 o 150.000,50.
function leerMonto(texto){
  let s=String(texto??"").replace(/[^\d.,]/g,"");
  if(s.includes(",")) s=s.replace(/\./g,"").replace(",",".");
  else if(/^\d{1,3}(\.\d{3})+$/.test(s)) s=s.replace(/\./g,"");
  const n=Number(s); return s&&Number.isFinite(n)?n:"";
}
const montoTexto = v => v===""||v==null ? "" : num(v).toLocaleString("es-AR",{maximumFractionDigits:2});
const pesos = v => "$ "+num(v).toLocaleString("es-AR",{maximumFractionDigits:2});
const sumaMontos = lista => lista.reduce((total,x)=>total+num(x.monto),0);
// Todo lo gastado en la obra: compras y, por contratista, las tareas con monto.
function gastosDeObra(){
  const porContratista=new Map();
  project.tasks.filter(t=>num(t.monto)>0).forEach(t=>{
    const nombre=t.executor||"", g=porContratista.get(nombre)||{nombre,tareas:0,total:0};
    g.tareas++; g.total+=num(t.monto); porContratista.set(nombre,g);
  });
  const contratistas=[...porContratista.values()].sort((a,b)=>b.total-a.total);
  const compras=sumaMontos(project.purchases);
  return {compras,contratistas,total:compras+contratistas.reduce((a,g)=>a+g.total,0)};
}

// Mientras se escribe en una celda (.anotar) la tabla no se redibuja: al guardar, o cuando
// llega un cambio de otro equipo, se perdería lo que se está escribiendo.
const dibujosPendientes = new Set();
let pulsando = false;
function escribiendo(contenedor,dibujar){
  const activo=document.activeElement;
  if(!activo?.classList.contains("anotar")||!contenedor.contains(activo)) return false;
  dibujosPendientes.add(dibujar); return true;
}
addEventListener("pointerdown",()=>{pulsando=true;},true);
addEventListener("pointerup",()=>{pulsando=false;},true);
addEventListener("pointercancel",()=>{pulsando=false;},true);
addEventListener("focusout",e=>{
  if(!e.target.classList?.contains("anotar")) return;
  const dibujar=()=>setTimeout(()=>{for(const f of [...dibujosPendientes]){dibujosPendientes.delete(f);f();}},0);
  // Si se salió tocando un botón, primero tiene que llegar el clic.
  if(pulsando) addEventListener("pointerup",dibujar,{once:true}); else dibujar();
});

function emptyProject(){
  return {
    schemaVersion:"0.2",
    templateVersion:"Gestor Obra V0.4",
    project:{id:null,name:"Sin obra cargada",createdAt:null,updatedAt:null,activeUser:"Juan"},
    config:[],packages:[],tasks:[],purchases:[],coefficients:[],
    calculators:{masonry:{},plaster:{},paint:{},ceramics:{}},comments:[],
    settings:{purchaseLookAheadWeeks:6}
  };
}

async function cargarPlantillaObra(){
  try{
    const res = await fetch("./data/plantilla_obra.json", {cache:"no-store"});
    if(!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  }catch(err){
    if(location.protocol === "file:") return await seleccionarPlantillaLocal();
    throw err;
  }
}

function seleccionarPlantillaLocal(){
  return new Promise((resolve,reject)=>{
    templateFallbackResolver = {resolve,reject};
    const input = $("#templateFallback");
    input.value = "";
    input.click();
  });
}

function prepararProyectoDesdePlantilla(template, name="Nueva obra"){
  const p=clone(template);
  p.schemaVersion="0.2";
  p.templateVersion="Gestor Obra V0.4 / "+(p.templateVersion||"plantilla");
  p.project ||= {};
  p.project.id=uid();
  p.project.createdAt=nowISO();
  p.project.updatedAt=nowISO();
  p.project.activeUser="Juan";
  p.project.name=name;
  const c=(p.config||[]).find(x=>x.field==="Nombre de obra");
  if(c)c.value=name;
  return ensureProjectShape(p);
}

function ensureProjectShape(target=project){
  target ||= emptyProject();
  target.comments ||= []; target.tasks ||= []; target.purchases ||= []; target.config ||= [];
  target.packages ||= []; target.coefficients ||= [];
  target.calculators ||= {masonry:{},plaster:{},paint:{},ceramics:{}};
  target.settings ||= {purchaseLookAheadWeeks:6};
  target.project ||= {};
  target.project.id ||= uid();
  target.project.name ||= "Proyecto";
  target.project.activeUser ||= "Juan";
  target.project.createdAt ||= nowISO();
  target.project.updatedAt ||= target.project.createdAt;
  target.tasks.forEach(t=>{ t.displayId ||= t.id; });
  target.purchases.forEach(p=>{ p.displayId ||= p.id; });
  target.comments.forEach(c=>{ c.id ||= uid(); });
  [target.project,...target.config,...target.tasks,...target.purchases,...target.comments].forEach(conNombres);
  return target;
}

function setProject(nextProject){
  project = ensureProjectShape(nextProject);
  ordenarTareas(project.tasks);
  filters=filtrosVacios();
  taskPage=1;
  filtroCompras={paquete:"",estado:""};
  currentFileHandle=null;
  const u=$("#activeUser"); if(u)u.value=persona;
}

function textoPendiente(){
  return window.Repositorio?.modo?.()==="firebase" && navigator.onLine===false
    ? "Sin conexión · se envía al volver la señal" : "Cambios sincronizando";
}
function markDirty(msg=textoPendiente()){
  dirty=true;
  if(project?.project) project.project.updatedAt=nowISO();
  const s=$("#saveState"); if(s)s.textContent=msg;
  pintarObra();
}
function markSaved(msg="Guardado"){
  dirty=false;
  const s=$("#saveState");
  if(s)s.textContent=msg+" · "+new Date().toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"});
}
// La pantalla no espera al servidor: el cambio ya está aplicado en memoria (y en la
// caché de Firestore). Repositorio avisa con un toast si la escritura es rechazada.
function enSegundoPlano(promesa){ Promise.resolve(promesa).catch(err=>console.warn("Cambio no guardado",err)); }
function toast(msg){
  const t=$("#toast"); if(!t)return;
  t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2400);
}
function getConfig(field){ return project.config.find(x=>x.field===field); }
function configValue(field){ return getConfig(field)?.value; }
function badgeClass(status){
  if(status==="Lista 🟢")return"ready"; if(status==="En curso")return"progress"; if(status==="Bloqueada 🔴")return"blocked";
  if(status==="Espera control ⚠️")return"review"; if(status==="Terminada ✅")return"done"; if(status==="No aplica")return"na"; return"pending";
}
function statusBadge(s){return `<span class="badge ${badgeClass(s)}">${esc(s||"Pendiente")}</span>`;}
function isApplicable(t){ return t.applies==="Sí" && t.status!=="No aplica"; }
function taskReady(t){
  if(!isApplicable(t)) return {ok:false,reason:"No aplica"};
  if(t.status==="Bloqueada 🔴") return {ok:false,reason:t.blockReason||"Marcada como bloqueada"};
  if(t.status==="Espera control ⚠️") return {ok:false,reason:"Espera control"};
  if(t.requiresReview==="Sí" && t.reviewed!=="Sí" && ["Lista 🟢","En curso","Terminada ✅"].includes(t.status)) return {ok:false,reason:"Falta visto / control"};
  if(t.blockReason) return {ok:false,reason:t.blockReason};
  if(["Lista 🟢","En curso","Terminada ✅"].includes(t.status)) return {ok:true,reason:"Lista"};
  return {ok:false,reason:"Aún pendiente"};
}

// ---------- Orden de tareas ----------
// `orden` es la posición de la tarea en la obra. Las tareas anteriores a este campo
// no se migran: su posición sale del código (T-012 → 12000) y las manuales (M-XXXX)
// van al final de su paquete. Mover una tarea escribe solo esa tarea.
const PASO_ORDEN = 1000;
const compararId = (a,b) => String(taskDisplayId(a)).localeCompare(String(taskDisplayId(b)),"es",{numeric:true});
function ordenesEfectivos(tasks){
  const out=new Map(), finPaquete={}, sinLugar=[];
  tasks.forEach(t=>{
    const n=/^T-(\d+)$/.exec(taskDisplayId(t));
    const base=n?Number(n[1])*PASO_ORDEN:null;
    if(base!==null)finPaquete[t.package]=Math.max(finPaquete[t.package]??0,base);
    if(Number.isFinite(t.orden))out.set(t.id,t.orden);
    else if(base!==null)out.set(t.id,base);
    else sinLugar.push(t);
  });
  const fin=Math.max(0,...out.values());
  sinLugar.sort(compararId).forEach((t,i)=>out.set(t.id,(finPaquete[t.package]??fin)+i+1));
  return out;
}
function ordenarTareas(tasks){
  const o=ordenesEfectivos(tasks);
  return tasks.sort((a,b)=>o.get(a.id)-o.get(b.id)||compararId(a,b));
}
// Posición para ubicar algo en el índice `i` de una lista ya ordenada; null si no queda lugar.
function ordenEnIndice(lista,i){
  const o=ordenesEfectivos(project.tasks);
  const a=i>0?o.get(lista[i-1].id):null, b=i<lista.length?o.get(lista[i].id):null;
  if(a===null&&b===null)return PASO_ORDEN;
  if(b===null)return a+PASO_ORDEN;
  if(a===null)return b-PASO_ORDEN;
  // El azar evita que dos personas que insertan a la vez en el mismo hueco empaten.
  const n=a+(b-a)*(0.4+Math.random()*0.2);
  return n>a&&n<b?n:null;
}
// Índice donde termina un paquete (o donde debería empezar, si todavía no tiene tareas).
function finDePaquete(lista,paquete){
  const ultima=lista.findLastIndex(t=>t.package===paquete);
  if(ultima>=0)return ultima+1;
  const pos=n=>project.packages.findIndex(p=>p.name===n);
  return lista.findLastIndex(t=>pos(t.package)<pos(paquete))+1;
}

// ---------- Vistas de tareas (dashboard y filtro) ----------
const terminada = t => t.status==="Terminada ✅";
const VISTAS_TAREAS = {
  atrasadas:{titulo:"Atrasadas",test:t=>isApplicable(t)&&!terminada(t)&&!!t.targetDate&&t.targetDate<todayISO()},
  semana:{titulo:"Hoy y próximos 7 días",test:t=>isApplicable(t)&&!terminada(t)&&!!t.targetDate&&t.targetDate>=todayISO()&&t.targetDate<=addDays(todayISO(),7)},
  curso:{titulo:"En curso",test:t=>isApplicable(t)&&t.status==="En curso"},
  bloqueadas:{titulo:"Bloqueadas",test:t=>isApplicable(t)&&t.status==="Bloqueada 🔴"},
  controles:{titulo:"Controles por dar",test:t=>isApplicable(t)&&(t.status==="Espera control ⚠️"||(t.requiresReview==="Sí"&&t.reviewed!=="Sí"&&t.status==="En curso"))},
  siguen:{titulo:"Lo que sigue",test:t=>isApplicable(t)&&["Pendiente","Lista 🟢"].includes(t.status)},
  sinfecha:{titulo:"Sin fecha",test:t=>isApplicable(t)&&!terminada(t)&&!t.targetDate},
  adefinir:{titulo:"Por definir si aplican",test:t=>t.applies==="A definir"&&t.status!=="No aplica"}
};
function tareasDeVista(v){return project.tasks.filter(t=>esDeLaPersona(t)&&VISTAS_TAREAS[v].test(t));}
function packageStats(){
  return project.packages.map(p=>{
    const ts=project.tasks.filter(t=>t.package===p.name && isApplicable(t));
    const done=ts.filter(t=>t.status==="Terminada ✅").length;
    const progress=ts.length?done/ts.length*100:0;
    return {...p,count:ts.length,done,progress,contribution:progress*num(p.weight)/100};
  });
}
function overallProgress(){ return packageStats().reduce((a,p)=>a+p.contribution,0); }
function taskComments(taskId){ return project.comments.filter(c=>c.taskId===taskId).sort((a,b)=>String(b.date).localeCompare(String(a.date))); }
function purchaseStartDate(p){
  if(!p.neededDate) return "";
  return addDays(p.neededDate,-(num(p.leadDays)+num(p.bufferDays)));
}
function purchaseAlert(p){
  if(["Recibido","Cancelado"].includes(p.status)||p.arrived==="Sí") return {label:"Cerrada",cls:"done"};
  const start=purchaseStartDate(p); if(!start) return {label:"Sin fecha",cls:"pending"};
  const d=daysBetween(todayISO(),start);
  if(d<0)return{label:`Vencida ${Math.abs(d)} d`,cls:"blocked"};
  if(d<=14)return{label:`Acción en ${d} d`,cls:"review"};
  if(d<=30)return{label:`Próxima ${d} d`,cls:"purchase"};
  return{label:`En ${d} d`,cls:"pending"};
}

function renderAll(){
  renderTop();
  renderDashboard();
  renderConfig();
  renderTasks();
  renderGantt();
  renderPurchases();
  renderCalculators();
  renderComments();
  renderHelp();
}
function renderTop(){
  pintarObra();
  const u=$("#activeUser"); if(u)u.value=persona;
  const p=$("#projectSelect"); if(p && project?.project?.id)p.value=project.project.id;
  const m=$("#storageMode"); if(m && window.Repositorio)m.textContent=Repositorio.nombre();
}
