// Pruebas de la interfaz en modo local (sin Firebase ni emuladores).
// Ejecutar desde tests/: npm run test:local. Requiere Playwright con Chromium.
import {test, before, after} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {extname, join, normalize} from "node:path";
import {fileURLToPath} from "node:url";

const require = createRequire(import.meta.url);
let chromium;
try { ({chromium} = require("playwright")); } catch { /* se saltea */ }
const skip = !chromium && "Playwright no disponible";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TIPOS = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json"};
let server, baseUrl, browser;

before(async () => {
  if (!chromium) return;
  server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url, "http://x").pathname);
    const file = path.endsWith("/") ? path + "index.html" : path;
    try { res.writeHead(200, {"content-type": TIPOS[extname(file)] || "application/octet-stream"}).end(await readFile(join(ROOT, file))); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function abrir(t, {firebase = false, ...opciones} = {}) {
  const ctx = await browser.newContext({viewport: {width: 1366, height: 900}, ...opciones});
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", e => errores.push(e.message));
  page.on("dialog", d => d.accept());
  await page.route("https://www.gstatic.com/**", r => r.abort());
  if (!firebase) await page.route("**/js/io/firebase-config.js", r => r.fulfill({body: "window.GESTOR_FIREBASE={enabled:false};", contentType: "text/javascript"}));
  await page.goto(baseUrl);
  if (!firebase) await listo(page);
  t.after(async () => { await ctx.close(); assert.deepEqual(errores, []); });
  return page;
}
const listo = page => page.waitForFunction(() => /Guardado local/.test(document.querySelector("#saveState").textContent));
const irA = (page, p) => page.click(`.nav button[data-page="${p}"]`);
const codigos = page => page.$$eval("#taskList tr[data-id] td:nth-child(2)", e => e.map(x => x.textContent));
const nombres = page => page.$$eval("#taskList tr[data-id] td:nth-child(4)", e => e.map(x => x.textContent));
const fila = cod => `#taskList tr[data-id="${cod}"]`;

test("si Firebase está activado pero no carga, avisa y no abre datos locales", {skip}, async t => {
  const page = await abrir(t, {firebase: true});
  await page.waitForSelector("#sinConexion");
  assert.equal(await page.evaluate(() => project), null);
  assert.equal(await page.evaluate(() => localStorage.length), 0);
});

test("el buscador conserva el texto y el foco", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  await page.click("#taskSearch");
  await page.keyboard.type("losa");
  assert.equal(await page.inputValue("#taskSearch"), "losa");
  assert.equal(await page.evaluate(() => document.activeElement.id), "taskSearch");
  const filas = await page.$$eval("#taskList tr[data-id]", e => e.map(x => x.textContent.toLowerCase()));
  assert.ok(filas.length > 0 && filas.length < 25);
});

test("el dashboard sirve sin fechas y lleva al detalle", {skip}, async t => {
  const page = await abrir(t);
  assert.match(await page.textContent("#page-dashboard"), /214 de 214 tareas sin terminar no tienen fecha/);
  assert.match(await page.textContent("#page-dashboard"), /Lo que sigue.*T-001/s);
  await page.evaluate(() => {
    const [a, b, c, d] = project.tasks;
    Repositorio.actualizarTareas([
      {id: a.id, campos: {status: "Terminada ✅"}}, {id: b.id, campos: {status: "En curso"}},
      {id: c.id, campos: {targetDate: addDays(todayISO(), -3)}}, {id: d.id, campos: {targetDate: addDays(todayISO(), 7)}}]);
    renderAll();
  });
  const kpis = await page.$$eval(".kpi .num", e => e.map(x => x.textContent));
  assert.deepEqual(kpis, ["1", "1", "1", "0", "0", "0"]);
  assert.equal(await page.textContent(".progress-title strong"), "0,3%");
  await page.click(".kpi:first-child");
  assert.deepEqual(await codigos(page), ["T-003"]);
  await page.click(".vista-chip");
  assert.equal((await codigos(page)).length, 25);
});

