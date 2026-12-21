import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Automatically reload the page when a new deployment renders old chunk hashes obsolete
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    console.warn('Vite preload error (stale chunk after new deploy). Reloading...', event);
    const reloaded = sessionStorage.getItem('vite_preload_reloaded');
    if (!reloaded) {
      sessionStorage.setItem('vite_preload_reloaded', 'true');
      window.location.reload();
    }
  });

  // Clear reload attempt flag after page is successfully running
  setTimeout(() => {
    try {
      sessionStorage.removeItem('vite_preload_reloaded');
      sessionStorage.removeItem('lazy_reload_once');
    } catch {}
  }, 4000);
}

// Apply extension container class safely before initial DOM paint
try {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  const isExt = window.location.protocol === 'chrome-extension:' ||
    (typeof (window as any).chrome !== 'undefined' &&
      (window as any).chrome.runtime &&
      (window as any).chrome.runtime.id &&
      !window.location.protocol.startsWith('http'));

  if (mode === 'popup') {
    document.documentElement.classList.add('is-extension-popup');
  } else if (mode === 'sidebar') {
    document.documentElement.classList.add('is-extension-sidebar');
  } else {
    document.documentElement.classList.add('is-extension-expanded');
  }
} catch (err) {
  // Graceful fallback
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
