"use strict";

function renderDashboard(){
  const el=$("#page-dashboard"); if(!el)return;
  const applicable=project.tasks.filter(isApplicable);
  const v=Object.fromEntries(Object.keys(VISTAS_TAREAS).map(k=>[k,tareasDeVista(k)]));
  const sinTerminar=applicable.filter(t=>!terminada(t)&&esDeLaPersona(t)).length;
  const purchases30=project.purchases.filter(p=>{
    if(["Recibido","Cancelado"].includes(p.status)||p.arrived==="Sí")return false;
    const s=purchaseStartDate(p); if(!s)return false; const d=daysBetween(todayISO(),s); return d<=30;
  });
  const progress=overallProgress();
  const pk=packageStats();
  const pendingDefs=project.config.filter(c=>String(c.value??"").toLowerCase().includes("a definir")||String(c.value??"").toLowerCase().includes("a desarrollar")).length;

  const kpi=(titulo,n,accion,cls="")=>`<button class="card kpi ${n?cls:""}" onclick="${accion}"><span class="label">${titulo}</span><span class="num">${n}</span></button>`;
  const tareaItem=(t,detalle)=>`<button class="mini-item" onclick="openTask('${t.id}')"><strong>${esc(taskDisplayId(t))} · ${esc(t.name)}</strong><span class="meta">${detalle}</span></button>`;
  const lista=(titulo,vista,detalle,vacio,max=5)=>`<div class="card pad">
        <div class="lista-head"><h3 class="section-title">${titulo}</h3>${v[vista].length>max?`<button class="btn-link" onclick="verVista('${vista}')">Ver las ${v[vista].length}</button>`:""}</div>
        <div class="mini-list">${v[vista].slice(0,max).map(t=>tareaItem(t,detalle(t))).join("")||`<div class="empty">${vacio}</div>`}</div>
      </div>`;
  const quien=t=>esc([t.owner,t.executor].filter(Boolean).join(" · "));

  const g=gastosDeObra();
  const fila=(texto,monto,extra="")=>`<div class="gasto-fila ${extra}"><span>${texto}</span><b>${pesos(monto)}</b></div>`;
  const gastos=`<div class="card pad">
        <h3 class="section-title">💰 Gastos</h3>
        ${g.total?`${fila("Compras",g.compras)}${g.contratistas.map(c=>`<button class="gasto-fila" data-contratista="${esc(c.nombre)}" onclick="verGasto(this.dataset.contratista)"><span>${esc(c.nombre||"Sin contratista")} <small>${c.tareas} ${c.tareas===1?"tarea":"tareas"}</small></span><b>${pesos(c.total)}</b></button>`).join("")}${fila("Total",g.total,"total")}`:'<div class="empty">Cargá el monto en cada compra o tarea y acá ves cuánto llevás gastado.</div>'}
      </div>`;

  el.innerHTML=`
  <div class="page-head"><div><h2>Dashboard</h2><p>Qué necesita atención y qué sigue. Tocá un número para ver el detalle.</p></div></div>
  ${avisoPersona()}
  <div class="kpis">
    ${kpi("Atrasadas",v.atrasadas.length,"verVista('atrasadas')","alerta")}
    ${kpi("Hoy y próximos 7 días",v.semana.length,"verVista('semana')")}
    ${kpi("En curso",v.curso.length,"verVista('curso')")}
    ${kpi("🔴 Bloqueadas",v.bloqueadas.length,"verVista('bloqueadas')","alerta")}
    ${kpi("⚠️ Controles por dar",v.controles.length,"verVista('controles')")}
    ${kpi("⏳ Compras ≤30 días",purchases30.length,"irAPagina('purchases')")}
  </div>
  ${v.sinfecha.length?`<div class="alert info aviso-fechas"><span><b>${v.sinfecha.length} de ${sinTerminar}</b> tareas sin terminar no tienen fecha, así que no cuentan como atrasadas ni próximas.</span><button class="btn" onclick="verVista('sinfecha')">Ver tareas sin fecha</button></div>`:""}
  <div class="grid2">
    <div class="columna">
      ${v.atrasadas.length?lista("Atrasadas","atrasadas",t=>`Era para el ${fmtDate(t.targetDate)} · ${quien(t)}`,""):""}
      ${lista("En curso","curso",t=>`${t.targetDate?`Para el ${fmtDate(t.targetDate)} · `:""}${quien(t)}`,"Ninguna tarea en curso.")}
      ${lista("Lo que sigue","siguen",t=>`${esc(legible(t.package))} · ${quien(t)}`,"No quedan tareas pendientes.")}
    <div class="card pad">
      <div class="progress-title"><div><div class="label">PROGRESO GENERAL PONDERADO</div><strong>${progress>0&&progress<10?progress.toFixed(1).replace(".",",")+"%":pct(progress)}</strong></div><span class="badge pending">${applicable.filter(terminada).length}/${applicable.length} tareas terminadas</span></div>
      <div class="progress-wrap"><div class="progress-bar" style="width:${Math.min(100,progress)}%"></div></div>
      <div class="footer-note">El peso se define por paquete. Dentro de cada paquete, el avance se calcula con tareas aplicables terminadas.</div>
      <div class="table-wrap" style="margin-top:14px;max-height:430px">
       <table><thead><tr><th>Paquete</th><th>Peso</th><th>Avance</th><th>Contribución</th></tr></thead><tbody>
       ${pk.map(p=>`<tr><td>${esc(legible(p.name))}</td><td>${p.weight}%</td><td><div style="display:flex;align-items:center;gap:7px"><div class="progress-wrap" style="width:110px;height:12px"><div class="progress-bar" style="width:${p.progress}%"></div></div>${pct(p.progress)}</div></td><td>${p.contribution.toFixed(1)}%</td></tr>`).join("")}
       </tbody></table>
      </div>
    </div>
    </div>
    <div class="columna">
      ${gastos}
      ${lista("🔴 Bloqueos activos","bloqueadas",t=>`${esc(t.blockReason||"Sin motivo cargado")} · ${quien(t)}`,"Sin tareas bloqueadas.")}
      ${lista("⚠️ Controles por dar","controles",t=>quien(t),"Ningún control pendiente.")}
      <div class="card pad">
        <h3 class="section-title">⏳ Compras que requieren mirada</h3>
        <div class="mini-list">${purchases30.slice(0,8).map(p=>{const a=purchaseAlert(p);return`<button class="mini-item" onclick="irAPagina('purchases')"><span><strong>${esc(p.item)}</strong> <span class="badge ${a.cls}">${a.label}</span></span><span class="meta">Necesario ${fmtDate(p.neededDate)} · ${esc(p.owner||"")}</span></button>`}).join("")||'<div class="empty">No hay compras con fecha cercana. Cargá para cuándo se necesita cada una en Compras.</div>'}</div>
      </div>
      <div class="card pad">
        <h3 class="section-title">Información pendiente</h3>
        <div style="font-size:30px;font-weight:750">${pendingDefs}</div><div class="footer-note">Campos de configuración en “A definir” o “A desarrollar”.</div>${v.adefinir.length?`<button class="btn" style="margin-top:10px" onclick="verVista('adefinir')">${v.adefinir.length} tareas por definir si aplican</button>`:""}
      </div>
    </div>
  </div>
  <div class="rule-box" style="margin-top:14px"><strong>⚠️ Regla de cálculo que no debemos perder:</strong> para mampostería, revoque y pintura se parte de <b>superficie neta = superficie bruta − puertas − ventanas − otros huecos</b>. Recién después se aplica rendimiento y merma.</div>`;
}
