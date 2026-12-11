// Tests de firestore.rules contra el emulador de Firestore.
// Ejecutar desde tests/: npm run test:reglas  (o npm test para todo)
import {test, before, after, beforeEach} from "node:test";
import {readFileSync} from "node:fs";
import {
  initializeTestEnvironment, assertSucceeds, assertFails
} from "@firebase/rules-unit-testing";
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where,
  writeBatch, arrayUnion, arrayRemove
} from "firebase/firestore";

let env;
const OBRA = "obra-1";
const ana = {uid: "ana", email: "ana@ejemplo.com"};
const beto = {uid: "beto", email: "beto@ejemplo.com"};
const intruso = {uid: "intruso", email: "intruso@ejemplo.com"};

function db(u, extra = {}) {
  if (!u) return env.unauthenticatedContext().firestore();
  return env.authenticatedContext(u.uid, {email: u.email, email_verified: true, ...extra}).firestore();
}

before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080").split(":");
  env = await initializeTestEnvironment({
    projectId: "demo-gestor-obra",
    firestore: {rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host, port: Number(port)}
  });
});
after(async () => { await env?.cleanup(); });

// Obra de Ana con Beto como miembro y datos de ejemplo.
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const f = ctx.firestore();
    await setDoc(doc(f, "obras", OBRA), {name: "Casa", ownerUid: ana.uid, miembros: [ana.email, beto.email]});
    await setDoc(doc(f, "obras", OBRA, "config", "general"), {settings: {purchaseLookAheadWeeks: 6}});
    await setDoc(doc(f, "obras", OBRA, "tareas", "T1"), {status: "Pendiente"});
    await setDoc(doc(f, "obras", OBRA, "compras", "C1"), {status: "A definir"});
    await setDoc(doc(f, "obras", OBRA, "comentarios", "K1"), {text: "hola", creadoPor: ana.uid});
    await setDoc(doc(f, "otra", "x"), {a: 1});
  });
});

// ---------- Autenticación ----------
test("sin sesión no se lee ni escribe nada", async () => {
  const f = db(null);
  await assertFails(getDoc(doc(f, "obras", OBRA)));
  await assertFails(getDoc(doc(f, "obras", OBRA, "tareas", "T1")));
  await assertFails(setDoc(doc(f, "obras", "nueva"), {ownerUid: "x", miembros: ["x@y.z"]}));
  await assertFails(getDocs(collection(f, "obras")));
});

test("correo sin verificar no tiene acceso aunque esté en miembros", async () => {
  const f = db(beto, {email_verified: false});
  await assertFails(getDoc(doc(f, "obras", OBRA)));
  await assertFails(getDoc(doc(f, "obras", OBRA, "tareas", "T1")));
  await assertFails(setDoc(doc(f, "obras", "nueva"), {ownerUid: beto.uid, miembros: [beto.email]}));
});

test("colecciones fuera de obras/ están cerradas", async () => {
  await assertFails(getDoc(doc(db(ana), "otra", "x")));
  await assertFails(setDoc(doc(db(ana), "usuarios", "ana"), {a: 1}));
});

// ---------- Lectura ----------
test("miembros leen la obra y sus subcolecciones", async () => {
  for (const u of [ana, beto]) {
    const f = db(u);
    await assertSucceeds(getDoc(doc(f, "obras", OBRA)));
    await assertSucceeds(getDoc(doc(f, "obras", OBRA, "config", "general")));
    await assertSucceeds(getDocs(collection(f, "obras", OBRA, "tareas")));
    await assertSucceeds(getDocs(collection(f, "obras", OBRA, "compras")));
    await assertSucceeds(getDocs(collection(f, "obras", OBRA, "comentarios")));
  }
});

