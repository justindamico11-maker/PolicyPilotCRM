import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useColors } from "@/hooks/useColors";
import {
  customFetch,
  getListAppointmentsQueryKey,
} from "@workspace/api-client-react";

type Status = {
  configured: boolean;
  connected: boolean;
  email: string | null;
  lastSyncedAt: string | null;
};

type SyncStats = {
  inserted?: number;
  updated?: number;
  deleted?: number;
};

/**
 * Mobile equivalent of the web GoogleCalendarBanner. Polls
 * /api/google-calendar/status, opens the OAuth consent flow with
 * expo-web-browser, and exposes a "Sync now" action so the agent
 * can pull events on demand.
 */
export function GoogleCalendarBanner() {
  const colors = useColors();
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      const next = await customFetch<Status>("/api/google-calendar/status");
      setStatus(next);
    } catch {
      /* swallow — banner just hides */
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  // Background re-sync every 60s once connected, so events created in
  // Google Calendar show up on mobile without manual refresh. Mirrors
  // the web's visibility-based sync.
  useEffect(() => {
    if (!status?.connected) return;
    const id = setInterval(() => {
      customFetch<{ stats: SyncStats }>("/api/google-calendar/sync", {
        method: "POST",
      })
        .then(() => qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() }))
        .catch(() => {});
    }, 60_000);
    return () => clearInterval(id);
  }, [status?.connected, qc]);

  const connect = async () => {
    setBusy(true);
    try {
      const { url } = await customFetch<{ url: string }>(
        "/api/google-calendar/oauth/url",
        { method: "POST" },
      );
      // openAuthSessionAsync handles the round-trip back to our redirect
      // URI on iOS / Android. On web, fall back to a regular browser tab.
      if (Platform.OS === "web") {
        window.location.href = url;
        return;
      }
      await WebBrowser.openAuthSessionAsync(url);
      await refresh();
      qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
    } catch {
      Alert.alert("Could not start Google sign-in", "Please try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const syncNow = async () => {
    setBusy(true);
    try {
      const data = await customFetch<{ stats: SyncStats }>(
        "/api/google-calendar/sync",
        { method: "POST" },
      );
      Alert.alert(
        "Synced",
        `${data.stats?.inserted ?? 0} new · ${data.stats?.updated ?? 0} updated · ${data.stats?.deleted ?? 0} removed`,
      );
      qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
      await refresh();
    } catch {
      Alert.alert("Sync failed", "Please try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    Alert.alert(
      "Disconnect Google Calendar?",
      "Existing appointments stay in PolicyPilot but stop syncing.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Disconnect",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            try {
              await customFetch("/api/google-calendar/disconnect", { method: "POST" });
              await refresh();
            } catch {
              Alert.alert("Could not disconnect", "Please try again.");
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  if (!status || !status.configured) return null;

  if (!status.connected) {
    return (
      <View
        style={[
          styles.banner,
          {
            backgroundColor: "#3B82F614",
            borderColor: "#3B82F633",
            borderRadius: colors.radius,
          },
        ]}
        testID="gcal-connect-banner"
      >
        <Ionicons name="logo-google" size={18} color="#3B82F6" />
        <View style={styles.bannerBody}>
          <Text style={[styles.bannerTitle, { color: colors.foreground }]}>
            Connect your Google Calendar
          </Text>
          <Text style={[styles.bannerText, { color: colors.mutedForeground }]}>
            Sync appointments both ways with your personal calendar.
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: "#3B82F6" }]}
          onPress={connect}
          disabled={busy}
          testID="gcal-connect-btn"
        >
          {busy ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.btnText}>Connect</Text>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: "#10B98114",
          borderColor: "#10B98140",
          borderRadius: 999,
        },
      ]}
      testID="gcal-status-chip"
    >
      <Ionicons name="checkmark-circle" size={14} color="#10B981" />
      <Text style={[styles.chipText, { color: "#10B981" }]} numberOfLines={1}>
        {status.email ?? "Google Calendar"}
      </Text>
      <TouchableOpacity onPress={syncNow} disabled={busy} testID="gcal-sync-btn">
        {busy ? (
          <ActivityIndicator size="small" color="#10B981" />
        ) : (
          <Ionicons name="refresh" size={14} color="#10B981" />
        )}
      </TouchableOpacity>
      <TouchableOpacity onPress={disconnect} disabled={busy} testID="gcal-disconnect-btn">
        <Ionicons name="close-circle-outline" size={14} color="#10B981" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderWidth: 1,
    marginHorizontal: 16,
    marginVertical: 8,
  },
  bannerBody: { flex: 1 },
  bannerTitle: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  bannerText: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 2 },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  btnText: { color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 12 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    alignSelf: "flex-start",
  },
  chipText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11,
    maxWidth: 160,
  },
});
