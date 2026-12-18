import React from "react";
import { Image } from "expo-image";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  ScrollView,
  RefreshControl,
  Alert,
  Platform,
} from "react-native";
import { router } from "expo-router";
import { Drama, Page } from "@juguang/contracts";
import { mediaUrl } from "./api";
export const colors = {
  bg: "#101115",
  panel: "#1B1D24",
  line: "#2B2D36",
  text: "#F3F2F6",
  muted: "#898B9A",
  accent: "#C9B1F1",
  warm: "#EAA184",
};
export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  pad: { paddingHorizontal: 22 },
  title: {
    fontSize: 28,
    color: colors.text,
    fontWeight: "700",
    letterSpacing: 1,
  },
  sub: { fontSize: 12, color: colors.muted, marginTop: 8, lineHeight: 21 },
  label: { color: colors.text, fontWeight: "600", fontSize: 17 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  button: {
    backgroundColor: colors.accent,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: "#20182B", fontWeight: "700", fontSize: 14 },
  input: {
    backgroundColor: colors.panel,
    borderRadius: 12,
    padding: 15,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.line,
    fontSize: 14,
  },
  pill: {
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingVertical: 9,
    backgroundColor: colors.panel,
  },
  pillText: { color: colors.muted, fontSize: 12 },
  card: { backgroundColor: colors.panel, borderRadius: 16, overflow: "hidden" },
  tiny: { fontSize: 10, color: colors.muted },
});
export function confirmAction(message: string, run: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(message)) run();
  } else
    Alert.alert("请确认", message, [
      { text: "取消", style: "cancel" },
      { text: "确认", style: "destructive", onPress: run },
    ]);
}

export function Button({
  title,
  onPress,
  disabled = false,
  subtle = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  subtle?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        pressed &&
          !disabled && { opacity: 0.76, transform: [{ scale: 0.985 }] },
        subtle && { backgroundColor: colors.panel },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Text style={[s.buttonText, subtle && { color: colors.text }]}>
        {title}
      </Text>
    </Pressable>
  );
}
export function State({
  error,
  empty,
  onRetry,
}: {
  error?: string;
  empty?: string;
  onRetry?: () => void;
}) {
  return (
    <View style={{ padding: 35, alignItems: "center", gap: 16 }}>
      {error ? (
        <>
          <Text style={{ fontSize: 28, color: colors.warm }}>!</Text>
          <Text style={[s.sub, { textAlign: "center" }]}>{error}</Text>
          {onRetry && <Button title="重新加载" onPress={onRetry} subtle />}
        </>
      ) : empty ? (
        <>
          <Text style={{ fontSize: 30, color: "#574B66" }}>◇</Text>
          <Text style={[s.sub, { textAlign: "center" }]}>{empty}</Text>
        </>
      ) : (
        <>
          <ActivityIndicator color={colors.accent} />
          <Text style={s.sub}>正在加载内容…</Text>
        </>
      )}
    </View>
  );
}
export { useApi } from "./data/useApi";
export function pricing(d: Drama) {
  if (d.freeEpisodeCount == null || !d.episodeCount)
    return d.episodeCount + " 集";
  if (d.freeEpisodeCount === d.episodeCount) return "全剧免费";
  return d.freeEpisodeCount > 0
    ? "免费 " + d.freeEpisodeCount + " 集"
    : "会员或积分解锁";
}
export function Poster({
  drama,
  index = 0,
  large = false,
}: {
  drama: Drama;
  index?: number;
  large?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"观看" + drama.title}
      onPress={() =>
        router.push({ pathname: "/drama/[id]", params: { id: drama.id } })
      }
      style={{ flex: 1 }}
    >
      <View
        style={[
          s.card,
          {
            height: large ? 325 : 210,
            backgroundColor: ["#444F61", "#61434F", "#545940"][index % 3],
          },
        ]}
      >
        <Image
          source={{ uri: mediaUrl(drama.coverUrl) }}
          contentFit="cover"
          cachePolicy="disk"
          transition={150}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: "#00000020",
          }}
        />
        <View style={[s.row, { padding: 12 }]}>
          <Text
            style={{
              color: "#F5E9FF",
              fontSize: 9,
              backgroundColor: "#15121B88",
              padding: 5,
              borderRadius: 4,
            }}
          >
            {drama.aiDisclosure.status === "NON_AI" ? "短剧" : "AI 漫剧"}
          </Text>
          <Text style={{ color: "#FFFFFFBB", fontSize: 9 }}>
            {drama.episodeCount} 集
          </Text>
        </View>
      </View>
      <Text
        style={{
          color: colors.text,
          fontSize: 15,
          fontWeight: "600",
          marginTop: 10,
        }}
        numberOfLines={1}
      >
        {drama.title}
      </Text>
      <Text style={[s.tiny, { marginTop: 5, fontSize: 12 }]} numberOfLines={1}>
        {drama.serialStatus === "COMPLETED" ? "已完结" : "连载中"} ·{" "}
        {pricing(drama)}
      </Text>
    </Pressable>
  );
}
export function DramaGrid({ items }: { items: Drama[] }) {
  const rows = [];
  for (let i = 0; i < items.length; i += 2)
    rows.push(
      <View
        key={items[i].id}
        style={{ flexDirection: "row", gap: 14, marginBottom: 24 }}
      >
        <Poster drama={items[i]} index={i} />
        {items[i + 1] ? (
          <Poster drama={items[i + 1]} index={i + 1} />
        ) : (
          <View style={{ flex: 1 }} />
        )}
      </View>,
    );
  return <>{rows}</>;
}
export function PageScroll({
  children,
  refreshing,
  onRefresh,
}: {
  children: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <ScrollView
      style={s.screen}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ padding: 22, paddingBottom: 45 }}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing ?? false}
            onRefresh={onRefresh}
            tintColor={colors.accent}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}
