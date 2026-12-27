import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '../theme/tokens';
import { PrimaryButton } from './ui';

interface FaceConsentModalProps {
  visible: boolean;
  onCancel: () => void;
  onAgree: () => void;
}

export function FaceConsentModal({ visible, onCancel, onAgree }: FaceConsentModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>Photo Processing Consent</Text>
          <Text style={styles.body}>
            To estimate your facial proportions and suggest hairstyles, your selected photo will be uploaded privately to our server for MediaPipe face analysis.
          </Text>
          <Text style={styles.body}>
            Virtual try-on is currently coming soon, so your photo is not sent to any external AI generation provider. You can delete your photos and account anytime from Profile.
          </Text>
          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              <PrimaryButton title="Cancel" variant="secondary" onPress={onCancel} />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton title="I Agree" onPress={onAgree} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 12, 0.78)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderAccent,
    padding: spacing.lg,
    gap: 12,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.text,
  },
  body: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
});
