import React from 'react';

/**
 * Table — tabla del sistema.
 *
 * Hoy hay 8 tablas escritas cada una a su medida. Esta da lo comun:
 * cabecera pegajosa, celda truncada con tooltip, y las clases de la tabla
 * ("anim-rows", el ancho mínimo configurable y el scroll horizontal) en un solo lugar.
 */

export function Table({
  className = '',
  contenedorClassName = '',
  ariaLabel = 'Tabla de datos',
  children,
  minWidth = 720,
  // Las vistas que ya traen su propio contenedor con scroll pasan
  // sinContenedor: si no, habria dos barras de desplazamiento.
  sinContenedor = false,
  ...resto
}) {
  const tabla = (
    <table
      className={`table w-full text-left border-collapse ${className}`}
      style={minWidth ? { '--table-min-width': typeof minWidth === 'number' ? `${minWidth}px` : minWidth, minWidth: 'var(--table-min-width)' } : undefined}
      {...resto}
    >
      {children}
    </table>
  );

  if (sinContenedor) return tabla;

  return (
    <div
      className={`table-scroll-region overflow-x-auto custom-scrollbar ${contenedorClassName}`}
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
    >
      {tabla}
    </div>
  );
}

export function THead({ className = '', children, sticky = true, ...resto }) {
  return (
    <thead
      className={`${sticky ? 'sticky top-0 z-10 bg-surface-2/95 backdrop-blur-md' : 'bg-surface-2'} border-b border-line text-xs font-extrabold text-content-2 ${className}`}
      {...resto}
    >
      {children}
    </thead>
  );
}

export function TRow({ className = '', children, ...resto }) {
  return (
    <tr
      className={`border-b border-line/70 transition-colors duration-[var(--dur-fast)] even:bg-surface-2/35 hover:bg-brand-soft/55 ${className}`}
      {...resto}
    >
      {children}
    </tr>
  );
}

export function TH({ className = '', children, ...resto }) {
  // Sin text-left: hay tablas con la ultima columna a la derecha y esa
  // alineacion tiene que ganarle a la del sistema.
  return (
    <th className={`px-3 py-3 font-bold whitespace-nowrap ${className}`} {...resto}>
      {children}
    </th>
  );
}

export function TD({ className = '', children, mono = false, truncate = false, ...resto }) {
  // Padding vertical simétrico con el encabezado (py-3). El inventario puede
  // forzar alineación arriba con `align-top` si lo necesita.
  return (
    <td
      className={`px-3 py-3 text-body text-content-1 ${mono ? 'font-mono tabular-nums' : ''} ${ truncate ? 'max-w-0 truncate' : '' } ${className}`}
      {...resto}
    >
      {children}
    </td>
  );
}

export function TBody({ className = '', children, ...resto }) {
  // Sin divide-y: la linea la pone TRow con border-b. Las dos a la vez
  // dibujaban una linea de 2px.
  return (
    <tbody className={`${className}`} {...resto}>
      {children}
    </tbody>
  );
}

/** Paginación. Reemplaza a las 3 implementaciones distintas que hay. */
export function Pagination({ pagina, totalPaginas, totalElementos, porPagina, onCambioPagina, herramientas, etiquetas = {}, className = '' }) {
  const paginas = Math.max(0, totalPaginas || 0);
  const desde = totalElementos > 0 ? (pagina - 1) * porPagina + 1 : 0;
  const hasta = Math.min(pagina * porPagina, totalElementos);

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <p className="text-label text-content-3">
        {etiquetas.mostrando || 'Mostrando'} <span className="tabular-nums font-semibold text-content-2">{desde}</span>–
        <span className="tabular-nums font-semibold text-content-2">{hasta}</span> {etiquetas.de || 'de'}{' '}
        <span className="tabular-nums font-semibold text-content-2">{totalElementos}</span>
      </p>

      <div className="flex items-center gap-2">
        {herramientas}
        <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onCambioPagina && onCambioPagina(pagina - 1)}
          disabled={pagina <= 1 || paginas < 1}
          aria-label={etiquetas.anterior || 'Página anterior'}
          className="h-8 w-8 rounded-control flex items-center justify-center text-content-2 hover:bg-surface-3 disabled:opacity-35 disabled:cursor-not-allowed transition-[background-color,color,transform] duration-[var(--dur-fast)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <i className="fa-solid fa-chevron-left text-[0.7em]" aria-hidden="true" />
        </button>

        <span className="text-label text-content-2 px-2 tabular-nums">
          {pagina} / {paginas}
        </span>

        <button
          type="button"
          onClick={() => onCambioPagina && onCambioPagina(pagina + 1)}
          disabled={pagina >= paginas || paginas < 1}
          aria-label={etiquetas.siguiente || 'Página siguiente'}
          className="h-8 w-8 rounded-control flex items-center justify-center text-content-2 hover:bg-surface-3 disabled:opacity-35 disabled:cursor-not-allowed transition-[background-color,color,transform] duration-[var(--dur-fast)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <i className="fa-solid fa-chevron-right text-[0.7em]" aria-hidden="true" />
        </button>
        </div>
      </div>
    </div>
  );
}
