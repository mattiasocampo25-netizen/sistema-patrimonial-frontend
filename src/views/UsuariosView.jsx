// Vista de gestión de usuarios -solo admin- (extraída de App.jsx, Fase 4).
import { useMemo, useState } from 'react';
import { normalizeStr } from '../utils/helpers';
import { rolDesdeCargo } from '../utils/postgrest';
import SkeletonLoader from '../components/SkeletonLoader';
import { Badge, Button, EmptyState, PageHeader, Toolbar, Table, THead, TBody, TRow, TH, TD, IconButton } from '../components/ui';
const rolNormalizado = usuario => rolDesdeCargo(usuario?.cargo);

export default function UsuariosView({
  usuariosList, setUsuarioEditing, setIsUsuarioModalOpen,
  esDesarrollador, currentUser, setItemToDelete, isLoading
}) {
  const [busqueda, setBusqueda] = useState('');
  const [filtroRol, setFiltroRol] = useState('todos');
  const [pagina, setPagina] = useState(1);
  const porPagina = 10;
  const usuariosVisibles = useMemo(() => usuariosList.filter(u => {
    const textoUsuario = normalizeStr(`${u.username || ''} ${u.nombre || ''} ${u.cargo || ''} ${u.dependencia || ''}`).toLocaleLowerCase('es');
    const coincideTexto = textoUsuario.includes(normalizeStr(busqueda).toLocaleLowerCase('es'));
    const rol = rolNormalizado(u);
    const coincideRol = filtroRol === 'todos' || (filtroRol === 'admin' ? ['admin', 'dev'].includes(rol) : filtroRol === 'consulta' ? rol === 'inventory_viewer' : rol === 'user');
    return coincideTexto && coincideRol;
  }), [usuariosList, busqueda, filtroRol]);
  const paginas = Math.max(1, Math.ceil(usuariosVisibles.length / porPagina));
  const paginaActual = Math.min(pagina, paginas);
  const usuariosPagina = usuariosVisibles.slice((paginaActual - 1) * porPagina, paginaActual * porPagina);
  const totalAdministracion = usuariosList.filter(u => ['admin', 'dev'].includes(rolNormalizado(u))).length;
  const totalFuncionarios = usuariosList.filter(u => ['user', 'inventory_viewer'].includes(rolNormalizado(u))).length;
  return (
    <div className="module-screen users-workspace flex flex-col flex-1 space-y-3.5 pb-6">
      <section className="users-hero rounded-panel p-4 sm:p-6">
        <div className="users-hero-content">
          <p className="mb-2 text-label font-extrabold uppercase tracking-[0.18em] text-brand-text">Seguridad y acceso</p>
          <PageHeader
            titulo={'Gestión de Usuarios'}
            descripcion={'Gestión de cuentas y roles de acceso al sistema'}
            icono="fa-users-gear"
            className="users-page-header"
            contador={(
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums bg-surface-3 dark:bg-surface-1/10 text-content-2 dark:text-content-3 border border-line dark:border-white/10">
                {usuariosVisibles.length} / {usuariosList.length}
              </span>
            )}
          />
          <Toolbar className="users-actions mt-4">
          <Button variante="primary" tamano="md" icono="fa-user-plus" onClick={() => { setUsuarioEditing(null); setIsUsuarioModalOpen(true); }}>
            Nuevo Usuario
          </Button>
          </Toolbar>
          <div className="users-filter-row mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="sr-only" htmlFor="usuarios-search">Buscar usuarios</label>
            <input id="usuarios-search" value={busqueda} onChange={e => { setBusqueda(e.target.value); setPagina(1); }} placeholder="Buscar por nombre, usuario o dependencia…" className="h-10 w-full rounded-control border border-line bg-surface-2 px-3 text-sm text-content-1 outline-none focus:border-brand focus:ring-2 focus:ring-brand/15" />
            <div className="flex flex-wrap gap-1 rounded-control border border-line bg-surface-2 p-1" role="group" aria-label="Filtrar usuarios por rol">
              {[['todos', 'Todos'], ['admin', 'Administración'], ['funcionario', 'Funcionarios'], ['consulta', 'Consulta']].map(([id, label]) => <button key={id} type="button" aria-pressed={filtroRol === id} onClick={() => { setFiltroRol(id); setPagina(1); }} className={`min-h-8 rounded px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${filtroRol === id ? 'bg-surface-1 text-brand-text shadow-sm' : 'text-content-3 hover:bg-surface-1/60 hover:text-content-1'}`}>{label}</button>)}
            </div>
          </div>
        </div>
      </section>

      <section className="users-summary grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Resumen de cuentas">
        <div className="flex items-center gap-3.5 rounded-panel border border-line bg-surface-1 p-4 shadow-card"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text"><i className="fa-solid fa-users" aria-hidden="true" /></span><span className="min-w-0"><span className="block text-[11px] font-bold uppercase tracking-wider text-content-3">Cuentas registradas</span><strong className="mt-0.5 block text-2xl font-black tabular-nums text-content-1">{usuariosList.length.toLocaleString('es-PY')}</strong></span></div>
        <div className="flex items-center gap-3.5 rounded-panel border border-line bg-surface-1 p-4 shadow-card"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300"><i className="fa-solid fa-shield-halved" aria-hidden="true" /></span><span className="min-w-0"><span className="block text-[11px] font-bold uppercase tracking-wider text-content-3">Administración</span><strong className="mt-0.5 block text-2xl font-black tabular-nums text-content-1">{totalAdministracion.toLocaleString('es-PY')}</strong></span></div>
        <div className="flex items-center gap-3.5 rounded-panel border border-line bg-surface-1 p-4 shadow-card"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"><i className="fa-solid fa-user" aria-hidden="true" /></span><span className="min-w-0"><span className="block text-[11px] font-bold uppercase tracking-wider text-content-3">Usuarios operativos</span><strong className="mt-0.5 block text-2xl font-black tabular-nums text-content-1">{totalFuncionarios.toLocaleString('es-PY')}</strong></span></div>
      </section>

      <details className="users-guide group rounded-panel border border-line bg-surface-1 shadow-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3.5 text-sm font-semibold text-content-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand sm:px-5">
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-text" aria-hidden="true"><i className="fa-solid fa-book-open" /></span>
            <span><span className="block">Manual de cuentas y acceso</span><span className="mt-0.5 block text-xs font-normal text-content-3">Cómo vincular un perfil con su correo de autenticación</span></span>
          </span>
          <i className="fa-solid fa-chevron-down shrink-0 text-xs text-content-3 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-4 border-t border-line px-4 py-4 text-sm text-content-2 sm:grid-cols-3 sm:px-5">
          <section>
            <h2 className="font-bold text-content-1">1. Identidad</h2>
            <p className="mt-1.5 leading-relaxed">El <strong>usuario interno</strong> identifica el perfil y el correo de Auth identifica la cuenta de acceso. Ambos deben pertenecer a la misma persona.</p>
          </section>
          <section>
            <h2 className="font-bold text-content-1">2. Cambio de contraseña</h2>
            <p className="mt-1.5 leading-relaxed">La contraseña se administra en Supabase Auth. El administrador no debe crearla ni guardarla en esta tabla: el usuario la define desde el enlace de recuperación.</p>
          </section>
          <section>
            <h2 className="font-bold text-content-1">3. Si aparece un error</h2>
            <p className="mt-1.5 leading-relaxed">Verificá que el perfil exista y que su correo Auth esté asociado. No crees otro usuario ni borres la cuenta; corregí el vínculo y pedí un nuevo enlace.</p>
          </section>
        </div>
        <div className="border-t border-line bg-surface-2/60 px-4 py-3 text-xs text-content-3 sm:px-5">
          <strong className="text-content-2">Regla de seguridad:</strong> nunca cargues contraseñas en “Gestión de Usuarios”. Solo se gestionan nombre, rol, dependencia y la asociación con la cuenta Auth.
        </div>
      </details>

      {isLoading ? (
        /* Durante la carga inicial se muestra el esqueleto en vez del estado
           vacío: "Sin usuarios registrados" era falso mientras los datos
           aún no llegaban. */
        <SkeletonLoader />
      ) : (
      <div className="users-table-panel flex-1 bg-surface-1 border border-line rounded-panel flex flex-col overflow-hidden relative">
          <div className="flex-1 overflow-auto custom-scrollbar">
            <Table sinContenedor minWidth={false} className="min-w-[560px] text-left">
              <THead>
                <TRow className="text-[11px] font-bold text-content-2 dark:text-content-3 uppercase tracking-wider">
                  <TH className="py-3.5 pl-6 pr-4 w-1/3">Usuario y Nombre</TH>
                  <TH className="px-4 py-3.5 w-1/3">Rol de Sistema</TH>
                  <TH className="relative py-3.5 pl-4 pr-6 text-right"><span className="sr-only">Acciones</span></TH>
                </TRow>
              </THead>
              <TBody>
                {usuariosPagina.map(u => (
                  <TRow key={u.username} className="hover:bg-surface-2 dark:hover:bg-darkbg-hover/50 transition-colors border-b border-zinc-50 dark:border-line/30">
                      <TD className="py-3 pl-6 pr-4 align-middle">
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-3 dark:bg-surface-2 text-brand-text dark:text-brand font-bold text-sm border border-line/60 dark:border-line/60 shadow-sm">
                                {u.nombre ? u.nombre.charAt(0).toUpperCase() : 'U'}
                            </div>
                            <div>
                                <div className="font-semibold text-content-1 dark:text-white text-sm">{u.nombre}</div>
                                <div className="text-xs text-content-3 mt-0.5">@{u.username}</div>
                            </div>
                          </div>
                      </TD>
                      <TD className="px-4 py-3 align-middle">
                          {rolNormalizado(u) === 'dev'
                              ? <Badge tono="brand" icono="fa-code">Desarrollador</Badge>
                              : rolNormalizado(u) === 'admin'
                              ? <Badge tono="info" icono="fa-shield-halved">Administrador</Badge>
                              : rolNormalizado(u) === 'inventory_viewer'
                              ? <Badge tono="ok" icono="fa-eye">Consulta de inventario</Badge>
                              : <Badge icono="fa-user">Funcionario</Badge>
                          }
                      </TD>
                      <TD className="relative py-3 pl-4 pr-6 align-middle text-right">
                          <div className="flex items-center justify-end gap-1">
                            {rolNormalizado(u) === 'dev' && !esDesarrollador ? (
                                <IconButton titulo="Solo el Desarrollador gestiona esta cuenta" icono="fa-lock" variante="ghost" tamano="sm" disabled />
                            ) : (
                            <>
                            <IconButton titulo="Editar usuario" icono="fa-pen-to-square" variante="ghost" tamano="sm" onClick={() => { setUsuarioEditing(u); setIsUsuarioModalOpen(true); }} />
                            {u.username !== currentUser?.username && (
                                <IconButton titulo="Eliminar usuario" icono="fa-trash-can" variante="danger" tamano="sm" onClick={() => setItemToDelete({type:'usuario', username: u.username, cargo: u.cargo, item: u})} />
                            )}
                            </>
                            )}
                          </div>
                      </TD>
                  </TRow>
                ))}
                {usuariosVisibles.length === 0 && (
                  <TRow>
                    <TD colSpan="3">
                      <EmptyState
                        icon="fa-users-slash"
                        titulo={usuariosList.length === 0 ? 'Sin usuarios registrados' : 'Sin coincidencias'}
                        descripcion={usuariosList.length === 0 ? 'Crea el primer usuario del sistema.' : 'Prueba otra búsqueda o cambia el filtro de rol.'}
                      />
                    </TD>
                  </TRow>
                )}
              </TBody>
            </Table>
          </div>
          {usuariosVisibles.length > porPagina && (
            <nav aria-label="Paginación de usuarios" className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-content-2">
              <span>Mostrando {(paginaActual - 1) * porPagina + 1}–{Math.min(paginaActual * porPagina, usuariosVisibles.length)} de {usuariosVisibles.length}</span>
              <div className="flex items-center gap-2">
                <Button variante="secondary" tamano="sm" disabled={paginaActual <= 1} onClick={() => setPagina(p => Math.max(1, p - 1))}>Anterior</Button>
                <span aria-live="polite" className="tabular-nums">{paginaActual} / {paginas}</span>
                <Button variante="secondary" tamano="sm" disabled={paginaActual >= paginas} onClick={() => setPagina(p => Math.min(paginas, p + 1))}>Siguiente</Button>
              </div>
            </nav>
          )}
      </div>
      )}
    </div>
  );
}
