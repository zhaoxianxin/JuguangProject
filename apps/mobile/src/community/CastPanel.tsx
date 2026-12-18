import React, { useEffect, useState } from "react";
import { Text, View, ActivityIndicator, StyleSheet } from "react-native";
import { api, post } from "../api";
import { ApiError } from "@juguang/contracts";
import { clock } from "../Viewing";
import { s, colors, Button } from "../ui";

type Pair = {
  id: string;
  pairingCode: string;
  receiverUrl: string;
  expiresIn: number;
};
type State = {
  episodeId: string;
  ended: boolean;
  connected: boolean;
  paused: boolean;
  title: string;
  episodeNo: number;
  durationMs: number;
  positionMs: number;
};
const stop = (id: string) =>
  api("/casts/" + id, { method: "DELETE" }).catch(() => {});
export default function CastPanel({
  sid,
  stamp,
  receiverTime,
  autoNext,
}: {
  sid: string;
  receiverTime: React.MutableRefObject<{
    episodeId: string;
    positionMs: number;
  } | null>;
  autoNext: boolean;
  stamp: number;
}) {
  const [pair, set] = useState<Pair | null>(null),
    [state, display] = useState<State | null>(null),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [retry, again] = useState(0);

  useEffect(() => {
    let dead = false,
      id = "",
      timer: ReturnType<typeof setTimeout>;

    set(null);
    display(null);
    fail("");
    async function poll() {
      try {
        const value = await api<State>("/casts/" + id);
        if (dead) return;
        display(value);
        if (value.connected) receiverTime.current = value;
        timer = setTimeout(poll, 1800);
      } catch (e) {
        if (!dead) fail("连接已中断或投屏码已过期，请重新配对。");
      }
    }
    void post<Pair>("/play-sessions/" + sid + "/cast", {
      positionMs: stamp,
      autoNext,
    })
      .then((r) => {
        if (dead) {
          void stop(r.id);
          return;
        }
        set(r);
        id = r.id;
        void poll();
      })
      .catch((e) => {
        if (!dead) fail(e.message);
      });
    return () => {
      dead = true;
      clearTimeout(timer);
      if (id) void stop(id);
    };
  }, [sid, retry]);
  async function command(action: string, by = 0) {
    if (!pair || !state || busy) return;
    lock(true);
    try {
      const positionMs = Math.min(
        state.durationMs - 1,
        Math.max(0, state.positionMs + by),
      );
      const value = await api<State>("/casts/" + pair.id, {
        method: "PATCH",
        body: JSON.stringify({
          action,
          positionMs,
          episodeId: state.episodeId,
        }),
      });
      display(value);
      if (value.connected) receiverTime.current = value;
    } catch (e) {
      if (e instanceof ApiError && e.code === "EPISODE_CHANGED") {
        try {
          const value = await api<State>("/casts/" + pair.id);
          display(value);
          if (value.connected) receiverTime.current = value;
        } catch {
          fail("连接已中断，请重新配对。");
        }
      } else fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  if (error)
    return (
      <View style={styles.box}>
        <Text style={s.sub}>{error}</Text>
        <Button title="重新配对" onPress={() => again((x) => x + 1)} />
      </View>
    );
  if (!pair) return <ActivityIndicator color={colors.accent} />;
  return (
    <View style={styles.box}>
      {state?.connected ? (
        <>
          <Text style={s.label}>
            {state.ended ? "电视播放已结束" : "正在电视播放"} · 第{" "}
            {state.episodeNo} 集
          </Text>
          <Text style={styles.code}>
            {clock(state.positionMs)} / {clock(state.durationMs)}
          </Text>
          <Button
            title={
              state.ended ? "重播本集" : state.paused ? "继续播放" : "暂停播放"
            }
            disabled={busy}
            onPress={() => command(state.paused ? "PLAY" : "PAUSE")}
          />
          <View style={s.row}>
            <Button
              subtle
              title="后退 10 秒"
              onPress={() => command("SEEK", -10000)}
            />
            <Button
              subtle
              title="快进 10 秒"
              onPress={() => command("SEEK", 10000)}
            />
          </View>
          <Text style={s.sub}>
            {autoNext ? "播完自动接着看已解锁的下一集。" : "自动连播已关闭。"}
            关闭面板后在本机接着看。
          </Text>
        </>
      ) : (
        <>
          <Text style={s.label}>在电视浏览器中打开</Text>
          <Text selectable style={{ color: colors.accent, fontSize: 16 }}>
            {pair.receiverUrl}
          </Text>
          {pair.receiverUrl.includes("127.0.0.1") && (
            <Text style={{ color: colors.warm, lineHeight: 20, fontSize: 13 }}>
              本地调试地址仅限本机。电视请使用开发机开启的局域网接收地址。
            </Text>
          )}
          <Text style={s.sub}>在电视输入下方一次性投屏码</Text>
          <Text selectable style={styles.code}>
            {pair.pairingCode.slice(0, 4)} {pair.pairingCode.slice(4)}
          </Text>
          <Text style={s.sub}>
            2 分钟内有效，请勿分享。手机和电视需能访问同一服务。
          </Text>
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  box: { backgroundColor: "#2E2640", padding: 20, borderRadius: 18, gap: 12 },
  code: {
    color: "#F4E5FF",
    fontSize: 29,
    letterSpacing: 2,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
});
