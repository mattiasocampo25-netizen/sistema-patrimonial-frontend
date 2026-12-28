import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { POLL_NOTIFICACIONES_MS, REALTIME_BENS_ACTIVO, REALTIME_NOTIF_ACTIVO, POLL_NOTIF_ROWS } from '../services/supabaseFreeTier';
import { crearGuardaGeneracion } from '../utils/concurrencia';
import localforage from 'localforage';
import { BIENES_SYNC_VERSION, debeResyncTotal, fusionarBienes, ahoraISO } from '../services/syncBienes';
import { normalizeStr } from '../utils/helpers';
import { processOfflineQueue, getOfflineQueueLength } from '../services/offlineSyncService';
import { escaparFiltroPostgrest, rolDesdeCargo, rolEsPrivilegiado } from '../utils/postgrest';
import { seleccionarNotificacionesPurgables } from '../utils/anuncios';

// La regla de dependencias de hooks se desactiva en este archivo a proposito:
//
// El "motor de arranque" llama a cargarNotificaciones, sondearNotificaciones
// y fusionarNotificacion, que estan declaradas MAS ABAJO en este mismo
// archivo. Listarlas como dependencias las usaria antes de que existan
// (error de TDZ). El resto de las dependencias estan declaradas.
/* eslint-disable react-hooks/exhaustive-deps */


