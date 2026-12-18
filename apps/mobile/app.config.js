const { expo } = require("./app.json");
const runtime = require("./config/runtime.json");
const release = require("./config/version.json");
const {
  iosUsageDescriptions,
  androidPermissions,
} = require("./plugins/permission-config");
module.exports = () => ({
  ...expo,
  version: release.versionName,
  ios: {
    ...expo.ios,
    buildNumber: String(release.formatVersion),
    infoPlist: {
      ...expo.ios.infoPlist,
      // The native stack selects landscape only for the fullscreen player.
      UISupportedInterfaceOrientations: [
        "UIInterfaceOrientationPortrait",
        "UIInterfaceOrientationLandscapeLeft",
        "UIInterfaceOrientationLandscapeRight",
      ],
      ...iosUsageDescriptions,
    },
  },
  android: {
    ...expo.android,
    versionCode: release.formatVersion,
    permissions: [
      ...new Set([...(expo.android.permissions || []), ...androidPermissions]),
    ],
  },
  runtimeVersion: runtime.nativeRuntimeVersion,
  updates: {
    enabled: true,
    url: runtime.apiOrigin + runtime.updatesPath,
    // Expo permits runtime overrides only for keys declared in the native build.
    requestHeaders: {
      ...(expo.updates?.requestHeaders ?? {}),
      "X-Juguang-RN-Version": release.versionName,
      "X-Juguang-RN-Build": String(release.formatVersion),
    },
    checkAutomatically: "NEVER",
    fallbackToCacheTimeout: 0,
    useEmbeddedUpdate: true,
    // Local IDE debugging uses the same embedded/cache-first startup as a standalone build.
    useNativeDebug: true,
    maxUpdatesToKeep: 2,
  },
});
