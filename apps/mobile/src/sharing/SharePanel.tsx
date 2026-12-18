import React, { useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  Text,
  View,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { router } from "expo-router";
import { useBilling } from "../commerce/BillingProvider";
import { useSession } from "../session";
import { currentSession } from "../api";
import { useApi, s, colors } from "../ui";
import { shareNatively } from "./rewards";

type Profile = {
  inviteCode: string;
  url: string;
  invited: number;
  earned: number;
};
export default function SharePanel({
  drama,
  refreshVersion = 0,
}: {
  refreshVersion?: number;
  drama?: { id: string; title: string };
}) {
  const { session } = useSession();
  const uid = session?.user.id;
  const { width, fontScale } = useWindowDimensions();
  const narrow = !drama && (width < 365 || fontScale > 1.15);
  const { refresh } = useBilling();
  const profile = useApi<Profile>(
    uid && (!drama || Platform.OS === "web") ? "/me/sharing" : null,
    refreshVersion,
  );
  const [busy, setBusy] = useState(false),
    [message, notice] = useState("");
  const lock = useRef(false);
  async function send() {
    if (!uid) {
      router.push("/login");
      return;
    }
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    notice("");
    try {
      if (Platform.OS === "web") {
        if (!profile.data) {
          profile.reload();
          notice("正在获取分享码，请稍后重试。");
          return;
        }
        const url = profile.data.url + (drama ? "?dramaId=" + drama.id : "");
        try {
          await navigator.clipboard.writeText(url);
          notice("链接已复制。请在手机 App 内分享领取积分。");
        } catch {
          notice(url);
        }
        return;
      }
      const result = await shareNatively(uid, drama);
      if (currentSession()?.user.id !== uid) return;
      if (result === "credited") {
        notice("分享奖励 +1 积分，已到账");
        profile.reload();
        void refresh().catch(() => {});
      } else if (result === "pending")
        notice("奖励正在同步，联网后可在积分明细查看。");
    } catch (e) {
      notice((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const action = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={drama ? "分享作品" : "邀请好友"}
      disabled={busy}
      onPress={send}
      style={({ pressed }) => [
        styles.action,
        narrow && { paddingHorizontal: 12 },
        drama && { backgroundColor: "#372C4B" },
        (pressed || busy) && { opacity: 0.65 },
      ]}
    >
      <Text
        style={{
          fontSize: 14,
          fontWeight: "700",
          color: drama ? "#DEC7FF" : "#21162F",
        }}
      >
        {busy
          ? "请稍候…"
          : drama
            ? "分享作品  ↗"
            : narrow
              ? "邀请好友"
              : "邀请好友  ↗"}
      </Text>
    </Pressable>
  );
  return (
    <View style={drama ? styles.compact : styles.card}>
      <View style={[s.row, { gap: 10, flexWrap: "wrap" }]}>
        <View style={{ gap: 6, flex: 1, minWidth: 112 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {!drama && (
              <Image
                source={require("../../assets/profile/gift.png")}
                style={{ width: 18, height: 18, tintColor: colors.accent }}
                accessible={false}
              />
            )}
            <Text
              style={{
                fontSize: drama ? 14 : 16,
                flexShrink: 1,
                fontWeight: "700",
                color: colors.text,
              }}
            >
              {drama ? "好剧一起看" : narrow ? "邀请有礼" : "邀请好友赚积分"}
            </Text>
          </View>
          <Text style={{ fontSize: 12, color: "#BCAECC" }}>
            {uid
              ? narrow
                ? "分享 +1 · 好友注册 +10"
                : "分享 +1 · 好友首次注册 +10"
              : "登录后可获得专属分享码"}
          </Text>
        </View>
        {action}
      </View>
      {!drama && uid && (
        <View style={styles.info}>
          <View style={{ gap: 5 }}>
            <Text style={styles.caption}>我的分享码</Text>
            {profile.data ? (
              <Text selectable style={styles.code}>
                {profile.data.inviteCode}
              </Text>
            ) : profile.error ? (
              <Pressable onPress={profile.reload}>
                <Text style={{ color: colors.warm }}>重新获取</Text>
              </Pressable>
            ) : (
              <Text style={styles.caption}>正在获取…</Text>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="查看邀请奖励流水"
            onPress={() => router.push("/credits")}
            style={{ gap: 5, alignItems: "flex-end" }}
          >
            <Text style={styles.caption}>
              已邀请 {profile.data?.invited ?? "—"} 人
            </Text>
            <Text style={{ color: "#F5D59D", fontSize: 13, fontWeight: "600" }}>
              累计 +{profile.data?.earned ?? "—"} 积分 ›
            </Text>
          </Pressable>
        </View>
      )}
      {!!message && (
        <Text
          accessibilityLiveRegion="polite"
          selectable
          style={{
            color: "#E9D6FF",
            fontSize: 12,
            lineHeight: 18,
            marginTop: 12,
          }}
        >
          {message}
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    marginTop: 14,
    padding: 16,
    backgroundColor: "#211F2A",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#322E40",
  },
  compact: {
    marginTop: 18,
    paddingVertical: 13,
    borderColor: colors.line,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  action: {
    backgroundColor: "#D5BBFF",
    borderRadius: 19,
    paddingHorizontal: 13,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  info: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderColor: "#383443",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  caption: { fontSize: 12, color: "#C3B5D7" },
  code: {
    fontSize: 18,
    letterSpacing: 1.6,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
