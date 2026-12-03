import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function useApi(path, { skip = false } = {}) {
  const { user, activeHouseholdId } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(!skip);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!path || skip || !user || !activeHouseholdId) {
      setLoading(false);
      return null;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api.get(path);
      setData(result);
      setError(null);
      return result;
    } catch (err) {
      if (err.status !== 401) setError(err);
      return null;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [path, skip, user, activeHouseholdId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const handler = () => load(true);
    window.addEventListener('cf:refresh', handler);
    return () => window.removeEventListener('cf:refresh', handler);
  }, [load]);

  return { data, loading, refreshing, error, reload: load, setData };
}
