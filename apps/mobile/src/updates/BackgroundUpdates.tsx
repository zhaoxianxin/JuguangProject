import { useEffect } from "react";
import { AppState } from "react-native";
import { usePathname } from "expo-router";
import { applyPendingUpdate, resumeUpdates, setUpdateRoute } from "./runtime";

export default function BackgroundUpdates() {
  const path = usePathname();
  useEffect(() => {
    setUpdateRoute(path);
    void applyPendingUpdate();
  }, [path]);
  useEffect(() => {
    // Startup already selected the bundle before mounting this component. Do
    // not schedule a second startup check after ads or guides become visible.
    let wasBackgrounded = AppState.currentState === "background";
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") wasBackgrounded = true;
      if (state === "active" && wasBackgrounded) {
        wasBackgrounded = false;
        console.info(
          "[Updates] App returned to foreground; checking for RN updates.",
        );
        void resumeUpdates();
      }
    });
    return () => {
      sub.remove();
      setUpdateRoute(null);
    };
  }, []);
  return null;
}
