import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Button, colors, s } from "../ui";
import { GUIDE_VERSION, guides, legal } from "./config";
import { parseStartup, STARTUP_KEY, StartupState, startupStep } from "./state";
import LegalDocument from "./LegalDocument";
import {
  initializeStartupUpdates,
  prepareStartupUpdates,
} from "../updates/runtime";

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function StartupGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const [state, setState] = useState<StartupState | null>(null);
  const [error, setError] = useState("");
  const [updateReady, setUpdateReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [decline, setDecline] = useState(false);
  const [paused, setPaused] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const list = useRef<FlatList>(null);
  const { width, height } = useWindowDimensions();
  const load = () => {
    setError("");
    let timeout: ReturnType<typeof setTimeout>;
    Promise.race([
      Promise.all([
        AsyncStorage.getItem(STARTUP_KEY),
        initializeStartupUpdates(),
      ]).then(([raw]) => raw),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("storage timeout")), 1500);
      }),
    ])
      .then((raw) => setState(parseStartup(raw)))
      .catch(() => setError("无法读取本地设置，请重试。"))
      .finally(() => clearTimeout(timeout));
  };
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (state || error) SplashScreen.hideAsync().catch(() => {});
  }, [state, error]);
  async function persist(next: StartupState) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await AsyncStorage.setItem(STARTUP_KEY, JSON.stringify(next));
      setState(next);
    } catch {
      setError("无法保存本地设置，请重试后继续。");
    } finally {
      setBusy(false);
    }
  }
  const consentReady =
    state?.consentVersion === legal.version && !!state.acceptedAt;
  useEffect(() => {
    // First-install consent remains offline and precedes any update request.
    // Existing users select the bundle before either guides or home can mount.
    if (!consentReady) return;
    let alive = true;
    prepareStartupUpdates().finally(() => {
      if (alive) setUpdateReady(true);
    });
    return () => {
      alive = false;
    };
  }, [consentReady]);
  const step = state
    ? consentReady && !updateReady
      ? "loading"
      : startupStep(state, legal.version, GUIDE_VERSION)
    : "loading";
  useEffect(() => {
    list.current?.scrollToOffset({ offset: page * width, animated: false });
  }, [width]);
  if (step === "ready") return <>{children}</>;
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        {step === "loading" ? (
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              alignItems: "center",
              gap: 20,
            }}
          >
            <Image
              source={require("../../assets/startup/splash-logo.png")}
              style={{ width: 100, height: 100 }}
            />
            <Text style={s.title}>剧光</Text>
            {error ? (
              <>
                <Text style={s.sub}>{error}</Text>
                <Button title="重试" onPress={load} />
              </>
            ) : (
              <ActivityIndicator color={colors.accent} />
            )}
          </View>
        ) : step === "guide" ? (
          <View style={{ flex: 1 }}>
            <View
              style={{
                alignItems: "flex-end",
                paddingHorizontal: 24,
                paddingVertical: 8,
              }}
            >
              <Pressable
                disabled={busy}
                accessibilityRole="button"
                onPress={() =>
                  persist({ ...state, guideVersion: GUIDE_VERSION })
                }
              >
                <Text style={{ color: colors.muted, padding: 12 }}>跳过</Text>
              </Pressable>
            </View>
            <FlatList
              ref={list}
              data={guides}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(_, i) => String(i)}
              getItemLayout={(_, i) => ({
                length: width,
                offset: width * i,
                index: i,
              })}
              scrollEventThrottle={32}
              onScroll={(e) =>
                setPage(
                  Math.max(
                    0,
                    Math.min(
                      3,
                      Math.round(e.nativeEvent.contentOffset.x / width),
                    ),
                  ),
                )
              }
              renderItem={({ item, index }) => (
                <View
                  style={{
                    width,
                    paddingHorizontal: 28,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Image
                    source={item.image}
                    accessibilityLabel={`引导图 ${index + 1}`}
                    resizeMode="contain"
                    style={{
                      width: Math.min(width - 56, 400),
                      height: Math.max(150, Math.min(height * 0.49, 480)),
                      borderRadius: 24,
                    }}
                  />
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: 24,
                      fontWeight: "700",
                      marginTop: 26,
                      textAlign: "center",
                    }}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={[
                      s.sub,
                      { textAlign: "center", fontSize: 14, marginTop: 14 },
                    ]}
                  >
                    {item.subtitle}
                  </Text>
                </View>
              )}
            />
            <View style={{ padding: 24, gap: 22 }}>
              <View
                accessibilityLabel={`第 ${page + 1} 页，共 4 页`}
                style={{
                  flexDirection: "row",
                  gap: 7,
                  justifyContent: "center",
                }}
              >
                {guides.map((_, i) => (
                  <View
                    key={i}
                    style={{
                      width: i === page ? 23 : 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: i === page ? colors.accent : colors.line,
                    }}
                  />
                ))}
              </View>
              {error ? (
                <Text accessibilityRole="alert" style={{ color: colors.warm }}>
                  {error}
                </Text>
              ) : null}
              <Button
                disabled={busy}
                title={page === 3 ? "开始体验" : "下一页"}
                onPress={() => {
                  if (page === 3)
                    void persist({ ...state, guideVersion: GUIDE_VERSION });
                  else {
                    list.current?.scrollToIndex({
                      index: page + 1,
                      animated: false,
                    });
                  }
                }}
              />
            </View>
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              padding: 24,
            }}
          >
            <View
              accessibilityViewIsModal
              style={{
                backgroundColor: colors.panel,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 24,
                padding: 24,
                gap: 20,
              }}
            >
              <Image
                source={require("../../assets/startup/splash-logo.png")}
                style={{ width: 100, height: 100, alignSelf: "center" }}
              />
              <Text style={[s.title, { textAlign: "center" }]}>
                欢迎来到剧光
              </Text>
              <Text style={[s.sub, { fontSize: 14, textAlign: "center" }]}>
                {paused
                  ? "同意协议后，才能进入剧光。你可以随时重新阅读并选择。"
                  : "请先阅读用户协议与隐私政策，了解服务规则和个人信息处理方式。"}
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "center",
                  flexWrap: "wrap",
                  gap: 16,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDoc("user-agreement")}
                >
                  <Text style={{ color: colors.accent, paddingVertical: 12 }}>
                    《用户协议》
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDoc("privacy-policy")}
                >
                  <Text style={{ color: colors.accent, paddingVertical: 12 }}>
                    《隐私政策》
                  </Text>
                </Pressable>
              </View>
              {error ? (
                <Text accessibilityRole="alert" style={{ color: colors.warm }}>
                  {error}
                </Text>
              ) : null}
              <Button
                disabled={busy}
                title="同意并继续"
                onPress={() =>
                  persist({
                    ...state,
                    consentVersion: legal.version,
                    acceptedAt: new Date().toISOString(),
                  })
                }
              />
              <Button subtle title="不同意" onPress={() => setDecline(true)} />
              <Text style={[s.tiny, { textAlign: "center" }]}>
                接受协议不代表授权非必要系统权限或广告追踪。
              </Text>
            </View>
          </ScrollView>
        )}
        <Modal
          transparent
          visible={decline}
          animationType="fade"
          onRequestClose={() => {
            setDecline(false);
            setPaused(true);
          }}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: "#000B",
              justifyContent: "center",
              padding: 28,
            }}
          >
            <View
              style={{
                backgroundColor: colors.panel,
                padding: 24,
                borderRadius: 22,
                gap: 20,
              }}
            >
              <Text style={s.label}>需要同意后才能使用</Text>
              <Text style={[s.sub, { fontSize: 14 }]}>
                你尚未同意用户协议和隐私政策，暂时无法进入。可以返回重新阅读，或暂不使用。
              </Text>
              <Button
                title="重新阅读"
                onPress={() => {
                  setDecline(false);
                  setPaused(false);
                }}
              />
              <Button
                subtle
                title="暂不使用"
                onPress={() => {
                  setDecline(false);
                  setPaused(true);
                }}
              />
            </View>
          </View>
        </Modal>
        <LegalDocument id={doc} onClose={() => setDoc(null)} />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
