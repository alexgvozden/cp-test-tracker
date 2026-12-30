import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'member';
  hourlyRateCents: number;
}

export interface Studio {
  id: number;
  name: string;
  currency: string;
  weekStart: number;
  timezone: string;
  paymentTermsDays: number;
}

interface MeResponse {
  user: User | null;
  studio: Studio | null;
  today?: string;
}

interface AuthValue {
  user: User | null;
  studio: Studio | null;
  today: string;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  signedIn: (user: User, studio: Studio) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [studio, setStudio] = useState<Studio | null>(null);
  const [today, setToday] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.get<MeResponse>('/me');
      setUser(me.user);
      setStudio(me.studio);
      if (me.today) setToday(me.today);
    } catch {
      setUser(null);
      setStudio(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
      setStudio(null);
    }
  }, []);

  const signedIn = useCallback((u: User, s: Studio) => {
    setUser(u);
    setStudio(s);
  }, []);

  const value = useMemo(
    () => ({ user, studio, today, loading, refresh, signOut, signedIn }),
    [user, studio, today, loading, refresh, signOut, signedIn],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
