import { FloatingTask } from "../../src/tasks/Tasks";
import React, { useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import type { Drama, HistoryItem, Page, NumberPage } from "@juguang/contracts";
import HomePopup from "../../src/startup/HomePopup";
import {
  s,
  colors,
  useApi,
  State,
  PageScroll,
  DramaGrid,
  pricing,
} from "../../src/ui";
import { useSession } from "../../src/session";
import { mediaUrl } from "../../src/api";
import { RecentCard } from "../../src/Viewing";

function Showcase({ items }: { items: Drama[] }) {
  const { width: screen } = useWindowDimensions();
  const [width, resize] = useState(Math.max(1, screen - 44));
  const [page, select] = useState(0);
  const rail = useRef<React.ComponentRef<typeof ScrollView>>(null);
  React.useEffect(() => {
    rail.current?.scrollTo({ x: 0, animated: false });
    select(0);
  }, [width, items.map((d) => d.id).join(",")]);
  return (
    <View
      onLayout={(e) => {
        if (e.nativeEvent.layout.width > 0) resize(e.nativeEvent.layout.width);
      }}
      style={{ marginBottom: 20 }}
    >
      <ScrollView
        horizontal
        ref={rail}
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        directionalLockEnabled
        scrollEventThrottle={32}
        onScroll={(e) =>
          select(
            Math.max(
              0,
              Math.min(
                items.length - 1,
                Math.round(e.nativeEvent.contentOffset.x / width),
              ),
            ),
          )
        }
      >
        {items.map((d) => (
          <Pressable
            key={d.id}
            accessibilityRole="button"
            accessibilityLabel={"观看" + d.title}
            onPress={() =>
              router.push({ pathname: "/drama/[id]", params: { id: d.id } })
            }
            style={({ pressed }) => [
              styles.hero,
              {
                width,
                height: Math.min(385, Math.max(260, width * 0.89)),
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <Image
              style={StyleSheet.absoluteFill}
              source={{ uri: mediaUrl(d.coverUrl) }}
              contentFit="cover"
              transition={160}
              cachePolicy="disk"
            />
            <View style={styles.chip}>
              <Text style={styles.chipText}>
                {d.aiDisclosure.status === "NON_AI" ? "精选短剧" : "AI 漫剧"}
              </Text>
            </View>
            <View style={styles.info}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text numberOfLines={2} style={styles.headline}>
                  {d.title}
                </Text>
                <Text style={{ color: "#DED6E9", fontSize: 12 }}>
                  {d.episodeCount} 集 ·{" "}
                  {d.serialStatus === "COMPLETED" ? "已完结" : "连载中"}
                  {d.freeEpisodeCount != null ? " · " + pricing(d) : ""}
                </Text>
              </View>
              <View style={styles.play}>
                <Text
                  style={{ color: "#251B30", fontWeight: "700", fontSize: 17 }}
                >
                  ▶
                </Text>
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>
      {items.length > 1 && (
        <View style={styles.dots}>
          {items.map((d, i) => (
            <Pressable
              key={d.id}
              accessibilityRole="button"
              accessibilityLabel={"查看第" + (i + 1) + "部推荐"}
              hitSlop={6}
              onPress={() =>
                rail.current?.scrollTo({ x: i * width, animated: true })
              }
              style={{ padding: 5 }}
            >
              <View
                style={{
                  width: i === page ? 24 : 6,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor: i === page ? colors.accent : "#41414E",
                }}
              />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

export default function Home() {
  const { session } = useSession();
  const feed = useApi<Page<Drama>>("/feed");
  const featured = useApi<Drama[]>("/operations");
  const recent = useApi<NumberPage<HistoryItem>>(
    session ? "/me/history?page=1&pageSize=1" : null,
  );
  const rank = useApi<Page<Drama>>("/rankings?period=week&limit=10");
  const { data, error, fromCache } = feed;
  const pool = [
    ...(Array.isArray(featured.data) ? featured.data : []),
    ...(data?.items ?? []),
  ];
  const unique = pool.filter(
    (d, i) => pool.findIndex((x) => x.id === d.id) === i,
  );
  const picks = unique.slice(
    0,
    Math.max(
      1,
      Math.min(5, Math.max(featured.data?.length ?? 0, unique.length - 2)),
    ),
  );
  const rest = unique.slice(picks.length);
  const current = recent.data?.items?.[0];
  function refresh() {
    feed.reload();
    rank.reload();
    featured.reload();
    if (session) recent.reload();
  }
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <PageScroll onRefresh={refresh} refreshing={feed.refreshing}>
        <View style={[s.row, { marginBottom: 20, gap: 10 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.kicker}>JUGUANG STORIES</Text>
            <Text style={[s.title, { fontSize: 25 }]}>故事，正在发生。</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="搜索作品"
            onPress={() => router.push("/theater?search=1")}
            style={styles.search}
          >
            <View style={styles.lens} />
            <View style={styles.stem} />
          </Pressable>
        </View>
        {(error || fromCache) && (
          <View style={styles.notice}>
            <Text
              style={{
                color: "#D7C9E3",
                flex: 1,
                fontSize: 12,
                lineHeight: 19,
              }}
            >
              {error
                ? data
                  ? "网络暂时不可用，正在显示已缓存内容。"
                  : "暂时无法连接服务，页面仍可浏览。"
                : "已显示缓存内容，正在后台更新。"}
            </Text>
            {!!error && !!data && (
              <Pressable accessibilityRole="button" onPress={refresh}>
                <Text style={{ color: colors.accent }}>重新加载</Text>
              </Pressable>
            )}
          </View>
        )}
        {!!picks.length && <Showcase items={picks} />}
        {current && (
          <>
            <View style={[s.row, { marginBottom: 13 }]}>
              <Text style={s.label}>继续观看</Text>
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => router.push("/following?section=history")}
              >
                <Text style={styles.link}>全部历史 ›</Text>
              </Pressable>
            </View>
            <RecentCard item={current} />
          </>
        )}
        {!!rank.data?.items?.length && (
          <View style={{ marginTop: 12, marginBottom: 10 }}>
            <Text style={s.label}>追剧周榜</Text>
            <Text style={[s.sub, { marginBottom: 10 }]}>
              近七天新增追剧人数排行
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
            >
              {rank.data.items.map((d, i) => (
                <Pressable
                  key={d.id}
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({
                      pathname: "/drama/[id]",
                      params: { id: d.id },
                    })
                  }
                  style={styles.rank}
                >
                  <Text
                    style={{
                      color: i < 3 ? "#FFCF95" : colors.accent,
                      fontSize: 20,
                      fontWeight: "800",
                    }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </Text>
                  <Image
                    source={{ uri: mediaUrl(d.coverUrl) }}
                    style={{ width: 36, height: 48, borderRadius: 7 }}
                    contentFit="cover"
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={{ fontWeight: "600", color: colors.text }}
                    >
                      {d.title}
                    </Text>
                    <Text style={s.sub}>{pricing(d)}</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
        <View style={[s.row, { marginTop: 10, marginBottom: 18 }]}>
          <Text style={s.label}>发现新故事</Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => router.push("/theater")}
          >
            <Text style={styles.link}>全部作品 ›</Text>
          </Pressable>
        </View>
        {rest.length ? (
          <DramaGrid items={rest} />
        ) : !data ? (
          <State error={error} onRetry={refresh} />
        ) : !unique.length ? (
          <State empty="好故事正在准备中，稍后再来看看。" />
        ) : (
          <Pressable
            onPress={() => router.push("/theater")}
            style={styles.notice}
          >
            <Text style={styles.link}>按分类逛逛剧场 →</Text>
          </Pressable>
        )}
      </PageScroll>
      <FloatingTask />
      <HomePopup />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  kicker: {
    fontSize: 10,
    letterSpacing: 3,
    color: colors.accent,
    marginBottom: 8,
    fontWeight: "600",
  },
  hero: {
    borderRadius: 22,
    backgroundColor: "#282333",
    overflow: "hidden",
    padding: 15,
    justifyContent: "space-between",
  },
  chip: {
    backgroundColor: "#13111ECE",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
    alignSelf: "flex-start",
  },
  chipText: { color: "#F5EAFF", fontWeight: "600", fontSize: 11 },
  info: {
    backgroundColor: "#12111CE6",
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headline: { fontSize: 22, color: "#FFF", fontWeight: "700" },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#D8BCFB",
    alignItems: "center",
    justifyContent: "center",
  },
  dots: { flexDirection: "row", justifyContent: "center", marginTop: 9 },
  link: { fontSize: 13, color: "#CEB5F1" },
  search: {
    width: 44,
    height: 44,
    backgroundColor: colors.panel,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  lens: {
    borderRadius: 10,
    height: 17,
    width: 17,
    borderWidth: 2,
    borderColor: "#EFE9F8",
    marginRight: 3,
    marginBottom: 3,
  },
  stem: {
    position: "absolute",
    width: 8,
    height: 2,
    backgroundColor: "#EFE9F8",
    top: 29,
    left: 26,
    transform: [{ rotate: "45deg" }],
  },
  rank: {
    backgroundColor: colors.panel,
    borderRadius: 14,
    flexDirection: "row",
    gap: 11,
    alignItems: "center",
    padding: 12,
    width: 235,
  },
  notice: {
    padding: 14,
    backgroundColor: colors.panel,
    marginBottom: 18,
    borderRadius: 13,
    gap: 12,
    flexDirection: "row",
    alignItems: "center",
  },
});
