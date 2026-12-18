// Apply icon mods to the existing native projects without recreating them.
const path = require("node:path");
const { getConfig } = require("expo/config");
const { compileModsAsync } = require("expo/config-plugins");
const { withIosIcons } = require("@expo/prebuild-config/build/plugins/icons/withIosIcons");
const { withAndroidIcons } = require("@expo/prebuild-config/build/plugins/icons/withAndroidIcons");
const projectRoot = path.resolve(__dirname, "../apps/mobile");
(async () => {
  process.chdir(projectRoot);
  const { exp } = getConfig(projectRoot, { skipPlugins: true });
  let config = { ...exp, _internal: { projectRoot } };
  config = withIosIcons(config);
  config = withAndroidIcons(config);
  await compileModsAsync(config, { projectRoot, platforms: ["ios", "android"] });
  console.log("Updated iOS AppIcon and Android launcher assets. Rebuild the native apps to install them.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
