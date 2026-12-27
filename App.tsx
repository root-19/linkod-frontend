import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  SafeAreaView,
  StyleSheet,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';
import AppFilterScreen from './src/screens/AppFilterScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import RewardsScreen from './src/screens/RewardsScreen';
import MessengerScreen from './src/screens/MessengerScreen';
import {
  AppNotification,
  HISTORY_LIMIT,
  addNotificationListener,
  clearHistory,
  getHistory,
  hasNativeHistory,
  importLegacyHistory,
} from './src/native/NotificationListener';
import {User, apiService} from './src/services/api';
import {
  cancelScheduledSync,
  scheduleSync,
} from './src/services/notificationSync';
import {colors} from './src/theme';

/**
 * Lightweight state-based navigation (no external nav library required).
 *
 * Login is the entry point; signing in or registering lands on the App Monitor,
 * which hosts the Apps and Notifications tabs. A stored session skips Login.
 */
type Screen =
  | 'login'
  | 'register'
  | 'appFilter'
  | 'settings'
  | 'rewards'
  | 'messenger';

/**
 * Where older builds kept history in JS. Imported into the native store once
 * and then removed.
 */
const LEGACY_STORAGE_KEY = 'notifications';

/** Ids for rows that did not come from the native store (legacy fallback). */
let nextSyntheticId = -1;
function withId(n: AppNotification): AppNotification {
  return typeof n.id === 'number' ? n : {...n, id: nextSyntheticId--};
}

/**
 * Moves the old AsyncStorage history into the native store. If that is not
 * possible (native build without the store, or the import fails) the entries
 * are returned so they can still be shown, and the key is kept for a retry.
 */
async function migrateLegacyHistory(): Promise<AppNotification[]> {
  let legacy: AppNotification[] = [];
  try {
    const stored = await AsyncStorage.getItem(LEGACY_STORAGE_KEY);
    if (!stored) {
      return [];
    }
    const parsed = JSON.parse(stored);
    legacy = Array.isArray(parsed) ? parsed : [];
    if (legacy.length === 0) {
      await AsyncStorage.removeItem(LEGACY_STORAGE_KEY);
      return [];
    }
    if (hasNativeHistory()) {
      // Stored newest first; import oldest first so ids ascend with time.
      await importLegacyHistory([...legacy].reverse());
      await AsyncStorage.removeItem(LEGACY_STORAGE_KEY);
      return [];
    }
  } catch (error) {
    console.warn(
      'Legacy history import failed; will retry next launch:',
      error,
    );
  }
  return legacy.map(withId);
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('login');
  // True while the stored session is read, so Login does not flash on start.
  const [booting, setBooting] = useState(true);

  // History lives here (not in the Dashboard) so it survives navigating between
  // screens. The native store is the source of truth; this is a view of it.
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [user, setUser] = useState<User | null>(null);
  // Legacy entries that could not be imported into the native store.
  const legacyRef = useRef<AppNotification[]>([]);

  const refreshHistory = useCallback(async () => {
    try {
      const rows = hasNativeHistory() ? await getHistory(HISTORY_LIMIT, 0) : [];
      setNotifications(prev => {
        // Keep live events that arrived while the query was in flight.
        const ids = new Set(rows.map(r => r.id));
        const maxId = rows.reduce((max, r) => Math.max(max, r.id), 0);
        const newer = prev.filter(n => n.id > maxId && !ids.has(n.id));
        return [...newer, ...rows, ...legacyRef.current];
      });
    } catch (error) {
      console.warn('Failed to load notification history:', error);
    }
  }, []);

  // Restore the session and load history once on app start.
  useEffect(() => {
    apiService.setUnauthorizedHandler(() => {
      // Token revoked or expired. History and toggles stay on the device.
      cancelScheduledSync();
      setUser(null);
      setScreen('login');
    });

    (async () => {
      const session = await apiService.restoreSession();
      if (session) {
        setUser(session.user);
        setScreen('appFilter');
      }
      setBooting(false);

      legacyRef.current = await migrateLegacyHistory();
      await refreshHistory();

      if (session) {
        try {
          // Validate the cached token. A 401 logs out via the handler above;
          // a network failure keeps the cached session so offline launch works.
          const me = await apiService.getMe();
          if (me.user) {
            setUser(me.user);
            apiService.updateStoredUser(me.user);
          }
        } catch {
          // Offline or server error: keep the cached session.
        }
        scheduleSync(0);
      }
    })();

    return () => apiService.setUnauthorizedHandler(null);
  }, [refreshHistory]);

  // Subscribe to live captures for the whole app lifetime. Each event is a row
  // the native service already saved, so it only needs merging into the view.
  useEffect(() => {
    const unsubscribe = addNotificationListener(event => {
      const row = withId(event);
      setNotifications(prev =>
        prev.some(n => n.id === row.id)
          ? prev
          : [row, ...prev].slice(0, HISTORY_LIMIT),
      );
      scheduleSync();
    });
    return unsubscribe;
  }, []);

  // Captures made while the app was in the background or closed are in the
  // native store; reload them (and push to the backend) on returning.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refreshHistory();
        scheduleSync(0);
      }
    });
    return () => sub.remove();
  }, [refreshHistory]);

  // Android back: sub-screens return to the App Monitor instead of exiting.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      switch (screen) {
        case 'rewards':
        case 'messenger':
        case 'settings':
          setScreen('appFilter');
          return true;
        case 'register':
          setScreen('login');
          return true;
        default:
          return false;
      }
    });
    return () => sub.remove();
  }, [screen]);

  const clearNotifications = useCallback(async () => {
    await clearHistory();
    legacyRef.current = [];
    await AsyncStorage.removeItem(LEGACY_STORAGE_KEY).catch(() => {});
    setNotifications([]);
  }, []);

  const handleAuthenticated = useCallback((userData: User) => {
    setUser(userData);
    setScreen('appFilter');
    scheduleSync(0);
  }, []);

  // Logging out forgets the session only; history and toggles are kept.
  const handleLogout = useCallback(() => {
    cancelScheduledSync();
    apiService.logout();
    setUser(null);
    setScreen('login');
  }, []);

  const handleAccountDeleted = useCallback(() => {
    cancelScheduledSync();
    setUser(null);
    setScreen('login');
  }, []);

  const renderScreen = () => {
    switch (screen) {
      case 'register':
        return (
          <RegisterScreen
            onRegisterSuccess={handleAuthenticated}
            onBack={() => setScreen('login')}
          />
        );
      case 'appFilter':
        return (
          <AppFilterScreen
            onOpenSettings={() => setScreen('settings')}
            onOpenRewards={() => setScreen('rewards')}
            onOpenMessenger={() => setScreen('messenger')}
            notifications={notifications}
            onClearNotifications={clearNotifications}
            onRefreshNotifications={refreshHistory}
          />
        );
      case 'rewards':
        return <RewardsScreen onBack={() => setScreen('appFilter')} />;
      case 'messenger':
        return (
          <MessengerScreen
            onBack={() => setScreen('appFilter')}
            notifications={notifications}
          />
        );
      case 'settings':
        return (
          <SettingsScreen
            user={user}
            onLogout={handleLogout}
            onAccountDeleted={handleAccountDeleted}
            onBack={() => setScreen('appFilter')}
          />
        );
      case 'login':
      default:
        return (
          <LoginScreen
            onLoginSuccess={handleAuthenticated}
            // Login is the entry point, so this link goes forward to sign-up
            // rather than back to a preceding screen.
            onBack={() => setScreen('register')}
          />
        );
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      {booting ? (
        <View style={styles.boot}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        renderScreen()
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