test("insertar entre dos tareas queda en su lugar al recargar", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  await page.click(`${fila("T-003")} .insertar`);
  assert.equal(await page.evaluate(() => project.tasks.length), 232);
  await page.fill("#taskForm [name=name]", "Intermedia");
  await page.click("#modalActions .primary");
  const ver = async () => (await nombres(page)).slice(2, 5);
  const esperado = await ver();
  assert.equal(esperado[1], "Intermedia");
  assert.equal(await page.evaluate(() => project.tasks[3].package === project.tasks[2].package && project.tasks[3].zone === project.tasks[2].zone), true);
  await page.click("#taskList th .insertar");
  await page.fill("#taskForm [name=name]", "Primera");
  await page.click("#modalActions .primary");
  await page.reload(); await listo(page); await irA(page, "tasks");
  const n = await nombres(page);
  assert.equal(n[0], "Primera");
  assert.deepEqual(n.slice(3, 6), esperado);
});

test("cancelar una tarea nueva no deja restos", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  await page.click(`${fila("T-003")} .insertar`);
  await page.click("#modalActions .btn:not(.primary)");
  assert.equal(await page.evaluate(() => project.tasks.length), 232);
});

test("subir, bajar, mover a otro paquete y arrastrar", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  await page.click(`${fila("T-002")} [title=Subir]`);
  assert.deepEqual((await codigos(page)).slice(0, 3), ["T-002", "T-001", "T-003"]);
  await page.click(`${fila("T-002")} [title=Bajar]`);
  assert.deepEqual((await codigos(page)).slice(0, 3), ["T-001", "T-002", "T-003"]);

  await page.dragAndDrop(`${fila("T-001")} .agarre`, `${fila("T-004")} td:nth-child(4)`, {targetPosition: {x: 10, y: 45}});
  assert.deepEqual((await codigos(page)).slice(0, 4), ["T-002", "T-003", "T-004", "T-001"]);

  await page.click(`${fila("T-005")} [title="Mover a…"]`);
  await page.selectOption("#moverPaquete", "03 Fundaciones");
  await page.selectOption("#moverDespues", "");
  await page.click("#modalActions .primary");
  await page.reload(); await listo(page);
  const r = await page.evaluate(() => {
    const i = project.tasks.findIndex(t => t.id === "T-005");
    return {paquete: project.tasks[i].package, antes: project.tasks[i - 1].package, primera: project.tasks.findIndex(t => t.package === "03 Fundaciones") === i,
      inicio: project.tasks.slice(0, 4).map(t => t.id)};
  });
  assert.deepEqual(r, {paquete: "03 Fundaciones", antes: "02 Replanteo y movimiento de suelos", primera: true, inicio: ["T-002", "T-003", "T-004", "T-001"]});
});

test("con un filtro activo, subir pasa por encima de la vecina visible", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  await page.selectOption('[data-filtro="owner"]', "Ambos");
  const antes = await codigos(page);
  await page.click(`${fila(antes[1])} [title=Subir]`);
  assert.deepEqual((await codigos(page)).slice(0, 2), [antes[1], antes[0]]);
});

test("insertar muchas veces en el mismo hueco no rompe el orden", {skip}, async t => {
  const page = await abrir(t);
  const ok = await page.evaluate(() => {
    for (let n = 0; n < 120; n++) {
      const x = {...project.tasks[0], id: "x" + n, displayId: "M-" + n, orden: undefined};
      const i = project.tasks.findIndex(t => t.id === "T-001") + 1;
      Object.assign(x, camposEnIndice(project.tasks, i));
      Repositorio.crearTarea(x);
      if (project.tasks[i].id !== x.id) return `falló en ${n}`;
    }
    return project.tasks.filter(t => /^T-/.test(t.id)).every((t, i, a) => !i || a[i - 1].id < t.id);
  });
  assert.equal(ok, true);
});

test("la leyenda de colores está a la vista y los campos se leen en modo oscuro", {skip}, async t => {
  const page = await abrir(t, {colorScheme: "dark"});
  assert.equal(await page.$("#legendBtn"), null);
  assert.ok(await page.isVisible(".sidebar .legend"));
  await irA(page, "calculators");
  const [fondo, texto] = await page.$eval("#page-calculators input", e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
  assert.equal(fondo, "rgb(255, 255, 255)");
  assert.equal(texto, "rgb(31, 41, 51)");
});

test("los coeficientes muestran la referencia y el valor propio manda", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "calculators");
  const ladrillos = '[aria-label="Valor de Ladrillos por m² de muro"]';
  assert.equal(await page.inputValue(ladrillos), "15");
  assert.equal(await page.evaluate(() => project.coefficients[0].value), null);
  await page.fill(ladrillos, "16");
  await page.press(ladrillos, "Tab");
  await page.reload(); await listo(page); await irA(page, "calculators");
  assert.equal(await page.inputValue(ladrillos), "16");
  assert.match(await page.textContent("#page-calculators"), /referencia: 15/);
});

