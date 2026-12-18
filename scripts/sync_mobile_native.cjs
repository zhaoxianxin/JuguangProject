// Apply maintained native-entry, launcher icon and expo-updates mods without replacing native directories.
const path = require("node:path");
const { getConfig } = require("expo/config");
const { compileModsAsync } = require("expo/config-plugins");
const updates = require("expo-updates/app.plugin.js").default;
const {
  withIosIcons,
} = require("@expo/prebuild-config/build/plugins/icons/withIosIcons");
const {
  withAndroidIcons,
} = require("@expo/prebuild-config/build/plugins/icons/withAndroidIcons");
const nativeEntry = require("../apps/mobile/plugins/with-native-entry");
const projectRoot = path.resolve(__dirname, "../apps/mobile");
(async () => {
  process.chdir(projectRoot);
  require("node:child_process").execFileSync(
    "python3",
    [path.resolve(__dirname, "mobile_version.py")],
    { stdio: "inherit" },
  );
  const { exp } = getConfig(projectRoot, { skipPlugins: true });
  let config = { ...exp, _internal: { projectRoot } };
  config = withIosIcons(config);
  config = withAndroidIcons(config);
  config = nativeEntry(config);
  config = updates(config);
  config = (
    require("expo-apple-authentication/app.plugin.js").default ??
    require("expo-apple-authentication/app.plugin.js")
  )(config);
  // skipPlugins strips the plugins field from exp; read the maintained source options.
  const iapOptions = require("../apps/mobile/app.json").expo.plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === "expo-iap",
  )?.[1];
  config = (
    require("expo-iap/app.plugin.js").default ??
    require("expo-iap/app.plugin.js")
  )(config, iapOptions);
  await compileModsAsync(config, {
    projectRoot,
    platforms: ["ios", "android"],
  });
  console.log(
    "Embedded/cache-first startup and background updates configured for iOS/Android.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
