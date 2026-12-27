package com.applisteners.notification

import android.app.Notification
import android.app.PendingIntent
import android.content.ComponentName
import android.content.pm.PackageManager
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Core native feature.
 *
 * Android invokes [onNotificationPosted] every time ANY app on the device posts
 * a notification (once the user grants "Notification access"). Notifications
 * that pass [CaptureFilter] are stored in [NotificationStore] (so history
 * survives the React app being closed) and then forwarded to JavaScript via
 * RCTDeviceEventEmitter under the event name "onNotificationReceived".
 *
 * Declared in AndroidManifest.xml with the
 * `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE` permission so that
 * only the system can bind to it.
 */
class NotificationListenerService : NotificationListenerService() {

    companion object {
        private const val TAG = "NotifListener"
        const val EVENT_NAME = "onNotificationReceived"

        private const val MAX_CACHED_INTENTS = 200

        /** Serial background thread for history writes and JS forwarding. */
        private val worker: ExecutorService = Executors.newSingleThreadExecutor()

        /**
         * Maps StatusBarNotification.key -> that notification's contentIntent.
         *
         * A PendingIntent cannot be serialized across the RN bridge, so JS only
         * ever holds the key. When the user taps a captured entry we look the
         * PendingIntent back up here and fire it, which lands the source app on
         * the exact screen the notification pointed to (a specific chat thread,
         * say) rather than just its launcher activity.
         *
         * Access-ordered and capped so a long-running session cannot leak. Entries
         * are deliberately NOT dropped in onNotificationRemoved: dismissing a
         * notification from the shade should not break the captured copy.
         */
        private val contentIntents =
            object : LinkedHashMap<String, PendingIntent>(16, 0.75f, true) {
                override fun removeEldestEntry(
                    eldest: MutableMap.MutableEntry<String, PendingIntent>,
                ): Boolean = size > MAX_CACHED_INTENTS
            }

        @JvmStatic
        fun getContentIntent(key: String): PendingIntent? = synchronized(contentIntents) {
            contentIntents[key]
        }

        @JvmStatic
        private fun cacheContentIntent(key: String, intent: PendingIntent) =
            synchronized(contentIntents) { contentIntents[key] = intent }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return

        try {
            val notification = sbn.notification ?: return
            val extras = notification.extras ?: return

            val packageName = sbn.packageName ?: return

            // MUST come first. CaptureNotifier posts into the status bar, which the
            // system feeds straight back into this callback -- without this guard
            // each capture would trigger another capture, forever.
            if (packageName == applicationContext.packageName) return

            // Master switch + per-app allowlist, checked before anything is
            // stored, emitted or mirrored. Nothing outside the filter leaves here.
            if (!CaptureFilter.shouldCapture(applicationContext, packageName)) return

            // Group summaries duplicate their children; ongoing notifications
            // (media playback, downloads, foreground services) update constantly.
            // Both would flood history with noise.
            if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
            if (sbn.isOngoing ||
                notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0
            ) return

            val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: ""
            // EXTRA_TEXT covers most notifications; fall back to BIG_TEXT for expanded ones.
            val text = (extras.getCharSequence(Notification.EXTRA_TEXT)
                ?: extras.getCharSequence(Notification.EXTRA_BIG_TEXT))?.toString()?.trim() ?: ""
            if (title.isEmpty() && text.isEmpty()) return

            val key = sbn.key
            val postTime = sbn.postTime
            val appName = resolveAppName(packageName)

            // Keep the tap target so the dashboard can reopen the exact screen later.
            notification.contentIntent?.let { cacheContentIntent(key, it) }

            // Disk work off the main thread. A single thread keeps capture order.
            worker.execute { persistAndForward(key, packageName, appName, title, text, postTime) }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to process notification", e)
        }
    }

    /**
     * Stores the capture (the source of truth for history, independent of React),
     * then forwards it to JS if the app is running and mirrors it to the status bar.
     */
    private fun persistAndForward(
        key: String,
        packageName: String,
        appName: String,
        title: String,
        text: String,
        postTime: Long,
    ) {
        try {
            val store = NotificationStore.get(applicationContext)
            // Apps re-post unchanged notifications on every update; keep one copy.
            if (store.isRepeat(key, title, text)) return
            val row = store.insert(key, packageName, appName, title, text, postTime)

            sendEvent(NotificationModule.rowToMap(row))

            // Alert the user in the status bar too, so a capture is visible without
            // the dashboard being open.
            CaptureNotifier.postCaptured(applicationContext, key, appName, title, text)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to store notification", e)
        }
    }

    /**
     * The system can unbind the listener (process killed, app updated, memory
     * pressure). Ask to be rebound so capture resumes without the user having to
     * toggle Notification Access off and on.
     */
    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        try {
            requestRebind(ComponentName(this, NotificationListenerService::class.java))
        } catch (e: Exception) {
            Log.w(TAG, "requestRebind failed", e)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        // Not used here, but available if you want to emit removal events too.
    }

    /** Resolve a human-readable app label from a package name. */
    private fun resolveAppName(packageName: String): String {
        return try {
            val pm = applicationContext.packageManager
            val info = pm.getApplicationInfo(packageName, 0)
            pm.getApplicationLabel(info).toString()
        } catch (e: PackageManager.NameNotFoundException) {
            packageName
        }
    }

    /**
     * Emit the event to JS. The ReactContext is obtained from the module holder,
     * which is populated when React Native initializes the NotificationModule.
     */
    private fun sendEvent(payload: WritableMap) {
        val reactContext = NotificationModule.reactContext
        if (reactContext == null || !reactContext.hasActiveReactInstance()) {
            // Not lost: the row is already in NotificationStore and JS reloads
            // history from there on start / foreground.
            Log.d(TAG, "React context not running; notification stored for later")
            return
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(EVENT_NAME, payload)
    }
}
