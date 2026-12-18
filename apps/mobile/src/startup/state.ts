export type StartupState = {
  consentVersion?: string;
  acceptedAt?: string;
  guideVersion?: string;
};
export const STARTUP_KEY = "juguang.startup.v1";
export function parseStartup(raw: string | null): StartupState {
  try {
    const x = JSON.parse(raw ?? "{}");
    if (!x || typeof x !== "object") return {};
    return {
      consentVersion:
        typeof x.consentVersion === "string" ? x.consentVersion : undefined,
      acceptedAt: typeof x.acceptedAt === "string" ? x.acceptedAt : undefined,
      guideVersion:
        typeof x.guideVersion === "string" ? x.guideVersion : undefined,
    };
  } catch {
    return {};
  }
}
export function startupStep(
  x: StartupState,
  consentVersion: string,
  guideVersion: string,
) {
  if (x.consentVersion !== consentVersion || !x.acceptedAt) return "consent";
  if (x.guideVersion !== guideVersion) return "guide";
  return "ready";
}
export function popupKey(
  id: string,
  version: number,
  frequency: string,
  now = new Date(),
) {
  // Local calendar day, matching the user's daily viewing experience.
  const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  return `juguang.popup.${id}.${version}.${frequency === "DAILY" ? day : "install"}`;
}
