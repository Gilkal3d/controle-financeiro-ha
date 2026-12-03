import { useEffect, useState } from 'react';

function readRoute() {
  const hash = window.location.hash.replace(/^#\/?/, '');
  return (hash.split('?')[0] || 'dashboard').trim();
}

export function navigate(path) {
  const clean = path.replace(/^#?\/?/, '');
  window.location.hash = `#/${clean}`;
}

export function useHashRoute() {
  const [route, setRoute] = useState(readRoute());
  useEffect(() => {
    const onChange = () => {
      setRoute(readRoute());
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    window.addEventListener('hashchange', onChange);
    if (!window.location.hash) window.history.replaceState(null, '', '#/dashboard');
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return [route, navigate];
}
