import React, {useCallback, useEffect, useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Image,
  AppState,
} from 'react-native';
import {colors, spacing} from '../theme';
import {
  AppInfo,
  AppNotification,
  getInstalledApps,
  getEnabledApps,
  setEnabledApps,
  isNotificationAccessEnabled,
  isMonitoringEnabled,
  setMonitoringEnabled,
} from '../native/NotificationListener';
import NotificationDashboard from './NotificationDashboard';

type Props = {
  onOpenSettings: () => void;
  onOpenRewards: () => void;
  onOpenMessenger: () => void;
  /** Owned by App.tsx so the list survives tab and screen changes. */
  notifications: AppNotification[];
  onClearNotifications: () => Promise<void> | void;
  onRefreshNotifications: () => Promise<void> | void;
};

type AppWithEnabled = AppInfo & {enabled: boolean};

type Tab = 'apps' | 'notifications';

export default function AppFilterScreen({
  onOpenSettings,
  onOpenRewards,
  onOpenMessenger,
  notifications,
  onClearNotifications,
  onRefreshNotifications,
}: Props) {
  const [allApps, setAllApps] = useState<AppWithEnabled[]>([]);
  const [filteredApps, setFilteredApps] = useState<AppWithEnabled[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('apps');
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);
  // Master switch, persisted natively (default on).
  const [monitoring, setMonitoring] = useState(true);

  // Access and the master switch can change outside this screen (system
  // settings), so they are re-read whenever the app returns to the foreground.
  const loadStatus = useCallback(async () => {
    try {
      const [access, monitoringOn] = await Promise.all([
        isNotificationAccessEnabled(),
        isMonitoringEnabled(),
      ]);
      setHasAccess(access);
      setMonitoring(monitoringOn);
    } catch (error) {
      console.error('Failed to load monitoring status:', error);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        loadStatus();
      }
    });
    return () => sub.remove();
  }, [loadStatus]);

  const loadApps = useCallback(async () => {
    try {
      setLoading(true);
      const [installed, enabled] = await Promise.all([
        getInstalledApps(),
        getEnabledApps(),
      ]);

      const enabledSet = new Set(enabled);
      const appsWithStatus = installed.map(app => ({
        ...app,
        enabled: enabledSet.has(app.packageName),
      }));

      // Sort alphabetically by app name
      appsWithStatus.sort((a, b) => a.appName.localeCompare(b.appName));

      setAllApps(appsWithStatus);
      setFilteredApps(appsWithStatus);
    } catch (error) {
      console.error('Failed to load apps:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  useEffect(() => {
    if (searchQuery.trim() === '') {
      setFilteredApps(allApps);
    } else {
      const query = searchQuery.toLowerCase();
      setFilteredApps(
        allApps.filter(
          app =>
            app.appName.toLowerCase().includes(query) ||
            app.packageName.toLowerCase().includes(query),
        ),
      );
    }
  }, [searchQuery, allApps]);

  // Saves the selection natively; only the enabled packages are captured.
  const saveSelection = useCallback(
    async (updatedApps: AppWithEnabled[], previousApps: AppWithEnabled[]) => {
      setSaving(true);
      setAllApps(updatedApps);
      try {
        await setEnabledApps(
          updatedApps.filter(app => app.enabled).map(app => app.packageName),
        );
      } catch (error) {
        console.error('Failed to save enabled apps:', error);
        // Revert on error
        setAllApps(previousApps);
      } finally {
        setSaving(false);
      }
    },
    [],
  );

  const toggleApp = useCallback(
    (packageName: string) =>
      saveSelection(
        allApps.map(app =>
          app.packageName === packageName
            ? {...app, enabled: !app.enabled}
            : app,
        ),
        allApps,
      ),
    [allApps, saveSelection],
  );

  // Enable/disable everything currently listed (respects the search filter).
  const setVisibleApps = useCallback(
    (enabled: boolean) => {
      const visible = new Set(filteredApps.map(app => app.packageName));
      saveSelection(
        allApps.map(app =>
          visible.has(app.packageName) ? {...app, enabled} : app,
        ),
        allApps,
      );
    },
    [allApps, filteredApps, saveSelection],
  );

  const toggleMonitoring = useCallback(async () => {
    const next = !monitoring;
    setMonitoring(next);
    try {
      await setMonitoringEnabled(next);
    } catch (error) {
      console.error('Failed to save monitoring switch:', error);
      setMonitoring(!next);
    }
  }, [monitoring]);

  const renderItem = useCallback(
    ({item}: {item: AppWithEnabled}) => (
      <TouchableOpacity
        style={styles.appItem}
        onPress={() => toggleApp(item.packageName)}
        disabled={saving}>
        <View style={styles.appInfo}>
          {item.icon ? (
            <Image source={{uri: item.icon}} style={styles.iconImage} />
          ) : (
            <View style={styles.iconPlaceholder}>
              <Text style={styles.iconText}>
                {item.appName.charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.appText}>
            <Text style={styles.appName} numberOfLines={1}>
              {item.appName}
            </Text>
            <Text style={styles.packageName} numberOfLines={1}>
              {item.packageName}
            </Text>
            {item.enabled &&
              (monitoring ? (
                <Text style={styles.monitoringText}>⚠ Monitoring enabled</Text>
              ) : (
                <Text style={styles.pausedText}>Selected (paused)</Text>
              ))}
          </View>
        </View>
        <View
          style={[
            styles.toggle,
            item.enabled ? styles.toggleEnabled : styles.toggleDisabled,
          ]}>
          <View
            style={[
              styles.toggleKnob,
              item.enabled
                ? styles.toggleKnobEnabled
                : styles.toggleKnobDisabled,
            ]}
          />
        </View>
      </TouchableOpacity>
    ),
    [toggleApp, saving, monitoring],
  );

  const enabledCount = allApps.filter(app => app.enabled).length;

  let monitoringSubtitle: string;
  if (!monitoring) {
    monitoringSubtitle =
      'Paused. Nothing is captured; history and app selections are kept.';
  } else if (loading) {
    monitoringSubtitle = 'Loading selected apps...';
  } else if (enabledCount === 0) {
    monitoringSubtitle =
      'No apps selected. Enable apps below to start capturing.';
  } else {
    monitoringSubtitle = `Capturing notifications from ${enabledCount} ${
      enabledCount === 1 ? 'app' : 'apps'
    }.`;
  }

  return (
    <View style={styles.container}>
      {/* No back arrow: this is the root screen once signed in. */}
      <View style={styles.header}>
        <Text style={styles.title}>App Monitor</Text>
      </View>

      <TouchableOpacity
        style={[
          styles.masterCard,
          monitoring ? styles.masterCardOn : styles.masterCardOff,
        ]}
        activeOpacity={0.8}
        onPress={toggleMonitoring}
        accessibilityRole="switch"
        accessibilityState={{checked: monitoring}}>
        <View style={styles.masterText}>
          <Text style={styles.masterTitle}>
            Monitoring {monitoring ? 'ON' : 'OFF'}
          </Text>
          <Text style={styles.masterSubtitle}>{monitoringSubtitle}</Text>
        </View>
        <View
          style={[
            styles.toggle,
            monitoring ? styles.toggleEnabled : styles.toggleDisabled,
          ]}>
          <View
            style={[
              styles.toggleKnob,
              monitoring ? styles.toggleKnobEnabled : styles.toggleKnobDisabled,
            ]}
          />
        </View>
      </TouchableOpacity>

      <View style={styles.tabsContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'apps' && styles.tabActive]}
          onPress={() => setActiveTab('apps')}>
          <Text
            style={[
              styles.tabText,
              activeTab === 'apps' && styles.tabTextActive,
            ]}>
            Apps ({allApps.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.tab,
            activeTab === 'notifications' && styles.tabActive,
          ]}
          onPress={() => setActiveTab('notifications')}>
          <Text
            style={[
              styles.tabText,
              activeTab === 'notifications' && styles.tabTextActive,
            ]}>
            Notifications ({notifications.length})
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.countersContainer}>
        <View style={styles.counterItem}>
          <Text style={styles.counterValue}>{allApps.length}</Text>
          <Text style={styles.counterLabel}>Apps</Text>
        </View>
        <View style={styles.counterItem}>
          <Text style={styles.counterValue}>{enabledCount}</Text>
          <Text style={styles.counterLabel}>Selected</Text>
        </View>
        <View style={styles.counterItem}>
          <Text style={styles.counterValue}>{notifications.length}</Text>
          <Text style={styles.counterLabel}>Captured</Text>
        </View>
        <View style={styles.counterItem}>
          <Text
            style={[
              styles.counterValue,
              hasAccess ? styles.counterValueSuccess : styles.counterValueError,
            ]}>
            {hasAccess ? 'ON' : 'OFF'}
          </Text>
          <Text style={styles.counterLabel}>Access</Text>
        </View>
      </View>

      {activeTab === 'apps' ? (
        <>
          <View style={styles.searchContainer}>
            <TextInput
              style={styles.searchInput}
              placeholder="Search apps..."
              placeholderTextColor={colors.muted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            <View style={styles.bulkRow}>
              <TouchableOpacity
                style={styles.bulkBtn}
                onPress={() => setVisibleApps(true)}
                disabled={saving || loading || filteredApps.length === 0}>
                <Text style={styles.bulkText}>
                  {searchQuery.trim() ? 'Enable shown' : 'Enable all'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.bulkBtn}
                onPress={() => setVisibleApps(false)}
                disabled={saving || loading || filteredApps.length === 0}>
                <Text style={styles.bulkText}>
                  {searchQuery.trim() ? 'Disable shown' : 'Disable all'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.loadingText}>Loading apps...</Text>
            </View>
          ) : (
            <FlatList
              data={filteredApps}
              keyExtractor={item => item.packageName}
              renderItem={renderItem}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                <View style={styles.center}>
                  <Text style={styles.emptyText}>No apps found</Text>
                </View>
              }
            />
          )}
        </>
      ) : (
        <NotificationDashboard
          notifications={notifications}
          onClearNotifications={onClearNotifications}
          onRefresh={onRefreshNotifications}
          embedded
        />
      )}

      <View style={styles.bottomNav}>
        <TouchableOpacity style={styles.navItem}>
          <Text style={[styles.navIcon, styles.navIconActive]}>⌂</Text>
          <Text style={[styles.navLabel, styles.navLabelActive]}>Home</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={onOpenRewards}>
          <Text style={styles.navIcon}>★</Text>
          <Text style={styles.navLabel}>Rewards</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={onOpenMessenger}>
          <Text style={styles.navIcon}>✉</Text>
          <Text style={styles.navLabel}>Messenger</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={onOpenSettings}>
          <Text style={styles.navIcon}>⚙</Text>
          <Text style={styles.navLabel}>Settings</Text>
        </TouchableOpacity>
      </View>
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
  title: {
    color: colors.primaryText,
    fontSize: 20,
    fontWeight: '800',
  },
  masterCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  masterCardOn: {
    borderColor: colors.success,
  },
  masterCardOff: {
    borderColor: colors.danger,
  },
  masterText: {
    flex: 1,
    marginRight: spacing.md,
  },
  masterTitle: {
    color: colors.primaryText,
    fontSize: 17,
    fontWeight: '800',
  },
  masterSubtitle: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 2,
  },
  tabsContainer: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabActive: {
    borderBottomColor: colors.primary,
  },
  tabText: {
    color: colors.muted,
    fontSize: 16,
    fontWeight: '600',
  },
  tabTextActive: {
    color: colors.primary,
  },
  countersContainer: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    justifyContent: 'space-around',
  },
  counterItem: {
    alignItems: 'center',
  },
  counterValue: {
    color: colors.primaryText,
    fontSize: 20,
    fontWeight: '800',
  },
  counterValueSuccess: {
    color: colors.success,
  },
  counterValueError: {
    color: colors.danger,
  },
  counterLabel: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 2,
  },
  searchContainer: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  searchInput: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    color: colors.primaryText,
    fontSize: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bulkRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  bulkBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bulkText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    padding: spacing.md,
  },
  appItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  appInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  iconPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  iconImage: {
    width: 44,
    height: 44,
    borderRadius: 10,
    marginRight: spacing.md,
  },
  iconText: {
    color: colors.primaryText,
    fontSize: 18,
    fontWeight: '700',
  },
  appText: {
    flex: 1,
  },
  appName: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 2,
  },
  packageName: {
    color: colors.muted,
    fontSize: 12,
  },
  monitoringText: {
    color: colors.success,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  pausedText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  toggle: {
    width: 50,
    height: 28,
    borderRadius: 14,
    padding: 2,
    justifyContent: 'center',
  },
  toggleEnabled: {
    backgroundColor: colors.success,
  },
  toggleDisabled: {
    backgroundColor: colors.border,
  },
  toggleKnob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primaryText,
  },
  toggleKnobEnabled: {
    alignSelf: 'flex-end',
  },
  toggleKnobDisabled: {
    alignSelf: 'flex-start',
  },
  loadingText: {
    color: colors.muted,
    fontSize: 16,
    marginTop: spacing.md,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 16,
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: spacing.sm,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
  },
  navIcon: {
    fontSize: 22,
    color: colors.muted,
  },
  navIconActive: {
    color: colors.primary,
  },
  navLabel: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  navLabelActive: {
    color: colors.primary,
    fontWeight: '600',
  },
});
