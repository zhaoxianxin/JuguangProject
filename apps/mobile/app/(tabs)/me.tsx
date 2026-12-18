import { MyTasks } from "../../src/tasks/Tasks";
import React, { useState } from "react";
import {
  View,
  Text,
  Pressable,
  Image,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { Image as Cover } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import type { HistoryItem, Page, User } from "@juguang/contracts";
import { useSession } from "../../src/session";
import { api, mediaUrl } from "../../src/api";
import {
  s,
  colors,
  confirmAction,
  useApi,
  PageScroll,
  State,
} from "../../src/ui";
import { useBilling, type Wallet } from "../../src/commerce/BillingProvider";
import SharePanel from "../../src/sharing/SharePanel";
import { openRecent, resumeTitle } from "../../src/Viewing";

const pressedStyle = ({ pressed }: { pressed: boolean }) =>
  pressed ? styles.pressed : undefined;

function MembershipTicket({
  wallet,
  signedIn,
}: {
  wallet: Wallet | null;
  signedIn: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 365 || fontScale > 1.15;
  const balance =
    signedIn && wallet ? wallet.balance.toLocaleString("zh-CN") : "—";
  // Native auto-fit is unavailable on web. Size tabular figures against the ticket stub there too.
  const [stubWidth, setStubWidth] = useState(0);
  const amountSize =
    stubWidth && balance.length > 3
      ? Math.max(
          11,
          Math.min(
            31,
            Math.floor((stubWidth - 16) / (balance.length * 0.72 * fontScale)),
          ),
        )
      : 31;
  const expires =
    wallet?.isMember && wallet.memberExpiresAt
      ? new Date(wallet.memberExpiresAt).toLocaleDateString("zh-CN")
      : null;
  const subtitle = expires
    ? expires + " 到期"
    : wallet?.isMember
      ? "会员权益生效中"
      : "会员畅看全部剧集";
  return (
    <View style={styles.ticket}>
      <Image
        source={require("../../assets/profile/ticket.png")}
        style={styles.paper}
        resizeMode="stretch"
        accessible={false}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="会员与积分"
        accessibilityHint={subtitle}
        onPress={() => router.push("/membership")}
        style={(state) => [
          styles.membership,
          compact && { paddingHorizontal: 13 },
          pressedStyle(state),
        ]}
      >
        <View style={styles.titleRow}>
          <Image
            source={require("../../assets/profile/crown.png")}
            style={styles.crown}
            accessible={false}
          />
          <Text style={[styles.ticketTitle, compact && { fontSize: 16 }]}>
            会员与积分
          </Text>
        </View>
        <Text style={styles.ticketCaption}>{subtitle}</Text>
        <View style={styles.memberButton}>
          <Text style={styles.memberButtonLabel}>
            {wallet?.isMember ? "我的权益" : "查看权益"} ›
          </Text>
        </View>
      </Pressable>
      <View style={styles.seam} pointerEvents="none">
        <View style={[styles.notch, { top: -6 }]} />
        {Array.from({ length: 13 }, (_, i) => (
          <View key={i} style={styles.dash} />
        ))}
        <View style={[styles.notch, { bottom: -6 }]} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="积分明细"
        onLayout={(e) => setStubWidth(e.nativeEvent.layout.width)}
        accessibilityHint={
          signedIn && wallet
            ? "可用积分 " + wallet.balance
            : "登录后查看积分流水"
        }
        onPress={() => router.push("/credits")}
        style={(state) => [styles.credits, pressedStyle(state)]}
      >
        <Text style={styles.ticketCaption}>可用积分</Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.amount, { fontSize: amountSize }]}
        >
          {balance}
        </Text>
        <Text style={styles.detailLink}>积分明细 ›</Text>
      </Pressable>
    </View>
  );
}

