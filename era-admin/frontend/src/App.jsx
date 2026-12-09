import { useEffect, useState } from 'react';
import { apiRequest, ApiError } from './lib/api.js';
import Dashboard from './pages/Dashboard.jsx';
import Login from './pages/Login.jsx';

function getPostLoginPath() {
  const requestedPath = new URLSearchParams(window.location.search).get('next');
  if (!requestedPath) return '/dashboard';

  try {
    const destination = new URL(requestedPath, window.location.origin);
    if (destination.origin !== window.location.origin || destination.pathname === '/login') {
      return '/dashboard';
    }
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return '/dashboard';
  }
}

function App() {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    apiRequest('/api/auth/session')
      .then((session) => {
        if (active) {
          if (window.location.pathname === '/' || window.location.pathname === '/login') {
            window.history.replaceState({}, '', getPostLoginPath());
          }
          setUser(session.user);
        }
      })
      .catch((requestError) => {
        if (!active) return;
        if (requestError instanceof ApiError && requestError.status === 401) {
          if (window.location.pathname !== '/login') {
            const requestedPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
            const next = requestedPath === '/' ? '/dashboard' : requestedPath;
            window.history.replaceState({}, '', `/login?next=${encodeURIComponent(next)}`);
          }
        } else {
          setError(requestError.message);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    setError('');
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
      window.history.replaceState({}, '', '/login');
      setUser(null);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function handleAuthenticated(nextUser) {
    window.history.replaceState({}, '', getPostLoginPath());
    setUser(nextUser);
  }

  if (isLoading) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 text-sm text-slate-500">
        Checking your session…
      </main>
    );
  }

  if (user) {
    return <Dashboard error={error} onSignOut={signOut} user={user} />;
  }

  return (
    <Login
      error={error}
      onAuthenticated={handleAuthenticated}
      onClearError={() => setError('')}
    />
  );
}

export default App;
