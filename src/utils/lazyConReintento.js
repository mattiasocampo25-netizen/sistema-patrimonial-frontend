import { lazy } from 'react';
import { APP_VERSION } from './helpers.js';

// Un fallo de una versión anterior no debe impedir el único reintento de la
// versión recién desplegada en la misma pestaña.
// El mismo número de versión de producto puede tener varios deploys. Usar el
// src del bundle actual evita que un reintento fallido de un deploy anterior
// bloquee la recuperación del siguiente.
const BUNDLE_ACTUAL = typeof document !== 'undefined'
  ? document.querySelector('script[type="module"][src]')?.getAttribute('src') || 'bundle-desconocido'
  : 'bundle-desconocido';
export const CLAVE_REINTENTO = `chunk_reintentado_${APP_VERSION}_${BUNDLE_ACTUAL}`;

/**
 * Importa un módulo con auto-recuperación: si el chunk falla (deploy
 * intermedio, chunk viejo borrado), recarga UNA vez por sesión para traer el
 * HTML y los chunks consistentes.
 *
 * El flag NO se borra al montar la app. Antes se borraba en cada montaje, y el
 * ciclo era:
 *   montar -> borrar flag -> el chunk falla -> poner flag -> recargar
 *         -> montar -> borrar flag -> el chunk falla -> ... (recarga infinita)
 * es decir, el bucle se disparaba justamente en el caso para el que existe
 * este código: un chunk que devuelve 404. Ahora el flag dura toda la sesión
 * de la pestaña, así que hay como máximo un reintento.
 *
 * Se exporta por separado de `lazyConReintento` para poder testearlo sin
 * montar un componente.
 */
export const cargarConReintento = async (importador) => {
  try {
    return await importador();
  } catch (e) {
    try {
      if (!sessionStorage.getItem(CLAVE_REINTENTO)) {
        sessionStorage.setItem(CLAVE_REINTENTO, String(Date.now()));
        // Un deploy puede dejar al navegador con un HTML/chunk de versiones
        // distintas. Antes de recargar, retirar el SW y sus caches evita que
        // el mismo hash inexistente vuelva a entrar por la ruta offline.
        if ('serviceWorker' in navigator) {
          const registros = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registros.map((registro) => registro.unregister()));
        }
        if ('caches' in window) {
          const nombres = await caches.keys();
          await Promise.all(nombres.map((nombre) => caches.delete(nombre)));
        }
        // Fuerza una solicitud nueva del documento SPA. `reload()` puede
        // conservar una respuesta intermedia de una ruta reescrita por Vercel
        // y volver a referenciar el chunk del deploy anterior.
        // Mantener `reload()` también permite que los navegadores que
        // interceptan la navegación (y las pruebas del recovery) completen el
        // ciclo; las cabeceras no-cache del HTML fuerzan el documento nuevo.
        window.location.reload();
      } else {
        // Ya se reintento una vez en esta sesión y el chunk sigue fallando:
        // recargar otra vez entraría en bucle. Se deja propagating el error
        // para que lo muestre el ErrorBoundary.
        console.error(
          'No se pudo cargar un modulo tras reintentar la carga. Recarga la pagina manualmente.',
          e
        );
      }
    } catch {}
    throw e;
  }
};

export const lazyConReintento = (importador) => lazy(() => cargarConReintento(importador));
