import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = carregando

  const refresh = useCallback(async () => {
    try {
      const r = await api.get('/auth/me');
      setUser(r.user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh();
    const expired = () => setUser(null);
    window.addEventListener('auth:expired', expired);
    window.addEventListener('auth:refresh', refresh);
    return () => {
      window.removeEventListener('auth:expired', expired);
      window.removeEventListener('auth:refresh', refresh);
    };
  }, [refresh]);

  const login = async (username, password) => {
    const r = await api.post('/auth/login', { username, password });
    setUser(r.user);
    return r.user;
  };
  const logout = async () => {
    try { await api.post('/auth/logout'); } finally { setUser(null); }
  };
  const can = (p) => !!user?.permissions?.includes(p);

  return <AuthCtx.Provider value={{ user, setUser, refresh, login, logout, can }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
