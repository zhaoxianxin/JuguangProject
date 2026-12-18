import type { Timeline } from "./community/timeline";
import { quality } from "./telemetry";
import React, { useEffect, useRef, useCallback } from "react";
import { useFocusEffect } from "expo-router";
import Hls from "hls.js";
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
  const video = useRef<HTMLVideoElement>(null),
    next = useRef(onNext),
    error = useRef(onError),
    epoch = useRef(onEpoch);
  const maxMs = useRef(durationMs);
  maxMs.current = durationMs;
  const speed = useRef(rate);
  speed.current = rate;
  useEffect(() => {
    if (video.current) {
      video.current.defaultPlaybackRate = rate;
      video.current.playbackRate = rate;
    }
  }, [rate]);
  next.current = onNext;
  error.current = onError;
  epoch.current = onEpoch;
  useFocusEffect(useCallback(() => () => video.current?.pause(), []));
  useEffect(() => {
    const element = video.current!;
    element.disableRemotePlayback = true;
    const notify = () =>
      timeline.tick(
        element.currentTime * 1000,
        !element.paused && !element.ended,
        element.playbackRate,
      );
    const hold = () =>
      timeline.tick(element.currentTime * 1000, false, element.playbackRate);
    const events = ["timeupdate", "playing", "seeked", "ratechange"];
    events.forEach((n) => element.addEventListener(n, notify));
    element.addEventListener("waiting", hold);
    element.addEventListener("pause", hold);
    const detach = timeline.bind({
      pause: () => element.pause(),
      seek: (ms, play) => {
        element.currentTime = ms / 1000;
        if (play) void element.play().catch(() => {});
        else element.pause();
        notify();
      },
    });
    const startedAt = Date.now();
    let bufferAt: number | null = null,
      first = false;
    let hls: Hls | null = null,
      disposed = false;
    const load = (url: string, position: number) => {
      if (Hls.isSupported()) {
        hls?.destroy();
        hls = new Hls({ startPosition: position });
        hls.loadSource(mediaUrl(url));
        hls.attachMedia(element);
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal)
            error.current("视频暂时无法播放，请重试或选择其他剧集。");
        });
      } else element.src = mediaUrl(url);
    };
    load(session.manifestUrl, session.resumePositionMs / 1000);
    const firstFrame = () => {
      if (!first) {
        first = true;
        quality(session, "first_frame", { elapsedMs: Date.now() - startedAt });
      }
    };
    const waiting = () => {
      if (first && bufferAt === null) {
        bufferAt = Date.now();
        quality(session, "buffer_start");
      }
    };
    const playing = () => {
      if (bufferAt !== null) {
        quality(session, "buffer_end", { elapsedMs: Date.now() - bufferAt });
        bufferAt = null;
      }
    };
    element.addEventListener("loadeddata", firstFrame);
    element.addEventListener("waiting", waiting);
    element.addEventListener("playing", playing);
    const loaded = () => {
      element.playbackRate = speed.current;
      element.currentTime = session.resumePositionMs / 1000;
      element.play().catch(() => {});
    };
    element.addEventListener("loadedmetadata", loaded, { once: true });
    const save = progressWriter(session, () => {
      if (!disposed) epoch.current();
    });
    function progress() {
      if (!first || !(element.currentTime > 0)) return;
      const end =
        maxMs.current ?? Math.floor((element.duration || Infinity) * 1000);
      void save(
        element.ended && Number.isFinite(end)
          ? end
          : Math.min(end, Math.floor(element.currentTime * 1000)),
      );
    }
    const ended = () => {
      progress();
      next.current();
    };
    element.addEventListener("ended", ended);
    const visibility = () => {
      if (document.hidden) {
        element.pause();
        progress();
      }
    };
    document.addEventListener("visibilitychange", visibility);
    const timer = setInterval(progress, 10000);
    const renew = setInterval(async () => {
      try {
        const result = await post<PlaySession>(
          "/play-sessions/" + session.playSessionId + "/renew",
          {},
          session.sessionToken
            ? { "X-Play-Session-Token": session.sessionToken }
            : {},
        );
        if (disposed) return;
        const position = element.currentTime,
          paused = element.paused;
        load(result.manifestUrl, position);
        element.addEventListener(
          "loadedmetadata",
          () => {
            element.playbackRate = speed.current;
            element.currentTime = position;
            if (!paused) element.play().catch(() => {});
          },
          { once: true },
        );
      } catch (e) {
        if (!disposed) error.current((e as Error).message);
      }
    }, 240000);
    return () => {
      disposed = true;
      events.forEach((n) => element.removeEventListener(n, notify));
      element.removeEventListener("pause", hold);
      element.removeEventListener("waiting", hold);
      detach();
      progress();
      clearInterval(timer);
      clearInterval(renew);
      document.removeEventListener("visibilitychange", visibility);
      element.removeEventListener("ended", ended);
      element.removeEventListener("loadedmetadata", loaded);
      element.removeEventListener("loadeddata", firstFrame);
      element.removeEventListener("waiting", waiting);
      element.removeEventListener("playing", playing);
      element.pause();
      hls?.destroy();
      element.removeAttribute("src");
      element.load();
    };
  }, [session.playSessionId]);
  return (
    <div
      style={{
        flex: 1,
        position: "relative",
        minHeight: 0,
        background: "#050507",
      }}
    >
      <video
        ref={video}
        controls
        disablePictureInPicture
        controlsList="nodownload noremoteplayback nofullscreen"
        playsInline
        style={{
          width: "100%",
          height: "100%",
          position: "absolute",
          objectFit: "contain",
        }}
      />
      {children}
    </div>
  );
}
