# Gestor de Obra V0.5

Refactor modular del prototipo V0.3, preparado para múltiples obras, persistencia atómica y Firebase Firestore.

## Estructura

```text
index.html
.nojekyll
firestore.rules
firebase.json
tests/
  reglas.test.mjs
  e2e.test.mjs
  local.test.mjs
css/
  estilos.css
data/
  plantilla_obra.json
js/
  core.js
  app.js
  calculos/
    rendimientos.js
    referencias.js
  io/
    repositorio.js
    firebase.js
    firebase-config.js
  ui/
    login.js
    dashboard.js
    configuracion.js
    tareas.js
    cronograma.js
    compras.js
    rendimientos.js
    comentarios.js
    ayuda.js
    modales.js
```

## Qué cambió

- La plantilla masiva salió del HTML y vive en `data/plantilla_obra.json`.
- Los estilos viven en `css/estilos.css`.
- Los cálculos métricos son funciones puras en `js/calculos/rendimientos.js`.
- La UI está separada por secciones.
- La persistencia pasa por `Repositorio` y no por accesos directos desde la UI.
- `localStorage` está particionado por `obraId` y por tipo de registro.
- Se soportan varias obras; el selector superior cambia el proyecto activo.
- Las tareas manuales y compras nuevas usan UUID interno y un ID corto visible.
- El adaptador Firestore está implementado, con inicio de sesión (Google o correo) y reglas por obra; se activa desde `firebase-config.js`.
- Se conserva importación/exportación JSON como respaldo.

## Uso local

La aplicación no necesita build ni npm. Para probar todo tal como funcionará en GitHub Pages, conviene servir la carpeta por HTTP:

```bash
python -m http.server 8000
```

Luego abrir `http://localhost:8000`.

También se puede abrir `index.html` con doble clic. Los scripts clásicos funcionan así, pero los navegadores suelen bloquear `fetch()` de archivos locales. Si no existe todavía ninguna obra guardada, la aplicación pedirá seleccionar manualmente `data/plantilla_obra.json`. Una vez creada la obra, el trabajo local queda en `localStorage` y no vuelve a necesitar la plantilla hasta crear otra obra.

## Orden de las tareas

Cada tarea puede tener un campo numérico `orden`. Las que no lo tienen usan su código (`T-012` → 12000) y las manuales van al final de su paquete, así que no hace falta migrar obras existentes. Insertar o mover escribe solo la tarea afectada, con un valor intermedio entre sus vecinas.

## Gantt

La pestaña Gantt ordena los paquetes por secuencia lógica de obra (`ETAPAS_PAQUETE` en `js/ui/cronograma.js`) y escalona las tareas en el orden de la lista, sin usar fechas. Con al menos una fecha objetivo cargada se habilita la vista por fechas.

## Coeficientes de referencia

`js/calculos/referencias.js` tiene los valores de internet con su fuente, para ladrillo cerámico hueco. Se muestran mientras la obra no tenga un valor propio.

## Guardado

La pantalla aplica cada cambio en el momento y lo envía en segundo plano; sin señal queda en la caché de Firestore y se envía al volver. Si Firebase está activado pero no carga, la app avisa y no abre datos locales.

## Múltiples obras

Cada obra tiene un `project.id` propio. En local se guarda con prefijos del tipo:

```text
gestorObra.v04.obras.{obraId}.meta
gestorObra.v04.obras.{obraId}.tasks.{taskId}
gestorObra.v04.obras.{obraId}.purchases.{purchaseId}
gestorObra.v04.obras.{obraId}.comments.{commentId}
```

Por eso crear una obra nueva no reemplaza la anterior.

## Firebase

La app funciona en dos modos:

- **Local** (`enabled: false` en `js/io/firebase-config.js`): todo queda en `localStorage`, sin inicio de sesión.
- **Firestore** (`enabled: true`): se pide iniciar sesión y los datos se sincronizan en tiempo real entre dispositivos.

