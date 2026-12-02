import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIdioma } from '../../utils/i18n';

/**
 * AppSidebar — navegación principal.
 *
 * Reorganiza los 12 destinos en grupos (Operación, Documentos, Administración,
 * Ayuda) para que se entienda de un vistazo qué es uso diario y qué es
 * administración. Antes era una lista plana de 12 botones, con un bloque de
 * "Administración" aparte al final que se mezclaba con la navegación.
 *
 * Los `data-tour` se conservan: el tour guiado los usa para señalar elementos.
 */

const GRUPOS = [
  {
    titulo: 'Operación',
    icon: 'fa-chart-pie',
    items: [
      { id: 'dashboard', label: 'nav.dashboard', icon: 'fa-chart-pie' },
      { id: 'resumen', label: 'nav.resumen', icon: 'fa-house-user' },
      { id: 'inventario', label: 'nav.inventario', icon: 'fa-boxes-stacked' },
      { id: 'funcionarios', label: 'nav.funcionarios', icon: 'fa-address-book' }
    ]
  },
  {
    titulo: 'Documentos',
    icon: 'fa-folder-open',
    items: [
      { id: 'fc04', label: 'nav.fc04', icon: 'fa-file-invoice', soloAdmin: true },
      { id: 'fc10', label: 'nav.fc10', icon: 'fa-file-signature' },
      { id: 'fc11', label: 'nav.fc11', icon: 'fa-truck-fast', soloAdmin: true }
    ]
  },
  {
    titulo: 'Administración',
    icon: 'fa-sliders',
    soloAdmin: true,
    items: [
      { id: 'aprobaciones', label: 'nav.aprobaciones', icon: 'fa-check-to-slot' },
      { id: 'auditoria', label: 'nav.auditoria', icon: 'fa-magnifying-glass-chart' },
      { id: 'usuarios', label: 'nav.usuarios', icon: 'fa-users-gear' }
    ]
  },
  {
    titulo: 'Avisos',
    icon: 'fa-bullhorn',
    soloDesarrollador: true,
    items: [{ id: 'anuncios', label: 'nav.anuncios', icon: 'fa-bullhorn' }]
  },
  {
    titulo: 'Ayuda',
    icon: 'fa-circle-question',
    items: [{ id: 'ayuda', label: 'nav.ayuda', icon: 'fa-circle-question' }]
  }
];

function LogoInstitucional({ className = '' }) {
  return <img src="/UNP-Site-Logo.webp" alt="Universidad Nacional de Pilar" className={`block h-full w-full object-contain object-left ${className}`} onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = '/UNP-Site-Logo.png'; }} />;
}

/**
 * Item de navegacion.
 *
 * OJO: esta fuera del componente a proposito. Si se definiera dentro del
 * cuerpo de AppSidebar, React crearia un TIPO DE COMPONENTE nuevo en cada
 * render: desmonta y remonta todo el subarbol, y el clic se pierde si hay un
 * re-render entre que se busca el boton y se lo pulsa (pasaba con FC-04).
 */
