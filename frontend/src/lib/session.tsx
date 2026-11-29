import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { clearAll, getCached, onPendingChange, startSync, tokenStore } from "./offline";

interface User { id: number; email: string; full_name: string; role: "staff" | "admin" }
interface Session {
  user: User | null;
  ready: boolean;
  online: boolean;
  pending: number;
  signIn: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
}
const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);

  const load = useCallback(async () => {
    if (!tokenStore.get()) {
      setUser(null);
      setReady(true);
      return;
    }
    try {
      // Cached, so a signed-in user can open the app with no connection.
      setUser((await getCached<User>("/api/auth/me")).data);
    } catch {
      tokenStore.clear();
      setUser(null);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    load();
    startSync();
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    const out = () => setUser(null);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    window.addEventListener("fieldlens:logout", out);
    const off = onPendingChange(setPending);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.removeEventListener("fieldlens:logout", out);
      off();
    };
  }, [load]);

  return (
    <Ctx.Provider value={{
      user, ready, online, pending,
      signIn: async (t) => { tokenStore.set(t); await load(); },
      // Clearing local data on sign-out matters on shared devices.
      signOut: async () => { tokenStore.clear(); await clearAll(); setUser(null); },
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside provider");
  return s;
}