function RecentPosters({ items }: { items: HistoryItem[] }) {
  return (
    <View style={styles.posters}>
      {items.map((item) => (
        <Pressable
          key={item.drama.id}
          accessibilityRole="button"
          accessibilityLabel={item.drama.title + "，" + resumeTitle(item)}
          onPress={() => openRecent(item)}
          style={(state) => [styles.poster, pressedStyle(state)]}
        >
          <View style={styles.cover}>
            <Cover
              style={StyleSheet.absoluteFill}
              source={{ uri: mediaUrl(item.drama.coverUrl) }}
              contentFit="cover"
              cachePolicy="disk"
            />
            <View style={styles.play}>
              <Image
                style={{ width: 14, height: 14 }}
                source={require("../../assets/profile/play.png")}
                accessible={false}
              />
            </View>
            {item.durationMs > 0 && (
              <View style={styles.track}>
                <View
                  style={{
                    height: 3,
                    backgroundColor: colors.accent,
                    width: `${100 * Math.min(1, item.positionMs / item.durationMs)}%`,
                  }}
                />
              </View>
            )}
          </View>
          <Text numberOfLines={1} style={styles.name}>
            {item.drama.title}
          </Text>
          <Text numberOfLines={1} style={styles.info}>
            {resumeTitle(item)}
          </Text>
        </Pressable>
      ))}
      {Array.from({ length: Math.max(0, 3 - items.length) }, (_, i) => (
        <View key={"gap-" + i} style={styles.poster} />
      ))}
    </View>
  );
}