### Activación

1. En [Firebase Console](https://console.firebase.google.com): crear el proyecto, agregar una **app Web** y crear **Cloud Firestore**.
2. **Authentication → Sign-in method**: habilitar **Google** y/o **Correo electrónico/contraseña**.
3. **Authentication → Configuración → Dominios autorizados**: agregar el dominio donde se publica la app (por ejemplo `usuario.github.io`). `localhost` ya viene autorizado.
4. Copiar el objeto de configuración de la app web en `js/io/firebase-config.js` y poner `enabled: true`. Con `metodosLogin` se eligen los botones que se muestran (`"google"`, `"email"`).
5. Publicar las reglas de `firestore.rules`: pegarlas en **Firestore → Reglas**, o con la CLI:
   ```bash
   npx firebase-tools deploy --only firestore:rules --project TU_PROYECTO
   ```
6. Abrir la app e iniciar sesión. Si la cuenta no tiene obras, se crea la primera desde la plantilla con un `WriteBatch`.

Los valores de `firebase-config.js` no son secretos (identifican el proyecto); la protección la dan el inicio de sesión y las reglas.

### Estructura y acceso

```text
obras/{obraId}            ownerUid, miembros[] (correos), nombre y metadatos
  config/general
  tareas/{taskId}
  compras/{purchaseId}
  comentarios/{commentId}  creadoPor = uid del autor
```

Reglas (`firestore.rules`):

- Solo usuarios autenticados **con correo verificado** (con Google siempre lo está; con correo/contraseña la app envía el enlace de verificación).
- Cada obra es visible y editable solo por los correos de `miembros`. Quien la crea queda como dueño (`ownerUid`).
- Solo el dueño agrega o quita miembros (desde **Ayuda / Archivo → Compartir obra**) y no puede quitarse a sí mismo. `ownerUid` no se puede cambiar.
- Los comentarios son de solo agregado y deben ir firmados con el `uid` de quien los escribe.
- No se borran obras, compras ni la configuración desde el cliente. Cualquier otra ruta de la base está cerrada.

Firestore usa listeners `onSnapshot()` para la obra, configuración, tareas, compras y comentarios. La persistencia offline se activa con `enablePersistence({ synchronizeTabs: true })`; al cerrar sesión se borra esa caché local para que otra cuenta del mismo equipo no vea datos ajenos.

### Desarrollo con emuladores

Con Java instalado se puede probar todo sin tocar el proyecto real. En `firebase-config.js` poner `enabled: true`, descomentar `emuladores`, usar `projectId: "demo-gestor-obra"` y `apiKey: "demo-key"`, y correr desde la raíz:

```bash
npx firebase-tools emulators:start --project demo-gestor-obra
```

## Tests

Los tests corren contra los emuladores de Firebase (requieren Java 21+):

```bash
cd tests
npm install
npm test             # reglas + prueba de punta a punta en Chromium
npm run test:reglas  # solo las reglas
npm run test:local   # interfaz en modo local, sin emuladores ni Java
```

- `tests/reglas.test.mjs`: 19 casos sobre `firestore.rules` (acceso sin sesión, correo sin verificar, usuarios ajenos, membresía, comentarios append-only, seed en batch, intentos de escalar privilegios).
- `tests/e2e.test.mjs`: abre la app real en Chromium con Playwright, crea una cuenta, verifica el correo, genera la obra, edita, comparte con otro usuario y comprueba la sincronización en tiempo real; también confirma que el modo local sigue funcionando. Necesita Playwright con Chromium (`npm i -g playwright && npx playwright install chromium`); si no está, se saltea.

## GitHub Pages

Subir toda la carpeta conservando la estructura y el archivo `.nojekyll`. Activar GitHub Pages desde la rama principal. Al ejecutarse por HTTPS, `fetch('./data/plantilla_obra.json')` funciona normalmente y también queda disponible la File System Access API en navegadores compatibles.
