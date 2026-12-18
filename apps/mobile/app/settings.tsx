import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { router } from "expo-router";
import type { User } from "@juguang/contracts";
import { useSession } from "../src/session";
import { api, post, saveSession } from "../src/api";
import {
  Button,
  colors,
  confirmAction,
  PageScroll,
  s,
  useApi,
} from "../src/ui";
import { appVersion, rnVersion } from "../src/version";
import LegalDocument from "../src/startup/LegalDocument";

export default function Settings() {
  const { session } = useSession();
  const {
    data: profile,
    reload,
    error,
    revalidating,
  } = useApi<User>(session ? "/me" : null);
  const [document, setDocument] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingPreference, setPendingPreference] = useState<boolean | null>(
    null,
  );
  useEffect(() => {
    setPendingPreference(null);
  }, [profile]);
  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function changePreference(value: boolean) {
    if (!profile || busy) return;
    void act(async () => {
      setPendingPreference(value);
      try {
        await api("/me/preferences", {
          method: "PATCH",
          body: JSON.stringify({
            personalizedRecommendations: value,
            optionalAnalytics: !!profile.optionalAnalytics,
          }),
        });
        reload();
      } catch (error) {
        setPendingPreference(null);
        throw error;
      }
    });
  }
  const links = [
    ["意见反馈", () => router.push("/feedback")],
    ["用户协议", () => setDocument("user-agreement")],
    ["隐私政策", () => setDocument("privacy-policy")],
  ] as const;
  return (
    <>
      <PageScroll>
        <View style={[s.card, { paddingHorizontal: 18 }]}>
          {session && (
            <View style={[s.row, styles.item, styles.divider]}>
              <Text style={styles.label}>个性化推荐</Text>
              {error && !profile ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={reload}
                  hitSlop={10}
                >
                  <Text style={{ color: colors.accent }}>重新加载</Text>
                </Pressable>
              ) : (
                <Switch
                  accessibilityLabel="个性化推荐"
                  value={
                    pendingPreference ?? !!profile?.personalizedRecommendations
                  }
                  disabled={!profile || busy || revalidating}
                  trackColor={{ true: "#A28BC0" }}
                  onValueChange={changePreference}
                />
              )}
            </View>
          )}
          {links.map(([name, open], index) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={name}
              onPress={open}
              style={({ pressed }) => [
                s.row,
                styles.item,
                index < links.length - 1 && styles.divider,
                pressed && { opacity: 0.55 },
              ]}
            >
              <Text style={styles.label}>{name}</Text>
              <Text style={{ color: colors.muted, fontSize: 18 }}>›</Text>
            </Pressable>
          ))}
        </View>
        {!!message && (
          <Text
            accessibilityLiveRegion="polite"
            style={[s.sub, { marginTop: 18, color: colors.warm }]}
          >
            {message}
          </Text>
        )}
        {session && (
          <View style={{ marginTop: 25 }}>
            <Button
              title="退出登录"
              disabled={busy}
              subtle
              onPress={() =>
                act(async () => {
                  try {
                    await post("/auth/logout");
                  } finally {
                    await saveSession(null);
                  }
                  if (router.canGoBack()) router.back();
                  else router.replace("/me");
                })
              }
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={{ paddingVertical: 16 }}
              onPress={() =>
                confirmAction(
                  "提交注销申请后账号将冻结，运营处理后清理个人数据。",
                  () =>
                    act(async () => {
                      await post("/me/deletion-requests", {
                        reason: "用户主动申请注销",
                      });
                      await saveSession(null);
                      setMessage("注销申请已提交。");
                    }),
                )
              }
            >
              <Text style={[s.tiny, { textAlign: "center", fontSize: 12 }]}>
                申请注销账号
              </Text>
            </Pressable>
          </View>
        )}
        <Text
          style={[
            s.tiny,
            {
              textAlign: "center",
              marginTop: 24,
              fontSize: 11,
              lineHeight: 18,
            },
          ]}
        >
          剧光 {appVersion} · 本地开发版（RN {rnVersion}）
        </Text>
      </PageScroll>
      <LegalDocument id={document} onClose={() => setDocument(null)} />
    </>
  );
}
const styles = StyleSheet.create({
  item: { minHeight: 58, paddingVertical: 12 },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  label: { color: colors.text, fontSize: 14 },
});