export default function Me() {
  const { session } = useSession();
  const { wallet, refresh } = useBilling();
  const history = useApi<Page<HistoryItem>>(
    session ? "/me/history?page=1&pageSize=3" : null,
  );
  const profile = useApi<User>(session ? "/me" : null);
  const [message, setMessage] = useState("");
  const [clearing, setClearing] = useState(false);
  const [sharingVersion, reloadSharing] = useState(0);
  const items = history.data?.items ?? [];
  function reload() {
    setMessage("");
    profile.reload();
    history.reload();
    reloadSharing((v) => v + 1);
    void refresh().catch((e) => setMessage(e.message));
  }
  async function clearHistory() {
    setMessage("");
    setClearing(true);
    try {
      await api("/me/history", { method: "DELETE" });
      history.reload();
      profile.reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setClearing(false);
    }
  }
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <View style={[s.row, s.pad, styles.header]}>
        <Image
          source={require("../../assets/profile/avatar.png")}
          style={styles.avatar}
          accessible={false}
        />
        <View style={styles.identity}>
          {session ? (
            <>
              <Text numberOfLines={1} style={styles.userName}>
                {profile.data?.nickname ?? session.user.nickname}
              </Text>
              <Text selectable style={styles.id}>
                ID {session.user.id}
              </Text>
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="登录剧光"
              onPress={() => router.push("/login")}
              style={pressedStyle}
            >
              <Text style={styles.userName}>登录剧光 ›</Text>
              <Text style={styles.id}>同步观看进度与积分</Text>
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="设置"
          onPress={() => router.navigate("/settings")}
          style={(state) => [styles.settings, pressedStyle(state)]}
        >
          <Image
            source={require("../../assets/profile/sliders.png")}
            style={styles.settingsIcon}
            accessible={false}
          />
          <Text style={styles.settingsLabel}>设置</Text>
        </Pressable>
      </View>
      <PageScroll
        refreshing={profile.refreshing || history.refreshing}
        onRefresh={session ? reload : undefined}
      >
        <MembershipTicket
          signedIn={!!session}
          wallet={session ? wallet : null}
        />
        {!!message && (
          <Text style={[s.sub, { color: colors.warm }]}>{message}</Text>
        )}
        <SharePanel
          key={session?.user.id ?? "guest"}
          refreshVersion={sharingVersion}
        />
        <View style={[s.row, styles.historyBar]}>
          <Text style={s.label}>最近在看</Text>
          {session && items.length > 0 && (
            <View style={styles.historyActions}>
              <Pressable
                accessibilityRole="button"
                disabled={clearing}
                onPress={() =>
                  confirmAction(
                    "清空全部观看历史？旧进度不会重新写入。",
                    clearHistory,
                  )
                }
                style={(state) => [styles.historyButton, pressedStyle(state)]}
              >
                <Text style={styles.info}>
                  {clearing ? "清空中…" : "清空历史"}
                </Text>
              </Pressable>
              <View
                style={{ width: 1, height: 12, backgroundColor: colors.line }}
              />
              <Pressable
                accessibilityLabel="全部观看历史"
                accessibilityRole="button"
                onPress={() => router.push("/following?section=history")}
                style={(state) => [styles.historyButton, pressedStyle(state)]}
              >
                <Text style={styles.all}>全部 ›</Text>
              </Pressable>
            </View>
          )}
        </View>
        {session && (!history.data || history.error) ? (
          <State error={history.error} onRetry={history.reload} />
        ) : session && items.length ? (
          <RecentPosters items={items} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={session ? "去剧场逛逛" : "登录后同步观看进度"}
            onPress={() => router.navigate(session ? "/theater" : "/login")}
            style={(state) => [styles.empty, pressedStyle(state)]}
          >
            <Image
              source={require("../../assets/profile/history.png")}
              style={styles.historyIcon}
              accessible={false}
            />
            <Text style={styles.emptyText}>
              {session ? "还没有观看记录" : "登录后同步观看进度"}
            </Text>
            <Text style={styles.all}>
              {session ? "去剧场逛逛" : "去登录"} ›
            </Text>
          </Pressable>
        )}
        <MyTasks />
      </PageScroll>
    </SafeAreaView>
  );
}

const ink = "#281937";
const styles = StyleSheet.create({
  pressed: { opacity: 0.72 },
  header: { gap: 13, paddingTop: 16, paddingBottom: 4 },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.panel,
    borderWidth: 1.5,
    borderColor: "#DCC8FC",
  },
  identity: { flex: 1, gap: 5 },
  userName: { fontSize: 22, fontWeight: "700", color: colors.text },
  id: { fontSize: 12, color: "#aaa6b7", marginTop: 3 },
  settings: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  settingsIcon: { width: 19, height: 19, tintColor: "#ddd9e7" },
  settingsLabel: { fontSize: 13, color: "#ddd9e7", fontWeight: "500" },
  ticket: {
    borderRadius: 20,
    backgroundColor: "#dbc3f6",
    overflow: "hidden",
    flexDirection: "row",
    minHeight: 132,
  },
  paper: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  membership: {
    flex: 1,
    justifyContent: "center",
    alignItems: "flex-start",
    paddingHorizontal: 19,
    paddingVertical: 17,
    gap: 5,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  crown: { width: 21, height: 21, tintColor: ink },
  ticketTitle: { fontSize: 18, fontWeight: "800", color: ink, flexShrink: 1 },
  ticketCaption: { fontSize: 12, color: "#594269", lineHeight: 18 },
  memberButton: {
    backgroundColor: ink,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 18,
    marginTop: 8,
  },
  memberButtonLabel: { fontSize: 12, color: "#f4eaff", fontWeight: "600" },
  seam: {
    width: 1,
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
  },
  notch: {
    width: 13,
    height: 13,
    borderRadius: 7,
    position: "absolute",
    backgroundColor: colors.bg,
    left: -6,
  },
  dash: { width: 1, height: 4, backgroundColor: "#6c428b55" },
  credits: {
    width: "35%",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 16,
  },
  amount: {
    fontSize: 31,
    fontWeight: "800",
    color: ink,
    fontVariant: ["tabular-nums"],
    maxWidth: "100%",
  },
  detailLink: { fontSize: 13, fontWeight: "600", color: ink, marginTop: 4 },
  historyBar: { marginTop: 19, marginBottom: 8, minHeight: 44 },
  historyActions: { flexDirection: "row", gap: 12, alignItems: "center" },
  historyButton: { justifyContent: "center", minHeight: 44 },
  all: { fontSize: 13, color: colors.accent, fontWeight: "600" },
  posters: { flexDirection: "row", gap: 11 },
  poster: { flex: 1, minWidth: 0 },
  cover: {
    width: "100%",
    aspectRatio: 0.74,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.panel,
  },
  play: {
    position: "absolute",
    bottom: 9,
    right: 8,
    width: 26,
    height: 26,
    backgroundColor: "#12111aaa",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  track: {
    position: "absolute",
    bottom: 0,
    height: 3,
    width: "100%",
    backgroundColor: "#ffffff55",
  },
  name: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
    marginTop: 9,
    marginBottom: 4,
  },
  info: { color: "#a7a5b3", fontSize: 12 },
  empty: {
    ...s.card,
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 22,
    alignItems: "center",
  },
  emptyText: { color: "#bbb7c7", fontSize: 13, flex: 1 },
  historyIcon: { width: 21, height: 21, tintColor: "#ad95cf" },
});
