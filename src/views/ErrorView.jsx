// ============================================================================
// PÁGINAS DE ERROR Y RUTAS PROTEGIDAS
// ============================================================================
// Tres variantes reutilizables: 404 (ruta inexistente), 403 (sin permisos) y
// sesión expirada. Se usan como pantalla completa antes de montar el shell de
// la app, para que el usuario nunca aterrice en un canvas vacío.
//
// Nota de rutas: la app no usa react-router (es una SPA de una sola vista con
// `activeTab`), así que el 404 cubre el caso "el usuario Landing en una URL
// que no corresponde" y no un enrutado interno roto.
// ============================================================================
import React from 'react';
import { Button } from '../components/ui';

const VARIANTES = {
  404: {
    icon: 'fa-compass',
    tono: 'bg-surface-3 dark:bg-surface-1/5 text-content-3 dark:text-content-3',
    codigo: '404',
    titulo: 'Página no encontrada',
    descripcion: 'La dirección que abriste no existe o cambió de lugar. Verificá el enlace o volvé al panel principal.',
    accion: 'Ir al Panel Principal'
  },
  403: {
    icon: 'fa-lock',
    tono: 'bg-warn-soft dark:bg-amber-950/40 text-warn dark:text-amber-400',
    codigo: '403',
    titulo: 'Acceso restringido',
    descripcion: 'Tu cuenta no tiene permisos para ver esta sección. Si creés que es un error, pedile a un administrador que revise tu rol.',
    accion: 'Volver'
  },
  session: {
    icon: 'fa-user-clock',
    tono: 'bg-info-soft dark:bg-sky-950/40 text-sky-600 dark:text-sky-400',
    codigo: 'Sesión expirada',
    titulo: 'Tu sesión se cerró',
    descripcion: 'Por seguridad cerramos la sesión después de un tiempo sin actividad. Volvé a iniciar sesión para continuar.',
    accion: 'Iniciar sesión'
  },
  error: {
    icon: 'fa-triangle-exclamation',
    tono: 'bg-danger-soft dark:bg-rose-950/40 text-danger dark:text-rose-400',
    codigo: 'Error',
    titulo: 'Algo salió mal',
    descripcion: 'Ocurrió un problema inesperado al cargar esta sección. Probá de nuevo; si persiste, contactá al administrador.',
    accion: 'Reintentar'
  }
};

export default function ErrorView({ variante = '404', onAccion }) {
  const v = VARIANTES[variante] || VARIANTES[404];
  return (
    <div className="h-dvh w-full flex items-center justify-center bg-canvas px-4 animate-fade-in">
      <div className="w-full max-w-md rounded-panel border border-line bg-surface-1 p-8 text-center shadow-panel">
        <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-card ${v.tono} mb-5`}>
          <i className={`fa-solid ${v.icon} text-2xl`}></i>
        </div>

        <p className="text-[11px] font-black uppercase tracking-[0.22em] text-content-3 mb-2">
          {v.codigo}
        </p>
        <h1 className="text-2xl font-black tracking-tight text-content-1 mb-3">
          {v.titulo}
        </h1>
        <p className="text-sm text-content-2 leading-relaxed max-w-sm mx-auto">
          {v.descripcion}
        </p>

        <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-2.5">
          <Button variante="primary" tamano="lg" icono="fa-arrow-left" onClick={onAccion}>
            {v.accion}
          </Button>
          <Button variante="ghost" tamano="lg" icono="fa-rotate-right" onClick={() => window.location.reload()}>
            Recargar
          </Button>
        </div>
      </div>
    </div>
  );
}
