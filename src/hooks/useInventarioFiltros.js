import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { normalizeStr, parseDateInfo, matchBienSearch, toInputDateFormat } from '../utils/helpers';
import { componentesDe, coincideBienOPieza } from '../utils/componentesInventario';
import { ESTADOS_FC10, estadoInicialFC10 } from '../utils/fc10Firmas';
import { aplicarSeleccionRango, construirLinkInventario, idsEntre } from '../utils/inventarioInteracciones';
import { esBienLibreParaAsignar, esCampoSinAsignar } from '../utils/asignacionBien';
import useScopedPreference from './useScopedPreference';

// Claves del query string para los filtros compartibles por URL.
// A scope de modulo: es una constante pura. Dentro del hook seria un objeto
// nuevo en cada render y los effects que dependen de ella se reejecutarian
// sin parar.
const URL_KEYS = {
  q: 'searchTerm', func: 'filtroFuncionario', ubi: 'filtroUbicacion',
  anio: 'filtroAnio', mes: 'filtroMes', sub: 'filtroSubcuenta',
  a1: 'filtroAnalitico1', a2: 'filtroAnalitico2',
  qr: 'filtroQR', fc10: 'filtroFC10', est: 'filtroEstado', pend: 'filtroPendiente'
};
const normalizarTamPagina = value => [10, 20, 50].includes(Number(value)) ? Number(value) : 10;
const normalizarVistaInventario = value => ['tabla', 'tarjetas', 'kanban', 'galeria'].includes(value) ? value : 'galeria';
// Acepta fechas ISO, ISO con hora y fechas locales dd/mm/aaaa o dd-mm-aaaa.
// Algunos registros históricos vienen con una hora añadida o como texto.
const obtenerAnioAdquisicion = valor => {
  if (valor == null || valor === '') return '';
  const texto = String(valor).trim();
  // Si por una exportación o una carga antigua la fecha quedó concatenada al
  // rótulo, tomar el último patrón de fecha evita confundirlo con códigos como
  // 2803-01-05-4818 y recupera la fecha final 2026-11-30.
  const fechasIso = [...texto.matchAll(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/g)];
  const anioIso = fechasIso.at(-1)?.[1] || texto.match(/^(\d{4})(?:[-/.]|$)/)?.[1];
  if (anioIso) return anioIso;
  const fechasLocales = [...texto.matchAll(/\d{1,2}[-/.]\d{1,2}[-/.](\d{4})/g)];
  const anioLocal = fechasLocales.at(-1)?.[1] || texto.match(/^\d{1,2}[-/.]\d{1,2}[-/.](\d{4})(?:\D|$)/)?.[1];
  if (anioLocal) return anioLocal;
  return parseDateInfo(texto).year || (/^\d{4}$/.test(texto) ? texto : '');
};

// Filtros, búsqueda, paginación y derivados del inventario (extraído de
// App.jsx, Fase 3 del split). La UI sigue usando los mismos nombres vía
// desestructuración, así que el JSX no cambia.
//
// Parámetros:
// - bienes, dependenciaActual, fc10List: datos crudos.
// - username: para la clave de vistas guardadas en localStorage.
// - notify: addToast (estable) para avisar al guardar vistas.
export const ITEMS_POR_PAGINA = 10;

