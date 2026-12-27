import React, {useCallback, useEffect, useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  AppState,
  RefreshControl,
  Image,
  Alert,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import {colors, spacing} from '../theme';
import {
  AppNotification,
  isNotificationAccessEnabled,
  openNotificationAccessSettings,
  getAppIcon,
  openNotification,
} from '../native/NotificationListener';
import {formatPostTime} from '../utils/formatTime';

type Props = {
  /** Notifications are owned by App.tsx so they persist across navigation. */
  notifications: AppNotification[];
  /** Wipes the persistent history; the user is asked to confirm first. */
  onClearNotifications: () => Promise<void> | void;
  /** Reloads history from the native store (pull-to-refresh). */
  onRefresh?: () => Promise<void> | void;
  /** Unused when embedded -- the Apps tab is already one tap away. */
  onOpenFilter?: () => void;
  /**
   * True when rendered inside the App Monitor's Notifications tab, which
   * already provides a title, counters and the tab bar. Suppresses this
   * screen's own header so the two do not stack.
   */
  embedded?: boolean;
};

/**
 * Main dashboard.
 *  1. Checks the "Notification access" permission and prompts the user to enable
 *     it through Android settings when it is missing.
 *  2. Renders the capture history owned by App.tsx (loaded from the native
 *     store and kept live via the "onNotificationReceived" event). History is
 *     shown regardless of which apps are enabled now -- filtering happens at
 *     capture time only.
 */
export default function NotificationDashboard({
  notifications,
  onClearNotifications,
  onRefresh,
  onOpenFilter,
  embedded = false,
}: Props) {
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [appIcons, setAppIcons] = useState<Record<string, string | null>>({});

  // Re-check permission on mount and whenever the app returns to foreground
  // (the user may have just toggled it in Settings).
  const checkPermission = useCallback(async () => {
    const granted = await isNotificationAccessEnabled();
    setHasPermission(granted);
  }, []);

  // Android 13+ gates posting notifications behind a runtime grant. Without it
  // the native CaptureNotifier silently no-ops, so ask once on mount.
  useEffect(() => {
    if (Platform.OS !== 'android' || Platform.Version < 33) {
      return;
    }
    PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    ).catch(error =>
      console.error('POST_NOTIFICATIONS request failed:', error),
    );
  }, []);

  useEffect(() => {
    checkPermission();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        checkPermission();
      }
    });
    return () => sub.remove();
  }, [checkPermission]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([checkPermission(), onRefresh?.()]);
    } finally {
      setRefreshing(false);
    }
  }, [checkPermission, onRefresh]);

  // Clearing now wipes persistent history, so confirm first.
  const handleClear = useCallback(() => {
    Alert.alert(
      'Clear history',
      'Delete all captured notifications from this device? This cannot be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            try {
              await onClearNotifications();
            } catch {
              Alert.alert('Error', 'Failed to clear history.');
            }
          },
        },
      ],
    );
  }, [onClearNotifications]);

  // Lazily fetch and cache the launcher icon for any package we haven't seen yet.
  useEffect(() => {
    const missing = notifications
      .map(n => n.packageName)
      .filter(pkg => pkg && !(pkg in appIcons));
    const unique = Array.from(new Set(missing));
    if (unique.length === 0) {
      return;
    }
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        unique.map(async pkg => [pkg, await getAppIcon(pkg)] as const),
      );
      if (!cancelled) {
        setAppIcons(prev => {
          const next = {...prev};
          for (const [pkg, icon] of entries) {
            next[pkg] = icon;
          }
          return next;
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notifications, appIcons]);

  // Tapping a captured entry reopens the source app. The native side prefers the
  // notification's original tap target and falls back to the launcher activity.
  const handleOpen = useCallback(async (item: AppNotification) => {
    try {
      await openNotification(item);
    } catch (error: any) {
      const label = item.appName || item.packageName;
      Alert.alert(
        'Cannot open app',
        error?.code === 'NO_LAUNCH_INTENT'
          ? `${label} has no screen that can be opened from here.`
          : `Failed to open ${label}.`,
      );
    }
  }, []);

  const renderItem = useCallback(
    ({item}: {item: AppNotification}) => {
      const icon = appIcons[item.packageName];
      return (
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.7}
          onPress={() => handleOpen(item)}>
          <View style={styles.cardHeader}>
            {icon ? (
              <Image source={{uri: icon}} style={styles.appIcon} />
            ) : (
              <View style={styles.appIconPlaceholder}>
                <Text style={styles.appIconText}>
                  {(item.appName || item.packageName).charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
            <Text style={styles.appName} numberOfLines={1}>
              {item.appName || item.packageName}
            </Text>
            <Text style={styles.time}>{formatPostTime(item.postTime)}</Text>
          </View>
          {!!item.title && <Text style={styles.cardTitle}>{item.title}</Text>}
          {!!item.text && <Text style={styles.cardText}>{item.text}</Text>}
        </TouchableOpacity>
      );
    },
    [appIcons, handleOpen],
  );

  // ---- Permission gate -----------------------------------------------------
  // Full-screen only when there is nothing to show; otherwise history stays
  // visible with a banner, since revoking access must not hide past captures.
  if (hasPermission === false && notifications.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.gateTitle}>Notification access required</Text>
        <Text style={styles.gateText}>
          To capture notifications from other apps, enable Notification Access
          for this app in system settings.
        </Text>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={openNotificationAccessSettings}>
          <Text style={styles.primaryText}>Open settings</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.linkBtn} onPress={checkPermission}>
          <Text style={styles.linkText}>I've enabled it - re-check</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ---- Dashboard -----------------------------------------------------------
  return (
    <View style={styles.container}>
      {hasPermission === false && (
        <TouchableOpacity
          style={styles.accessBanner}
          onPress={openNotificationAccessSettings}>
          <Text style={styles.accessBannerText}>
            Notification access is off -- nothing new is being captured. Tap to
            open settings.
          </Text>
        </TouchableOpacity>
      )}
      {embedded ? (
        notifications.length > 0 && (
          <View style={styles.embeddedBar}>
            <Text style={styles.subtitle}>{notifications.length} captured</Text>
            <TouchableOpacity onPress={handleClear}>
              <Text style={styles.clear}>Clear</Text>
            </TouchableOpacity>
          </View>
        )
      ) : (
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Notifications</Text>
            <Text style={styles.subtitle}>{notifications.length} captured</Text>
          </View>
          <View style={styles.headerActions}>
            {!!onOpenFilter && (
              <TouchableOpacity onPress={onOpenFilter} style={styles.filterBtn}>
                <Text style={styles.filterText}>Filter</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={handleClear}>
              <Text style={styles.clear}>Clear</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <FlatList
        data={notifications}
        keyExtractor={item => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={
          notifications.length === 0
            ? styles.emptyContainer
            : styles.listContent
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.muted}
          />
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.emptyTitle}>Waiting for notifications…</Text>
            <Text style={styles.gateText}>
              Notifications from the apps you enable in the Apps tab appear here
              while monitoring is on.
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  center: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  // Compact stand-in for `header` when embedded in the App Monitor's tab.
  embeddedBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  title: {
    color: colors.primaryText,
    fontSize: 26,
    fontWeight: '800',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 14,
    marginTop: 2,
  },
  filterBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  clear: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: '600',
  },
  accessBanner: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    padding: spacing.md,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.surface,
  },
  accessBannerText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    padding: spacing.md,
  },
  emptyContainer: {
    flexGrow: 1,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  appIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
    marginRight: spacing.sm,
  },
  appIconPlaceholder: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  appIconText: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '700',
  },
  appName: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
    marginRight: spacing.sm,
  },
  time: {
    color: colors.muted,
    fontSize: 12,
  },
  cardTitle: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 2,
  },
  cardText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 19,
  },
  gateTitle: {
    color: colors.primaryText,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: spacing.sm,
  },
  gateText: {
    color: colors.muted,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: spacing.lg,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    borderRadius: 14,
    alignItems: 'center',
  },
  primaryText: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '700',
  },
  linkBtn: {
    marginTop: spacing.md,
  },
  linkText: {
    color: colors.muted,
    fontSize: 15,
  },
});
