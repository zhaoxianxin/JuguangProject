import React, { useState } from "react";
import { Text, View, Pressable, Alert, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Drama, HistoryItem, NumberPage } from "@juguang/contracts";
import { useSession } from "../../src/session";
import {
  s,
  colors,
  useApi,
  PageScroll,
  DramaGrid,
  State,
  Button,
} from "../../src/ui";
import { RecentCard, Pager } from "../../src/Viewing";
import { api } from "../../src/api";

export default function Following() {
  const { session } = useSession();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const history = section === "history";
  const [page, setPage] = useState(1),
    [error, setError] = useState("");
  const endpoint = history ? "history" : "favorites";
  const shelf = useApi<NumberPage<HistoryItem | Drama>>(
    session ? "/me/" + endpoint + "?page=" + page + "&pageSize=10" : null,
  );
  const data = shelf.data;
  React.useEffect(() => {
    setPage(1);
    setError("");
  }, [section, session?.user.id]);
  function remove(h: HistoryItem) {
    const run = async () => {
      try {
        setError("");
        await api("/me/history/" + h.drama.id, { method: "DELETE" });
        shelf.reload();
      } catch (e) {
        setError((e as Error).message);
      }
    };
    const question =
      "移除《" + h.drama.title + "》的观看记录？已解锁的剧集会保留。";
    if (Platform.OS === "web") {
      if (window.confirm(question)) void run();
    } else
      Alert.alert("移除记录", question, [
        { text: "取消", style: "cancel" },
        { text: "移除", style: "destructive", onPress: () => void run() },
      ]);
  }
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <PageScroll
        key={endpoint + page}
        refreshing={shelf.refreshing}
        onRefresh={shelf.reload}
      >
        <Text style={s.title}>我的追剧</Text>
        <View style={{ flexDirection: "row", gap: 10, marginVertical: 22 }}>
          {["追剧清单", "观看历史"].map((name, i) => {
            const active = history === (i === 1);
            return (
              <Pressable
                key={name}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[
                  s.pill,
                  {
                    paddingVertical: 13,
                    backgroundColor: active ? colors.accent : colors.panel,
                  },
                ]}
                onPress={() => {
                  setPage(1);
                  router.setParams({
                    section: i === 1 ? "history" : "favorites",
                  });
                }}
              >
                <Text
                  style={{
                    color: active ? "#20162E" : colors.text,
                    fontWeight: "600",
                  }}
                >
                  {name}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {!session ? (
          <>
            <State empty="登录后同步追剧清单和观看进度。" />
            <Button
              title="登录并开启追剧"
              onPress={() => router.push("/login")}
            />
          </>
        ) : data ? (
          <>
            {data.items.length === 0 ? (
              <>
                <State
                  empty={
                    history
                      ? "还没有观看记录"
                      : "还没有追剧，去发现一个喜欢的故事吧。"
                  }
                />
                <Button
                  title="去剧场找剧"
                  onPress={() => router.push("/theater")}
                />
              </>
            ) : history ? (
              (data.items as HistoryItem[]).map((h) => (
                <RecentCard
                  key={h.drama.id}
                  item={h}
                  remove={() => remove(h)}
                />
              ))
            ) : (
              <DramaGrid items={data.items as Drama[]} />
            )}
            {!!error && <Text style={{ color: colors.warm }}>{error}</Text>}
            <Pager page={data.page} pages={data.totalPages} change={setPage} />
          </>
        ) : (
          <State error={shelf.error} onRetry={shelf.reload} />
        )}
      </PageScroll>
    </SafeAreaView>
  );
}