export function useInventarioFiltros({ bienes, dependenciaActual, fc10List, username, notify }) {
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchTerm(searchTerm), 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const [filtroFuncionario, setFiltroFuncionario] = useState('');
  const [filtroUbicacion, setFiltroUbicacion] = useState('');
  const [filtroAnio, setFiltroAnio] = useState('');
  const [filtroMes, setFiltroMes] = useState('');
  const [filtroSubcuenta, setFiltroSubcuenta] = useState('');
  const [filtroAnalitico1, setFiltroAnalitico1] = useState('');
  const [filtroAnalitico2, setFiltroAnalitico2] = useState('');
  const [filtroQR, setFiltroQR] = useState('ALL');
  const [filtroFC10, setFiltroFC10] = useState('ALL');
  const [filtroEstado, setFiltroEstado] = useState('ALL');
  // Bandeja de pendientes: '' | sinQR | sinFC10 | sinUbicacion | sinFuncionario | libresParaAsignar | observados | vidaVencida
  const [filtroPendiente, setFiltroPendiente] = useState('');

  const [currentPage, setCurrentPage] = useState(1);

  // El inventario abre ordenado por rótulo ascendente; el usuario puede cambiar
  // a fecha/año o invertir el orden desde los controles existentes.
  // campo: 'rotulo' | 'valor' | 'fecha'. dir: 'asc' | 'desc'.
  const [orden, setOrden] = useState({ campo: 'rotulo', dir: 'asc' });
  // Tamaño de página configurable (10/20/50) + selección múltiple + vista.
  // Tamaño y modo de vista por persona: útil en equipos compartidos por turnos.
  const [itemsPorPagina, setItemsPorPagina] = useScopedPreference('inv_page_size', username || 'anon', 10, normalizarTamPagina);
  const [seleccionados, setSeleccionados] = useState([]);
  const anclaSeleccionRef = useRef(null);
  const [vistaInv, setVistaInv] = useScopedPreference('inv_vista', username || 'anon', 'galeria', normalizarVistaInventario);
  const claveVista = `inv_vista:${encodeURIComponent(String(username || 'anon').trim().toLocaleLowerCase('es'))}`;
  // Primera visita: tabla en pantallas amplias, tarjetas en móvil. Si la
  // persona ya eligió una vista, su preferencia explícita siempre prevalece.
  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 767px)');
    if (!media) return undefined;
    const aplicarPredeterminada = () => {
      try {
        if (localStorage.getItem(claveVista) !== null) return;
        setVistaInv(media.matches ? 'tarjetas' : 'tabla');
      } catch { /* Preferencia visual local opcional. */ }
    };
    aplicarPredeterminada();
    media.addEventListener?.('change', aplicarPredeterminada);
    return () => media.removeEventListener?.('change', aplicarPredeterminada);
  }, [claveVista, setVistaInv]);
  const cambiarPaginaTam = useCallback((n) => {
    setItemsPorPagina(n);
    setCurrentPage(1);
  }, [setItemsPorPagina]);
  const cambiarVistaInv = useCallback((v) => {
    setVistaInv(v);
  }, [setVistaInv]);
  const toggleSeleccion = useCallback((id, opciones = {}) => {
    const { shiftKey = false, visibles = [], seleccionado } = opciones;
    if (shiftKey && anclaSeleccionRef.current && visibles.includes(anclaSeleccionRef.current)) {
      const rango = idsEntre(visibles, anclaSeleccionRef.current, id);
      setSeleccionados(prev => aplicarSeleccionRango(prev, rango, Boolean(seleccionado)));
      return;
    }
    setSeleccionados(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    anclaSeleccionRef.current = id;
  }, []);
  const quitarDeSeleccion = useCallback(ids => {
    const quitar = new Set(ids);
    setSeleccionados(prev => prev.filter(id => !quitar.has(id)));
  }, []);
  const limpiarSeleccion = useCallback(() => { anclaSeleccionRef.current = null; setSeleccionados([]); }, []);
  // La selección pertenece al usuario, no al filtro/página visible: se conserva
  // al buscar o paginar para poder construir un FC-03 con bienes de varias
  // páginas. Sí se limpia al cambiar de dependencia para evitar mezclar áreas.
useEffect(() => {
    setSeleccionados([]);
    anclaSeleccionRef.current = null;
  }, [dependenciaActual]);
  const alternarOrden = useCallback((campo) => {
    setOrden(prev => {
      if (!prev || prev.campo !== campo) return { campo, dir: campo === 'valor' ? 'desc' : 'asc' };
      if (prev.dir === 'asc') return { campo, dir: 'desc' };
      return null;
    });
    setCurrentPage(1);
  }, []);

  const clearAllFilters = useCallback(() => {
    setFiltroFuncionario(''); setFiltroUbicacion(''); setFiltroAnio('');
    setFiltroMes(''); setFiltroSubcuenta(''); setFiltroAnalitico1('');
    setFiltroAnalitico2(''); setFiltroQR('ALL'); setFiltroFC10('ALL');
    setFiltroEstado('ALL'); setFiltroPendiente(''); setSearchInput(''); setSearchTerm(''); setOrden({ campo: 'rotulo', dir: 'asc' }); setCurrentPage(1);
  }, []);

  const hasFilters = Boolean(
    searchTerm || filtroFuncionario || filtroUbicacion || filtroAnio ||
    filtroMes || filtroSubcuenta || filtroAnalitico1 || filtroAnalitico2 ||
    filtroQR !== 'ALL' || filtroFC10 !== 'ALL' || filtroEstado !== 'ALL' || filtroPendiente
  );

  // ==========================================================================
  // FILTROS COMPARTIBLES POR URL (?q=&estado=&dep=...)
  // --------------------------------------------------------------------------
  // Al aplicar filtros se escriben en el query string; al montar (o al
  // cambiar la dependencia) se leen. Así un link abre exactamente la vista
  // que compartiste. Se usa replaceState para no llenar el historial del
  // navegador con cada pulsación del usuario.
  // ==========================================================================
  // Setters y valores actuales, resueltos por reflection sobre el scope del hook
  // para no duplicar la lista de estados a mano (menos sitios que se desincronicen).
  // Con useMemo: los setters de useState son estables, asi que el objeto
  // tambien lo es y depender de el no reejecuta los effects.
  const SETTERS = useMemo(() => ({
    searchTerm: setSearchTerm, filtroFuncionario: setFiltroFuncionario,
    filtroUbicacion: setFiltroUbicacion, filtroAnio: setFiltroAnio, filtroMes: setFiltroMes,
    filtroSubcuenta: setFiltroSubcuenta, filtroAnalitico1: setFiltroAnalitico1,
    filtroAnalitico2: setFiltroAnalitico2, filtroQR: setFiltroQR,
    filtroFC10: setFiltroFC10, filtroEstado: setFiltroEstado, filtroPendiente: setFiltroPendiente
  }), [setSearchTerm, setFiltroFuncionario, setFiltroUbicacion, setFiltroAnio, setFiltroMes,
    setFiltroSubcuenta, setFiltroAnalitico1, setFiltroAnalitico2, setFiltroQR,
    setFiltroFC10, setFiltroEstado, setFiltroPendiente]);
  const VALORES = useMemo(() => ({
    searchTerm: debouncedSearchTerm, filtroFuncionario, filtroUbicacion,
    filtroAnio, filtroMes, filtroSubcuenta, filtroAnalitico1, filtroAnalitico2,
    filtroQR, filtroFC10, filtroEstado, filtroPendiente
  }), [debouncedSearchTerm, filtroFuncionario, filtroUbicacion, filtroAnio, filtroMes,
    filtroSubcuenta, filtroAnalitico1, filtroAnalitico2, filtroQR, filtroFC10,
    filtroEstado, filtroPendiente]);
  const leerUrl = useCallback(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      const salida = {};
      for (const [clave, estado] of Object.entries(URL_KEYS)) {
        const v = p.get(clave);
        if (v !== null && v !== '') salida[estado] = v;
      }
      return salida;
    } catch { return {}; }
  }, []);

  const refUrlAplicada = useRef(false);
  const refSeleccionCompartidaAplicada = useRef(false);
  useEffect(() => {
    if (refUrlAplicada.current) return;
    const desdeUrl = leerUrl();
    if (Object.keys(desdeUrl).length === 0) return;
    refUrlAplicada.current = true;
    for (const [estado, valor] of Object.entries(desdeUrl)) {
      SETTERS[estado]?.(valor);
    }
    if (desdeUrl.searchTerm) setSearchInput(desdeUrl.searchTerm);
  }, [dependenciaActual, username, leerUrl, SETTERS]);

  // Espejar los filtros actuales hacia la URL. Se usa debouncedSearchTerm
  // (igual que el filtrado real) para no escribir 250 ms tarde el valor viejo.
  useEffect(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      for (const [clave, estado] of Object.entries(URL_KEYS)) {
        const valor = VALORES[estado];
        if (valor === '' || valor === null || valor === undefined || valor === 'ALL') p.delete(clave);
        else p.set(clave, String(valor));
      }
      const qs = p.toString();
      const nueva = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
  // `URL_KEYS` y `VALORES` son objetos: si cambian en cada render, el
  // effect se reejecutaria sin parar. Se resuelven con useMemo.
      window.history.replaceState(null, '', nueva);
    } catch { /* el navegador puede bloquear replaceState; no es crítico */ }
  }, [
    debouncedSearchTerm, filtroFuncionario, filtroUbicacion, filtroAnio, filtroMes,
    filtroSubcuenta, filtroAnalitico1, filtroAnalitico2,
    filtroQR, filtroFC10, filtroEstado, filtroPendiente,
    // VALORES agrupa los mismos valores de arriba (es un useMemo): se declara
    // porque el cuerpo del effect la usa.
    VALORES
  ]);

  // Restablece los bienes incluidos en el enlace una vez cargado el inventario
  // y aplicados los filtros de URL.
  useEffect(() => {
    if (refSeleccionCompartidaAplicada.current) return;
    let params;
    try { params = new URLSearchParams(window.location.search); } catch { return; }
    // Los filtros de inventario se reflejan en la URL. No dejes que un filtro
    // antiguo oculto por la interfaz sobreviva a una importación masiva y haga
    // parecer que los bienes no existen.
    const hayFiltrosURL = Object.keys(leerUrl()).length > 0;
    if (!hayFiltrosURL && hasFilters) clearAllFilters();
    const idsCompartidos = (params.get('sel') || '').split(',').filter(Boolean);
    if (!idsCompartidos.length) {
      refSeleccionCompartidaAplicada.current = true;
      return;
    }
    const filtrosCompartidos = leerUrl();
    if (Object.keys(filtrosCompartidos).length > 0) {
      if (!refUrlAplicada.current) return;
      const faltaAplicarFiltro = Object.entries(filtrosCompartidos)
        .some(([estado, valor]) => String(VALORES[estado] ?? '') !== String(valor));
      if (faltaAplicarFiltro) return;
    }
    if (!Array.isArray(bienes) || bienes.length === 0) return;
    const disponibles = new Set(bienes
      .filter(b => !dependenciaActual || normalizeStr(b.dependencia) === normalizeStr(dependenciaActual))
      .map(b => String(b.id)));
    setSeleccionados(idsCompartidos.filter(id => disponibles.has(id)));
    refSeleccionCompartidaAplicada.current = true;
  }, [bienes, dependenciaActual, leerUrl, VALORES, hasFilters, clearAllFilters, debouncedSearchTerm, filtroFuncionario, filtroUbicacion, filtroAnio, filtroMes, filtroSubcuenta, filtroAnalitico1, filtroAnalitico2, filtroQR, filtroFC10, filtroEstado, filtroPendiente]);

  // "Copiar link" de la vista actual.
  const urlFiltrosActual = useCallback((ids = seleccionados) => {
    return construirLinkInventario(window.location.href, ids);
  }, [seleccionados]);

  // Vistas guardadas por usuario (foto de filtros con nombre)
  const [vistasGuardadas, setVistasGuardadas] = useState(() => {
    try { return JSON.parse(localStorage.getItem(`vistas_${username || 'anon'}`) || '[]'); } catch { return []; }
  });
  const [nombreVista, setNombreVista] = useState('');
  const [mostrarGuardarVista, setMostrarGuardarVista] = useState(false);

  // El hook vive siempre montado en App: antes del login `username` era
  // undefined (clave `vistas_anon`) y, al entrar otro usuario, se leían y
  // pisaban las vistas del anterior. Se recarga la lista al cambiar de usuario.
  useEffect(() => {
    let vivo = true;
    try {
      const raw = JSON.parse(localStorage.getItem(`vistas_${username || 'anon'}`) || '[]');
      if (vivo) setVistasGuardadas(Array.isArray(raw) ? raw : []);
    } catch {
      if (vivo) setVistasGuardadas([]);
    }
    return () => { vivo = false; };
  }, [username]);
  const guardarVistaActual = useCallback(() => {
    const nombre = nombreVista.trim();
    if (!nombre) return;
    const foto = {
      nombre,
      f: {
        funcionario: filtroFuncionario, ubicacion: filtroUbicacion, anio: filtroAnio, mes: filtroMes,
        subcuenta: filtroSubcuenta, analitico1: filtroAnalitico1, analitico2: filtroAnalitico2,
        estado: filtroEstado, qr: filtroQR, fc10: filtroFC10, pendiente: filtroPendiente, q: searchTerm
      }
    };
    setVistasGuardadas(prev => {
      const nuevas = [...prev.filter(v => v.nombre !== nombre), foto].slice(-8);
      try { localStorage.setItem(`vistas_${username || 'anon'}`, JSON.stringify(nuevas)); } catch {}
      return nuevas;
    });
    setNombreVista('');
    setMostrarGuardarVista(false);
    if (notify) notify(`Vista "${nombre}" guardada.`, 'success');
  }, [nombreVista, filtroFuncionario, filtroUbicacion, filtroAnio, filtroMes, filtroSubcuenta, filtroAnalitico1, filtroAnalitico2, filtroEstado, filtroQR, filtroFC10, filtroPendiente, searchTerm, username, notify]);

  const aplicarVista = useCallback((v) => {
    clearAllFilters();
    const f = v.f || {};
    setFiltroFuncionario(f.funcionario || ''); setFiltroUbicacion(f.ubicacion || '');
    setFiltroAnio(f.anio || ''); setFiltroMes(f.mes || '');
    setFiltroSubcuenta(f.subcuenta || ''); setFiltroAnalitico1(f.analitico1 || ''); setFiltroAnalitico2(f.analitico2 || '');
    setFiltroEstado(f.estado || 'ALL'); setFiltroQR(f.qr || 'ALL'); setFiltroFC10(f.fc10 || 'ALL');
    setFiltroPendiente(f.pendiente || '');
    setSearchTerm(f.q || ''); setSearchInput(f.q || '');
    setCurrentPage(1);
  }, [clearAllFilters]);

  const eliminarVista = useCallback((nombre) => {
    setVistasGuardadas(prev => {
      const nuevas = prev.filter(v => v.nombre !== nombre);
      try { localStorage.setItem(`vistas_${username || 'anon'}`, JSON.stringify(nuevas)); } catch {}
      return nuevas;
    });
  }, [username]);

  // Un único conjunto base por dependencia evita filtrar y normalizar toda la
  // lista de bienes por separado para cada selector y cada métrica.
  const bienesDependencia = useMemo(
    () => bienes.filter(b => !dependenciaActual || normalizeStr(b.dependencia) === normalizeStr(dependenciaActual)),
    [bienes, dependenciaActual]
  );
  const bienesLibresParaAsignar = useMemo(
    () => bienesDependencia.filter(b => b.estadoConservacion !== 'De Baja' && esBienLibreParaAsignar(b)),
    [bienesDependencia]
  );
  const bienesPorId = useMemo(() => new Map(bienes.map(b => [String(b.id), b])), [bienes]);
  const fc10PorBien = useMemo(() => {
    const mapa = new Map();
    (Array.isArray(fc10List) ? fc10List : []).forEach(fc => {
      if (!fc?.bienId || (fc.dependencia && normalizeStr(fc.dependencia) !== normalizeStr(dependenciaActual))) return;
      const key = String(fc.bienId);
      if (!mapa.has(key)) mapa.set(key, []);
      mapa.get(key).push(fc);
    });
    return mapa;
  }, [fc10List, dependenciaActual]);

  const funcionariosUnicos = useMemo(() => {
      const funcMap = new Map();
      bienesDependencia.forEach(b => {
        [b.funcionario, b.funcionarioAlternativo, ...componentesDe(b).map(pieza => pieza.funcionario)].filter(val => val && String(val).trim()).forEach(nombre => {
          const val = String(nombre).trim();
          const key = normalizeStr(val);
          if(!funcMap.has(key)) funcMap.set(key, val);
        });
      });
      return Array.from(funcMap.values()).sort();
  }, [bienesDependencia]);

  const ubicacionesUnicas = useMemo(() => {
      const ubiMap = new Map();
      bienesDependencia.filter(b => b.ubicacion && String(b.ubicacion).trim() !== "").forEach(b => {
          const val = String(b.ubicacion).trim();
          const key = normalizeStr(val);
          if(!ubiMap.has(key)) ubiMap.set(key, val);
      });
      bienesDependencia.forEach(b => componentesDe(b).forEach(pieza => {
          const val = String(pieza.ubicacion || '').trim();
          if (val && !ubiMap.has(normalizeStr(val))) ubiMap.set(normalizeStr(val), val);
      }));
      fc10List.filter(fc => fc.dependencia === dependenciaActual && fc.entregadoLugar).forEach(fc => {
          const val = String(fc.entregadoLugar).trim();
          const key = normalizeStr(val);
          if(!ubiMap.has(key)) ubiMap.set(key, val);
      });
      return Array.from(ubiMap.values()).sort();
  }, [bienesDependencia, fc10List, dependenciaActual]);

  // El filtro representa ubicaciones que hoy tienen bienes. Los lugares del
  // formulario FC-10 (por ejemplo, sus valores iniciales "Pilar" y
  // "Rectorado") no son ubicaciones del inventario si ningún bien las usa.
  const ubicacionesConBienes = useMemo(() => {
      const ubiMap = new Map();
      bienesDependencia.forEach(b => {
          [b.ubicacion, ...componentesDe(b).map(pieza => pieza.ubicacion)].forEach(ubicacion => {
            const val = String(ubicacion || '').trim();
            if (!val) return;
            const key = normalizeStr(val);
            if (!ubiMap.has(key)) ubiMap.set(key, val);
          });
      });
      return Array.from(ubiMap.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [bienesDependencia]);

  const aniosUnicos = useMemo(() => { const years = bienesDependencia.map(b => obtenerAnioAdquisicion(b.fechaAdquisicion)).filter(y => y && Number(y) >= 1900 && Number(y) <= 2100); return [...new Set(years)].sort((a, b) => Number(b) - Number(a)); }, [bienesDependencia]);

  const subcuentasUnicas = useMemo(() => [...new Set(bienesDependencia.map(b => String(b.subcuenta || '').trim()).filter(Boolean))].sort(), [bienesDependencia]);
  const analiticos1Unicos = useMemo(() => [...new Set(bienesDependencia.map(b => String(b.analitico1 || '').trim()).filter(Boolean))].sort(), [bienesDependencia]);
  const analiticos2Unicos = useMemo(() => [...new Set(bienesDependencia.map(b => String(b.analitico2 || '').trim()).filter(Boolean))].sort(), [bienesDependencia]);

  const stats = useMemo(() => {
      const depBienes = bienesDependencia.filter(b => b.estadoConservacion !== 'De Baja');
      const totalItems = depBienes.length;
      const totalValue = depBienes.reduce((acc, curr) => {
          const valStr = String(curr.valorUnitario || '0').replace(/\./g, '').replace(/,/g, '').replace(/\D/g, '');
          const valorNum = parseInt(valStr, 10) || 0;
          return acc + valorNum;
      }, 0);
      const withFc10 = depBienes.filter(b => b.hasFC10).length;
      // Actas en trámite: no cuentan como "con FC-10" (el bien sigue en la
      // bandeja), pero se exponen aparte para que la bandeja diga qué falta
      // además de firmar.
      const fc10Pendientes = (fc10List || []).filter(fc => {
          if (estadoInicialFC10(fc) === ESTADOS_FC10.CERRADO) return false;
          const b = bienesPorId.get(String(fc.bienId));
          return b && normalizeStr(b.dependencia) === normalizeStr(dependenciaActual);
      }).length;
      const withQR = depBienes.filter(b => b.hasQR).length;
      const estados = { bueno: depBienes.filter(b => b.estadoConservacion === 'Bueno' || b.estadoConservacion === 'Muy bueno').length, regular: depBienes.filter(b => b.estadoConservacion === 'Regular').length, malo: depBienes.filter(b => b.estadoConservacion === 'Malo' || b.estadoConservacion === 'Inutilizable').length };
      const percFC10 = totalItems === 0 ? 0 : (withFc10 / totalItems) * 100;
      const percQR = totalItems === 0 ? 0 : (withQR / totalItems) * 100;
      const cuentasCounts = {};
      depBienes.forEach(b => { if (b.cuenta) cuentasCounts[b.cuenta] = (cuentasCounts[b.cuenta] || 0) + 1; });
      const topCuentas = Object.entries(cuentasCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const libresParaAsignar = depBienes.filter(esBienLibreParaAsignar).length;
      const observados = depBienes.filter(b => String(b.observaciones || '').trim()).length;
      return { totalItems, totalValue, withFc10, withoutFc10: totalItems - withFc10, fc10Pendientes, withQR, withoutQR: totalItems - withQR, libresParaAsignar, observados, percFC10, percQR, estados, topCuentas };
  }, [bienesDependencia, bienesPorId, dependenciaActual, fc10List]);

  // Bandeja de pendientes: conteos operativos para atención directa (mismo universo que stats: activos)
  const pendientes = useMemo(() => {
      const base = bienesDependencia.filter(b => b.estadoConservacion !== 'De Baja');
      const anioActual = new Date().getFullYear();
      const ahora = new Date();
      const mesesRestantes = (b) => {
        const { year, month } = parseDateInfo(b.fechaAdquisicion);
        const vu = parseInt(b.vidaUtil, 10);
        if (!year || !month || !(vu > 0)) return null;
        const transcurridos = (ahora.getFullYear() - parseInt(year, 10)) * 12 + (ahora.getMonth() + 1 - parseInt(month, 10));
        return vu * 12 - transcurridos;
      };
      const esVidaVencida = (b) => {
        const { year } = parseDateInfo(b.fechaAdquisicion);
        const vu = parseInt(b.vidaUtil, 10);
        return year && vu > 0 && (anioActual - parseInt(year, 10)) > vu;
      };
      return [
        { id: 'sinQR', label: 'Sin etiqueta QR', count: base.filter(b => b.hasQR !== true).length, icon: 'fa-qrcode', box: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20' },
        { id: 'sinFC10', label: 'Sin acta FC-10', count: base.filter(b => b.hasFC10 !== true).length, icon: 'fa-file-signature', box: 'bg-amber-500/10 text-warn dark:text-amber-400 border-amber-500/20' },
        { id: 'sinUbicacion', label: 'Sin ubicación', count: base.filter(b => esCampoSinAsignar(b.ubicacion)).length, icon: 'fa-location-dot', box: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20' },
        { id: 'sinFuncionario', label: 'Sin responsable', count: base.filter(b => esCampoSinAsignar(b.funcionario)).length, icon: 'fa-user-tie', box: 'bg-rose-500/10 text-danger dark:text-rose-400 border-rose-500/20' },
        { id: 'libresParaAsignar', label: 'Libres para asignar', count: base.filter(esBienLibreParaAsignar).length, icon: 'fa-box-open', box: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20' },
        { id: 'observados', label: 'Bienes con observaciones', count: base.filter(b => String(b.observaciones || '').trim()).length, icon: 'fa-eye', box: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20' },
        { id: 'vidaVencida', label: 'Vida útil vencida', count: base.filter(esVidaVencida).length, icon: 'fa-hourglass-end', box: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20' },
        { id: 'porVencer', label: 'Por vencer (12 m.)', count: base.filter(b => { const r = mesesRestantes(b); return r !== null && r > 0 && r <= 12; }).length, icon: 'fa-hourglass-half', box: 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20' },
      ];
  }, [bienesDependencia]);

  const filteredBienes = useMemo(() => {
    // Los bienes antiguos no siempre tienen el campo funcionario sincronizado.
    // Conservamos los nombres de sus actas FC-10 como índice de búsqueda para
    // que sigan apareciendo al buscar por la persona que figura en el acta.
    // Compara ignorando mayúsculas, tildes y espacios extra (antes el ===
    // exacto partía los resultados si el nombre tenía variantes de carga)
    let filtered = [...bienesDependencia];
    if (filtroFuncionario) filtered = filtered.filter(b => coincideBienOPieza(b, 'funcionario', filtroFuncionario) || normalizeStr(b.funcionarioAlternativo || '') === normalizeStr(filtroFuncionario));
    if (filtroUbicacion) filtered = filtered.filter(b => coincideBienOPieza(b, 'ubicacion', filtroUbicacion));
    if (filtroAnio) filtered = filtered.filter(b => obtenerAnioAdquisicion(b.fechaAdquisicion) === String(filtroAnio));
    if (filtroMes) filtered = filtered.filter(b => parseDateInfo(b.fechaAdquisicion).month === filtroMes);
    if (filtroSubcuenta) filtered = filtered.filter(b => String(b.subcuenta||'').trim() === filtroSubcuenta);
    if (filtroAnalitico1) filtered = filtered.filter(b => String(b.analitico1||'').trim() === filtroAnalitico1);
    if (filtroAnalitico2) filtered = filtered.filter(b => String(b.analitico2||'').trim() === filtroAnalitico2);
    if (filtroEstado !== 'ALL') filtered = filtered.filter(b => b.estadoConservacion === filtroEstado);
    if (filtroQR === 'YES') filtered = filtered.filter(b => b.hasQR === true);
    if (filtroQR === 'NO') filtered = filtered.filter(b => b.hasQR !== true);
    if (filtroFC10 === 'YES') filtered = filtered.filter(b => b.hasFC10 === true);
    if (filtroFC10 === 'NO') filtered = filtered.filter(b => b.hasFC10 !== true);

    // Bandeja de pendientes: atajos operativos que combinan condiciones
    if (filtroPendiente === 'sinQR') filtered = filtered.filter(b => b.hasQR !== true);
    else if (filtroPendiente === 'sinFC10') filtered = filtered.filter(b => b.hasFC10 !== true);
    else if (filtroPendiente === 'sinUbicacion') filtered = filtered.filter(b => esCampoSinAsignar(b.ubicacion));
    else if (filtroPendiente === 'sinFuncionario') filtered = filtered.filter(b => esCampoSinAsignar(b.funcionario));
    else if (filtroPendiente === 'libresParaAsignar') filtered = filtered.filter(b => b.estadoConservacion !== 'De Baja' && esBienLibreParaAsignar(b));
    else if (filtroPendiente === 'observados') filtered = filtered.filter(b => String(b.observaciones || '').trim());
    else if (filtroPendiente === 'vidaVencida') filtered = filtered.filter(b => {
      const { year } = parseDateInfo(b.fechaAdquisicion);
      const vu = parseInt(b.vidaUtil, 10);
      return year && vu > 0 && (new Date().getFullYear() - parseInt(year, 10)) > vu;
    });
    else if (filtroPendiente === 'porVencer') filtered = filtered.filter(b => {
      const { year, month } = parseDateInfo(b.fechaAdquisicion);
      const vu = parseInt(b.vidaUtil, 10);
      if (!year || !month || !(vu > 0)) return false;
      const ahora = new Date();
      const transcurridos = (ahora.getFullYear() - parseInt(year, 10)) * 12 + (ahora.getMonth() + 1 - parseInt(month, 10));
      const restantes = vu * 12 - transcurridos;
      return restantes > 0 && restantes <= 12;
    });

    // Búsqueda robusta: tildes, multi-palabra (AND), rótulo sin ceros/guiones, más campos.
    // Usa término con debounce para no filtrar en cada tecla con 1800+ registros.
    if (debouncedSearchTerm && String(debouncedSearchTerm).trim()) {
      const tokens = normalizeStr(debouncedSearchTerm).split(' ').filter(Boolean);
      const consultaNumerica = tokens.length > 0 && tokens.every(token => /^[\d.,/#_-]+$/.test(token));
      const porCodigoFinalExacto = consultaNumerica
        ? filtered.filter(b => matchBienSearch(b, debouncedSearchTerm, [], { codigoSolo: true, exactoFinal: true }))
        : [];
      const porCodigo = consultaNumerica
        ? filtered.filter(b => matchBienSearch(b, debouncedSearchTerm, [], { codigoSolo: true }))
        : [];
      // Si el número identifica un bien por su rótulo/código, mostrar esos
      // resultados. Buscar por CI/datos de acta queda como alternativa cuando
      // ningún código del inventario coincide.
      filtered = porCodigoFinalExacto.length ? porCodigoFinalExacto : porCodigo.length ? porCodigo : filtered.filter(b =>
        matchBienSearch(b, debouncedSearchTerm, fc10PorBien.get(String(b.id)))
      );
    }

    filtered.sort((a, b) => {
        if (orden?.campo === 'valor') {
          const va = parseInt(String(a.valorUnitario || '0').replace(/\D/g, ''), 10) || 0;
          const vb = parseInt(String(b.valorUnitario || '0').replace(/\D/g, ''), 10) || 0;
          return orden.dir === 'desc' ? vb - va : va - vb;
        }
        if (orden?.campo === 'fecha') {
          const fa = toInputDateFormat(a.fechaAdquisicion);
          const fb = toInputDateFormat(b.fechaAdquisicion);
          // Las fechas faltantes van al final en ambos sentidos.
          if (!fa && fb) return 1;
          if (fa && !fb) return -1;
          return orden.dir === 'desc' ? fb.localeCompare(fa) : fa.localeCompare(fb);
        }
        if (orden?.campo === 'rotulo') {
          const sufijo = (rotulo) => {
            const digitos = String(rotulo || '').replace(/\D/g, '');
            return digitos ? Number(digitos.slice(-4).padStart(4, '0')) : Number.POSITIVE_INFINITY;
          };
          const c = sufijo(a.rotulo) - sufijo(b.rotulo) || String(a.rotulo || '').localeCompare(String(b.rotulo || ''), 'es', { numeric: true, sensitivity: 'base' });
          return orden.dir === 'desc' ? -c : c;
        }
        const getSuffixNum = (rot) => { const str = String(rot || '').trim(); const match = str.match(/\d+$/); return match ? parseInt(match[0], 10) : 0; };
        const numA = getSuffixNum(a.rotulo);
        const numB = getSuffixNum(b.rotulo);
        if (numA !== numB) return numA - numB;
        return String(a.rotulo || '').localeCompare(String(b.rotulo || ''), 'es', { numeric: true, sensitivity: 'base' });
    });

    return filtered;
  }, [bienesDependencia, fc10PorBien, filtroFuncionario, filtroUbicacion, filtroAnio, filtroMes, filtroSubcuenta, filtroAnalitico1, filtroAnalitico2, filtroEstado, filtroQR, filtroFC10, filtroPendiente, debouncedSearchTerm, orden]);

  const paginatedBienes = useMemo(() => { const start = (currentPage - 1) * itemsPorPagina; return filteredBienes.slice(start, start + itemsPorPagina); }, [filteredBienes, currentPage, itemsPorPagina]);
  const itemsPaginados = paginatedBienes;
  const totalPages = Math.max(1, Math.ceil(filteredBienes.length / itemsPorPagina));
  // Si un filtro deja menos resultados que la página actual, quedás viendo un
  // "no se encontraron bienes" con bienes que sí existen, y el contador dice
  // "41 - 3 de 3". Se vuelve a la última página válida.
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  return {
    searchInput, setSearchInput, searchTerm, setSearchTerm, debouncedSearchTerm,
    orden, setOrden, alternarOrden,
    filtroFuncionario, setFiltroFuncionario, filtroUbicacion, setFiltroUbicacion,
    filtroAnio, setFiltroAnio, filtroMes, setFiltroMes,
    filtroSubcuenta, setFiltroSubcuenta, filtroAnalitico1, setFiltroAnalitico1,
    filtroAnalitico2, setFiltroAnalitico2, filtroQR, setFiltroQR,
    filtroFC10, setFiltroFC10, filtroEstado, setFiltroEstado,
    filtroPendiente, setFiltroPendiente, currentPage, setCurrentPage,
    clearAllFilters, hasFilters,
    vistasGuardadas, nombreVista, setNombreVista, mostrarGuardarVista, setMostrarGuardarVista,
    guardarVistaActual, aplicarVista, eliminarVista,
    funcionariosUnicos, ubicacionesUnicas, ubicacionesConBienes, aniosUnicos,
    subcuentasUnicas, analiticos1Unicos, analiticos2Unicos,
    stats, pendientes, bienesLibresParaAsignar, filteredBienes, paginatedBienes, itemsPaginados, totalPages,
    itemsPorPagina, cambiarPaginaTam, seleccionados, toggleSeleccion, quitarDeSeleccion, limpiarSeleccion,
    vistaInv, cambiarVistaInv, urlFiltrosActual
  };
}
