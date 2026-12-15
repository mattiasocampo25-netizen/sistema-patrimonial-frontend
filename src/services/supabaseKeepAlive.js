import { supabase } from '../supabaseClient';

// La pausa del plan Free se evita con una consulta mínima y no sensible.
// Solo corre mientras hay una pestaña abierta y visible, como respaldo a la
// comprobación diaria de CI; no descarga inventario ni mantiene Realtime.
const INTERVALO_MS = 6 * 60 * 60 * 1000;

export function iniciarKeepAliveSupabase() {
  if (typeof window === 'undefined') return () => {};
  let activo = true;
  const consultar = async () => {
    if (!activo || document.hidden) return;
    try {
      await supabase.from('app_config').select('id').eq('id', 'global').limit(1).maybeSingle();
    } catch {
      // El keep-alive nunca debe interferir con el uso normal de la app.
    }
  };
  const intervalo = window.setInterval(consultar, INTERVALO_MS);
  const alVolver = () => { if (!document.hidden) consultar(); };
  document.addEventListener('visibilitychange', alVolver);
  return () => {
    activo = false;
    window.clearInterval(intervalo);
    document.removeEventListener('visibilitychange', alVolver);
  };
}
