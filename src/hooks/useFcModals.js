import { useState, useRef } from 'react';
import { supabase } from '../supabaseClient';
import localforage from 'localforage';
import { conSello } from '../services/syncBienes';
import { normalizeStr, formatDateText, formatCurrency, getEstadoAbbr, generateId } from '../utils/helpers';
import { numeroALetras } from '../utils/numeroLetras';
import { extraerCodigoQR } from '../utils/qr';
import { ESTADOS_FC10, ESTADO_NUEVO_FC10, estadoInicialFC10, pendienteDeFirma, registrarFirma, registrarAmbasFirmas, habilitaFC10EnBien, ESTADO_INFO, esFC10Legado, iniciarTramiteFC10 } from '../utils/fc10Firmas';
import { registrarAuditoria } from '../services/auditService';
import { aplanarImagen, guardarPDF } from '../utils/pdfSanear';
import { enqueueOfflineAction, esFalloDeConexion } from '../services/offlineSyncService';
import { detectarCambios, detectarConflictos, fusionarSobreFresco, describirCampos } from '../services/escrituraSegura';
import { FORMATO_PDF } from '../constants/appConstants';
import { componentesDe, coincideBienOPieza, piezasCoincidentes } from '../utils/componentesInventario';
import { rolDesdeCargo } from '../utils/postgrest';

// Normalización de rótulo para comparar bienes. Vive a nivel de módulo porque
// la usan dos guardados distintos (saveBien y saveFC04); antes estaba definida
// dentro de saveBien y saveFC04 la referenciaba sin verla definida, lo que
// tiraba ReferenceError al guardar un FC-04 con bienes.
const normRotulo = (v) => String(v ?? '').trim().toLowerCase();

