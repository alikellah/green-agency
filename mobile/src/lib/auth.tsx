import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError, setAuthToken, setUnauthorizedHandler, User } from './api';
import { getItem, removeItem, setItem, STORAGE_KEYS } from './storage';
import { translate } from './i18n';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthCtx {
  status: Status;
  user: User | null;
  /** Agence du compte connecté (null pour un administrateur Azure). */
  agencyId: string | null;
  /** true pour l'interface Administrateur Azure, false pour l'interface Utilisateur (client). */
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>({
  status: 'loading',
  user: null,
  agencyId: null,
  isAdmin: false,
  login: async () => undefined,
  logout: async () => undefined,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);

  const clearSession = useCallback(async () => {
    setAuthToken(null);
    setUser(null);
    setStatus('signedOut');
    await Promise.all([removeItem(STORAGE_KEYS.token), removeItem(STORAGE_KEYS.user)]);
  }, []);

  // Restauration de la session au démarrage.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const [token, rawUser] = await Promise.all([getItem(STORAGE_KEYS.token), getItem(STORAGE_KEYS.user)]);
      if (cancelled) return;

      if (!token || !rawUser) {
        setStatus('signedOut');
        return;
      }

      let cached: User;
      try {
        cached = JSON.parse(rawUser) as User;
      } catch {
        await clearSession();
        return;
      }
      if (cached.role !== 'AZURE_ADMIN' && !cached.agencyId) {
        await clearSession();
        return;
      }

      setAuthToken(token);

      try {
        // Valide le token côté serveur et rafraîchit le profil.
        const { user: fresh } = await api.me();
        if (cancelled) return;
        setUser(fresh);
        setStatus('signedIn');
        await setItem(STORAGE_KEYS.user, JSON.stringify(fresh));
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          await clearSession();
        } else {
          // Hors-ligne / serveur injoignable : on garde la session, les écrans afficheront l'erreur réseau.
          setUser(cached);
          setStatus('signedIn');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  // Token expiré en cours d'utilisation → retour à l'écran de connexion.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void clearSession();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email.trim().toLowerCase(), password);
    if (res.user.role !== 'AZURE_ADMIN' && !res.user.agencyId) throw new Error(translate('login.failed'));

    setAuthToken(res.token);
    await Promise.all([
      setItem(STORAGE_KEYS.token, res.token),
      setItem(STORAGE_KEYS.user, JSON.stringify(res.user)),
    ]);
    setUser(res.user);
    setStatus('signedIn');
  }, []);

  const logout = useCallback(async () => {
    await clearSession();
  }, [clearSession]);

  const value = useMemo<AuthCtx>(
    () => ({ status, user, agencyId: user?.agencyId ?? null, isAdmin: user?.role === 'AZURE_ADMIN', login, logout }),
    [status, user, login, logout],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

