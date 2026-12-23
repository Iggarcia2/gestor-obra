"use strict";

window.FirebaseRepositorio = (()=>{
  let db=null;
  let auth=null;
  let user=null;
  let currentObraId=null;
  let unsubscribers=[];
  const currentKeyBase=`${STORAGE_PREFIX}.firebase.currentObraId`;
  // El último proyecto abierto se recuerda por usuario: en un equipo compartido
  // otra cuenta no intenta abrir una obra a la que no tiene acceso.
  const currentKey=()=>`${currentKeyBase}.${user?.uid||"anon"}`;

  function cfg(){return window.GESTOR_FIREBASE||{};}
  function estaConfigurado(){
    const c=cfg();
    return !!(c.enabled && c.config?.projectId && c.config?.apiKey && window.firebase?.initializeApp && window.firebase?.auth);
  }
  // Firebase está activado en la configuración, pero sus archivos no cargaron.
  function faltaSdk(){
    const c=cfg();
    return !!(c.enabled && c.config?.projectId && c.config?.apiKey) && !estaConfigurado();
  }
  function emailNormalizado(email){return String(email||"").trim().toLowerCase();}
  function miEmail(){return emailNormalizado(user?.email);}

  async function initSdk(){
    if(!estaConfigurado())return false;
    if(!firebase.apps.length)firebase.initializeApp(cfg().config);
    auth=firebase.auth();
    db=firebase.firestore();
    const emu=cfg().emuladores;
    if(emu){
      const host=emu.host||"127.0.0.1";
      auth.useEmulator(`http://${host}:${emu.authPort||9099}`,{disableWarnings:true});
      db.useEmulator(host,emu.firestorePort||8080);
    }
    try{
      await db.enablePersistence({synchronizeTabs:true});
    }catch(err){
      if(!["failed-precondition","unimplemented"].includes(err.code))console.warn("Persistencia Firestore",err);
    }
    return true;
  }

  // ---------- Sesión ----------
  // Resuelve cuando hay un usuario con correo verificado. Mientras tanto
  // muestra la pantalla de inicio de sesión (js/ui/login.js).
  function esperarSesion(){
    return new Promise(resolve=>{
      let resuelto=false;
      const listo=u=>{
        if(resuelto)return;
        resuelto=true;
        user=u;
        window.ocultarLogin?.();
        resolve(u);
      };
      const acciones={
        metodos:cfg().metodosLogin||["google","email"],
        async google(){
          const provider=new firebase.auth.GoogleAuthProvider();
          provider.setCustomParameters({prompt:"select_account"});
          try{await auth.signInWithPopup(provider);}
          catch(err){
            if(["auth/popup-blocked","auth/operation-not-supported-in-this-environment"].includes(err.code)){
              await auth.signInWithRedirect(provider);return;
            }
            throw err;
          }
        },
        async entrar(email,pass){await auth.signInWithEmailAndPassword(emailNormalizado(email),pass);},
        async registrar(email,pass){
          const cred=await auth.createUserWithEmailAndPassword(emailNormalizado(email),pass);
          await cred.user.sendEmailVerification();
        },
        async recuperar(email){await auth.sendPasswordResetEmail(emailNormalizado(email));},
        async reenviarVerificacion(){if(auth.currentUser)await auth.currentUser.sendEmailVerification();},
        async yaVerifique(){
          const u=auth.currentUser; if(!u)return false;
          await u.reload();
          if(!auth.currentUser.emailVerified)return false;
          // Renueva el token para que las reglas vean email_verified=true.
          await auth.currentUser.getIdToken(true);
          listo(auth.currentUser);
          return true;
        },
        async salir(){await auth.signOut();}
      };
      auth.onAuthStateChanged(u=>{
        if(resuelto)return;
        if(u && u.email && u.emailVerified){listo(u);return;}
        window.mostrarLogin?.(acciones,u?{pendienteVerificacion:true,email:u.email}:{});
      });
    });
  }

  async function cerrarSesion(){
    stopListeners();
    await auth.signOut();
    // Borra la caché offline para que el siguiente usuario del equipo no vea datos ajenos.
    try{await db.terminate();await db.clearPersistence();}catch(err){console.warn("No se pudo limpiar la caché local de Firestore",err);}
  }
  const obraRef=id=>db.collection("obras").doc(id);
  const configRef=id=>obraRef(id).collection("config").doc("general");

  function mapWithOrder(items,key){
    const out={};
    (items||[]).forEach((x,i)=>{out[x[key]]={...x,order:i};});
    return out;
  }
  function valuesOrdered(obj){
    return Object.values(obj||{}).sort((a,b)=>(a.order??999)-(b.order??999)).map(x=>{const y={...x};delete y.order;return y;});
  }
  function stopListeners(){unsubscribers.forEach(fn=>{try{fn();}catch{}});unsubscribers=[];}

  async function listarObras(){
    const snap=await db.collection("obras").where("miembros","array-contains",miEmail()).get();
    return snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(b.updatedAt||"").localeCompare(String(a.updatedAt||""))).map(x=>({id:x.id,name:x.name||"Proyecto",updatedAt:x.updatedAt,createdAt:x.createdAt}));
  }

  async function cargarObra(id){
    const ref=obraRef(id);
    // Primero la raíz: si no existe o no hay acceso, no se consultan las subcolecciones.
    const root=await ref.get();
    if(!root.exists)return null;
    const [conf,tasks,purchases,comments]=await Promise.all([
      configRef(id).get(),ref.collection("tareas").get(),ref.collection("compras").get(),ref.collection("comentarios").get()
    ]);
    const rootData=root.data()||{};
    const c=conf.data()||{};
    const p={
      schemaVersion:rootData.schemaVersion||"0.2",
      templateVersion:rootData.templateVersion||"Gestor Obra V0.4",
      project:{...rootData,id},
      config:valuesOrdered(c.config),
      packages:valuesOrdered(c.packages),
      coefficients:valuesOrdered(c.coefficients),
      calculators:c.calculators||{masonry:{},plaster:{},paint:{},ceramics:{}},
      settings:c.settings||{purchaseLookAheadWeeks:6},
      tasks:tasks.docs.map(d=>({id:d.id,...d.data()})),
      purchases:purchases.docs.map(d=>({id:d.id,...d.data()})),
      comments:comments.docs.map(d=>({id:d.id,...d.data()}))
    };
    delete p.project.schemaVersion;
    delete p.project.templateVersion;
    return ensureProjectShape(p);
  }

  function upsertArrayById(arr,item){
    const i=arr.findIndex(x=>x.id===item.id);
    if(i>=0)arr[i]=item;else arr.push(item);
  }
  function applyChanges(arr,snap){
    snap.docChanges().forEach(ch=>{
      const item=conNombres({id:ch.doc.id,...ch.doc.data()});
      if(ch.type==="removed"){
        const i=arr.findIndex(x=>x.id===item.id);
        if(i>=0)arr.splice(i,1);
      }else upsertArrayById(arr,item);
    });
  }
  function errorListener(err){
    console.error("Listener Firestore",err);
    if(err.code==="permission-denied"){
      stopListeners();
      toast("Ya no tenés acceso a esta obra. Recargá la página.");
      const s=$("#saveState");if(s)s.textContent="Sin acceso a la obra";
    }
  }
  function suscribir(id){
    stopListeners();
    unsubscribers.push(obraRef(id).onSnapshot(s=>{
      if(!s.exists || project?.project?.id!==id)return;
      const d=s.data()||{};
      project.project=conNombres({...project.project,...d,id});
      delete project.project.schemaVersion;delete project.project.templateVersion;
      renderTop();renderHelp();
    },errorListener));
    unsubscribers.push(configRef(id).onSnapshot(s=>{
      if(!s.exists || project?.project?.id!==id)return;
      const c=s.data()||{};
      project.config=valuesOrdered(c.config).map(conNombres);
      project.packages=valuesOrdered(c.packages);
      project.coefficients=valuesOrdered(c.coefficients);
      project.calculators=c.calculators||project.calculators;
      project.settings=c.settings||project.settings;
      renderDashboard();renderConfig();renderCalculators();
    },errorListener));
    unsubscribers.push(obraRef(id).collection("tareas").onSnapshot(s=>{
      if(project?.project?.id!==id)return;
      applyChanges(project.tasks,s);
      ordenarTareas(project.tasks);
      renderDashboard();renderTasks();renderGantt();
    },errorListener));
    unsubscribers.push(obraRef(id).collection("compras").onSnapshot(s=>{
      if(project?.project?.id!==id)return;
      applyChanges(project.purchases,s);
      project.purchases.sort((a,b)=>String(purchaseDisplayId(a)).localeCompare(String(purchaseDisplayId(b)),"es",{numeric:true}));
      renderDashboard();renderPurchases();
    },errorListener));
    unsubscribers.push(obraRef(id).collection("comentarios").onSnapshot(s=>{
      if(project?.project?.id!==id)return;
      applyChanges(project.comments,s);renderComments();
    },errorListener));
  }

  async function guardarProyectoCompleto(p){
    ensureProjectShape(p);
    const obraId=p.project.id;
    const ref=obraRef(obraId);
    let existente;
    try{existente=await ref.get();}
    catch(err){
      if(err.code==="permission-denied")throw new Error("Ya existe una obra con ese id y tu cuenta no tiene acceso. Pedile al dueño que te comparta la obra.");
      throw err;
    }
    const meta={...p.project,schemaVersion:p.schemaVersion,templateVersion:p.templateVersion};
    let comentarios=p.comments;
    if(existente.exists){
      // Obra existente: la membresía no se toca desde una importación y los
      // comentarios ya guardados no se reescriben (son de solo agregado).
      delete meta.ownerUid;delete meta.miembros;
      const previos=await ref.collection("comentarios").get();
      const ids=new Set(previos.docs.map(d=>d.id));
      comentarios=p.comments.filter(c=>!ids.has(c.id));
    }else{
      meta.ownerUid=user.uid;
      meta.miembros=[miEmail()];
    }
    const operationCount=2+p.tasks.length+p.purchases.length+comentarios.length;
    if(operationCount>490)throw new Error(`El seed requiere ${operationCount} escrituras; supera el límite seguro de un WriteBatch.`);
    const batch=db.batch();
    batch.set(ref,meta,{merge:true});
    batch.set(configRef(obraId),{
      config:mapWithOrder(p.config,"field"),
      packages:mapWithOrder(p.packages,"name"),
      coefficients:mapWithOrder(p.coefficients,"name"),
      calculators:p.calculators,
      settings:p.settings
    },{merge:true});
    p.tasks.forEach(t=>{const d={...t};delete d.id;batch.set(ref.collection("tareas").doc(t.id),d,{merge:true});});
    p.purchases.forEach(x=>{const d={...x};delete d.id;batch.set(ref.collection("compras").doc(x.id),d,{merge:true});});
    comentarios.forEach(x=>{const d={...x,creadoPor:user.uid};delete d.id;batch.set(ref.collection("comentarios").doc(x.id),d);});
    await batch.commit();
    if(!existente.exists){p.project.ownerUid=meta.ownerUid;p.project.miembros=meta.miembros;}
    else{const r=(await ref.get()).data()||{};p.project.ownerUid=r.ownerUid;p.project.miembros=r.miembros;}
    currentObraId=obraId;
    localStorage.setItem(currentKey(),currentObraId);
    suscribir(currentObraId);
  }

  async function abrirInicial(){
    const candidatos=[cfg().obraId,localStorage.getItem(currentKey())].filter(Boolean);
    for(const id of candidatos){
      try{const p=await cargarObra(id);if(p)return p;}
      catch(err){if(err.code!=="permission-denied")throw err;}
    }
    const primera=(await listarObras())[0]?.id;
    return primera?cargarObra(primera):null;
  }

  return {
    nombre:"Compartido en la nube",
    estaConfigurado,
    faltaSdk,
    async inicializar(){
      if(!await initSdk())return null;
      await esperarSesion();
      const p=await abrirInicial();
      if(p){currentObraId=p.project.id;localStorage.setItem(currentKey(),currentObraId);suscribir(currentObraId);}
      return p;
    },
    usuario(){return user?{uid:user.uid,email:miEmail(),nombre:user.displayName||miEmail()}:null;},
    cerrarSesion,
    async agregarMiembro(obraId,email){
      const e=emailNormalizado(email);
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))throw new Error("Correo inválido.");
      await obraRef(obraId).update({miembros:firebase.firestore.FieldValue.arrayUnion(e)});
      return e;
    },
    async quitarMiembro(obraId,email){
      const e=emailNormalizado(email);
      if(e===miEmail())throw new Error("El dueño no puede quitarse de su propia obra.");
      await obraRef(obraId).update({miembros:firebase.firestore.FieldValue.arrayRemove(e)});
    },
    listarObras,
    async seleccionarObra(id){
      const p=await cargarObra(id);
      if(!p)return null;
      currentObraId=id;
      localStorage.setItem(currentKey(),id);
      suscribir(id);
      return p;
    },
    guardarProyectoCompleto,
    async actualizarMeta(obraId,campos){
      await obraRef(obraId).set(campos,{merge:true});
      localStorage.setItem(currentKey(),obraId);
    },
    async guardarConfiguracion(obraId,item){
      await configRef(obraId).update(new firebase.firestore.FieldPath("config",item.field,"value"),item.value);
    },
    async guardarPaquete(obraId,item){
      await configRef(obraId).update(new firebase.firestore.FieldPath("packages",item.name,"weight"),item.weight);
    },
    async guardarCoeficiente(obraId,item){
      const order=project.coefficients.findIndex(x=>x.name===item.name);
      await configRef(obraId).update(new firebase.firestore.FieldPath("coefficients",item.name),{...item,order});
    },
    async guardarCalculadoras(obraId,value){await configRef(obraId).update({calculators:value});},
    async guardarSettings(obraId,value){await configRef(obraId).update({settings:value});},
    async actualizarTarea(obraId,item,campos){await obraRef(obraId).collection("tareas").doc(item.id).update(campos||item);},
    async actualizarTareas(obraId,cambios,settings){
      const lotes=[];
      // La marca va en el primer lote: se guarda junto con las tareas o no se guarda.
      if(settings){
        const batch=db.batch();
        batch.update(configRef(obraId),{settings});
        cambios.slice(0,400).forEach(({item,campos})=>batch.update(obraRef(obraId).collection("tareas").doc(item.id),campos));
        lotes.push(batch.commit());
        cambios=cambios.slice(400);
      }
      for(let i=0;i<cambios.length;i+=400){
        const batch=db.batch();
        cambios.slice(i,i+400).forEach(({item,campos})=>batch.update(obraRef(obraId).collection("tareas").doc(item.id),campos));
        lotes.push(batch.commit());
      }
      await Promise.all(lotes);
    },
    async crearCompras(obraId,lista,settings){
      const batch=db.batch();
      lista.forEach(item=>{const d={...item};delete d.id;batch.set(obraRef(obraId).collection("compras").doc(item.id),d);});
      batch.update(configRef(obraId),{settings});
      await batch.commit();
    },
    async crearTarea(obraId,item){const d={...item};delete d.id;await obraRef(obraId).collection("tareas").doc(item.id).set(d);},
    async eliminarTarea(obraId,id){await obraRef(obraId).collection("tareas").doc(id).delete();},
    async actualizarCompra(obraId,item,campos){await obraRef(obraId).collection("compras").doc(item.id).update(campos||item);},
    async crearCompra(obraId,item){const d={...item};delete d.id;await obraRef(obraId).collection("compras").doc(item.id).set(d);},
    async agregarComentario(obraId,item){const d={...item,creadoPor:user.uid};delete d.id;await obraRef(obraId).collection("comentarios").doc(item.id).set(d);},
    async flush(){}
  };
})();