// Sincronización de datos: fetch inicial (total + delta), realtime,
// notificaciones y modo offline (extraído de App.jsx, Fase 6).
//
// Parámetros:
// - notify: addToast estable.
// - currentUser, dependenciaActual, isAuthenticated, isAdmin: contexto.
// - handleLogout: de useAuthSession (valida la sesión en cada fetch).
// - setBienes, setFc10List, setFc11List, setFc04List, setEstructurasDB,
//   setUsuariosList, setFuncionariosPadron, setDbError, setIsLoading,
//   setFichaBien: setters que viven en App.
export function useRealtimeSync({
  notify, currentUser, setCurrentUser, dependenciaActual, setDependenciaActual, clearAllFilters, activeTab, isAuthenticated, isAdmin, isInventoryViewer = false,
  handleLogout, sincronizacionAbortRef, setBienes, setFc10List, setFc11List, setFc04List,
  setEstructurasDB, setUsuariosList, setFuncionariosPadron,
  setDbError, setIsLoading, setFichaBien
}) {
  const [notificaciones, setNotificaciones] = useState([]);
  const [historialAnuncios, setHistorialAnuncios] = useState([]);
  const [isLoadingHistorialAnuncios, setIsLoadingHistorialAnuncios] = useState(false);
  const [ultimoSyncBienes, setUltimoSyncBienes] = useState(null);
  const [isLoadingDocumentos, setIsLoadingDocumentos] = useState(false);

  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pestanaVisible, setPestanaVisible] = useState(() => typeof document === 'undefined' || !document.hidden);

  useEffect(() => {
    const actualizarVisibilidad = () => setPestanaVisible(!document.hidden);
    document.addEventListener('visibilitychange', actualizarVisibilidad);
    return () => document.removeEventListener('visibilitychange', actualizarVisibilidad);
  }, []);

  // Guarda de concurrencia en ref para que sobreviva a los renders.
  // Invalida cargas viejas cuando el usuario cambia de dependencia o desmonta.
  const guardaGenRef = useRef(null);
  if (!guardaGenRef.current) guardaGenRef.current = crearGuardaGeneracion();
  const guardaGen = guardaGenRef.current;
  const cargaAbortRef = useRef(null);

  // Al cambiar de dependencia, la carga anterior deja de ser válida: aunque su
  // petición ya esté en camino, su resultado corresponde a otra dependencia y no
  // debe llegar a la pantalla.
  const depAnteriorRef = useRef(dependenciaActual);
  const secundariosCargadosRef = useRef({ dependencia: dependenciaActual, fc11: 0, fc04: 0 });
  // Validar el tamaño remoto de la caché es útil, pero el `count: exact` sobre
  // bens puede ser costoso. Se limita a una comprobación por dependencia cada
  // cinco minutos; los eventos Realtime y las cargas normales siguen usando la
  // caché/delta sin volver a contar toda la tabla.
  const conteoBensRef = useRef(new Map());
  useEffect(() => {
    let vigente = true;
    setUltimoSyncBienes(null);
    localforage.getItem(`bienes_meta_${dependenciaActual}`).then(meta => {
      if (vigente && meta?.actualizadoEn) setUltimoSyncBienes(meta.actualizadoEn);
    }).catch(() => {});
    return () => { vigente = false; };
  }, [dependenciaActual]);

  useEffect(() => {
    if (depAnteriorRef.current !== dependenciaActual) {
      depAnteriorRef.current = dependenciaActual;
      guardaGen.invalidar();
      secundariosCargadosRef.current = { dependencia: dependenciaActual, fc11: 0, fc04: 0 };
      setFc11List([]);
      setFc04List([]);
    }
  }, [dependenciaActual, guardaGen]);

  // Retención de notificaciones comunes: las solicitudes de baja son parte
  // del historial administrativo y se conservan para consulta y auditoría.
  const RETENCION_NOTIF_MS = 2 * 24 * 60 * 60 * 1000;
  const esAnuncioGlobal = (n) => !!n && n.accion === 'anuncio' && n.usuarioDestino === 'TODOS';

  // Fetch acotado: solo mías + broadcast + todas las solicitudes de baja, con
  // límite. Antes era `select('*')` de toda la tabla para todos.
  // Con useCallback: si no, seria una funcion nueva en cada render y los
  // effects que dependen de ella se reejecutarian sin parar.
  const queryNotificacionesAcotadas = useCallback(async (limite = 500, signal) => {
    if (signal?.aborted) return { data: null, error: null };
    const consultaDestino = (destino) => supabase.from('notificaciones')
      .select('id, data')
      .eq('data->>usuarioDestino', destino)
      .order('id', { ascending: false })
      .limit(limite);
    const consultas = [];
    if (currentUser?.username) consultas.push(consultaDestino(currentUser.username));
    consultas.push(consultaDestino('TODOS'));
    // Las solicitudes de baja no son avisos de buzón: pertenecen al historial
    // del solicitante y no llevan `usuarioDestino`. Sin esta consulta, quien
    // las crea las ve solo hasta que se sincroniza la aplicación y pierde el
    // estado/historial del trámite tras recargar. La RLS limita la lectura a
    // su dependencia o a su propia identidad.
    if (!isAdmin && currentUser?.username) {
      consultas.push(supabase.from('notificaciones').select('id, data')
        .eq('data->>solicitante', currentUser.username)
        .in('data->>tipo', ['BAJA_BIEN', 'BAJA_FUNCIONARIO'])
        .order('id', { ascending: false })
        .limit(limite));
    }
    // El historial de Anuncios es administrativo: además de los recibidos por
    // el propio administrador y los globales, debe recuperar los avisos
    // dirigidos a otros usuarios. Sin esta consulta el anuncio recién enviado
    // solo vive en el estado local y desaparece al refrescar/sincronizar.
    if (isAdmin) {
      consultas.push(supabase.from('notificaciones').select('id, data')
        .eq('data->>tipoRegistro', 'NOTIFICACION')
        .eq('data->>accion', 'anuncio')
        .order('id', { ascending: false })
        .limit(limite));
    }
    // El centro de aprobaciones conserva el historial completo de solicitudes,
    // incluidas las que están en revisión y las resueltas. Se consulta por
    // separado para evitar OR JSON compuestas incompatibles con PostgREST.
    if (isAdmin) {
      consultas.push(supabase.from('notificaciones').select('id, data')
        .in('data->>tipo', ['BAJA_BIEN', 'BAJA_FUNCIONARIO'])
        .order('id', { ascending: false })
        .limit(limite));
    }
    const respuestas = await Promise.all(consultas.map(consulta => signal ? consulta.abortSignal(signal) : consulta));
    const error = respuestas.find(respuesta => respuesta.error)?.error;
    if (error) return { data: null, error };
    const unicas = new Map();
    respuestas.flatMap(respuesta => respuesta.data || []).forEach(fila => unicas.set(fila.id, fila));
    const fecha = fila => {
      try {
        const data = typeof fila.data === 'string' ? JSON.parse(fila.data) : (fila.data || {});
        return new Date(data.fecha || data.created_at || data.resueltoFecha || 0).getTime() || 0;
      } catch { return 0; }
    };
    return { data: [...unicas.values()].sort((a, b) => fecha(b) - fecha(a)).slice(0, limite), error: null };
  }, [currentUser?.username, isAdmin]);

  // Purga de notificaciones temporales (throttle 2 días por usuario).
  // Los anuncios son comunicaciones institucionales y nunca se purgan aquí.
  const purgarNotificacionesViejas = async (filas, signal) => {
    if (signal?.aborted) return;
    try {
      const user = currentUser?.username || 'anon';
      const key = `notif_purge_ts_${user}`;
      const last = parseInt(localStorage.getItem(key) || '0', 10) || 0;
      if (Date.now() - last < RETENCION_NOTIF_MS) return;
      const corte = Date.now() - RETENCION_NOTIF_MS;
      const paraBorrar = seleccionarNotificacionesPurgables(filas, corte);
        if (paraBorrar.length === 0) {
          localStorage.setItem(key, String(Date.now()));
          return;
      }
        const ids = paraBorrar.map(n => n.id);
        const eliminados = new Set();
        let huboError = false;
        for (let i = 0; i < ids.length; i += 20) {
          if (signal?.aborted) return;
          const { data, error } = await supabase.from('notificaciones')
            .delete().in('id', ids.slice(i, i + 20)).select('id').abortSignal(signal);
          if (signal?.aborted) return;
          if (error) {
            huboError = true;
            console.warn('No se pudo purgar una notificación temporal:', error.message);
            continue;
          }
          (data || []).forEach(fila => eliminados.add(fila.id));
        }
        if (eliminados.size) setNotificaciones(prev => prev.filter(n => !eliminados.has(n.id)));
        if (!huboError) localStorage.setItem(key, String(Date.now()));
      } catch (error) {
        if (signal?.aborted) return;
        console.warn('No se pudo completar la limpieza de notificaciones temporales:', error);
      }
  };

  const fetchData = useCallback(async (isSilent = false) => {
    const sesionSignal = sincronizacionAbortRef.current.signal;
    if (!isAuthenticated || sesionSignal.aborted) return;
    cargaAbortRef.current?.abort();
    const controller = new AbortController();
    cargaAbortRef.current = controller;
    const { signal } = controller;
    const cancelar = () => controller.abort();
    sesionSignal.addEventListener('abort', cancelar, { once: true });
    // Toma turno de carga. Si el usuario cambia de dependencia mientras esta
    // corre, arranca otra que toma un turno mayor: cuando la vieja llegue, ya
    // no podrá escribir y no pisará los datos nuevos.
    const turno = guardaGen.siguiente();
    const turnoVigente = () => !signal.aborted && guardaGen.vigente(turno);
    // Se declara FUERA del try: un `const` dentro del bloque try NO es visible
    // en el `finally` (son ámbitos léxicos distintos) y `clearTimeout(timeoutId)`
    // lanzaba ReferenceError en cada carga de datos.
    let timeoutId = null;
    let vencido = false;
    try {
      if (!isSilent && guardaGen.vigente(turno)) setIsLoading(true);

      // La bandera local puede existir unos instantes mientras Supabase todavía
      // restaura la sesión persistida. No permitas que esa ventana dispare
      // consultas con el rol `anon` y termine en un 401 de RLS.
      let { data: { session } = {}, error: sessionError } = await supabase.auth.getSession();
      if (!turnoVigente()) return;
      // Si el token está por vencer, renovar antes de iniciar la paginación.
      // Así una carga delta larga no comienza con credenciales que caducan a
      // mitad de la consulta y terminan llegando a PostgREST como `anon`.
      if (!sessionError && session?.expires_at && (session.expires_at * 1000 - Date.now()) < 60_000) {
        const refreshed = await supabase.auth.refreshSession();
        if (!turnoVigente()) return;
        session = refreshed.data?.session || null;
        sessionError = refreshed.error || null;
      }
      if (sessionError || !session?.access_token) {
        if (guardaGen.vigente(turno)) {
          notify('La sesión expiró. Vuelve a iniciar sesión.', 'warning');
          handleLogout();
        }
        return;
      }

    // --- 1. VALIDACIÓN DE ROL EN SERVIDOR ---
    if (currentUser?.username) {
        const { data: dbUser, error: userError } = await supabase
          .from('usuarios')
          .select('username, cargo, dependencia')
          .eq('username', currentUser.username)
          .maybeSingle().abortSignal(signal);

        if (!turnoVigente()) return;

        if (userError || !dbUser) {
          notify("Sesión no válida o usuario inexistente.", "error");
          handleLogout();
          return;
        }

        const roleDb = rolDesdeCargo(dbUser.cargo);
        if (rolEsPrivilegiado(currentUser.role) && !rolEsPrivilegiado(dbUser.cargo)) {
          notify("Se detectó una alteración no autorizada en los permisos de sesión.", "error");
          handleLogout();
          return;
        }
        if (
          currentUser.role !== roleDb
          || currentUser.cargo !== dbUser.cargo
          || (dbUser.dependencia && currentUser.dependencia !== dbUser.dependencia)
        ) {
          const actualizado = {
            ...currentUser,
            cargo: dbUser.cargo,
            role: roleDb,
            dependencia: dbUser.dependencia || currentUser.dependencia
          };
          setCurrentUser(actualizado);
          try { localStorage.setItem('current_user', JSON.stringify(actualizado)); } catch { /* ignore */ }
        }

        // La dependencia efectiva de un usuario normal debe seguir el perfil
        // autoritativo de `usuarios`. Si un admin reasigna al funcionario
        // mientras su sesión sigue abierta, el inventario previo queda activo
        // hasta el próximo inicio de sesión y aparenta estar incompleto.
        if (!isAdmin && !isInventoryViewer && dbUser.dependencia &&
            normalizeStr(dependenciaActual) !== normalizeStr(dbUser.dependencia)) {
          // La caché está separada por dependencia, pero pudo haberse creado
          // antes de la reasignación o con una carga incompleta. Rehacer una
          // descarga completa una sola vez evita conservar un total viejo.
          try { await localforage.removeItem(`bienes_meta_${dbUser.dependencia}`); } catch {}
          if (!turnoVigente()) return;
          if (clearAllFilters) clearAllFilters();
          setDependenciaActual(dbUser.dependencia);
          // El cambio de dependencia inicia una carga nueva con su propio
          // turno; no consultes esta vez la dependencia anterior.
          return;
        }
      }
    // --- FIN DE VALIDACIÓN DE ROL ---

    // Visible también en finally para cerrar el indicador si vence la carga.
    vencido = false;
    // La carga inicial descarga TODO el inventario de la dependencia (miles de
    // filas). El margen de 8 s estaba pensado para una peticion colgada y se
    // cumplia en cada primera carga: la descarga se abortaba y el inventario
    // quedaba vacio. 45 s para la carga completa, 20 s para el delta.
    const margenMs = isSilent ? 20000 : 45000;
    timeoutId = setTimeout(() => {
      vencido = true;
      // Una consulta colgada no puede mantener el indicador de sincronización
      // indefinidamente. Se cancela el turno actual y se conserva la caché
      // local disponible; el siguiente intento podrá reanudarlo.
      if (!signal.aborted) controller.abort();
    }, margenMs);
    // "Esta carga ya no vale" (arranco otra mas nueva): ahi si no se escribe.
    // "Esta carga tardo demasiado": se avisa, pero los datos que llegaron bien
    // se usan. Antes las dos cosas eran la misma y se perdian datos ya
    // descargados.
    const _sigueVigente = () => !vencido && turnoVigente();

      const fetchPromise = (async () => {
        // --- BIENES: descarga total solo si hace falta, si no delta por updated_at ---
        const CACHE_BIENES = `bienes_cache_${dependenciaActual}`;
        const META_BIENES = `bienes_meta_${dependenciaActual}`;
        let metaBienes = null;
        let cacheBienes = null;
        const [metaLeida, cacheLeida] = await Promise.allSettled([
          localforage.getItem(META_BIENES),
          localforage.getItem(CACHE_BIENES)
        ]);
        if (!turnoVigente()) return;
        if (metaLeida.status === 'fulfilled') metaBienes = metaLeida.value;
        if (cacheLeida.status === 'fulfilled') cacheBienes = cacheLeida.value;
        // La carga ya pasó la validación de sesión. Muestra el inventario local
        // mientras llega la sincronización para evitar una pantalla vacía al
        // iniciar o al volver a una dependencia conocida.
        if (Array.isArray(cacheBienes) && cacheBienes.length > 0 && turnoVigente()) setBienes(cacheBienes);
        // Conteo ligero (sin transferir registros) para detectar cachés que
        // quedaron parciales en equipos concretos. Si el servidor informa más
        // filas que el navegador, se reconstruye la caché con la paginación.
        // El conteo remoto comienza en paralelo con las consultas de apoyo,
        // pero se conserva como validación obligatoria antes de aceptar caché.
        const requiereDescargaTotal = debeResyncTotal(metaBienes) || !Array.isArray(cacheBienes);
        const ahoraConteo = Date.now();
        const ultimoConteo = conteoBensRef.current.get(dependenciaActual) || 0;
        const puedeValidarConteo = ahoraConteo - ultimoConteo >= 5 * 60 * 1000;
        const cantidadRemotaPromise = requiereDescargaTotal || !puedeValidarConteo
          ? Promise.resolve(null)
          : supabase.rpc('total_inventario_dependencia', { p_dependencia: dependenciaActual })
            .abortSignal(signal)
            .then(({ data: count, error }) => {
              if (!turnoVigente()) return null;
              conteoBensRef.current.set(dependenciaActual, Date.now());
              return !error && Number.isInteger(count) ? count : null;
            })
            .catch(() => {
              // No bloquear la sincronización si esta comprobación falla.
              if (turnoVigente()) conteoBensRef.current.set(dependenciaActual, Date.now());
              return null;
            });

        // Inicia las consultas de actas y catálogos junto con la descarga de
        // bienes. Antes empezaban después de bajar el inventario completo, lo
        // que sumaba ambas latencias en cada arranque.
        const traerPaginas = async (crearConsulta, columnaOrden = 'id') => {
          const filas = [];
          const tamanoPagina = 1000;
          for (let desde = 0; ; desde += tamanoPagina) {
            if (!turnoVigente()) return [];
            const { data, error } = await crearConsulta()
              .order(columnaOrden, { ascending: true })
              .range(desde, desde + tamanoPagina - 1).abortSignal(signal);
            if (!turnoVigente()) return [];
            if (error) throw error;
            filas.push(...(data || []));
            if (!data || data.length < tamanoPagina) return filas;
          }
        };
        const consultasSecundariasPromise = Promise.all([
          // RLS ya limita las filas a la dependencia permitida para el usuario.
          // No agregamos un filtro textual aquí: actas históricas pueden guardar
          // Rectorado/RECTORADO u otra capitalización y el filtro del cliente no
          // debe ocultarlas antes de que Supabase aplique su política.
          traerPaginas(() => supabase.from('fc10').select('id, data')),
          traerPaginas(() => supabase.from('estructuras').select('id, data')),
          queryNotificacionesAcotadas(500, signal),
          traerPaginas(() => supabase.from('usuarios').select('username, nombre, cargo, dependencia'), 'username'),
          traerPaginas(() => supabase.from('funcionarios').select('*'))
        ]).then(value => ({ value }), error => ({ error }));

        const cantidadRemota = await cantidadRemotaPromise;
        if (!turnoVigente()) return;
        const cacheIncompleta = Array.isArray(cacheBienes) && cantidadRemota !== null
          && cacheBienes.length !== cantidadRemota;
        const descargaTotal = requiereDescargaTotal || cacheIncompleta;

        if (descargaTotal) {
        let todosLosNuevosBienes = [];
        let rangeSize = 1000;
        let from = 0;
        let to = rangeSize - 1;
        let keepFetchingBienes = true;
        let errorCargaBienes = null;

        while (keepFetchingBienes) {
          if (!turnoVigente()) return;
          let query = supabase
            .from('bens')
            .select('id, data, updated_at')
            // La dependencia se filtra en Postgres antes de paginar: un admin
            // no necesita descargar el inventario completo de toda la UNP al
            // cambiar de sección. El índice idx_bens_dependencia acelera esto.
            .eq('data->>dependencia', dependenciaActual);

          const { data: batch, error } = await query.order('id', { ascending: true }).range(from, to).abortSignal(signal);
          if (!turnoVigente()) return;

          if (error) {
            errorCargaBienes = error;
            keepFetchingBienes = false;
          } else if (!batch || batch.length === 0) {
            keepFetchingBienes = false;
          } else {
            for (const item of batch) todosLosNuevosBienes.push(item);
            if (batch.length < rangeSize) {
              keepFetchingBienes = false;
            } else {
              from += rangeSize;
              to += rangeSize;
            }
          }
        }

        if (errorCargaBienes) throw errorCargaBienes;
        const { lista: inventarioFinal, maxUpdatedAt } = fusionarBienes([], todosLosNuevosBienes, dependenciaActual);
        if (inventarioFinal.length > 0) {
          await localforage.setItem(CACHE_BIENES, inventarioFinal);
          if (!turnoVigente()) return;
          // Si ninguna fila trae sello (datos legacy), el punto de sync es "ahora":
          // desde aquí, toda edición ya sale sellada y entra en el delta.
          const fechaSync = Date.now();
          await localforage.setItem(META_BIENES, { version: BIENES_SYNC_VERSION, updated_at: maxUpdatedAt || ahoraISO(), actualizadoEn: fechaSync });
          if (!turnoVigente()) return;
          setBienes(inventarioFinal);
          setUltimoSyncBienes(fechaSync);
        } else {
          const fechaVacia = Date.now();
          await localforage.setItem(CACHE_BIENES, []);
          if (!turnoVigente()) return;
          await localforage.setItem(META_BIENES, { version: BIENES_SYNC_VERSION, updated_at: ahoraISO(), actualizadoEn: fechaVacia });
          if (!turnoVigente()) return;
          setBienes([]);
          setUltimoSyncBienes(fechaVacia);
        }
        } else {
          // Delta: solo filas tocadas desde la última sincronización (KB, no MB).
          // Pagina con orden total y estable. Muchos bienes creados en un
          // mismo lote comparten updated_at; ordenar también por id evita que
          // Postgres repita/salte filas entre páginas empatadas.
          const cambios = [];
          for (let desde = 0; ; desde += 1000) {
            if (!turnoVigente()) return;
            const pagina = await supabase.from('bens').select('id, data, updated_at')
              .eq('data->>dependencia', dependenciaActual)
              .gt('updated_at', metaBienes.updated_at)
              .order('updated_at', { ascending: true }).order('id', { ascending: true })
              .range(desde, desde + 999).abortSignal(signal);
            if (!turnoVigente()) return;
            if (pagina.error) throw pagina.error;
            cambios.push(...(pagina.data || []));
            if (!pagina.data || pagina.data.length < 1000) break;
          }
          const { lista, maxUpdatedAt } = fusionarBienes(cacheBienes, cambios, dependenciaActual);
          await localforage.setItem(CACHE_BIENES, lista);
          if (!turnoVigente()) return;
          const fechaSync = Date.now();
          await localforage.setItem(META_BIENES, { version: BIENES_SYNC_VERSION, updated_at: maxUpdatedAt || metaBienes.updated_at, actualizadoEn: fechaSync });
          if (!turnoVigente()) return;
          setBienes(lista);
          setUltimoSyncBienes(fechaSync);
        }

        // fc11 no tiene columna 'dependencia': guarda remitente y destinataria. Antes
        // se pedía la tabla COMPLETA (sin filtro) y se filtraba en el cliente,
        // lo que arrastraba los traslados de todas las dependencias — cada fila
        // incluye un snapshot completo del bien — y los mostraba la Ficha 360.
        const consultasSecundarias = await consultasSecundariasPromise;
        if (!turnoVigente()) return;
        if (consultasSecundarias.error) throw consultasSecundarias.error;
        const [resFc10, resEstructuras, resAuditoria, resUsuarios, resFuncionarios] = consultasSecundarias.value;

        const parseDirect = (resData) => {
            if (!resData) return [];
            return resData.flatMap(item => {
                if (item.data) {
                    let parsed;
                    try { parsed = typeof item.data === 'string' ? JSON.parse(item.data) : item.data; }
                    catch (error) { console.warn('Registro JSON inválido omitido:', item.id, error); return []; }
                    return { id: item.id, ...parsed };
                }
                return item;
            });
        };

        // Punto único de decisión: si meanwhile arrancó otra carga, esta ya no escribe.
        if (!turnoVigente()) return;

        // Las consultas paginadas (traerPaginas) devuelven el arreglo de filas
        // directamente; no tienen la envoltura { data, error } de Supabase.
        setFc10List(parseDirect(resFc10));
        setEstructurasDB(parseDirect(resEstructuras));

        const notifData = resAuditoria.data || [];
        setNotificaciones(parseDirect(notifData));

        setUsuariosList(resUsuarios || []);

        const funcsData = resFuncionarios || [];
        setFuncionariosPadron(parseDirect(funcsData));

        setDbError(false);
      })();

      await fetchPromise;
      if (vencido && !isSilent && turnoVigente()) setDbError(true);

    } catch (error) { 
        // El logout puede ocurrir mientras una carga ya estaba en vuelo. En
        // ese caso Supabase responde 401 al cancelar la sesión; no es una
        // falla de datos y no debe volver a mostrar el error crítico.
        if (localStorage.getItem('is_logged_in') !== 'true' || !turnoVigente()) {
          return;
        }
        console.error("Error crítico de datos:", error);
        if (!isSilent && guardaGen.vigente(turno)) setDbError(true);
        
        try {
            const cachedBienes = await localforage.getItem(`bienes_cache_${dependenciaActual}`);
            if (turnoVigente() && cachedBienes && cachedBienes.length > 0) {
                setBienes(cachedBienes);
            }
        } catch {}
    } finally {
        sesionSignal.removeEventListener('abort', cancelar);
        if (cargaAbortRef.current === controller) cargaAbortRef.current = null;
        if (timeoutId) clearTimeout(timeoutId);
        // Solo la carga vigente apaga el spinner: si una vieja termina después,
        // no debe apagar el estado de carga de la que está realmente corriendo.
        // Un timeout sigue perteneciendo a la carga vigente aunque el aborto
        // haya invalidado el turno; nunca dejes el skeleton activo para siempre.
        if (turnoVigente() || (vencido && cargaAbortRef.current === controller)) setIsLoading(false);
        controller.abort();
    }
  }, [dependenciaActual, currentUser, handleLogout, sincronizacionAbortRef, isAuthenticated, notify, setCurrentUser, setDependenciaActual, clearAllFilters, isAdmin, isInventoryViewer,
    queryNotificacionesAcotadas,
    setBienes, setFc10List, setFc11List, setFc04List, setEstructurasDB,
    setUsuariosList, setFuncionariosPadron, setIsLoading, setDbError,
    guardaGen]);

  // FC-11 y FC-04 se consultan al entrar a su sección. Cada página usa el
  // límite de PostgREST y la descarga se repite tras cinco minutos.
  const solicitudDocumentoRef = useRef(0);
  useEffect(() => {
    const modulo = activeTab === 'fc11' ? 'fc11' : activeTab === 'fc04' ? 'fc04' : null;
    if (!isAuthenticated || !pestanaVisible || !modulo) return undefined;
    const marca = secundariosCargadosRef.current;
    if (marca.dependencia !== dependenciaActual) {
      secundariosCargadosRef.current = { dependencia: dependenciaActual, fc11: 0, fc04: 0 };
    }
    const ahora = Date.now();
    if (ahora - (secundariosCargadosRef.current[modulo] || 0) < 5 * 60 * 1000) return undefined;

    let vigente = true;
    const solicitud = ++solicitudDocumentoRef.current;
    const paginar = async () => {
      const filas = [];
      const escDep = escaparFiltroPostgrest(dependenciaActual);
      for (let desde = 0; ; desde += 1000) {
        const query = modulo === 'fc11'
          ? supabase.from('fc11').select('id, data')
            .or(`data->>dependenciaRemitente.eq.${escDep},data->>dependenciaDestinataria.eq.${escDep}`)
          : supabase.from('fc04').select('id, data').eq('data->>dependencia', dependenciaActual);
        const { data, error } = await query.order('id', { ascending: true }).range(desde, desde + 999);
        if (error) throw error;
        filas.push(...(data || []));
        if (!data || data.length < 1000) return filas;
      }
    };

    setIsLoadingDocumentos(true);
    paginar().then(filas => {
      if (!vigente || solicitudDocumentoRef.current !== solicitud) return;
        const registros = filas.flatMap(item => {
        if (!item.data) return item;
          let datos;
          try { datos = typeof item.data === 'string' ? JSON.parse(item.data) : item.data; }
          catch (error) { console.warn(`Registro ${modulo} inválido omitido:`, item.id, error); return []; }
        return { id: item.id, ...datos };
      });
      if (modulo === 'fc11') setFc11List(registros);
      else setFc04List(registros);
      secundariosCargadosRef.current[modulo] = Date.now();
    }).catch(error => {
      if (vigente) notify(`No se pudo cargar ${modulo.toUpperCase()}. Vuelve a intentarlo al entrar de nuevo.`, 'error');
      console.error(`Error al cargar ${modulo}:`, error);
    }).finally(() => {
      if (vigente && solicitudDocumentoRef.current === solicitud) setIsLoadingDocumentos(false);
    });

    return () => {
      vigente = false;
      if (solicitudDocumentoRef.current === solicitud) setIsLoadingDocumentos(false);
    };
  }, [activeTab, dependenciaActual, isAuthenticated, pestanaVisible, notify, setFc11List, setFc04List]);

  // --- MOTOR DE ARRANQUE DE DATOS ---
  useEffect(() => { 
      if (isAuthenticated && pestanaVisible) {
          const sesionSignal = sincronizacionAbortRef.current.signal;
          if (sesionSignal.aborted) return undefined;
          const controller = new AbortController();
          const { signal } = controller;
          const cancelar = () => {
              controller.abort();
              cargaAbortRef.current?.abort();
              guardaGen.invalidar();
          };
          sesionSignal.addEventListener('abort', cancelar, { once: true });
          // Al volver a la pestaña se reconcilia el delta antes de retomar
          // canales y sondeos; mientras está oculta no consume conexiones ni mensajes.
          fetchData(false); 
  // `cargarNotificaciones`, `sondearNotificaciones` y `fusionarNotificacion`
  // se decluan DESPUES de este efecto: listarlas aqui las usaria antes de
  // que existan (error de TDZ).
          cargarNotificaciones(signal).catch(error => {
              if (!signal.aborted) console.error('No se pudieron cargar las notificaciones:', error);
          });
          const notifInterval = setInterval(() => { if (!document.hidden && !signal.aborted) sondearNotificaciones(signal); }, POLL_NOTIFICACIONES_MS);
          // Realtime de notificaciones desactivado en favor del sondeo: en el plan
          // free cada conexión y cada mensaje cuentan, y el sondeo cada 60 s
          const notifChannel = REALTIME_NOTIF_ACTIVO
            ? supabase.channel("notif-realtime").on("postgres_changes", { event: "*", schema: "public", table: "notificaciones", select: ['id', 'data', 'updated_at'] }, (payload) => { if (!signal.aborted) fusionarNotificacion(payload); }).subscribe()
            : null;
          // Tiempo real en bienes: lo que cambia en un equipo (ej: foto desde el celular)
          // se refleja solo en los demás, sin refrescar. Este canal sí se mantiene:
          // es el que hace útil la app en campo, y el delta cubre el resto del tráfico.
          const bensChannel = REALTIME_BENS_ACTIVO ? supabase.channel("bens-realtime").on("postgres_changes", { event: "*", schema: "public", table: "bens", select: ['id', 'data', 'updated_at'] }, (payload) => {
              if (signal.aborted) return;
              try {
                  if (payload.eventType === 'DELETE') {
                      if (payload.old?.id) {
                        setBienes(prev => prev.filter(b => b.id !== payload.old.id));
                        // La caché también debe olvidar el borrado o el próximo delta lo resucita.
                        localforage.getItem(`bienes_cache_${dependenciaActual}`).then(cache => {
                          if (!signal.aborted && Array.isArray(cache)) localforage.setItem(`bienes_cache_${dependenciaActual}`, cache.filter(b => b.id !== payload.old.id));
                        }).catch(() => {});
                      }
                      return;
                  }
                  const row = payload.new;
                  if (!row) return;
                  const d = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {});
                  // El canal trae cambios de TODAS las dependencias: lo ajeno no se mezcla.
                  // Comparación tolerante (tildes/mayúsculas) como el resto.
                  if (normalizeStr(d.dependencia || '') !== normalizeStr(dependenciaActual)) {
                      setBienes(prev => prev.filter(b => b.id !== row.id));
                      localforage.getItem(`bienes_cache_${dependenciaActual}`).then(cache => {
                        if (!signal.aborted && Array.isArray(cache)) localforage.setItem(`bienes_cache_${dependenciaActual}`, cache.filter(b => b.id !== row.id));
                      }).catch(() => {});
                      return;
                  }
                  const bien = { id: row.id, ...d };
                  setBienes(prev => {
                      const i = prev.findIndex(b => b.id === bien.id);
                      if (i === -1) return [...prev, bien];
                      const copia = [...prev];
                      copia[i] = bien;
                      return copia;
                  });
                  setFichaBien(prev => (prev && prev.id === bien.id ? bien : prev));
                  localforage.getItem(`bienes_cache_${dependenciaActual}`).then(async cache => {
                    if (signal.aborted || !Array.isArray(cache)) return;
                    const { lista, maxUpdatedAt } = fusionarBienes(cache, [row], dependenciaActual);
                    const actualizadoEn = Date.now();
                    await localforage.setItem(`bienes_cache_${dependenciaActual}`, lista);
                    if (signal.aborted) return;
                    await localforage.setItem(`bienes_meta_${dependenciaActual}`, {
                      version: BIENES_SYNC_VERSION,
                      updated_at: maxUpdatedAt || row.updated_at,
                      actualizadoEn
                    });
                    if (!signal.aborted) setUltimoSyncBienes(actualizadoEn);
                  }).catch(() => {});
              } catch {}
          }).subscribe() : null;
          return () => {
              cancelar();
              sesionSignal.removeEventListener('abort', cancelar);
              setIsLoading(false);
              clearInterval(notifInterval);
              // removeChannel(null) es seguro, pero se evita la llamada suelta.
              if (notifChannel) supabase.removeChannel(notifChannel);
              if (bensChannel) supabase.removeChannel(bensChannel);
              // Al cerrar sesión (el efecto se desmonta) se invalidan las cargas
              // en vuelo: si resolvieran después escribirían datos sobre un
              // componente que ya no tiene sesión.
          };
      }
  }, [isAuthenticated, pestanaVisible, fetchData, dependenciaActual, isAdmin,
    setBienes, setFichaBien, setIsLoading, sincronizacionAbortRef, guardaGen]);

  const markAsRead = async (notif) => {
      const user = currentUser?.username;
      if (esAnuncioGlobal(notif)) {
          const leidos = Array.isArray(notif.leidos) ? notif.leidos : [];
          if (!user) return false;
          if (leidos.some(nombre => normalizeStr(nombre) === normalizeStr(user))) return true;
          try {
              const { error } = await supabase.rpc('marcar_anuncio_leido', { p_id: String(notif.id) });
              if (error) throw error;
              const updated = { ...notif, leidos: [...leidos, user], leido: true };
              setNotificaciones(prev => prev.map(n => n.id === notif.id ? updated : n));
              return true;
          } catch (error) {
              console.error('No se pudo registrar la lectura del anuncio:', error);
              return false;
          }
      }
      if (notif.leido) return true;
      const updated = {...notif, leido: true};
      try {
          const { error } = await supabase.from('notificaciones').update({ data: updated }).eq('id', notif.id);
          if (error) throw error;
          setNotificaciones(prev => prev.map(n => n.id === notif.id ? updated : n));
          return true;
      } catch (error) {
          console.error('No se pudo marcar la notificación como leída:', error);
          return false;
      }
  };

  const markAllAsRead = async () => {
      const user = currentUser?.username;
      const pendientes = misNotificaciones.filter(n => !n.leido);
      if (pendientes.length === 0) return;
      const resultados = await Promise.allSettled(pendientes.map(async n => {
          const base = notificaciones.find(x => x.id === n.id) || n;
          if (esAnuncioGlobal(base)) {
              const { error } = await supabase.rpc('marcar_anuncio_leido', { p_id: String(base.id) });
              if (error) throw error;
              return { ...base, leidos: [...(Array.isArray(base.leidos) ? base.leidos : []).filter(x => normalizeStr(x) !== normalizeStr(user)), user].filter(Boolean), leido: true };
          }
          const actualizado = { ...base, leido: true };
          const { error } = await supabase.from('notificaciones').update({ data: actualizado }).eq('id', base.id);
          if (error) throw error;
          return actualizado;
      }));
      const actualizados = new Map();
      resultados.forEach((resultado, index) => {
          if (resultado.status === 'fulfilled') actualizados.set(pendientes[index].id, resultado.value);
          else console.error('No se pudo actualizar una notificación:', resultado.reason);
      });
      if (actualizados.size) setNotificaciones(prev => prev.map(n => actualizados.get(n.id) || n));
  };

  const misNotificaciones = useMemo(() => { 
    // Broadcast (TODOS) + directas. En el broadcast el leído es por
    // usuario (array `leidos`); se mapea a `leido` efectivo para la UI.
    const directas = notificaciones
      .filter(n => n.tipoRegistro === 'NOTIFICACION' && !String(n.id || '').startsWith('release-') && (n.usuarioDestino === currentUser?.username || n.usuarioDestino === 'TODOS'))
      .map(n => (esAnuncioGlobal(n) ? { ...n, leido: (n.leidos || []).includes(currentUser?.username) } : n));

    if (isAdmin) {
      const solicitudesComoNotif = notificaciones
        .filter(n => (n.tipo === 'BAJA_BIEN' || n.tipo === 'BAJA_FUNCIONARIO') && n.estado === 'PENDIENTE')
        .map(n => ({
          id: n.id,
          tipoRegistro: 'NOTIFICACION',
          esSolicitud: true,
          accion: 'solicitud',
          titulo: n.tipo === 'BAJA_FUNCIONARIO'
            ? `Solicitud de padrón: ${n.nombre || 'S/N'}`
            : `Solicitud de Baja: #${n.rotulo || 'S/R'}`,
          mensaje: n.tipo === 'BAJA_FUNCIONARIO'
            ? `${n.solicitante || 'Un funcionario'} solicita eliminar a "${n.nombre || ''}" del padrón. Motivo: ${n.motivo || 'No especificado'}.`
            : `${n.solicitante || 'Un funcionario'} solicita la baja de "${n.descripcion || 'Bien'}". Motivo: ${n.motivo || 'No especificado'}.`,
          fecha: n.created_at || new Date().toISOString(),
          leido: false,
          notifOrigen: n
        }));

      return [...solicitudesComoNotif, ...directas].sort((a,b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());
    }

    return directas.sort((a,b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()); 
  }, [notificaciones, currentUser, isAdmin]);

  const unreadCount = misNotificaciones.filter(n => !n.leido).length;

  const parseNotifRow = (item) => {
      const d = item.data ? (typeof item.data === 'string' ? JSON.parse(item.data) : item.data) : item;
      return { id: item.id, ...d };
  };

  // El historial íntegro se carga solo al abrir Anuncios, no en cada sondeo de
  // notificaciones. La paginación por id es estable aunque cambie el estado leído.
  useEffect(() => {
    if (!isAuthenticated || !isAdmin || activeTab !== 'anuncios') return undefined;
    let vigente = true;
    setIsLoadingHistorialAnuncios(true);
    const cargarHistorial = async () => {
      try {
        const filas = [];
        const tamano = 500;
        let cursor = null;
        while (true) {
          let consulta = supabase.from('notificaciones').select('id, data')
            .eq('data->>tipoRegistro', 'NOTIFICACION')
            .eq('data->>accion', 'anuncio')
            .order('id', { ascending: false })
            .limit(tamano);
          if (cursor) consulta = consulta.lt('id', cursor);
          const { data, error } = await consulta;
          if (error) throw error;
          filas.push(...(data || []));
          if (!data || data.length < tamano) break;
          cursor = data[data.length - 1].id;
        }
        if (vigente) setHistorialAnuncios(filas.map(parseNotifRow));
      } catch (error) {
        if (vigente) notify('No se pudo cargar el historial completo de anuncios.', 'error');
        console.error('No se pudo cargar el historial de anuncios:', error);
      } finally {
        if (vigente) setIsLoadingHistorialAnuncios(false);
      }
    };
    cargarHistorial();
    return () => { vigente = false; };
  }, [activeTab, isAuthenticated, isAdmin, notify]);

  const cargarNotificaciones = async (signal = sincronizacionAbortRef.current.signal) => {
      if (signal.aborted) return false;
      const { data, error } = await queryNotificacionesAcotadas(500, signal);
      if (signal.aborted) return false;
      if (error) {
          console.error('No se pudieron cargar las notificaciones y solicitudes:', error);
          notify('No se pudieron cargar las solicitudes. Comprueba la conexión y vuelve a intentarlo.', 'error');
          return false;
      }
      const filas = (data || []).map(parseNotifRow);
      setNotificaciones(filas);
      purgarNotificacionesViejas(filas, signal);
      return true;
  };

  // Sondeo liviano: solo lo que todavía no se vio, fusionado sin recargar todo.
  //
  // El plan free da 2 M de filas leidas al mes. A 100 filas cada 60 s eran
  // ~1,44 M por cliente de 8 h/dia: con dos o tres equipos el SOLO sondeo ya
  // reventaba la cuota. Ahora son 25 filas cada 3 minutos, se saltea con la
  // pestaña oculta y se detiene si el documento no está visible.
  const sondearNotificaciones = async (signal) => {
      try {
          if (signal.aborted) return;
          if (typeof document !== 'undefined' && document.hidden) return;
          const { data, error } = await queryNotificacionesAcotadas(POLL_NOTIF_ROWS, signal);
          if (signal.aborted || error || !data) return;
          const frescas = data.map(parseNotifRow);
          setNotificaciones(prev => {
              const mapa = new Map(prev.map(n => [n.id, n]));
              // Fusiona por id, pero el estado local gana: el marcado de "leído"
              // es optimista y una respuesta vieja del servidor lo pisaba,
              // haciendo reaparecer el aviso con el contador arriba.
              const vistaPrevia = new Set(prev.filter(n => n.leido).map(n => n.id));
              frescas.forEach(n => mapa.set(n.id, vistaPrevia.has(n.id) ? { ...n, leido: true } : n));
              return [...mapa.values()];
          });
      } catch {}
  };

  const fusionarNotificacion = (payload) => {
      try {
          if (payload.eventType === 'DELETE') {
              if (payload.old?.id) setNotificaciones(prev => prev.filter(n => n.id !== payload.old.id));
              return;
          }
          const row = payload.new;
          if (!row) return;
          const parsed = parseNotifRow(row);
          // El canal trae cambios de todos: lo ajeno no se mezcla.
          const u = currentUser?.username;
          const esMia = parsed.tipoRegistro === 'NOTIFICACION' && (parsed.usuarioDestino === u || parsed.usuarioDestino === 'TODOS');
          const esSolicitud = (parsed.tipo === 'BAJA_BIEN' || parsed.tipo === 'BAJA_FUNCIONARIO') && parsed.estado === 'PENDIENTE';
          if (!esMia && !esSolicitud) return;
          setNotificaciones(prev => {
              const i = prev.findIndex(n => n.id === parsed.id);
              if (i === -1) return [parsed, ...prev];
              const copia = [...prev];
              copia[i] = parsed;
              return copia;
          });
      } catch {}
  };

  // xÓ Escuchador de estado de red (Offline / Online)
  const [colaOffline, setColaOffline] = useState(0);
  const [conflictosOffline, setConflictosOffline] = useState([]);
  const [estaSincronizandoOffline, setEstaSincronizandoOffline] = useState(false);
  const sincronizacionColaRef = useRef(false);
  const reintentarSincronizacion = useCallback(async () => {
    if (sincronizacionColaRef.current) return { ocupado: true, pendientes: await getOfflineQueueLength() };
    sincronizacionColaRef.current = true;
    setEstaSincronizandoOffline(true);
    try {
      const resumen = await processOfflineQueue((resultado) => {
        setColaOffline(resultado.pendientes);
        setConflictosOffline(resultado.conflictosDetalle || []);
        if (resultado.exitosas > 0) {
          notify(`Se sincronizaron ${resultado.exitosas} cambios guardados en este dispositivo.`, 'success');
          fetchData(true);
        } else if (resultado.requiereAtencion) {
          notify(`${resultado.desconocidas} cambio(s) guardados localmente tienen un formato que esta versión no puede sincronizar. Se conservaron en el dispositivo; contacta al administrador.`, 'error');
        } else if (resultado.pendientes > 0) {
          notify(`${resultado.pendientes} cambio(s) siguen pendientes. Se conservaron en este dispositivo y habrá nuevos intentos.`, 'warning');
        }
      }, { force: true });
      setColaOffline(resumen?.pendientes ?? await getOfflineQueueLength());
      return resumen;
    } finally {
      sincronizacionColaRef.current = false;
      setEstaSincronizandoOffline(false);
    }
  }, [fetchData, notify]);
  const refrescarColaOffline = async () => {
    try { setColaOffline(await getOfflineQueueLength()); } catch {}
  };
  useEffect(() => {
    let vigente = true;
    const sincronizarColaPendiente = async (avisarFallos = false, force = false) => {
      if (sincronizacionColaRef.current) return;
      sincronizacionColaRef.current = true;
      setEstaSincronizandoOffline(true);
      try {
      await processOfflineQueue((resumen) => {
        if (!vigente) return;
        setColaOffline(resumen.pendientes);
        setConflictosOffline(resumen.conflictosDetalle || []);
        if (resumen.exitosas > 0) {
          notify(`Se sincronizaron ${resumen.exitosas} cambios guardados en este dispositivo.`, 'success');
          fetchData(true);
        } else if (avisarFallos && resumen.requiereAtencion) {
          notify(`${resumen.desconocidas} cambio(s) guardados localmente tienen un formato que esta versión no puede sincronizar. Se conservaron en el dispositivo; contacta al administrador.`, 'error');
        } else if (avisarFallos && resumen.pendientes > 0) {
          notify(`Internet volvió, pero ${resumen.pendientes} cambio(s) siguen pendientes. La app volverá a intentar automáticamente.`, 'warning');
        }
      }, { force });
      } finally {
        sincronizacionColaRef.current = false;
        if (vigente) setEstaSincronizandoOffline(false);
      }
    };
    const handleOnline = async () => {
      setIsOnline(true);
      // Al volver la conexión se intenta de inmediato; los siguientes intentos
      // usan espera creciente para no insistir contra Supabase si sigue caído.
      const pendientes = await getOfflineQueueLength();
      if (pendientes > 0) sincronizarColaPendiente(true, true);
      else {
        setColaOffline(0);
        setEstaSincronizandoOffline(false);
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      notify("Conexión perdida. Se activó el modo de almacenamiento local.", "warning");
    };

    // Escuchar eventos nativos del navegador
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Intentar sincronizar por si había algo pendiente al cargar la app
    if (navigator.onLine) {
      handleOnline();
    }
    refrescarColaOffline();
    const tCola = setInterval(async () => {
      const pendientes = await getOfflineQueueLength();
      if (!vigente) return;
      setColaOffline(pendientes);
      if (navigator.onLine && pendientes > 0) sincronizarColaPendiente(false, false);
    }, 15000);

    return () => {
      vigente = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(tCola);
    };
  }, [fetchData, notify]);

  // NOTA: este hook ya carga los datos en el efecto de arranque de arriba
  // (mismas dependencias: isAuthenticated, fetchData, dependenciaActual,
  // isAdmin). Antes había un segundo efecto igual acá que ejecutaba la misma
  // descarga otra vez en cada login y en cada cambio de dependencia: el doble
  // de peticiones, el doble de filas leídas del plan free y dos escrituras
  // competing sobre la misma caché de IndexedDB.

  return {
    isOnline, colaOffline, conflictosOffline, estaSincronizandoOffline, reintentarSincronizacion, notificaciones, setNotificaciones,
    historialAnuncios, setHistorialAnuncios, isLoadingHistorialAnuncios, ultimoSyncBienes, isLoadingDocumentos,
    fetchData, cargarNotificaciones, sondearNotificaciones, fusionarNotificacion,
    markAsRead, markAllAsRead, misNotificaciones, unreadCount
  };
}
