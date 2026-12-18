import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform, Share } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { currentSession, post } from "../api";

export const inviteKey = "juguang.pendingInvite.v1";
export const validCode = (value: string) => /^[A-HJ-NP-Z2-9]{8}$/.test(value);
const bridge =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{
        shareText: (text: string) => Promise<boolean>;
      }>("JuguangDebugLog")
    : null;
const queueKey = (uid: string) => "juguang.share.pending." + uid + ".";
type Claim = { ticket: string; event: "COMPLETED" | "TARGET_SELECTED" };
type ShareData = { url: string; inviteCode: string; ticket: string };
const active = new Map<string, Promise<void>>();

async function claim(uid: string, data: Claim) {
  const key = queueKey(uid) + data.ticket;
  if (currentSession()?.user.id !== uid) throw Error("登录状态发生变化");
  const pending = active.get(key);
  if (pending) return pending;
  const job = post<{ credited: boolean }>("/me/shares/complete", data)
    .then(async (result) => {
      if (!result.credited) throw Error("奖励尚未确认");
      await AsyncStorage.removeItem(key).catch(() => {});
    })
    .catch(async (e) => {
      if ([400, 404, 410].includes(e.status))
        await AsyncStorage.removeItem(key).catch(() => {});
      throw e;
    })
    .finally(() => active.delete(key));
  active.set(key, job);
  return job;
}

export async function retryShareRewards(uid: string) {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) =>
    k.startsWith(queueKey(uid)),
  );
  let changed = false;
  for (const key of keys) {
    if (currentSession()?.user.id !== uid) break;
    try {
      const raw = await AsyncStorage.getItem(key);
      if (raw) {
        await claim(uid, JSON.parse(raw));
        changed = true;
      }
    } catch {
      /* Reconcile the same ticket next time the app is active. */
    }
  }
  return changed;
}

const excluded = [
  "CopyToPasteboard",
  "SaveToCameraRoll",
  "AddToReadingList",
  "Print",
  "AssignToContact",
  "OpenInIBooks",
  "MarkupAsPDF",
].map((x) => "com.apple.UIKit.activity." + x);

export async function shareNatively(
  uid: string,
  drama?: { id: string; title: string },
) {
  if (Platform.OS !== "android" && Platform.OS !== "ios")
    throw Error("请在手机 App 中分享");
  if (Platform.OS === "android" && !bridge?.shareText)
    throw Error("请更新 App 后使用系统分享");
  const data = await post<ShareData>("/me/shares", {
    platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
    dramaId: drama?.id,
  });
  if (currentSession()?.user.id !== uid) throw Error("登录状态发生变化");
  const text =
    (drama
      ? "我在剧光看《" + drama.title + "》，一起来追剧吧！"
      : "邀请你来剧光，一起发现好故事。") +
    "\n首次注册可得 100 积分，我的分享码 " +
    data.inviteCode;
  let event: Claim["event"];
  if (Platform.OS === "ios") {
    const result = await Share.share(
      { message: text, url: data.url },
      { excludedActivityTypes: excluded },
    );
    if (
      result.action !== Share.sharedAction ||
      !result.activityType ||
      excluded.includes(result.activityType)
    )
      return "cancelled";
    event = "COMPLETED";
  } else {
    if (!(await bridge!.shareText(text + "\n" + data.url))) return "cancelled";
    event = "TARGET_SELECTED";
  }
  const request = { ticket: data.ticket, event };
  const saved = await AsyncStorage.setItem(
    queueKey(uid) + data.ticket,
    JSON.stringify(request),
  ).then(
    () => true,
    () => false,
  );
  try {
    await claim(uid, request);
    return "credited";
  } catch (e) {
    if (
      saved &&
      ![400, 404, 410].includes((e as { status?: number }).status ?? 0)
    )
      return "pending";
    throw e;
  }
}
