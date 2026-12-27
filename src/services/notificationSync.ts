/**
 * Pushes locally captured notifications to the backend.
 *
 * The native history store is the source of truth and tracks a `synced` flag
 * per row. This module reads unsynced rows, sends them in batches, and marks
 * them synced only after the server confirms. Every failure is silent: rows
 * stay unsynced and are retried on the next trigger (app start, foreground,
 * new capture). Sync never blocks the UI and never deletes local history.
 */
import {ApiError, apiService} from './api';
import {
  AppNotification,
  getUnsyncedHistory,
  hasNativeHistory,
  markHistorySynced,
} from '../native/NotificationListener';

/** Server-side maximum items per /notifications/batch call. */
const BATCH_SIZE = 100;
/** Upper bound per run so a huge backlog cannot keep the radio busy forever. */
const MAX_BATCHES_PER_RUN = 10;
/** Coalesces bursts of captures into one request. */
const DEFAULT_DELAY_MS = 5000;

let running = false;
let rerunRequested = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function toPayload(row: AppNotification) {
  return {
    packageName: row.packageName,
    appName: row.appName,
    title: row.title,
    text: row.text,
    postTime: row.postTime,
  };
}

/**
 * A 422 on a batch means at least one row is invalid. Send rows one at a time
 * so the good ones get through; rows the server rejects as invalid are marked
 * done so they cannot block the queue forever (they stay in local history).
 * Returns false if a transient error means we should stop and retry later.
 */
async function sendIndividually(rows: AppNotification[]): Promise<boolean> {
  const done: number[] = [];
  let ok = true;
  for (const row of rows) {
    try {
      await apiService.saveNotification(toPayload(row));
      done.push(row.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        done.push(row.id);
        continue;
      }
      ok = false;
      break;
    }
  }
  await markHistorySynced(done);
  return ok;
}

/** Runs one sync pass now. Safe to call concurrently; overlapping calls coalesce. */
export async function syncNotifications(): Promise<void> {
  if (!hasNativeHistory() || !apiService.getToken()) {
    return;
  }
  if (running) {
    rerunRequested = true;
    return;
  }
  running = true;
  try {
    for (let i = 0; i < MAX_BATCHES_PER_RUN; i++) {
      if (!apiService.getToken()) {
        break; // Logged out mid-run.
      }
      const rows = await getUnsyncedHistory(BATCH_SIZE);
      if (rows.length === 0) {
        break;
      }
      try {
        // success:true means stored (or already stored); `saved` may be 0 on a retry.
        await apiService.saveNotificationsBatch(rows.map(toPayload));
        await markHistorySynced(rows.map(r => r.id));
      } catch (error) {
        if (error instanceof ApiError && error.status === 422) {
          if (!(await sendIndividually(rows))) {
            break;
          }
        } else {
          break; // Offline, timeout, 5xx or 401: leave unsynced, retry later.
        }
      }
      if (rows.length < BATCH_SIZE) {
        break;
      }
    }
  } catch (error) {
    // Never surface sync errors; the rows are retried on the next trigger.
    if (__DEV__) {
      console.log('Notification sync deferred:', error);
    }
  } finally {
    running = false;
    if (rerunRequested) {
      rerunRequested = false;
      scheduleSync();
    }
  }
}

/** Debounced sync trigger. */
export function scheduleSync(delayMs: number = DEFAULT_DELAY_MS): void {
  if (timer) {
    clearTimeout(timer);
  }
  timer = setTimeout(() => {
    timer = null;
    syncNotifications();
  }, delayMs);
}

/** Drops any pending trigger (used on logout). */
export function cancelScheduledSync(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}