test("el Gantt ordena por lógica de obra y usa fechas solo si las hay", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "gantt");
  assert.equal(await page.isDisabled('.segmentos button:nth-child(2)'), true);
  const orden = await page.$$eval("#page-gantt [data-paquete]", e => e.map(x => x.dataset.paquete.slice(0, 2)));
  assert.equal(orden[0], "00");
  assert.ok(orden.indexOf("07") < orden.indexOf("05"), "la sanitaria arranca antes que la mampostería");
  assert.equal(orden.at(-1), "17");
  await page.click('[data-paquete="03 Fundaciones"]');
  const izquierdas = await page.$$eval(".gantt-tarea", e => e.map(x => parseFloat(x.style.left)));
  const aplican = await page.evaluate(() => project.tasks.filter(t => t.package === "03 Fundaciones" && isApplicable(t)).length);
  assert.equal(izquierdas.length, aplican);
  assert.deepEqual(izquierdas, [...izquierdas].sort((a, b) => a - b));
  await page.click(".gantt-tarea");
  await page.fill("#taskForm [name=targetDate]", "2027-03-10");
  await page.click("#modalActions .primary");
  assert.match(await page.textContent(".gantt-fecha"), /10\/3\/2027/);
  await page.click('.segmentos button:nth-child(2)');
  assert.equal(await page.$$eval(".gantt-hito", e => e.length), 1);
});

test("cada estado marcado se ve en el Gantt aunque el paquete esté cerrado", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  for (const [cod, estado] of [["T-001", "Terminada ✅"], ["T-002", "Lista 🟢"], ["T-003", "En curso"], ["T-004", "Bloqueada 🔴"]])
    await page.selectOption(`${fila(cod)} .quick-status`, estado);
  await irA(page, "gantt");
  const paquete = '.gantt-fila.paquete:has([data-paquete^="00"])';
  assert.equal(await page.textContent(`${paquete} small`), "1/18");
  assert.deepEqual(await page.$$eval(`${paquete} .gantt-barra i`, e => e.map(x => x.className)), ["done", "progress", "blocked", "ready"]);
});

test("marcar un estado en una tarea «A definir» la hace contar", {skip}, async t => {
  const page = await abrir(t);
  assert.deepEqual(await page.evaluate(async () => {
    const x = project.tasks.find(t => t.applies === "A definir" && t.requiresReview !== "Sí");
    await updateTaskStatusQuick(x.id, "Terminada ✅");
    return [x.applies, x.status, isApplicable(x)];
  }), ["Sí", "Terminada ✅", true]);
});

test("la lista de tareas no tiene un scroll propio además del de la página", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  assert.equal(await page.$eval("#taskList .table-wrap", e => e.scrollHeight - e.clientHeight), 0);
});

test("las tareas manuales anteriores van al final de su paquete", {skip}, async t => {
  const page = await abrir(t);
  assert.deepEqual(await page.evaluate(() => {
    const p = project.packages[0].name;
    const l = ordenarTareas([...project.tasks, {id: "viejo", displayId: "M-AB12", package: p}]);
    const i = l.findIndex(t => t.id === "viejo");
    return [l[i - 1].package === p, l[i + 1].package === p];
  }), [true, false]);
});

test("una obra anterior pasa una sola vez a Ambos y «Vos» se lee como «Igna»", {skip}, async t => {
  const page = await abrir(t);
  // Deja guardada una obra como las de antes del cambio.
  await page.evaluate(() => {
    const id = project.project.id;
    for (const clave of Object.keys(localStorage)) {
      if (!clave.includes(id) || !/\.(tasks|purchases|settings)/.test(clave)) continue;
      const valor = JSON.parse(localStorage.getItem(clave));
      if (clave.includes(`${id}.tasks.`)) localStorage.setItem(clave, JSON.stringify({...valor, owner: "Vos"}));
      if (clave.includes(`${id}.purchases.`)) localStorage.setItem(clave, JSON.stringify({...valor, owner: "Vos"}));
      if (clave.endsWith(`${id}.settings`)) localStorage.setItem(clave, JSON.stringify({purchaseLookAheadWeeks: 6}));
    }
  });
  await page.reload(); await listo(page);
  const duenos = () => page.evaluate(() => [[...new Set(project.tasks.map(x => x.owner))], [...new Set(project.purchases.map(x => x.owner))]]);
  assert.deepEqual(await duenos(), [["Ambos"], ["Igna"]]);
  await irA(page, "tasks");
  await page.selectOption(`${fila("T-001")} .quick-owner`, "Juan");
  await page.reload(); await listo(page);
  assert.equal(await page.evaluate(() => project.tasks.find(x => x.id === "T-001").owner), "Juan");
});

