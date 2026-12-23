"use strict";

// Gantt por orden lógico de obra. No usa fechas: cada paquete ocupa las etapas en las
// que normalmente se ejecuta y sus tareas se escalonan en el orden de la lista.
// Si hay fechas cargadas, se puede cambiar a la vista por fechas.
const ETAPAS_OBRA = ["Preliminares","Demolición","Suelos","Fundaciones","Estructura","Mampostería","Cubierta","Revoques","Contrapisos","Pisos","Aberturas y muebles","Pintura","Exteriores"];
// Número de paquete → [primera etapa, última etapa].
const ETAPAS_PAQUETE = {"00":[1,1],"01":[2,2],"02":[3,3],"03":[4,4],"04":[5,6],"05":[6,7],"06":[7,7],"07":[4,11],"08":[6,11],"09":[5,11],"10":[6,11],"11":[8,8],"12":[9,9],"13":[10,10],"14":[7,11],"15":[12,12],"16":[11,11],"17":[13,13]};
let ganttModo="orden";
const ganttAbiertos=new Set();

function etapasDe(nombre){
  const e=ETAPAS_PAQUETE[String(nombre).slice(0,2)];
  if(e)return e;
  const i=project.packages.findIndex(p=>p.name===nombre);
  const n=1+Math.floor(Math.max(0,i)/Math.max(1,project.packages.length)*ETAPAS_OBRA.length);
  return [n,n];
}
function ganttPaquetes(){
  return project.packages.map(p=>({nombre:p.name,etapas:etapasDe(p.name),tareas:project.tasks.filter(t=>t.package===p.name&&isApplicable(t))}))
    .filter(p=>p.tareas.length)
    .sort((a,b)=>a.etapas[0]-b.etapas[0]); // estable: a igual etapa, orden de paquete
}
const atrasada = t => VISTAS_TAREAS.atrasadas.test(t);
const claseBarra = t => atrasada(t)?"blocked":badgeClass(t.status);
// La barra del paquete se reparte según el estado de sus tareas; lo pendiente queda en gris.
const SEGMENTOS = [["done","terminadas"],["progress","en curso"],["review","esperando control"],["blocked","bloqueadas o atrasadas"],["ready","para empezar"]];
function barraPaquete(tareas,izquierda,ancho,alerta){
  const n={};tareas.forEach(t=>{const c=claseBarra(t);n[c]=(n[c]||0)+1;});
  const usados=SEGMENTOS.filter(([c])=>n[c]);
  const detalle=usados.map(([c,texto])=>`${n[c]} ${texto}`).concat(`${tareas.length} en total`).join(" · ");
  return `<span class="gantt-barra ${alerta?"alerta":""}" role="img" title="${detalle}" aria-label="${detalle}" style="left:${pctCss(izquierda)};width:${pctCss(ancho)}">${usados.map(([c])=>`<i class="${c}" style="width:${pctCss(n[c]/tareas.length*100)}"></i>`).join("")}</span>`;
}
const pctCss = n => `${Math.round(n*1000)/1000}%`;

