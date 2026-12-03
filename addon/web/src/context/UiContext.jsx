import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { currentMonth } from '../lib/format';

const UiContext = createContext(null);

let toastSeq = 0;

export function UiProvider({ children }) {
  const [month, setMonthState] = useState(localStorage.getItem('cf.month') || currentMonth());
  const [transaction, setTransaction] = useState({ open: false, data: null });
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  useEffect(() => {
    localStorage.setItem('cf.month', month);
  }, [month]);

  const setMonth = useCallback((value) => {
    setMonthState(value);
  }, []);

  const shiftMonth = useCallback((amount) => {
    setMonthState((prev) => {
      const [y, m] = prev.split('-').map(Number);
      const d = new Date(y, m - 1 + amount, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const toast = useCallback((message, type = 'success', duration = 4200) => {
    const id = ++toastSeq;
    setToasts((list) => [...list.slice(-3), { id, message, type }]);
    const timer = setTimeout(() => dismissToast(id), duration);
    timers.current.set(id, timer);
    return id;
  }, [dismissToast]);

  useEffect(() => () => {
    for (const timer of timers.current.values()) clearTimeout(timer);
  }, []);

  const openTransaction = useCallback((data = null) => {
    setTransaction({ open: true, data });
  }, []);

  const closeTransaction = useCallback(() => {
    setTransaction({ open: false, data: null });
  }, []);

  const value = useMemo(() => ({
    month,
    setMonth,
    shiftMonth,
    transaction,
    openTransaction,
    closeTransaction,
    toasts,
    toast,
    dismissToast
  }), [month, setMonth, shiftMonth, transaction, openTransaction, closeTransaction, toasts, toast, dismissToast]);

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi precisa estar dentro de UiProvider');
  return ctx;
}
