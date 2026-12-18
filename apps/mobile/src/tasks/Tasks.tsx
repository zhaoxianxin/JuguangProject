import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
} from "react";
import {
  AppState,
  Modal,
  Pressable,
  Text,
  View,
  StyleSheet,
} from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect, usePathname } from "expo-router";
import type { ViewerTask as Task } from "@juguang/contracts";
import { api, post, mediaUrl, currentSession } from "../api";
import { useSession } from "../session";
import { useBilling } from "../commerce/BillingProvider";
import { s, colors, Button } from "../ui";

export const percentage = (score: number) =>
  Number((score / 100).toFixed(2)) + "%";
export function dates(t: Task) {
  const format = (str: string) =>
    new Date(Date.parse(str) + 8 * 3600000)
      .toISOString()
      .slice(0, 16)
      .replace("T", " ");
  return format(t.startsAt) + " 至 " + format(t.endsAt) + "（北京时间）";
}
const openTask = (task: Task) =>
  router.push({ pathname: "/task", params: { id: task.id } });
const Tasks = createContext({
  list: [] as Task[],
  reload: () => {},
  error: "",
  notice: false,
  changed: 0,
});
export const useTasks = () => useContext(Tasks);
export function Icon({ task, size = 50 }: { task: Task; size?: number }) {
  const [broken, fail] = useState(false);
  const sign = task.type === "CHECKIN";
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: sign ? "#FFDCAB" : "#D6BDFB",
      }}
    >
      {task.iconUrl && !broken ? (
        <Image
          style={{ width: size, height: size }}
          source={{ uri: mediaUrl(task.iconUrl) }}
          contentFit="contain"
          autoplay
          onError={() => fail(true)}
        />
      ) : (
        <Text
          style={{
            fontSize: size * 0.45,
            color: sign ? "#7C451C" : "#392152",
            fontWeight: "800",
          }}
        >
          {sign ? "签" : "▶"}
        </Text>
      )}
    </View>
  );
}
export function TaskProvider({ children }: { children: React.ReactNode }) {
  const { ready, session } = useSession(),
    { refresh } = useBilling();
  const uid = session?.user.id,
    path = usePathname();
  const [data, setData] = useState<{
    uid?: string;
    list: Task[];
    notice?: Task;
    error?: string;
  }>({ list: [] });
  const [busy, lock] = useState(false),
    [problem, fail] = useState(""),
    [changed, bump] = useState(0);
  const loadNow = useRef<() => void>(() => {});
  const reload = useCallback(() => loadNow.current(), []);
  useEffect(() => {
    if (!ready) return;
    let alive = true,
      running = false,
      pending = false;
    let next: ReturnType<typeof setTimeout>;
    async function load() {
      if (!alive || AppState.currentState === "background") return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      clearTimeout(next);
      try {
        let list = await api<Task[]>("/tasks");
        if (!alive || currentSession()?.user.id !== uid) return;
        if (!Array.isArray(list)) list = [];
        let notice: Task | null = null;
        if (
          uid &&
          list.some(
            (t) => t.type === "CHECKIN" && !t.signedToday && !t.completed,
          )
        ) {
          notice = await post<Task | null>("/me/tasks/checkin");
          if (!alive || currentSession()?.user.id !== uid) return;
          if (notice) {
            list = list.map((t) => (t.id === notice?.id ? notice : t));
            void refresh().catch(() => {});
            bump((n) => n + 1);
          } else list = await api<Task[]>("/tasks");
        }
        if (alive)
          setData((old) => ({
            uid,
            list,
            notice: notice ?? (old.uid === uid ? old.notice : undefined),
          }));
      } catch {
        if (alive)
          setData((old) => ({
            ...(old.uid === uid ? old : { uid, list: [] }),
            error: "任务加载失败，点击重试",
          }));
      } finally {
        running = false;
        if (alive) next = setTimeout(load, pending ? 0 : 60000);
        pending = false;
      }
    }
    loadNow.current = () => void load();
    void load();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
    });
    return () => {
      alive = false;
      clearTimeout(next);
      subscription.remove();
    };
  }, [uid, ready, refresh]);
  const mine = uid === data.uid,
    notice = mine ? data.notice : undefined;
  function close() {
    fail("");
    setData((x) => ({ ...x, notice: undefined }));
  }
  async function accept() {
    if (!notice || busy) return;
    lock(true);
    fail("");
    try {
      const receipt = await post<Task>("/me/tasks/" + notice.id + "/claim");
      if (currentSession()?.user.id !== uid) return;
      setData((old) => ({ ...old, notice: receipt }));
      reload();
      bump((n) => n + 1);
      void refresh().catch(() => {});
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const visible = !!notice && path !== "/login";
  return (
    <Tasks.Provider
      value={{
        list: mine
          ? data.list.filter((t) => Date.parse(t.endsAt) > Date.now())
          : [],
        reload,
        error: mine ? (data.error ?? "") : "",
        notice: visible,
        changed,
      }}
    >
      {children}
      {visible && notice && (
        <Modal transparent animationType="fade" onRequestClose={close} visible>
          <View style={styles.backdrop}>
            <View accessibilityViewIsModal style={styles.dialog}>
              <Icon task={notice} size={62} />
              <Text style={styles.caption}>{notice.title}</Text>
              <Text style={[s.title, { fontSize: 25 }]}>
                {notice.awarded
                  ? "奖励已到账"
                  : notice.completed
                    ? "签到任务完成"
                    : "签到成功"}
              </Text>
              <Text style={styles.prize}>
                +{notice.awarded ? notice.reward : notice.rules.dailyPoints}{" "}
                积分
              </Text>
              <Text style={styles.explain}>
                {notice.awarded
                  ? "任务已完成，可在积分明细中查看。"
                  : notice.completed
                    ? "今日签到奖励已到账，还可领取任务奖励。"
                    : "已签到 " +
                      notice.daysDone +
                      " 天，再" +
                      (notice.rules.consecutive ? "连续" : "") +
                      "签到 " +
                      (notice.rules.days - notice.daysDone) +
                      " 天可领取 " +
                      notice.rules.completionPoints +
                      " 积分。"}
              </Text>
              {!!problem && (
                <Text style={{ color: colors.warm }}>{problem}</Text>
              )}
              <View style={{ alignSelf: "stretch" }}>
                <Button
                  disabled={busy}
                  title={
                    notice.completed && !notice.awarded
                      ? busy
                        ? "领取中…"
                        : "领取 " + notice.rules.completionPoints + " 积分"
                      : "知道了"
                  }
                  onPress={notice.completed && !notice.awarded ? accept : close}
                />
              </View>
              {!notice.awarded && (
                <Pressable
                  disabled={busy}
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={() => {
                    close();
                    if (!notice.completed) openTask(notice);
                  }}
                >
                  <Text style={styles.caption}>
                    {notice.completed ? "稍后领取" : "查看签到详情 ›"}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </Modal>
      )}
    </Tasks.Provider>
  );
}
export function Progress({ value }: { value: number }) {
  return (
    <View style={styles.track}>
      <View
        style={{
          height: 5,
          width: `${Math.min(100, Math.max(0, value))}%`,
          borderRadius: 4,
          backgroundColor: colors.accent,
        }}
      />
    </View>
  );
}
export function TaskRow({ task: t }: { task: Task }) {
  const sign = t.type === "CHECKIN";
  const right = t.awarded
    ? t.reward
      ? "已领 " + t.reward + " 积分"
      : "已结算"
    : sign && t.completed
      ? "待领取"
      : !t.active
        ? sign
          ? "已结束"
          : "结算中"
        : sign
          ? t.signedToday
            ? "今日已签"
            : "签到"
          : t.completed
            ? "已达标"
            : percentage(t.score);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.title + "，" + right}
      onPress={() => openTask(t)}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <Icon task={t} />
      <View style={{ flex: 1, gap: 7 }}>
        <View style={s.row}>
          <Text
            numberOfLines={1}
            style={{ flex: 1, color: colors.text, fontWeight: "600" }}
          >
            {t.title}
          </Text>
          <Text style={styles.tag}>{right} ›</Text>
        </View>
        <Text style={styles.caption}>
          {sign
            ? (t.rules.consecutive ? "连续" : "累计") +
              "签到 " +
              t.daysDone +
              "/" +
              t.rules.days +
              " 天 · 完成奖 " +
              t.rules.completionPoints +
              " 积分"
            : "观看 " +
              t.categories +
              " 类 · " +
              t.episodes +
              " 集 · " +
              Math.floor(t.watchMs / 1000) +
              " 秒"}
        </Text>
        <Progress
          value={sign ? (100 * t.daysDone) / t.rules.days : t.score / 100}
        />
      </View>
    </Pressable>
  );
}
export function MyTasks() {
  const { session } = useSession();
  const { list, reload, error } = useTasks();
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  return (
    <View style={{ marginTop: 26, gap: 10 }}>
      <View style={s.row}>
        <Text style={s.label}>我的任务</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="历史任务"
          hitSlop={10}
          onPress={() => router.push(session ? "/task-history" : "/login")}
        >
          <Text style={styles.tag}>历史任务 ›</Text>
        </Pressable>
      </View>
      {list.map((t) => (
        <TaskRow key={t.id} task={t} />
      ))}
      {error ? (
        <Pressable accessibilityRole="button" onPress={reload}>
          <Text style={s.sub}>{error}</Text>
        </Pressable>
      ) : !list.length ? (
        <Text style={s.sub}>暂时没有进行中的任务</Text>
      ) : null}
    </View>
  );
}
export function FloatingTask() {
  const { list } = useTasks();
  const [index, set] = useState(0);
  useEffect(() => {
    if (list.length < 2) return;
    const id = setInterval(() => set((n) => n + 1), 4500);
    return () => clearInterval(id);
  }, [list.length]);
  const t = list[index % list.length];
  if (!t) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"任务：" + t.title}
      onPress={() => openTask(t)}
      style={styles.float}
    >
      <Icon task={t} key={t.id} size={48} />
      <Text style={styles.ribbon}>
        {t.type === "VIDEO"
          ? "看剧挑战"
          : t.completed && !t.awarded
            ? "领取积分"
            : "每日签到"}
      </Text>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#08060BC9",
    padding: 28,
  },
  dialog: {
    width: "100%",
    maxWidth: 345,
    padding: 24,
    gap: 14,
    borderRadius: 26,
    alignItems: "center",
    backgroundColor: "#282235",
    borderColor: "#514261",
    borderWidth: 1,
  },
  prize: { fontWeight: "800", fontSize: 30, color: "#FFDB9E" },
  caption: { fontSize: 12, color: "#BBB1CA" },
  explain: {
    fontSize: 14,
    lineHeight: 22,
    textAlign: "center",
    color: "#DFD7E9",
  },
  tag: { fontSize: 12, fontWeight: "600", color: colors.accent },
  track: { height: 5, backgroundColor: "#40394E", borderRadius: 5 },
  row: {
    padding: 14,
    backgroundColor: colors.panel,
    borderRadius: 17,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  float: {
    position: "absolute",
    right: 14,
    bottom: 30,
    alignItems: "center",
    paddingTop: 5,
    shadowColor: "#000",
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    elevation: 6,
  },
  ribbon: {
    color: "#24132D",
    fontSize: 11,
    fontWeight: "800",
    backgroundColor: "#E2CDFB",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    marginTop: -5,
    overflow: "hidden",
  },
});
