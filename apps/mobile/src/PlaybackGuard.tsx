import React, { useState, useEffect } from "react";
import { Platform, View, Text } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { colors, s } from "./ui";
type Guard = {
  protectPlayback: (active: boolean) => Promise<boolean>;
  addListener: (
    event: "playbackCapture",
    fn: (e: { captured: boolean }) => void,
  ) => { remove: () => void };
};
const guard =
  Platform.OS === "web"
    ? null
    : requireOptionalNativeModule<Guard>("JuguangDebugLog");
export function PlaybackGuard({
  children,
  onRestore,
}: {
  children: React.ReactNode;
  onRestore: () => void;
}) {
  const restore = React.useRef(onRestore);
  restore.current = onRestore;
  const [status, set] = useState<"checking" | "safe" | "captured" | "missing">(
    Platform.OS === "web" ? "safe" : "checking",
  );
  useEffect(() => {
    if (Platform.OS === "web") return;
    if (!guard?.protectPlayback) {
      set("missing");
      return;
    }
    let live = true,
      changed = false;
    const sub = guard.addListener("playbackCapture", ({ captured }) => {
      changed = true;
      if (!live) return;
      if (captured) set("captured");
      else restore.current();
    });
    void guard
      .protectPlayback(true)
      .then((captured) => {
        if (live && !changed) set(captured ? "captured" : "safe");
      })
      .catch(() => {
        if (live) set("missing");
      });
    return () => {
      live = false;
      sub.remove();
      void guard.protectPlayback(false).catch(() => {});
    };
  }, []);
  if (status === "safe") return <>{children}</>;
  return (
    <View
      style={{
        flex: 1,
        justifyContent: "center",
        padding: 32,
        alignItems: "center",
      }}
    >
      <Text style={[s.label, { color: colors.accent }]}>
        {status === "captured"
          ? "录屏或镜像期间暂停播放"
          : status === "missing"
            ? "请更新客户端后播放"
            : "正在保护播放画面"}
      </Text>
      {status === "captured" && (
        <Text style={s.sub}>请先关闭系统录屏或屏幕镜像。</Text>
      )}
    </View>
  );
}
