"use strict";

// Pantalla de inicio de sesión. La muestra FirebaseRepositorio mientras no haya
// un usuario con correo verificado; en modo local nunca aparece.

const MENSAJES_AUTH = {
  "auth/invalid-email":"El correo no es válido.",
  "auth/missing-password":"Falta la contraseña.",
  "auth/weak-password":"La contraseña debe tener al menos 6 caracteres.",
  "auth/email-already-in-use":"Ya existe una cuenta con ese correo. Usá «Entrar».",
  "auth/invalid-credential":"Correo o contraseña incorrectos.",
  "auth/wrong-password":"Correo o contraseña incorrectos.",
  "auth/user-not-found":"Correo o contraseña incorrectos.",
  "auth/too-many-requests":"Demasiados intentos. Esperá unos minutos.",
  "auth/popup-closed-by-user":"Se cerró la ventana de Google antes de terminar.",
  "auth/cancelled-popup-request":"Se canceló el inicio de sesión.",
  "auth/network-request-failed":"Sin conexión. Revisá internet e intentá de nuevo.",
  "auth/unauthorized-domain":"Este dominio no está autorizado en Firebase Authentication.",
  "auth/operation-not-allowed":"Ese método de inicio de sesión no está habilitado en Firebase."
};
function mensajeAuth(err){return MENSAJES_AUTH[err?.code]||err?.message||"No se pudo iniciar sesión.";}

function mostrarLogin(acciones,estado={}){
  let el=$("#loginOverlay");
  if(!el){
    el=document.createElement("div");
    el.id="loginOverlay";
    el.className="login-overlay";
    document.body.appendChild(el);
  }
  const s=$("#saveState");if(s)s.textContent="Esperando inicio de sesión";

  if(estado.pendienteVerificacion){
    el.innerHTML=`
      <div class="login-card" role="dialog" aria-labelledby="loginTitle">
        <h2 id="loginTitle">Verificá tu correo</h2>
        <p>Te enviamos un enlace a <b>${esc(estado.email||"")}</b>. Abrilo y después tocá «Ya verifiqué».</p>
        <div class="login-msg" id="loginMsg" role="status"></div>
        <div class="login-actions">
          <button class="btn primary" id="loginVerificado">Ya verifiqué</button>
          <button class="btn" id="loginReenviar">Reenviar correo</button>
          <button class="btn" id="loginOtra">Usar otra cuenta</button>
        </div>
      </div>`;
    const msg=t=>{$("#loginMsg").textContent=t;};
    $("#loginVerificado").onclick=()=>run(async()=>{
      if(!await acciones.yaVerifique())msg("Todavía no figura verificado. Revisá el correo (y la carpeta de spam).");
    });
    $("#loginReenviar").onclick=()=>run(async()=>{await acciones.reenviarVerificacion();msg("Correo reenviado.");});
    $("#loginOtra").onclick=()=>run(()=>acciones.salir());
    return;
  }

  const google=acciones.metodos.includes("google");
  const email=acciones.metodos.includes("email");
  el.innerHTML=`
    <div class="login-card" role="dialog" aria-labelledby="loginTitle">
      <h2 id="loginTitle">Gestor de Obra</h2>
      <p>Iniciá sesión para ver y editar tus obras.</p>
      ${google?`<button class="btn primary login-google" id="loginGoogle">Entrar con Google</button>`:""}
      ${google&&email?`<div class="login-sep"><span>o con correo</span></div>`:""}
      ${email?`<form id="loginForm" class="login-form" novalidate>
        <label class="field"><span>Correo</span><input type="email" id="loginEmail" autocomplete="email" required></label>
        <label class="field"><span>Contraseña</span><input type="password" id="loginPass" autocomplete="current-password" minlength="6" required></label>
        <div class="login-actions">
          <button class="btn primary" type="submit" id="loginEntrar">Entrar</button>
          <button class="btn" type="button" id="loginRegistrar">Crear cuenta</button>
          <button class="btn" type="button" id="loginRecuperar">Olvidé la contraseña</button>
        </div>
      </form>`:""}
      <div class="login-msg" id="loginMsg" role="status"></div>
    </div>`;
  const msg=t=>{$("#loginMsg").textContent=t;};
  const datos=()=>({e:$("#loginEmail").value.trim(),p:$("#loginPass").value});
  if(google)$("#loginGoogle").onclick=()=>run(()=>acciones.google());
  if(email){
    $("#loginForm").onsubmit=ev=>{ev.preventDefault();const {e,p}=datos();run(()=>acciones.entrar(e,p));};
    $("#loginRegistrar").onclick=()=>{const {e,p}=datos();run(()=>acciones.registrar(e,p));};
    $("#loginRecuperar").onclick=()=>{
      const {e}=datos();
      if(!e){msg("Escribí tu correo y volvé a tocar «Olvidé la contraseña».");return;}
      run(async()=>{await acciones.recuperar(e);msg("Si el correo tiene cuenta, te llegará un enlace para cambiar la contraseña.");});
    };
  }

  async function run(fn){
    const botones=$$("#loginOverlay button");
    botones.forEach(b=>b.disabled=true);
    $("#loginMsg").textContent="";
    try{await fn();}
    catch(err){console.warn(err);const m=$("#loginMsg");if(m)m.textContent=mensajeAuth(err);}
    finally{botones.forEach(b=>b.disabled=false);}
  }
}

// Firebase está activado pero no cargó: se avisa en lugar de abrir datos locales.
function mostrarSinConexion(){
  const el=document.createElement("div");
  el.id="sinConexion";
  el.className="login-overlay";
  el.innerHTML=`
    <div class="login-card" role="alertdialog" aria-labelledby="sinConexionTitulo">
      <h2 id="sinConexionTitulo">No pudimos conectar con tus obras</h2>
      <p>No cargó la conexión con Firebase, así que no se muestran datos. Revisá internet o si un bloqueador está frenando gstatic.com, y volvé a intentar.</p>
      <div class="login-actions"><button class="btn primary" onclick="location.reload()">Reintentar</button></div>
    </div>`;
  document.body.appendChild(el);
}

function ocultarLogin(){$("#loginOverlay")?.remove();}

function renderSesion(){
  const u=window.Repositorio?.usuario?.();
  const box=$("#sessionUser"),btn=$("#logoutBtn");
  if(!box||!btn)return;
  box.classList.toggle("hidden",!u);
  btn.classList.toggle("hidden",!u);
  box.textContent=u?u.email:"";
  box.title=u?`Sesión iniciada como ${u.nombre}`:"";
}

window.mostrarLogin=mostrarLogin;
window.ocultarLogin=ocultarLogin;
