/* RentTrust API Client */
const API = {
  tokenKey: 'rt_auth_token',

  getToken() {
    try {
      return localStorage.getItem(this.tokenKey) || '';
    } catch {
      return '';
    }
  },

  setToken(token) {
    try {
      if (token) localStorage.setItem(this.tokenKey, token);
      else localStorage.removeItem(this.tokenKey);
    } catch {}
  },

  async request(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    const token = this.getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let body = options.body;
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    if (body && !isFormData && typeof body === 'object') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }

    const res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body,
      credentials: 'same-origin',
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();

    if (!res.ok) {
      const msg = (data && data.error) ? data.error : `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      err.code = data && data.code;
      err.data = data;
      throw err;
    }

    return data;
  },

  get(path) {
    return this.request(path, { method: 'GET' });
  },

  post(path, body) {
    return this.request(path, { method: 'POST', body });
  },

  patch(path, body) {
    return this.request(path, { method: 'PATCH', body });
  },

  delete(path) {
    return this.request(path, { method: 'DELETE' });
  },
};
