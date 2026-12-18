import type { Timeline } from "./community/timeline";
import { quality } from "./telemetry";
import React, { useEffect, useRef, useCallback } from "react";
import { View, AppState, PanResponder, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { PlaySession } from "@juguang/contracts";
import { post, mediaUrl } from "./api";
import { progressWriter } from "./data/playback-progress";
export default function Video({
  session,
  timeline,
  children,
  rate,
  durationMs,
  onNext,
  onSwipe,
  onError,
  onEpoch,
}: {
  session: PlaySession;
  timeline: Timeline;
  children?: React.ReactNode;
  rate: number;
  durationMs?: number;
  onNext: () => void;
  onSwipe: (d: number) => void;
  onError: (m: string) => void;
  onEpoch: () => void;
}) {
  const player = useVideoPlayer(
    { uri: mediaUrl(session.manifestUrl), contentType: "hls" },
    (p) => {
      if (Platform.OS === "ios") p.allowsExternalPlayback = false;
      p.timeUpdateEventInterval = 0.25;
      p.currentTime = session.resumePositionMs / 1000;
      p.play();
    },
  );
  useFocusEffect(
    useCallback(
      () => () => {
        try {
          player.pause();
        } catch {}
      },
      [player],
    ),
  );
  const lastTime = useRef(session.resumePositionMs),
    next = useRef(onNext),
    error = useRef(onError),
    epoch = useRef(onEpoch),
    active = useRef(session);
  const maxMs = useRef(durationMs);
  maxMs.current = durationMs;
  const speed = useRef(rate);
  speed.current = rate;
  const started = useRef(Date.now()),
    firstFrame = useRef(false),
    bufferAt = useRef<number | null>(null);
  next.current = onNext;
  error.current = onError;
  epoch.current = onEpoch;
  useEffect(() => {
    let done = false;
    const detach = timeline.bind({
      pause: () => player.pause(),
      seek: (ms, play) => {
        player.currentTime = ms / 1000;
        lastTime.current = ms;
        if (play) player.play();
        else player.pause();
        timeline.tick(ms, play, speed.current);
      },
    });
    const playing = player.addListener("playingChange", (ev) =>
      timeline.tick(player.currentTime * 1000, ev.isPlaying, speed.current),
    );
    const time = player.addListener("timeUpdate", (event) => {
      timeline.tick(event.currentTime * 1000, player.playing, speed.current);
      if (event.currentTime > 0)
        lastTime.current = Math.round(event.currentTime * 1000);
    });
    const save = progressWriter(session, () => {
      if (!done) epoch.current();
    });
    function progress() {
      if (firstFrame.current)
        void save(Math.min(maxMs.current ?? Infinity, lastTime.current));
    }
    const timer = setInterval(progress, 10000);
    const app = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        player.pause();
        progress();
      }
    });
    const ended = player.addListener("playToEnd", () => {
      lastTime.current = maxMs.current ?? Math.round(player.duration * 1000);
      progress();
      next.current();
    });
    const status = player.addListener("statusChange", (event) => {
      if (
        event.status === "loading" &&
        firstFrame.current &&
        bufferAt.current === null
      ) {
        bufferAt.current = Date.now();
        quality(session, "buffer_start");
      }
      if (event.status === "readyToPlay" && bufferAt.current !== null) {
        quality(session, "buffer_end", {
          elapsedMs: Date.now() - bufferAt.current,
        });
        bufferAt.current = null;
      }
      if (event.status === "error") {
        quality(session, "play_error", { code: "VIDEO_ERROR" });
        error.current("视频暂时无法播放，请重试或选择其他剧集。");
      }
    });
    const renew = setInterval(async () => {
      try {
        const current = active.current;
        const result = await post<PlaySession>(
          "/play-sessions/" + current.playSessionId + "/renew",
          {},
          current.sessionToken
            ? { "X-Play-Session-Token": current.sessionToken }
            : {},
        );
        if (done) return;
        const position = player.currentTime,
          playing = player.playing;
        await player.replaceAsync({
          uri: mediaUrl(result.manifestUrl),
          contentType: "hls",
        });
        if (done) return;
        player.currentTime = position;
        player.playbackRate = speed.current;
        if (playing) player.play();
        active.current = result;
      } catch (e) {
        if (!done) error.current((e as Error).message);
      }
    }, 240000);
    return () => {
      done = true;
      time.remove();
      playing.remove();
      detach();
      clearInterval(timer);
      clearInterval(renew);
      app.remove();
      ended.remove();
      status.remove();
      progress();
      try {
        player.pause();
      } catch {}
    };
  }, [player, session.playSessionId]);
  useEffect(() => {
    player.playbackRate = rate;
  }, [player, rate]);
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      Math.abs(g.dy) > 65 && Math.abs(g.dx) < 35,
    onPanResponderRelease: (_, g) => {
      if (g.dy < -80) onSwipe(1);
      if (g.dy > 80) onSwipe(-1);
    },
  });
  return (
    <View style={{ flex: 1, justifyContent: "center" }} {...pan.panHandlers}>
      <VideoView
        style={{ width: "100%", height: "100%" }}
        player={player}
        onFirstFrameRender={() => {
          if (!firstFrame.current) {
            firstFrame.current = true;
            quality(session, "first_frame", {
              elapsedMs: Date.now() - started.current,
            });
          }
        }}
        contentFit="contain"
        fullscreenOptions={{ enable: false }}
        nativeControls
        allowsPictureInPicture={false}
      />
      {children}
    </View>
  );
}