test("un usuario ajeno no lee la obra ni sus subcolecciones", async () => {
  const f = db(intruso);
  await assertFails(getDoc(doc(f, "obras", OBRA)));
  await assertFails(getDoc(doc(f, "obras", OBRA, "config", "general")));
  await assertFails(getDocs(collection(f, "obras", OBRA, "tareas")));
  await assertFails(getDocs(collection(f, "obras", OBRA, "comentarios")));
});

test("listar obras solo funciona filtrando por el propio correo", async () => {
  const f = db(beto);
  const r = await assertSucceeds(getDocs(query(collection(f, "obras"), where("miembros", "array-contains", beto.email))));
  if (r.size !== 1) throw new Error("debería ver 1 obra");
  await assertFails(getDocs(collection(f, "obras")));
  await assertFails(getDocs(query(collection(f, "obras"), where("miembros", "array-contains", ana.email))));
  const vacio = await assertSucceeds(getDocs(query(collection(db(intruso), "obras"), where("miembros", "array-contains", intruso.email))));
  if (vacio.size !== 0) throw new Error("el intruso no debería ver obras");
});

test("se puede consultar si un id de obra está libre", async () => {
  const s = await assertSucceeds(getDoc(doc(db(intruso), "obras", "no-existe")));
  if (s.exists()) throw new Error("no debería existir");
});

// ---------- Creación ----------
test("crear obra propia con WriteBatch (seed) funciona", async () => {
  const f = db(intruso);
  const b = writeBatch(f);
  b.set(doc(f, "obras", "obra-2"), {name: "Nueva", ownerUid: intruso.uid, miembros: [intruso.email]});
  b.set(doc(f, "obras", "obra-2", "config", "general"), {settings: {}});
  b.set(doc(f, "obras", "obra-2", "tareas", "T1"), {status: "Pendiente"});
  b.set(doc(f, "obras", "obra-2", "compras", "C1"), {status: "A definir"});
  b.set(doc(f, "obras", "obra-2", "comentarios", "K1"), {text: "x", creadoPor: intruso.uid});
  await assertSucceeds(b.commit());
});

test("no se puede crear una obra a nombre de otro ni sin incluirse", async () => {
  const f = db(intruso);
  await assertFails(setDoc(doc(f, "obras", "o3"), {ownerUid: ana.uid, miembros: [intruso.email]}));
  await assertFails(setDoc(doc(f, "obras", "o3"), {ownerUid: intruso.uid, miembros: [ana.email]}));
  await assertFails(setDoc(doc(f, "obras", "o3"), {ownerUid: intruso.uid}));
  await assertFails(setDoc(doc(f, "obras", "o3"), {ownerUid: intruso.uid, miembros: intruso.email}));
});

test("no se crean subdocumentos en una obra inexistente o ajena", async () => {
  const f = db(intruso);
  await assertFails(setDoc(doc(f, "obras", "fantasma", "tareas", "T1"), {status: "x"}));
  await assertFails(setDoc(doc(f, "obras", OBRA, "tareas", "T9"), {status: "x"}));
  await assertFails(setDoc(doc(f, "obras", OBRA, "config", "general"), {settings: {}}));
});

test("un intruso no puede sobrescribir una obra existente con un set", async () => {
  await assertFails(setDoc(doc(db(intruso), "obras", OBRA), {ownerUid: intruso.uid, miembros: [intruso.email]}));
});

// ---------- Edición por miembros ----------
test("un miembro edita meta, config, tareas y compras", async () => {
  const f = db(beto);
  await assertSucceeds(setDoc(doc(f, "obras", OBRA), {updatedAt: "2026-12-11"}, {merge: true}));
  await assertSucceeds(updateDoc(doc(f, "obras", OBRA, "config", "general"), {settings: {purchaseLookAheadWeeks: 4}}));
  await assertSucceeds(updateDoc(doc(f, "obras", OBRA, "tareas", "T1"), {status: "En curso"}));
  await assertSucceeds(setDoc(doc(f, "obras", OBRA, "tareas", "M-1"), {status: "Pendiente"}));
  await assertSucceeds(deleteDoc(doc(f, "obras", OBRA, "tareas", "M-1")));
  await assertSucceeds(updateDoc(doc(f, "obras", OBRA, "compras", "C1"), {status: "Pedido"}));
  await assertSucceeds(setDoc(doc(f, "obras", OBRA, "compras", "C2"), {status: "A definir"}));
});

