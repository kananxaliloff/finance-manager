const TOKEN_STORAGE_KEY = 'authToken';

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (e.g., private browsing quota)
  }
}

export function clearAuthToken() {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export async function apiRequest(path, options = {}) {
  const { auth = true, headers = {}, body, ...rest } = options;

  const requestHeaders = { ...headers };

  if (auth) {
    const token = getAuthToken();
    if (token) {
      requestHeaders.Authorization = `Bearer ${token}`;
    }
  }

  let finalBody = body;
  if (isPlainObject(body)) {
    finalBody = JSON.stringify(body);
    if (!requestHeaders['Content-Type']) {
      requestHeaders['Content-Type'] = 'application/json';
    }
  }

  const res = await fetch(path, {
    ...rest,
    headers: requestHeaders,
    body: finalBody,
  });

  const text = await res.text();
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (res.status === 401) {
    if (auth) {
      clearAuthToken();
    }
    const err = new Error(data?.error || 'Session expired. Please sign in again.');
    err.status = 401;
    err.unauthorized = true;
    err.code = data?.code;
    throw err;
  }

  if (!res.ok) {
    const err = new Error(data?.error || 'Request failed');
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }

  return data;
}
