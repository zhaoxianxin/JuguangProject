import { FloatingTask } from "../../src/tasks/FloatingTask";
import React from "react";
import { Image, View } from "react-native";
import { Tabs, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../src/ui";

const tabHeight = 66;
const tabs = [
  ["index", "推荐", require("../../assets/navigation/home.png")],
  ["theater", "剧场", require("../../assets/navigation/theater.png")],
  ["following", "追剧", require("../../assets/navigation/library.png")],
  ["me", "我的", require("../../assets/navigation/profile.png")],
] as const;

export default function TabsLayout() {
  const { bottom } = useSafeAreaInsets();
  const pathname = usePathname();
  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarHideOnKeyboard: true,
          tabBarLabelPosition: "below-icon",
          tabBarStyle: {
            backgroundColor: "#15161C",
            borderTopColor: "#272831",
            height: tabHeight + bottom,
            paddingTop: 3,
            paddingBottom: bottom + 3,
          },
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: "#9597A7",
          tabBarLabelStyle: { fontSize: 11, lineHeight: 16, fontWeight: "600" },
        }}
      >
        {tabs.map(([name, title, icon]) => (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              tabBarIcon: ({ color, focused }) => (
                <View
                  style={{
                    width: 42,
                    height: 30,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 15,
                    backgroundColor: focused ? "#332940" : "transparent",
                  }}
                >
                  <Image
                    accessible={false}
                    source={icon}
                    style={{ width: 23, height: 23, tintColor: color }}
                  />
                </View>
              ),
            }}
          />
        ))}
      </Tabs>
      {["/", "/theater", "/following"].includes(pathname) && (
        <FloatingTask placement="tabs" tabHeight={tabHeight} />
      )}
    </>
  );
}
