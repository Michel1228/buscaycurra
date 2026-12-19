// @ts-nocheck
import { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "es.buscaycurra.app",
  appName: "BuscayCurra",
  webDir: "public",
  version: "1.0.0",
  // Carga la web en remoto — siempre actualizada sin rebuild nativo
  server: {
    url: "https://buscaycurra.es",
    cleartext: false,
    // Si la web no carga (servidor caído o en mantenimiento), la app enseña
    // esta página, que va dentro de la app, en vez del error del sistema.
    // Hace falta una versión nueva de la app en las tiendas (17 oct 2026).
    errorPath: "mantenimiento.html",
  },
  android: {
    // ANDROID PASA DE TWA A CAPACITOR.
    //
    // Hasta la version 5 (1.0.4), la app de Android NO era Capacitor: era una
    // TWA (Trusted Web Activity), es decir, Chrome sin barra de direcciones
    // mostrando la web. Por eso se sentia como un navegador y no como una app,
    // el APK pesaba 35 kB, y los plugins de camara, notificaciones y compartir
    // NO funcionaban en Android — solo en iPhone.
    //
    // La TWA original queda guardada en android-twa-respaldo/ por si hay que
    // volver atras.
    backgroundColor: "#06090b",
    // El teclado no debe tapar los campos al escribir en el chat de Guzzi.
    windowSoftInputMode: "adjustResize",
    // Sin esto, en algunos moviles el WebView deja una franja blanca arriba.
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    // Desde la 1.0.9 (18 dic 2026): la web sabe que esta app ya deja el micrófono a la
    // llamada con Guzzi (MODIFY_AUDIO_SETTINGS). Las anteriores lo deniegan siempre.
    // Desde la 1.0.10 (19 dic 2026): lleva Firebase y puede recibir los avisos de Guzzi
    // (components/AvisosMovil.tsx). Con las anteriores la web ni lo intenta.
    appendUserAgent: "BuscayCurra-Android/1.0.10",
  },
  ios: {
    contentInset: "always",
    backgroundColor: "#06090b",
    // @ts-expect-error — infoPlist es válido en runtime, falta en tipos de capacitor
    infoPlist: {
      // Foto de perfil y fotos en perfil Au Pair
      NSCameraUsageDescription: "BuscayCurra necesita acceso a la cámara para añadir tu foto profesional al CV y al perfil Au Pair.",
      NSPhotoLibraryUsageDescription: "BuscayCurra necesita acceso a tus fotos para seleccionar tu foto de perfil y fotos del perfil Au Pair.",
      NSPhotoLibraryAddUsageDescription: "BuscayCurra puede guardar capturas de tus candidaturas en tu carrete.",
      // Simulador de entrevistas con respuesta por voz
      NSMicrophoneUsageDescription: "BuscayCurra usa el micrófono para el simulador de entrevistas con IA, donde puedes responder las preguntas por voz.",
      NSSpeechRecognitionUsageDescription: "BuscayCurra convierte tu voz en texto para que puedas responder por voz en el simulador de entrevistas con IA.",
      // Alertas de nuevas ofertas y respuestas de empresas
      NSUserNotificationsUsageDescription: "Activa las notificaciones para recibir alertas cuando Guzzi encuentre nuevas ofertas o una empresa responda a tu candidatura.",
      // La cámara de Guzzi. Lo que manda en la compilación es codemagic.yaml, que es
      // donde se escribe de verdad el Info.plist: si se cambia aquí, cambiarlo allí.
      NSLocationWhenInUseUsageDescription: "BuscayCurra usa tu ubicación cuando haces una foto con la cámara de Guzzi, para encontrar ese negocio y los que tienes cerca. No la guardamos.",
    },
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
    // Barras del sistema en Android: iconos en blanco sobre el fondo oscuro de la app (el fondo de las franjas
    // lo pone android/app/src/main/res/values/styles.xml). Con "DEFAULT" seguían el modo del teléfono y, en
    // modo claro, salían iconos negros sobre negro.
    SystemBars: {
      style: "DARK",
    },
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: "#06090b",
      showSpinner: false,
    },
  },
};

export default config;
