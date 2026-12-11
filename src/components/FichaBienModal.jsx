import Dialogo from './ui/Dialogo';
import React, { useEffect, useState } from 'react';
import { Button, IconButton, Badge } from './ui';
import { camposIncompletos } from '../utils/dataCompleteness';
import { supabase } from '../supabaseClient';
import { crearExpedienteAuditoria } from '../utils/expedienteAuditoria';
import { obtenerCambiosAuditoria, etiquetaCampoAuditoria, valorAuditoriaLegible } from '../utils/auditoriaPresentacion';
import ComponentesAuditCompare from './audit/ComponentesAuditCompare.jsx';

const TIPO_TONO = {
  alta: 'ok',
  asignacion: 'brand',
  traslado: 'warn',
  modificacion: 'neutral',
  baja: 'danger',
  otro: 'info',
};

const TIPO_ICONO = {
  alta: 'fa-plus',
  asignacion: 'fa-file-signature',
  traslado: 'fa-truck-fast',
  modificacion: 'fa-pen-to-square',
  baja: 'fa-flag',
  otro: 'fa-circle-info',
};

function normalizarComponentesFicha(valor) {
  if (typeof valor === 'string') {
    try { valor = JSON.parse(valor); } catch { valor = []; }
  }
  return Array.isArray(valor) ? valor : [];
}

const ETIQUETAS_FICHA = {
  hasQR: 'Código QR', updated_at: 'Última modificación', modificadoEn: 'Última modificación',
  creadoPor: 'Cargado por', fechaCarga: 'Cargado en el sistema', modificadoPor: 'Modificado por'
};
const etiquetaFicha = valor => ETIQUETAS_FICHA[valor] || String(valor || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, letra => letra.toUpperCase());

