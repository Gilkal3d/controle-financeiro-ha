const API_BASE = new URL('./api/', document.baseURI).toString();

export function getStoredHouseholdId() {
  return localStorage.getItem('cf.householdId') || '';
}

export function storeHouseholdId(id) {
  if (id) localStorage.setItem('cf.householdId', id);
  else localStorage.removeItem('cf.householdId');
}

function headers(extra = {}) {
  const h = { 'Content-Type': 'application/json', ...extra };
  const householdId = getStoredHouseholdId();
  if (householdId) h['X-Household-Id'] = householdId;
  return h;
}

async function request(path, options = {}) {
  const url = new URL(path.replace(/^\//, ''), API_BASE);
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: headers(options.headers)
  });
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await res.json().catch(() => ({})) : await res.text();
  if (!res.ok) {
    if (res.status === 401 && !path.includes('/auth/login') && !path.includes('/auth/me')) {
      window.dispatchEvent(new CustomEvent('cf:unauthorized'));
    }
    const error = new Error(
      (typeof payload === 'object' && payload?.error) || `Erro ${res.status}`
    );
    error.status = res.status;
    error.details = typeof payload === 'object' ? payload?.details : undefined;
    throw error;
  }
  return payload;
}

export const api = {
  get(path) {
    return request(path);
  },
  post(path, body) {
    return request(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
  },
  put(path, body) {
    return request(path, { method: 'PUT', body: JSON.stringify(body ?? {}) });
  },
  patch(path, body) {
    return request(path, { method: 'PATCH', body: JSON.stringify(body ?? {}) });
  },
  del(path) {
    return request(path, { method: 'DELETE' });
  },
  async download(path, filename) {
    const url = new URL(path.replace(/^\//, ''), API_BASE);
    const res = await fetch(url, { credentials: 'same-origin', headers: headers() });
    if (!res.ok) {
      let message = 'Não foi possível baixar o arquivo.';
      try {
        const data = await res.json();
        message = data.error || message;
      } catch { /* ignore */ }
      throw new Error(message);
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
  }
};
