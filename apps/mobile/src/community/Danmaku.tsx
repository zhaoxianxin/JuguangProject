import React, { useEffect, useRef, useState, useMemo } from "react";
import { Animated, View, Text, Easing, Platform } from "react-native";
import { useApi } from "../ui";
import { Timeline, Message, placeMessages } from "./timeline";
import { useFocusEffect } from "expo-router";

export function windowStart(ms: number) {
  return Math.max(0, Math.floor(ms / 50000) * 50000 - 6000);
}
export function Danmaku({
  timeline,
  episode,
  mode,
  refresh,
}: {
  timeline: Timeline;
  episode: string;
  mode: number;
  refresh: number;
}) {
  const [ms, setMs] = useState(timeline.ms),
    [width, resize] = useState(0);
  const motion = useRef(new Animated.Value(timeline.ms)).current;
  const start = windowStart(ms);
  const feed = useApi<{ items: Message[] }>(
    "/episodes/" + episode + "/messages?kind=DANMAKU&startMs=" + start,
  );
  const reload = useRef(feed.reload);
  reload.current = feed.reload;
  useFocusEffect(
    React.useCallback(() => {
      const timer = setInterval(() => {
        if (timeline.playing) reload.current();
      }, 20000);
      return () => clearInterval(timer);
    }, [timeline]),
  );
  useEffect(() => {
    if (refresh > 0) reload.current();
  }, [refresh]);
  useEffect(() => {
    const off = timeline.watch((t, playing, speed) => {
      setMs(t);
      motion.stopAnimation();
      motion.setValue(t);
      if (playing)
        Animated.timing(motion, {
          toValue: t + 300 * speed,
          duration: 300,
          useNativeDriver: Platform.OS !== "web",
          easing: Easing.linear,
          isInteraction: false,
        }).start();
    });
    return () => {
      off();
      motion.stopAnimation();
    };
  }, [timeline, motion]);
  const tracks = useMemo(
    () => placeMessages(feed.data?.items ?? [], mode === 1 ? 1 : 3),
    [feed.data, mode],
  );
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: "21%",
        height: 105,
        overflow: "hidden",
      }}
      onLayout={(e) => resize(e.nativeEvent.layout.width)}
    >
      {width > 0 &&
        tracks
          .filter((m) => m.start <= ms + 300 && m.start + 6000 > ms)
          .map(({ item, start, lane }) => {
            const size = Math.min(
              760,
              Math.max(86, Array.from(item.body).length * 19 + 28),
            );
            const translateX = motion.interpolate({
              inputRange: [start, start + 6000],
              outputRange: [width, -size],
              extrapolate: "clamp",
            });
            return (
              <Animated.View
                key={item.id}
                style={{
                  position: "absolute",
                  top: lane * 33,
                  left: 0,
                  width: size,
                  transform: [{ translateX }],
                  opacity: mode === 1 ? 0.72 : 0.96,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    color: item.mine ? "#FAE3A2" : "white",
                    fontWeight: "700",
                    fontSize: 16,
                    lineHeight: 27,
                    textShadowRadius: 4,
                    textShadowOffset: { width: 1, height: 1 },
                    textShadowColor: "#000",
                    alignSelf: "flex-start",
                    backgroundColor: "#05041144",
                    borderRadius: 10,
                    paddingHorizontal: 7,
                  }}
                >
                  {item.body}
                </Text>
              </Animated.View>
            );
          })}
    </View>
  );
}