export default function FichaBienModal({ isOpen, onClose, bien, eventos, fc10List = [], fc11List = [], formatCurrency, formatDateText, onAgregarFoto, onEliminarFoto, subiendoFoto, esAdmin, STYLES, onVerEnInventario }) {
  const [fotoAmpliada, setFotoAmpliada] = useState(null);
  const [urlsFotosPrivadas, setUrlsFotosPrivadas] = useState({});
  const [qrFicha, setQrFicha] = useState('');
  const [exportandoExpediente, setExportandoExpediente] = useState(false);
  const [errorExpediente, setErrorExpediente] = useState('');
  const bienId = bien?.id;
  const bienRotulo = bien?.rotulo;
  const componentesBien = normalizarComponentesFicha(bien?.componentes);
  const fotos = bien?.fotos || [];
  const claveFotos = fotos.map(f => f.ruta || f.url || '').join('|');
  useEffect(() => {
    let vigente = true;
    const resolverFotos = async () => {
      const entradas = await Promise.all(fotos.map(async (foto) => {
        let ruta = foto.ruta;
        if (!ruta && foto.url) {
          try {
            const pathname = new URL(foto.url).pathname;
            const marca = '/fotos-bienes/';
            const indice = pathname.indexOf(marca);
            if (indice >= 0) ruta = decodeURIComponent(pathname.slice(indice + marca.length));
          } catch {}
        }
        if (!ruta) return [foto.ruta || foto.url || '', null];
        const { data, error } = await supabase.storage.from('fotos-bienes').createSignedUrl(ruta, 3600);
        return [foto.ruta || foto.url || '', error ? null : data?.signedUrl || null];
      }));
      if (vigente) setUrlsFotosPrivadas(Object.fromEntries(entradas));
    };
    if (isOpen && fotos.length) resolverFotos();
    else setUrlsFotosPrivadas({});
    return () => { vigente = false; };
  // `claveFotos` representa las rutas que deben solicitar URL temporal.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, bien?.id, claveFotos]);
  useEffect(() => {
    let vigente = true;
    if (!isOpen || (!bienId && !bienRotulo)) {
      setQrFicha('');
      return () => { vigente = false; };
    }
    const generarQR = async () => {
      try {
        const { default: QRCode } = await import('qrcode');
        const valor = bienId || bienRotulo || 'UNP';
        const origen = window.location.origin && !window.location.origin.includes('localhost')
          ? window.location.origin
          : 'https://sigep-inventario.vercel.app';
        const url = `${origen}/?id=${encodeURIComponent(valor)}`;
        const dataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 180 });
        if (vigente) setQrFicha(dataUrl);
      } catch {
        if (vigente) setQrFicha('');
      }
    };
    generarQR();
    return () => { vigente = false; };
  }, [isOpen, bienId, bienRotulo]);
  if (!isOpen || !bien) return null;
  const incompletos = camposIncompletos(bien);
  const eventoAlta = (eventos || []).find(evento => evento.tipo === 'alta' && evento.usuario);
  const eventoModificacion = (eventos || []).find(evento => evento.usuario && evento.tipo === 'modificacion');
  const fechaCargaBien = bien.fechaCarga || bien.created_at || eventoAlta?.fecha || null;
  const usuarioCargaBien = bien.creadoPor || eventoAlta?.usuario || null;
  const fechaModificacionBien = bien.modificadoEn || bien.updated_at || eventoModificacion?.fecha || fechaCargaBien;
  const usuarioModificacionBien = bien.modificadoPor || eventoModificacion?.usuario || usuarioCargaBien;
  const mostrarFechaHora = (valor) => {
    if (!valor) return 'Sin registro';
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? String(valor) : new Intl.DateTimeFormat('es-PY', { dateStyle: 'medium', timeStyle: 'short' }).format(fecha);
  };
  const descargarExpediente = async () => {
    if (exportandoExpediente) return;
    setExportandoExpediente(true);
    setErrorExpediente('');
    try {
      const fotosExpediente = await Promise.all(fotos.map(async (foto) => {
        let url = urlsFotosPrivadas[foto.ruta || foto.url];
        let ruta = foto.ruta;
        if (!ruta && foto.url) {
          try {
            const pathname = new URL(foto.url).pathname;
            const inicio = pathname.indexOf('/fotos-bienes/');
            if (inicio >= 0) ruta = decodeURIComponent(pathname.slice(inicio + '/fotos-bienes/'.length));
          } catch {}
        }
        if (!url && ruta) {
          const { data, error } = await supabase.storage.from('fotos-bienes').createSignedUrl(ruta, 3600);
          if (!error) url = data?.signedUrl || '';
        }
        return { url };
      }));
      const resultado = await crearExpedienteAuditoria({
        bien,
        eventos: eventos || [],
        fc10: bien.id == null ? [] : fc10List.filter(registro => String(registro.bienId) === String(bien.id)),
        fc11: bien.id == null ? [] : fc11List.filter(registro => String(registro.bienId) === String(bien.id)),
        fotos: fotosExpediente
      });
      const url = URL.createObjectURL(resultado.blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = resultado.filename;
      enlace.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      setErrorExpediente(error?.message || 'No se pudo generar el expediente.');
    } finally {
      setExportandoExpediente(false);
    }
  };
  const Dato = ({ label, value }) => (
    <div className="rounded-control bg-surface-2 dark:bg-surface-1/5 border border-line/60 dark:border-white/10 px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-content-3 dark:text-content-3">{label}</p>
      <p className="text-xs font-bold text-content-1 dark:text-white mt-0.5 truncate" title={String(value ?? '')}>{value || '-'}</p>
    </div>
  );

  return (
    <Dialogo className={`${STYLES.modalOverlay} ficha-bien-overlay`} onCerrar={onClose}>
      <div className={STYLES.modalContent + " ficha-bien-dialog max-w-3xl"} onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center px-6 py-5 border-b border-line dark:border-zinc-800/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-card bg-surface-2 dark:bg-surface-1/5 text-content-1 dark:text-content-1">
              <i className="fa-solid fa-id-card text-lg"></i>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-content-1 dark:text-white tracking-tight font-mono">
                  {bien.rotulo || 'S/R'}
                </h2>
                {bien.estadoConservacion && (
                  <Badge tono={bien.estadoConservacion === 'De Baja' ? 'danger' : 'ok'} icono={bien.estadoConservacion === 'De Baja' ? 'fa-triangle-exclamation' : 'fa-check'}>
                    {bien.estadoConservacion}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-content-3 dark:text-content-3 mt-0.5 truncate" title={bien.descripcion}>{bien.descripcion || 'Sin descripción'}</p>
            </div>
            <div className="text-right shrink-0 hidden sm:block">
              <p className="text-[10px] font-bold uppercase tracking-widest text-content-3 dark:text-content-3">Valor</p>
              <p className="text-base font-black tabular-nums text-content-1 dark:text-white">Gs. {formatCurrency(bien.valorUnitario || '0')}</p>
            </div>
          </div>
          <IconButton titulo="Cerrar" icono="fa-xmark" variante="ghost" tamano="sm" onClick={onClose} />
        </div>

        <div className="ficha-bien-contenido space-y-5 overflow-y-auto p-4 custom-scrollbar sm:p-6">
          {incompletos.length > 0 && (
            <section aria-label="Datos incompletos del bien" className="rounded-card border border-warn/25 bg-warn-soft px-4 py-3.5">
              <div className="flex items-start gap-3">
                <i className="fa-solid fa-circle-exclamation mt-0.5 text-warn" aria-hidden="true" />
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-warn">Faltan {incompletos.length} datos por completar</h3>
                  <p className="mt-1 text-label leading-relaxed text-content-2">{incompletos.map(etiquetaFicha).join(' · ')}</p>
                </div>
              </div>
            </section>
          )}
          <section className="rounded-card border border-line bg-surface-1 p-4" aria-label="Registro y últimas modificaciones">
            <div className="mb-3 flex items-center gap-2"><i className="fa-solid fa-clock-rotate-left text-brand-text" aria-hidden="true" /><h3 className="text-xs font-extrabold text-content-1">Registro del bien</h3></div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Dato label="Cargado en el sistema" value={mostrarFechaHora(fechaCargaBien)} />
              <Dato label="Cargado por" value={usuarioCargaBien || 'Usuario no identificado'} />
              <Dato label="Última modificación" value={mostrarFechaHora(fechaModificacionBien)} />
              <Dato label="Modificado por" value={usuarioModificacionBien || 'Sin dato de auditoría'} />
            </div>
          </section>
          {String(bien.observaciones || '').trim() && (
            <section aria-label="Observaciones del bien" className="rounded-card border border-amber-300 bg-amber-50 p-4 dark:border-amber-400/30 dark:bg-amber-400/10">
              <h3 className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /> Observación del bien
              </h3>
              <p className="mt-2 max-h-56 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words text-sm leading-relaxed text-amber-950 custom-scrollbar dark:text-amber-100">{bien.observaciones}</p>
              <p className="mt-3 border-t border-amber-300/60 pt-2 text-[10px] text-amber-900/75 dark:border-amber-300/20 dark:text-amber-100/70">{usuarioModificacionBien ? `Último cambio del registro por ${usuarioModificacionBien}` : 'Nota registrada en el inventario'}{fechaModificacionBien ? ` · ${mostrarFechaHora(fechaModificacionBien)}` : ''}</p>
            </section>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <Dato label="Cuenta" value={[bien.cuenta, bien.subcuenta, bien.analitico1, bien.analitico2].filter(Boolean).join('.')} />
            <Dato label="Adquisición" value={bien.fechaAdquisicion ? formatDateText(bien.fechaAdquisicion) : null} />
            <Dato label="Vida útil" value={bien.vidaUtil ? `${bien.vidaUtil} años` : null} />
            <Dato label="Ubicación" value={bien.ubicacion} />
            <Dato label="Responsable" value={bien.funcionario} />
            {bien.funcionarioAlternativo && <Dato label="Responsable alternativo · sin FC-10 propio" value={bien.funcionarioAlternativo} />}
            <Dato label="Dependencia" value={bien.dependencia} />
          </div>

          {componentesBien.length > 0 && (
            <section className="rounded-card border border-brand/20 bg-brand-soft/20 p-4" aria-label="Piezas y conjuntos del bien">
              <div className="mb-3 flex items-center gap-2"><i className="fa-solid fa-cubes-stacked text-brand-text" aria-hidden="true" /><h3 className="text-xs font-extrabold text-content-1">Piezas y conjuntos · {componentesBien.length}</h3></div>
              <div className="grid gap-2 sm:grid-cols-2">{componentesBien.map((componente, indice) => <article key={componente.id || `${componente.nombre}-${indice}`} className="rounded-control border border-line bg-surface-1 p-3">
                <p className="text-xs font-bold text-content-1">{componente.nombre || `Pieza ${indice + 1}`} <span className="font-semibold text-content-3">× {componente.cantidad || 1}</span></p>
                <p className="mt-1.5 text-[10px] leading-relaxed text-content-2"><i className="fa-solid fa-location-dot mr-1 text-danger" aria-hidden="true" />{componente.ubicacion || bien.ubicacion || 'Sin ubicación'}<br /><i className="fa-solid fa-user-check mr-1 text-ok" aria-hidden="true" />{componente.funcionario || bien.funcionario || 'Sin funcionario'}</p>
                {componente.observaciones && <p className="mt-2 whitespace-pre-wrap break-words border-t border-line pt-2 text-[10px] leading-relaxed text-content-2"><b>Observación:</b> {componente.observaciones}</p>}
              </article>)}</div>
            </section>
          )}

          <section className="ficha-bien-qr flex items-center gap-4 rounded-card border border-line bg-surface-2 p-4" aria-label="Código QR del bien">
            {qrFicha ? <img src={qrFicha} alt={`Código QR del bien ${bien.rotulo || ''}`} className="h-24 w-24 shrink-0 rounded-lg bg-white p-1 print:h-28 print:w-28" /> : <span className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-content-3"><i className="fa-solid fa-qrcode text-2xl" aria-hidden="true" /></span>}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-content-1">Ficha del bien · QR</h3>
              <p className="mt-1 break-all text-xs text-content-2">Rótulo: {bien.rotulo || 'Sin rótulo'}</p>
              <p className="mt-1 text-[11px] text-content-3">El código permite localizar este registro desde el sistema.</p>
            </div>
          </section>

          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-content-3 dark:text-content-3">
                Evidencia fotográfica · {(bien.fotos || []).length}/5
              </p>
              {esAdmin && <label
                className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-control text-xs font-bold motion cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${subiendoFoto ? 'opacity-50 pointer-events-none bg-surface-3 dark:bg-surface-1/10 text-content-3' : 'bg-brand text-content-inverse hover:bg-brand-hover dark:bg-brand dark:hover:bg-brand-hover shadow-sm'}`}
                title="Tomar o subir foto del estado físico"
              >
                <i className={`fa-solid ${subiendoFoto ? 'fa-circle-notch fa-spin' : 'fa-camera'}`}></i>
                {subiendoFoto ? 'Subiendo...' : 'Agregar foto'}
                <input
                  type="file" accept="image/*" capture="environment" className="hidden"
                  disabled={subiendoFoto}
                  onChange={(e) => { if (e.target.files?.[0]) onAgregarFoto(e.target.files[0]); e.target.value = ''; }}
                />
              </label>}
            </div>
            {(bien.fotos || []).length === 0 ? (
              <p className="text-xs text-content-3 font-medium rounded-card border border-dashed border-line dark:border-zinc-800 p-5 text-center">
                Sin fotos. Agrega la primera como evidencia del estado físico.
              </p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {(bien.fotos || []).map((f, i) => (
                  <div key={f.url || i} className="relative group/foto rounded-control overflow-hidden border border-line dark:border-zinc-800 bg-surface-3 dark:bg-surface-1/5 aspect-square">
                    <IconButton titulo="Ampliar foto" icono="fa-expand" variante="ghost" tamano="sm" onClick={() => setFotoAmpliada(urlsFotosPrivadas[f.ruta || f.url] || null)} disabled={!urlsFotosPrivadas[f.ruta || f.url]} className="w-full h-full absolute inset-0 bg-surface-1/30 dark:bg-white/5" />
                    {urlsFotosPrivadas[f.ruta || f.url] ? <img src={urlsFotosPrivadas[f.ruta || f.url]} alt={`Foto ${i + 1} del bien`} loading="lazy" decoding="async" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <div className="flex h-full items-center justify-center text-content-3"><i className="fa-solid fa-lock" aria-label="Foto privada" /></div>}
                    {esAdmin && (
                      <IconButton
                        titulo="Eliminar foto"
                        icono="fa-xmark"
                        variante="danger"
                        tamano="xs"
                        onClick={() => onEliminarFoto(f)}
                        className="absolute top-1 right-1 h-6 w-6 flex opacity-90 sm:opacity-0 sm:group-hover/foto:opacity-100 focus:opacity-100"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-content-3 dark:text-content-3 mb-3">
              Trazabilidad · {eventos.length} evento{eventos.length === 1 ? '' : 's'}
            </p>
            {eventos.length === 0 ? (
              <div className="text-center rounded-card border border-dashed border-line dark:border-zinc-800 p-6">
                <i className="fa-solid fa-timeline text-xl text-content-3 dark:text-content-2 mb-2"></i>
                <p className="text-xs text-content-3 font-semibold">Sin movimientos registrados para este bien.</p>
              </div>
            ) : (
              <ol className="relative ml-2 border-l-2 border-line dark:border-white/10">
                {eventos.map((ev, i) => {
                  const tono = TIPO_TONO[ev.tipo] || TIPO_TONO.otro;
                  const icono = TIPO_ICONO[ev.tipo] || TIPO_ICONO.otro;
                  return (
                    <li key={i} className="relative pl-6 pb-5 last:pb-1">
                      <span className="absolute -left-[7px] top-2 h-3 w-3 rounded-full bg-surface-3 ring-4 ring-surface-1"></span>
                      <div className="rounded-card border border-line dark:border-white/10 bg-surface-2/60 dark:bg-surface-1/[0.03] px-3.5 py-3 hover:border-line dark:hover:border-white/20 transition-colors">
                        <div className="flex items-center gap-2.5">
                          <Badge tono={tono} icono={icono} className="shrink-0">
                            {ev.titulo}
                          </Badge>
                          <span className="shrink-0 text-[10px] font-bold tabular-nums uppercase tracking-wider text-content-3 dark:text-content-3 bg-surface-1 dark:bg-surface-1/5 border border-line/70 dark:border-white/10 rounded-lg px-2 py-0.5">
                            {ev.fechaFmt || ev.fecha || ''}
                          </span>
                        </div>
                        {ev.detalle && <p className="text-xs text-content-3 dark:text-content-3 mt-2 leading-relaxed pl-[38px]">{ev.detalle}</p>}
                        {ev.usuario && <p className="text-[10px] font-semibold text-content-3 mt-2 pl-[38px]">Registrado por {ev.usuario}</p>}
                        {(ev.auditRow ? obtenerCambiosAuditoria(ev.auditRow) : []).length > 0 && <details className="mt-2 pl-[38px]">
                          <summary className="cursor-pointer text-[10px] font-bold text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">Comparar antes y después</summary>
                          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                            {obtenerCambiosAuditoria(ev.auditRow).map((cambio) => cambio.campoOriginal === 'componentes'
                              ? <div key={cambio.campo} className="sm:col-span-2"><ComponentesAuditCompare antes={cambio.antes} despues={cambio.despues} /></div>
                              : <div key={cambio.campo} className="rounded-control border border-line bg-surface-1 p-2.5">
                                <p className="mb-1 text-[9px] font-black uppercase tracking-wider text-content-3">{etiquetaCampoAuditoria(cambio.campo)}</p>
                                <p className="break-words text-[10px] text-content-2"><span className="font-bold">Antes:</span> {valorAuditoriaLegible(cambio.antes, cambio.campo)}</p>
                                <p className="break-words text-[10px] text-content-1"><span className="font-bold">Después:</span> {valorAuditoriaLegible(cambio.despues, cambio.campo)}</p>
                              </div>)}
                          </div>
                        </details>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>

        <div className="ficha-bien-footer flex justify-end gap-2 px-6 py-5 border-t border-line dark:border-zinc-800/80 shrink-0">
          {onVerEnInventario && (
            <Button variante="subtle" tamano="md" icono="fa-boxes-stacked" onClick={() => onVerEnInventario(bien)}>
              Ver en inventario
            </Button>
          )}
          <Button variante="subtle" tamano="md" icono={exportandoExpediente ? 'fa-spinner fa-spin' : 'fa-file-zipper'} onClick={descargarExpediente} disabled={exportandoExpediente} className="no-print">
            {exportandoExpediente ? 'Preparando expediente…' : 'Descargar expediente'}
          </Button>
          <Button variante="subtle" tamano="md" icono="fa-print" onClick={() => window.print()} className="no-print">
            Imprimir ficha
          </Button>
          <Button variante="primary" tamano="md" onClick={onClose}>
            Cerrar
          </Button>
        </div>
        {errorExpediente && <p role="alert" className="no-print border-t border-danger/20 bg-danger-soft px-6 py-3 text-xs font-semibold text-danger">{errorExpediente}</p>}
      </div>
      {fotoAmpliada && (
        <div className="fixed inset-0 z-[600] flex items-center justify-center p-4 bg-surface-1/90 backdrop-blur-xl animate-fade-in" onClick={() => setFotoAmpliada(null)}>
          <img src={fotoAmpliada} alt="Foto ampliada del bien" className="max-h-[90dvh] max-w-full rounded-panel shadow-2xl object-contain" />
          <IconButton titulo="Cerrar" icono="fa-xmark" variante="ghost" tamano="sm" onClick={() => setFotoAmpliada(null)} className="absolute top-4 right-4 bg-surface-1 text-content-1 border border-line shadow-lg" />
        </div>
      )}
    </Dialogo>
  );
}
