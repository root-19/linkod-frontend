import React, {useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import {colors, spacing} from '../theme';
import {User, apiService} from '../services/api';

type Props = {
  user: User | null;
  /** Ends the session only; local history and app toggles are kept. */
  onLogout: () => void;
  /** Called after the server confirmed the account was deleted. */
  onAccountDeleted: () => void;
  onBack: () => void;
};

export default function SettingsScreen({
  user,
  onLogout,
  onAccountDeleted,
  onBack,
}: Props) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Error', 'Please fill in all password fields.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'New passwords do not match.');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      await apiService.changePassword(
        currentPassword,
        newPassword,
        confirmPassword,
      );
      Alert.alert('Success', 'Password changed successfully!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowChangePassword(false);
    } catch (error: any) {
      Alert.alert('Error', error?.message || 'Failed to change password.');
    } finally {
      setLoading(false);
    }
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await apiService.deleteAccount(deletePassword);
      setDeletePassword('');
      Alert.alert('Account Deleted', 'Your account has been deleted.');
      onAccountDeleted();
    } catch (error: any) {
      Alert.alert('Error', error?.message || 'Failed to delete account.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteAccount = () => {
    if (!deletePassword) {
      Alert.alert('Error', 'Enter your password to delete your account.');
      return;
    }
    Alert.alert(
      'Delete Account',
      'This permanently deletes your account and the notifications saved to it on the server. This action cannot be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Yes, Delete', style: 'destructive', onPress: deleteAccount},
      ],
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack}>
          <Text style={styles.backBtn}>←</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Settings</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}>
        {/* Profile Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Profile</Text>
          <View style={styles.profileCard}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {user?.name?.charAt(0).toUpperCase() || '?'}
              </Text>
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.name}>{user?.name || 'Unknown'}</Text>
              <Text style={styles.email}>{user?.email || 'No email'}</Text>
            </View>
          </View>
        </View>

        {/* Change Password Section */}
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.optionBtn}
            onPress={() => setShowChangePassword(!showChangePassword)}>
            <Text style={styles.optionText}>Change Password</Text>
            <Text style={styles.chevron}>{showChangePassword ? '▼' : '▶'}</Text>
          </TouchableOpacity>

          {showChangePassword && (
            <View style={styles.passwordForm}>
              <TextInput
                style={styles.input}
                placeholder="Current Password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                value={currentPassword}
                onChangeText={setCurrentPassword}
              />
              <TextInput
                style={styles.input}
                placeholder="New Password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                value={newPassword}
                onChangeText={setNewPassword}
              />
              <TextInput
                style={styles.input}
                placeholder="Confirm New Password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                value={confirmPassword}
                onChangeText={setConfirmPassword}
              />
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleChangePassword}
                disabled={loading}>
                {loading ? (
                  <ActivityIndicator color={colors.primaryText} />
                ) : (
                  <Text style={styles.primaryText}>Update Password</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Danger Zone */}
        <View style={styles.section}>
          <Text style={styles.dangerTitle}>Danger Zone</Text>
          <TouchableOpacity
            style={styles.deleteBtn}
            onPress={() => setShowDeleteAccount(!showDeleteAccount)}>
            <Text style={styles.deleteText}>Delete Account</Text>
          </TouchableOpacity>
          {showDeleteAccount && (
            <View style={styles.passwordForm}>
              <TextInput
                style={styles.input}
                placeholder="Your Password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                value={deletePassword}
                onChangeText={setDeletePassword}
              />
              <TouchableOpacity
                style={styles.dangerBtn}
                onPress={handleDeleteAccount}
                disabled={deleting}>
                {deleting ? (
                  <ActivityIndicator color={colors.primaryText} />
                ) : (
                  <Text style={styles.primaryText}>Permanently Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
          <Text style={styles.deleteWarning}>
            This will permanently delete your account and the data stored on the
            server. Notification history on this device is kept.
          </Text>
        </View>

        {/* Logout */}
        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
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
  section: {
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  avatarText: {
    color: colors.primaryText,
    fontSize: 24,
    fontWeight: '700',
  },
  profileInfo: {
    flex: 1,
  },
  name: {
    color: colors.primaryText,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  email: {
    color: colors.muted,
    fontSize: 14,
  },
  optionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionText: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '600',
  },
  chevron: {
    color: colors.muted,
    fontSize: 14,
  },
  passwordForm: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  input: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    fontSize: 16,
    marginBottom: spacing.md,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: spacing.md,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  primaryText: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '700',
  },
  dangerTitle: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  deleteBtn: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: 'center',
  },
  deleteText: {
    color: colors.danger,
    fontSize: 16,
    fontWeight: '700',
  },
  dangerBtn: {
    backgroundColor: colors.danger,
    paddingVertical: spacing.md,
    borderRadius: 12,
    alignItems: 'center',
  },
  deleteWarning: {
    color: colors.muted,
    fontSize: 12,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  logoutBtn: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  logoutText: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '700',
  },
});
