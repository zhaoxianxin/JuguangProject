import { FloatingTask } from "../../src/tasks/FloatingTask";
import { createTimeline } from "../../src/community/timeline";
import Interaction from "../../src/community/Interaction";
import { Danmaku } from "../../src/community/Danmaku";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useBilling } from "../../src/commerce/BillingProvider";
import { PlaybackGuard } from "../../src/PlaybackGuard";
import Video from "../../src/VideoPlayer";
import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  Pressable,
  Switch,
  Modal,
  ScrollView,
  AppState,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { usePlayerFullscreen } from "../../src/usePlayerFullscreen";
import { EpisodeTiles } from "../../src/Viewing";
import {
  SPEEDS,
  usePlaybackPreferences,
} from "../../src/usePlaybackPreferences";
import { Episode, Page, PlaySession, DramaDetail } from "@juguang/contracts";
import { api, post } from "../../src/api";
import { useSession } from "../../src/session";
import { s, colors, Button, useApi, State } from "../../src/ui";
type Access = { canWatch: boolean; creditCost: number; unlocked: boolean };
const deviceId = "player-" + Math.random().toString(36).slice(2);
export default function PlayerPage() {
  const { full, enter, exit } = usePlayerFullscreen();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 365;
  const params = useLocalSearchParams<{ id: string; dramaId: string }>();
  const [id, setId] = useState(params.id),
    [session, setSession] = useState<PlaySession | null>(null),
    [error, setError] = useState(""),
    [version, setVersion] = useState(0),
    [picker, setPicker] = useState(false),
    [message, setMessage] = useState("");
  const { session: login, ready } = useSession();
  const { rate, autoNext, change } = usePlaybackPreferences();
  const castResume = React.useRef<{ id: string; positionMs: number } | null>(
    null,
  );
  const completing = React.useRef(false);
  const completion = React.useRef(0);
  const [settings, showSettings] = useState(false);
  const timeline = React.useMemo(
    () => createTimeline(),
    [session?.playSessionId],
  );
  const [discussing, openDiscussion] = useState(false),
    [mode, selectMode] = useState(1),
    [refresh, redraw] = useState(0);
  const chosen = React.useRef(false);
  useEffect(() => {
    void AsyncStorage.getItem("juguang.danmaku.v1")
      .then((v) => {
        if (!chosen.current && v !== null && ["0", "1", "2"].includes(v))
          selectMode(Number(v));
      })
      .catch(() => {});
  }, []);
  function setMode(n: number) {
    chosen.current = true;
    selectMode(n);
    void AsyncStorage.setItem("juguang.danmaku.v1", String(n)).catch(() => {});
  }
  const [saving, setSaving] = useState(false);
  const billing = useBilling();
  const [rights, setRights] = useState<Access | null>(null);
  const [confirmingReport, confirmReport] = useState(false);
  const [submitting, submitPending] = useState(false);
  function closePanel() {
    if (submitting) return;
    setPicker(false);
    showSettings(false);
    confirmReport(false);
  }
  const [unlocking, setUnlocking] = useState(false);
  const pendingUnlock = React.useRef(false);
  // Recheck a locked episode after a purchase on another device. Never interrupt playback.
  useEffect(() => {
    if (!login || rights?.canWatch !== false) return;
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active" && !pendingUnlock.current)
        setVersion((v) => v + 1);
    });
    return () => listener.remove();
  }, [login?.user.id, rights?.canWatch]);
  const {
    data: episodes,
    error: episodeError,
    reload: reloadEpisodes,
  } = useApi<Page<Episode>>("/dramas/" + params.dramaId + "/episodes");
  const {
    data: detail,
    reload: reloadDetail,
    revalidating,
  } = useApi<DramaDetail>("/dramas/" + params.dramaId);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    setMessage("");
    setSession(null);
    setRights(null);
    setError("");
    api<Access>("/episodes/" + id + "/access")
      .then(async (rights) => {
        if (!alive) return null;
        setRights(rights);
        if (!rights.canWatch) return null;
        return post<PlaySession>("/episodes/" + id + "/play-sessions", {
          deviceId,
        });
      })
      .then((x) => {
        if (alive && x) {
          const resume = castResume.current;
          setSession(
            resume?.id === id
              ? { ...x, resumePositionMs: resume.positionMs }
              : x,
          );
          castResume.current = null;
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [id, ready, version, login?.user.id, !!billing.wallet?.isMember]);
  const index = episodes?.items.findIndex((e) => e.id === id) ?? -1;
  const current = episodes?.items[index];
  useEffect(() => {
    completion.current++;
    completing.current = false;
    return () => {
      completion.current++;
    };
  }, [id, session?.playSessionId, autoNext, picker, settings, discussing]);
  async function finish() {
    if (completing.current) return;
    if (!autoNext || index < 0 || picker || settings || discussing) {
      if (full) exit();
      setMessage("本集已播完，可选集或重播。");
      return;
    }
    const next = episodes?.items[index + 1];
    if (!next) {
      if (full) exit();
      setMessage("这一部暂时看到这里，更多好故事在剧场等你。");
      return;
    }
    completing.current = true;
    const key = ++completion.current;
    try {
      const access = await api<Access>("/episodes/" + next.id + "/access");
      if (completion.current !== key) return;
      if (access.canWatch) setId(next.id);
      else {
        if (full) exit();
        setMessage("下一集尚未解锁，可在选集中查看解锁权益。");
      }
    } catch {
      if (completion.current === key) {
        if (full) exit();
        setMessage("暂时无法确认下一集的观看权益，请稍后重试。");
      }
    } finally {
      if (completion.current === key) completing.current = false;
    }
  }
  // Never conceal the unlock prompt or the recovery action behind fullscreen.
  useEffect(() => {
    if (full && (error || rights?.canWatch === false)) exit();
  }, [full, error, rights, exit]);
  const move = useCallback(
    (delta: number) => {
      if (index < 0 || unlocking) return;
      const e = episodes?.items[index + delta];
      if (e) setId(e.id);
      else if (delta > 0) {
        if (full) exit();
        setMessage("这一部暂时看到这里，更多好故事在剧场等你。");
      }
    },
    [episodes, index, unlocking, full, exit],
  );
  async function unlockEpisode() {
    if (!login || !rights || rights.canWatch || pendingUnlock.current) return;
    pendingUnlock.current = true;
    setUnlocking(true);
    setError("");
    const path = "/episodes/" + id;
    try {
      try {
        await post(path + "/unlock");
      } catch (e) {
        // A lost response does not mean the transaction failed. Read, never replay the debit.
        const verified = await api<Access>(path + "/access").catch(() => null);
        if (!verified?.canWatch) throw e;
      }
      setRights(null);
      reloadDetail();
      void billing.refresh().catch(() => {});
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pendingUnlock.current = false;
      setUnlocking(false);
    }
  }
  async function favorite() {
    if (!login) {
      router.push("/login");
      return;
    }
    if (saving || !detail) return;
    setSaving(true);
    try {
      await api("/me/favorites/" + params.dramaId, {
        method: detail.isFavorite ? "DELETE" : "PUT",
      });
      setMessage(detail.isFavorite ? "已取消追剧" : "已加入追剧清单");
      reloadDetail();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function report() {
    if (submitting) return;
    submitPending(true);
    try {
      await post("/reports", {
        dramaId: params.dramaId,
        episodeId: id,
        reason: "CONTENT_REVIEW",
        description: "用户在播放器发起内容复核请求",
      });
      setMessage("举报已提交，我们会尽快复核");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      submitPending(false);
      showSettings(false);
      confirmReport(false);
    }
  }
  return (
    <View style={[s.screen, { backgroundColor: "#050507" }]}>
      <Stack.Screen
        options={{
          // Explicitly override the root stack's portrait lock only while fullscreen.
          orientation: full ? "default" : "portrait_up",
          statusBarHidden: full,
          navigationBarHidden: full,
          gestureEnabled: !full,
        }}
      />
      <View style={{ flex: 1 }}>
        {session ? (
          <PlaybackGuard onRestore={() => setVersion((v) => v + 1)}>
            <Video
              key={session.playSessionId}
              session={session}
              timeline={timeline}
              rate={rate}
              durationMs={current?.durationMs}
              onNext={() => void finish()}
              onSwipe={move}
              onError={setError}
              onEpoch={() => setVersion((v) => v + 1)}
            >
              {mode > 0 && (
                <Danmaku
                  timeline={timeline}
                  episode={id}
                  mode={mode}
                  refresh={refresh}
                />
              )}
            </Video>
          </PlaybackGuard>
        ) : rights && !rights.canWatch ? (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              paddingHorizontal: 24,
              paddingTop: 94,
              paddingBottom: 30,
              gap: 15,
            }}
          >
            <Text
              style={{
                color: colors.accent,
                textAlign: "center",
                fontWeight: "600",
              }}
            >
              {current ? "第 " + current.episodeNo + " 集 · " : ""}
              {login
                ? "可用积分 " + (billing.wallet?.balance ?? "—")
                : "会员或积分解锁"}
            </Text>
            <Text style={[s.title, { textAlign: "center" }]}>继续这个故事</Text>
            <Text style={[s.sub, { textAlign: "center" }]}>
              此集需 {rights.creditCost} 积分解锁，或订阅会员畅看全集。
            </Text>
            {login ? (
              <Button
                title={
                  unlocking ? "正在解锁…" : `使用 ${rights.creditCost} 积分解锁`
                }
                disabled={unlocking}
                onPress={unlockEpisode}
              />
            ) : (
              <Button
                title="登录查看解锁权益"
                onPress={() => router.push("/login")}
              />
            )}
            <Button
              title="订阅会员 / 购买积分"
              disabled={unlocking}
              onPress={() => router.push("/membership")}
              subtle
            />
            <Button
              title="已购买，刷新权益"
              disabled={unlocking}
              onPress={() => {
                void billing.refresh().catch(() => {});
                setVersion((v) => v + 1);
              }}
              subtle
            />
            <Text style={[s.sub, { textAlign: "center" }]}>
              本集仅扣一次积分，同一账号可反复观看。自动连播不会扣费。
            </Text>
          </ScrollView>
        ) : (
          <View style={{ flex: 1, justifyContent: "center" }}>
            <State error={error} onRetry={() => setVersion((v) => v + 1)} />
          </View>
        )}
        {!full && <FloatingTask placement="player" />}
      </View>
      <SafeAreaView
        pointerEvents="box-none"
        style={{ position: "absolute", top: 0, left: 0, right: 0 }}
        edges={["top", "left", "right"]}
      >
        <View
          pointerEvents="box-none"
          style={[
            s.row,
            { paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
          ]}
        >
          <Pressable
            onPress={() => {
              if (full) exit();
              else if (router.canGoBack()) router.back();
              else router.replace("/");
            }}
            accessibilityRole="button"
            accessibilityLabel={full ? "返回普通播放" : "返回"}
            style={{
              backgroundColor: "#00000055",
              borderRadius: 24,
              width: 40,
              height: 40,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#fff", fontSize: 25 }}>‹</Text>
          </Pressable>
          <Text
            style={{
              fontSize: 10,
              color: "#DED6E8",
              backgroundColor: "#00000055",
              padding: 9,
              borderRadius: 15,
              flexShrink: 1,
              textAlign: "center",
            }}
          >
            {session?.aiDisclosure.text || "竖屏沉浸观看"}
          </Text>
          {((session && !error) || full) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={full ? "退出全屏" : "全屏播放"}
              hitSlop={4}
              onPress={full ? exit : enter}
              style={({ pressed }) => ({
                backgroundColor: pressed ? "#000000C0" : "#00000080",
                height: 38,
                paddingHorizontal: 12,
                borderRadius: 20,
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
              })}
            >
              <View
                style={{
                  width: 15,
                  height: 15,
                  flexWrap: "wrap",
                  flexDirection: "row",
                  gap: 3,
                }}
              >
                {[0, 1, 2, 3].map((i) => {
                  const corner = full ? 3 - i : i;
                  return (
                    <View
                      key={i}
                      style={{
                        width: 6,
                        height: 6,
                        borderColor: "white",
                        borderTopWidth: corner < 2 ? 2 : 0,
                        borderBottomWidth: corner >= 2 ? 2 : 0,
                        borderLeftWidth: corner % 2 === 0 ? 2 : 0,
                        borderRightWidth: corner % 2 === 1 ? 2 : 0,
                      }}
                    />
                  );
                })}
              </View>
              <Text style={{ fontSize: 13, color: "white", fontWeight: "600" }}>
                {full ? "退出全屏" : "全屏"}
              </Text>
            </Pressable>
          )}
        </View>
      </SafeAreaView>
      <SafeAreaView
        edges={["bottom"]}
        style={{
          display: full ? "none" : "flex",
          backgroundColor: "#111116",
          paddingHorizontal: 16,
          paddingTop: 14,
        }}
      >
        <Text
          numberOfLines={1}
          style={{ color: colors.text, fontWeight: "700", fontSize: 19 }}
        >
          {detail?.card.title || "剧光播放器"}
        </Text>
        <Text
          numberOfLines={1}
          style={[s.tiny, { marginTop: 7, fontSize: 12 }]}
        >
          第 {current?.episodeNo ?? "—"} 集 · {current?.title || "正在准备故事"}
        </Text>
        {session && rights?.unlocked && (
          <Text style={[s.tiny, { color: "#90DCC0", marginTop: 5 }]}>
            已解锁 · 重看不扣积分
          </Text>
        )}
        {session && (
          <Interaction
            autoNext={autoNext}
            onCastReturn={(episodeId, positionMs) => {
              castResume.current = { id: episodeId, positionMs };
              if (episodeId === id) setVersion((v) => v + 1);
              else setId(episodeId);
            }}
            key={session.playSessionId}
            episode={id}
            sid={session.playSessionId}
            timeline={timeline}
            duration={current?.durationMs}
            mode={mode}
            setMode={setMode}
            invalidate={() => redraw((n) => n + 1)}
            panelOpen={openDiscussion}
          />
        )}
        <View style={[s.row, { marginTop: 4, flexWrap: "wrap", columnGap: 6 }]}>
          <Pressable
            accessibilityRole="button"
            style={{ paddingVertical: 16 }}
            disabled={unlocking}
            onPress={() => setPicker(true)}
          >
            <Text style={{ fontSize: 13, color: colors.text }}>
              {compact
                ? "选集"
                : "选集 · " + (episodes?.items.length ?? 0) + " 集"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="播放设置"
            style={{ paddingVertical: 16 }}
            onPress={() => showSettings(true)}
          >
            <Text style={{ fontSize: 13, color: colors.text }}>
              {rate}× 设置
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={{ paddingVertical: 16 }}
            disabled={saving || (!!login && revalidating)}
            onPress={favorite}
          >
            <Text style={{ fontSize: 13, color: colors.accent }}>
              {detail?.isFavorite ? "♥ 已追剧" : "♡ 追剧"}
            </Text>
          </Pressable>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: compact ? 12 : 18,
            }}
          >
            {([-1, 1] as const).map((delta) => {
              const disabled =
                unlocking || index < 0 || !episodes?.items[index + delta];
              const label = delta < 0 ? "上一集" : "下一集";
              return (
                <Pressable
                  key={delta}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => move(delta)}
                  style={({ pressed }) => ({
                    paddingVertical: 16,
                    opacity: disabled ? 0.42 : pressed ? 0.65 : 1,
                  })}
                >
                  <Text style={{ fontSize: 13, color: colors.text }}>
                    {delta < 0 ? "‹ 上一集" : "下一集 ›"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {!!session && !!error && (
          <Button
            title="重新播放"
            onPress={() => setVersion((v) => v + 1)}
            subtle
          />
        )}
        {!!(message || error) && (
          <Text style={[s.tiny, { color: colors.warm, paddingBottom: 12 }]}>
            {error || message}
          </Text>
        )}
      </SafeAreaView>
      <Modal
        visible={picker || settings}
        animationType="slide"
        transparent
        onRequestClose={closePanel}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#00000088",
            justifyContent: "flex-end",
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭面板"
            style={{ flex: 1 }}
            onPress={closePanel}
          />
          <SafeAreaView
            edges={["bottom"]}
            style={{
              backgroundColor: colors.panel,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              maxHeight: "75%",
            }}
          >
            <View
              style={[s.row, { paddingHorizontal: 20, paddingVertical: 18 }]}
            >
              <Text style={s.label}>{picker ? "全部剧集" : "播放设置"}</Text>
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={closePanel}
              >
                <Text style={{ color: colors.accent }}>完成</Text>
              </Pressable>
            </View>
            <ScrollView
              contentContainerStyle={{
                paddingHorizontal: 20,
                paddingBottom: 24,
              }}
            >
              {confirmingReport ? (
                <View style={{ gap: 16 }}>
                  <Text style={{ color: colors.text, lineHeight: 23 }}>
                    确认提交当前剧集进行内容复核？
                  </Text>
                  <Button
                    title={submitting ? "提交中…" : "提交举报"}
                    disabled={submitting}
                    onPress={report}
                  />
                  <Button
                    title="取消"
                    subtle
                    disabled={submitting}
                    onPress={() => confirmReport(false)}
                  />
                </View>
              ) : picker ? (
                episodes ? (
                  <EpisodeTiles
                    episodes={episodes.items}
                    current={id}
                    unlocked={
                      rights?.unlocked && current
                        ? [
                            ...(detail?.unlockedEpisodeNos ?? []),
                            current.episodeNo,
                          ]
                        : detail?.unlockedEpisodeNos
                    }
                    member={billing.wallet?.isMember}
                    choose={(e) => {
                      setPicker(false);
                      setId(e.id);
                    }}
                  />
                ) : (
                  <State error={episodeError} onRetry={reloadEpisodes} />
                )
              ) : (
                <>
                  <Text style={[s.sub, { marginTop: 0, marginBottom: 12 }]}>
                    播放速度
                  </Text>
                  <View style={{ flexDirection: "row", gap: 7 }}>
                    {SPEEDS.map((speed) => (
                      <Pressable
                        accessibilityRole="button"
                        key={speed}
                        accessibilityState={{ selected: speed === rate }}
                        onPress={() => change({ rate: speed })}
                        style={{
                          flex: 1,
                          paddingVertical: 13,
                          borderRadius: 12,
                          alignItems: "center",
                          backgroundColor:
                            speed === rate ? colors.accent : "#30313D",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "600",
                            color: speed === rate ? "#1B1927" : colors.text,
                          }}
                        >
                          {speed}×
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={[s.row, { marginTop: 24, gap: 12 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text, fontSize: 16 }}>
                        自动播放下一集
                      </Text>
                      <Text style={s.sub}>
                        遇到未解锁的剧集会暂停，不会自动扣除积分。
                      </Text>
                    </View>
                    <Switch
                      accessibilityLabel="自动播放下一集"
                      value={autoNext}
                      onValueChange={(value) => change({ autoNext: value })}
                      trackColor={{ true: colors.accent, false: "#52505D" }}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      if (login) confirmReport(true);
                      else {
                        closePanel();
                        router.push("/login");
                      }
                    }}
                    style={{
                      marginTop: 21,
                      borderTopWidth: 1,
                      borderTopColor: colors.line,
                      paddingVertical: 16,
                    }}
                  >
                    <Text style={{ color: colors.warm }}>举报本集</Text>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}
