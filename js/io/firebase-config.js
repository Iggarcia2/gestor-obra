"use strict";

// Configuración de Firebase.
//
// 1. En Firebase Console: crear el proyecto, una app Web y Cloud Firestore.
// 2. Authentication > Sign-in method: habilitar "Google" y/o "Correo electrónico/contraseña".
// 3. Authentication > Settings > Authorized domains: agregar el dominio donde se
//    publica la app (por ejemplo usuario.github.io).
// 4. Pegar abajo el objeto de configuración de la app web y poner enabled:true.
// 5. Publicar firestore.rules (firebase deploy --only firestore:rules o pegándolas
//    en Firestore > Reglas).
//
// Estos valores no son secretos: identifican el proyecto. La seguridad la dan
// el inicio de sesión y las reglas de firestore.rules.
window.GESTOR_FIREBASE = {
  enabled: true,
  // Métodos de inicio de sesión ofrecidos en pantalla: "google", "email".
  metodosLogin: ["google", "email"],
  // obraId: "opcional-id-para-abrir-al-iniciar",
  // Para desarrollo con `firebase emulators:start`:
  // emuladores: { host: "127.0.0.1", authPort: 9099, firestorePort: 8080 },
  config: {
    apiKey: "AIzaSyC6O44pXp66yOP0H1Mk11_yAon2iJAHM5k",
    authDomain: "gestor-obra-c7ebf.firebaseapp.com",
    projectId: "gestor-obra-c7ebf",
    storageBucket: "gestor-obra-c7ebf.firebasestorage.app",
    messagingSenderId: "352813716011",
    appId: "1:352813716011:web:a361e2e5ac13066c05506e"
  }
};
