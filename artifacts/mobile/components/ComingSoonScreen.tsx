import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { AppHeader } from "@/components/AppHeader";

interface ComingSoonScreenProps {
  title: string;
  description: string;
  iconName: keyof typeof import("@expo/vector-icons/build/Ionicons").default.glyphMap;
  /** Show a back button in the header (for non-tab routes). */
  withBack?: boolean;
  /** Show the Day/Week/Month/Custom period picker in the header. */
  showPeriod?: boolean;
}

/**
 * Placeholder used while the rest of the parity work lands. Lets the
 * navigation foundation be wired end-to-end before each feature task
 * fills in the real screen content. Mirrors the standard mobile look:
 * shared header on top, full-bleed centered illustration below.
 */
export function ComingSoonScreen({
  title,
  description,
  iconName,
  withBack = false,
  showPeriod = false,
}: ComingSoonScreenProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader
        title={title}
        showPeriod={showPeriod}
        rightActions={
          withBack ? (
            <TouchableOpacity
              onPress={() => router.back()}
              style={[
                styles.backBtn,
                { backgroundColor: colors.secondary, borderRadius: colors.radius },
              ]}
              testID="coming-soon-back"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={18} color={colors.foreground} />
            </TouchableOpacity>
          ) : undefined
        }
      />

      <View
        style={[
          styles.body,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90 },
        ]}
      >
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: colors.primary + "15" },
          ]}
        >
          <Ionicons name={iconName} size={48} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {description}
        </Text>
        <View
          style={[
            styles.badge,
            { backgroundColor: colors.primary + "18" },
          ]}
        >
          <Ionicons name="construct-outline" size={13} color={colors.primary} />
          <Text style={[styles.badgeText, { color: colors.primary }]}>
            Coming soon
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 14,
  },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  title: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 320,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginTop: 8,
  },
  badgeText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
});