// Escala de fechas: del primer al último dato cargado, con un margen de 3 días.
function escalaFechas(){
  const f=project.tasks.filter(t=>isApplicable(t)&&t.targetDate).map(t=>t.targetDate).sort();
  if(!f.length)return null;
  const desde=addDays(f[0],-3), dias=Math.max(14,daysBetween(desde,f[f.length-1])+4);
  return {desde,dias,x:fecha=>(daysBetween(desde,fecha)+0.5)/dias*100};
}
function renderGantt(){
  const el=$("#page-gantt"); if(!el)return;
  const paquetes=ganttPaquetes(), escala=escalaFechas();
  if(!escala)ganttModo="orden";
  const porFechas=ganttModo==="fechas";
  let cabecera;
  if(porFechas){
    const marcas=[], paso=escala.dias<=45?7:escala.dias<=180?14:escala.dias<=400?30:90;
    for(let d=0;d<escala.dias;d+=paso){
      const fecha=addDays(escala.desde,d);
      marcas.push(`<span class="gantt-marca" style="left:${pctCss(d/escala.dias*100)}">${parseDate(fecha).toLocaleDateString("es-AR",{day:"numeric",month:"short"})}</span>`);
    }
    cabecera=marcas.join("");
  }else{
    cabecera=ETAPAS_OBRA.map((n,i)=>`<span class="gantt-etapa" title="${n}"><b>${i+1}</b><small>${n}</small></span>`).join("");
  }
  const hoy=porFechas&&todayISO()>=escala.desde&&daysBetween(escala.desde,todayISO())<escala.dias?`<span class="gantt-hoy" style="left:${pctCss(escala.x(todayISO()))}"></span>`:"";
  const n=ETAPAS_OBRA.length;

  const filaPaquete=p=>{
    const hechas=p.tareas.filter(terminada).length, abierto=ganttAbiertos.has(p.nombre);
    const mal=p.tareas.some(t=>t.status==="Bloqueada 🔴"||atrasada(t));
    let barra;
    if(porFechas){
      const f=p.tareas.map(t=>t.targetDate).filter(Boolean).sort();
      barra=f.length?barraPaquete(p.tareas,escala.x(f[0]),escala.x(f[f.length-1])-escala.x(f[0]),mal):`<span class="gantt-sinfecha">sin fechas</span>`;
    }else{
      const [a,b]=p.etapas;
      barra=barraPaquete(p.tareas,(a-1)/n*100,(b-a+1)/n*100,mal);
    }
    let html=`<div class="gantt-fila paquete"><button class="gantt-nombre" aria-expanded="${abierto}" data-paquete="${esc(p.nombre)}" onclick="abrirPaqueteGantt(this.dataset.paquete)"><span>${abierto?"▾":"▸"} ${esc(legible(p.nombre))}</span><small>${hechas}/${p.tareas.length}</small></button><div class="gantt-pista">${hoy}${barra}</div></div>`;
    if(!abierto)return html;
    const [a,b]=p.etapas, ancho=(b-a+1)/n*100/p.tareas.length;
    html+=p.tareas.map((t,i)=>{
      const detalle=`${taskDisplayId(t)} · ${t.name} · ${etiquetaEstado(t.status)}${t.targetDate?` · ${fmtDate(t.targetDate)}`:""}`;
      let marca="";
      if(porFechas){
        marca=t.targetDate?`<button class="gantt-hito ${claseBarra(t)}" style="left:${pctCss(escala.x(t.targetDate))}" title="${esc(detalle)}" aria-label="${esc(detalle)}" onclick="openTask('${t.id}')"></button>`:`<span class="gantt-sinfecha">sin fecha</span>`;
      }else{
        const x=(a-1)/n*100+i*ancho;
        marca=`<button class="gantt-tarea ${claseBarra(t)}" style="left:${pctCss(x)};width:${pctCss(ancho)}" title="${esc(detalle)}" aria-label="${esc(detalle)}" onclick="openTask('${t.id}')"></button>${t.targetDate?`<span class="gantt-fecha" style="${x+ancho>80?`right:${pctCss(100-x+0.5)}`:`left:calc(${pctCss(x+ancho)} + 12px)`}">${fmtDate(t.targetDate)}</span>`:""}`;
      }
      return `<div class="gantt-fila"><button class="gantt-nombre tarea" title="${esc(detalle)}" onclick="openTask('${t.id}')"><span>${esc(t.name)}</span></button><div class="gantt-pista">${hoy}${marca}</div></div>`;
    }).join("");
    return html;
  };

  const scroll=$("#ganttScroll")?.scrollLeft||0;
  el.innerHTML=`
  <div class="page-head"><div><h2>Gantt de obra</h2><p>${porFechas?"Ubicado según las fechas objetivo cargadas.":"Orden lógico de obra, sin fechas. Tocá un paquete para ver sus tareas."}</p></div>
   <div class="toolbar">
    <div class="segmentos" role="group" aria-label="Vista del Gantt">
     <button class="${porFechas?"":"activo"}" aria-pressed="${!porFechas}" onclick="modoGantt('orden')">Orden de obra</button>
     <button class="${porFechas?"activo":""}" aria-pressed="${porFechas}" ${escala?"":'disabled title="Cargá una fecha objetivo en alguna tarea"'} onclick="modoGantt('fechas')">Por fechas</button>
    </div>
    <button class="btn" onclick="abrirTodoGantt()">${ganttAbiertos.size?"Cerrar todo":"Abrir todo"}</button>
   </div></div>
  <div class="gantt-claves"><span><i class="done"></i>Terminada</span><span><i class="progress"></i>En curso</span><span><i class="blocked"></i>Bloqueada o atrasada</span><span><i class="review"></i>Espera control</span><span><i class="ready"></i>Para empezar</span><span><i class="pending"></i>Pendiente</span></div>
  <div class="gantt card ${porFechas?"por-fechas":""}" id="ganttScroll"><div class="gantt-tabla">
   <div class="gantt-fila cabecera"><div class="gantt-nombre">Paquete</div><div class="gantt-pista ${porFechas?"":"etapas"}">${cabecera}</div></div>
   ${paquetes.map(filaPaquete).join("")||'<div class="empty">No hay tareas que apliquen.</div>'}
  </div></div>`;
  $("#ganttScroll").scrollLeft=scroll;
}
function modoGantt(m){ganttModo=m;renderGantt();}
function abrirPaqueteGantt(nombre){
  ganttAbiertos.has(nombre)?ganttAbiertos.delete(nombre):ganttAbiertos.add(nombre);
  renderGantt();
  $$("#page-gantt [data-paquete]").find(b=>b.dataset.paquete===nombre)?.focus({preventScroll:true});
}
function abrirTodoGantt(){
  if(ganttAbiertos.size)ganttAbiertos.clear();else ganttPaquetes().forEach(p=>ganttAbiertos.add(p.nombre));
  renderGantt();
}