test("config solo admite el documento general", async () => {
  await assertFails(setDoc(doc(db(ana), "obras", OBRA, "config", "otro"), {a: 1}));
});

test("compras no se borran y la obra no se borra", async () => {
  await assertFails(deleteDoc(doc(db(ana), "obras", OBRA, "compras", "C1")));
  await assertFails(deleteDoc(doc(db(ana), "obras", OBRA)));
  await assertFails(deleteDoc(doc(db(ana), "obras", OBRA, "config", "general")));
});

// ---------- Comentarios ----------
test("comentarios: se agregan firmados por el autor y no se editan ni borran", async () => {
  const f = db(beto);
  await assertSucceeds(setDoc(doc(f, "obras", OBRA, "comentarios", "K2"), {text: "ok", creadoPor: beto.uid}));
  await assertFails(setDoc(doc(f, "obras", OBRA, "comentarios", "K3"), {text: "falso", creadoPor: ana.uid}));
  await assertFails(setDoc(doc(f, "obras", OBRA, "comentarios", "K4"), {text: "sin firma"}));
  await assertFails(setDoc(doc(f, "obras", OBRA, "comentarios", "K5"), {text: 123, creadoPor: beto.uid}));
  await assertFails(updateDoc(doc(f, "obras", OBRA, "comentarios", "K1"), {text: "editado"}));
  await assertFails(deleteDoc(doc(f, "obras", OBRA, "comentarios", "K1")));
  await assertFails(setDoc(doc(db(ana), "obras", OBRA, "comentarios", "K1"), {text: "pisado", creadoPor: ana.uid}));
});

// ---------- Membresía ----------
test("solo el dueño agrega y quita miembros", async () => {
  await assertSucceeds(updateDoc(doc(db(ana), "obras", OBRA), {miembros: arrayUnion("carla@ejemplo.com")}));
  await assertSucceeds(updateDoc(doc(db(ana), "obras", OBRA), {miembros: arrayRemove("carla@ejemplo.com")}));
  await assertFails(updateDoc(doc(db(beto), "obras", OBRA), {miembros: arrayUnion(intruso.email)}));
  await assertFails(updateDoc(doc(db(beto), "obras", OBRA), {miembros: arrayRemove(ana.email)}));
  await assertFails(updateDoc(doc(db(intruso), "obras", OBRA), {miembros: arrayUnion(intruso.email)}));
});

test("el dueño no puede quitarse a sí mismo ni nadie puede cambiar ownerUid", async () => {
  await assertFails(updateDoc(doc(db(ana), "obras", OBRA), {miembros: arrayRemove(ana.email)}));
  await assertFails(updateDoc(doc(db(ana), "obras", OBRA), {ownerUid: beto.uid}));
  await assertFails(updateDoc(doc(db(beto), "obras", OBRA), {ownerUid: beto.uid}));
});

test("un miembro quitado pierde el acceso", async () => {
  await assertSucceeds(updateDoc(doc(db(ana), "obras", OBRA), {miembros: arrayRemove(beto.email)}));
  await assertFails(getDoc(doc(db(beto), "obras", OBRA)));
  await assertFails(updateDoc(doc(db(beto), "obras", OBRA, "tareas", "T1"), {status: "x"}));
});

test("un intruso no se cuela agregándose a la obra en un batch con una tarea", async () => {
  const f = db(intruso);
  const b = writeBatch(f);
  b.update(doc(f, "obras", OBRA), {miembros: arrayUnion(intruso.email)});
  b.set(doc(f, "obras", OBRA, "tareas", "T1"), {status: "hackeada"});
  await assertFails(b.commit());
});
