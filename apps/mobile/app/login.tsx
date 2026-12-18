import AsyncStorage from "@react-native-async-storage/async-storage";
import { inviteKey, validCode } from "../src/sharing/rewards";
import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as AppleAuthentication from "expo-apple-authentication";
import { socialLogin } from "../src/socialLogin";
import { Tokens } from "@juguang/contracts";
import { s, colors, Button } from "../src/ui";
import { post, saveSession } from "../src/api";
const deviceId = "juguang-" + Math.random().toString(36).slice(2);
export default function Login() {
  const params = useLocalSearchParams<{ inviteCode?: string }>();
  const initial =
    typeof params.inviteCode === "string"
      ? params.inviteCode.toUpperCase()
      : "";
  const [invite, setInvite] = useState(validCode(initial) ? initial : "");
  const edited = useRef(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(inviteKey)
      .then((value) => {
        if (
          active &&
          !edited.current &&
          !validCode(initial) &&
          value &&
          validCode(value)
        )
          setInvite(value);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [initial]);
  async function finishLogin() {
    await AsyncStorage.removeItem(inviteKey).catch(() => {});
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }
  const [phone, setPhone] = useState("19900000001"),
    [code, setCode] = useState(""),
    [challenge, setChallenge] = useState(""),
    [agreed, setAgreed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function storeLogin() {
    if (!agreed) {
      setError("请先阅读并同意用户协议和隐私政策");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const signedIn = await socialLogin(
        Platform.OS === "ios" ? "APPLE" : "GOOGLE",
        deviceId,
        invite || undefined,
      );
      if (signedIn) await finishLogin();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!agreed) {
      setError("请先阅读并同意登录说明");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!challenge) {
        const r = await post("/auth/sms/challenges", {
          phone,
          purpose: "LOGIN",
          deviceId,
        });
        setChallenge(r.challengeId);
      } else {
        const t = await post<Tokens>("/auth/sms/login", {
          challengeId: challenge,
          phone,
          code,
          inviteCode: invite || undefined,
          deviceId,
        });
        await saveSession(t);
        await finishLogin();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={s.screen}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 24, paddingBottom: 48 }}
      >
        <Text style={{ fontSize: 36, color: colors.accent, marginTop: 30 }}>
          ✧
        </Text>
        <Text style={[s.title, { marginTop: 20 }]}>欢迎来到剧光。</Text>
        <Text style={[s.sub, { marginBottom: 35 }]}>
          收藏喜欢的故事，让观看进度随你同行。
        </Text>
        <Text style={[s.tiny, { fontSize: 12, marginBottom: 8 }]}>
          好友分享码（选填）
        </Text>
        <TextInput
          style={[s.input, { letterSpacing: 2 }]}
          accessibilityLabel="好友分享码"
          placeholder="输入 8 位分享码"
          placeholderTextColor={colors.muted}
          value={invite}
          onChangeText={(text) => {
            edited.current = true;
            setInvite(text.replace(/\s/g, "").toUpperCase());
          }}
          editable={!busy}
          autoCorrect={false}
          autoCapitalize="characters"
          maxLength={8}
        />
        <Text style={[s.sub, { marginBottom: 20, lineHeight: 18 }]}>
          首次注册可得 100 积分。填写后好友再得 10 积分，已有账号无需填写。
        </Text>
        {Platform.OS !== "web" && (
          <View style={{ gap: 14, marginBottom: 24 }}>
            {Platform.OS === "ios" ? (
              <View
                pointerEvents={busy || !loaded ? "none" : "auto"}
                style={{ opacity: busy ? 0.5 : 1 }}
              >
                <AppleAuthentication.AppleAuthenticationButton
                  buttonType={
                    AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
                  }
                  buttonStyle={
                    AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                  }
                  cornerRadius={12}
                  style={{ height: 50, width: "100%" }}
                  onPress={storeLogin}
                />
              </View>
            ) : (
              <Button
                title="通过 Google 登录"
                disabled={busy || !loaded}
                onPress={storeLogin}
              />
            )}
          </View>
        )}
        <TextInput
          style={[s.input, { marginBottom: 16 }]}
          value={phone}
          onChangeText={(x) => {
            setPhone(x);
            setChallenge("");
          }}
          keyboardType="phone-pad"
          maxLength={11}
          placeholder="手机号码"
          placeholderTextColor={colors.muted}
          accessibilityLabel="手机号码"
        />
        {!!challenge && (
          <TextInput
            style={[s.input, { marginBottom: 16 }]}
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="输入 6 位验证码"
            placeholderTextColor={colors.muted}
            accessibilityLabel="验证码"
          />
        )}
        <Pressable
          onPress={() => setAgreed((x) => !x)}
          style={{
            flexDirection: "row",
            gap: 10,
            alignItems: "center",
            marginVertical: 15,
          }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
        >
          <Text style={{ color: colors.accent, fontSize: 20 }}>
            {agreed ? "☑" : "□"}
          </Text>
          <Text style={[s.tiny, { flex: 1, lineHeight: 19 }]}>
            我已阅读并同意用户协议和隐私政策，同意建立剧光账号，用于同步权益、追剧与观看进度。
          </Text>
        </Pressable>
        <Button
          title={busy ? "请稍候…" : challenge ? "登录并继续" : "获取验证码"}
          onPress={submit}
          disabled={busy || !loaded}
        />
        {!!error && (
          <Text style={[s.sub, { color: colors.warm, marginTop: 16 }]}>
            {error}
          </Text>
        )}
        <View style={[s.card, { padding: 18, marginTop: 30 }]}>
          <Text
            style={{ color: colors.accent, fontSize: 11, fontWeight: "600" }}
          >
            本地开发模式
          </Text>
          <Text style={[s.tiny, { marginTop: 8, lineHeight: 20 }]}>
            仅支持 1990000 开头的测试号码，验证码为
            123456，不发送真实短信。正式版本需配置短信服务和用户协议。
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
