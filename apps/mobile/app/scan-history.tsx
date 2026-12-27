import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FaceAnalysisResponse } from '@styleai/shared-types';
import { FaceShapeGuide } from '../src/components/FaceShapeGuide';
import {
  BottomSheetModal,
  Card,
  PillBadge,
  StateBanner,
} from '../src/components/ui';
import { apiClient } from '../src/services/api';
import { useAuthStore } from '../src/state/auth-store';
import { useThemeColors } from '../src/state/theme-store';
import { radius, spacing, ThemeColors } from '../src/theme/tokens';

export default function ScanHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const { user } = useAuthStore();
  const [selectedScan, setSelectedScan] = useState<FaceAnalysisResponse | null>(null);

  const historyQuery = useQuery({
    queryKey: ['face-analyses-history'],
    queryFn: () => apiClient.get<{ items: FaceAnalysisResponse[] }>('/face-analyses'),
    enabled: !!user,
  });

  const items = historyQuery.data?.items ?? [];

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 12) }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backBtn}
        >
          <Ionicons name="chevron-back" size={22} color={c.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Face Scan History</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {historyQuery.isLoading && (
          <StateBanner type="info" message="Loading scan history..." />
        )}
        {historyQuery.isError && (
          <StateBanner type="error" message="Could not load scan history. Check API connection." />
        )}
        {!historyQuery.isLoading && !historyQuery.isError && items.length === 0 && (
          <StateBanner
            type="info"
            message="No face scans yet. Scan your face in Analyse and your results will appear here."
          />
        )}

        {items.map((scan) => (
          <Pressable key={scan.id} onPress={() => setSelectedScan(scan)}>
            <Card style={styles.scanCard}>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={styles.titleRow}>
                  <Text style={styles.shapeTitle}>{scan.faceShape.toUpperCase()} FACE</Text>
                  <PillBadge
                    label={scan.qualityStatus}
                    tone={scan.qualityStatus === 'good' ? 'success' : 'gold'}
                  />
                </View>
                <Text style={styles.dateText}>
                  {new Date(scan.createdAt).toLocaleString()}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
            </Card>
          </Pressable>
        ))}
      </ScrollView>

      <BottomSheetModal
        visible={!!selectedScan}
        onClose={() => setSelectedScan(null)}
        title={selectedScan ? `${selectedScan.faceShape.toUpperCase()} FACE` : 'Scan Details'}
      >
        {selectedScan && (
          <View style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <PillBadge
                label={`Quality: ${selectedScan.qualityStatus}`}
                tone={selectedScan.qualityStatus === 'good' ? 'success' : 'gold'}
              />
              <Text style={styles.dateText}>
                {new Date(selectedScan.createdAt).toLocaleDateString()}
              </Text>
            </View>
            <Text style={styles.bodyText}>{selectedScan.explanation}</Text>
            {selectedScan.proportions && (
              <View style={styles.metricsBox}>
                <Text style={styles.metricLine}>
                  Length / Width: {selectedScan.proportions.lengthToWidthRatio}
                </Text>
                <Text style={styles.metricLine}>
                  Forehead / Jaw: {selectedScan.proportions.foreheadToJawRatio}
                </Text>
                <Text style={styles.metricLine}>
                  Cheekbone / Jaw: {selectedScan.proportions.cheekboneToJawRatio}
                </Text>
              </View>
            )}
            <StateBanner type="info" message={selectedScan.uncertaintyNote} />
            <FaceShapeGuide detectedShape={selectedScan.faceShape} />
          </View>
        )}
      </BottomSheetModal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    backBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.text,
    },
    content: {
      padding: spacing.md,
      paddingBottom: 40,
      gap: 10,
    },
    scanCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    shapeTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.text,
    },
    dateText: {
      fontSize: 12,
      color: colors.textMuted,
    },
    rowBetween: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    bodyText: {
      fontSize: 13,
      color: colors.textSecondary,
      lineHeight: 19,
    },
    metricsBox: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      gap: 4,
    },
    metricLine: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
  });
