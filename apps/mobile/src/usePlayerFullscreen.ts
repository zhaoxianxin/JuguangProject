import { useCallback, useState } from "react";
import { BackHandler, Platform } from "react-native";
import { useFocusEffect } from "expo-router";

// Keep the protected player window, timeline and overlays together.
export function usePlayerFullscreen() {
  const [full, setFull] = useState(false);
  const exit = useCallback(() => {
    setFull(false);
    if (
      Platform.OS === "web" &&
      document.fullscreenElement === document.documentElement
    )
      void document.exitFullscreen().catch(() => {});
  }, []);

  const enter = () => {
    setFull(true);
    if (
      Platform.OS === "web" &&
      document.fullscreenEnabled &&
      !document.fullscreenElement
    ) {
      // Embedded browsers can refuse fullscreen. The in-page layout still expands.
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (!full) return;
      if (Platform.OS === "web") {
        const sync = () => {
          if (!document.fullscreenElement) setFull(false);
        };
        const escape = (event: KeyboardEvent) => {
          if (event.key === "Escape") exit();
        };
        document.addEventListener("fullscreenchange", sync);
        document.addEventListener("keydown", escape);
        return () => {
          document.removeEventListener("fullscreenchange", sync);
          document.removeEventListener("keydown", escape);
          if (document.fullscreenElement === document.documentElement)
            void document.exitFullscreen().catch(() => {});
        };
      }
      if (Platform.OS === "android") {
        const back = BackHandler.addEventListener("hardwareBackPress", () => {
          exit();
          return true;
        });
        return () => back.remove();
      }
    }, [full, exit]),
  );
  return { full, enter, exit };
}
