import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  Text,
  View,
} from "react-native";
import { api } from "../api";
import { Button, colors, s } from "../ui";
import { clock } from "../Viewing";
import { LanSession, type LanView, type Television } from "./lan-session";
import { lanTransport, prepareLanDiscovery } from "./native";

export default function LanCastPanel({
  sid,
  stamp,
  autoNext,
  receiverTime,
  onActive,
  stopRef,
}: {
  sid: string;
  stamp: number;
  autoNext: boolean;
  receiverTime: React.MutableRefObject<{
    episodeId: string;
    positionMs: number;
  } | null>;
  onActive: (active: boolean) => void;
  stopRef: React.MutableRefObject<(() => Promise<void>) | null>;
}) {
  const [devices, list] = useState<Television[]>([]),
    [searching, search] = useState(false);
  const [value, display] = useState<LanView | null>(null),
    [error, fail] = useState("");
  const [busy, lock] = useState(false),
    [connecting, mark] = useState("");
  const live = useRef(true),
    scan = useRef(0),
    callback = useRef(onActive);
  callback.current = onActive;
  const engine = useRef<LanSession | null>(null);
  if (!engine.current && lanTransport)
    engine.current = new LanSession(
      lanTransport,
      (path, body, method) =>
        api(path, {
          method: method ?? (body ? "POST" : "GET"),
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      (next) => {
        if (!live.current) return;
        display(next);
        if (next)
          receiverTime.current = {
            episodeId: next.grant.episodeId,
            positionMs: next.positionMs,
          };
      },
    );
  async function discover() {
    if (!lanTransport || searching) return;
    const key = ++scan.current;
    search(true);
    fail("");
    list([]);
    try {
      await prepareLanDiscovery();
      const found = await lanTransport.discover(5000);
      if (live.current && key === scan.current) list(found);
    } catch (e) {
      if (live.current && key === scan.current)
        fail((e as Error).message || "搜索失败，请确认本地网络权限已开启。");
    } finally {
      if (live.current && key === scan.current) search(false);
    }
  }
  async function disconnect() {
    await engine.current?.disconnect();
    if (live.current) callback.current(false);
  }
  useEffect(() => {
    live.current = true;
    stopRef.current = disconnect;
    void discover();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (AppState.currentState === "active") await engine.current?.poll();
      } catch (e) {
        if (live.current) {
          fail((e as Error).message || "电视连接中断，请重新连接。");
          await disconnect();
        }
      }
      if (live.current) timer = setTimeout(poll, 1500);
    }
    timer = setTimeout(poll, 1500);
    return () => {
      live.current = false;
      scan.current++;
      clearTimeout(timer);
      lanTransport?.stopDiscovery();
      stopRef.current = null;
      void engine.current?.disconnect();
    };
  }, []);
  async function connect(device: Television) {
    if (busy || !engine.current) return;
    lock(true);
    mark(device.id);
    fail("");
    callback.current(true);
    try {
      await engine.current.connect(device, sid, stamp, autoNext);
    } catch (e) {
      if (live.current) {
        fail((e as Error).message);
        callback.current(false);
      }
    } finally {
      if (live.current) {
        lock(false);
        mark("");
      }
    }
  }
  async function command(action: "PLAY" | "PAUSE" | "SEEK", delta = 0) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await engine.current?.command(action, delta);
    } catch (e) {
      if (live.current) fail((e as Error).message);
    } finally {
      if (live.current) lock(false);
    }
  }
  return (
    <View
      style={{
        backgroundColor: "#2E2640",
        padding: 20,
        borderRadius: 18,
        gap: 13,
        marginTop: 20,
      }}
    >
      <Text style={s.label}>附近电视</Text>
      <Text style={s.sub}>
        连接同一 Wi-Fi，点击电视即可投屏，无需打开电视浏览器。
      </Text>
      {!lanTransport ? (
        <Text style={s.sub}>
          {Platform.OS === "web"
            ? "请使用 iOS 或 Android App 搜索电视。"
            : "请安装含附近电视功能的新版 App 后搜索。"}
        </Text>
      ) : (
        <>
          {value ? (
            <>
              <Text style={{ color: colors.accent }}>
                {value.device.name} · 第 {value.grant.episodeNo} 集
              </Text>
              <Text style={s.sub}>
                {clock(value.positionMs)} / {clock(value.grant.durationMs)}
              </Text>
              {value.grant.ended && (
                <Text style={s.sub}>
                  {value.grant.endReason === "SERIES_END"
                    ? "本剧已播完"
                    : "本集已播完，下一集未继续播放"}
                </Text>
              )}
              <Button
                title={
                  value.grant.ended
                    ? "重播本集"
                    : value.paused
                      ? "继续播放"
                      : "暂停播放"
                }
                disabled={busy}
                onPress={() =>
                  void command(
                    value.paused || value.grant.ended ? "PLAY" : "PAUSE",
                  )
                }
              />
              <View style={s.row}>
                <Button
                  subtle
                  title="后退 10 秒"
                  disabled={busy || value.grant.ended}
                  onPress={() => void command("SEEK", -10000)}
                />
                <Button
                  subtle
                  title="快进 10 秒"
                  disabled={busy || value.grant.ended}
                  onPress={() => void command("SEEK", 10000)}
                />
              </View>
              <Button
                subtle
                title="断开附近电视"
                disabled={busy}
                onPress={() => void disconnect()}
              />
            </>
          ) : (
            <>
              {(searching || connecting) && (
                <ActivityIndicator color={colors.accent} />
              )}
              {searching && <Text style={s.sub}>正在搜索同网内的电视…</Text>}
              {devices.map((device) => (
                <Button
                  key={device.id}
                  title={
                    connecting === device.id
                      ? "正在连接 " + device.name + "…"
                      : device.name
                  }
                  subtle
                  disabled={busy}
                  onPress={() => void connect(device)}
                />
              ))}
              {!searching && !devices.length && !error && (
                <Text style={s.sub}>
                  暂未发现电视。请确认电视在线，与 App 连接同一 Wi-Fi，并支持
                  DLNA 投屏。
                </Text>
              )}
              <Button
                title={searching ? "正在搜索…" : "重新搜索电视"}
                subtle
                disabled={searching || busy}
                onPress={() => void discover()}
              />
            </>
          )}
        </>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: colors.warm }}>
          {error}
        </Text>
      )}
    </View>
  );
}
