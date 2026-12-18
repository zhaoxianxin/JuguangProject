import React, { createContext, useContext, useEffect, useState } from "react";
import { Tokens } from "@juguang/contracts";
import { restoreSession, setSessionListener } from "./api";
const Session = createContext<{ session: Tokens | null; ready: boolean }>({
  session: null,
  ready: false,
});
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Tokens | null>(null),
    [ready, setReady] = useState(false);
  useEffect(() => {
    setSessionListener(setSession);
    restoreSession().finally(() => setReady(true));
    return () => setSessionListener(() => {});
  }, []);
  return (
    <Session.Provider value={{ session, ready }}>{children}</Session.Provider>
  );
}
export const useSession = () => useContext(Session);
