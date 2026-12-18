const {
  withInfoPlist,
  withEntitlementsPlist,
  withAppDelegate,
  withDangerousMod,
  withXcodeProject,
  withMainApplication,
  withAppBuildGradle,
  withAndroidManifest,
} = require("expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");
const { apiOrigin } = require("../config/runtime.json");
const {
  iosUsageDescriptions,
  androidPermissions,
  permissionCopy,
} = require("./permission-config");
const xcodeEnvironment = `# Resolve Node for Xcode launched from Finder; no Metro or server discovery.
if [ -z "\${NODE_BINARY:-}" ]; then NODE_BINARY="$(command -v node 2>/dev/null || true)"; fi
if [ -z "$NODE_BINARY" ] || [ ! -x "$NODE_BINARY" ]; then
  for candidate in /opt/homebrew/opt/node@24/bin/node /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -x "$candidate" ]; then NODE_BINARY="$candidate"; break; fi
  done
fi
if [ -z "$NODE_BINARY" ] || [ ! -x "$NODE_BINARY" ]; then echo "error: Node 24 is required." >&2; exit 1; fi
export NODE_BINARY
export PATH="$(dirname "$NODE_BINARY"):$PATH"
export FORCE_BUNDLING=1
export SKIP_BUNDLING_METRO_IP=1
unset SKIP_BUNDLING
`;
module.exports = function withNativeEntry(config) {
  config = withEntitlementsPlist(config, (mod) => {
    mod.modResults["com.apple.developer.networking.multicast"] = true;
    return mod;
  });
  config = withInfoPlist(config, (mod) => {
    mod.modResults.UISupportedInterfaceOrientations =
      config.ios.infoPlist.UISupportedInterfaceOrientations;
    mod.modResults.CFBundleShortVersionString = config.version;
    mod.modResults.CFBundleVersion = String(config.ios.buildNumber);
    // The local sync script skips Expo's default appearance mod.
    const appearance =
      config.ios?.userInterfaceStyle ?? config.userInterfaceStyle;
    if (appearance) {
      mod.modResults.UIUserInterfaceStyle = {
        dark: "Dark",
        light: "Light",
        automatic: "Automatic",
      }[appearance];
    }
    delete mod.modResults.RCTMetroPort;
    delete mod.modResults.NSBonjourServices;
    Object.assign(mod.modResults, iosUsageDescriptions);
    mod.modResults.NSAppTransportSecurity = {
      NSAllowsArbitraryLoads: false,
      NSAllowsLocalNetworking: true,
      ...(apiOrigin.startsWith("http:")
        ? {
            NSExceptionDomains: {
              [new URL(apiOrigin).hostname]: {
                NSExceptionAllowsInsecureHTTPLoads: true,
                NSIncludesSubdomains: false,
              },
            },
          }
        : {}),
    };
    return mod;
  });
  config = withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== "swift")
      throw Error("The iOS host must use Swift.");
    let source = mod.modResults.contents;
    source = source.replace(
      /    \/\/ Juguang native entry: Metro configuration[\s\S]*?    let delegate = ReactNativeDelegate\(\)/,
      "    // Juguang native entry: embedded/cache-first, no development server.\n    let delegate = ReactNativeDelegate()",
    );
    source = source.replace(
      /  override func bundleURL\(\) -> URL\? \{[\s\S]*?\n  \}/,
      '  override func bundleURL() -> URL? {\n    // expo-updates selects a verified cached update; this is the bundled fallback.\n    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")\n  }',
    );
    source = source.replace(
      "// needed to return the correct URL for expo-dev-client.",
      "// The native updates delegate supplies the cached bundle when available.",
    );
    mod.modResults.contents = source;
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    let source = mod.modResults.contents;
    if (!source.includes("useDevSupport = false"))
      source = source.replace(
        "context = applicationContext,",
        "context = applicationContext,\n      useDevSupport = false,",
      );
    mod.modResults.contents = source;
    return mod;
  });
  config = withAppBuildGradle(config, (mod) => {
    let source = mod.modResults.contents;
    source = source.replace(
      /com\.juguang\.drama\.dev/g,
      config.android.package,
    );
    source = source
      .replace(
        /(versionCode\s+)\d+/,
        (_, prefix) => prefix + config.android.versionCode,
      )
      .replace(
        /(versionName\s+)"[^"]+"/,
        (_, prefix) => prefix + JSON.stringify(config.version),
      );
    if (!source.includes("debuggableVariants = []"))
      source = source.replace(
        "react {",
        "react {\n    // Debug and Release both embed JS/assets; no Metro is needed on first launch.\n    debuggableVariants = []",
      );
    mod.modResults.contents = source;
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest["uses-permission"] = (manifest["uses-permission"] || []).filter(
      (p) =>
        ![
          "android.permission.SYSTEM_ALERT_WINDOW",
          "android.permission.READ_EXTERNAL_STORAGE",
          "android.permission.WRITE_EXTERNAL_STORAGE",
        ].includes(p.$["android:name"]),
    );
    for (const name of androidPermissions) {
      if (
        !manifest["uses-permission"].some((p) => p.$["android:name"] === name)
      )
        manifest["uses-permission"].push({ $: { "android:name": name } });
    }
    const features = manifest["uses-feature"] || [];
    for (const name of [
      "android.hardware.camera",
      "android.hardware.location",
    ]) {
      const feature = features.find((item) => item.$["android:name"] === name);
      if (feature) feature.$["android:required"] = "false";
      else
        features.push({
          $: { "android:name": name, "android:required": "false" },
        });
    }
    manifest["uses-feature"] = features;
    manifest.application[0].$["android:networkSecurityConfig"] =
      "@xml/juguang_network_security";
    return mod;
  });
  config = withXcodeProject(config, (mod) => {
    for (const entry of Object.values(
      mod.modResults.hash.project.objects.XCBuildConfiguration,
    )) {
      if (
        entry &&
        typeof entry === "object" &&
        entry.buildSettings?.INFOPLIST_FILE
      ) {
        entry.buildSettings.PRODUCT_BUNDLE_IDENTIFIER =
          config.ios.bundleIdentifier;
        entry.buildSettings.MARKETING_VERSION = config.version;
        entry.buildSettings.CURRENT_PROJECT_VERSION = String(
          config.ios.buildNumber,
        );
      }
    }
    const phases = mod.modResults.hash.project.objects.PBXShellScriptBuildPhase;
    for (const phase of Object.values(phases))
      if (
        phase &&
        typeof phase === "object" &&
        typeof phase.shellScript === "string"
      ) {
        let script;
        try {
          script = JSON.parse(phase.shellScript);
        } catch {
          continue;
        }
        if (!script.includes("react-native-xcode.sh")) continue;
        script = script.replace(
          /if \[\[ "\$CONFIGURATION" = \*Debug\* \]\]; then\s+export SKIP_BUNDLING=1\s+fi/,
          "export FORCE_BUNDLING=1\nexport SKIP_BUNDLING_METRO_IP=1\nunset SKIP_BUNDLING",
        );
        phase.shellScript = JSON.stringify(script);
      }
    return mod;
  });
  config = withDangerousMod(config, [
    "android",
    async (mod) => {
      const res = path.join(
        mod.modRequest.platformProjectRoot,
        "app/src/main/res/xml",
      );
      await fs.mkdir(res, { recursive: true });
      const values = path.join(
        mod.modRequest.platformProjectRoot,
        "app/src/main/res/values",
      );
      await fs.mkdir(values, { recursive: true });
      const escape = (text) =>
        text
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll("'", "\\'");
      const strings = Object.entries(permissionCopy).flatMap(([key, item]) => [
        `<string name="juguang_permission_${key.toLowerCase()}_title">${escape(item.title)}</string>`,
        `<string name="juguang_permission_${key.toLowerCase()}_description">${escape(item.description)}</string>`,
      ]);
      await fs.writeFile(
        path.join(values, "juguang_permissions.xml"),
        `<?xml version="1.0" encoding="utf-8"?><resources>${strings.join("")}</resources>`,
      );

      const exception = apiOrigin.startsWith("http:")
        ? `<domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">${new URL(apiOrigin).hostname}</domain></domain-config>`
        : "";
      await fs.writeFile(
        path.join(res, "juguang_network_security.xml"),
        `<?xml version="1.0" encoding="utf-8"?><network-security-config><base-config cleartextTrafficPermitted="false"/>${exception}</network-security-config>`,
      );
      const debug = path.join(
        mod.modRequest.platformProjectRoot,
        "app/src/debug/AndroidManifest.xml",
      );
      try {
        await fs.writeFile(
          debug,
          (await fs.readFile(debug, "utf8")).replace(
            /\s*<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"\/>/,
            "",
          ),
        );
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      return mod;
    },
  ]);
  return withDangerousMod(config, [
    "ios",
    async (mod) => {
      await fs.writeFile(
        path.join(mod.modRequest.platformProjectRoot, ".xcode.env"),
        xcodeEnvironment,
      );
      return mod;
    },
  ]);
};
