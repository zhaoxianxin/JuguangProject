import { FloatingTask } from "../../src/tasks/FloatingTask";
import SharePanel from "../../src/sharing/SharePanel";
import React, { useState } from "react";
import { Image } from "expo-image";
import { View, Text, Pressable } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { EpisodeTiles, resumeTitle } from "../../src/Viewing";
import { useBilling } from "../../src/commerce/BillingProvider";
import { pricing } from "../../src/ui";
import { DramaDetail, Episode, Page } from "@juguang/contracts";
import { api, mediaUrl } from "../../src/api";
import { useSession } from "../../src/session";
import { s, colors, Button, useApi, PageScroll, State } from "../../src/ui";
export default function Detail() {
  const { id, episodeNo, inviteCode } = useLocalSearchParams<{
    id: string;
    episodeNo?: string;
    inviteCode?: string;
  }>();
  const { data, error, reload, refreshing } = useApi<DramaDetail>(
    "/dramas/" + id,
  );
  const { wallet } = useBilling();
  const {
    data: episodes,
    error: episodeError,
    reload: reloadEpisodes,
  } = useApi<Page<Episode>>("/dramas/" + id + "/episodes");
  const [saving, setSaving] = useState(false);
  const { session } = useSession();
  const [message, setMessage] = useState("");
  function play(ep?: Episode) {
    const e =
      ep ||
      episodes?.items.find((x) => x.episodeNo === Number(episodeNo)) ||
      episodes?.items.find((x) => x.id === data?.resume?.playEpisodeId) ||
      episodes?.items[0];
    if (e)
      router.push({
        pathname: "/player/[id]",
        params: { id: e.id, dramaId: id },
      });
  }
  async function favorite() {
    if (!session) {
      router.push("/login");
      return;
    }
    if (saving) return;
    setSaving(true);
    setMessage("");
    try {
      await api("/me/favorites/" + id, {
        method: data?.isFavorite ? "DELETE" : "PUT",
      });
      reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageScroll
        refreshing={refreshing}
        onRefresh={() => {
          reload();
          reloadEpisodes();
        }}
      >
        {data ? (
          <>
            <View style={[s.card, { height: 300 }]}>
              <Image
                source={{ uri: mediaUrl(data.card.coverUrl) }}
                contentFit="cover"
                cachePolicy="disk"
                style={{ width: "100%", height: "100%" }}
              />
            </View>
            <Text style={[s.title, { fontSize: 24, marginTop: 25 }]}>
              {data.card.title}
            </Text>
            <Text style={s.sub}>
              {data.card.episodeCount} 集 ·{" "}
              {data.serialStatus === "COMPLETED" ? "已完结" : "连载中"} ·{" "}
              {pricing(data.card)}
            </Text>
            {!!data.card.aiDisclosure.text && (
              <Text
                style={{
                  fontSize: 10,
                  color: colors.accent,
                  marginTop: 14,
                  lineHeight: 18,
                }}
              >
                {data.card.aiDisclosure.text}
              </Text>
            )}
            <Text style={[s.sub, { marginTop: 18, marginBottom: 24 }]}>
              {data.description}
            </Text>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title={
                    data.resume && !episodeNo
                      ? resumeTitle(data.resume)
                      : "▶  立即观看"
                  }
                  onPress={() => play()}
                  disabled={!episodes?.items.length}
                />
              </View>
              <Button
                title={data.isFavorite ? "已追剧 ♡" : "追剧 ♡"}
                onPress={favorite}
                disabled={saving}
                subtle
              />
            </View>
            {!!message && (
              <Text style={[s.sub, { color: colors.warm }]}>{message}</Text>
            )}
            {!session && inviteCode && (
              <View style={{ marginTop: 14 }}>
                <Button
                  subtle
                  title="使用好友分享码注册 · 领取 100 积分"
                  onPress={() =>
                    router.push({ pathname: "/login", params: { inviteCode } })
                  }
                />
              </View>
            )}
            <SharePanel
              key={session?.user.id ?? "guest"}
              drama={{ id, title: data.card.title }}
            />
            <View style={[s.row, { marginTop: 32, marginBottom: 17 }]}>
              <Text style={s.label}>全部剧集</Text>
              <Text style={s.tiny}>{episodes?.items.length ?? 0} 集</Text>
            </View>
            {episodes ? (
              <EpisodeTiles
                episodes={episodes.items}
                current={data.resume?.playEpisodeId}
                unlocked={data.unlockedEpisodeNos}
                member={wallet?.isMember}
                choose={play}
              />
            ) : (
              <State error={episodeError} onRetry={reloadEpisodes} />
            )}
          </>
        ) : (
          <State error={error} onRetry={reload} />
        )}
      </PageScroll>
      <FloatingTask placement="drama" />
    </>
  );
}
