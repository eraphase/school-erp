const ERP_LOGIN_URL =
  import.meta.env.VITE_ERP_LOGIN_URL?.trim() || 'http://localhost:5173/login';

export const getErpLoginUrl = () => ERP_LOGIN_URL;

export const request = async (path, options = {}) => {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`/api/era-admin${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new Error('Could not reach Era Phase services. Check that the ERP API is running.');
  }

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    if (response.ok) throw new Error('The server returned an invalid response.');
  }
  if (!response.ok) throw new Error(payload.message || 'The request could not be completed.');
  return payload;
};
