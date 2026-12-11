"use strict";

function renderHelp(){
 const mode=Repositorio?.nombre?.()||"persistencia local";
 $("#page-help").innerHTML=`
 <div class="page-head"><div><h2>Ayuda / almacenamiento</h2><p>Gestor de Obra V0.4 modular y preparado para múltiples proyectos.</p></div></div>
 <div class="grid2">
  <div class="card pad"><h3 class="section-title">Cómo guarda</h3>
   <p>Modo activo: <b>${esc(mode)}</b>.</p>
   <p>En local, cada obra se guarda por separado detrás de una capa de repositorio. Tareas, compras y comentarios se actualizan como registros individuales.</p>
   <p>Cuando Firebase está habilitado, cada obra vive bajo <code>obras/{obraId}</code> y los cambios de tareas, compras y comentarios se sincronizan con Firestore.</p>
   <div class="alert info">El selector superior permite cambiar de obra sin reemplazar ni mezclar sus datos.</div>
  </div>
  <div class="card pad"><h3 class="section-title">Archivos JSON</h3>
   <p><b>Abrir JSON</b> importa o actualiza una obra identificada por su <code>project.id</code>.</p>
   <p><b>Guardar</b> persiste y además permite escribir/exportar el JSON actual. <b>Guardar copia</b> descarga un backup.</p>
   <p>Las tareas manuales usan UUID como identificador interno y un ID corto legible para la pantalla.</p>
  </div>
 </div>
 ${renderCompartir()}
 <div class="card pad" style="margin-top:14px"><h3 class="section-title">Regla de uso</h3>
  <p>La herramienta gestiona y anticipa; no reemplaza planos, cálculos, ensayos ni aprobaciones del profesional responsable.</p>
 </div>`;
}

function renderCompartir(){
  if(Repositorio?.modo?.()!=="firebase"||!project?.project)return "";
  const dueno=Repositorio.esDueno();
  const yo=Repositorio.usuario()?.email;
  const filas=Repositorio.miembros().map(e=>`<li class="member-row"><span>${esc(e)}${e===yo?" <small>(vos)</small>":""}</span>${dueno&&e!==yo?`<button class="btn danger" data-quitar-miembro="${esc(e)}">Quitar</button>`:""}</li>`).join("");
  return `<div class="card pad" style="margin-top:14px" id="shareCard"><h3 class="section-title">Compartir obra</h3>
   <p>Las personas de esta lista pueden ver y editar <b>${esc(project.project.name||"esta obra")}</b> después de iniciar sesión con ese correo.</p>
   <ul class="member-list">${filas||"<li>Sin miembros</li>"}</ul>
   ${dueno?`<form id="shareForm" class="share-form"><input type="email" id="shareEmail" placeholder="correo@ejemplo.com" required><button class="btn primary" type="submit">Agregar</button></form>`:`<p class="config-note">Solo el dueño de la obra puede agregar o quitar personas.</p>`}
  </div>`;
}

document.addEventListener("submit",async e=>{
  if(e.target?.id!=="shareForm")return;
  e.preventDefault();
  const email=$("#shareEmail").value;
  try{const ok=await Repositorio.agregarMiembro(email);renderHelp();toast(`${ok} ahora tiene acceso`);}
  catch(err){alert("No se pudo compartir: "+err.message);}
});
document.addEventListener("click",async e=>{
  const email=e.target?.dataset?.quitarMiembro;if(!email)return;
  if(!confirm(`¿Quitar el acceso de ${email} a esta obra?`))return;
  try{await Repositorio.quitarMiembro(email);renderHelp();toast("Acceso quitado");}
  catch(err){alert("No se pudo quitar: "+err.message);}
});