test("el responsable se cambia desde la lista, con Juan, Igna y Ambos", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  const opciones = sel => page.$$eval(`${sel} option`, e => e.map(x => x.textContent));
  assert.deepEqual(await opciones(`${fila("T-001")} .quick-owner`), ["Juan", "Igna", "Ambos"]);
  assert.deepEqual(await opciones("#activeUser"), ["Juan", "Igna", "Ambos"]);
  assert.equal(await page.inputValue(`${fila("T-002")} .quick-owner`), "Ambos");
  await page.selectOption(`${fila("T-002")} .quick-owner`, "Igna");
  assert.equal(await page.isVisible("#modalBackdrop"), false);
  assert.equal(await page.inputValue(`${fila("T-002")} .quick-owner`), "Igna");
});

test("cancelar «Nueva obra» no crea nada", {skip}, async t => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  t.after(() => ctx.close());
  await page.route("https://www.gstatic.com/**", r => r.abort());
  await page.route("**/js/io/firebase-config.js", r => r.fulfill({body: "window.GESTOR_FIREBASE={enabled:false};", contentType: "text/javascript"}));
  await page.goto(baseUrl); await listo(page);
  page.on("dialog", d => d.dismiss());
  await page.click("#newBtn");
  assert.equal(await page.$$eval("#projectSelect option", e => e.length), 1);
});

test("la obra abierta se ve grande y cada obra tiene su color", {skip}, async t => {
  const page = await abrir(t);
  const color = () => page.$eval(".obra-picker", e => getComputedStyle(e).backgroundColor);
  const nombre = () => page.$eval("#projectSelect", e => e.selectedOptions[0].textContent);
  const primera = {id: await page.inputValue("#projectSelect"), color: await color()};
  await page.evaluate(() => createNewProject()); // el diálogo se acepta vacío
  await page.waitForFunction(id => project.project.id !== id, primera.id);
  assert.notEqual(await color(), primera.color);
  assert.equal(await nombre(), "Nueva obra");
  await page.evaluate(() => Repositorio.guardarConfiguracion("Nombre de obra", "Casa Norte"));
  assert.equal(await nombre(), "Casa Norte");
  await page.selectOption("#projectSelect", primera.id);
  await page.waitForFunction(id => project.project.id === id, primera.id);
  assert.equal(await color(), primera.color);
  // En el celular queda fija arriba al bajar por la lista.
  await page.setViewportSize({width: 390, height: 844});
  await irA(page, "tasks");
  await page.evaluate(() => window.scrollTo(0, 2000));
  assert.equal(await page.$eval("#projectSelect", e => e.getBoundingClientRect().top > 0 && e.getBoundingClientRect().bottom < 120), true);
});

test("el selector de arriba filtra las tareas y el dashboard, y se recuerda", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "tasks");
  await page.selectOption(`${fila("T-001")} .quick-owner`, "Juan");
  await page.selectOption(`${fila("T-002")} .quick-owner`, "Igna");
  await page.selectOption("#activeUser", "Igna");
  assert.deepEqual((await codigos(page)).slice(0, 2), ["T-002", "T-003"]);
  assert.match(await page.textContent("#taskVista"), /Solo las tareas de Igna/);
  await irA(page, "dashboard");
  assert.match(await page.textContent("#page-dashboard"), /213 de 213 tareas sin terminar/);
  await page.reload(); await listo(page);
  assert.equal(await page.inputValue("#activeUser"), "Igna");
  await irA(page, "tasks");
  assert.equal((await codigos(page))[0], "T-002");
  // Al pasarle una tarea a la otra persona, sale de la lista.
  await page.selectOption(`${fila("T-003")} .quick-owner`, "Juan");
  assert.ok(!(await codigos(page)).includes("T-003"));
  await page.click("#taskVista button");
  assert.equal(await page.inputValue("#activeUser"), "Ambos");
  assert.equal((await codigos(page))[0], "T-001");
});

