import React, { useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useLocalSearchParams } from "expo-router";
import { useSession } from "../src/session";
import { inviteKey, validCode } from "../src/sharing/rewards";
import { State } from "../src/ui";
export default function Invite() {
  const { code, dramaId } = useLocalSearchParams<{
    code?: string;
    dramaId?: string;
  }>();
  const { ready, session } = useSession();
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const value = typeof code === "string" ? code.trim().toUpperCase() : "";
    const referral = !session && validCode(value) ? value : "";
    async function open() {
      if (referral)
        await AsyncStorage.setItem(inviteKey, referral).catch(() => {});
      if (!live) return;
      if (typeof dramaId === "string" && /^[1-9][0-9]{0,18}$/.test(dramaId)) {
        router.replace({
          pathname: "/drama/[id]",
          params: {
            id: dramaId,
            ...(referral ? { inviteCode: referral } : {}),
          },
        });
      } else if (referral)
        router.replace({
          pathname: "/login",
          params: { inviteCode: referral },
        });
      else router.replace("/");
    }
    void open();
    return () => {
      live = false;
    };
  }, [ready, session?.user.id, code, dramaId]);
  return <State />;
}
