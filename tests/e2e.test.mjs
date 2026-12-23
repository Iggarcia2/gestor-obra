// Prueba de punta a punta: la app real en Chromium contra los emuladores de
// Firebase Auth y Firestore (con firestore.rules cargadas).
// Ejecutar desde tests/: npm test
// Requiere Playwright con Chromium (npm i -g playwright && npx playwright install chromium).
import {test, before, after} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {extname, join, normalize} from "node:path";
import {fileURLToPath} from "node:url";
import {initializeTestEnvironment} from "@firebase/rules-unit-testing";
import {doc, getDoc, getDocs, collection, setDoc, deleteDoc} from "firebase/firestore";

const require = createRequire(import.meta.url);
let chromium;
try { ({chromium} = require("playwright")); } catch { /* se saltea abajo */ }

const PROJECT = "demo-gestor-obra";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SDK = fileURLToPath(new URL("./node_modules/firebase/", import.meta.url));
const [FS_HOST, FS_PORT] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080").split(":");
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099"}`;
const TIPOS = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json"};

const CONFIG_TEST = `window.GESTOR_FIREBASE={enabled:true,metodosLogin:["google","email"],
  emuladores:{host:"127.0.0.1",authPort:${new URL(AUTH).port},firestorePort:${FS_PORT}},
  config:{apiKey:"demo-key",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"1:1:web:1"}};`;

let server, baseUrl, browser, env;
const ANA = {email: "ana.e2e@ejemplo.com", pass: "clave-segura-1"};
const BETO = {email: "beto.e2e@ejemplo.com", pass: "clave-segura-2"};

