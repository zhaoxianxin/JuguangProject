import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  FlatList,
  Keyboard,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Drama, Page } from "@juguang/contracts";
import { s, colors, useApi, State, Button } from "../../src/ui";
import { useLocalSearchParams, useFocusEffect, router } from "expo-router";
import { Poster } from "../../src/ui";
import { api } from "../../src/api";
export default function Theater() {
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const { search } = useLocalSearchParams<{ search?: string }>();
  useFocusEffect(
    useCallback(() => {
      if (search !== "1") return;
      const f = requestAnimationFrame(() => {
        input.current?.focus();
        router.setParams({ search: "0" });
      });
      return () => cancelAnimationFrame(f);
    }, [search]),
  );
  const hot = useApi<string[]>("/search/hotwords");
  const categoryScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const selectedCategory = useRef("");
  const categoryLayout = useRef({
    viewport: 0,
    content: 0,
    items: new Map<string, { x: number; width: number }>(),
  });
  const categoryFrame = useRef<number | null>(null);
  const centerCategory = useCallback(() => {
    if (categoryFrame.current !== null)
      cancelAnimationFrame(categoryFrame.current);
    categoryFrame.current = requestAnimationFrame(() => {
      categoryFrame.current = null;
      const layout = categoryLayout.current;
      const item = layout.items.get(selectedCategory.current);
      if (!item || !layout.viewport || !layout.content) return;
      // Center when possible; clamp at the ends so the full tab stays visible.
      const x = Math.max(
        0,
        Math.min(
          item.x + item.width / 2 - layout.viewport / 2,
          layout.content - layout.viewport,
        ),
      );
      categoryScroll.current?.scrollTo({ x, y: 0, animated: true });
    });
  }, []);
  const [q, setQ] = useState(""),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [extra, setExtra] = useState<Drama[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(false),
    [pageError, setPageError] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const path = `/search?q=${encodeURIComponent(query)}${category ? "&categoryId=" + category : ""}`;
  const { data, error, reload, refreshing } = useApi<Page<Drama>>(path);
  const { data: cats } = useApi<{ id: string; name: string }[]>("/categories");
  useEffect(() => {
    selectedCategory.current = category;
    centerCategory();
  }, [category, cats, centerCategory]);
  useEffect(
    () => () => {
      if (categoryFrame.current !== null)
        cancelAnimationFrame(categoryFrame.current);
    },
    [],
  );
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    request.current?.abort();
    request.current = null;
    setLoading(false);
    setPageError("");
    setExtra([]);
    setCursor(data?.nextCursor ?? null);
    return () => request.current?.abort();
  }, [data, path]);
  async function more() {
    if (!cursor || loading || request.current || !data) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setPageError("");
    try {
      const next = await api<Page<Drama>>(
        path + "&cursor=" + encodeURIComponent(cursor),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setExtra((prev) => [
        ...prev,
        ...next.items.filter(
          (x) =>
            !prev.some((p) => p.id === x.id) &&
            !data?.items.some((p) => p.id === x.id),
        ),
      ]);
      setCursor(next.nextCursor);
    } catch (e) {
      if (!controller.signal.aborted) setPageError((e as Error).message);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <View style={{ paddingHorizontal: 22, paddingTop: 16 }}>
        <Text style={[s.title, { fontSize: 25, marginBottom: 15 }]}>剧场</Text>
        <View style={{ justifyContent: "center" }}>
          <TextInput
            ref={input}
            maxLength={100}
            onSubmitEditing={() => {
              setQuery(q.trim());
              Keyboard.dismiss();
            }}
            style={[s.input, { paddingRight: 48 }]}
            value={q}
            onChangeText={setQ}
            placeholder="搜索作品名称"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            accessibilityLabel="搜索作品"
          />
          {!!q && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空搜索"
              style={{ position: "absolute", right: 0, padding: 13 }}
              onPress={() => {
                setQ("");
                setQuery("");
                input.current?.focus();
              }}
            >
              <Text style={{ color: colors.text, fontSize: 18 }}>×</Text>
            </Pressable>
          )}
        </View>
        {!q && !!hot.data?.length && (
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              gap: 9,
              alignItems: "center",
              paddingTop: 12,
            }}
          >
            <Text style={s.sub}>推荐搜索</Text>
            {hot.data.map((word) => (
              <Pressable
                key={word}
                accessibilityRole="button"
                onPress={() => {
                  Keyboard.dismiss();
                  setCategory("");
                  setQ(word);
                  setQuery(word);
                }}
                style={s.pill}
              >
                <Text style={{ fontSize: 12, color: colors.accent }}>
                  {word}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        <ScrollView
          ref={categoryScroll}
          horizontal
          accessibilityLabel="作品分类"
          showsHorizontalScrollIndicator={false}
          style={{ marginVertical: 16, flexGrow: 0 }}
          contentContainerStyle={{ flexDirection: "row", gap: 9 }}
          onLayout={(event) => {
            categoryLayout.current.viewport = event.nativeEvent.layout.width;
            centerCategory();
          }}
          onContentSizeChange={(width) => {
            categoryLayout.current.content = width;
            centerCategory();
          }}
        >
          {[{ id: "", name: "全部" }, ...(cats ?? [])].map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: category === c.id }}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                categoryLayout.current.items.set(c.id, { x, width });
                if (selectedCategory.current === c.id) centerCategory();
              }}
              onPress={() => {
                selectedCategory.current = c.id;
                setCategory(c.id);
                centerCategory();
              }}
              style={[
                s.pill,
                { flexShrink: 0 },
                category === c.id && { backgroundColor: colors.accent },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  s.pillText,
                  category === c.id && {
                    color: "#21172F",
                    fontWeight: "600",
                  },
                ]}
              >
                {c.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={[s.row, { marginBottom: 20 }]}>
          <Text style={s.label}>{query ? "搜索结果" : "全部作品"}</Text>
          <Text style={s.tiny}>
            {data && !data.hasMore ? data.items.length + " 部" : ""}
          </Text>
        </View>
      </View>
      <FlatList
        testID="theater-results"
        key={path}
        data={data ? [...data.items, ...extra] : []}
        numColumns={2}
        keyExtractor={(item) => item.id}
        onRefresh={() => {
          reload();
          hot.reload();
        }}
        refreshing={refreshing}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        columnWrapperStyle={{ gap: 14 }}
        contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 40 }}
        renderItem={({ item, index }) => (
          <View style={{ width: "48%", marginBottom: 21 }}>
            <Poster drama={item} index={index} />
          </View>
        )}
        onEndReachedThreshold={0.55}
        onEndReached={() => {
          if (!pageError) void more();
        }}
        ListEmptyComponent={
          data ? (
            <State empty="暂时没有找到，试试其他关键词。" />
          ) : (
            <State error={error} onRetry={reload} />
          )
        }
        ListFooterComponent={
          loading ? (
            <ActivityIndicator color={colors.accent} />
          ) : cursor ? (
            <Button
              title={pageError ? "加载失败，点击重试" : "发现更多"}
              onPress={more}
              subtle
            />
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}
