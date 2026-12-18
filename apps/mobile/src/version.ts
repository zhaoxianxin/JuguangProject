import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import release from "../config/version.json";

type EmbeddedConfig = {
  version?: string;
  ios?: { buildNumber?: string };
  android?: { versionCode?: number };
};
type NativeConstants = {
  manifest?: EmbeddedConfig | string;
  platform?: { ios?: { buildNumber?: string } };
};

// This JSON is compiled into the running JS bundle. A downloaded update does
// not change it until that update is actually loaded.
export const rnVersion = `${release.versionName}.${release.formatVersion}`;

function installedVersion(): string {
  if (Platform.OS === "web")
    return `${release.versionName}(${release.formatVersion})`;
  try {
    // Read the existing native module's embedded config directly. The public
    // Constants.expoConfig follows OTA manifests and would report the RN version.
    const native =
      requireOptionalNativeModule<NativeConstants>("ExponentConstants");
    const raw = native?.manifest;
    const config: EmbeddedConfig | null =
      typeof raw === "string" ? JSON.parse(raw) : (raw ?? null);
    const build =
      Platform.OS === "ios"
        ? (native?.platform?.ios?.buildNumber ?? config?.ios?.buildNumber)
        : config?.android?.versionCode;
    if (typeof config?.version === "string" && config.version && build != null)
      return `${config.version}(${build})`;
  } catch {
    // Missing or invalid native metadata must not block the profile screen.
  }
  return "—";
}

export const appVersion = installedVersion();
