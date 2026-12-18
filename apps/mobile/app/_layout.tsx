import "../src/nativeLogger";
import React, { useEffect } from "react";
import { View, Text, Image } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as SplashScreen from "expo-splash-screen";
import { Button, colors, s } from "../src/ui";
import {
  DarkTheme,
  Stack,
  ThemeProvider,
  type ErrorBoundaryProps,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SessionProvider } from "../src/session";
import { TaskProvider } from "../src/tasks/Tasks";
import BackgroundUpdates from "../src/updates/BackgroundUpdates";
import { BillingProvider } from "../src/commerce/BillingProvider";
import StartupGate from "../src/startup/StartupGate";
// Match the host window before the first native navigation transition.
const navigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    border: colors.line,
    primary: colors.accent,
  },
};

export default function Layout() {
  return (
    <StartupGate>
      <SessionProvider>
        <BillingProvider>
          <TaskProvider>
            <BackgroundUpdates />
            <StatusBar style="light" />
            <ThemeProvider value={navigationTheme}>
              <Stack
                screenOptions={{
                  orientation: "portrait_up",
                  headerUserInterfaceStyle: "dark",
                  headerStyle: { backgroundColor: colors.bg },
                  headerTintColor: colors.text,
                  contentStyle: { backgroundColor: colors.bg },
                  headerShadowVisible: false,
                }}
              >
                <Stack.Screen
                  name="(tabs)"
                  options={{ title: "首页", headerShown: false }}
                />
                <Stack.Screen name="invite" options={{ headerShown: false }} />
                <Stack.Screen
                  name="drama/[id]"
                  options={{ title: "作品详情" }}
                />
                <Stack.Screen
                  name="player/[id]"
                  options={{ headerShown: false }}
                />
                <Stack.Screen
                  name="login"
                  options={{ title: "登录剧光", presentation: "modal" }}
                />
                <Stack.Screen
                  name="settings"
                  options={{ title: "设置", headerBackTitle: "我的" }}
                />
                <Stack.Screen name="task" options={{ title: "任务详情" }} />
                <Stack.Screen
                  name="task-history"
                  options={{ title: "历史任务" }}
                />
                <Stack.Screen name="credits" options={{ title: "积分明细" }} />
                <Stack.Screen name="feedback" options={{ title: "意见反馈" }} />
                <Stack.Screen
                  name="membership"
                  options={{ title: "会员与积分" }}
                />
              </Stack>
            </ThemeProvider>
          </TaskProvider>
        </BillingProvider>
      </SessionProvider>
    </StartupGate>
  );
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => {});
  }, []);
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <View
          style={{ flex: 1, justifyContent: "center", padding: 28, gap: 22 }}
        >
          <Image
            source={require("../assets/startup/splash-logo.png")}
            style={{ width: 100, height: 100, alignSelf: "center" }}
          />
          <Text style={[s.title, { textAlign: "center" }]}>剧光</Text>
          <Text style={[s.sub, { textAlign: "center" }]}>
            页面暂时无法显示，请重新加载。
          </Text>
          <Button title="重新加载" onPress={retry} />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