test("«HºAº» se ve como «hormigón armado» sin cambiar lo guardado", {skip}, async t => {
  const page = await abrir(t);
  const id = await page.evaluate(() => project.tasks.find(x => x.package.startsWith("04")).id);
  for (const pagina of ["dashboard", "config", "tasks", "gantt", "purchases"]) {
    await irA(page, pagina);
    assert.doesNotMatch(await page.textContent(`#page-${pagina}`), /H[º°]/, pagina);
  }
  await irA(page, "gantt");
  assert.match(await page.textContent("#page-gantt"), /04 Estructura de hormigón armado/);
  await irA(page, "tasks");
  await page.fill("#taskSearch", "hormigón armado");
  assert.ok((await codigos(page)).length > 0);
  await page.evaluate(x => openTask(x), id);
  assert.doesNotMatch(await page.textContent("#modalBody"), /H[º°]/);
  await page.click("#modalActions .primary");
  assert.equal(await page.evaluate(x => project.tasks.find(y => y.id === x).package, id), "04 Estructura HºAº");
});

test("a una obra anterior se le suman una sola vez las compras que faltaban, sin fecha", {skip}, async t => {
  const page = await abrir(t);
  await page.evaluate(() => {
    const id = project.project.id;
    for (const clave of Object.keys(localStorage)) {
      if (!clave.includes(id)) continue;
      if (clave.includes(".purchases.") && !/C-0(0\d|1\d|2[0-7])$/.test(clave)) localStorage.removeItem(clave);
      if (clave.endsWith(".purchases.C-001")) localStorage.setItem(clave, JSON.stringify({...JSON.parse(localStorage.getItem(clave)), status: "Pedido"}));
      if (clave.endsWith(".settings")) localStorage.setItem(clave, JSON.stringify({purchaseLookAheadWeeks: 6}));
    }
  });
  await page.reload(); await listo(page);
  await page.waitForFunction(() => project.purchases.length === 70);
  assert.deepEqual(await page.evaluate(() => [project.purchases.find(c => c.id === "C-001").status, project.purchases.filter(c => c.neededDate).length]), ["Pedido", 0]);
  await page.reload(); await listo(page);
  assert.equal(await page.evaluate(() => new Set(project.purchases.map(c => c.item.toLowerCase())).size), 70);
});

test("a una compra se le puede cambiar el nombre y el paquete", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "purchases");
  await page.click("#page-purchases .page-head .primary");
  assert.equal(await page.evaluate(() => document.activeElement.value), "Nueva compra");
  await page.keyboard.type("Cartel de obra");
  await page.keyboard.press("Tab");
  const id = await page.evaluate(() => project.purchases.find(c => c.item === "Cartel de obra").id);
  await page.selectOption(`#page-purchases tr:has([data-compra="${id}"]) .compra-paquete`, "17 Exteriores");
  await page.reload(); await listo(page);
  assert.equal(await page.evaluate(x => project.purchases.find(c => c.id === x).package, id), "17 Exteriores");
});

test("las compras tienen cuatro estados y respetan lo guardado antes", {skip}, async t => {
  const page = await abrir(t);
  await page.evaluate(() => {
    const [a, b, c] = project.purchases;
    Object.assign(a, {status: "En fabricación"});
    Object.assign(b, {status: "Cotizando", arrived: "Sí"});
    Object.assign(c, {status: "Cotizando"});
  });
  await irA(page, "purchases");
  await page.evaluate(() => renderPurchases());
  const estado = id => `#page-purchases tr:has([data-compra="${id}"]) .compra-estado`;
  const ids = await page.evaluate(() => project.purchases.slice(0, 3).map(p => p.id));
  assert.deepEqual(await page.$$eval(`${estado(ids[0])} option`, e => e.map(x => x.textContent)), ["A definir", "Pedido / fabricación", "Recibido", "No aplica"]);
  assert.deepEqual(await Promise.all(ids.map(id => page.inputValue(estado(id)))), ["Pedido", "Recibido", "A definir"]);
  assert.doesNotMatch(await page.textContent("#page-purchases thead"), /Llegó|Necesario|Plazo|Alerta/);
  await page.click("#page-purchases .page-head button:has-text('Ver fechas')");
  assert.match(await page.textContent("#page-purchases thead"), /Necesario.*Plazo.*Alerta.*Estado/);
  assert.equal(await page.$$eval("#page-purchases tbody tr:first-child td", e => e.length), 10);
  await page.selectOption(estado(ids[1]), "Pedido");
  assert.deepEqual(await page.evaluate(id => { const p = project.purchases.find(x => x.id === id); return [p.status, p.arrived]; }, ids[1]), ["Pedido", "No"]);
});

