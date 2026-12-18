import { useTasks } from "../tasks/Tasks";
import React, { useCallback, useState } from "react";
import {
  Modal,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useFocusEffect } from "expo-router";
import { api, mediaUrl } from "../api";
import { colors } from "../ui";
import { popupKey } from "./state";
import { shownPopups as shown } from "./presentation";
type Popup = {
  id: string;
  version: number;
  title: string;
  imageUrl: string;
  dramaId: string | null;
  frequency: "SESSION" | "DAILY" | "ONCE";
};
export default function HomePopup() {
  const { notice } = useTasks();
  const [popup, setPopup] = useState<Popup | null>(null);
  const { width, height } = useWindowDimensions();
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      (async () => {
        const x = await api<Popup | null>("/home-popup", {
          signal: controller.signal,
        });
        if (!x || controller.signal.aborted) return;
        const key = popupKey(x.id, x.version, x.frequency);
        if (shown.has(key)) return;
        if (x.frequency !== "SESSION" && (await AsyncStorage.getItem(key)))
          return;
        const loaded = await Image.prefetch(mediaUrl(x.imageUrl), {
          cachePolicy: "memory",
        });
        if (!loaded || controller.signal.aborted || shown.has(key)) return;
        // Persist before display, so remounts, StrictMode and tab changes cannot show duplicates.
        if (x.frequency !== "SESSION")
          await AsyncStorage.setItem(key, new Date().toISOString());
        if (controller.signal.aborted || shown.has(key)) return;
        shown.add(key);
        setPopup(x);
      })().catch(() => {
        /* An unavailable ad never blocks the home page. */
      });
      return () => {
        controller.abort();
        setPopup(null);
      };
    }, []),
  );
  return (
    <Modal
      visible={!!popup && !notice}
      transparent
      animationType="fade"
      onRequestClose={() => setPopup(null)}
    >
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#000B",
          padding: 24,
        }}
      >
        {popup ? (
          <View
            accessibilityViewIsModal
            style={{ alignItems: "center", gap: 16 }}
          >
            <Text style={{ color: "#FFFE", fontSize: 11 }}>
              广告 · {popup.title}
            </Text>
            <Pressable
              accessibilityRole={popup.dramaId ? "button" : "image"}
              accessibilityLabel={popup.title}
              disabled={!popup.dramaId}
              onPress={() => {
                setPopup(null);
                if (popup.dramaId)
                  router.push({
                    pathname: "/drama/[id]",
                    params: { id: popup.dramaId },
                  });
              }}
            >
              <Image
                source={{ uri: mediaUrl(popup.imageUrl) }}
                contentFit="contain"
                autoplay
                cachePolicy="memory"
                onError={() => setPopup(null)}
                style={{
                  width: Math.min(width - 48, 380),
                  height: Math.min(height * 0.62, 550),
                  borderRadius: 18,
                  backgroundColor: colors.bg,
                }}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭广告"
              hitSlop={12}
              onPress={() => setPopup(null)}
              style={{
                minHeight: 44,
                minWidth: 110,
                padding: 12,
                borderRadius: 24,
                borderWidth: 1,
                borderColor: "#FFFFFF70",
                alignItems: "center",
              }}
            >
              <Text style={{ color: colors.text }}>关闭 ×</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
