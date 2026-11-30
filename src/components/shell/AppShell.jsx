import React, { useEffect } from 'react';
import AppSidebar from './AppSidebar';
import AppTopbar from './AppTopbar';
import MobileNav from './MobileNav';
import useScopedPreference from '../../hooks/useScopedPreference';
import { ContextualMenuProvider } from '../ui/ContextualMenu';

const preferenciaBooleana = value => value === true;

/**
 * AppShell — el armazon de la aplicacion.
 *
 * Antes el layout estaba esparcido en App.jsx: el <aside> del Sidebar, el
 * <header> del Header y el <main> directos. Con el shell, la estructura queda
 * en un unico lugar y el responsive se decide una vez:
 *
 *   - `lg` y mas: sidebar fija de 264px + contenido
 *   - menos de `lg`: sidebar off-canvas (overlay) + contenido a pantalla
 *     completa, con la dependencia actual en la barra superior
 *
 * `children` es el contenido del modulo (la vista activa).
 */
export default function AppShell({
  children,
  // Sidebar
  isSidebarOpen,
  setIsSidebarOpen,
  appLogo,
  activeTab,
  setActiveTab,
  isAdmin,
  esDesarrollador,
  isInventoryViewer = false,
  solicitudesBaja,
  dependenciaActual,
  onExportBackup,
  onOpenRestore,
  mantenimiento,
  onOpenMantenimiento,
  onOpenDependencias,
  // Topbar
  setIsScannerOpen,
  setDependenciaActual,
  todasDependencias,
  clearAllFilters,
  darkMode,
  setDarkMode,
  isNotifOpen,
  setIsNotifOpen,
  unreadCount,
  misNotificaciones,
  markAsRead,
  onMarkAllRead,
  currentUser,
  handleLogout,
  actasPorFirmarCount,
  ultimoSyncBienes,
  isOnline,
  colaOffline,
  estaSincronizandoOffline,
  isLoading,
  // Contenido
  errorBanner
}) {
  const identidadUsuario = currentUser?.username || currentUser?.id || 'anon';
  const [sidebarCompacta, setSidebarCompacta] = useScopedPreference('sidebar_compacta_v1', identidadUsuario, false, preferenciaBooleana);

  useEffect(() => {
    if (!isSidebarOpen) return undefined;
    const cerrarConEscape = (event) => {
      if (event.key === 'Escape') setIsSidebarOpen(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [isSidebarOpen, setIsSidebarOpen]);

  return (
    <div className="app-layout flex h-dvh overflow-hidden bg-canvas text-content-1">
      <AppSidebar
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={setIsSidebarOpen}
        compacta={sidebarCompacta}
        onToggleCompacta={() => setSidebarCompacta((actual) => !actual)}
        appLogo={appLogo}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isAdmin={isAdmin}
        esDesarrollador={esDesarrollador}
        isInventoryViewer={isInventoryViewer}
        solicitudesBaja={solicitudesBaja}
        onExportBackup={onExportBackup}
        onOpenRestore={onOpenRestore}
        mantenimiento={mantenimiento}
        onOpenMantenimiento={onOpenMantenimiento}
        onOpenDependencias={onOpenDependencias}
        currentUser={currentUser}
      />

      <div className="app-layout-content flex flex-1 flex-col min-w-0 gap-0">
        {errorBanner ? errorBanner : null}

        <AppTopbar
          isSidebarOpen={isSidebarOpen}
          setIsSidebarOpen={setIsSidebarOpen}
          setActiveTab={setActiveTab}
          setIsScannerOpen={setIsScannerOpen}
          dependenciaActual={dependenciaActual}
          setDependenciaActual={setDependenciaActual}
          todasDependencias={todasDependencias}
          clearAllFilters={clearAllFilters}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          isNotifOpen={isNotifOpen}
          setIsNotifOpen={setIsNotifOpen}
          unreadCount={unreadCount}
          misNotificaciones={misNotificaciones}
          markAsRead={markAsRead}
          onMarkAllRead={onMarkAllRead}
          currentUser={currentUser}
          isAdmin={isAdmin}
          isInventoryViewer={isInventoryViewer}
          handleLogout={handleLogout}
          actasPorFirmarCount={actasPorFirmarCount}
          ultimoSyncBienes={ultimoSyncBienes}
          isOnline={isOnline}
          colaOffline={colaOffline}
          estaSincronizandoOffline={estaSincronizandoOffline}
          isLoading={isLoading}
        />

        <ContextualMenuProvider>
          <main id="contenido" tabIndex={-1} aria-label="Contenido principal" className="workspace-main mt-2 min-w-0 flex-1 overflow-y-auto bg-canvas custom-scrollbar sm:mt-3 lg:mt-4">
            {children}
          </main>
        </ContextualMenuProvider>
        <MobileNav activeTab={activeTab} setActiveTab={setActiveTab} setIsSidebarOpen={setIsSidebarOpen} isSidebarOpen={isSidebarOpen} solicitudesBaja={solicitudesBaja} isInventoryViewer={isInventoryViewer} />
      </div>
    </div>
  );
}
