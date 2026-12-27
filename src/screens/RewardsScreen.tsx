import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import {colors, spacing} from '../theme';

type Props = {
  onBack: () => void;
};

/**
 * Landing page behind the Rewards tab in the App Monitor's bottom nav.
 *
 * Scaffold only: there is no rewards endpoint in the Laravel backend, so the
 * balance is a literal 0 rather than invented data, and the page says so. Wire
 * the values up once /api/rewards exists.
 */
export default function RewardsScreen({onBack}: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack}>
          <Text style={styles.backBtn}>←</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Rewards</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}>
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Your balance</Text>
          <Text style={styles.balanceValue}>0</Text>
          <Text style={styles.balanceUnit}>points</Text>
        </View>

        <Text style={styles.sectionTitle}>Ways to earn</Text>

        <View style={styles.earnCard}>
          <Text style={styles.earnIcon}>🔔</Text>
          <View style={styles.earnBody}>
            <Text style={styles.earnTitle}>Keep monitoring on</Text>
            <Text style={styles.earnText}>
              Earn points for every day notification access stays enabled.
            </Text>
          </View>
        </View>

        <View style={styles.earnCard}>
          <Text style={styles.earnIcon}>📥</Text>
          <View style={styles.earnBody}>
            <Text style={styles.earnTitle}>Capture notifications</Text>
            <Text style={styles.earnText}>
              Points accumulate as monitored apps deliver notifications.
            </Text>
          </View>
        </View>

        <View style={styles.earnCard}>
          <Text style={styles.earnIcon}>⚙</Text>
          <View style={styles.earnBody}>
            <Text style={styles.earnTitle}>Add monitored apps</Text>
            <Text style={styles.earnText}>
              Grow your watchlist in the Apps tab to unlock higher tiers.
            </Text>
          </View>
        </View>

        <View style={styles.noticeCard}>
          <Text style={styles.noticeText}>
            Rewards are not connected to the backend yet, so the balance stays
            at zero. The earning rules above are placeholders.
          </Text>
        </View>
      </ScrollView>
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
  scrollView: {
    flex: 1,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xl * 2,
  },
  balanceCard: {
    backgroundColor: colors.primary,
    borderRadius: 16,
    paddingVertical: spacing.xl,
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  balanceLabel: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '600',
    opacity: 0.85,
  },
  balanceValue: {
    color: colors.primaryText,
    fontSize: 52,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  balanceUnit: {
    color: colors.primaryText,
    fontSize: 14,
    opacity: 0.85,
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  earnCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  earnIcon: {
    fontSize: 26,
    marginRight: spacing.md,
  },
  earnBody: {
    flex: 1,
  },
  earnTitle: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 2,
  },
  earnText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  noticeCard: {
    backgroundColor: colors.inputBg,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  noticeText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
});
