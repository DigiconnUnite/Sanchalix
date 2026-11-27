import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { api, setToken, whenSignedOut } from './api';
import { stopPush } from './push';
import type { Me } from './types';

type Credentials = { email: string; password: string } | { phone: string; code: string };
type Auth = {
  me: Me | null;
  ready: boolean;
  signIn: (credentials: Credentials) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);
const SERVICE = 'sanchalix-session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);

  const forget = useCallback(async () => {
    setToken(null);
    setMe(null);
    await Keychain.resetGenericPassword({ service: SERVICE });
    // Unsent sheets and cached class lists belong to the person signing out, not the next one on this phone.
    await AsyncStorage.clear();
  }, []);

  useEffect(() => {
    whenSignedOut(() => void forget());
    (async () => {
      // The token lives in the Android Keystore, never in plain storage.
      const saved = await Keychain.getGenericPassword({ service: SERVICE }).catch(() => false as const);
      if (saved) {
        setToken(saved.password);
        setMe(await api<Me>('/api/v1/mobile/me').catch(() => null));
      }
      setReady(true);
    })();
  }, [forget]);

  const signIn = useCallback(async (credentials: Credentials) => {
    const { token } = await api<{ token: string }>('/api/v1/mobile/session', { body: credentials });
    setToken(token);
    await Keychain.setGenericPassword('session', token, {
      service: SERVICE,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    setMe(await api<Me>('/api/v1/mobile/me'));
  }, []);

  const signOut = useCallback(async () => {
    await stopPush();
    await api('/api/v1/mobile/session', { method: 'DELETE' }).catch(() => undefined);
    await forget();
  }, [forget]);

  return <AuthContext.Provider value={{ me, ready, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs AuthProvider');
  return auth;
}
