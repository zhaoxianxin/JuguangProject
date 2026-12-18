import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const key = "juguang.playback.v1";
type Prefs = { rate: number; autoNext: boolean };
export function usePlaybackPreferences() {
  const [prefs, set] = useState<Prefs>({ rate: 1, autoNext: true });
  const current = useRef(prefs),
    dirty = useRef(false);
  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(key)
      .then((raw) => {
        if (!live || !raw || dirty.current) return;
        const saved = JSON.parse(raw);
        if (
          SPEEDS.includes(saved.rate) &&
          typeof saved.autoNext === "boolean"
        ) {
          current.current = { rate: saved.rate, autoNext: saved.autoNext };
          set(current.current);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  function change(values: Partial<Prefs>) {
    dirty.current = true;
    current.current = { ...current.current, ...values };
    set(current.current);
    void AsyncStorage.setItem(key, JSON.stringify(current.current)).catch(
      () => {},
    );
  }
  return { ...prefs, change };
}
