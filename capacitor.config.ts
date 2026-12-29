/// <reference types="@capacitor-firebase/authentication" />
/// <reference types="@capacitor/push-notifications" />

import type { CapacitorConfig } from "@capacitor/cli";

const isIos = process.env.CAPACITOR_PLATFORM === "ios";
const remoteUrl = (isIos ? process.env.CAPACITOR_IOS_SERVER_URL : process.env.CAPACITOR_ANDROID_SERVER_URL)?.trim() || "https://www.getascend.fit/launch";
// iOS compares navigation URLs against server.url. Keep the origin there so
// moving from /launch to /login or /dashboard stays inside the native app.
const iosRemoteUrl = isIos ? new URL(remoteUrl) : null;
const androidLoggingBehavior = process.env.CAPACITOR_ANDROID_LOGGING_BEHAVIOR?.trim() || "production";

const config: CapacitorConfig = {
  appId: "fit.getascend.app",
  appName: "Ascend",
  webDir: isIos ? "mobile-shell-ios" : "mobile-shell",
  backgroundColor: "#07090d",
  appendUserAgent: isIos ? " AscendIOS/6 AscendSubscriptions/1 AscendHealth/1 AscendPush/1 AscendCycle/1 AscendZoeLibrary/1 Capacitor" : " AscendAndroid/1 Capacitor",
  ios: {
    contentInset: "automatic",
    includePlugins: ["@capacitor-firebase/authentication", "@capacitor/app", "@capacitor/camera", "@capacitor/filesystem", "@capacitor/haptics", "@capacitor/push-notifications", "@capacitor/share", "@capacitor/splash-screen", "@capacitor/status-bar"]
  },
  server: {
    url: iosRemoteUrl ? `${iosRemoteUrl.origin}/` : remoteUrl,
    ...(iosRemoteUrl ? { appStartPath: iosRemoteUrl.pathname } : {}),
    cleartext: false,
    androidScheme: "https",
    errorPath: isIos ? "offline.html" : "android-error.html"
  },
  android: {
    backgroundColor: "#07090d",
    minWebViewVersion: 60,
    resolveServiceWorkerRequests: true,
    loggingBehavior: androidLoggingBehavior as "debug" | "production" | "none"
  },
  plugins: {
    FirebaseAuthentication: {
      authDomain: "www.getascend.fit",
      skipNativeAuth: true,
      providers: isIos ? ["google.com", "apple.com"] : ["google.com"]
    },
    PushNotifications: {
      presentationOptions: [] // The foreground coordinator renders one in-app banner.
    },
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 900,
      launchFadeOutDuration: 200,
      backgroundColor: "#07090d",
      showSpinner: false
    }
  }
};

export default config;
