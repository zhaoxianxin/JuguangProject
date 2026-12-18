type ReleaseVersion = { versionName: string; formatVersion: number };
function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}
export function sameRnVersion(
  manifest: unknown,
  running: ReleaseVersion,
  platform: string,
): boolean {
  const value = object(manifest);
  const metadata = object(value.metadata);
  const config = object(object(value.extra).expoClient);
  const nativeConfig = object(platform === "ios" ? config.ios : config.android);
  const name = metadata.versionName ?? config.version;
  const rawBuild =
    metadata.formatVersion ??
    (platform === "ios" ? nativeConfig.buildNumber : nativeConfig.versionCode);
  const build =
    typeof rawBuild === "number"
      ? rawBuild
      : typeof rawBuild === "string" && /^[1-9][0-9]*$/.test(rawBuild)
        ? Number(rawBuild)
        : NaN;
  // Unknown legacy metadata falls back to Expo's update-ID selection policy.
  return (
    name === running.versionName &&
    Number.isSafeInteger(build) &&
    build > 0 &&
    build === running.formatVersion
  );
}
