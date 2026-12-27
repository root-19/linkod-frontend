import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Image,
} from 'react-native';
import {colors, spacing} from '../theme';
import {
  AppNotification,
  getAppIcon,
  openNotification,
} from '../native/NotificationListener';
import {formatPostTime} from '../utils/formatTime';

type Props = {
  onBack: () => void;
  notifications: AppNotification[];
};

/**
 * Landing page behind the Messenger tab in the App Monitor's bottom nav.
 *
 * There is no chat backend, so rather than show an empty shell this narrows the
 * already-captured notifications down to messaging apps. Tapping a row opens
 * the conversation in the source app, same as the Notifications tab.
 */

/**
 * Package allowlist used to decide what counts as a "message".
 *
 * A heuristic, not an exhaustive list -- add packages here as needed. Matching
 * on package rather than notification content keeps it predictable.
 */
const MESSAGING_PACKAGES = new Set([
  'com.facebook.orca',
  'com.facebook.mlite',
  'com.whatsapp',
  'com.whatsapp.w4b',
  'org.telegram.messenger',
  'com.viber.voip',
  'com.instagram.android',
  'com.discord',
  'com.google.android.apps.messaging',
  'com.samsung.android.messaging',
  'com.android.mms',
  'com.skype.raider',
  'jp.naver.line.android',
  'com.tencent.mm',
  'com.imo.android.imoim',
  'com.snapchat.android',
  'com.microsoft.teams',
  'com.Slack',
  'com.twitter.android',
  'com.linkedin.android',
]);

export default function MessengerScreen({onBack, notifications}: Props) {
  const [appIcons, setAppIcons] = useState<Record<string, string | null>>({});

  // Memoised so the icon effect below keys off a stable reference instead of a
  // fresh array on every render.
  const messages = useMemo(
    () => notifications.filter(n => MESSAGING_PACKAGES.has(n.packageName)),
    [notifications],
  );

  // Lazily fetch and cache launcher icons for the packages on screen.
  useEffect(() => {
    const missing = messages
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
  }, [messages, appIcons]);

  const handleOpen = useCallback(async (item: AppNotification) => {
    try {
      await openNotification(item);
    } catch (error) {
      // Opening is best-effort here; the Notifications tab surfaces the detail.
      console.error('Failed to open conversation:', error);
    }
  }, []);

  const renderItem = useCallback(
    ({item}: {item: AppNotification}) => {
      const icon = appIcons[item.packageName];
      return (
        <TouchableOpacity
          style={styles.row}
          activeOpacity={0.7}
          onPress={() => handleOpen(item)}>
          {icon ? (
            <Image source={{uri: icon}} style={styles.avatar} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarText}>
                {(item.title || item.appName || '?').charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.rowBody}>
            <View style={styles.rowTop}>
              <Text style={styles.sender} numberOfLines={1}>
                {item.title || item.appName}
              </Text>
              <Text style={styles.time}>{formatPostTime(item.postTime)}</Text>
            </View>
            <Text style={styles.preview} numberOfLines={1}>
              {item.text || 'No preview'}
            </Text>
            <Text style={styles.source} numberOfLines={1}>
              {item.appName}
            </Text>
          </View>
        </TouchableOpacity>
      );
    },
    [appIcons, handleOpen],
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack}>
          <Text style={styles.backBtn}>←</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Messenger</Text>
        <View style={styles.placeholder} />
      </View>

      <FlatList
        data={messages}
        keyExtractor={item => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={
          messages.length === 0 ? styles.emptyContainer : styles.listContent
        }
        ListHeaderComponent={
          messages.length > 0 ? (
            <Text style={styles.count}>
              {messages.length} captured from messaging apps
            </Text>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.emptyIcon}>✉</Text>
            <Text style={styles.emptyTitle}>No messages captured</Text>
            <Text style={styles.emptyText}>
              Messages from apps like Messenger, WhatsApp and Telegram appear
              here once they are enabled in the Apps tab, monitoring is on, and
              a notification arrives.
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
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  backBtn: {
    color: colors.primary,
    fontSize: 24,
    fontWeight: '600',
  },
  title: {
    color: colors.primaryText,
    fontSize: 20,
    fontWeight: '800',
  },
  placeholder: {
    width: 24,
  },
  listContent: {
    padding: spacing.md,
  },
  emptyContainer: {
    flexGrow: 1,
  },
  count: {
    color: colors.muted,
    fontSize: 13,
    marginBottom: spacing.sm,
    marginLeft: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: spacing.md,
  },
  avatarPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  avatarText: {
    color: colors.primaryText,
    fontSize: 18,
    fontWeight: '700',
  },
  rowBody: {
    flex: 1,
  },
  rowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sender: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
    marginRight: spacing.sm,
  },
  time: {
    color: colors.muted,
    fontSize: 12,
  },
  preview: {
    color: colors.text,
    fontSize: 14,
    marginTop: 2,
  },
  source: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 2,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  emptyIcon: {
    fontSize: 44,
    color: colors.muted,
    marginBottom: spacing.md,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: spacing.sm,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 21,
  },
});
