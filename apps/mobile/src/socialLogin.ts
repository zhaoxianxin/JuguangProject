import { Platform } from "react-native";
import { post, api, saveSession } from "./api";
import type { Tokens } from "@juguang/contracts";
export async function socialLogin(
  provider: "APPLE" | "GOOGLE",
  deviceId: string,
  inviteCode?: string,
) {
  let identityToken: string | null = null,
    challengeId: string | undefined;
  if (provider === "APPLE") {
    if (Platform.OS !== "ios") throw new Error("苹果登录仅在 iOS App 中提供");
    const apple = await import("expo-apple-authentication");
    const challenge = await post<{ challengeId: string; nonce: string }>(
      "/auth/apple/challenge",
    );
    challengeId = challenge.challengeId;
    const credential = await apple.signInAsync({
      requestedScopes: [],
      nonce: challenge.nonce,
    });
    identityToken = credential.identityToken;
  } else {
    if (Platform.OS !== "android")
      throw new Error("谷歌登录仅在安卓 App 中提供");
    const config = await api<{ googleWebClientId: string }>("/auth/providers");
    if (!config.googleWebClientId)
      throw new Error("谷歌登录尚未配置，请联系管理员");
    const { GoogleSignin, isSuccessResponse } =
      await import("@react-native-google-signin/google-signin");
    GoogleSignin.configure({ webClientId: config.googleWebClientId });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const credential = await GoogleSignin.signIn();
    if (!isSuccessResponse(credential)) return false;
    identityToken = credential.data.idToken;
  }
  if (!identityToken) throw new Error("登录未返回身份凭证，请重新授权");
  const tokens = await post<Tokens>("/auth/social", {
    provider,
    identityToken,
    challengeId,
    deviceId,
    inviteCode,
  });
  await saveSession(tokens);
  return true;
}
