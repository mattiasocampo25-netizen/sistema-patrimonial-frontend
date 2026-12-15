import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/visual-system.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { iniciarMonitorRendimiento } from './services/monitoring.js'
import { iniciarKeepAliveSupabase } from './services/supabaseKeepAlive.js'

iniciarMonitorRendimiento();
iniciarKeepAliveSupabase();

// PWA: registrar service worker solo en producción (Vercel = HTTPS, requerido en iOS/Android)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
