import { requireOptionalNativeModule } from "expo";
import { PermissionsAndroid, Platform, type Permission } from "react-native";
import type { LanTransport } from "./lan-session";

export const lanTransport =
  Platform.OS === "web"
    ? null
    : requireOptionalNativeModule<LanTransport>("JuguangLanCast");
export async function prepareLanDiscovery() {
  if (Platform.OS === "android" && Number(Platform.Version) >= 37) {
    const permission = "android.permission.ACCESS_LOCAL_NETWORK" as Permission;
    const result = await PermissionsAndroid.request(permission, {
      title: "搜索附近电视",
      message: "允许访问本地网络，以发现同一 Wi-Fi 下的电视并连接投屏。",
      buttonPositive: "允许",
      buttonNegative: "暂不使用",
    });
    if (result !== PermissionsAndroid.RESULTS.GRANTED)
      throw Error("请在系统设置中允许剧光访问本地网络，再搜索电视。");
  }
}
