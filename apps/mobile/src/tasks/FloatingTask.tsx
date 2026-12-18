import { useIsFocused } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ViewerTask } from "@juguang/contracts";
import { Icon, openTask, useTasks } from "./Tasks";

type Placement =
  { placement: "tabs"; tabHeight: number } | { placement: "drama" | "player" };
type Dock = { right: boolean; heightRatio: number };
// Remember the edge only for the current app run. A cold start always uses bottom right.
let sessionDock: Dock = { right: true, heightRatio: 1 };
const width = 66,
  height = 74;
const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));

export function FloatingTask(props: Placement) {
  const { list } = useTasks();
  const focused = useIsFocused();
  const safe = useSafeAreaInsets();
  const tasks =
    props.placement === "tabs" ? list : list.filter((t) => t.type === "VIDEO");
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  if (!focused || !tasks.length) return null;

  // Detail starts under the stack header. The player frame already excludes the interaction panel.
  const top = props.placement === "drama" ? 12 : safe.top + 72;
  const bottom =
    props.placement === "player"
      ? 64
      : safe.bottom + (props.placement === "tabs" ? props.tabHeight + 24 : 20);
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top,
        bottom,
        left: safe.left + 12,
        right: safe.right + 12,
      }}
      onLayout={({ nativeEvent: { layout } }) =>
        setFrame({ width: layout.width, height: layout.height })
      }
    >
      {frame.width >= width && frame.height >= height && (
        <DockedTasks
          tasks={tasks}
          maxX={frame.width - width}
          maxY={frame.height - height}
        />
      )}
    </View>
  );
}

function DockedTasks({
  tasks,
  maxX,
  maxY,
}: {
  tasks: ViewerTask[];
  maxX: number;
  maxY: number;
}) {
  const [index, setIndex] = useState(0);
  const dragging = useRef(false);
  const [dock, setDock] = useState(sessionDock);
  const [position] = useState(
    () =>
      new Animated.ValueXY({
        x: dock.right ? maxX : 0,
        y: dock.heightRatio * maxY,
      }),
  );
  useEffect(() => {
    if (tasks.length < 2) return;
    const id = setInterval(() => {
      if (!dragging.current) setIndex((n) => n + 1);
    }, 4500);
    return () => clearInterval(id);
  }, [tasks.length]);

  const t = tasks[index % tasks.length];
  const selected = useRef(t);
  selected.current = t;
  const pan = useMemo(() => {
    let start = { x: 0, y: 0 },
      point = { x: 0, y: 0 };
    function move(dx: number, dy: number) {
      point = { x: clamp(start.x + dx, maxX), y: clamp(start.y + dy, maxY) };
      position.setValue(point);
    }
    function snap() {
      dragging.current = false;
      const next = {
        right: point.x >= maxX / 2,
        heightRatio: maxY ? point.y / maxY : 0,
      };
      sessionDock = next;
      setDock(next);
    }
    // Own the gesture from touch-down, even if a fast swipe immediately leaves the icon.
    let moved = false;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragging.current = true;
        moved = false;
        position.stopAnimation((current) => {
          start = point = current;
        });
      },
      onPanResponderMove: (_, g) => {
        if (!moved && Math.hypot(g.dx, g.dy) < 6) return;
        moved = true;
        move(g.dx, g.dy);
      },
      onPanResponderRelease: () => {
        if (moved) snap();
        else {
          dragging.current = false;
          openTask(selected.current);
        }
      },
      onPanResponderTerminate: snap,
    });
  }, [maxX, maxY, position]);

  const lastFrame = useRef({ maxX: -1, maxY: -1 });
  React.useLayoutEffect(() => {
    const target = { x: dock.right ? maxX : 0, y: dock.heightRatio * maxY };
    if (lastFrame.current.maxX !== maxX || lastFrame.current.maxY !== maxY) {
      dragging.current = false;
      position.setValue(target);
      lastFrame.current = { maxX, maxY };
    } else {
      Animated.timing(position, {
        toValue: target,
        duration: 180,
        useNativeDriver: false,
      }).start();
    }
  }, [position, dock, maxX, maxY]);
  return (
    <Animated.View
      {...pan.panHandlers}
      accessible
      accessibilityRole="button"
      accessibilityLabel={"任务：" + t.title}
      accessibilityHint="轻点查看任务，拖动后自动靠边"
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "activate") openTask(t);
      }}
      tabIndex={0}
      onKeyDown={(e) => {
        const { key, repeat } = e.nativeEvent;
        if (!repeat && (key === "Enter" || key === " ")) {
          e.preventDefault();
          openTask(t);
        }
      }}
      style={[
        styles.float,
        {
          transform: position.getTranslateTransform(),
          ...(Platform.OS === "web" && { touchAction: "none" }),
        },
      ]}
    >
      <View pointerEvents="none" style={styles.button}>
        <Icon task={t} key={t.id} size={48} />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.1}
          style={styles.ribbon}
        >
          {t.type === "VIDEO"
            ? "看剧挑战"
            : t.completed && !t.awarded
              ? "领取积分"
              : "每日签到"}
        </Text>
      </View>
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  float: {
    position: "absolute",
    top: 0,
    left: 0,
    width,
    height,
    shadowColor: "#000",
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    elevation: 6,
  },
  button: { flex: 1, alignItems: "center", justifyContent: "center" },
  ribbon: {
    color: "#24132D",
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "800",
    backgroundColor: "#E2CDFB",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginTop: -5,
    overflow: "hidden",
  },
});
