import React, { useState } from "react";
import { View, Text } from "react-native";
import type { ViewerTask, NumberPage } from "@juguang/contracts";
import { router } from "expo-router";
import { useSession } from "../src/session";
import { s, Button, PageScroll, State, useApi } from "../src/ui";
import { Pager } from "../src/Viewing";
import { TaskRow, useTasks } from "../src/tasks/Tasks";
export default function History() {
  const { session } = useSession();
  const [page, go] = useState(1);
  const { changed } = useTasks();
  const { data, error, reload, refreshing } = useApi<NumberPage<ViewerTask>>(
    session ? "/me/tasks/history?page=" + page + "&pageSize=10" : null,
    changed,
  );
  if (!session)
    return (
      <PageScroll>
        <Button
          title="登录查看历史任务"
          onPress={() => router.push("/login")}
        />
      </PageScroll>
    );
  if (!data) return <State error={error} onRetry={reload} />;
  return (
    <PageScroll refreshing={refreshing} onRefresh={reload}>
      <View style={{ gap: 13 }}>
        <Text style={s.sub}>
          {data.total
            ? "我参与的任务 · 共 " + data.total + " 个"
            : "还没有参与过任务"}
        </Text>
        {data.items.map((t) => (
          <TaskRow task={t} key={t.id} />
        ))}
        <Pager page={data.page} pages={data.totalPages} change={go} />
      </View>
    </PageScroll>
  );
}
