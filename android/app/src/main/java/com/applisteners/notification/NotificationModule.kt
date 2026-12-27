package com.applisteners.notification

import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.provider.Settings
import android.util.Base64
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import java.io.ByteArrayOutputStream
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Bridge module exposed to JavaScript as `NativeModules.NotificationModule`.
 *
 * Responsibilities:
 *  - Tell JS whether Notification Access is currently granted.
 *  - Open the system "Notification access" settings screen so the user can grant it.
 *  - Read/write the capture filter ([CaptureFilter]): master switch + per-app list.
 *  - Read/clear the persistent capture history ([NotificationStore]).
 *  - Hold a static reference to the ReactApplicationContext so the
 *    [NotificationListenerService] (created by the OS, not by RN) can emit events.
 */
class NotificationModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    init {
        // Cache the context so the OS-instantiated listener service can reach JS.
        reactContext = context
    }

    companion object {
        const val MODULE_NAME = "NotificationModule"

        /**
         * Shared ReactApplicationContext used by NotificationListenerService to
         * emit events. The service is instantiated by Android (not by RN), so it
         * cannot receive the context through a constructor.
         */
        @JvmStatic
        @Volatile
        var reactContext: ReactApplicationContext? = null

        /** Launcher icons are sent to JS at this size; full-size PNGs are huge. */
        private const val ICON_SIZE_PX = 96

        /** Off-UI-thread work: icon encoding and SQLite access. */
        private val worker: ExecutorService = Executors.newSingleThreadExecutor()

        /** Shape shared by getHistory and the live "onNotificationReceived" event. */
        @JvmStatic
        fun rowToMap(row: NotificationStore.Row): WritableMap = Arguments.createMap().apply {
            putDouble("id", row.id.toDouble())
            putString("key", row.key)
            putString("packageName", row.packageName)
            putString("appName", row.appName)
            putString("title", row.title)
            putString("text", row.text)
            putDouble("postTime", row.postTime.toDouble())
            putBoolean("synced", row.synced)
        }
    }

    override fun getName(): String = MODULE_NAME

    /**
     * Drop the static reference when this React instance goes away (reload,
     * activity destroyed) so the service never emits into a dead context. Only
     * clears it if a newer instance has not already replaced it.
     */
    override fun invalidate() {
        if (reactContext === context) {
            reactContext = null
        }
        super.invalidate()
    }

    private fun store(): NotificationStore = NotificationStore.get(context)

    /** Runs [block] on the worker thread, rejecting the promise on any exception. */
    private fun runAsync(promise: Promise, errorCode: String, block: () -> Unit) {
        worker.execute {
            try {
                block()
            } catch (e: Exception) {
                promise.reject(errorCode, e)
            }
        }
    }

    /**
     * Returns true if this app is one of the enabled notification listeners.
     * Exact package match (a substring check on the raw settings string would
     * false-positive on packages that share a prefix).
     */
    @ReactMethod
    fun isNotificationAccessEnabled(promise: Promise) {
        try {
            val enabled = NotificationManagerCompat.getEnabledListenerPackages(context)
                .contains(context.packageName)
            promise.resolve(enabled)
        } catch (e: Exception) {
            promise.reject("PERMISSION_CHECK_FAILED", e)
        }
    }

    /** Opens the system settings screen where the user enables Notification Access. */
    @ReactMethod
    fun openNotificationAccessSettings() {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        // Required because we're starting an Activity from outside an Activity context.
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }

    /**
     * Returns a list of all installed apps on the device.
     * Each app entry contains: packageName, appName (label), and icon (base64).
     * Runs off the UI/module thread; icons are downscaled to [ICON_SIZE_PX].
     */
    @ReactMethod
    fun getInstalledApps(promise: Promise) {
        runAsync(promise, "GET_APPS_FAILED") {
            val packageManager = context.packageManager
            val apps = packageManager.getInstalledApplications(0)
            val appsArray: WritableArray = Arguments.createArray()

            for (appInfo in apps) {
                // Skip system apps that the user cannot launch (no launcher entry),
                // but keep updated system apps and regular apps.
                val isSystem = appInfo.flags and ApplicationInfo.FLAG_SYSTEM != 0
                if (isSystem && packageManager.getLaunchIntentForPackage(appInfo.packageName) == null) {
                    continue
                }
                // Our own notifications are never captured, so do not offer it.
                if (appInfo.packageName == context.packageName) continue

                val packageName = appInfo.packageName
                val appName = packageManager.getApplicationLabel(appInfo).toString()

                val appMap: WritableMap = Arguments.createMap()
                appMap.putString("packageName", packageName)
                appMap.putString("appName", appName)
                appMap.putString("icon", getAppIconBase64(packageName))
                appsArray.pushMap(appMap)
            }

            promise.resolve(appsArray)
        }
    }

    /**
     * Returns the launcher icon for a single package as a base64 PNG data URI.
     * Used by the dashboard to show an icon next to each captured notification.
     */
    @ReactMethod
    fun getAppIcon(packageName: String, promise: Promise) {
        runAsync(promise, "GET_ICON_FAILED") {
            promise.resolve(getAppIconBase64(packageName))
        }
    }

    /**
     * Returns the app's launcher icon, drawn into an [ICON_SIZE_PX] square and
     * encoded as a base64 PNG data URI, or null on failure.
     */
    private fun getAppIconBase64(packageName: String): String? {
        return try {
            val drawable = context.packageManager.getApplicationIcon(packageName)
            val bitmap = Bitmap.createBitmap(ICON_SIZE_PX, ICON_SIZE_PX, Bitmap.Config.ARGB_8888)
            drawable.setBounds(0, 0, ICON_SIZE_PX, ICON_SIZE_PX)
            drawable.draw(Canvas(bitmap))
            val outputStream = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, outputStream)
            bitmap.recycle()
            val encoded = Base64.encodeToString(outputStream.toByteArray(), Base64.NO_WRAP)
            "data:image/png;base64,$encoded"
        } catch (e: Exception) {
            null
        }
    }

    /**
     * Saves the set of package names to capture. Only these apps are captured;
     * an empty list captures nothing.
     */
    @ReactMethod
    fun setEnabledApps(enabledApps: ReadableArray, promise: Promise) {
        try {
            val itemsSet = HashSet<String>()
            for (i in 0 until enabledApps.size()) {
                enabledApps.getString(i)?.let { itemsSet.add(it) }
            }
            CaptureFilter.setEnabledApps(context, itemsSet)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("SAVE_FAILED", e)
        }
    }

    /** Returns the list of enabled app package names. */
    @ReactMethod
    fun getEnabledApps(promise: Promise) {
        try {
            val appsArray: WritableArray = Arguments.createArray()
            for (app in CaptureFilter.getEnabledApps(context)) {
                appsArray.pushString(app)
            }
            promise.resolve(appsArray)
        } catch (e: Exception) {
            promise.reject("LOAD_FAILED", e)
        }
    }

    /** Master on/off switch. Per-app selections are kept while it is off. */
    @ReactMethod
    fun setMonitoringEnabled(enabled: Boolean, promise: Promise) {
        try {
            CaptureFilter.setMonitoringEnabled(context, enabled)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("SAVE_FAILED", e)
        }
    }

    @ReactMethod
    fun isMonitoringEnabled(promise: Promise) {
        try {
            promise.resolve(CaptureFilter.isMonitoringEnabled(context))
        } catch (e: Exception) {
            promise.reject("LOAD_FAILED", e)
        }
    }

    // ---- Capture history ---------------------------------------------------

    /** Newest-first page of stored captures. */
    @ReactMethod
    fun getHistory(limit: Int, offset: Int, promise: Promise) {
        runAsync(promise, "HISTORY_FAILED") {
            val array = Arguments.createArray()
            for (row in store().query(limit, offset)) {
                array.pushMap(rowToMap(row))
            }
            promise.resolve(array)
        }
    }

    @ReactMethod
    fun getHistoryCount(promise: Promise) {
        runAsync(promise, "HISTORY_FAILED") {
            promise.resolve(store().count())
        }
    }

    @ReactMethod
    fun clearHistory(promise: Promise) {
        runAsync(promise, "HISTORY_FAILED") {
            store().clear()
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun deleteHistoryItem(id: Double, promise: Promise) {
        runAsync(promise, "HISTORY_FAILED") {
            promise.resolve(store().delete(id.toLong()))
        }
    }

    /** Oldest-first rows not yet pushed to the backend. */
    @ReactMethod
    fun getUnsyncedHistory(limit: Int, promise: Promise) {
        runAsync(promise, "HISTORY_FAILED") {
            val array = Arguments.createArray()
            for (row in store().unsynced(limit)) {
                array.pushMap(rowToMap(row))
            }
            promise.resolve(array)
        }
    }

    @ReactMethod
    fun markHistorySynced(ids: ReadableArray, promise: Promise) {
        val idList = ArrayList<Long>(ids.size())
        for (i in 0 until ids.size()) {
            idList.add(ids.getDouble(i).toLong())
        }
        runAsync(promise, "HISTORY_FAILED") {
            store().markSynced(idList)
            promise.resolve(null)
        }
    }

    /**
     * One-time import of the history older builds kept in AsyncStorage. Items
     * use the AppNotification shape; pass them oldest first. Resolves with the
     * number of rows inserted (duplicates are skipped).
     */
    @ReactMethod
    fun importLegacyHistory(items: ReadableArray, promise: Promise) {
        val rows = ArrayList<NotificationStore.Row>(items.size())
        try {
            for (i in 0 until items.size()) {
                val item = items.getMap(i)
                val packageName = item.stringOrNull("packageName") ?: continue
                if (!item.hasKey("postTime") || item.isNull("postTime")) continue
                rows.add(
                    NotificationStore.Row(
                        id = 0,
                        key = item.stringOrNull("key"),
                        packageName = packageName,
                        appName = item.stringOrNull("appName") ?: packageName,
                        title = item.stringOrNull("title") ?: "",
                        text = item.stringOrNull("text") ?: "",
                        postTime = item.getDouble("postTime").toLong(),
                        synced = false,
                    ),
                )
            }
        } catch (e: Exception) {
            promise.reject("IMPORT_FAILED", e)
            return
        }
        runAsync(promise, "IMPORT_FAILED") {
            promise.resolve(store().importRows(rows))
        }
    }

    private fun ReadableMap.stringOrNull(name: String): String? =
        if (hasKey(name) && !isNull(name)) getString(name) else null

    /**
     * Opens the app a captured notification came from.
     *
     * Prefers replaying the notification's own contentIntent, which reproduces
     * exactly what tapping the real notification would do (deep-linking into the
     * specific chat, email, order, etc). Falls back to the app's launcher
     * activity when that intent is gone -- which is the normal case for entries
     * loaded from history after a process restart, since the cached
     * PendingIntents do not survive it.
     *
     * Resolves with "contentIntent" or "launcher" so JS can tell which happened.
     */
    @ReactMethod
    fun openNotification(key: String?, packageName: String, promise: Promise) {
        try {
            val pending = key?.let { NotificationListenerService.getContentIntent(it) }
            if (pending != null) {
                try {
                    pending.send()
                    promise.resolve("contentIntent")
                    return
                } catch (e: PendingIntent.CanceledException) {
                    // Source app revoked it; fall through to the launcher intent.
                    android.util.Log.w(MODULE_NAME, "contentIntent canceled for $packageName", e)
                }
            }

            val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName)
            if (launchIntent == null) {
                promise.reject(
                    "NO_LAUNCH_INTENT",
                    "$packageName has no launchable activity on this device",
                )
                return
            }
            // Needed when starting from the application context rather than an Activity.
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            (currentActivity ?: context).startActivity(launchIntent)
            promise.resolve("launcher")
        } catch (e: Exception) {
            promise.reject("OPEN_FAILED", e)
        }
    }

    // Required by NativeEventEmitter on the JS side (no-ops are fine).
    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}
}
