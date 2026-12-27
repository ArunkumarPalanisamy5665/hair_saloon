import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { useThemeColors } from '../state/theme-store';
import { radius, spacing } from '../theme/tokens';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const c = useThemeColors();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.surface, borderColor: c.border },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function PillBadge({
  label,
  tone = 'primary',
}: {
  label: string;
  tone?: 'primary' | 'gold' | 'success' | 'neutral';
}) {
  const c = useThemeColors();
  const bg =
    tone === 'gold'
      ? c.goldMuted
      : tone === 'success'
        ? c.successMuted
        : tone === 'neutral'
          ? c.surfaceElevated
          : c.primaryMuted;
  const fg =
    tone === 'gold'
      ? c.gold
      : tone === 'success'
        ? c.success
        : tone === 'neutral'
          ? c.textSecondary
          : c.primaryLight;

  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.pillText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function PrimaryButton({
  title,
  onPress,
  loading,
  disabled,
  variant = 'primary',
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'outline';
}) {
  const c = useThemeColors();
  const bg =
    variant === 'danger'
      ? c.danger
      : variant === 'secondary'
        ? c.surfaceElevated
        : variant === 'outline'
          ? 'transparent'
          : c.primary;
  const fg =
    variant === 'secondary' || variant === 'outline' ? c.text : '#FFFFFF';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [
        styles.button,
        variant === 'outline' && { borderWidth: 1, borderColor: c.borderAccent },
        { backgroundColor: bg, opacity: disabled || loading ? 0.48 : pressed ? 0.85 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function FieldInput({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  autoCapitalize = 'none',
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words';
}) {
  const c = useThemeColors();
  return (
    <View style={styles.fieldWrap}>
      <Text style={[styles.fieldLabel, { color: c.textMuted }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.textMuted}
        secureTextEntry={secureTextEntry}
        autoCapitalize={autoCapitalize}
        style={[
          styles.input,
          {
            backgroundColor: c.surfaceElevated,
            borderColor: c.border,
            color: c.text,
          },
        ]}
      />
    </View>
  );
}

export function StateBanner({
  type,
  message,
}: {
  type: 'info' | 'error' | 'success' | 'warning';
  message: string;
}) {
  const c = useThemeColors();
  const borderColor =
    type === 'error'
      ? c.danger
      : type === 'success'
        ? c.success
        : type === 'warning'
          ? c.warning
          : c.primary;

  const bg =
    type === 'error'
      ? c.dangerMuted
      : type === 'success'
        ? c.successMuted
        : type === 'warning'
          ? c.goldMuted
          : c.primaryMuted;

  return (
    <View style={[styles.banner, { borderColor, backgroundColor: bg }]}>
      <Text style={[styles.bannerText, { color: c.text }]}>{message}</Text>
    </View>
  );
}

export function BottomSheetModal({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const c = useThemeColors();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.sheetContainer,
            { backgroundColor: c.surface, borderColor: c.borderAccent },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={[styles.sheetHandle, { backgroundColor: c.border }]} />
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: c.text }]}>{title}</Text>
            <Pressable
              onPress={onClose}
              style={[styles.sheetCloseBtn, { backgroundColor: c.surfaceElevated }]}
            >
              <Text style={[styles.sheetCloseText, { color: c.textSecondary }]}>✕</Text>
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 28 }}>
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
  },
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  button: {
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontWeight: '700',
    fontSize: 14,
  },
  fieldWrap: {
    marginBottom: spacing.md,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  banner: {
    borderLeftWidth: 3,
    borderRadius: radius.md,
    padding: 12,
    marginVertical: spacing.xs,
  },
  bannerText: {
    fontSize: 13,
    lineHeight: 19,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    maxHeight: '85%',
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    flex: 1,
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCloseText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