function ItemNav({ item, activo, onIr, solicitudes, t, compacta, favorito = false, onToggleFavorito }) {
  const [tooltip, setTooltip] = useState(null);
  const ubicarTooltip = (event) => {
    if (!compacta || window.innerWidth < 1024) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTooltip({ left: rect.right + 10, top: rect.top + rect.height / 2 });
  };
  return (
    <>
    <div className="group/item flex min-w-0 items-center gap-1">
      <button
        type="button"
        onClick={() => onIr(item.id)}
        aria-current={activo ? 'page' : undefined}
        title={compacta ? t(item.label) : undefined}
        onMouseEnter={ubicarTooltip}
        onMouseLeave={() => setTooltip(null)}
        onFocus={ubicarTooltip}
        onBlur={() => setTooltip(null)}
        data-tour={`nav-${item.id}`}
        className={`group relative flex min-w-0 flex-1 items-center ${compacta ? 'gap-3 px-3 lg:justify-center lg:px-0' : 'gap-2.5 px-3'} min-h-10 rounded-control text-body transition-[color,background-color,transform,box-shadow] duration-[var(--dur-fast)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0] ${
          activo
            ? 'bg-white/[0.13] text-sidebar-content font-semibold shadow-xs before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-[#6ee4d0]'
            : 'text-sidebar-content-2 font-medium hover:bg-white/[0.07] hover:text-sidebar-content'
        }`}
      >
        <span className={`flex items-center justify-center w-5 shrink-0 transition-transform duration-[var(--dur-fast)] group-hover:scale-105 ${activo ? 'text-[#6ee4d0]' : 'text-sidebar-content-3 group-hover:text-sidebar-content'}`}>
          <i className={`fa-solid ${item.icon} text-[13px]`} aria-hidden="true" />
        </span>
        <span className={`flex-1 text-left tracking-tight truncate ${compacta ? 'lg:hidden' : ''}`}>{t(item.label)}</span>

        {item.id === 'aprobaciones' && solicitudes && solicitudes.length > 0 ? (
          <span className="flex h-5 min-w-5 px-1.5 shrink-0 items-center justify-center rounded-pill text-[10px] font-bold bg-rose-500/20 text-rose-200 border border-rose-400/30 tabular-nums">
            {solicitudes.length}
          </span>
        ) : null}
      </button>
      {onToggleFavorito && (
        <button
          type="button"
          onClick={() => onToggleFavorito(item.id)}
          aria-label={`${favorito ? 'Quitar de' : 'Agregar a'} favoritos: ${t(item.label)}`}
          aria-pressed={favorito}
          title={`${favorito ? 'Quitar de' : 'Agregar a'} favoritos`}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-[11px] transition-all hover:bg-white/10 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0] ${
            favorito
              ? 'text-amber-300 opacity-100'
              : 'text-sidebar-content-3 opacity-0 group-hover/item:opacity-100 hover:text-amber-300'
          } ${compacta ? 'lg:hidden' : ''}`}
        >
          <i className={`fa-${favorito ? 'solid' : 'regular'} fa-star`} aria-hidden="true" />
        </button>
      )}
    </div>
    {compacta && tooltip && createPortal(
      <span aria-hidden="true" style={{ left: tooltip.left, top: tooltip.top, transform: 'translateY(-50%)' }} className="pointer-events-none fixed z-[100] whitespace-nowrap rounded-control border border-white/15 bg-[#092028] px-3 py-1.5 text-xs font-semibold text-white shadow-pop animate-fade-in">
        {t(item.label)}
      </span>, document.body
    )}
    </>
  );
}

/** Utilidad de administracion (copia, restaurar, etc). */
function ItemHerramienta({ icono, titulo, onClick, badge, compacta }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={titulo}
      className={`group relative flex w-full items-center ${compacta ? 'gap-3 px-3 lg:justify-center lg:px-0' : 'gap-2.5 px-3'} h-9 rounded-control text-body font-medium text-sidebar-content-2 hover:bg-white/[0.07] hover:text-sidebar-content transition-[color,background-color,transform] duration-[var(--dur-fast)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0]`}
    >
      <span className="flex items-center justify-center w-5 shrink-0 text-sidebar-content-3 group-hover:text-sidebar-content">
        <i className={`fa-solid ${icono} text-[13px]`} aria-hidden="true" />
      </span>
      <span className={`flex-1 text-left tracking-tight truncate ${compacta ? 'lg:hidden' : ''}`}>{titulo}</span>
      {badge ? <span className={compacta ? 'lg:absolute lg:right-1 lg:top-1' : ''}>{badge}</span> : null}
    </button>
  );
}

export default function AppSidebar({
  isSidebarOpen,
  setIsSidebarOpen,
  compacta = false,
  onToggleCompacta,
  appLogo,
  activeTab,
  setActiveTab,
  isAdmin,
  esDesarrollador,
  isInventoryViewer = false,
  solicitudesBaja,
  onExportBackup,
  onOpenRestore,
  mantenimiento,
  onOpenMantenimiento,
  onOpenDependencias,
  currentUser
}) {
  // El menu se puede desplazar cuando la ventana es baja. Sin avisar, el
  // elemento del borde queda cortado a la mitad y no se ve que hay mas: se
  // difumina el borde (arriba y/o abajo) segun lo que haya fuera de vista.
  const navRef = useRef(null);
  const [utilidadesAbiertas, setUtilidadesAbiertas] = useState(true);
  const [gruposAbiertos, setGruposAbiertos] = useState(() => Object.fromEntries(GRUPOS.map(grupo => [grupo.titulo, true])));
  const [desbordes, setDesbordes] = useState({ arriba: false, abajo: false });
  const [favoritos, setFavoritos] = useState([]);
  const [favoritosUsuario, setFavoritosUsuario] = useState(null);
  const [busquedaModulos, setBusquedaModulos] = useState('');
  const [gruposUsuario, setGruposUsuario] = useState(null);
  const busquedaRef = useRef(null);
  const usuarioKey = currentUser?.username || currentUser?.id || 'sesion';
  const gruposKey = `sidebar_grupos_${usuarioKey}`;
  const itemVisible = item => (!item.soloAdmin || isAdmin) && (!isInventoryViewer || ['inventario', 'ayuda'].includes(item.id));
  const itemsPermitidos = GRUPOS.filter(g => (!g.soloAdmin || isAdmin) && (!g.soloDesarrollador || esDesarrollador)).flatMap(g => g.items).filter(itemVisible);
  const terminoBusqueda = busquedaModulos.trim().toLocaleLowerCase('es');
  const contieneBusqueda = (texto) => String(texto || '').toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(terminoBusqueda.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const favoritosVisibles = itemsPermitidos.filter(item => favoritos.includes(item.id) && (!terminoBusqueda || contieneBusqueda(t(item.label))));
  const gruposVisibles = GRUPOS.filter(g => (!g.soloAdmin || isAdmin) && (!g.soloDesarrollador || esDesarrollador)).map(grupo => ({
    ...grupo,
    items: grupo.items.filter(itemVisible).filter(item => !terminoBusqueda || contieneBusqueda(t(item.label)) || contieneBusqueda(grupo.titulo)),
  })).filter(grupo => grupo.items.length > 0);

  useEffect(() => {
    const key = `sidebar_favoritos_${usuarioKey}`;
    try {
      const guardados = JSON.parse(localStorage.getItem(key) || '[]');
      setFavoritos(Array.isArray(guardados) ? guardados.filter(id => itemsPermitidos.some(item => item.id === id)) : []);
    } catch { setFavoritos([]); }
    setFavoritosUsuario(key);
  // Solo cargar al cambiar la identidad; los permisos se vuelven a aplicar al mostrar.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioKey]);

  useEffect(() => {
    try {
      const guardados = JSON.parse(localStorage.getItem(gruposKey) || 'null');
      if (guardados && typeof guardados === 'object') {
        const siguiente = Object.fromEntries(GRUPOS.map(grupo => [grupo.titulo, guardados[grupo.titulo] !== false]));
        const grupoActivo = GRUPOS.find(grupo => grupo.items.some(item => item.id === activeTab));
        if (grupoActivo) siguiente[grupoActivo.titulo] = true;
        setGruposAbiertos(siguiente);
      }
    } catch { /* Preferencia opcional; se mantienen los grupos abiertos. */ }
    setGruposUsuario(gruposKey);
  }, [gruposKey, activeTab]);

  useEffect(() => {
    if (gruposUsuario !== gruposKey) return;
    try { localStorage.setItem(gruposKey, JSON.stringify(gruposAbiertos)); } catch { /* Preferencia local opcional. */ }
  }, [gruposAbiertos, gruposKey, gruposUsuario]);

  useEffect(() => {
    if (favoritosUsuario !== `sidebar_favoritos_${usuarioKey}`) return;
    try { localStorage.setItem(favoritosUsuario, JSON.stringify(favoritos)); } catch { /* preferencia opcional */ }
  }, [favoritos, favoritosUsuario, usuarioKey]);

  useEffect(() => {
    const grupoActivo = GRUPOS.find(grupo => grupo.items.some(item => item.id === activeTab));
    if (grupoActivo) setGruposAbiertos(actuales => actuales[grupoActivo.titulo] ? actuales : { ...actuales, [grupoActivo.titulo]: true });
  }, [activeTab]);

  const alternarFavorito = (id) => setFavoritos(actuales => actuales.includes(id) ? actuales.filter(item => item !== id) : [...actuales, id]);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return undefined;
    const medir = () => {
      const arriba = el.scrollTop > 2;
      const abajo = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      setDesbordes((prev) => (prev.arriba === arriba && prev.abajo === abajo ? prev : { arriba, abajo }));
    };
    medir();
    el.addEventListener('scroll', medir, { passive: true });
    const observador = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(medir) : null;
    observador?.observe(el);
    return () => {
      el.removeEventListener('scroll', medir);
      observador?.disconnect();
    };
  }, [isSidebarOpen]);
  const { t } = useIdioma();
  // El sidebar usa fondo oscuro en ambos temas; mantener siempre el logo claro.

  const cerrar = () => setIsSidebarOpen && setIsSidebarOpen(false);

  const irA = (id) => {
    setActiveTab(id);
    cerrar();
  };

  return (
    <>
      {isSidebarOpen ? (
        <div
          onClick={cerrar}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden animate-fade-in-fast backdrop-blur-sm"
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={`sidebar-premium fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col bg-sidebar border-r border-sidebar-line shadow-panel shrink-0 transition-[width,transform,box-shadow] duration-[var(--dur-base)] ease-[var(--ease-standard)] lg:static lg:my-0 lg:ml-0 lg:rounded-none lg:translate-x-0 ${compacta ? 'lg:w-[76px]' : 'lg:w-[256px]'} ${ isSidebarOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible' }`}
        id="sidebar-navigation"
        aria-label="Navegación principal"
      >
        {/* Identidad */}
        <div className={`relative flex shrink-0 items-center border-b border-sidebar-line ${compacta ? 'min-h-[72px] px-5 py-4 lg:min-h-[92px] lg:flex-col lg:justify-center lg:gap-2 lg:px-2 lg:py-2' : 'min-h-[72px] px-4 py-3.5'}`}>
          {appLogo ? (
            <div className={`flex min-w-0 items-center gap-3 ${compacta ? 'pr-8 lg:justify-center lg:pr-0' : 'pr-8'}`}>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-sidebar-line bg-white p-1.5 shadow-card overflow-hidden">
                <img src={appLogo} alt="Logo Institucional" className="w-full h-full object-contain" />
              </div>
              <div className={`min-w-0 flex-1 animate-fade-in ${compacta ? 'lg:hidden' : ''}`}>
                <h2 className="text-body font-bold tracking-tight leading-snug text-sidebar-content truncate">
                  Dpto. Bienes Patrimoniales
                </h2>
                <p className="text-[10px] font-medium text-sidebar-content-3 uppercase tracking-[0.12em] mt-0.5 truncate">
                  Universidad Nacional de Pilar
                </p>
              </div>
            </div>
          ) : (
            <div className={`flex items-center gap-3 ${compacta ? 'pr-8 lg:justify-center lg:pr-0' : 'pr-8'}`}>
              {/* El logotipo acompaña el tono del sidebar en ambos temas. */}
              {compacta ? <>
                <span className="hidden lg:flex h-10 w-10 items-center justify-center rounded-control border border-sidebar-line bg-white/10 text-sm font-black tracking-tight text-sidebar-content" aria-label="Universidad Nacional de Pilar" title="Universidad Nacional de Pilar">UNP</span>
                <span className="h-8 w-[144px] lg:hidden"><LogoInstitucional /></span>
              </> : (
                <span className="sidebar-wordmark h-8 w-[144px]"><LogoInstitucional /></span>
              )}
              {!compacta ? <div className="flex-1" /> : null}
            </div>
          )}
          <button
            type="button"
            onClick={onToggleCompacta}
            className={`hidden h-8 w-8 items-center justify-center rounded-control text-sidebar-content-2 transition-colors hover:bg-white/10 hover:text-sidebar-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0] lg:inline-flex ${compacta ? 'lg:static lg:translate-x-0 lg:translate-y-0' : 'absolute right-3 top-1/2 -translate-y-1/2'}`}
            title={compacta ? 'Expandir navegación' : 'Contraer navegación'}
            aria-label={compacta ? 'Expandir navegación' : 'Contraer navegación'}
            aria-expanded={!compacta}
          >
            <i className={`fa-solid ${compacta ? 'fa-angles-right' : 'fa-angles-left'} text-xs`} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={cerrar}
            className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-control text-sidebar-content-2 transition-colors hover:bg-white/[0.08] hover:text-sidebar-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0] lg:hidden"
            title="Cerrar menú"
            aria-label="Cerrar menú"
          >
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>

        {/* Navegación principal y utilidades dentro de un único menú desplazable */}
        <nav
          ref={navRef}
          className={`flex-1 overflow-y-auto ${compacta ? 'px-2.5 py-3.5 space-y-3.5 lg:px-2 lg:space-y-3' : 'px-2.5 py-3.5 space-y-3.5'} custom-scrollbar ${desbordes.arriba ? 'nav-desborde-arriba' : ''} ${desbordes.abajo ? 'nav-desborde-abajo' : ''}`}
        >
          <div className={`relative ${compacta ? 'lg:hidden' : ''}`}>
            <i className="fa-solid fa-magnifying-glass pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-sidebar-content-3" aria-hidden="true" />
            <input ref={busquedaRef} type="search" value={busquedaModulos} onChange={event => setBusquedaModulos(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setBusquedaModulos(''); }} placeholder="Buscar módulo…" aria-label="Buscar módulo" className="h-9 w-full rounded-control border border-sidebar-line bg-white/[0.08] pl-8 pr-8 text-xs text-sidebar-content placeholder:text-sidebar-content-3 outline-none transition focus:border-[#6ee4d0]/60 focus:bg-white/[0.12] focus:ring-2 focus:ring-[#6ee4d0]/20" />
            {busquedaModulos && <button type="button" onClick={() => { setBusquedaModulos(''); busquedaRef.current?.focus(); }} aria-label="Limpiar búsqueda de módulos" title="Limpiar búsqueda" className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-control text-sidebar-content-3 hover:bg-white/10 hover:text-sidebar-content"><i className="fa-solid fa-xmark text-xs" aria-hidden="true" /></button>}
          </div>
          {compacta && <button type="button" onClick={() => { onToggleCompacta?.(); setTimeout(() => busquedaRef.current?.focus(), 120); }} title="Buscar módulo (expandir navegación)" aria-label="Buscar módulo" className="hidden h-9 w-full items-center justify-center rounded-control text-sidebar-content-2 hover:bg-white/10 hover:text-sidebar-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0] lg:flex"><i className="fa-solid fa-magnifying-glass text-sm" aria-hidden="true" /></button>}
          {favoritosVisibles.length > 0 && <section className="space-y-1" aria-label="Favoritos">
            <p className={`px-3 text-[9px] font-bold uppercase tracking-[0.14em] text-sidebar-content-3 ${compacta ? 'lg:hidden' : ''}`}>Favoritos</p>
            {favoritosVisibles.map(item => <ItemNav key={`fav-${item.id}`} item={item} activo={activeTab === item.id} onIr={irA} solicitudes={solicitudesBaja} t={t} compacta={compacta} favorito onToggleFavorito={alternarFavorito} />)}
          </section>}
          {gruposVisibles.map((grupo) => {
            const visibles = grupo.items;
            if (!visibles.length) return null;
            return (
              <section key={grupo.titulo} className="space-y-1">
                <button
                  type="button"
                  onClick={() => setGruposAbiertos(actuales => ({ ...actuales, [grupo.titulo]: !actuales[grupo.titulo] }))}
                  aria-expanded={!!gruposAbiertos[grupo.titulo] || Boolean(terminoBusqueda)}
                  aria-controls={`nav-group-${grupo.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  title={compacta ? grupo.titulo : undefined}
                  className={`group flex w-full items-center ${compacta ? 'justify-center' : 'gap-2 px-3'} h-7 rounded-control text-[10px] font-bold text-sidebar-content-3 hover:bg-white/[0.05] hover:text-sidebar-content motion focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0]`}
                >
                  <i className={`fa-solid ${grupo.icon} w-4 text-center text-[10px]`} aria-hidden="true" />
                  <span className={`flex-1 text-left uppercase tracking-[0.14em] ${compacta ? 'lg:hidden' : ''}`}>{grupo.titulo}</span>
                  <i className={`fa-solid fa-chevron-down text-[9px] transition-transform ${gruposAbiertos[grupo.titulo] || terminoBusqueda ? 'rotate-180' : ''} ${compacta ? 'lg:hidden' : ''}`} aria-hidden="true" />
                </button>
                {gruposAbiertos[grupo.titulo] || terminoBusqueda ? <div id={`nav-group-${grupo.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} className={`${compacta ? 'space-y-1' : 'ml-2.5 border-l border-sidebar-line pl-1.5 space-y-0.5'} animate-fade-in`}>
                  {visibles.map((item) => (
                    <ItemNav
                      key={item.id}
                      item={item}
                      activo={activeTab === item.id}
                      onIr={irA}
                      solicitudes={solicitudesBaja}
                      t={t}
                      compacta={compacta}
                      favorito={favoritos.includes(item.id)}
                      onToggleFavorito={alternarFavorito}
                    />
                  ))}
                </div> : null}
              </section>
            );
          })}
          {terminoBusqueda && favoritosVisibles.length === 0 && gruposVisibles.length === 0 && <p role="status" className="rounded-control border border-sidebar-line px-3 py-4 text-center text-xs text-sidebar-content-3">No se encontró ningún módulo con “{busquedaModulos}”.</p>}
          {isAdmin ? (
            <section className="space-y-1 border-t border-sidebar-line pt-3">
              <button type="button" onClick={() => setUtilidadesAbiertas(abierta => !abierta)} aria-expanded={utilidadesAbiertas} aria-controls="sidebar-utilities" title={compacta ? 'Utilidades' : undefined} className={`group flex w-full items-center ${compacta ? 'justify-center' : 'gap-2 px-3'} h-7 rounded-control text-[10px] font-bold text-sidebar-content-3 hover:bg-white/[0.05] hover:text-sidebar-content motion focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6ee4d0]`}>
                <i className="fa-solid fa-toolbox w-4 text-center text-[10px]" aria-hidden="true" />
                <span className={`flex-1 text-left uppercase tracking-[0.14em] ${compacta ? 'lg:hidden' : ''}`}>Utilidades</span>
                <i className={`fa-solid fa-chevron-down text-[9px] transition-transform ${utilidadesAbiertas ? 'rotate-180' : ''} ${compacta ? 'lg:hidden' : ''}`} aria-hidden="true" />
              </button>
              {utilidadesAbiertas ? <div id="sidebar-utilities" className={`${compacta ? 'space-y-1' : 'ml-2.5 border-l border-sidebar-line pl-1.5 space-y-0.5'} animate-fade-in`}>
                <ItemHerramienta icono="fa-database" titulo="Copia de seguridad" compacta={compacta} onClick={() => { onExportBackup?.(); cerrar(); }} />
                <ItemHerramienta icono="fa-clock-rotate-left" titulo="Restaurar respaldo" compacta={compacta} onClick={() => { onOpenRestore?.(); cerrar(); }} />
                <ItemHerramienta icono="fa-building-columns" titulo="Dependencias" compacta={compacta} onClick={() => { onOpenDependencias?.(); cerrar(); }} />
                <ItemHerramienta
                  icono="fa-screwdriver-wrench"
                  titulo="Mantenimiento"
                  compacta={compacta}
                  onClick={() => { onOpenMantenimiento?.(); cerrar(); }}
                  badge={mantenimiento?.en_mantenimiento ? <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" aria-label="Mantenimiento activo" /> : null}
                />
              </div> : null}
            </section>
          ) : null}
        </nav>

        <div className={`sidebar-profile shrink-0 border-t border-sidebar-line bg-black/15 ${compacta ? 'p-2.5 lg:px-2' : 'p-3'}`}>
          <div className={`flex min-w-0 items-center gap-2.5 rounded-control ${compacta ? 'lg:justify-center lg:px-0' : 'px-1.5 py-1'}`}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-[#0c8f83] text-xs font-bold text-white shadow-sm">
              {(currentUser?.nombre || currentUser?.username || 'U').charAt(0).toUpperCase()}
            </span>
            <span className={`min-w-0 flex-1 ${compacta ? 'lg:hidden' : ''}`}>
              <span className="block truncate text-xs font-bold text-sidebar-content">{currentUser?.nombre || currentUser?.username || 'Usuario'}</span>
              <span className="block truncate text-[10px] font-medium text-sidebar-content-3">{esDesarrollador ? 'Desarrollador' : isAdmin ? 'Administrador' : isInventoryViewer ? 'Consulta de inventario' : 'Usuario del sistema'}</span>
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
