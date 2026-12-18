import React, { useState } from "react";
import { Text, View, StyleSheet, ScrollView } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import type { ViewerTask } from "@juguang/contracts";
import { Button, colors, s, PageScroll, State, useApi } from "../src/ui";
import { useSession } from "../src/session";
import { useBilling } from "../src/commerce/BillingProvider";
import { post } from "../src/api";
import {
  Icon,
  Progress,
  percentage,
  dates,
  useTasks,
} from "../src/tasks/Tasks";
function duration(ms: number) {
  const sec = Math.floor(ms / 1000);
  return (
    (sec >= 3600 ? Math.floor(sec / 3600) + "小时" : "") +
    (sec >= 60 ? (Math.floor(sec / 60) % 60) + "分" : "") +
    (sec % 60) +
    "秒"
  );
}
export default function TaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>(),
    { session } = useSession();
  const tasks = useTasks(),
    { refresh } = useBilling();
  const [tick, advance] = useState(0);
  const {
    data: t,
    error,
    reload,
    refreshing,
  } = useApi<ViewerTask>("/tasks/" + id, tasks.changed + tick);
  const [busy, lock] = useState(false),
    [message, say] = useState("");
  useFocusEffect(
    React.useCallback(() => {
      if (t?.type !== "VIDEO" || t.settled) return;
      const timer = setInterval(() => advance((n) => n + 1), 30000);
      return () => clearInterval(timer);
    }, [t?.type, t?.settled]),
  );
  if (!t) return <State error={error} onRetry={reload} />;
  const sign = t.type === "CHECKIN",
    r = t.rules;
  const goals = [
    { label: "作品分类", v: t.categories, n: r.categoryGoal, unit: " 类" },
    { label: "不同剧集", v: t.episodes, n: r.episodeGoal, unit: " 集" },
    { label: "观看时长", v: t.watchMs, n: r.secondsGoal * 1000, unit: "" },
  ].filter((g) => g.n > 0);
  async function claim() {
    if (busy) return;
    lock(true);
    try {
      await post<ViewerTask>("/me/tasks/" + id + "/claim");
      say("");
      reload();
      tasks.reload();
      void refresh().catch(() => {});
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <PageScroll
      onRefresh={() => {
        reload();
        tasks.reload();
      }}
      refreshing={refreshing}
    >
      <View style={[styles.box, { backgroundColor: "#302641" }]}>
        <View style={[s.row, { gap: 14 }]}>
          <Icon task={t} size={60} />
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={styles.kicker}>
              {t.active ? "进行中" : t.offline ? "已下架" : "已结束"}　·　
              {sign ? "每日签到" : "看剧挑战"}
            </Text>
            <Text style={[s.title, { fontSize: 21 }]}>{t.title}</Text>
          </View>
        </View>
        <Text style={styles.small}>{dates(t)}</Text>
        <View style={s.row}>
          <Text style={styles.big}>
            {sign ? t.daysDone + " / " + r.days + " 天" : percentage(t.score)}
          </Text>
          <Text style={styles.gold}>
            {sign
              ? t.completed
                ? "任务完成"
                : t.signedToday
                  ? "今日已签"
                  : "签到进度"
              : t.rank
                ? "第 " + t.rank + " 名"
                : "暂未上榜"}
          </Text>
        </View>
        <Progress value={sign ? (t.daysDone * 100) / r.days : t.score / 100} />
        {t.awarded && (
          <Text style={styles.gold}>
            {t.reward
              ? "任务奖励 " + t.reward + " 积分已到账"
              : "本次已结算，未获得奖励"}
          </Text>
        )}
      </View>
      {sign ? (
        <View style={styles.box}>
          <Text style={s.label}>{r.consecutive ? "连续" : "累计"}签到奖励</Text>
          <Text style={styles.body}>
            每天首次登录或打开 App 自动签到，获得 {r.dailyPoints} 积分。
            {r.consecutive
              ? "中断后重新计数，已获得的每日积分保留。"
              : "无需连续签到。"}
            满 {r.days} 天可额外领取 {r.completionPoints}{" "}
            积分，完成后不能重复参与。
          </Text>
          {r.days <= 31 && (
            <View style={styles.stamps}>
              {Array.from({ length: r.days }, (_, i) => (
                <View
                  key={i}
                  style={[
                    styles.day,
                    i < t.daysDone && { backgroundColor: "#DBC2FF" },
                  ]}
                >
                  <Text
                    style={{
                      fontWeight: "700",
                      color: i < t.daysDone ? "#422361" : colors.muted,
                    }}
                  >
                    {i < t.daysDone ? "✓" : i + 1}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {t.active && !t.completed && (
            <Text style={styles.gold}>
              还差 {r.days - t.daysDone} 天可领 {r.completionPoints} 积分
            </Text>
          )}
          {!!t.dates?.length && (
            <>
              <Text style={s.label}>签到记录 · 共 {t.dates.length} 天</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {[...t.dates].reverse().map((day) => (
                  <Text style={[styles.small, { marginRight: 14 }]} key={day}>
                    {day} ✓
                  </Text>
                ))}
              </ScrollView>
            </>
          )}
          {t.completed && !t.awarded && (
            <Button
              title={busy ? "领取中…" : "领取 " + r.completionPoints + " 积分"}
              disabled={busy}
              onPress={claim}
            />
          )}
          {session && t.active && !t.completed && !t.signedToday && (
            <Button title="重新签到" onPress={tasks.reload} />
          )}
        </View>
      ) : (
        <>
          <View style={styles.box}>
            <Text style={s.label}>观看进度</Text>
            {goals.map((g) => (
              <View key={g.label} style={{ gap: 8 }}>
                <View style={s.row}>
                  <Text style={styles.body}>{g.label}</Text>
                  <Text style={styles.kicker}>
                    {g.unit
                      ? g.v + " / " + g.n + g.unit
                      : duration(g.v) + " / " + duration(g.n)}
                  </Text>
                </View>
                <Progress value={(g.v * 100) / g.n} />
              </View>
            ))}
            <Text style={styles.small}>
              登录后观看自动参与。分类和剧集分别去重，各项目按达标比例等权计算，单项最高
              100%。完成度相同时先达到者优先。
            </Text>
            {session && t.active && !t.completed && (
              <Button
                title="去剧场看剧"
                onPress={() => router.navigate("/theater")}
              />
            )}
          </View>
          <View style={styles.box}>
            <Text style={s.label}>活动奖励</Text>
            {r.tiers.map((tier, i) => {
              const from = i ? r.tiers[i - 1].through + 1 : 1;
              return (
                <View style={s.row} key={i}>
                  <Text style={styles.body}>
                    第{" "}
                    {from === tier.through ? from : from + "–" + tier.through}{" "}
                    名
                  </Text>
                  <Text style={styles.gold}>{tier.points} 积分</Text>
                </View>
              );
            })}
            {r.participationPoints > 0 && (
              <View style={s.row}>
                <Text style={styles.body}>参与奖</Text>
                <Text style={styles.gold}>{r.participationPoints} 积分</Text>
              </View>
            )}
            <Text style={styles.small}>
              完成度达到 {r.minPercent}% 可获得对应名次奖励。
              {r.participationPoints
                ? "其余参与者可得参与奖，奖励不叠加。"
                : ""}
              任务结束后自动发放至积分账户。
            </Text>
          </View>
          <View style={styles.box}>
            <Text style={s.label}>
              {t.active ? "实时排名" : "最终排名"} · 前 10 名
            </Text>
            {t.leaders?.length ? (
              t.leaders.map((x, i) => (
                <View key={i} style={s.row}>
                  <Text style={x.me ? styles.gold : styles.body}>
                    {i + 1}　{x.me ? "我" : x.name}
                  </Text>
                  <Text style={styles.kicker}>{percentage(x.score)}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.small}>还没有人上榜，来做第一个吧。</Text>
            )}
          </View>
        </>
      )}
      {!!(message || error) && (
        <Text style={styles.gold}>{message || error}</Text>
      )}
      {!session && (
        <Button title="登录参与任务" onPress={() => router.push("/login")} />
      )}
      {t.awarded && (
        <Button
          subtle
          title="查看积分明细"
          onPress={() => router.push("/credits")}
        />
      )}
    </PageScroll>
  );
}
const styles = StyleSheet.create({
  box: {
    padding: 19,
    marginBottom: 16,
    borderRadius: 20,
    backgroundColor: colors.panel,
    gap: 15,
  },
  big: { color: colors.text, fontSize: 29, fontWeight: "800" },
  gold: { color: "#FFDAA3", fontSize: 14, lineHeight: 22, fontWeight: "600" },
  small: { color: "#B5ACBF", fontSize: 12, lineHeight: 20 },
  body: { fontSize: 14, lineHeight: 23, color: "#DED8E8" },
  kicker: { color: colors.accent, fontSize: 13, fontWeight: "600" },
  stamps: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  day: {
    width: 32,
    height: 37,
    borderRadius: 11,
    backgroundColor: "#352C43",
    alignItems: "center",
    justifyContent: "center",
  },
});
