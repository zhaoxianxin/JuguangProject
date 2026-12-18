import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  TextInput,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { s, colors, useApi, State, Button } from "../ui";
import { useSession } from "../session";
import { useBilling } from "../commerce/BillingProvider";
import { api, post } from "../api";
import { Pager, clock } from "../Viewing";
import type { NumberPage } from "@juguang/contracts";
import type { Timeline, Message } from "./timeline";
import { windowStart } from "./Danmaku";
import CastPanel from "./CastPanel";
import LanCastPanel from "../casting/LanCastPanel";
type Panel = "comment" | "dan" | "tv" | "blocked";
function Link({
  label,
  action,
  active = false,
  danger = false,
  disabled = false,
}: {
  label: string;
  action: () => void;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => [
        styles.link,
        { opacity: pressed || disabled ? 0.55 : 1 },
      ]}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: active ? "700" : "500",
          color: danger ? "#FF988E" : active ? colors.accent : "#C4C1CE",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
type Props = {
  episode: string;
  sid: string;
  timeline: Timeline;
  duration?: number;
  mode: number;
  setMode: (n: number) => void;
  invalidate: () => void;
  panelOpen: (b: boolean) => void;
  autoNext: boolean;
  onCastReturn: (episodeId: string, positionMs: number) => void;
};
export default function Interaction({
  episode,
  sid,
  timeline,
  duration,
  mode,
  setMode,
  invalidate,
  panelOpen,
  autoNext,
  onCastReturn,
}: Props) {
  const { session } = useSession(),
    { wallet } = useBilling();
  const [panel, show] = useState<Panel | null>(null),
    [stamp, mark] = useState(0),
    [spoiler, setSpoiler] = useState(false),
    [attach, toggle] = useState(false);
  const [draft, write] = useState(""),
    [notice, notify] = useState(""),
    [busy, saving] = useState(false);
  const [page, go] = useState(1),
    [sort, order] = useState("NEW");
  const [more, expand] = useState(""),
    [revealed, reveal] = useState<string[]>([]);
  const [lanActive, setLanActive] = useState(false),
    [lanReset, resetLan] = useState(0);
  const stopLan = useRef<(() => Promise<void>) | null>(null);
  const dan = panel === "dan",
    comments = panel === "comment",
    tv = panel === "tv";
  const path = "/episodes/" + episode + "/messages";
  const feed = useApi<NumberPage<Message>>(
    comments
      ? path + "?page=" + page + "&pageSize=10&sort=" + sort
      : dan
        ? path + "?kind=DANMAKU&startMs=" + windowStart(stamp)
        : null,
  );
  const moments = useApi<{ positionMs: number; viewers: number }[]>(
    comments ? "/episodes/" + episode + "/moments" : null,
  );
  const blocked = useApi<{ id: string; name: string }[]>(
    panel === "blocked" ? "/me/blocked" : null,
  );
  const wasPlaying = useRef(false),
    locked = useRef(false),
    receiverTime = useRef<{ episodeId: string; positionMs: number } | null>(
      null,
    );
  function open(next: Panel) {
    if (!panel) {
      wasPlaying.current = timeline.playing;
      timeline.driver?.pause();
      mark(Math.min(timeline.ms, Math.max(0, (duration ?? Infinity) - 1)));
    }
    panelOpen(true);
    show(next);
    notify("");
    expand("");
    setSpoiler(false);
    toggle(false);
    write("");
    go(1);
  }
  async function close(resume = true) {
    if (locked.current) return;
    if (tv && lanActive && stopLan.current) {
      locked.current = true;
      try {
        await stopLan.current();
      } finally {
        locked.current = false;
      }
    }
    Keyboard.dismiss();
    show(null);
    panelOpen(false);
    if (resume && tv && receiverTime.current?.episodeId)
      onCastReturn(
        receiverTime.current.episodeId,
        receiverTime.current.positionMs,
      );
    else if (resume && (wasPlaying.current || tv))
      timeline.driver?.seek(
        tv ? (receiverTime.current?.positionMs ?? timeline.ms) : timeline.ms,
        wasPlaying.current,
      );
    receiverTime.current = null;
  }
  useEffect(() => () => panelOpen(false), []);
  function account() {
    close(false);
    router.push(session ? "/membership" : "/login");
  }
  async function run(fn: () => Promise<void>) {
    if (locked.current) return;
    saving(true);
    locked.current = true;
    notify("");
    try {
      await fn();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      saving(false);
      locked.current = false;
    }
  }
  function send() {
    if (!draft.trim()) return;
    void run(async () => {
      await post(path, {
        kind: dan ? "DANMAKU" : "COMMENT",
        body: draft.trim(),
        positionMs: dan || attach ? stamp : null,
        spoiler: !dan && spoiler,
      });
      write("");
      setSpoiler(false);
      toggle(false);
      Keyboard.dismiss();
      order("NEW");
      go(1);
      feed.reload();
      notify("已提交审核，通过后其他观众即可看到。");
    });
  }
  function act(item: Message, op: string) {
    if (!session) {
      account();
      return;
    }
    void run(async () => {
      await api("/messages/" + item.id + (op === "delete" ? "" : "/" + op), {
        method: op === "delete" ? "DELETE" : "PUT",
      });
      expand("");
      feed.reload();
      if (["delete", "block", "flag"].includes(op)) {
        invalidate();
        if (comments) moments.reload();
      }
      if (op === "block") notify("已屏蔽该用户的评论和弹幕");
      if (op === "flag") notify("已隐藏并提交复核");
    });
  }
  const title = comments
    ? "本集评论"
    : dan
      ? "弹幕空间"
      : tv
        ? "电视投屏"
        : "屏蔽名单";
  const canPost = !!session && (!dan || !!wallet?.isMember);
  const limit = dan ? 40 : 500;
  const content = feed.data?.items ?? [];
  return (
    <>
      <View style={styles.tools}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="本集评论"
          onPress={() => open("comment")}
          style={styles.comment}
        >
          <Text numberOfLines={1} style={{ color: "#D0CCDA", fontSize: 13 }}>
            聊聊这一集…
          </Text>
        </Pressable>
        <Link
          label={mode ? "弹幕 · 开" : "弹幕 · 关"}
          action={() => open("dan")}
          active={!!mode}
        />
        <Link label="投屏" action={() => open("tv")} />
      </View>
      <Modal
        visible={panel !== null}
        animationType="slide"
        transparent
        onRequestClose={() => close()}
      >
        <KeyboardAvoidingView
          style={{
            flex: 1,
            justifyContent: "flex-end",
            backgroundColor: "#0009",
          }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <Pressable
            accessibilityLabel="收起面板"
            style={{ flex: 1 }}
            onPress={() => close()}
          />
          <SafeAreaView
            edges={["bottom"]}
            style={[styles.sheet, { height: tv ? "67%" : "78%" }]}
          >
            <View style={[s.row, { paddingVertical: 8 }]}>
              <Text style={s.label}>
                {title}
                {comments && feed.data?.total ? " · " + feed.data.total : ""}
              </Text>
              <Link
                label={tv ? "关闭并断开" : "完成"}
                action={() => close()}
                disabled={busy}
                active
              />
            </View>
            {comments && (
              <View style={s.row}>
                <View style={{ flexDirection: "row", gap: 16 }}>
                  {["NEW", "HOT"].map((v, i) => (
                    <Link
                      key={v}
                      label={i ? "最热" : "最新"}
                      active={sort === v}
                      action={() => {
                        go(1);
                        order(v);
                      }}
                    />
                  ))}
                </View>
                {!!session && (
                  <Link label="屏蔽名单" action={() => open("blocked")} />
                )}
              </View>
            )}
            {dan && (
              <View style={s.row}>
                {["关闭弹幕", "轻量单行", "标准三行"].map((label, i) => (
                  <Link
                    label={label}
                    key={i}
                    action={() => setMode(i)}
                    active={mode === i}
                  />
                ))}
              </View>
            )}
            {tv ? (
              <ScrollView>
                {!session || !wallet?.isMember ? (
                  <View style={styles.vip}>
                    <Text style={s.label}>大屏接着看</Text>
                    <Text style={styles.muted}>
                      VIP
                      可将当前作品投到电视浏览器，已解锁剧集可连续播放，手机用作遥控器。电视无需登录。
                    </Text>
                    <Button
                      title={session ? "查看会员方案" : "登录查看会员权益"}
                      onPress={account}
                    />
                  </View>
                ) : (
                  <>
                    {!lanActive ? (
                      <CastPanel
                        autoNext={autoNext}
                        receiverTime={receiverTime}
                        sid={sid}
                        stamp={stamp}
                      />
                    ) : (
                      <Button
                        subtle
                        title="使用浏览器配对投屏"
                        onPress={() => {
                          void stopLan.current?.().then(() => {
                            resetLan((n) => n + 1);
                            setLanActive(false);
                          });
                        }}
                      />
                    )}
                    <LanCastPanel
                      key={lanReset}
                      sid={sid}
                      stamp={stamp}
                      autoNext={autoNext}
                      receiverTime={receiverTime}
                      onActive={setLanActive}
                      stopRef={stopLan}
                    />
                  </>
                )}
              </ScrollView>
            ) : panel === "blocked" ? (
              <ScrollView>
                <Link label="‹ 返回本集评论" action={() => open("comment")} />
                {!blocked.data ? (
                  <State error={blocked.error} onRetry={blocked.reload} />
                ) : !blocked.data.length ? (
                  <State empty="还没有屏蔽任何用户" />
                ) : (
                  blocked.data.map((u) => (
                    <View key={u.id} style={s.row}>
                      <Text style={styles.body}>{u.name}</Text>
                      <Link
                        label="解除屏蔽"
                        action={() =>
                          void run(async () => {
                            await api("/me/blocked/" + u.id, {
                              method: "DELETE",
                            });
                            blocked.reload();
                            invalidate();
                          })
                        }
                      />
                    </View>
                  ))
                )}
              </ScrollView>
            ) : (
              <ScrollView
                key={(panel ?? "") + sort + page}
                keyboardShouldPersistTaps="handled"
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 10 }}
              >
                {comments && page === 1 && !!moments.data?.length && (
                  <View
                    style={{
                      backgroundColor: "#30273D",
                      padding: 13,
                      borderRadius: 15,
                      marginBottom: 12,
                    }}
                  >
                    <Text
                      style={{
                        color: "#F2D8B5",
                        fontWeight: "700",
                        fontSize: 14,
                      }}
                    >
                      高能时刻
                    </Text>
                    <Text style={styles.muted}>
                      大家都在聊的片段 · 点击回看
                    </Text>
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        gap: 12,
                      }}
                    >
                      {moments.data.map((m) => (
                        <Link
                          key={m.positionMs}
                          active
                          label={
                            "▶ " +
                            clock(m.positionMs) +
                            " · " +
                            m.viewers +
                            "人"
                          }
                          action={() => {
                            close(false);
                            timeline.driver?.seek(
                              Math.max(0, m.positionMs - 2000),
                              true,
                            );
                          }}
                        />
                      ))}
                    </View>
                  </View>
                )}
                {dan && (
                  <Text style={styles.muted}>
                    当前片段 · {clock(stamp)} 附近的弹幕
                  </Text>
                )}
                {!feed.data ? (
                  <State error={feed.error} onRetry={feed.reload} />
                ) : !content.length ? (
                  <State
                    empty={
                      dan
                        ? "这一段还没有弹幕"
                        : "还没有人留言，来说说你的感受吧。"
                    }
                  />
                ) : (
                  content.map((m) => {
                    const hidden =
                      m.spoiler && !m.mine && !revealed.includes(m.id);
                    return (
                      <View key={m.id} style={styles.row}>
                        <View style={s.row}>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: colors.accent,
                              fontWeight: "600",
                              flex: 1,
                              fontSize: 13,
                            }}
                          >
                            {m.featured ? "精选 · " : ""}
                            {m.name}
                            {m.mine ? " · 我" : ""}
                          </Text>
                          {m.status === "PENDING" ? (
                            <Text style={{ color: colors.warm, fontSize: 12 }}>
                              仅自己可见 · 待审核
                            </Text>
                          ) : (
                            <Text style={styles.muted}>
                              {new Date(m.createdAt).toLocaleDateString()}
                            </Text>
                          )}
                        </View>
                        {hidden ? (
                          <Pressable
                            accessibilityRole="button"
                            style={styles.concealed}
                            onPress={() => reveal((old) => [...old, m.id])}
                          >
                            <Text style={styles.muted}>含剧透 · 点击查看</Text>
                          </Pressable>
                        ) : (
                          <Text selectable style={styles.body}>
                            {m.body}
                          </Text>
                        )}
                        <View style={s.row}>
                          <View style={{ flexDirection: "row", gap: 18 }}>
                            {m.positionMs !== null && (
                              <Link
                                label={"▶ " + clock(m.positionMs)}
                                active
                                action={() => {
                                  close(false);
                                  timeline.driver?.seek(m.positionMs!, true);
                                }}
                              />
                            )}
                            {m.status === "VISIBLE" && (
                              <Link
                                active={m.liked}
                                label={(m.liked ? "♥ " : "♡ ") + m.likes}
                                action={() =>
                                  act(m, m.liked ? "unlike" : "like")
                                }
                              />
                            )}
                          </View>
                          <Link
                            label={more === m.id ? "收起" : "更多"}
                            action={() => expand(more === m.id ? "" : m.id)}
                          />
                        </View>
                        {more === m.id && (
                          <View
                            style={{
                              flexDirection: "row",
                              gap: 20,
                              justifyContent: "flex-end",
                            }}
                          >
                            {m.mine ? (
                              <Link
                                label="确认删除"
                                danger
                                action={() => act(m, "delete")}
                              />
                            ) : (
                              <>
                                <Link
                                  label="屏蔽作者"
                                  action={() => act(m, "block")}
                                />
                                <Link
                                  label="举报并隐藏"
                                  danger
                                  action={() => act(m, "flag")}
                                />
                              </>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
                {comments && feed.data && (
                  <Pager
                    page={feed.data.page}
                    pages={feed.data.totalPages}
                    change={go}
                  />
                )}
              </ScrollView>
            )}
            {!!notice && (
              <Text
                accessibilityLiveRegion="polite"
                style={{ color: colors.warm, fontSize: 12, marginVertical: 5 }}
              >
                {notice}
              </Text>
            )}
            {(comments || dan) && (
              <View
                style={{
                  paddingBottom: 12,
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                  paddingTop: 9,
                }}
              >
                {canPost ? (
                  <>
                    <View style={[s.row, { gap: 8 }]}>
                      <TextInput
                        value={draft}
                        onChangeText={write}
                        editable={!busy}
                        multiline={!dan}
                        maxLength={limit}
                        accessibilityLabel={dan ? "弹幕内容" : "评论内容"}
                        style={[
                          s.input,
                          { flex: 1, maxHeight: 90, paddingVertical: 11 },
                        ]}
                        placeholder={
                          dan
                            ? "在 " + clock(stamp) + " 发弹幕"
                            : "留下纯文字评论…"
                        }
                        placeholderTextColor={colors.muted}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={busy || !draft.trim()}
                        style={[
                          s.button,
                          {
                            opacity: draft.trim() ? 1 : 0.5,
                            paddingHorizontal: 16,
                          },
                        ]}
                        onPress={send}
                      >
                        {busy ? (
                          <ActivityIndicator />
                        ) : (
                          <Text style={s.buttonText}>发送</Text>
                        )}
                      </Pressable>
                    </View>
                    <View style={s.row}>
                      {comments ? (
                        <>
                          <Link
                            label={
                              (attach ? "✓ " : "") + "带上 " + clock(stamp)
                            }
                            active={attach}
                            action={() => toggle(!attach)}
                          />
                          <Link
                            label={(spoiler ? "✓ " : "") + "含剧透"}
                            active={spoiler}
                            action={() => setSpoiler(!spoiler)}
                          />
                        </>
                      ) : (
                        <Text style={styles.muted}>VIP 弹幕 · 审核后展示</Text>
                      )}
                      <Text style={styles.muted}>
                        {draft.length}/{limit}
                      </Text>
                    </View>
                  </>
                ) : (
                  <Button
                    title={
                      !session
                        ? dan
                          ? "登录会员发弹幕"
                          : "登录参与讨论"
                        : "VIP 可发弹幕 · 查看会员"
                    }
                    onPress={account}
                  />
                )}
              </View>
            )}
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  tools: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 10 },
  comment: {
    flex: 1,
    backgroundColor: "#262630",
    paddingHorizontal: 15,
    paddingVertical: 11,
    borderRadius: 20,
  },
  link: { justifyContent: "center", minHeight: 39, paddingHorizontal: 3 },
  sheet: {
    backgroundColor: "#1A1A23",
    paddingHorizontal: 19,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
  },
  row: {
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 6,
  },
  body: { color: "#F4F3F8", lineHeight: 22, fontSize: 15 },
  muted: { color: "#AAA8B8", fontSize: 12, lineHeight: 19 },
  concealed: { padding: 12, backgroundColor: "#2B2937", borderRadius: 10 },
  vip: {
    padding: 22,
    gap: 16,
    backgroundColor: "#2A2438",
    borderRadius: 18,
    marginTop: 16,
  },
});
