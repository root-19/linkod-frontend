# AppListeners

A **React Native CLI** (non-Expo) Android app that intercepts notifications from
other apps using a native Kotlin `NotificationListenerService` and streams them
to a React Native dashboard over the bridge.

> All native code is **Kotlin**. No Java, no Expo.

---

## Features
 <!-- cd 'c:\Users\admin\Desktop\react-native-applistener\app-listeners'
PS C:\Users\admin\Desktop\react-native-applistener\app-listeners> $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"; $env:Path = "$env:JAVA_HOME\bin;$env:LOCALAPPDATA\Android\Sdk\platform-tools;$env:LOCALAPPDATA\Android\Sdk\emulator;" + $env:Path; npx react-native run-android -->

- **Landing** screen with Login / Register buttons.
- **Register** form (email, password, confirm password).
- **Login** form (email, password).
- **Notification Dashboard**: a live, scrollable list of intercepted notifications,
  with a built-in permission gate that opens Android's *Notification access* settings.

## Project structure

```
app-listeners/
├─ App.tsx                       # State-based navigation between screens
├─ index.js                      # RN entry point
├─ app.json                      # App name (must match MainActivity.getMainComponentName)
├─ src/
│  ├─ theme.ts
│  ├─ native/
│  │  └─ NotificationListener.ts # Typed wrapper around the native module + event listener
│  └─ screens/
│     ├─ LandingScreen.tsx
│     ├─ LoginScreen.tsx
│     ├─ RegisterScreen.tsx
│     └─ NotificationDashboard.tsx
└─ android/
   ├─ build.gradle, settings.gradle, gradle.properties
   └─ app/
      ├─ build.gradle
      └─ src/
         ├─ debug/AndroidManifest.xml          # cleartext for Metro dev server
         └─ main/
            ├─ AndroidManifest.xml             # service + BIND_NOTIFICATION_LISTENER_SERVICE
            ├─ res/...                         # adaptive launcher icon, strings, styles
            └─ java/com/applisteners/
               ├─ MainActivity.kt
               ├─ MainApplication.kt           # registers NotificationPackage
               └─ notification/
                  ├─ NotificationListenerService.kt  # listens + emits events
                  ├─ NotificationModule.kt           # permission check / open settings bridge
                  └─ NotificationPackage.kt          # registers the module
```

## How the Kotlin module talks to React Native

There are **two directions** of communication:

### 1. JS -> Native (method calls)
`NotificationModule.kt` extends `ReactContextBaseJavaModule` and exposes
`@ReactMethod` functions. `NotificationPackage.kt` registers the module, and
`MainApplication.kt` adds the package to the RN package list. On the JS side they
appear under `NativeModules.NotificationModule`:

- `isNotificationAccessEnabled()` -> reads `Settings.Secure.enabled_notification_listeners`
  and resolves a `Promise<boolean>`.
- `openNotificationAccessSettings()` -> fires an intent for
  `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS` so the user can grant access.

### 2. Native -> JS (real-time events)
`NotificationListenerService.kt` is instantiated **by Android**, not by React
Native, so it cannot receive a `ReactContext` through a constructor. To bridge
this gap, `NotificationModule` stores the `ReactApplicationContext` in a static
field (`NotificationModule.reactContext`). When a notification arrives, the
service:

1. Reads `EXTRA_TITLE` / `EXTRA_TEXT` from `sbn.notification.extras`.
2. Resolves the human-readable app label from the package name.
3. Builds a `WritableMap` payload.
4. Emits it through `RCTDeviceEventEmitter`:

```kotlin
reactContext
    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
    .emit("onNotificationReceived", payload)
```

On the JS side, `src/native/NotificationListener.ts` subscribes with
`DeviceEventEmitter.addListener("onNotificationReceived", handler)` and
`NotificationDashboard.tsx` appends each event to the list state.

---

## Setup & run

> Requires Node 18+, JDK 17, and Android Studio / SDK (API 34). Min SDK is 26.

```bash
# 1. Install JS dependencies
npm install

# 2. Generate the Gradle wrapper binary (NOT committed here).
#    From the android/ folder, using a local Gradle 8.8 install:
gradle wrapper --gradle-version 8.8
#    (Alternatively, copy gradlew, gradlew.bat and gradle/wrapper/gradle-wrapper.jar
#     from a fresh `npx @react-native-community/cli init` project.)

# 3. Start Metro
npm start

# 4. Build & install the debug app on a connected device/emulator
npm run android
```

### Binary files you must supply
These are required by the Android build but are binaries that cannot be authored
as text and are intentionally not included:

- `android/gradle/wrapper/gradle-wrapper.jar` (+ `gradlew` / `gradlew.bat`)
- `android/app/debug.keystore` (debug signing). Generate with:

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore android/app/debug.keystore \
  -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass android -keypass android \
  -dname "CN=Android Debug,O=Android,C=US"
```

The launcher icon is provided as an **adaptive vector icon** (no PNGs needed),
which is why `minSdkVersion` is set to **26**.

## Enabling Notification Access

1. Launch the app, log in / register, land on the **Dashboard**.
2. If access is not yet granted, tap **Open settings**.
3. Enable **AppListeners Notification Capture** in the system list.
4. Return to the app — it re-checks the permission on foreground and starts
   showing notifications from other apps in real time.
