import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

const preloadReloadKey = 'era-phase:vite-preload-reload-at';
const preloadReloadCooldownMs = 30_000;

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();

  const now = Date.now();
  let previousReload;
  try {
    previousReload = Number(sessionStorage.getItem(preloadReloadKey) || 0);
  } catch (error) {
    console.warn('[vite:preloadError] Could not check the reload guard.', error);
    return;
  }
  if (now - previousReload < preloadReloadCooldownMs) return;

  try {
    sessionStorage.setItem(preloadReloadKey, String(now));
  } catch (error) {
    console.warn('[vite:preloadError] Could not set the reload guard.', error);
    return;
  }
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
