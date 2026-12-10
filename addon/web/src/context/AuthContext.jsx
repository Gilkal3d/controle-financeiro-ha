import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getStoredHouseholdId, storeHouseholdId } from '../lib/api';
import { setAccent } from '../lib/accent';
import { applyPalette } from '../lib/palette';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [boot, setBoot] = useState(true);
  const [user, setUser] = useState(null);
  const [households, setHouseholds] = useState([]);
  const [activeHouseholdId, setActiveHouseholdIdState] = useState(getStoredHouseholdId());

  const applySession = useCallback((data) => {
    setUser(data.user);
    setHouseholds(data.households || []);
    const stored = getStoredHouseholdId();
    const valid = data.households?.find((h) => h.id === stored);
    const chosen = valid?.id || data.households?.[0]?.id || '';
    setActiveHouseholdIdState(chosen);
    storeHouseholdId(chosen);
  }, []);

  useEffect(() => {
    let mounted = true;
    api.get('/auth/me')
      .then((data) => { if (mounted) applySession(data); })
      .catch(() => { if (mounted) { setUser(null); setHouseholds([]); } })
      .finally(() => { if (mounted) setBoot(false); });
    return () => { mounted = false; };
  }, [applySession]);

  // Tema da conta (paleta completa) e cor do avatar do usuário logado.
  // Em tema completo o destaque é do tema; no Padrão vem da cor do avatar
  // (a regra está em lib/accent.js e lib/palette.js).
  useEffect(() => {
    if (!user) return;
    applyPalette(user.theme);
    setAccent(user.avatarColor);
  }, [user]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setHouseholds([]);
      setActiveHouseholdIdState('');
      storeHouseholdId('');
    };
    window.addEventListener('cf:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cf:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    if (!user || !activeHouseholdId) return;
    storeHouseholdId(activeHouseholdId);
    const key = `cf.processed.${activeHouseholdId}.${new Date().toISOString().slice(0, 10)}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    api.post('/recurrences/process')
      .then((res) => {
        if (res?.created > 0) window.dispatchEvent(new CustomEvent('cf:refresh'));
      })
      .catch(() => { /* silencioso: não bloqueia a abertura do app */ });
  }, [user, activeHouseholdId]);

  const login = useCallback(async (email, password) => {
    const data = await api.post('/auth/login', { email, password });
    applySession(data);
    return data;
  }, [applySession]);

  const register = useCallback(async (payload) => {
    const data = await api.post('/auth/register', payload);
    applySession(data);
    return data;
  }, [applySession]);

  // Recuperação de senha com código de uso único (gera sessão nova).
  const recover = useCallback(async ({ email, code, newPassword }) => {
    const data = await api.post('/auth/recover', { email, code, newPassword });
    applySession(data);
    return data;
  }, [applySession]);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    setUser(null);
    setHouseholds([]);
    setActiveHouseholdIdState('');
    storeHouseholdId('');
    sessionStorage.clear();
  }, []);

  const refreshSession = useCallback(async () => {
    const data = await api.get('/auth/me');
    applySession(data);
    return data;
  }, [applySession]);

  const switchHousehold = useCallback((id) => {
    if (!households.some((h) => h.id === id)) return;
    setActiveHouseholdIdState(id);
    storeHouseholdId(id);
    window.dispatchEvent(new CustomEvent('cf:refresh'));
  }, [households]);

  const setUserLocal = useCallback((next) => setUser(next), []);

  const activeHousehold = useMemo(
    () => households.find((h) => h.id === activeHouseholdId) || households[0] || null,
    [households, activeHouseholdId]
  );

  const value = useMemo(() => ({
    boot,
    user,
    households,
    activeHousehold,
    activeHouseholdId: activeHousehold?.id || '',
    isOwner: activeHousehold?.role === 'owner',
    login,
    register,
    recover,
    logout,
    refreshSession,
    switchHousehold,
    setUser: setUserLocal
  }), [boot, user, households, activeHousehold, login, register, recover, logout, refreshSession, switchHousehold, setUserLocal]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de AuthProvider');
  return ctx;
}
