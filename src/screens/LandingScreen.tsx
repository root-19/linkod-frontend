import React from 'react';
import {View, Text, StyleSheet, TouchableOpacity, StatusBar} from 'react-native';
import {colors, spacing} from '../theme';

type Props = {
  onLogin: () => void;
  onRegister: () => void;
};

/** Welcome screen with Login / Register entry points. */
export default function LandingScreen({onLogin, onRegister}: Props) {
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.hero}>
        <Text style={styles.logo}>NotifyHub</Text>
        <Text style={styles.subtitle}>
          Capture and review notifications from every app on your device.
        </Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity style={styles.primaryBtn} onPress={onLogin}>
          <Text style={styles.primaryText}>Login</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.secondaryBtn} onPress={onRegister}>
          <Text style={styles.secondaryText}>Register</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing.lg,
    justifyContent: 'space-between',
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logo: {
    color: colors.primaryText,
    fontSize: 44,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 16,
    textAlign: 'center',
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    lineHeight: 22,
  },
  actions: {
    paddingBottom: spacing.xl,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: spacing.md,
    borderRadius: 14,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  primaryText: {
    color: colors.primaryText,
    fontSize: 17,
    fontWeight: '700',
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    borderRadius: 14,
    alignItems: 'center',
  },
  secondaryText: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '600',
  },
});