test("las compras siguen el orden de la obra y se filtran por paquete y estado", {skip}, async t => {
  const page = await abrir(t);
  await irA(page, "purchases");
  const filas = () => page.$$eval("#page-purchases .compra-paquete", e => e.map(x => x.value));
  const enOrden = async () => { const f = await filas(); assert.deepEqual(f, [...f].sort()); return f; };
  const total = (await enOrden()).length;
  const id = await page.$eval("#page-purchases [data-compra]", e => e.dataset.compra);
  await page.selectOption(`#page-purchases tr:has([data-compra="${id}"]) .compra-paquete`, "17 Exteriores");
  await enOrden();
  await page.selectOption('[data-filtro-compra="paquete"]', "17 Exteriores");
  assert.deepEqual([...new Set(await filas())], ["17 Exteriores"]);
  await page.selectOption(`#page-purchases tr:has([data-compra="${id}"]) .compra-estado`, "Pedido");
  await page.selectOption('[data-filtro-compra="estado"]', "Pedido");
  assert.equal((await filas()).length, 1);
  await page.click("#page-purchases .page-head .primary");
  assert.equal(await page.evaluate(() => document.activeElement.value), "Nueva compra");
  await page.click("#page-purchases .compra-filtros button");
  assert.equal((await filas()).length, total + 1);
});

test("los montos se anotan en compras y tareas, y el dashboard los suma", {skip}, async t => {
  const page = await abrir(t);
  const anotar = async (nombre, texto) => { await page.fill(`[aria-label="${nombre}"]`, texto); await page.press(`[aria-label="${nombre}"]`, "Tab"); };
  await irA(page, "tasks");
  await anotar("Monto de T-001", "250.000");
  await anotar("Monto de T-002", "$ 1.500,50");
  await anotar("Contratista de T-002", "Pedro albañil");
  await irA(page, "purchases");
  await anotar("Monto de C-001", "85000");
  assert.equal(await page.inputValue('[aria-label="Monto de C-001"]'), "85.000");
  assert.match(await page.textContent("#comprasResumen"), /Gastado: \$ 85\.000/);
  await page.reload(); await listo(page);
  assert.deepEqual(await page.evaluate(() => [project.tasks[0].monto, project.tasks[1].monto, project.tasks[1].executor, project.purchases.find(c => c.id === "C-001").monto]), [250000, 1500.5, "Pedro albañil", 85000]);
  const panel = await page.textContent("#page-dashboard");
  assert.match(panel, /Compras\$ 85\.000/);
  assert.match(panel, /Total\$ 336\.500,5/);
  await page.click('.gasto-fila[data-contratista="Pedro albañil"]');
  assert.deepEqual(await codigos(page), ["T-002"]);
  await page.click("#taskVista button");
  assert.equal((await codigos(page)).length, 25);
  // La ficha muestra y conserva el monto.
  await page.evaluate(() => openTask("T-001"));
  assert.equal(await page.inputValue('#taskForm [name="monto"]'), "250.000");
  await page.click("#modalActions .primary");
  assert.equal(await page.evaluate(() => project.tasks[0].monto), 250000);
});

test("redibujar la lista no borra el monto que se está escribiendo", {skip}, async t => {
  const page = await abrir(t);
  for (const [pagina, nombre, dibujar] of [["tasks", "Monto de T-001", "renderTaskList"], ["purchases", "Monto de C-001", "renderPurchases"]]) {
    await irA(page, pagina);
    const campo = `[aria-label="${nombre}"]`;
    await page.click(campo);
    await page.keyboard.type("12");
    await page.evaluate(f => window[f](), dibujar); // como al llegar un cambio de otro equipo
    await page.keyboard.type("345");
    assert.equal(await page.inputValue(campo), "12345");
    await page.keyboard.press("Tab");
    assert.equal(await page.inputValue(campo), "12.345");
  }
  // Salir tocando un botón no pierde el clic aunque haya un redibujo pendiente.
  await page.click('[aria-label="Monto de C-001"]');
  await page.evaluate(() => renderPurchases());
  await page.click("#page-purchases .page-head button:has-text('Ver fechas')");
  await page.waitForSelector("#page-purchases th:has-text('Necesario')");
});
