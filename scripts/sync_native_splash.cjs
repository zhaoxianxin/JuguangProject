// Apply only splash-screen config mods to the existing projects. Never recreates ios/android.
const path = require("node:path");
const { compileModsAsync } = require("expo/config-plugins");
const splashPlugin = require("expo-splash-screen/app.plugin.js").default;
const { expo } = require("../apps/mobile/app.json");
const props = expo.plugins.find(
  (x) => Array.isArray(x) && x[0] === "expo-splash-screen",
)[1];
const projectRoot = path.resolve(__dirname, "../apps/mobile");
(async () => {
  process.chdir(projectRoot);
  const config = splashPlugin({ ...expo, _internal: { projectRoot } }, props);
  await compileModsAsync(config, {
    projectRoot,
    platforms: ["ios", "android"],
  });
  console.log(
    "Updated native splash assets, storyboard, themes and Android activity.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
