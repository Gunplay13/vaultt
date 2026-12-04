import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [welcome, setWelcome] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const d = await api.get('/auth/me');
      setUser(d.user);
      return d.user;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));
  }, [refreshUser]);

  const login = useCallback(async (identifier, password) => {
    const d = await api.post('/auth/login', { identifier, password });
    if (d.requires2fa) return d;
    setUser(d.user);
    setWelcome(true);
    return d;
  }, []);

  const login2fa = useCallback(async (challengeToken, code) => {
    const d = await api.post('/auth/login/2fa', { challengeToken, code });
    setUser(d.user);
    setWelcome(true);
    return d.user;
  }, []);

  const register = useCallback(async (form) => {
    const d = await api.post('/auth/register', form);
    setUser(d.user);
    setWelcome(true);
    return d;
  }, []);

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => {});
    setUser(null);
    setWelcome(false);
  }, []);

  const logoutEverywhere = useCallback(async () => {
    await api.post('/auth/logout-everywhere');
    setUser(null);
    setWelcome(false);
  }, []);

  return (
    <AuthCtx.Provider value={{ user, loading, welcome, dismissWelcome: () => setWelcome(false), login, login2fa, register, logout, logoutEverywhere, refreshUser }}>
      {children}
    </AuthCtx.Provider>
  );
}
