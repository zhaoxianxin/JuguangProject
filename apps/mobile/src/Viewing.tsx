import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import type { HistoryItem, Episode, ResumeInfo } from "@juguang/contracts";
import { colors, s } from "./ui";
import { mediaUrl } from "./api";

export function playDrama(dramaId: string, episodeId: string) {
  router.push({ pathname: "/player/[id]", params: { id: episodeId, dramaId } });
}
export function resumeTitle(item: ResumeInfo) {
  if (item.completed && item.playEpisodeNo === item.episodeNo)
    return "重看第 " + item.episodeNo + " 集";
  return "继续看第 " + (item.playEpisodeNo ?? item.episodeNo) + " 集";
}
export function clock(ms: number) {
  const t = Math.floor(ms / 1000);
  return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
}
export function openRecent(item: HistoryItem) {
  if (item.playEpisodeId) playDrama(item.drama.id, item.playEpisodeId);
  else
    router.push({
      pathname: "/drama/[id]",
      params: { id: item.drama.id, episodeNo: String(item.episodeNo) },
    });
}

export function RecentCard({
  item,
  remove,
}: {
  item: HistoryItem;
  remove?: () => void;
}) {
  const { drama } = item;
  return (
    <View style={styles.recent}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={drama.title + "，" + resumeTitle(item)}
        style={({ pressed }) => [styles.link, pressed && { opacity: 0.72 }]}
        onPress={() => openRecent(item)}
      >
        <Image
          source={{ uri: mediaUrl(drama.coverUrl) }}
          style={styles.cover}
          contentFit="cover"
          cachePolicy="disk"
        />
        <View style={{ flex: 1, gap: 7 }}>
          <Text numberOfLines={1} style={styles.name}>
            {drama.title}
          </Text>
          <Text style={styles.timing}>
            {resumeTitle(item)}
            {!item.completed ? "  ·  " + clock(item.positionMs) : ""}
          </Text>
          {!!item.durationMs && (
            <View style={styles.line}>
              <View
                style={{
                  backgroundColor: colors.accent,
                  borderRadius: 2,
                  height: 3,
                  width: (100 * Math.min(1, item.positionMs / item.durationMs) +
                    "%") as `${number}%`,
                }}
              />
            </View>
          )}
        </View>
        <View style={styles.play}>
          <Text style={{ fontSize: 14, color: "#21192F" }}>▶</Text>
        </View>
      </Pressable>
      {remove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"移除" + drama.title + "的观看记录"}
          onPress={remove}
          style={styles.remove}
        >
          <Text style={{ color: "#BCB6C9", fontSize: 20 }}>×</Text>
        </Pressable>
      )}
    </View>
  );
}
export function EpisodeTiles({
  episodes,
  current,
  unlocked = [],
  member,
  choose,
}: {
  episodes: Episode[];
  current?: string;
  unlocked?: number[];
  member?: boolean;
  choose: (e: Episode) => void;
}) {
  return (
    <View style={styles.grid}>
      {episodes.map((e) => {
        const selected = e.id === current;
        const tag = e.isFree
          ? "免费"
          : unlocked.includes(e.episodeNo)
            ? "已解锁"
            : member
              ? "会员"
              : e.creditCost + " 积分";
        return (
          <Pressable
            key={e.id}
            accessibilityRole="button"
            accessibilityLabel={"播放第" + e.episodeNo + "集"}
            accessibilityHint={tag}
            accessibilityState={{ selected }}
            onPress={() => choose(e)}
            style={({ pressed }) => [
              styles.tile,
              selected && styles.selected,
              pressed && { opacity: 0.7 },
            ]}
          >
            <Text
              style={{
                color: selected ? colors.accent : colors.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {String(e.episodeNo).padStart(2, "0")}
            </Text>
            <Text
              style={{
                fontSize: 11,
                color:
                  e.isFree || tag === "已解锁"
                    ? "#90DCC0"
                    : member
                      ? colors.accent
                      : "#F4C18E",
              }}
            >
              {tag}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
export function Pager({
  page,
  pages,
  change,
}: {
  page: number;
  pages: number;
  change: (n: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <View style={[s.row, { marginVertical: 12 }]}>
      <Pressable
        accessibilityRole="button"
        style={styles.page}
        disabled={page <= 1}
        onPress={() => change(page - 1)}
      >
        <Text style={{ color: page > 1 ? colors.accent : colors.muted }}>
          上一页
        </Text>
      </Pressable>
      <Text style={s.sub}>
        {page} / {pages}
      </Text>
      <Pressable
        accessibilityRole="button"
        style={styles.page}
        disabled={page >= pages}
        onPress={() => change(page + 1)}
      >
        <Text style={{ color: page < pages ? colors.accent : colors.muted }}>
          下一页
        </Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  recent: {
    backgroundColor: "#211F2C",
    borderRadius: 17,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    borderColor: "#332D41",
    borderWidth: 1,
  },
  link: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    gap: 13,
  },
  name: { fontSize: 15, fontWeight: "600", color: colors.text },
  timing: { color: "#C6B9DA", fontSize: 12 },
  cover: {
    width: 48,
    height: 64,
    borderRadius: 10,
    backgroundColor: colors.panel,
  },
  line: { height: 3, backgroundColor: "#40394D", borderRadius: 2 },
  play: {
    borderRadius: 20,
    width: 36,
    height: 36,
    backgroundColor: "#D8BDF6",
    alignItems: "center",
    justifyContent: "center",
  },
  remove: {
    height: 64,
    width: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: {
    minWidth: 66,
    minHeight: 62,
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#262631",
    borderWidth: 1,
    borderColor: "#343440",
  },
  selected: { backgroundColor: "#342845", borderColor: colors.accent },
  page: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
});
