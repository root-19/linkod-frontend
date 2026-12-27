/**
 * Typed wrapper around the native Kotlin `NotificationModule`.
 *
 * Capture filter (stored natively, enforced by the listener service):
 *   - isNotificationAccessEnabled(): Promise<boolean>
 *   - openNotificationAccessSettings(): void
 *   - getInstalledApps(): Promise<AppInfo[]>
 *   - setEnabledApps / getEnabledApps: only these packages are captured; an
 *     empty list captures nothing.
 *   - setMonitoringEnabled / isMonitoringEnabled: master switch (default on).
 *
 * History (persisted natively in SQLite, so captures made while the app is
 * closed are kept):
 *   - getHistory(limit, offset), getHistoryCount(), clearHistory(),
 *     deleteHistoryItem(id), getUnsyncedHistory(limit), markHistorySynced(ids),
 *     importLegacyHistory(items)
 *
 * The native service (`NotificationListenerService.kt`) stores each captured
 * notification, then emits "onNotificationReceived" through
 * RCTDeviceEventEmitter if the React app is running. We subscribe to those
 * events here for instant updates.
 */

import {
  NativeModules,
  NativeEventEmitter,
  DeviceEventEmitter,
} from 'react-native';

export type AppNotification = {
  /** Stable row id from the native history store. */
  id: number;
  /**
   * Android's StatusBarNotification.key. Used to look the original tap target
   * back up natively. Absent on entries captured before this field existed.
   */
  key?: string | null;
  /** Package name of the app that posted the notification, e.g. com.whatsapp */
  packageName: string;
  /** Human readable app label when resolvable, otherwise the package name */
  appName: string;
  /** Notification title (extras.title) */
  title: string;
  /** Notification body text (extras.text) */
  text: string;
  /** Epoch millis when the notification was posted */
  postTime: number;
  /** True once the row has been pushed to the backend. */
  synced?: boolean;
};

export type AppInfo = {
  packageName: string;
  appName: string;
  /** App launcher icon as a base64 PNG data URI, or null if unavailable */
  icon: string | null;
};

/** Matches NotificationStore.MAX_ROWS on the native side. */
export const HISTORY_LIMIT = 1000;

const {NotificationModule} = NativeModules;

if (!NotificationModule) {
  // Helpful warning during development if the native module isn't linked.
  console.warn(
    '[NotificationListener] Native module "NotificationModule" not found. ' +
      'Make sure the Android app was rebuilt after adding the Kotlin files.',
  );
}

const EVENT_NAME = 'onNotificationReceived';

/**
 * Subscribe to incoming notifications forwarded from the native side. Each
 * event is a row that has already been saved to native history.
 * Returns an unsubscribe function to be called on cleanup.
 */
export function addNotificationListener(
  handler: (notification: AppNotification) => void,
): () => void {
  // DeviceEventEmitter works for events sent via RCTDeviceEventEmitter on Android.
  const subscription = DeviceEventEmitter.addListener(EVENT_NAME, handler);
  return () => subscription.remove();
}

/** Returns true if the user has granted Notification Access to this app. */
export async function isNotificationAccessEnabled(): Promise<boolean> {
  if (!NotificationModule?.isNotificationAccessEnabled) {
    return false;
  }
  return NotificationModule.isNotificationAccessEnabled();
}

/** Opens the system "Notification access" settings screen. */
export function openNotificationAccessSettings(): void {
  NotificationModule?.openNotificationAccessSettings?.();
}

/** Returns a list of all installed apps on the device. */
export async function getInstalledApps(): Promise<AppInfo[]> {
  if (!NotificationModule?.getInstalledApps) {
    return [];
  }
  return NotificationModule.getInstalledApps();
}

/** Saves the list of app package names to capture. Empty = capture nothing. */
export async function setEnabledApps(enabledApps: string[]): Promise<void> {
  if (!NotificationModule?.setEnabledApps) {
    return;
  }
  return NotificationModule.setEnabledApps(enabledApps);
}

