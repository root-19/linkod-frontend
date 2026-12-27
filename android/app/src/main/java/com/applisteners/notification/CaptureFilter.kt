package com.applisteners.notification

import android.content.Context
import android.content.SharedPreferences

/**
 * Single source of truth for what gets captured, shared by the listener service
 * (which enforces it) and [NotificationModule] (which lets JS edit it).
 *
 * Semantics:
 *  - Master switch [KEY_MONITORING_ENABLED] (default ON). When OFF nothing is
 *    captured, but the per-app selection is left untouched so turning it back
 *    ON restores exactly what was selected before.
 *  - Per-app allowlist [KEY_ENABLED_APPS]. Only packages explicitly in the set
 *    are captured; an empty (or missing) set captures nothing.
 */
object CaptureFilter {

    private const val PREFS_NAME = "NotificationFilter"
    private const val KEY_ENABLED_APPS = "enabled_apps"
    private const val KEY_MONITORING_ENABLED = "monitoring_enabled"

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun isMonitoringEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_MONITORING_ENABLED, true)

    fun setMonitoringEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_MONITORING_ENABLED, enabled).apply()
    }

    /** Returns a copy: the set returned by SharedPreferences must not be mutated. */
    fun getEnabledApps(context: Context): Set<String> =
        prefs(context).getStringSet(KEY_ENABLED_APPS, null)?.toSet() ?: emptySet()

    fun setEnabledApps(context: Context, packages: Set<String>) {
        prefs(context).edit().putStringSet(KEY_ENABLED_APPS, HashSet(packages)).apply()
    }

    /** True only when monitoring is on AND this package was explicitly enabled. */
    fun shouldCapture(context: Context, packageName: String): Boolean =
        isMonitoringEnabled(context) && getEnabledApps(context).contains(packageName)
}
