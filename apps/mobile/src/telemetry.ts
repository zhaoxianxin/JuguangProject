import { Platform } from "react-native";
import { PlaySession } from "@juguang/contracts";
import { post, requestKey } from "./api";
/** Necessary playback-quality events only; no advertising or optional behavioral tracking. */
export function quality(
  session: PlaySession,
  eventType: string,
  properties: Record<string, number | string> = {},
) {
  void post(
    "/events/batch",
    {
      events: [
        {
          eventId: requestKey(),
          eventType,
          playSessionId: session.playSessionId,
          platform: Platform.OS,
          properties,
        },
      ],
    },
    session.sessionToken
      ? { "X-Play-Session-Token": session.sessionToken }
      : {},
  ).catch(() => {});
}