/** Returns the list of enabled app package names. */
export async function getEnabledApps(): Promise<string[]> {
  if (!NotificationModule?.getEnabledApps) {
    return [];
  }
  return NotificationModule.getEnabledApps();
}

/** Master switch. Off = nothing is captured; per-app selections are kept. */
export async function setMonitoringEnabled(enabled: boolean): Promise<void> {
  if (!NotificationModule?.setMonitoringEnabled) {
    return;
  }
  return NotificationModule.setMonitoringEnabled(enabled);
}

export async function isMonitoringEnabled(): Promise<boolean> {
  if (!NotificationModule?.isMonitoringEnabled) {
    return true;
  }
  return NotificationModule.isMonitoringEnabled();
}

/** True when the installed native build has the persistent history store. */
export function hasNativeHistory(): boolean {
  return !!NotificationModule?.getHistory;
}

/** Newest-first page of captured notifications. */
export async function getHistory(
  limit: number = HISTORY_LIMIT,
  offset: number = 0,
): Promise<AppNotification[]> {
  if (!NotificationModule?.getHistory) {
    return [];
  }
  return NotificationModule.getHistory(limit, offset);
}

export async function getHistoryCount(): Promise<number> {
  if (!NotificationModule?.getHistoryCount) {
    return 0;
  }
  return NotificationModule.getHistoryCount();
}

/** Permanently deletes all captured history on the device. */
export async function clearHistory(): Promise<void> {
  if (!NotificationModule?.clearHistory) {
    return;
  }
  return NotificationModule.clearHistory();
}

export async function deleteHistoryItem(id: number): Promise<boolean> {
  if (!NotificationModule?.deleteHistoryItem) {
    return false;
  }
  return NotificationModule.deleteHistoryItem(id);
}

/** Oldest-first rows that have not been pushed to the backend yet. */
export async function getUnsyncedHistory(
  limit: number,
): Promise<AppNotification[]> {
  if (!NotificationModule?.getUnsyncedHistory) {
    return [];
  }
  return NotificationModule.getUnsyncedHistory(limit);
}

export async function markHistorySynced(ids: number[]): Promise<void> {
  if (!NotificationModule?.markHistorySynced || ids.length === 0) {
    return;
  }
  return NotificationModule.markHistorySynced(ids);
}

/**
 * Imports entries older builds kept in AsyncStorage into the native store.
 * Pass oldest first. Resolves with the number of rows inserted.
 */
export async function importLegacyHistory(
  items: Array<Omit<AppNotification, 'id'>>,
): Promise<number> {
  if (!NotificationModule?.importLegacyHistory) {
    throw new Error(
      'importLegacyHistory is unavailable; rebuild the Android app.',
    );
  }
  return NotificationModule.importLegacyHistory(items);
}

/**
 * Opens the app a captured notification came from.
 *
 * Replays the notification's original tap target when it is still available, so
 * the source app opens on the exact screen it pointed to. Otherwise falls back
 * to that app's launcher activity.
 *
 * Resolves with which path was taken; rejects with NO_LAUNCH_INTENT when the
 * package has no launchable activity at all.
 */
export async function openNotification(
  notification: Pick<AppNotification, 'key' | 'packageName'>,
): Promise<'contentIntent' | 'launcher'> {
  if (!NotificationModule?.openNotification) {
    throw new Error(
      'openNotification is unavailable; rebuild the Android app.',
    );
  }
  return NotificationModule.openNotification(
    notification.key ?? null,
    notification.packageName,
  );
}

/** Returns the launcher icon for a single package as a base64 PNG data URI. */
export async function getAppIcon(packageName: string): Promise<string | null> {
  if (!NotificationModule?.getAppIcon) {
    return null;
  }
  return NotificationModule.getAppIcon(packageName);
}

// Exported in case a consumer prefers the NativeEventEmitter API.
export const notificationEmitter = NotificationModule
  ? new NativeEventEmitter(NotificationModule)
  : null;
