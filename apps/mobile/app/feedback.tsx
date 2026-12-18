import React, { useState } from "react";
import { View, Text, TextInput, Pressable, Keyboard } from "react-native";
import type { NumberPage } from "@juguang/contracts";
import { s, colors, PageScroll, Button, useApi, State } from "../src/ui";
import { post } from "../src/api";
import { useSession } from "../src/session";
import { Pager } from "../src/Viewing";

const topics: Record<string, string> = {
  PLAYBACK: "播放问题",
  BILLING: "会员与积分",
  ACCOUNT: "账号问题",
  PRODUCT: "产品建议",
  OTHER: "其他",
};
type Ticket = {
  id: string;
  type: string;
  description: string;
  status: string;
  reply: string | null;
  createdAt: string;
};
export default function Feedback() {
  const { session, ready } = useSession();
  return ready ? (
    <Form key={session?.user.id ?? "guest"} signedIn={!!session} />
  ) : (
    <State />
  );
}
function Form({ signedIn }: { signedIn: boolean }) {
  const [text, setText] = useState(""),
    [type, select] = useState("PLAYBACK"),
    [busy, pending] = useState(false),
    [message, notify] = useState(""),
    [page, go] = useState(1);
  const { data, error, reload, refreshing } = useApi<NumberPage<Ticket>>(
    signedIn ? "/me/feedback?page=" + page + "&pageSize=10" : null,
  );
  async function submit() {
    if (!text.trim() || busy) return;
    pending(true);
    notify("");
    Keyboard.dismiss();
    try {
      await post("/feedback", { type, description: text.trim() });
      setText("");
      notify(
        signedIn ? "已提交，可在下方查看进度。" : "已收到你的反馈，谢谢。",
      );
      if (signedIn) {
        if (page === 1) reload();
        else go(1);
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      pending(false);
    }
  }
  return (
    <PageScroll
      onRefresh={signedIn ? reload : undefined}
      refreshing={refreshing}
    >
      <Text style={s.title}>遇到了什么问题？</Text>
      <Text style={s.sub}>
        {signedIn
          ? "可在这里查看处理进度和回复。"
          : "当前为匿名反馈，登录后提交才能查看回复。"}
      </Text>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 9,
          marginVertical: 18,
        }}
      >
        {Object.entries(topics).map(([key, name]) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityState={{ selected: type === key }}
            disabled={busy}
            onPress={() => select(key)}
            style={[s.pill, type === key && { backgroundColor: "#3B2C50" }]}
          >
            <Text
              style={{
                color: type === key ? colors.accent : colors.text,
                fontSize: 13,
              }}
            >
              {name}
            </Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        maxLength={2000}
        multiline
        accessibilityLabel="反馈内容"
        editable={!busy}
        value={text}
        onChangeText={setText}
        placeholder="请描述具体情况，例如作品名称、集数及发生时间…"
        placeholderTextColor={colors.muted}
        style={[s.input, { height: 144, textAlignVertical: "top" }]}
      />
      <View style={[s.row, { marginBottom: 18 }]}>
        <Text style={s.sub}>请勿填写密码、验证码或支付信息。</Text>
        <Text style={s.sub}>{text.length}/2000</Text>
      </View>
      <Button
        title={busy ? "提交中…" : "提交反馈"}
        disabled={busy || !text.trim()}
        onPress={submit}
      />
      {!!message && (
        <Text
          accessibilityLiveRegion="polite"
          style={[s.sub, { color: colors.accent }]}
        >
          {message}
        </Text>
      )}
      {signedIn && (
        <>
          <View style={[s.row, { marginTop: 28, marginBottom: 14 }]}>
            <Text style={s.label}>我的反馈</Text>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={reload}>
              <Text style={{ color: colors.accent }}>刷新</Text>
            </Pressable>
          </View>
          {!data || error ? (
            <State error={error} onRetry={reload} />
          ) : !data.items.length ? (
            <Text style={s.sub}>还没有反馈记录</Text>
          ) : (
            <>
              {data.items.map((item) => (
                <View
                  key={item.id}
                  style={[s.card, { padding: 16, marginBottom: 12, gap: 10 }]}
                >
                  <View style={s.row}>
                    <Text style={{ color: colors.text, fontWeight: "600" }}>
                      {topics[item.type] ?? item.type}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: item.status === "OPEN" ? colors.warm : "#8BDABA",
                      }}
                    >
                      {item.status === "OPEN" ? "待处理" : "已处理"}
                    </Text>
                  </View>
                  <Text style={{ color: "#D8D6E0", lineHeight: 22 }} selectable>
                    {item.description}
                  </Text>
                  {!!item.reply && (
                    <View
                      style={{
                        padding: 13,
                        borderRadius: 12,
                        backgroundColor: "#30293D",
                        gap: 6,
                      }}
                    >
                      <Text style={{ color: colors.accent, fontSize: 12 }}>
                        客服回复
                      </Text>
                      <Text
                        selectable
                        style={{ color: colors.text, lineHeight: 22 }}
                      >
                        {item.reply}
                      </Text>
                    </View>
                  )}
                  <Text style={s.tiny}>
                    {new Date(item.createdAt).toLocaleString()}
                  </Text>
                </View>
              ))}
              <Pager page={data.page} pages={data.totalPages} change={go} />
            </>
          )}
        </>
      )}
    </PageScroll>
  );
}
