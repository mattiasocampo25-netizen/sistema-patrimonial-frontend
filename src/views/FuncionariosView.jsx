import React, { useMemo, useState } from 'react';
import { formatCI, normalizeStr } from '../utils/helpers';
import SkeletonLoader from '../components/SkeletonLoader';
import { Card, EmptyState, PageHeader, Toolbar, Table, THead, TBody, TRow, TH, TD, Button } from '../components/ui';
import FiltroCombo from '../components/FiltroCombo';
import { ContextMenuTarget } from '../components/ui/ContextualMenu';

// Vista del plantel de funcionarios (extraída de App.jsx, Fase 5).
export default function FuncionariosView({
  dependenciaActual,
  funcionariosPurosDependencia, 
  sincronizarBienesConPadron, handleDownloadTemplateFuncionarios,
  fileInputFuncionariosRef, isAdmin, setIsUbicacionesModalOpen,
  setIsNewFuncionarioModalOpen, searchFuncionarioInput, setSearchFuncionarioInput,
  filtroCargo = '', setFiltroCargo = () => {}, cargosFuncionarios = [],
  setCurrentPaginaFuncionarios, funcionariosPaginados,
  handleEditFuncionario, handleDeleteFuncionario, renderPaginationFuncionarios,
  isLoading, bienesDependenciaCount = 0, bienesDependencia = []
}) {
  const [mostrarCedulas, setMostrarCedulas] = useState(false);
  const [cedulasReveladas, setCedulasReveladas] = useState(() => new Set());
  const [cedulaEnHover, setCedulaEnHover] = useState(null);
  const bienesPorFuncionario = useMemo(() => {
    const conteos = new Map();
    for (const bien of bienesDependencia) {
      for (const nombre of new Set([normalizeStr(bien.funcionario), normalizeStr(bien.funcionarioAlternativo)].filter(Boolean))) conteos.set(nombre, (conteos.get(nombre) || 0) + 1);
    }
    return conteos;
  }, [bienesDependencia]);
  const [actualizandoResponsables, setActualizandoResponsables] = useState(false);
  const ejecutarActualizacion = async () => {
    if (actualizandoResponsables) return;
    setActualizandoResponsables(true);
    try { await sincronizarBienesConPadron(); }
    finally { setActualizandoResponsables(false); }
  };
  const funcionariosVisibles = funcionariosPurosDependencia?.length || 0;
  return (
    <div className="module-screen staff-workspace flex flex-col flex-1 space-y-3.5 pb-6">

      {/* CABECERA DE SECCIÓN */}
      <div className="space-y-4">
        <section className="staff-hero rounded-panel border border-line bg-surface-1 p-4 shadow-card sm:p-6">
          <div className="staff-hero-content">
            <p className="mb-2 text-label font-extrabold uppercase tracking-[0.18em] text-brand-text">Directorio institucional</p>
            <PageHeader
              titulo={'Plantel de Funcionarios'}
              descripcion={<>Padrón de personal de <strong className="font-semibold text-content-1">{dependenciaActual}</strong>. Busca por nombre, cédula o cargo; edita los datos desde cada fila.</>}
              icono="fa-address-book"
              className="staff-page-header"
              contador={(
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums bg-surface-3 dark:bg-surface-1/10 text-content-2 dark:text-content-3 border border-line dark:border-white/10">
                    {funcionariosVisibles.toLocaleString('es-PY')} funcionarios
                  </span>
                  {Number.isFinite(bienesDependenciaCount) && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums bg-brand-soft text-brand-text border border-brand/15">
                      {bienesDependenciaCount.toLocaleString('es-PY')} bienes en la dependencia
                    </span>
                  )}
                </div>
              )}
            />
            <Toolbar className="mt-4">
  
            {/* Botones de Acción Principal */}
            <div className="flex flex-wrap items-center gap-2">
                <Button variante="subtle" tamano="md" icono="fa-rotate" cargando={actualizandoResponsables} onClick={ejecutarActualizacion} title="Actualizar los responsables de bienes usando el padrón">
                {actualizandoResponsables ? 'Actualizando responsables…' : 'Actualizar responsables'}
              </Button>
                <Button variante="subtle" tamano="md" icono="fa-file-excel" onClick={handleDownloadTemplateFuncionarios} title="Descargar el archivo modelo para importar funcionarios">
                Plantilla CSV
              </Button>
              <Button variante="subtle" tamano="md" icono="fa-file-import" onClick={() => fileInputFuncionariosRef.current?.click()} title="Importar lista de funcionarios desde CSV">
                Importar CSV
              </Button>
              {isAdmin && (
                <Button variante="subtle" tamano="md" icono="fa-location-dot" onClick={() => setIsUbicacionesModalOpen(true)} title="Gestionar catálogo de ubicaciones">
                  Ubicaciones
                </Button>
              )}
              <span className="hidden sm:block h-6 w-px bg-surface-3 dark:bg-surface-1/10 mx-1" />
              <Button variante="primary" tamano="md" icono="fa-user-plus" onClick={() => setIsNewFuncionarioModalOpen(true)} title="Registrar nuevo funcionario">
                  Nuevo funcionario
              </Button>
            </div>
  
            </Toolbar>
          </div>
        </section>

        {/* Barra de búsqueda del padrón */}
        <Card className="staff-filter-panel p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-sm font-bold text-content-1">Buscar en el padrón</h2><p className="mt-0.5 text-xs text-content-3">{funcionariosVisibles.toLocaleString('es-PY')} resultados en {dependenciaActual}</p></div>
            {(searchFuncionarioInput || filtroCargo) && <button type="button" onClick={() => { setSearchFuncionarioInput(''); setFiltroCargo(''); setCurrentPaginaFuncionarios(1); }} className="inline-flex h-9 items-center gap-2 rounded-control px-3 text-xs font-semibold text-brand-text hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"><i className="fa-solid fa-filter-circle-xmark" aria-hidden="true"/>Limpiar filtros</button>}
          </div>
          <div className="relative w-full">
            <i className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-content-3 text-sm pointer-events-none"></i>
            <input
              type="text"
              aria-label="Buscar funcionario por nombre, cargo o número de cédula"
              placeholder="Escribe nombre, cédula o cargo..."
              value={searchFuncionarioInput}
              onChange={(e) => {
                setSearchFuncionarioInput(e.target.value);
                setCurrentPaginaFuncionarios(1);
              }}
              className="w-full rounded-control border border-line bg-surface-2 h-11 pl-11 pr-11 text-sm font-medium text-content-1 placeholder:text-content-3 focus:border-brand focus:ring-2 focus:ring-brand/15 outline-none transition-all"
            />
            {searchFuncionarioInput && <button type="button" onClick={() => { setSearchFuncionarioInput(''); setCurrentPaginaFuncionarios(1); }} aria-label="Limpiar búsqueda de funcionarios" className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-content-3 transition hover:bg-surface-3 hover:text-content-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"><i className="fa-solid fa-xmark text-xs" aria-hidden="true" /></button>}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <FiltroCombo
              valor={filtroCargo}
              opciones={cargosFuncionarios}
              onElegir={valor => { setFiltroCargo(valor); setCurrentPaginaFuncionarios(1); }}
              etiquetaTodos="Todos los cargos"
              titulo="Filtrar funcionarios por cargo"
            />
            <button type="button" aria-pressed={mostrarCedulas} onClick={() => setMostrarCedulas(actual => !actual)} className="inline-flex h-10 items-center justify-center gap-2 rounded-control border border-line bg-surface-1 px-3 text-label font-semibold text-content-2 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
              <i className={`fa-solid ${mostrarCedulas ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" />
              {mostrarCedulas ? 'Ocultar cédulas' : 'Mostrar cédulas'}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-content-3">Las cédulas permanecen ocultas. Puedes revelar una sola al pasar el cursor o pulsar su número.</p>
        </Card>

      </div>

      {/* TABLA DE FUNCIONARIOS */}
      {isLoading ? (
        /* Durante la carga inicial se muestra el esqueleto en vez del estado
           vacío: "No hay funcionarios en esta dependencia" era falso mientras
           los datos aún no llegaban. */
        <SkeletonLoader />
      ) : (
      <div className="staff-table-panel flex-1 bg-surface-1 shadow-card border border-line rounded-panel flex flex-col overflow-hidden relative min-h-[450px]">
          <div className="flex-1 overflow-auto custom-scrollbar">
            <Table sinContenedor minWidth={false} className="min-w-full text-left border-collapse">
              <THead>
                <TRow className="text-[11px] font-bold text-content-3 dark:text-content-3 uppercase tracking-[0.14em]">
                  <TH className="py-4 pl-8 pr-4">Cédula de Identidad</TH>
                  <TH className="px-4 py-4 w-1/3">Nombre Completo</TH>
                  <TH className="px-4 py-4 w-1/3">Cargo Institucional</TH>
                  <TH className="relative py-4 pl-4 pr-8 text-right">Acciones</TH>
                </TRow>
              </THead>
              <TBody>
                {funcionariosPaginados.map((f, idx) => {
                  if (f.esSeparador) {
                      return (
                          <TRow key={`sep-${f.letra}-${idx}`}>
                              <TD colSpan="4" className="pt-5 pb-2 pl-8 pr-4">
  <div className="flex items-center gap-3" role="rowheader" aria-label={`Grupo ${f.letra}`}>
    <span className="text-label font-black uppercase tracking-[0.2em] text-content-3 dark:text-content-3">{f.letra}</span>
    <span className="h-px flex-1 bg-line dark:bg-line/70" />
  </div>
</TD>
                          </TRow>
                      );
                  }

                  const inicial = f.nombre ? f.nombre.charAt(0).toUpperCase() : 'F';

                  return (
                    <ContextMenuTarget
                      as={TRow}
                      key={f.id}
                      label={`Acciones del funcionario ${f.nombre || ''}`}
                      actions={[
                        { label: 'Editar funcionario', icon: 'fa-pen-to-square', onSelect: () => handleEditFuncionario(f) },
                        { label: 'Copiar cédula', icon: 'fa-copy', onSelect: () => navigator.clipboard?.writeText(String(f.cedula || '')) },
                        { label: isAdmin ? 'Eliminar funcionario' : 'Solicitar eliminación', icon: isAdmin ? 'fa-trash-can' : 'fa-paper-plane', danger: true, onSelect: () => handleDeleteFuncionario(f.id) }
                      ]}
                      className="hover:bg-surface-2/80 dark:hover:bg-surface-1/[0.03] transition-colors group"
                    >
                        <TD className="py-4 pl-8 pr-4 align-middle tabular-nums font-semibold text-content-1 dark:text-content-3 text-sm">
                            <button type="button" onClick={() => setCedulasReveladas(actual => { const siguiente = new Set(actual); if (siguiente.has(f.id)) siguiente.delete(f.id); else siguiente.add(f.id); return siguiente; })} onMouseEnter={() => setCedulaEnHover(f.id)} onMouseLeave={() => setCedulaEnHover(null)} aria-pressed={mostrarCedulas || cedulasReveladas.has(f.id)} aria-label={`${mostrarCedulas || cedulasReveladas.has(f.id) ? 'Ocultar' : 'Revelar'} cédula de ${f.nombre}`} title="Revelar u ocultar esta cédula" className="rounded-control px-2 py-1 text-left tabular-nums hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                              {mostrarCedulas || cedulasReveladas.has(f.id) || cedulaEnHover === f.id ? formatCI(f.cedula) : `••••${String(f.cedula || '').replace(/\D/g, '').slice(-2) || '••'}`}
                            </button>
                        </TD>
                        <TD className="px-4 py-4 align-middle">
                            <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-surface-3 dark:bg-surface-1/10 text-content-1 dark:text-zinc-200 font-bold text-xs">
                                    {inicial}
                                </div>
                                <span className="min-w-0"><span className="block font-bold text-content-1 dark:text-white text-sm">{f.nombre}</span><span className="block text-[11px] font-medium tabular-nums text-content-2">{(bienesPorFuncionario.get(normalizeStr(f.nombre)) || 0).toLocaleString('es-PY')} bienes a cargo</span></span>
                            </div>
                        </TD>
                        <TD className="px-4 py-4 align-middle">
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-surface-3 dark:bg-surface-1/10 text-content-2 dark:text-content-3">
                                {f.cargo || 'Funcionario'}
                            </span>
                        </TD>
                        <TD className="relative py-4 pl-4 pr-8 align-middle text-right">
                            <div className="flex items-center justify-end gap-1">
                                <button
                                    onClick={() => handleEditFuncionario(f)}
                                    className="h-8 w-8 flex items-center justify-center rounded-lg text-content-3 hover:text-content-1 hover:bg-surface-3 dark:hover:text-white dark:hover:bg-surface-1/10 transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-brand outline-none"
                                    title="Editar funcionario" aria-label="Editar funcionario"
                                >
                                    <i className="fa-solid fa-pen-to-square text-xs"></i>
                                </button>
                                <button
                                    onClick={() => handleDeleteFuncionario(f.id)}
                                    className="h-8 w-8 flex items-center justify-center rounded-lg text-content-3 hover:text-danger hover:bg-danger-soft dark:hover:text-rose-400 dark:hover:bg-rose-500/10 transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-500 outline-none"
                                    title={isAdmin ? 'Eliminar funcionario' : 'Solicitar eliminación al administrador'}
                                >
                                    <i className={`fa-solid ${isAdmin ? 'fa-trash-can' : 'fa-paper-plane'} text-xs`}></i>
                                </button>
                            </div>
                        </TD>
                    </ContextMenuTarget>
                  );
                })}
                {funcionariosPurosDependencia.length === 0 && (
                  <TRow>
                    <TD colSpan="4">
                        <EmptyState
                          icon={searchFuncionarioInput || filtroCargo ? 'fa-filter-circle-xmark' : 'fa-users-slash'}
                          titulo={searchFuncionarioInput || filtroCargo ? 'No hay coincidencias' : 'No hay funcionarios en esta dependencia'}
                          descripcion={searchFuncionarioInput || filtroCargo ? 'Prueba con otro nombre o cargo, o limpia los filtros.' : 'Registra el primero manualmente o importa el padrón desde un CSV.'}
                          accionLabel={searchFuncionarioInput || filtroCargo ? 'Limpiar filtros' : 'Registrar el primero'}
                          onAccion={() => {
                            if (searchFuncionarioInput || filtroCargo) { setSearchFuncionarioInput(''); setFiltroCargo(''); setCurrentPaginaFuncionarios(1); }
                            else setIsNewFuncionarioModalOpen(true);
                          }}
                        />
                    </TD>
                  </TRow>
                )}
              </TBody>
            </Table>
          </div>

          {renderPaginationFuncionarios()}
      </div>
      )}
    </div>
  );
}
