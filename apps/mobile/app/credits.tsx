import React, { useState } from "react";
import { Text, View, Pressable } from "react-native";
import { router } from "expo-router";
import type { NumberPage } from "@juguang/contracts";
import { s, colors, PageScroll, Button, useApi, State } from "../src/ui";
import { useSession } from "../src/session";
import { useBilling } from "../src/commerce/BillingProvider";
import { Pager } from "../src/Viewing";

type Entry = {
  id: string;
  delta: number;
  reason: string;
  balance_after: number;
  created_at: string;
};
const reasons: Record<string, string> = {
  TASK_DAILY: "每日签到",
  TASK_COMPLETE: "签到任务完成奖励",
  TASK_VIDEO: "视频任务奖励",
  ADMIN_CREDIT: "后台增加积分",
  ADMIN_DEBIT: "后台扣除积分",
  SHARE: "分享奖励",
  REFERRAL: "邀请注册奖励",
  WELCOME: "首次注册赠送",
  STORE_REFUND: "商店退款",
  STORE_PURCHASE: "积分购买",
  EPISODE_UNLOCK: "剧集解锁",
};
export default function Credits() {
  const { session, ready } = useSession();
  const [page, go] = useState(1);
  const { wallet, refresh } = useBilling();
  const { data, error, refreshing, reload } = useApi<NumberPage<Entry>>(
    session ? "/me/credits?page=" + page + "&pageSize=10" : null,
  );
  function update() {
    reload();
    void refresh().catch(() => {});
  }
  if (!ready) return <State />;
  if (!session)
    return (
      <PageScroll>
        <Button
          title="登录查看积分明细"
          onPress={() => router.push("/login")}
        />
      </PageScroll>
    );
  return (
    <PageScroll refreshing={refreshing} onRefresh={update}>
      <View
        style={[s.card, { backgroundColor: "#312640", padding: 22, gap: 8 }]}
      >
        <Text style={{ color: "#D7C3E8", fontSize: 13 }}>当前可用积分</Text>
        <Text
          style={{
            fontSize: 36,
            color: "#F2E7FF",
            fontWeight: "700",
            fontVariant: ["tabular-nums"],
          }}
        >
          {(data?.page === 1 ? data.items[0]?.balance_after : undefined) ??
            wallet?.balance ??
            "—"}
        </Text>
      </View>
      <View style={[s.row, { marginTop: 26, marginBottom: 6 }]}>
        <Text style={s.label}>收支记录</Text>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={update}>
          <Text style={{ color: colors.accent }}>刷新</Text>
        </Pressable>
      </View>
      {!data || error ? (
        <State error={error} onRetry={update} />
      ) : !data.items.length ? (
        <State empty="暂无积分变动" />
      ) : (
        <>
          {data.items.map((x) => (
            <View
              key={x.id}
              style={[
                s.row,
                {
                  paddingVertical: 17,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.line,
                },
              ]}
            >
              <View>
                <Text
                  style={{
                    fontSize: 15,
                    color: colors.text,
                    fontWeight: "600",
                  }}
                >
                  {reasons[x.reason] ?? "积分调整"}
                </Text>
                <Text style={s.sub}>
                  {new Date(x.created_at).toLocaleString()}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text
                  style={{
                    fontSize: 19,
                    fontWeight: "600",
                    color: x.delta > 0 ? "#8BDEBC" : colors.warm,
                  }}
                >
                  {x.delta > 0 ? "+" : ""}
                  {x.delta}
                </Text>
                <Text style={s.sub}>余额 {x.balance_after}</Text>
              </View>
            </View>
          ))}
          <Pager page={data.page} pages={data.totalPages} change={go} />
        </>
      )}
    </PageScroll>
  );
}