async function authApi(path, body, admin = false) {
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/${path}?key=demo-key`, {
    method: "POST",
    headers: {"content-type": "application/json", ...(admin ? {authorization: "Bearer owner"} : {})},
    body: JSON.stringify(body)
  });
  const json = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(json));
  return json;
}

async function nuevaPagina() {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on("pageerror", e => console.log("[pageerror]", e.message));
  page.on("console", m => { if (m.type() === "error" || m.type() === "warning") { console.log("[console]", m.text().slice(0, 400)); } });
  page.on("dialog", d => d.accept());
  // El CDN de Firebase se sirve desde node_modules (misma versión que index.html).
  await page.route("https://www.gstatic.com/firebasejs/**", async route => {
    const file = new URL(route.request().url()).pathname.split("/").pop();
    route.fulfill({body: await readFile(join(SDK, file)), contentType: "text/javascript"});
  });
  await page.route("**/js/io/firebase-config.js", r => r.fulfill({body: CONFIG_TEST, contentType: "text/javascript"}));
  await page.goto(baseUrl);
  return page;
}

// La app terminó de arrancar: sincronizada y con el selector de obras cargado.
async function esperarSincronizado(page) {
  await page.waitForFunction(() => /Sincronizado/.test(document.querySelector("#saveState")?.textContent || "")
    && project?.project?.id && document.querySelector("#projectSelect").value === project.project.id, null, {timeout: 30000});
}

async function admin(fn) {
  let out;
  await env.withSecurityRulesDisabled(async ctx => { out = await fn(ctx.firestore()); });
  return out;
}

before(async () => {
  if (!chromium) return;
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
    const file = path.endsWith("/") ? path + "index.html" : path;
    try {
      const body = await readFile(join(ROOT, file));
      res.writeHead(200, {"content-type": TIPOS[extname(file)] || "application/octet-stream"}).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
  env = await initializeTestEnvironment({projectId: PROJECT, firestore: {host: FS_HOST, port: Number(FS_PORT)}});
  await env.clearFirestore();
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, {method: "DELETE"});
});

after(async () => {
  await browser?.close();
  server?.close();
  await env?.cleanup();
});

test("flujo completo: registro, seed, edición, compartir y tiempo real", {skip: !chromium && "Playwright no disponible"}, async () => {
  // 1) Ana abre la app: ve el login, crea cuenta y queda pendiente de verificar.
  const a = await nuevaPagina();
  await a.waitForSelector("#loginOverlay #loginGoogle");
  if (process.env.CAPTURAS) await a.screenshot({path: `${process.env.CAPTURAS}/login.png`});
  await a.fill("#loginEmail", ANA.email);
  await a.fill("#loginPass", ANA.pass);
  await a.click("#loginRegistrar");
  await a.waitForSelector("#loginVerificado");

  // Sin verificar, "Ya verifiqué" no deja pasar.
  await a.click("#loginVerificado");
  await a.waitForFunction(() => /Todavía no figura/.test(document.querySelector("#loginMsg").textContent));

  // Se abre el enlace del correo de verificación (el emulador lo expone).
  const codes = await (await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const link = codes.oobCodes.find(c => c.email === ANA.email && c.requestType === "VERIFY_EMAIL").oobLink;
  await fetch(link);
  await a.click("#loginVerificado");
  await a.waitForSelector("#loginOverlay", {state: "detached"});
  await esperarSincronizado(a);
  assert.equal(await a.textContent("#sessionUser"), ANA.email);

  // 2) Se creó su primera obra desde la plantilla, con Ana como dueña.
  const anaUid = await a.evaluate(() => Repositorio.usuario().uid);
  const obraA = await a.evaluate(() => project.project.id);
  const metaA = await admin(f => getDoc(doc(f, "obras", obraA)).then(s => s.data()));
  assert.equal(metaA.ownerUid, anaUid);
  assert.deepEqual(metaA.miembros, [ANA.email]);
  const nTareas = await admin(f => getDocs(collection(f, "obras", obraA, "tareas")).then(s => s.size));
  assert.equal(nTareas, 232);
  assert.ok(await admin(f => getDoc(doc(f, "obras", obraA, "config", "general")).then(s => s.exists())));

  // 3) Edición de una tarea y un comentario desde la capa Repositorio.
  const tareaId = await a.evaluate(() => project.tasks[0].id);
  await a.evaluate(id => Repositorio.actualizarTarea(id, {status: "En curso"}), tareaId);
  const tA = await admin(f => getDoc(doc(f, "obras", obraA, "tareas", tareaId)).then(s => s.data()));
  assert.equal(tA.status, "En curso");
  // Los montos de tareas y compras quedan en la nube.
  const compraId = await a.evaluate(() => project.purchases[0].id);
  await a.evaluate(([t, c]) => Promise.all([Repositorio.actualizarTarea(t, {monto: 250000}), Repositorio.actualizarCompra(c, {monto: 85000})]), [tareaId, compraId]);
  assert.equal(await admin(f => getDoc(doc(f, "obras", obraA, "tareas", tareaId)).then(s => s.data().monto)), 250000);
  assert.equal(await admin(f => getDoc(doc(f, "obras", obraA, "compras", compraId)).then(s => s.data().monto)), 85000);
  const comId = await a.evaluate(async id => {
    const c = {id: uid(), date: nowISO(), author: "Ana", taskId: id, text: "Arrancamos"};
    await Repositorio.agregarComentario(c);
    return c.id;
  }, tareaId);
  const com = await admin(f => getDoc(doc(f, "obras", obraA, "comentarios", comId)).then(s => s.data()));
  assert.equal(com.creadoPor, anaUid);
  assert.equal(com.text, "Arrancamos");

  // 4) Beto (cuenta ya verificada) entra con correo y contraseña: no ve la obra de Ana.
  const signUp = await authApi("accounts:signUp", {email: BETO.email, password: BETO.pass, returnSecureToken: true});
  await authApi(`projects/${PROJECT}/accounts:update`, {localId: signUp.localId, emailVerified: true}, true);
  const b = await nuevaPagina();
  await b.waitForSelector("#loginEmail");
  await b.fill("#loginEmail", BETO.email);
  await b.fill("#loginPass", "incorrecta");
  await b.click("#loginEntrar");
  await b.waitForFunction(() => /incorrectos/.test(document.querySelector("#loginMsg").textContent));
  await b.fill("#loginPass", BETO.pass);
  await b.click("#loginEntrar");
  await esperarSincronizado(b);
  const obraB = await b.evaluate(() => project.project.id);
  assert.notEqual(obraB, obraA);
  assert.deepEqual(await b.$$eval("#projectSelect option", o => o.map(x => x.value)), [obraB]);
  const err = await b.evaluate(id => firebase.firestore().doc(`obras/${id}`).get().then(() => "ok", e => e.code), obraA);
  assert.equal(err, "permission-denied");
  const err2 = await b.evaluate(id => firebase.firestore().doc(`obras/${id}/tareas/x`).set({a: 1}).then(() => "ok", e => e.code), obraA);
  assert.equal(err2, "permission-denied");

  // 5) Ana comparte la obra con Beto desde Ayuda > Compartir obra.
  await a.click('.nav button[data-page="help"]');
  await a.fill("#shareEmail", BETO.email.toUpperCase());
  await a.click("#shareForm button[type=submit]");
  await a.waitForFunction(e => document.querySelector("#shareCard").textContent.includes(e), BETO.email);
  if (process.env.CAPTURAS) await (await a.$("#shareCard")).screenshot({path: `${process.env.CAPTURAS}/compartir.png`});
  // La lista se ve en pantalla antes de que el servidor confirme: se espera a la confirmación.
  let miembros = [];
  for (let i = 0; i < 50 && miembros.length < 2; i++) {
    miembros = await admin(f => getDoc(doc(f, "obras", obraA)).then(s => s.data().miembros));
    if (miembros.length < 2) await new Promise(r => setTimeout(r, 200));
  }
  assert.deepEqual(miembros, [ANA.email, BETO.email]);

  // 6) Beto recarga, ve las dos obras, abre la de Ana y recibe cambios en tiempo real.
  await b.reload();
  await esperarSincronizado(b);
  await b.waitForFunction(() => document.querySelectorAll("#projectSelect option").length === 2);
  await b.selectOption("#projectSelect", obraA);
  await b.waitForFunction(id => project.project.id === id && project.tasks.length === 232, obraA);
  await a.evaluate(id => Repositorio.actualizarTarea(id, {status: "Terminada ✅"}), tareaId);
  await b.waitForFunction(id => project.tasks.find(t => t.id === id)?.status === "Terminada ✅", tareaId, {timeout: 15000});

  // Beto edita y Ana lo ve; Beto no puede administrar miembros.
  await b.evaluate(id => Repositorio.actualizarTarea(id, {status: "Bloqueada 🔴"}), tareaId);
  await a.waitForFunction(id => project.tasks.find(t => t.id === id)?.status === "Bloqueada 🔴", tareaId, {timeout: 15000});
  await b.click('.nav button[data-page="help"]');
  assert.equal(await b.$("#shareForm"), null);
  const err3 = await b.evaluate(() => Repositorio.agregarMiembro("intruso@ejemplo.com").then(() => "ok", e => e.code || e.message));
  assert.equal(err3, "permission-denied");

  // 7) Beto inserta entre dos tareas: Ana la ve en el mismo lugar y persiste al recargar.
  await b.evaluate(() => { openNewTask(project.tasks[4].id, "despues"); document.querySelector("#taskForm [name=name]").value = "Intermedia"; crearTareaNueva(); });
  await a.waitForFunction(() => project.tasks[5]?.name === "Intermedia", null, {timeout: 15000});
  await a.reload();
  await esperarSincronizado(a);
  assert.equal(await a.evaluate(() => project.tasks[5].name), "Intermedia");

  // 8) Sin conexión, guardar cierra la ficha al instante y se envía al volver la señal.
  await a.context().setOffline(true);
  await a.evaluate(id => { openTask(id); document.querySelector("#taskForm [name=currentComment]").value = "Sin señal"; }, tareaId);
  await a.click("#modalActions .primary");
  await a.waitForFunction(() => !document.querySelector("#modalBackdrop").classList.contains("open"), null, {timeout: 1000});
  assert.match(await a.textContent("#saveState"), /Sin conexión/);
  await a.context().setOffline(false);
  await b.waitForFunction(id => project.tasks.find(t => t.id === id)?.currentComment === "Sin señal", tareaId, {timeout: 40000});
  await a.waitForFunction(() => /Sincronizado/.test(document.querySelector("#saveState").textContent), null, {timeout: 15000});

  // 9) Las reglas básicas se guardan juntas.
  await a.evaluate(() => applyBasicRules());
  await a.waitForFunction(() => !dirty, null, {timeout: 15000});

  // Una obra guardada antes del cambio pasa a «Ambos» en la nube, con las mismas reglas.
  assert.equal(await admin(f => getDoc(doc(f, "obras", obraA, "config", "general")).then(s => s.data().settings.tareasEnAmbos)), true);
  await admin(async f => {
    await setDoc(doc(f, "obras", obraA, "config", "general"), {settings: {purchaseLookAheadWeeks: 6}}, {mergeFields: ["settings"]});
    await setDoc(doc(f, "obras", obraA, "tareas", tareaId), {owner: "Vos"}, {merge: true});
    // Como antes de completar la lista: 27 compras, una ya pedida.
    for (let n = 28; n <= 70; n++) await deleteDoc(doc(f, "obras", obraA, "compras", `C-0${n}`));
    await setDoc(doc(f, "obras", obraA, "compras", "C-001"), {status: "Pedido"}, {merge: true});
  });
  await a.reload();
  await esperarSincronizado(a);
  let duenos, marca;
  for (let i = 0; i < 50 && !(marca && duenos?.join() === "Ambos"); i++) {
    duenos = await admin(f => getDocs(collection(f, "obras", obraA, "tareas")).then(s => [...new Set(s.docs.map(d => d.data().owner))]));
    marca = await admin(f => getDoc(doc(f, "obras", obraA, "config", "general")).then(s => s.data().settings.tareasEnAmbos));
    if (!(marca && duenos.join() === "Ambos")) await new Promise(r => setTimeout(r, 200));
  }
  assert.deepEqual(duenos, ["Ambos"]);
  assert.equal(marca, true);
  const compras = () => admin(f => getDocs(collection(f, "obras", obraA, "compras")).then(s => s.docs.map(d => ({id: d.id, ...d.data()}))));
  let lista = [];
  for (let i = 0; i < 50 && lista.length < 70; i++) { lista = await compras(); if (lista.length < 70) await new Promise(r => setTimeout(r, 200)); }
  assert.equal(lista.length, 70);
  assert.equal(lista.find(c => c.id === "C-001").status, "Pedido");
  assert.ok(lista.every(c => !c.neededDate));

  // «Nueva obra» se guarda en la nube, y lo que se cambia después queda solo en ella.
  await a.evaluate(() => createNewProject());
  await a.waitForFunction(id => project.project.id !== id, obraA);
  await esperarSincronizado(a);
  const obraNueva = await a.evaluate(() => project.project.id);
  await a.evaluate(id => updateTaskOwnerQuick(id, "Igna"), tareaId);
  await a.waitForFunction(() => !dirty, null, {timeout: 15000});
  const leer = (obra) => admin(f => getDoc(doc(f, "obras", obra, "tareas", tareaId)).then(s => s.data().owner));
  assert.equal(await leer(obraNueva), "Igna");
  assert.equal(await leer(obraA), "Ambos");
  assert.equal(await a.$eval("#projectSelect", e => e.value), obraNueva);

  // El selector de arriba es de cada equipo: no viaja a la obra compartida.
  await a.selectOption("#activeUser", "Igna");
  await a.waitForFunction(() => !dirty, null, {timeout: 15000});
  const activo = await admin(f => getDoc(doc(f, "obras", obraNueva)).then(s => s.data().activeUser));
  assert.notEqual(activo, "Igna");

  // 10) Cerrar sesión vuelve al login.
  await a.click("#logoutBtn");
  await a.waitForSelector("#loginOverlay #loginEmail", {timeout: 15000});
  assert.ok(await a.$eval("#sessionUser", el => el.classList.contains("hidden")));
});

test("con Firebase desactivado la app sigue en modo local, sin login", {skip: !chromium && "Playwright no disponible"}, async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", e => errores.push(e.message));
  await page.route("https://www.gstatic.com/firebasejs/**", r => r.abort());
  await page.route("**/js/io/firebase-config.js", r => r.fulfill({body: "window.GESTOR_FIREBASE={enabled:false};", contentType: "text/javascript"}));
  await page.goto(baseUrl);
  await page.waitForFunction(() => /Guardado local/.test(document.querySelector("#saveState")?.textContent || ""), null, {timeout: 15000});
  assert.equal(await page.$("#loginOverlay"), null);
  assert.ok(await page.$eval("#logoutBtn", el => el.classList.contains("hidden")));
  assert.equal(await page.evaluate(() => Repositorio.modo()), "local");
  assert.equal(await page.evaluate(() => project.tasks.length), 232);
  assert.deepEqual(errores, []);
  await ctx.close();
});
