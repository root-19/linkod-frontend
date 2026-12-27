package com.applisteners.notification

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.applisteners.MainActivity
import com.applisteners.R

/**
 * Posts a status bar notification whenever this app captures one from another app,
 * so the user is alerted without having to open the dashboard.
 *
 * Kept separate from [NotificationListenerService] because the listener's job is
 * to observe and forward; this is the only place that writes notifications back
 * out to the system.
 */
object CaptureNotifier {

    private const val TAG = "CaptureNotifier"
    private const val CHANNEL_ID = "captured_notifications"
    private const val GROUP_KEY = "com.applisteners.CAPTURED"

    /**
     * Creates the channel if needed. Safe to call repeatedly -- the system
     * ignores a re-create for an existing id (user-tuned settings survive).
     */
    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.capture_channel_name),
            // DEFAULT rather than HIGH: these mirror notifications the user has
            // already been alerted to once, so they should not buzz a second time.
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = context.getString(R.string.capture_channel_description)
        }
        context.getSystemService(NotificationManager::class.java)
            ?.createNotificationChannel(channel)
    }

    /**
     * Mirrors a captured notification into our own channel.
     *
     * [key] is the source StatusBarNotification.key; it is hashed into the
     * notification id so that an app repeatedly updating one notification
     * (music position, download progress) replaces our entry instead of
     * stacking hundreds of copies.
     */
    fun postCaptured(
        context: Context,
        key: String,
        appName: String,
        title: String,
        text: String,
    ) {
        try {
            ensureChannel(context)

            // Tapping our mirror opens the dashboard. singleTask + CLEAR_TOP means
            // this reuses the existing instance rather than stacking activities.
            val openApp = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                key.hashCode(),
                openApp,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

            // Fall back to the app label when a notification carries no title, so
            // the entry is never blank.
            val shownTitle = title.ifBlank { appName }
            val shownText = text.ifBlank { context.getString(R.string.capture_fallback_text) }

            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(shownTitle)
                .setContentText(shownText)
                .setStyle(NotificationCompat.BigTextStyle().bigText(shownText))
                .setSubText(appName)
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .setGroup(GROUP_KEY)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setOnlyAlertOnce(true)
                .build()

            // POST_NOTIFICATIONS may be denied on Android 13+; notify() throws
            // SecurityException in that case, which must not kill the listener.
            NotificationManagerCompat.from(context).notify(key.hashCode(), notification)
        } catch (e: SecurityException) {
            Log.w(TAG, "POST_NOTIFICATIONS not granted; skipping mirror", e)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to post captured notification", e)
        }
    }
}