// Modales de fichas y formularios: apertura, guardado y borrado
// (extraído de App.jsx, Fase 6). Último dominio del split.
//
// Parámetros:
// - notify: addToast estable. setIsProcessing: indicador global.
// - Datos: bienes, setBienes, fc10List, fc11List, fc04List, dependenciaActual,
//   currentUser, isAdmin, esDesarrollador.
// - Filtros/navegación: clearAllFilters, setSearchTerm, setSearchInput,
//   setActiveTab, setCurrentPage.
// - Cross-hooks: agregarCodigoConteo (auditoría), cargarNotificaciones (sync).
// - Registrar auditoría y sellos se importan directo.
export function useFcModals({
  notify, setIsProcessing, _appLogo,
  bienes, setBienes, filteredBienes, fc10List, _fc11List, _fc04List,
  dependenciaActual, _funcionariosConDatos,
  currentUser, isAdmin, esDesarrollador,
  clearAllFilters, setSearchTerm, setSearchInput, setActiveTab, _setCurrentPage,
  agregarCodigoConteo, cargarNotificaciones,
  setIsScannerOpen, setDependenciaActual, setNotificaciones, setFc10List,
  setFc11List, setFc04List, setFuncionariosPadron, setUsuariosList,
  itemToDelete, setItemToDelete, motivoSolicitudBaja, setMotivoSolicitudBaja, _setPendingCSVImport,
  funcionariosPadron, notificaciones, estructurasDB, setEstructurasDB,
  setFichaBien, setEventosAuditFicha,
  resolveLogoImg: _resolveLogoImg,
  onBienGuardado
}) {
  // resolveLogoImg se define después en App: wrapper perezoso anti-TDZ.
  const resolveLogoImg = (...a) => _resolveLogoImg(...a);
  const [isSaving, setIsSaving] = useState(false);
  const [isBulkQR, setIsBulkQR] = useState(false);
  const [qrTargetBien, setQrTargetBien] = useState(null);
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [isBienModalOpen, setIsBienModalOpen] = useState(false);
  const [bienEditing, setBienEditing] = useState(null);
  const bienFormRef = useRef(null);
  const [isFC10ModalOpen, setIsFC10ModalOpen] = useState(false);
  const [fc10TargetBien, setFc10TargetBien] = useState(null);
  const [fc10Editing, setFc10Editing] = useState(null);
  const [isFC11ModalOpen, setIsFC11ModalOpen] = useState(false);
  const [fc11TargetBien, setFc11TargetBien] = useState(null);
  const [fc11Editing, setFc11Editing] = useState(null);
  const [fc11FormNumber, setFc11FormNumber] = useState('');
  const [isFC04ModalOpen, setIsFC04ModalOpen] = useState(false);
  const [fc04Editing, setFc04Editing] = useState(null);
  const [fc04Items, setFc04Items] = useState([]);
  const [fc04SinMovimiento, setFc04SinMovimiento] = useState(false);
  const [isFC03ModalOpen, setIsFC03ModalOpen] = useState(false);
  const [fc03Config, setFc03Config] = useState({ tipoFiltro: 'general', filtroValor: '', lugar: 'Pilar' });
  const [fc03FuncionarioTexto, setFc03FuncionarioTexto] = useState('');
  const [showFC03FuncDropdown, setShowFC03FuncDropdown] = useState(false);
  const [isUsuarioModalOpen, setIsUsuarioModalOpen] = useState(false);
  const [usuarioEditing, setUsuarioEditing] = useState(null);
  const [confirmBackupModal, setConfirmBackupModal] = useState(false);
  const [resolucionBaja, setResolucionBaja] = useState(null);
  const [motivoResolucion, setMotivoResolucion] = useState('');
  const fileInputRef = useRef(null);
  const [showUnsavedChangesModal, setShowUnsavedChangesModal] = useState(false);
  const [scanParaConteo, setScanParaConteo] = useState(false);
  const [modoCampo, setModoCampo] = useState(() => { try { return localStorage.getItem('qr_modo_campo') === '1'; } catch { return false; } });
  const [ultimoEscaneo, setUltimoEscaneo] = useState(null);
  const borradoPendiente = useRef(null);
  const ejecutarBorradoPendiente = async () => {
    const plan = borradoPendiente.current;
    borradoPendiente.current = null;
    if (!plan) return;
    try {
      const res = await plan.remoto();
      if (res && res.error) throw res.error;
    } catch {
      plan.revertir();
      notify('No se pudo completar. Se restauró el registro.', 'error');
    }
  };
  const programarBorrado = (plan) => {
    if (borradoPendiente.current) ejecutarBorradoPendiente();
    plan.aplicar();
    setItemToDelete(null);
    setMotivoSolicitudBaja('');
    borradoPendiente.current = plan;
    notify(plan.etiqueta, 'success', {
      duration: 6000,
      action: {
        label: 'Deshacer',
        onClick: () => {
          if (borradoPendiente.current !== plan) return;
          borradoPendiente.current = null;
          plan.revertir();
          notify('Acción deshecha.', 'info');
        }
      }
    });
    setTimeout(() => { if (borradoPendiente.current === plan) ejecutarBorradoPendiente(); }, 6000);
  };

  const openFichaBien = async (bien) => {
    if (!bien) return;
    setFichaBien(bien);
    setEventosAuditFicha([]);
    try {
      const eventos = [];
      for (let desde = 0; ; desde += 500) {
        const { data, error } = await supabase.from('auditoria').select('*')
          .eq('bienid', bien.id).order('fecha', { ascending: false})
          .range(desde, desde + 499);
        if (error) throw error;
        eventos.push(...(data || []));
        if (!data || data.length < 500) break;
      }
      setEventosAuditFicha(eventos);
    } catch {}
  };

  const openFC03Modal = () => {
      setFc03Config({ tipoFiltro: 'general', filtroValor: '', lugar: 'Pilar' });
      setFc03FuncionarioTexto('');
      setShowFC03FuncDropdown(false);
      setIsFC03ModalOpen(true);
  };

  const executeGenerateFC03 = (selectedIds = null) => {
    if (!window.jspdf || typeof window.jspdf.jsPDF.API.autoTable !== 'function') return notify("Cargando librerías PDF...", "warning");
    
    const idsSeleccionados = Array.isArray(selectedIds) ? new Set(selectedIds) : null;
    // Una selección puede incluir bienes que ya no coinciden con la búsqueda
    // activa. Para FC-03 se resuelve contra el inventario completo de la
    // dependencia; la selección se conserva entre páginas y filtros.
    let bienesToPrint = (idsSeleccionados
      ? bienes.filter(b => normalizeStr(b.dependencia) === normalizeStr(dependenciaActual) && idsSeleccionados.has(b.id))
      : filteredBienes
    ).filter(b => b.estadoConservacion !== 'De Baja');
    
    let repText = idsSeleccionados ? 'SELECCIÓN DE ACTIVOS' : "INVENTARIO GENERAL";
    let funcText = "TODOS LOS RESPONSABLES";

    if (!idsSeleccionados && fc03Config.tipoFiltro === 'ubicacion' && fc03Config.filtroValor) {
        bienesToPrint = bienesToPrint.filter(b => coincideBienOPieza(b, 'ubicacion', fc03Config.filtroValor));
        repText = fc03Config.filtroValor.toUpperCase();
    } else if (!idsSeleccionados && fc03Config.tipoFiltro === 'funcionario' && fc03Config.filtroValor) {
        bienesToPrint = bienesToPrint.filter(b => coincideBienOPieza(b, 'funcionario', fc03Config.filtroValor));
        funcText = fc03Config.filtroValor.toUpperCase();
        const bienRef = bienesToPrint.find(b => b.ubicacion);
        if (bienRef) repText = bienRef.ubicacion.toUpperCase();
    }

    if (bienesToPrint.length === 0) return notify("No se encontraron bienes activos para los filtros aplicados.", "warning");
    setIsProcessing({ active: true, text: 'Generando Reporte Oficial FC-03...' }); 
    const todayStr = new Date().toLocaleDateString('es-PY');
    
    setTimeout(async () => {
      try {
        const { jsPDF } = window.jspdf; 
        const doc = new jsPDF('l', 'mm', FORMATO_PDF); 
        const pageWidth = doc.internal.pageSize.width; 
        const pageHeight = doc.internal.pageSize.height;
        const logoImg = await resolveLogoImg(dependenciaActual);
  // Aplanado antes del autoTable: didDrawPage es un callback sincrono y ahi
  // no se puede esperar. Ademas, sin reducirlo el PDF se iba en 16 MB.
  const logoPlano = await aplanarImagen(logoImg); 

        let totalValor = 0;
        
        const tableRows = bienesToPrint.map(b => {
            const campoFiltro = !idsSeleccionados && fc03Config.filtroValor && ['ubicacion', 'funcionario'].includes(fc03Config.tipoFiltro) ? fc03Config.tipoFiltro : '';
            const soloPiezas = campoFiltro && normalizeStr(b[campoFiltro] || '') !== normalizeStr(fc03Config.filtroValor);
            const piezas = campoFiltro ? piezasCoincidentes(b, campoFiltro, fc03Config.filtroValor) : componentesDe(b);
            const valor = soloPiezas ? 0 : (parseInt(String(b.valorUnitario).replace(/\D/g, ''), 10) || 0);
            totalValor += valor;
            const detalleComponentes = piezas.map(componente => {
                const cantidad = Math.max(1, Number.parseInt(componente.cantidad, 10) || 1);
                const ubicacion = componente.ubicacion || b.ubicacion || 'Ubicación del bien';
                const funcionario = componente.funcionario || b.funcionario || 'Encargado del bien';
                return `${componente.nombre || 'Componente'} ×${cantidad} · ${ubicacion} · ${funcionario}${componente.observaciones ? ` · ${componente.observaciones}` : ''}`;
            }).join('\n');
            const descripcionFC03 = [b.descripcion || '', soloPiezas && `Bien principal en ${b.ubicacion || 'ubicación no indicada'}. Valor del conjunto no incluido en este filtro.`, detalleComponentes && `Componentes${soloPiezas ? ' en este filtro' : ''}:\n${detalleComponentes}`].filter(Boolean).join('\n');
            return [
                b.cuenta || '', b.subcuenta || '', b.analitico1 || '', b.analitico2 || '', 
                descripcionFC03, soloPiezas ? [...new Set(piezas.map(p => p.ubicacion || b.ubicacion || '-'))].join('\n') : b.ubicacion || '-', soloPiezas ? [...new Set(piezas.map(p => p.funcionario || b.funcionario || 'Sin asignar'))].join('\n') : b.funcionario || 'Sin Asignar',
                formatDateText(b.fechaAdquisicion) || '', b.rotulo || 'S/Rótulo', '1', 
                soloPiezas ? '—' : formatCurrency(valor), soloPiezas ? '—' : formatCurrency(valor), 'C', getEstadoAbbr(b.estadoConservacion), '', String(b.observaciones || '').trim()
            ];
        });

        // Número a letras: helper puro en utils/numeroLetras (Fase 1).
        const strTotal = formatCurrency(totalValor);
        
        tableRows.push([
            { content: 'TOTAL', colSpan: 10, styles: { halign: 'right', fontStyle: 'bold' } },
            { content: strTotal, styles: { halign: 'right', fontStyle: 'bold' } },
            { content: strTotal, styles: { halign: 'right', fontStyle: 'bold' } },
            { content: '', colSpan: 4 }
        ]);
        tableRows.push([
            { content: 'TOTAL GENERAL', colSpan: 10, styles: { halign: 'right', fontStyle: 'bold' } },
            { content: strTotal, styles: { halign: 'right', fontStyle: 'bold' } },
            { content: strTotal, styles: { halign: 'right', fontStyle: 'bold' } },
            { content: '', colSpan: 4 }
        ]);
        tableRows.push([
            { content: `SON GUARANIES: ${String(numeroALetras(totalValor) || '').toLowerCase()}`, colSpan: 16, styles: { fontStyle: 'bold', halign: 'left', cellPadding: 2 } }
        ]);
        
        doc.autoTable({ 
            startY: 72, 
            margin: { top: 72, bottom: 35, left: 10, right: 10 }, 
            theme: 'grid', 
            head: [
                [
                    { content: 'CUENTA', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                    { content: 'SUB\nCTA', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                    { content: 'ESPECIFICACIÓN', colSpan: 2, styles: { halign: 'center' } },
                    { content: 'DESCRIPCIÓN', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                    { content: 'UBICACIÓN', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                    { content: 'FUNCIONARIO', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                    { content: 'EN REGISTROS Y/O DOCUMENTO', colSpan: 5, styles: { halign: 'center' } },
                    { content: 'INVENTARIO\nFÍSICO', colSpan: 2, styles: { halign: 'center' } },
                    { content: 'DIFERENCIA', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                    { content: 'OBS.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
                ],
                [
                    { content: 'An. 1', styles: { halign: 'center' } },
                    { content: 'An. 2', styles: { halign: 'center' } },
                    { content: 'FECHA\nADQUISICIÓN', styles: { halign: 'center' } },
                    { content: 'ROTULADO', styles: { halign: 'center' } },
                    { content: 'CANT.', styles: { halign: 'center' } },
                    { content: 'VALOR\nUNIT.', styles: { halign: 'center' } },
                    { content: 'VALOR\nTOTAL', styles: { halign: 'center' } },
                    { content: 'BIENES', styles: { halign: 'center' } },
                    { content: 'ESTADO', styles: { halign: 'center' } }
                ]
            ], 
            body: tableRows, rowPageBreak: 'avoid',
            styles: { fontSize: 6, cellPadding: 1, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.15 }, 
            columnStyles: { 14: { cellWidth: 13 }, 15: { cellWidth: 30, overflow: 'linebreak' } },
            headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center', textColor: [0,0,0], lineWidth: 0.3 }, 
            didDrawPage: function(_data) {
                doc.addImage(logoPlano, 'PNG', 12, 6, 18, 18); 
                doc.setFont("helvetica", "bold"); doc.setFontSize(12); 
                doc.text("UNIVERSIDAD NACIONAL DE PILAR", pageWidth / 2, 11, { align: 'center' }); 
                doc.setFontSize(9.5); 
                doc.text("DEPARTAMENTO DE BIENES PATRIMONIALES", pageWidth / 2, 16, { align: 'center' }); 
                doc.setFontSize(10.5); 
                doc.text("INVENTARIO DE BIENES DE USO (FC-03)", pageWidth / 2, 22, { align: 'center' }); 
                
                doc.setFontSize(8); doc.setFont("helvetica", "bold");
                doc.text("F.C. - 03", 10, 29);
                
                doc.setDrawColor(0); doc.setLineWidth(0.2);
                doc.rect(10, 31, pageWidth - 20, 39); 
                
                doc.line(10, 38.6, 140, 38.6);
                doc.line(10, 46.2, 140, 46.2);
                doc.line(10, 53.8, 140, 53.8);
                doc.line(10, 61.4, 140, 61.4);
                
                doc.line(195, 37.5, pageWidth - 10, 37.5); 
                doc.line(195, 43.5, pageWidth - 10, 43.5); 
                doc.line(195, 49.5, pageWidth - 10, 49.5); 
                doc.line(195, 55.5, pageWidth - 10, 55.5); 

                doc.line(42, 31, 42, 70); 
                doc.line(140, 31, 140, 70); 
                doc.line(195, 31, 195, 70); 
                doc.line(235, 55.5, 235, 70); 

                doc.setFontSize(7.5); doc.setFont("helvetica", "bold");
                doc.text("ENTIDAD", 12, 35.5);
                doc.text("UNIDAD JERÁRQUICA", 12, 43.1);
                doc.text("REPARTICIÓN", 12, 50.7);
                doc.text("DEPENDENCIA", 12, 58.3);
                doc.text("ÁREA", 12, 65.9);

                doc.setFont("helvetica", "normal");
                doc.text("28 - UNIVERSIDAD NACIONAL DE PILAR", 44, 35.5);
                doc.text(dependenciaActual.toUpperCase(), 44, 43.1, { maxWidth: 94 });
                doc.text(repText, 44, 50.7, { maxWidth: 94 });
                doc.text(dependenciaActual.toUpperCase(), 44, 58.3, { maxWidth: 94 });
                doc.text(`${repText} (Resp: ${funcText})`, 44, 65.9, { maxWidth: 94 });

                doc.setFont("helvetica", "bold"); doc.text("ESTADO DE CONSERVACIÓN", 142, 35.5);
                doc.setFont("helvetica", "normal");
                doc.text("MB........Muy Bueno", 142, 43.1);
                doc.text("B..........Bueno", 142, 50.7);
                doc.text("R..........Regular", 142, 58.3);
                doc.text("M.........Malo", 142, 65.9);

                doc.setFont("helvetica", "bold"); doc.text("BIENES", 197, 35);
                doc.setFont("helvetica", "normal");
                doc.text("NR.... No Registrado", 197, 41);
                doc.text("F.......Faltante", 197, 47);
                doc.text("C...... Conforme", 197, 53);

                doc.setFont("helvetica", "bold");
                doc.text(`Hoja N° ${doc.internal.getCurrentPageInfo().pageNumber}`, pageWidth - 35, 35);

                doc.text("Fecha", 197, 59); 
                doc.setFont("helvetica", "normal"); 
                doc.text(todayStr, 238, 59);
                
                doc.setFont("helvetica", "bold"); 
                doc.text("Lugar", 197, 65); 
                doc.setFont("helvetica", "normal"); 
                doc.text(fc03Config.lugar.toUpperCase(), 238, 65);

                const finalY = pageHeight - 18; 
                doc.setDrawColor(0); doc.setLineWidth(0.3);
                const sigWidth = 65;
                
                doc.line(15, finalY, 15 + sigWidth, finalY); 
                doc.setFont("helvetica", "bold"); doc.setFontSize(8); 
                doc.text("Jefe de Dependencia", 15 + (sigWidth/2), finalY + 4, { align: 'center' });
                
                const midX = pageWidth / 2;
                doc.line(midX - (sigWidth/2), finalY, midX + (sigWidth/2), finalY); 
                doc.text("Jefe de Bienes Patrimoniales", midX, finalY + 4, { align: 'center' });

                const rightX = pageWidth - 15 - sigWidth;
                doc.line(rightX, finalY, rightX + sigWidth, finalY); 
                doc.text("Directora General de Administración y Finanzas", rightX + (sigWidth/2), finalY + 4, { align: 'center' });

                doc.setFont("helvetica", "normal"); doc.setFontSize(6); doc.setTextColor(100);
                doc.text("Generado por el Sistema Integrado de Gestión Patrimonial UNP", 14, pageHeight - 4);
                doc.setTextColor(0);
            }
        });
        
        const descFiltro = idsSeleccionados ? 'Seleccion' : (fc03Config.tipoFiltro === 'general' ? 'General' : fc03Config.filtroValor.replace(/[^a-zA-Z0-9]/g, '_'));
        const cleanDepName = dependenciaActual.replace(/\s+/g, '_'); 
        await guardarPDF(doc, `FC03_${cleanDepName}_${descFiltro}_${todayStr}.pdf`);
        notify("Reporte Inventario Oficial generado", "success");
      } catch(e) { 
        console.error(e); 
        notify("Error PDF: " + (e.message || "Desconocido"), "error"); 
      } finally { 
        setIsProcessing({ active: false, text: '' }); 
        setIsFC03ModalOpen(false); 
      }
    }, 100);
  };

  const openResolucionModal = (bien, accion, notifOrigen = null) => { setResolucionBaja({ bien, accion, notifOrigen }); setMotivoResolucion(""); };

  const marcarSolicitudEnRevision = async (solicitud) => {
      if (!isAdmin) return notify('Solo administración puede cambiar el estado de una solicitud.', 'error');
      if (!solicitud?.id || solicitud.estado !== 'PENDIENTE') {
          notify('La solicitud ya no está pendiente o no es válida.', 'warning');
          return false;
      }
      const actor = currentUser?.username || 'Admin';
      const fecha = new Date().toISOString();
      const historial = Array.isArray(solicitud.historial) && solicitud.historial.length
          ? solicitud.historial
          : [{ estado: 'PENDIENTE', usuario: solicitud.solicitante || 'Usuario', fecha: solicitud.created_at || solicitud.fecha || null, motivo: solicitud.motivo || '' }];
      const actualizada = {
          ...solicitud,
          estado: 'EN_REVISION',
          revisionPor: actor,
          revisionEn: fecha,
          historial: [...historial, { estado: 'EN_REVISION', usuario: actor, fecha, motivo: '' }]
      };
      setIsProcessing({ active: true, text: 'Marcando solicitud en revisión...' });
      try {
          const { data: filaActualizada, error } = await supabase.from('notificaciones').update({ data: actualizada }).eq('id', solicitud.id).select('id').maybeSingle();
          if (error) throw error;
          if (!filaActualizada) throw new Error('No se encontró la solicitud o no tienes permiso para actualizarla. Actualiza la bandeja.');
          setNotificaciones(prev => prev.map(item => item.id === solicitud.id ? actualizada : item));
          await registrarAuditoria({
              usuario: actor,
              dependencia: solicitud.dependencia || dependenciaActual,
              accion: 'SOLICITUD_BAJA_EN_REVISION',
              entidad: 'SOLICITUD_BAJA',
              entidadId: solicitud.id,
              detalles: { tipo: solicitud.tipo, bienId: solicitud.bienId || solicitud.bien_id, funcionarioId: solicitud.funcionarioId, solicitante: solicitud.solicitante }
          });
          notify('Solicitud marcada En Revisión.', 'success');
          return true;
      } catch (error) {
          console.error('No se pudo marcar la solicitud en revisión:', error);
          notify(`No se pudo actualizar la solicitud: ${error.message || 'Error de conexión.'}`, 'error');
          return false;
      } finally {
          setIsProcessing({ active: false, text: '' });
      }
  };

  const actualizarSolicitud = async (solicitud) => {
      if (!isAdmin) return notify('Solo administración puede actualizar solicitudes.', 'error');
      if (!solicitud?.id || !String(solicitud.responsable || '').trim()) {
          notify('Selecciona un responsable válido para la solicitud.', 'warning');
          return false;
      }
      try {
          const { data: fila, error: errorLectura } = await supabase.from('notificaciones').select('data').eq('id', solicitud.id).maybeSingle();
          if (errorLectura) throw errorLectura;
          const actual = fila?.data ? (typeof fila.data === 'string' ? JSON.parse(fila.data) : fila.data) : null;
          if (!actual || !['PENDIENTE', 'EN_REVISION'].includes(actual.estado || 'PENDIENTE')) {
              notify('La solicitud ya fue resuelta; actualiza la bandeja.', 'warning');
              return false;
          }
          const versionActualizada = { ...actual, responsable: String(solicitud.responsable).trim(), asignadoPor: currentUser?.username || 'Admin', asignadoEn: new Date().toISOString(), historial: Array.isArray(solicitud.historial) ? solicitud.historial : actual.historial || [] };
          const { data: filaActualizada, error } = await supabase.from('notificaciones').update({ data: versionActualizada }).eq('id', solicitud.id).select('id').maybeSingle();
          if (error) throw error;
          if (!filaActualizada) throw new Error('No se encontró la solicitud o no tienes permiso para asignarle un responsable.');
          setNotificaciones(prev => prev.map(item => item.id === solicitud.id ? versionActualizada : item));
          await registrarAuditoria({
              usuario: currentUser?.username || 'Admin',
              dependencia: solicitud.dependencia || dependenciaActual,
              accion: 'SOLICITUD_BAJA_ASIGNADA',
              entidad: 'SOLICITUD_BAJA',
              entidadId: solicitud.id,
              detalles: { responsable: solicitud.responsable, solicitante: solicitud.solicitante, tipo: solicitud.tipo }
          });
          notify(`Solicitud asignada a ${solicitud.responsable}.`, 'success');
          return true;
      } catch (error) {
          console.error('No se pudo actualizar la solicitud:', error);
          notify('No se pudo guardar la asignación. Intenta nuevamente.', 'error');
          return false;
      }
  };

  const openFC10Modal = (bien, fc = null) => {
    if (!bien?.id) return notify('Selecciona un bien válido para crear el FC-10.', 'warning');
    if (!fc) {
      const activo = (fc10List || []).find(item => item.bienId === bien.id && !item.devolucionFecha && estadoInicialFC10(item) !== ESTADOS_FC10.CERRADO);
      if (activo) {
        notify(`Este bien ya tiene un FC-10 pendiente (${pendienteDeFirma(activo)?.puesto || 'firmas'}). Revisa el acta existente antes de crear otra.`, 'warning');
        setActiveTab('fc10');
        return;
      }
    }
    setFc10TargetBien(bien); setFc10Editing(fc); setIsFC10ModalOpen(true);
  };

  const openFC11Modal = (bien, fc = null) => {
    const bienesFC11 = Array.isArray(bien) ? bien.filter(item => item?.id) : (bien?.id ? [bien] : []);
    if (!bienesFC11.length) return notify('Selecciona uno o más bienes válidos para generar el FC-11.', 'warning');
    const dependencias = new Set(bienesFC11.map(item => normalizeStr(item.dependencia)));
    if (dependencias.size > 1) return notify('Todos los bienes del FC-11 deben pertenecer a la misma dependencia remitente.', 'warning');
    setFc11TargetBien(bienesFC11);
    setFc11Editing(fc);
    setFc11FormNumber(fc ? fc.numeroFormulario : '');
    setIsFC11ModalOpen(true);
  };

  const openFC04Modal = (fc = null) => { setFc04Editing(fc); if (fc) { setFc04Items(fc.bienesSnapshot || []); setFc04SinMovimiento(fc.sinMovimiento); } else { setFc04Items([]); setFc04SinMovimiento(false); } setIsFC04ModalOpen(true); };

  const handleAddFC04Item = () => {
    setFc04Items(prev => [...prev, { 
      id: generateId(), 
      cuenta: '', subcuenta: '', analitico1: '', analitico2: '', 
      rotulo: '', descripcion: '', valorUnitario: '', 
      fechaAdquisicion: '', vidaUtil: '' 
    }]);
  };

  const handleRemoveFC04Item = (id) => {
    setFc04Items(prev => prev.filter(item => item.id !== id));
  };

  const handleFC04ItemChange = (id, field, value) => {
    setFc04Items(prev => prev.map(item => item.id === id ? { ...item, [field]: value } : item));
  };

  const handleScanSuccess = async (decodedText) => {
    const targetId = extraerCodigoQR(decodedText);
    if (scanParaConteo) {
      setIsScannerOpen(false);
      agregarCodigoConteo(targetId);
      // Reabrir para el siguiente escaneo
      setTimeout(() => setIsScannerOpen(true), 350);
      return;
    }
    setIsScannerOpen(false);

    // 1. Buscar en la lista de bienes cargados en memoria
    let bienEncontrado = bienes.find(b => 
      b.id === targetId || 
      normalizeStr(b.rotulo) === normalizeStr(targetId)
    );

    // 2. Si no se encuentra en memoria, consultar directamente en Supabase
    if (!bienEncontrado) {
      setIsProcessing({ active: true, text: 'Buscando activo escaneado en el sistema...' });
      try {
        const { data: dbItem } = await supabase
          .from('bens')
          .select('*')
          .or(`id.eq.${targetId},data->>rotulo.eq.${targetId}`)
          .maybeSingle();

        if (dbItem) {
          const parsed = dbItem.data ? (typeof dbItem.data === 'string' ? JSON.parse(dbItem.data) : dbItem.data) : dbItem;
          bienEncontrado = { id: dbItem.id, ...parsed };

          if (bienEncontrado.dependencia && normalizeStr(bienEncontrado.dependencia) !== normalizeStr(dependenciaActual)) {
            if (isAdmin) {
              setDependenciaActual(bienEncontrado.dependencia);
              notify(`Activo ubicado en dependencia: ${bienEncontrado.dependencia}`, "info");
            } else {
              notify(`Este bien pertenece a la dependencia: ${bienEncontrado.dependencia}`, "warning");
            }
          }
        }
      } catch (err) {
        console.error("Error buscando bien escaneado:", err);
      } finally {
        setIsProcessing({ active: false, text: '' });
      }
    }

    if (bienEncontrado) {
      if (modoCampo) {
        setUltimoEscaneo({ bien: bienEncontrado, fecha: new Date().toISOString() });
        return;
      }
      notify(`Bien localizado: ${bienEncontrado.rotulo} - ${bienEncontrado.descripcion || ''}`, "success");
      clearAllFilters();
      const rotuloLimpio = bienEncontrado.rotulo || '';
      setSearchTerm(rotuloLimpio);
      setSearchInput(rotuloLimpio);
      setActiveTab('inventario');
      setBienEditing(bienEncontrado);
      setIsBienModalOpen(true);
    } else {
      notify(`Activo "${targetId}" no encontrado en el inventario.`, "warning");
      clearAllFilters();
      setSearchTerm(targetId);
      setSearchInput(targetId);
      setActiveTab('inventario');
    }
  };

  const saveBien = async (e, keepOpen = false) => {
    if(e) e.preventDefault(); 
    if (isSaving) return;

    const form = bienFormRef.current;
    if (!form || !form.reportValidity()) return;

    setIsSaving(true);
    setIsProcessing({ active: true, text: 'Guardando bien…' });

    const formData = new FormData(form);
    let componentesCapturados = [];
    try {
        const rawComponentes = JSON.parse(String(formData.get('componentes') || '[]'));
        if (Array.isArray(rawComponentes)) componentesCapturados = rawComponentes;
    } catch {
        notify('No se pudo leer el detalle de componentes. Revisa el formulario e inténtalo otra vez.', 'warning');
        setIsSaving(false);
        setIsProcessing({ active: false, text: '' });
        return false;
    }
    const tieneComponentes = formData.get('tieneComponentes') === 'on';
    if (tieneComponentes && componentesCapturados.length === 0) {
        notify('Agrega al menos un componente o desactiva la opción.', 'warning');
        setIsSaving(false);
        setIsProcessing({ active: false, text: '' });
        return false;
    }
    const componentes = tieneComponentes ? componentesCapturados.map((componente, indice) => {
        const nombreFuncionario = String(componente.funcionario || '').trim();
        const documentoComponente = String(componente.funcionarioDoc || '').trim();
        const funcionarioComponente = funcionariosPadron.find(f => documentoComponente && String(f.cedula || '').trim() === documentoComponente && normalizeStr(f.nombre) === normalizeStr(nombreFuncionario)) || (!documentoComponente ? funcionariosPadron.find(f => nombreFuncionario && normalizeStr(f.nombre) === normalizeStr(nombreFuncionario)) : null);
        return {
            id: componente.id || generateId(),
            nombre: String(componente.nombre || '').trim(),
            cantidad: Math.max(1, Math.min(999, Number.parseInt(componente.cantidad, 10) || 1)),
            ubicacion: String(componente.ubicacion || '').trim(),
            funcionario: nombreFuncionario,
            funcionarioDoc: funcionarioComponente?.cedula || documentoComponente,
            funcionarioCargo: funcionarioComponente?.cargo || '',
            estadoConservacion: String(componente.estadoConservacion || '').trim(),
            observaciones: String(componente.observaciones || '').trim(),
            orden: indice + 1
        };
    }) : [];
    const rotuloInput = String(formData.get('rotulo') ?? '').trim();
    // Sin el_String()_ los bienes importados de CSV que vinieron sin rótulo
    // rompían con "Cannot read properties of undefined (reading 'toLowerCase')".
    const isDuplicate = bienes.some(b => normRotulo(b.rotulo) === normRotulo(rotuloInput) && b.rotulo
        && normalizeStr(b.dependencia) === normalizeStr(dependenciaActual) && (!bienEditing || b.id !== bienEditing.id)); 
    if (isDuplicate) { 
        notify(`El rótulo "${rotuloInput}" ya está registrado en esta dependencia.`, "error"); 
        setIsSaving(false);
        setIsProcessing({ active: false, text: '' });
        return; 
    }

    const funcNombre = String(formData.get('funcionario') ?? '').trim();
    let funcDoc = formData.get('funcionarioDoc')?.trim() || '';
    let funcCargo = formData.get('funcionarioCargo')?.trim() || '';
    let funcionarioAlternativo = String(formData.get('funcionarioAlternativo') ?? '').trim();
    let funcionarioAlternativoDoc = String(formData.get('funcionarioAlternativoDoc') ?? '').trim();
    let funcionarioAlternativoCargo = String(formData.get('funcionarioAlternativoCargo') ?? '').trim();

    // El segundo responsable es solo una referencia operativa por turnos en
    // facultades; no constituye una segunda asignación FC-10.
    if (!normalizeStr(dependenciaActual).startsWith('FACULTAD')) {
        funcionarioAlternativo = '';
        funcionarioAlternativoDoc = '';
        funcionarioAlternativoCargo = '';
    } else if (funcionarioAlternativo && (
        normalizeStr(funcionarioAlternativo) === normalizeStr(funcNombre) ||
        (funcionarioAlternativoDoc && funcDoc && funcionarioAlternativoDoc.replace(/\D/g, '') === funcDoc.replace(/\D/g, ''))
    )) {
        notify('El responsable alternativo debe ser una persona distinta del custodio principal.', 'warning');
        setIsSaving(false);
        setIsProcessing({ active: false, text: '' });
        return false;
    }

    if (funcNombre) {
        const matchPadron = funcionariosPadron.find(f => 
            normalizeStr(f.nombre) === normalizeStr(funcNombre) || 
            String(f.cedula).trim() === funcDoc.replace(/\./g, '')
        );
        if (matchPadron) {
            funcDoc = matchPadron.cedula;
            funcCargo = matchPadron.cargo || funcCargo;
        }
    }
    if (funcionarioAlternativo) {
        const matchAlternativo = funcionariosPadron.find(f =>
            normalizeStr(f.nombre) === normalizeStr(funcionarioAlternativo) ||
            String(f.cedula || '').trim() === funcionarioAlternativoDoc.replace(/\./g, '')
        );
        if (!matchAlternativo) {
            notify('Selecciona al funcionario alternativo del padrón de esta facultad.', 'warning');
            setIsSaving(false);
            setIsProcessing({ active: false, text: '' });
            return false;
        }
        funcionarioAlternativo = matchAlternativo.nombre;
        funcionarioAlternativoDoc = matchAlternativo.cedula || funcionarioAlternativoDoc;
        funcionarioAlternativoCargo = matchAlternativo.cargo || funcionarioAlternativoCargo;
    } else {
        funcionarioAlternativoDoc = '';
        funcionarioAlternativoCargo = '';
    }
    
    // Duplicado: bienEditing sin id se trata como alta nueva.
    const esEdicion = Boolean(bienEditing?.id);
    // El formulario puede normalizar componentes y responsables mientras se
    // guarda. Conservamos una instantánea inmutable para que la auditoría
    // compare contra lo que existía antes del clic en «Guardar».
    const bienAnteriorAuditoria = esEdicion
        ? JSON.parse(JSON.stringify(bienEditing))
        : null;
    const ahoraRegistro = new Date().toISOString();
    const usuarioRegistro = currentUser?.username || 'Usuario';
    const bienData = { 
        id: esEdicion ? bienEditing.id : generateId(), 
        dependencia: dependenciaActual, 
        cuenta: formData.get('cuenta') || '', 
        subcuenta: formData.get('subcuenta') || '', 
        analitico1: formData.get('analitico1') || '', 
        analitico2: formData.get('analitico2') || '', 
        descripcion: formData.get('descripcion'), 
        fechaAdquisicion: formData.get('fechaAdquisicion'), 
        rotulo: rotuloInput, 
        valorUnitario: String(formData.get('valorUnitario') ?? '').replace(/\./g, ''), 
        funcionario: funcNombre, 
        funcionarioDoc: funcDoc, 
        funcionarioCargo: funcCargo, 
        funcionarioAlternativo,
        funcionarioAlternativoDoc,
        funcionarioAlternativoCargo,
        ubicacion: String(formData.get('ubicacion') ?? '').trim(), 
        estadoConservacion: formData.get('estadoConservacion') || 'Muy bueno', 
        observaciones: String(formData.get('observaciones') || '').trim(),
        componentes,
        fechaCarga: bienEditing?.fechaCarga || bienEditing?.created_at || (!esEdicion ? ahoraRegistro : ''),
        creadoPor: bienEditing?.creadoPor || (!esEdicion ? usuarioRegistro : ''),
        modificadoEn: ahoraRegistro,
        modificadoPor: usuarioRegistro,
        vidaUtil: formData.get('vidaUtil') || '', 
        hasFC10: esEdicion ? bienEditing.hasFC10 : false, 
        hasQR: formData.get('hasQR') === 'on',
        // Preservar fotos existentes (no vienen en el formulario)
        fotos: bienEditing?.fotos || []
    };
    
    let bienGuardado = bienData;
    let camposEnConflicto = [];
    const guardarBienPendiente = async (mensaje = 'Sin conexión detectada') => {
        await enqueueOfflineAction({ type: 'SAVE_BIEN', payload: bienData });
        setBienes(prev => [bienData, ...prev.filter(b => b.id !== bienData.id)]);
        const cacheActual = (await localforage.getItem(`bienes_cache_${dependenciaActual}`)) || [];
        await localforage.setItem(`bienes_cache_${dependenciaActual}`, [bienData, ...cacheActual.filter(b => b.id !== bienData.id)]);
        if (!keepOpen) setIsBienModalOpen(false);
        notify(`${mensaje}. El bien quedó guardado en este dispositivo y aún no aparece en el inventario compartido. Se sincronizará al recuperar conexión.`, 'warning');
        return true;
    };
    try { 
        // xÓ AQUÍ SE INTERCEPTA EL MODO OFFLINE
        if (!navigator.onLine) {
            return await guardarBienPendiente('No hay conexión a Internet');
        }

        let res;
        const payload = conSello({ id: bienData.id, data: bienData });
        if (esEdicion) {
            const cambiosUsuario = detectarCambios(bienEditing, bienData, ['updated_at', 'id', 'fechaCarga', 'creadoPor', 'modificadoEn', 'modificadoPor']);
            let guardado = false;
            // Relee y aplica solo los campos editados. Si otra persona guarda
            // entre la lectura y la escritura, vuelve a intentarlo con su versión.
            for (let intento = 0; intento < 3 && !guardado; intento++) {
                const { data: fila, error: errorLectura } = await supabase
                    .from('bens').select('id, data, updated_at').eq('id', bienData.id).maybeSingle();
                if (errorLectura) throw errorLectura;
                if (!fila) throw new Error('El bien ya no existe o no tienes acceso para editarlo.');

                const datosFrescos = typeof fila.data === 'string' ? JSON.parse(fila.data) : (fila.data || {});
                camposEnConflicto = [...new Set([
                    ...camposEnConflicto,
                    ...detectarConflictos(bienEditing, datosFrescos, cambiosUsuario)
                ])];
                bienGuardado = {
                    ...fusionarSobreFresco(datosFrescos, cambiosUsuario, bienData),
                    fechaCarga: datosFrescos.fechaCarga || bienData.fechaCarga || '',
                    creadoPor: datosFrescos.creadoPor || bienData.creadoPor || '',
                    modificadoEn: ahoraRegistro,
                    modificadoPor: usuarioRegistro
                };
                const sello = conSello({ id: bienData.id, data: bienGuardado });
                let update = supabase.from('bens').update(sello).eq('id', bienData.id);
                if (fila.updated_at) update = update.eq('updated_at', fila.updated_at);
                res = await update.select('id, data, updated_at').maybeSingle();
                if (res.error) throw res.error;
                if (res.data) {
                    const datosGuardados = typeof res.data.data === 'string' ? JSON.parse(res.data.data) : (res.data.data || bienGuardado);
                    bienGuardado = { id: res.data.id, ...datosGuardados, updated_at: res.data.updated_at || sello.updated_at };
                    guardado = true;
                }
            }
            if (!guardado) throw new Error('El bien sigue cambiando en otra sesión. Intenta guardar de nuevo.');
        } else {
            res = await supabase.from('bens').insert([payload]);
            if (!res.error && res.data?.[0]) {
                const fila = res.data[0];
                const datos = typeof fila.data === 'string' ? JSON.parse(fila.data) : (fila.data || bienData);
                bienGuardado = { id: fila.id, ...datos, updated_at: fila.updated_at || payload.updated_at };
            } else {
                bienGuardado = { ...bienData, updated_at: payload.updated_at };
            }
        }

        if (!res.error) {
            await registrarAuditoria({
                usuario: currentUser?.username || 'Usuario',
                dependencia: dependenciaActual,
                accion: esEdicion ? 'MODIFICACION' : 'CREACION',
                entidad: 'BIEN',
                entidadId: bienData.id,
                detalles: {
                    rotulo: bienData.rotulo,
                    descripcion: bienData.descripcion,
                    cambios: esEdicion ? { anterior: bienAnteriorAuditoria, nuevo: bienGuardado } : bienGuardado
                }
            });

            if (bienGuardado.funcionario && bienGuardado.funcionarioDoc) {
                const funcNombreGuardado = bienGuardado.funcionario;
                const funcDocGuardado = bienGuardado.funcionarioDoc;
                const funcCargoGuardado = bienGuardado.funcionarioCargo;
                const funcExists = funcionariosPadron.find(f => f.cedula === funcDocGuardado && f.dependencia === dependenciaActual);
                if (!funcExists) {
                    const newFunc = { id: generateId(), cedula: funcDocGuardado, nombre: funcNombreGuardado, cargo: funcCargoGuardado, dependencia: dependenciaActual };
                    await supabase.from('funcionarios').insert([newFunc]);
                    setFuncionariosPadron(prev => [...prev, newFunc]);
                }
            }

            setBienes(prev => {
                if (esEdicion) {
                    return prev.map(b => b.id === bienData.id ? bienGuardado : b);
                } else {
                    return [bienGuardado, ...prev];
                }
            });
            try { if (onBienGuardado) onBienGuardado(bienData.id); } catch {}

            const cacheActual = await localforage.getItem(`bienes_cache_${dependenciaActual}`) || [];
            let nuevoCache = [...cacheActual];
            const idxCache = nuevoCache.findIndex(b => b.id === bienData.id);
            if (idxCache !== -1) {
                nuevoCache[idxCache] = bienGuardado;
            } else {
                nuevoCache.push(bienGuardado);
            }
            await localforage.setItem(`bienes_cache_${dependenciaActual}`, nuevoCache);

            if (keepOpen) {
                if (!camposEnConflicto.length) notify(`"${rotuloInput}" guardado y sincronizado.`, "success");
                form.elements['rotulo'].value = '';
                form.elements['descripcion'].value = '';
                if(form.elements['hasQR']) form.elements['hasQR'].checked = false;
                form.elements['rotulo'].focus();
                setBienEditing(null);
            } else {
                setIsBienModalOpen(false); 
                if (!camposEnConflicto.length) notify("Bien guardado correctamente.", "success");
            }
            if (camposEnConflicto.length) {
                notify(`${describirCampos(camposEnConflicto)} cambió durante tu edición. Se guardó tu valor.`, 'warning');
            }
        } else {
            const status = Number(res.error?.status || res.error?.code);
            const mensaje = status === 401 || status === 403 || res.error?.code === '42501'
                ? 'No tienes permisos para guardar este bien con tu rol actual.'
                : 'Error al guardar en el servidor.';
            notify(mensaje, "error", { action: { label: 'Reintentar', onClick: () => saveBien(null, keepOpen) } });
            return false;
        }
    } catch (error) {
        console.error('No se pudo guardar el bien:', error);
        if (esFalloDeConexion(error)) {
            try {
                return await guardarBienPendiente('Se perdió la conexión durante el guardado');
            } catch (errorCola) {
                console.error('No se pudo proteger el bien en la cola local:', errorCola);
                notify(errorCola?.message || 'No se pudo guardar localmente. Mantén el formulario abierto e inténtalo otra vez.', 'error');
                return false;
            }
        }
        const status = Number(error?.status || error?.code);
        const mensaje = status === 401 || status === 403 || error?.code === '42501'
            ? 'No tienes permisos para guardar este bien con tu rol actual.'
            : (error?.message || "Error al guardar.");
        notify(mensaje, "error", { action: { label: 'Reintentar', onClick: () => saveBien(null, keepOpen) } });
        return false;
    } finally {
        setIsSaving(false);
        setIsProcessing({ active: false, text: '' });
    }
    // Sin este retorno el modal nunca limpiaba el borrador: BienModal hace
    // `const ok = await saveBien(...); if (ok) limpiarBorrador()`.
    return true;
  };

  const saveUsuario = async (e) => {
    e.preventDefault();
    if (!isAdmin) {
      notify('Solo administración puede guardar perfiles de usuario.', 'error');
      return false;
    }
    const f = new FormData(e.target);
    const userData = Object.fromEntries(f.entries());
    // La clave vive en Supabase Auth: nunca guardar texto plano en la tabla
    delete userData.password;
    // Solo el desarrollador puede otorgar rol de desarrollador
    if (rolDesdeCargo(userData.cargo) === 'dev' && !esDesarrollador) {
      return notify('Solo el Desarrollador del Sistema puede otorgar ese rol.', 'error');
    }
    // Proteger cuentas de desarrollador existentes
    if (rolDesdeCargo(usuarioEditing?.cargo) === 'dev' && !esDesarrollador) {
      return notify('Solo el Desarrollador del Sistema gestiona esa cuenta.', 'error');
    }
    
    try {
        // El guardado va por el RPC admin_guardar_usuario y no con un
        // insert/update directo. La tabla `usuarios` guarda las contrasenas, asi
        // que los autenticados solo pueden leer cuatro columnas; el cliente de
        // Supabase hace un HEAD a la tabla antes de insertar (para conocer las
        // columnas por defecto) y ese HEAD pedia la tabla entera -> 403
        // Forbidden y el alta de usuarios fallaba. El RPC hace lo mismo por
        // dentro (donde si hay permiso), comprueba que quien llama sea
        // administrador y nunca toca la contrasena (esa vive en Supabase Auth).
        const { data: guardado, error } = await supabase.rpc('admin_guardar_usuario', {
            p_username: usuarioEditing ? usuarioEditing.username : (userData.username || ''),
            p_nombre: userData.nombre,
            p_cargo: userData.cargo,
            p_dependencia: userData.dependencia
        });
        const res = { error, data: guardado };
        
        if (!res.error) {
            await registrarAuditoria({
              usuario: currentUser?.username || 'Admin',
              dependencia: userData.dependencia || dependenciaActual,
              accion: usuarioEditing ? 'MODIFICACION_USUARIO' : 'CREACION_USUARIO',
              entidad: 'USUARIO',
              entidadId: usuarioEditing?.username || userData.username,
              detalles: {
                username: usuarioEditing?.username || userData.username,
                cambios: usuarioEditing
                  ? { anterior: { nombre: usuarioEditing.nombre, cargo: usuarioEditing.cargo, dependencia: usuarioEditing.dependencia }, nuevo: { nombre: userData.nombre, cargo: userData.cargo, dependencia: userData.dependencia } }
                  : { nuevo: { nombre: userData.nombre, cargo: userData.cargo, dependencia: userData.dependencia } }
              }
            });
            notify(usuarioEditing ? "Usuario actualizado" : "Usuario creado", "success");
            setIsUsuarioModalOpen(false);
            if (usuarioEditing) {
                setUsuariosList(prev => prev.map(u => u.username === usuarioEditing.username ? { ...u, nombre: userData.nombre, cargo: userData.cargo, dependencia: userData.dependencia } : u));
            } else {
                setUsuariosList(prev => [...prev, { ...userData, password: undefined }]);
            }
        } else {
            notify(res.error.message || "Error al procesar la solicitud", "error");
            return false;
        }
        return true;
    } catch {
        notify("Error de conexión.", "error");
        return false;
    }
  };

  const saveFC11 = async (e) => {
    e.preventDefault(); 
    const faltante = Array.from(e.currentTarget.querySelectorAll('[required]'))
      .find(input => !String(input.value || '').trim());
    if (faltante) {
      faltante.focus();
      notify('Completa los campos requeridos del FC-11 antes de guardarlo.', 'warning');
      return false;
    }
    const f = new FormData(e.target);
    if (fc11Editing && fc11Editing.estado && fc11Editing.estado !== 'PENDIENTE_FIRMAS') {
      notify('Un FC-11 con firmas registradas no se puede editar.', 'warning');
      return false;
    }
    const bienesBase = Array.isArray(fc11TargetBien) ? fc11TargetBien : [fc11TargetBien];
    const bienesSnapshot = bienesBase.filter(Boolean).map(bien => ({
      ...bien,
      estadoConservacion: f.get(`estadoConservacion_${bien.id}`) || f.get('estadoConservacion') || bien.estadoConservacion || ''
    }));
    const fc11Data = {
      id: fc11Editing ? fc11Editing.id : generateId(),
      numeroFormulario: f.get('numeroFormulario'), fecha: f.get('fecha'),
      dependenciaRemitente: dependenciaActual, areaRemitente: f.get('areaRemitente'),
      dependenciaDestinataria: f.get('dependenciaDestinataria'), areaDestinataria: f.get('areaDestinataria'),
      motivo: f.get('motivo'), estadoConservacion: f.get('estadoConservacion'),
      observaciones: f.get('observaciones'), bienId: bienesSnapshot[0]?.id,
      bienIds: bienesSnapshot.map(bien => bien.id), bienesSnapshot,
      bienSnapshot: bienesSnapshot[0], tipoRegistro: 'FC11',
      receptorNombre: String(f.get('receptorNombre') || '').trim(),
      receptorDocumento: String(f.get('receptorDocumento') || '').trim(),
      receptorCargo: String(f.get('receptorCargo') || '').trim(),
      estado: fc11Editing?.estado || 'PENDIENTE_FIRMAS',
      firmasExternas: fc11Editing?.firmasExternas || null,
      referenciaArchivo: fc11Editing?.referenciaArchivo || null,
      registradoPor: fc11Editing?.registradoPor || currentUser?.username || ''
    };
    const payloadFC11 = { id: fc11Data.id, data: fc11Data };

    try {
      let res;
      if (fc11Editing) {
          res = await supabase.from('fc11').update(payloadFC11).eq('id', fc11Data.id);
      } else {
          res = await supabase.from('fc11').insert([payloadFC11]);
      }
      if (res?.error) throw res.error;
      if (fc11Editing) setFc11List(prev => prev.map(item => item.id === fc11Data.id ? fc11Data : item)); else setFc11List(prev => [fc11Data, ...prev]);
      await registrarAuditoria({
        usuario: currentUser?.username || 'Usuario', dependencia: dependenciaActual,
        accion: fc11Editing ? 'FC11_EDITADO' : 'FC11_CREADO', entidad: 'FC11',
        entidadId: fc11Data.id,
        detalles: { bienIds: fc11Data.bienIds, bienes: bienesSnapshot.map(bien => bien.rotulo), estado: fc11Data.estado, destino: fc11Data.dependenciaDestinataria }
      });
      notify('FC-11 guardado. El inventario se actualizará después de registrar las firmas y la recepción.', 'success');
      setIsFC11ModalOpen(false);
      return true;
    } catch (error) { console.error(error); notify("Error al registrar FC-11.", "error"); return false; }
  };

  const registrarFirmasFC11 = async (fc, registro) => {
    if (!fc?.id || !isAdmin) {
      notify('Solo Patrimonio puede registrar el cierre del FC-11.', 'error');
      return false;
    }
    const firmaReceptor = {
      nombre: String(fc.receptorNombre || '').trim(),
      documento: String(fc.receptorDocumento || '').trim(),
      cargo: String(fc.receptorCargo || '').trim(),
      fecha: registro?.fechaFirma
    };
    if (!firmaReceptor.nombre || !firmaReceptor.documento || !firmaReceptor.cargo || !firmaReceptor.fecha
      || !String(registro?.referenciaArchivo || '').trim()) {
      notify('Completa los datos del responsable receptor, la fecha y la referencia de archivo.', 'warning');
      return false;
    }

    setIsSaving(true);
    try {
      const { data, error } = await supabase.rpc('confirmar_fc11_firmado', {
        p_fc11_id: fc.id,
        p_firmas: { receptor: firmaReceptor },
        p_referencia_archivo: String(registro.referenciaArchivo).trim()
      });
      if (error) throw error;
      if (!data?.fc11?.data || !Array.isArray(data?.bienes)) throw new Error('La RPC no devolvió el movimiento actualizado.');

      const movimiento = data.fc11.data;
      setFc11List(prev => prev.map(item => item.id === fc.id ? movimiento : item));
      const bienesActualizados = data.bienes.map(fila => ({ id: fila.id, ...fila.data, updated_at: fila.updated_at }));
      setBienes(prev => {
        const mapa = new Map(prev.map(item => [item.id, item]));
        for (const bien of bienesActualizados) {
          if (normalizeStr(bien.dependencia) === normalizeStr(dependenciaActual)) mapa.set(bien.id, bien);
          else mapa.delete(bien.id);
        }
        return Array.from(mapa.values());
      });
      const fc10Actualizados = Array.isArray(data.fc10) ? data.fc10.map(fila => ({ id: fila.id, ...fila.data })) : [];
      if (fc10Actualizados.length) setFc10List(prev => prev.map(item => fc10Actualizados.find(updated => updated.id === item.id) || item));
      await registrarAuditoria({
        usuario: currentUser?.username || 'Usuario', dependencia: dependenciaActual,
        accion: 'FC11_FIRMAS_REGISTRADAS', entidad: 'FC11', entidadId: fc.id,
        detalles: { firmaReceptor, referenciaArchivo: String(registro.referenciaArchivo).trim(), bienIds: movimiento.bienIds || [movimiento.bienId] }
      });
      notify('Firmas y recepción registradas. Se actualizaron el FC-10 y el inventario.', 'success');
      return true;
    } catch (error) {
      console.error('No se pudo cerrar el FC-11:', error);
      notify(error?.message || 'No se pudo registrar el cierre del FC-11.', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const saveFC04 = async (e) => {
    e.preventDefault(); 
    const f = new FormData(e.target); 
    const fc04Data = { id: fc04Editing ? fc04Editing.id : generateId(), dependencia: dependenciaActual, mes: f.get('mes'), anio: f.get('anio'), origenMovimiento: f.get('origenMovimiento'), sinMovimiento: fc04SinMovimiento, bienesSnapshot: fc04SinMovimiento ? [] : fc04Items, fechaRegistro: new Date().toISOString(), tipoRegistro: 'FC04' };
    const payloadFC04 = { id: fc04Data.id, data: fc04Data };

    try {
      let res;
      if (fc04Editing) {
          res = await supabase.from('fc04').update(payloadFC04).eq('id', fc04Data.id);
      } else {
          res = await supabase.from('fc04').insert([payloadFC04]);
      }
      if (res?.error) throw res.error;

      if (!fc04SinMovimiento && fc04Items.length > 0) {
          const isBaja = fc04Data.origenMovimiento === 'B'; 
          const newBienes = []; 
          const updatedBienes = [];
          
          for (const item of fc04Items) {
              const existingBien = bienes.find(b => normRotulo(b.rotulo) === normRotulo(item.rotulo) && b.rotulo && normalizeStr(b.dependencia) === normalizeStr(dependenciaActual));
              if (isBaja) { 
                  if (existingBien) updatedBienes.push({ ...existingBien, estadoConservacion: 'De Baja' }); 
              } else if (!existingBien && (fc04Data.origenMovimiento === 'A' || fc04Data.origenMovimiento === 'C/D')) { 
                  newBienes.push({ id: generateId(), dependencia: dependenciaActual, cuenta: item.cuenta || '', subcuenta: item.subcuenta || '', analitico1: item.analitico1 || '', analitico2: item.analitico2 || '', descripcion: item.descripcion || '', rotulo: item.rotulo || '', valorUnitario: String(item.valorUnitario).replace(/\./g, ''), fechaAdquisicion: item.fechaAdquisicion || '', vidaUtil: item.vidaUtil || '', funcionario: '', ubicacion: '', hasFC10: false, hasQR: false, estadoConservacion: 'Muy bueno' }); 
              }
          }
          if (newBienes.length > 0) {
              const payloadNewBienes = newBienes.map(b => conSello({ id: b.id, data: b }));
              // El FC-04 ya se guardó OK (se verificó más arriba). Estas son
              // las escrituras en cascada sobre los bienes: si fallan, el
              // expediente queda guardado pero los bienes no, y antes se
              // anunciaba "bienes inyectados" igual. supabase-js no lanza,
              // resuelve con { error }.
              const { error: errInj } = await supabase.from('bens').insert(payloadNewBienes);
              if (errInj) throw errInj;
              setBienes(prev => [...newBienes, ...prev]);
              notify(`${newBienes.length} bienes inyectados.`, "success");
          }
          if (updatedBienes.length > 0) {
              let errBajas = null;
              for (const b of updatedBienes) {
                  const r = await supabase.from('bens').update(conSello({ data: b })).eq('id', b.id);
                  if (r.error && !errBajas) errBajas = r.error;
              }
              if (errBajas) throw errBajas;
              setBienes(prev => prev.map(old => updatedBienes.find(upd => upd.id === old.id) || old));
              notify(`${updatedBienes.length} bajas registradas.`, "success");
          }
      }
      if (fc04Editing) setFc04List(prev => prev.map(item => item.id === fc04Data.id ? fc04Data : item)); else setFc04List(prev => [fc04Data, ...prev]); setIsFC04ModalOpen(false);
      notify("Expediente FC-04 guardado", "success");
      return true;
    } catch (error) { console.error(error); notify("Error guardando FC-04.", "error"); return false; }
  };

  const saveFC10 = async (e) => {
    e.preventDefault(); 
    const formData = new FormData(e.target); 
    const orgDataToSave = { unidad: formData.get('unidad'), unidadCod: formData.get('unidadCod'), reparticion: formData.get('reparticion'), reparticionCod: formData.get('reparticionCod'), dependenciaOrg: formData.get('dependenciaOrg'), dependenciaCod: formData.get('dependenciaCod'), area: formData.get('area'), areaCod: formData.get('areaCod') }; 
    localStorage.setItem('unp_last_org_data', JSON.stringify(orgDataToSave)); 
    
    const valorTotalForm = String(formData.get('valorTotal') ?? '').replace(/\./g, '');
    // Un FC-10 nuevo nace SIEMPRE en ESPERA_FIRMA_1 (firma el funcionario y
    // después su jefe). Editar uno ya existente nunca reinicia el ciclo: se
    // conserva el estado y las firmas ya registradas.
    const estadoAlGuardar = fc10Editing
        ? (fc10Editing.estadoFirma || ESTADOS_FC10.CERRADO)
        : ESTADO_NUEVO_FC10;
    const firmasAlGuardar = fc10Editing?.firmas || undefined;

    const fcData = { id: fc10Editing ? fc10Editing.id : generateId(), bienId: fc10TargetBien.id, dependencia: dependenciaActual, fechaGeneracion: new Date().toISOString().split('T')[0], entidad: "UNIVERSIDAD NACIONAL DE PILAR", entidadCod: "28", unidad: formData.get('unidad'), unidadCod: formData.get('unidadCod'), reparticion: formData.get('reparticion'), reparticionCod: formData.get('reparticionCod'), dependenciaOrg: formData.get('dependenciaOrg'), dependenciaCod: formData.get('dependenciaCod'), area: formData.get('area'), areaCod: formData.get('areaCod'), funcionarioNombre: formData.get('funcionarioNombre'), funcionarioDoc: formData.get('funcionarioDoc'), funcionarioCargo: formData.get('funcionarioCargo'), jefeInmediatoNombre: formData.get('jefeInmediatoNombre'), jefeInmediatoDoc: formData.get('jefeInmediatoDoc'), jefeInmediatoCargo: formData.get('jefeInmediatoCargo'), estadoConservacion: formData.get('estadoConservacion'), cantidad: formData.get('cantidad') || '1', valorTotal: valorTotalForm, observaciones: formData.get('observaciones'), entregadoLugar: formData.get('entregadoLugar'), entregadoFecha: formData.get('entregadoFecha'), devolucionLugar: formData.get('devolucionLugar'), devolucionFecha: formData.get('devolucionFecha'), devolucionReceptor: formData.get('devolucionReceptor'), devolucionCargoReceptor: formData.get('devolucionCargoReceptor'), tipoRegistro: 'FC10', estadoFirma: estadoAlGuardar, ...(firmasAlGuardar ? { firmas: firmasAlGuardar } : {}) };
    const isDevuelto = !!fcData.devolucionFecha;
    // El bien SOLO se marca con FC-10 cuando el acta cerró con ambas firmas.
    // Mientras tanto sigue en la bandeja de pendientes, que es donde queda
    // trabajo real por hacer.
    const actaCerrada = habilitaFC10EnBien(fcData);
    const updatedBien = { ...fc10TargetBien, estadoConservacion: fcData.estadoConservacion, hasFC10: isDevuelto ? false : actaCerrada, funcionario: isDevuelto ? '' : fcData.funcionarioNombre, ubicacion: isDevuelto ? '' : fc10TargetBien.ubicacion };
    const payloadFC10 = { id: fcData.id, data: fcData };

    try { 
        let res;
        if (fc10Editing) {
            res = await supabase.from('fc10').update(payloadFC10).eq('id', fcData.id);
        } else {
            res = await supabase.from('fc10').insert([payloadFC10]);
        }
        if (res?.error) throw res.error;

        await supabase.from('bens').update(conSello({ data: updatedBien })).eq('id', updatedBien.id);

        const checkAndAddStructure = async (name, code, tipo) => { 
            if (name && code) { 
                try { 
                    const nameUpper = name.toUpperCase(); 
                    const exists = estructurasDB.find(item => item.nombre.toUpperCase() === nameUpper && item.tipoEstructura === tipo); 
                    if (!exists) { 
                        const newStruct = { id: generateId(), nombre: nameUpper, codigo: code, tipoRegistro: 'ESTRUCTURA', tipoEstructura: tipo }; 
                        setEstructurasDB(prev => [...prev, newStruct]); 
                        await supabase.from('estructuras').insert([{ id: newStruct.id, data: newStruct }]); 
                    } 
                } catch {}
            } 
        }; 
        await checkAndAddStructure(orgDataToSave.unidad, orgDataToSave.unidadCod, 'unidad'); await checkAndAddStructure(orgDataToSave.reparticion, orgDataToSave.reparticionCod, 'reparticion'); await checkAndAddStructure(orgDataToSave.dependenciaOrg, orgDataToSave.dependenciaCod, 'dependencia'); await checkAndAddStructure(orgDataToSave.area, orgDataToSave.areaCod, 'area'); 
        
        setFc10List(prev => fc10Editing ? prev.map(f => f.id === fcData.id ? fcData : f) : [fcData, ...prev]); 
        setBienes(prev => prev.map(b => b.id === updatedBien.id ? updatedBien : b)); 
        setIsFC10ModalOpen(false); 
        if (isDevuelto) notify("Devolución registrada", "success");
        else if (!fc10Editing) notify(`FC-10 creado. ${ESTADO_INFO[estadoAlGuardar].descripcion}`, "success");
        else notify("FC-10 actualizado", "success");
        return true; 
    } catch (error) { console.error(error); notify("Error al guardar.", "error"); return false; }
  };

  /**
   * Registra la firma que el FC-10 está esperando.
   *
   * El acto de firmar ocurre en Acrobat con el certificado de MITIC; lo que
   * hace el sistema es dejar constancia de que ese trámite ya se completó.
   * Solo quien lleva el trámite (el usuario logueado) puede marcarlo, y el
   * sistema guarda su usuario y la fecha para la auditoría.
   *
   * Al cerrar el ciclo recién ahí se marca el bien con hasFC10: true.
   */
  // Persiste un FC-10 actualizado y arrastra el bien solo si el estado del
  // acta lo amerita. Compartido por el registro de una firma y el de las dos.
  const persistirFC10 = async (actualizado) => {
      const anterior = fc10List.find(f => f.id === actualizado.id);
      const { error } = await supabase.from('fc10').update({ id: actualizado.id, data: actualizado }).eq('id', actualizado.id);
      if (error) throw error;

      setFc10List(prev => prev.map(f => (f.id === actualizado.id ? actualizado : f)));

      // El bien cambia de estado solo al cerrar el ciclo (o al devolver).
      const bien = bienes.find(b => b.id === actualizado.bienId);
      if (bien) {
          const isDevuelto = !!actualizado.devolucionFecha;
          const bienActualizado = {
              ...bien,
              hasFC10: isDevuelto ? false : habilitaFC10EnBien(actualizado),
              estadoConservacion: actualizado.estadoConservacion || bien.estadoConservacion,
              funcionario: isDevuelto ? '' : (actualizado.funcionarioNombre || bien.funcionario)
          };
          const { error: errorBien } = await supabase.from('bens').update(conSello({ data: bienActualizado })).eq('id', bien.id);
          if (errorBien) {
              if (anterior) {
                  await supabase.from('fc10').update({ id: anterior.id, data: anterior }).eq('id', anterior.id);
              }
              throw errorBien;
          }
          setBienes(prev => prev.map(b => (b.id === bien.id ? bienActualizado : b)));
      }
  };

  /**
   * Registra las DOS firmas de una vez.
   *
   * Es el caso normal: el PDF sale, lo firma el funcionario, sigue al jefe
   * inmediato y vuelve con las dos firmas puestas. Quien lleva el tramite no
   * ve las firmas por separado, asi que exigir dos clics obligaba a dejar el
   * acta en un estado Mentiroso en el medio.
   */
  const registrarAmbasFirmasFC10 = async (fc) => {
      if (!fc || !fc.id) return false;
      if (estadoInicialFC10(fc) === ESTADOS_FC10.CERRADO) {
          notify('Esta acta ya está cerrada con ambas firmas.', 'warning');
          return false;
      }
      const actualizado = registrarAmbasFirmas(fc, currentUser, new Date().toISOString());
      setIsProcessing({ active: true, text: 'Cerrando el ciclo de firmas...' });
      try {
          await persistirFC10(actualizado);
          await registrarAuditoria({
              usuario: currentUser?.username || 'Usuario',
              dependencia: dependenciaActual,
              accion: 'FIRMA_FC10',
              entidad: 'FC10',
              entidadId: actualizado.id,
              detalles: {
                  puesto: 'Ambas firmas',
                  firmantes: [actualizado.funcionarioNombre, actualizado.jefeInmediatoNombre].filter(Boolean),
                  estadoResultante: actualizado.estadoFirma,
                  bienId: actualizado.bienId
              }
          });
          notify('Acta cerrada con ambas firmas. El bien ya cuenta con FC-10.', 'success');
          return true;
      } catch (e) {
          console.error(e);
          notify('No se pudieron registrar las firmas.', 'error');
          return false;
      } finally {
          setIsProcessing({ active: false, text: '' });
      }
  };

  const registrarFirmaFC10 = async (fc) => {
      if (!fc || !fc.id) return false;
      const estadoActual = estadoInicialFC10(fc);
      if (estadoActual === ESTADOS_FC10.CERRADO) {
          notify('Esta acta ya está cerrada con ambas firmas.', 'warning');
          return false;
      }
      const pendiente = pendienteDeFirma(fc);
      // Un borrador todavía no salió a firmar: primero se envía.
      if (!pendiente) {
          notify('El acta todavía no se envió a firmar. Guardá los cambios primero.', 'warning');
          return false;
      }

      const actualizado = registrarFirma(fc, currentUser, new Date().toISOString());
      setIsProcessing({ active: true, text: 'Registrando firma...' });
      try {
          await persistirFC10(actualizado);

          await registrarAuditoria({
              usuario: currentUser?.username || 'Usuario',
              dependencia: dependenciaActual,
              accion: 'FIRMA_FC10',
              entidad: 'FC10',
              entidadId: actualizado.id,
              detalles: {
                  puesto: pendiente.puesto,
                  firmante: pendiente.nombre,
                  estadoResultante: actualizado.estadoFirma,
                  bienId: actualizado.bienId
              }
          });

          const cerrado = actualizado.estadoFirma === ESTADOS_FC10.CERRADO;
          notify(
              cerrado
                  ? 'Acta cerrada. El bien ya cuenta con FC-10.'
                  : `Firma registrada (${pendiente.puesto}). Ahora falta: ${ESTADO_INFO[actualizado.estadoFirma].descripcion}`,
              'success'
          );
          return true;
      } catch (e) {
          console.error(e);
          notify('No se pudo registrar la firma.', 'error');
          return false;
      } finally {
          setIsProcessing({ active: false, text: '' });
      }
  };

  /**
   * Pone en tramite un acta que quedo fuera del control de firmas.
   *
   * Las actas creadas antes de este modulo no tienen `estadoFirma` y el
   * sistema las trata como cerradas (para no romper lo que ya funcionaba).
   * Si alguna quedo a medio camino, esto la devuelve al circuito: arranca
   * pidiendo la firma del funcionario y el bien vuelve a la bandeja de
   * pendientes hasta que cierren las dos firmas.
   */
  const ponerFC10EnTramite = async (fc) => {
      if (!fc || !fc.id) return false;
      if (!esFC10Legado(fc)) {
          notify('Esta acta ya está en el circuito de firmas.', 'warning');
          return false;
      }
      const actualizado = iniciarTramiteFC10(fc);
      setIsProcessing({ active: true, text: 'Activando circuito de firmas...' });
      try {
          const { error } = await supabase.from('fc10').update({ id: actualizado.id, data: actualizado }).eq('id', actualizado.id);
          if (error) throw error;
          setFc10List(prev => prev.map(f => (f.id === actualizado.id ? actualizado : f)));

          // Al volver a estar en tramite, el bien deja de contar como "con FC-10".
          const bien = bienes.find(b => b.id === actualizado.bienId);
          if (bien && !actualizado.devolucionFecha && bien.hasFC10) {
              const bienActualizado = { ...bien, hasFC10: false };
              const { error: errorBien } = await supabase.from('bens').update(conSello({ data: bienActualizado })).eq('id', bien.id);
              if (errorBien) throw errorBien;
              setBienes(prev => prev.map(b => (b.id === bien.id ? bienActualizado : b)));
          }

          await registrarAuditoria({
              usuario: currentUser?.username || 'Usuario',
              dependencia: dependenciaActual,
              accion: 'FC10_PUESTA_EN_TRAMITE',
              entidad: 'FC10',
              entidadId: actualizado.id,
              detalles: { bienId: actualizado.bienId, funcionario: actualizado.funcionarioNombre }
          });

          notify('Acta puesta en trámite. Ahora falta la firma del funcionario.', 'success');
          return true;
      } catch (e) {
          console.error(e);
          notify('No se pudo poner el acta en trámite.', 'error');
          return false;
      } finally {
          setIsProcessing({ active: false, text: '' });
      }
  };

  const submitResolucionBaja = async (e) => {
      e.preventDefault();
      if (!isAdmin) {
          notify('Solo administración puede resolver solicitudes.', 'error');
          return;
      }
      const { bien, accion, notifOrigen } = resolucionBaja;
      const motivoFinal = motivoResolucion.trim();
      if (!['aprobar', 'rechazar'].includes(accion)) {
          notify('La resolución seleccionada no es válida.', 'warning');
          return;
      }
      if (accion === 'rechazar' && !motivoFinal) {
          notify('Indica el motivo del rechazo para dejar constancia.', 'warning');
          return;
      }
      setIsProcessing({ active: true, text: accion === "aprobar" ? "Aprobando baja..." : "Rechazando solicitud..." });

      try {
          // Encontrar la notificación de solicitud de baja pendiente asociada
          let notifPendiente = notifOrigen || notificaciones.find(
              n => n.tipo === "BAJA_BIEN" && (n.bienId === bien?.id || n.bien_id === bien?.id) && (n.estado === "PENDIENTE" || n.estado === "EN_REVISION")
          );

          if (!notifPendiente?.id || !['PENDIENTE', 'EN_REVISION'].includes(notifPendiente.estado || 'PENDIENTE')) {
              throw new Error('La solicitud ya fue resuelta o no está disponible. Actualiza la bandeja.');
          }
          const { data: filaSolicitud, error: errorSolicitud } = await supabase
              .from('notificaciones').select('data').eq('id', notifPendiente.id).maybeSingle();
          if (errorSolicitud) throw errorSolicitud;
          const solicitudActual = filaSolicitud?.data
              ? (typeof filaSolicitud.data === 'string' ? JSON.parse(filaSolicitud.data) : filaSolicitud.data)
              : null;
          if (!solicitudActual || !['PENDIENTE', 'EN_REVISION'].includes(solicitudActual.estado || 'PENDIENTE')) {
              throw new Error('La solicitud ya fue resuelta por otro usuario. Actualiza la bandeja.');
          }
          notifPendiente = { ...solicitudActual, id: notifPendiente.id };

          const estadoNuevo = accion === "aprobar" ? "APROBADO" : "RECHAZADO";
          const fechaResolucion = new Date().toISOString();
          const solicitanteUsername = notifPendiente?.solicitante || notifPendiente?.solicitadoPor || bien?.bajaSolicitadaPor || "Usuario";

          // Hay dos tipos de solicitud y cada una se resuelve sobre una entidad
          // distinta: BAJA_BIEN da de baja un bien del inventario y
          // BAJA_FUNCIONARIO borra a la persona del padron. Antes las dos
          // pasaban por el camino del bien, con lo que la solicitud de baja de
          // un funcionario se cerraba sin borrar a nadie (la escritura iba
          // contra un bien con id indefinido) y la persona se quedaba en la
          // base para siempre.
          const esSolicitudFuncionario = notifPendiente?.tipo === "BAJA_FUNCIONARIO";
          const nombreFuncionario = notifPendiente?.nombre || "";

          // 1. Aplicar el cambio critico. Va ANTES de cerrar la solicitud a
          //    proposito: si esto falla, la solicitud sigue pendiente y se
          //    puede reintentar. Cerrarla primero dejaba solicitudes
          //    huerfanas que nadie podia volver a resolver.
          if (accion === "aprobar") {
              if (esSolicitudFuncionario) {
                   const funcId = notifPendiente.funcionarioId || notifPendiente.funcionario_id || bien?.id;
                  if (!funcId) throw new Error("la solicitud no tiene funcionario asociado");
                  const { error: errFunc } = await supabase.from("funcionarios").delete().eq("id", funcId);
                  if (errFunc) throw new Error(`no se pudo eliminar al funcionario: ${errFunc.message}`);
                  setFuncionariosPadron(prev => prev.filter(f => f.id !== funcId));
              } // La aprobación de una solicitud de bien registra la decisión de trámite;
                // la baja patrimonial debe resolverse por su expediente administrativo separado.
          }

          // 2. Cerrar la solicitud, ahora que el paso critico salio bien.
          if (notifPendiente) {
              const actor = currentUser?.username || "Admin";
              const historialPrevio = Array.isArray(notifPendiente.historial) && notifPendiente.historial.length
                  ? notifPendiente.historial
                  : [{ estado: 'PENDIENTE', usuario: notifPendiente.solicitante || 'Usuario', fecha: notifPendiente.created_at || notifPendiente.fecha || null, motivo: notifPendiente.motivo || '' }];
              const notifActualizada = {
                  ...notifPendiente,
                  estado: estadoNuevo,
                  motivoResolucion: motivoFinal,
                  resueltoPor: actor,
                  resueltoEn: fechaResolucion,
                  resueltoFecha: fechaResolucion,
                  historial: [...historialPrevio, { estado: estadoNuevo, usuario: actor, fecha: fechaResolucion, motivo: motivoFinal }]
              };
               const { data: filaResuelta, error: errNotif } = await supabase.from("notificaciones").update({ data: notifActualizada }).eq("id", notifPendiente.id).select('id').maybeSingle();
              if (errNotif) throw new Error(`no se pudo cerrar la solicitud: ${errNotif.message}`);
               if (!filaResuelta) throw new Error('No se actualizó la solicitud. Puede que otro administrador ya la haya resuelto; actualiza la bandeja.');
              setNotificaciones(prev => prev.map(n => n.id === notifPendiente.id ? notifActualizada : n));
          }

          // 3. Crear notificación directa en el buzón de quien solicitó la baja
          if (solicitanteUsername) {
              const notifId = generateId();
              const rotuloTxt = bien?.rotulo ? `#${bien.rotulo}` : "";
              const esFuncionario = esSolicitudFuncionario;
              const sujeto = esFuncionario
                  ? (nombreFuncionario || "el funcionario del padrón")
                  : (bien?.descripcion || rotuloTxt);
              const rotuloAsunto = esFuncionario
                  ? `Funcionario ${nombreFuncionario || ""}`.trim()
                  : `Bien ${rotuloTxt}`;
              const notifUsuario = {
                  id: notifId,
                  tipoRegistro: "NOTIFICACION",
                  usuarioDestino: solicitanteUsername,
                  accion,
                  titulo: accion === "aprobar" ? `Solicitud de baja aprobada: ${rotuloAsunto}` : `Solicitud de baja rechazada: ${rotuloAsunto}`,
                  mensaje: accion === "aprobar"
                      ? `La solicitud de baja para ${esFuncionario ? "el funcionario" : "el bien"} "${sujeto}" fue aprobada para continuar su trámite administrativo. Esta decisión no da de baja el bien del inventario.${motivoFinal ? " Observación: " + motivoFinal : ""}`
                      : `La solicitud de baja para ${esFuncionario ? "el funcionario" : "el bien"} "${sujeto}" fue rechazada.${motivoFinal ? " Motivo: " + motivoFinal : ""}`,
                  leido: false,
                  fecha: new Date().toISOString(),
                  bienId: esFuncionario ? undefined : bien.id,
                  funcionarioId: esFuncionario ? notifPendiente?.funcionarioId : undefined
              };
              setNotificaciones(prev => [notifUsuario, ...prev]);
              await supabase.from("notificaciones").insert([{ id: notifId, data: notifUsuario }]);
          }

          // Registrar la resolución de la solicitud (la aprobación no da de
          // baja patrimonialmente el bien; eso requiere expediente separado).
          await registrarAuditoria({
              usuario: currentUser?.username || "Admin",
              dependencia: dependenciaActual,
              accion: accion === "aprobar"
                  ? (esSolicitudFuncionario ? "APROBAR_BAJA_FUNCIONARIO" : "APROBAR_SOLICITUD_BAJA")
                  : (esSolicitudFuncionario ? "RECHAZAR_BAJA_FUNCIONARIO" : "RECHAZAR_SOLICITUD_BAJA"),
              entidad: esSolicitudFuncionario ? "FUNCIONARIO" : "SOLICITUD_BAJA",
              entidadId: esSolicitudFuncionario ? notifPendiente?.funcionarioId : notifPendiente?.id,
              detalles: esSolicitudFuncionario
                  ? { nombre: nombreFuncionario, cedula: notifPendiente?.cedula, motivo: motivoFinal, solicitante: solicitanteUsername }
                  : { rotulo: bien?.rotulo, motivo: motivoFinal, solicitante: solicitanteUsername }
          });

          notify(
              accion === "aprobar"
              ? (esSolicitudFuncionario ? "Eliminación aprobada y notificada al usuario." : "Solicitud aprobada para continuar el trámite; el bien permanece en el inventario.")
                  : "Solicitud rechazada y notificada al usuario.",
              "success"
          );
      } catch (e) {
          console.error("Error al resolver baja:", e);
          notify("Error al procesar la resolución.", "error");
      } finally {
          setIsProcessing({ active: false, text: "" });
          setResolucionBaja(null);
          setMotivoResolucion("");
      }
  };

  const confirmDeleteAction = async () => {
      if (!itemToDelete) return; 
      const { type, id, username, item } = itemToDelete;
      try { 
          let res = { error: null };
          if (type === 'requestBajaFuncionario') {
              if (!motivoSolicitudBaja.trim()) {
                  return notify('Debe ingresar el motivo de la solicitud.', 'warning');
              }
              const solicitudId = generateId();
              res = await supabase.rpc('crear_solicitud_baja', {
                p_solicitud_id: solicitudId,
                p_tipo: 'BAJA_FUNCIONARIO',
                p_entidad_id: String(item.id || id),
                p_motivo: motivoSolicitudBaja.trim()
              });

              if (!res.error) {
                notify('Solicitud enviada con éxito al administrador.', 'success');
                setMotivoSolicitudBaja('');
                setItemToDelete(null);
                cargarNotificaciones();

                await registrarAuditoria({
                  usuario: currentUser?.username || 'Usuario',
                  dependencia: dependenciaActual,
                  accion: 'SOLICITUD_BAJA_FUNCIONARIO',
                  entidad: 'FUNCIONARIO',
                  entidadId: item.id || id,
                  detalles: { nombre: item?.nombre, cedula: item?.cedula, motivo: motivoSolicitudBaja.trim() }
                });
              } else {
                console.error('No se pudo enviar la solicitud de baja del funcionario:', res.error);
                notify(`No se pudo enviar la solicitud. ${res.error.message || 'Comprueba la conexión y vuelve a intentarlo.'}`, 'error');
              }
              return;
          }
          if (type === 'requestBaja') {
              if (!motivoSolicitudBaja.trim()) {
                  return notify("Debe ingresar el motivo de la baja.", "warning");
              }
              const solicitudId = generateId();
              res = await supabase.rpc('crear_solicitud_baja', {
                p_solicitud_id: solicitudId,
                p_tipo: 'BAJA_BIEN',
                p_entidad_id: String(item.id || id),
                p_motivo: motivoSolicitudBaja.trim()
              });
              
              if (!res.error) { 
                notify("Solicitud de baja enviada con éxito al administrador.", "success"); 
                setMotivoSolicitudBaja('');
                setItemToDelete(null);
                cargarNotificaciones(); 

                await registrarAuditoria({
                  usuario: currentUser?.username || 'Usuario',
                  dependencia: dependenciaActual,
                  accion: 'SOLICITUD_BAJA',
                  entidad: 'BIEN',
                  entidadId: item.id || id,
                  detalles: { rotulo: item?.rotulo, descripcion: item?.descripcion, motivo: motivoSolicitudBaja.trim() }
                });
              } else {
                console.error('No se pudo enviar la solicitud de baja del bien:', res.error);
                notify(`No se pudo enviar la solicitud. ${res.error.message || 'Comprueba la conexión y vuelve a intentarlo.'}`, 'error');
              }
          } else {
              // Borrado diferido con Deshacer (6s): aplica local ya, confirma remoto después.
              const snapshot = item ? { ...item } : null;
              const esBaja = type === 'bien' && item?.estadoConservacion !== 'De Baja';
              let plan = null;
              if (type === 'bien') {
                  if (esBaja) {
                      plan = {
                          etiqueta: 'Bien dado de baja.',
                          aplicar: () => setBienes(prev => prev.map(b => b.id === id ? { ...b, estadoConservacion: 'De Baja' } : b)),
                          revertir: () => snapshot && setBienes(prev => prev.map(b => b.id === id ? snapshot : b)),
                          remoto: async () => {
                              const r = await supabase.from('bens').update(conSello({ data: { ...item, estadoConservacion: 'De Baja' } })).eq('id', id);
                              await registrarAuditoria({
                                  usuario: currentUser?.username || 'Usuario',
                                  dependencia: dependenciaActual,
                                  accion: 'ELIMINACION_O_BAJA',
                                  entidad: 'BIEN',
                                  entidadId: id,
                                  detalles: { rotulo: item?.rotulo, descripcion: item?.descripcion, estadoPrevio: item?.estadoConservacion }
                              });
                              return r;
                          }
                      };
                  } else {
                      plan = {
                          etiqueta: 'Registro eliminado.',
                          aplicar: () => setBienes(prev => prev.filter(b => b.id !== id)),
                          revertir: () => snapshot && setBienes(prev => (prev.some(b => b.id === id) ? prev : [...prev, snapshot])),
                          remoto: async () => {
                              const r = await supabase.from('bens').delete().eq('id', id);
                              await registrarAuditoria({
                                  usuario: currentUser?.username || 'Usuario',
                                  dependencia: dependenciaActual,
                                  accion: 'ELIMINACION_O_BAJA',
                                  entidad: 'BIEN',
                                  entidadId: id,
                                  detalles: { rotulo: item?.rotulo, descripcion: item?.descripcion, estadoPrevio: item?.estadoConservacion }
                              });
                              return r;
                          }
                      };
                  }
              }
              else if (type === 'fc10' || type === 'fc11' || type === 'fc04') {
                  const tabla = type;
                  const quita = type === 'fc10' ? setFc10List : type === 'fc11' ? setFc11List : setFc04List;
                  plan = {
                      etiqueta: 'Documento eliminado.',
                      aplicar: () => quita(prev => prev.filter(f => f.id !== id)),
                      revertir: () => snapshot && quita(prev => (prev.some(f => f.id === id) ? prev : [...prev, snapshot])),
                      remoto: () => supabase.from(tabla).delete().eq('id', id)
                  };
              }
              else if (type === 'usuario') {
                  if (rolDesdeCargo(itemToDelete.cargo) === 'dev' && !esDesarrollador) {
                      return notify('Solo el Desarrollador del Sistema gestiona esa cuenta.', 'error');
                  }
                  plan = {
                      etiqueta: 'Usuario eliminado.',
                      aplicar: () => setUsuariosList(prev => prev.filter(u => u.username !== username)),
                      revertir: () => snapshot && setUsuariosList(prev => (prev.some(u => u.username === snapshot.username) ? prev : [...prev, snapshot])),
                      remoto: () => supabase.from('usuarios').delete().eq('username', username)
                  };
              }
              else if (type === 'funcionario') {
                  plan = {
                      etiqueta: 'Funcionario eliminado del padrón.',
                      aplicar: () => setFuncionariosPadron(prev => prev.filter(f => f.id !== id)),
                      revertir: () => snapshot && setFuncionariosPadron(prev => (prev.some(f => f.id === id) ? prev : [...prev, snapshot])),
                      remoto: () => supabase.from('funcionarios').delete().eq('id', id)
                  };
              }
              if (plan) programarBorrado(plan);
          }
      } catch { 
        notify("Error de red.", "error"); 
      } finally { 
        setItemToDelete(null); 
      }
  };

  return {
    isBulkQR, setIsBulkQR, qrTargetBien, setQrTargetBien,
    isQRModalOpen, setIsQRModalOpen,
    isBienModalOpen, setIsBienModalOpen, bienEditing, setBienEditing, bienFormRef,
    isFC10ModalOpen, setIsFC10ModalOpen, fc10TargetBien, setFc10TargetBien,
    fc10Editing, setFc10Editing,
    isFC11ModalOpen, setIsFC11ModalOpen, fc11TargetBien, setFc11TargetBien,
    fc11Editing, setFc11Editing, fc11FormNumber, setFc11FormNumber,
    isFC04ModalOpen, setIsFC04ModalOpen, fc04Editing, setFc04Editing,
    fc04Items, setFc04Items, fc04SinMovimiento, setFc04SinMovimiento,
    isFC03ModalOpen, setIsFC03ModalOpen, fc03Config, setFc03Config,
    fc03FuncionarioTexto, setFc03FuncionarioTexto,
    showFC03FuncDropdown, setShowFC03FuncDropdown,
    isUsuarioModalOpen, setIsUsuarioModalOpen, usuarioEditing, setUsuarioEditing,
    isSaving, setIsSaving,
    confirmBackupModal, setConfirmBackupModal,
    resolucionBaja, setResolucionBaja, motivoResolucion, setMotivoResolucion,
    fileInputRef, showUnsavedChangesModal, setShowUnsavedChangesModal,
    scanParaConteo, setScanParaConteo,
    modoCampo, setModoCampo, ultimoEscaneo, setUltimoEscaneo,
    openFichaBien, openFC03Modal, executeGenerateFC03,
    openResolucionModal, marcarSolicitudEnRevision, actualizarSolicitud, openFC10Modal, openFC11Modal, openFC04Modal,
    handleAddFC04Item, handleRemoveFC04Item, handleFC04ItemChange,
    handleScanSuccess,
    saveBien, saveUsuario, saveFC11, registrarFirmasFC11, saveFC04, saveFC10, registrarFirmaFC10, registrarAmbasFirmasFC10, ponerFC10EnTramite,
    submitResolucionBaja, confirmDeleteAction
  };
}
