import { supabase } from '../supabaseClient';
import { crearTraceId } from '../utils/trace';

const LIMITE_DETALLE = 600;
const CLAVE_EVENTOS = 'sigep_monitor_eventos';
const CLAVE_RECIENTES = 'sigep_monitor_recientes';
const VENTANA_DEDUP_MS = 60_000;

const detalleSeguro = (valor) => String(valor?.message || valor || '')
  .replace(/(authorization|token|password|contraseña|access_token|refresh_token)\s*[:=]\s*[^\s,;]+/gi, '$1: [oculto]')
  .replace(/https?:\/\/[^\s)]+/gi, '[url]')
  .slice(0, LIMITE_DETALLE);

const hashEvento = (evento) => [evento.contexto, evento.detalle, evento.url].join('|').toLowerCase();

async function informarAlDesarrollador(evento) {
  try {
    const { data: sesion } = await supabase.auth.getSession();
    if (!sesion?.session) return;
    const id = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID() : `mon-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await supabase.from('auditoria').insert([{
      id,
      tiporegistro: 'MONITOREO_ERROR',
      usuariodestino: null,
      usuario: null,
      dependencia: null,
      titulo: `Error de usuario · ${evento.contexto}`,
      mensaje: JSON.stringify({
        trace_id: evento.trace_id,
        detalle: evento.detalle,
        url: evento.url,
        fecha: evento.fecha,
        navegador: navigator.userAgent.slice(0, 180),
        origen: 'frontend-monitor'
      }),
      leido: 0,
      fecha: evento.fecha,
      bienid: null,
      accion: 'ERROR_FRONTEND'
    }]);
  } catch {
    // El monitoreo nunca debe romper el flujo normal de la aplicación.
  }
}

export function reportarErrorFrontend(error, contexto = 'app') {
  const evento = { tipo: 'error_frontend', contexto, detalle: detalleSeguro(error), fecha: new Date().toISOString(), url: window.location.pathname, trace_id: crearTraceId('error') };
  let repetido = false;
  try {
    const recientes = JSON.parse(sessionStorage.getItem(CLAVE_RECIENTES) || '{}');
    const huella = hashEvento(evento);
    const ahora = Date.now();
    repetido = Boolean(recientes[huella] && ahora - recientes[huella] < VENTANA_DEDUP_MS);
    if (!repetido) sessionStorage.setItem(CLAVE_RECIENTES, JSON.stringify({ ...recientes, [huella]: ahora }));
  } catch {}
  if (repetido) return evento;
  try {
    const salida = contexto === 'prueba_desarrollador' ? console.info : console.error;
    salida('[SIGEP monitor]', evento);
  } catch {}
  try {
    const anteriores = JSON.parse(localStorage.getItem(CLAVE_EVENTOS) || '[]');
    localStorage.setItem(CLAVE_EVENTOS, JSON.stringify([...anteriores, evento].slice(-50)));
  } catch {}
  try { window.dispatchEvent(new CustomEvent('sigep-error-frontend', { detail: evento })); } catch {}
  void informarAlDesarrollador(evento);
  return evento;
}

export function iniciarMonitorRendimiento() {
  if (typeof window === 'undefined' || !window.performance?.getEntriesByType) return () => {};
  const inicio = performance.getEntriesByType('navigation')[0];
  const manejarError = (event) => reportarErrorFrontend(event?.error || event?.reason || event?.message || 'Error no controlado', event?.reason ? 'promesa_no_controlada' : 'javascript');
  window.addEventListener('error', manejarError);
  window.addEventListener('unhandledrejection', manejarError);
  if (inicio) {
    const ms = Math.round(inicio.domContentLoadedEventEnd || inicio.loadEventEnd || 0);
    if (ms > 4000) reportarErrorFrontend(`Carga lenta: ${ms} ms`, 'rendimiento');
  }
  return () => { window.removeEventListener('error', manejarError); window.removeEventListener('unhandledrejection', manejarError); };
}

export function leerEventosMonitoreo() {
  try { return JSON.parse(localStorage.getItem(CLAVE_EVENTOS) || '[]'); } catch { return []; }
}
