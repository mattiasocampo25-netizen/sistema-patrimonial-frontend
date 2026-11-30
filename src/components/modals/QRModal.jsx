import Dialogo from '../ui/Dialogo';
import React, { useState, useEffect } from 'react';
import { BROTHER_TEMPLATE_KEY } from '../../services/brotherPrint';

export default function QRModal({
  isOpen,
  onClose,
  isBulk,
  bien,
  onPrintBrother,
  onConfirmPrinted,
  onDownloadLabel,
  onDownloadSimpleQR,
  onBulkLabelZip,
  onBulkSimpleZip,
  STYLES
}) {
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewType, setPreviewType] = useState('label'); // 'label' o 'simple'
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [sentToPrinter, setSentToPrinter] = useState(false);
  const [templatePath, setTemplatePath] = useState(() => {
    try { return localStorage.getItem(BROTHER_TEMPLATE_KEY) || ''; }
    catch { return ''; }
  });
  const [copies, setCopies] = useState(1);

  useEffect(() => { setSentToPrinter(false); }, [bien?.id, isOpen]);

  const printBrother = async () => {
    if (isPrinting || !bien) return;
    setIsPrinting(true);
    setSentToPrinter(false);
    try {
      localStorage.setItem(BROTHER_TEMPLATE_KEY, templatePath.trim());
      const result = await onPrintBrother?.(bien, templatePath, Number(copies));
      if (result) setSentToPrinter(true);
    } finally {
      setIsPrinting(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    if (isOpen && bien && !isBulk) {
      const loadPreview = async () => {
        setIsGenerating(true);
        try {
          let url = null;
          if (previewType === 'label' && onDownloadLabel) {
            url = await onDownloadLabel(bien, true);
          } else if (previewType === 'simple' && onDownloadSimpleQR) {
            url = await onDownloadSimpleQR(bien, true);
          }
          if (isMounted) setPreviewUrl(url);
        } catch (e) {
          console.error("Error al generar previsualización:", e);
        } finally {
          if (isMounted) setIsGenerating(false);
        }
      };

      loadPreview();
    } else {
      setPreviewUrl(null);
    }

    return () => {
      isMounted = false;
    };
  }, [isOpen, bien, isBulk, previewType, onDownloadSimpleQR, onDownloadLabel]);

  if (!isOpen) return null;

  return (
    <Dialogo className={STYLES.modalOverlay}>
      <div className={STYLES.modalContent + " max-w-md"}>

        {/* Cabecera */}
        <div className="px-7 py-5 border-b border-line dark:border-zinc-800/80 bg-surface-1 dark:bg-surface-2 flex justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-card bg-surface-3 dark:bg-surface-1/10 text-content-1 dark:text-white shrink-0">
              <i className="fa-solid fa-qrcode text-lg"></i>
            </div>
            <div>
              <h3 className="text-lg font-bold tracking-tight text-content-1 dark:text-white">
                {isBulk ? "Generar Lote Masivo de QRs" : "Vista Previa de Código / Etiqueta"}
              </h3>
              <p className="text-xs text-content-3 dark:text-content-3 tabular-nums">
                {isBulk ? "Exportación comprimida en ZIP" : `Rótulo: ${bien?.rotulo || 'S/R'}`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            title="Cerrar" aria-label="Cerrar"
            className="flex h-9 w-9 items-center justify-center rounded-control text-content-3 hover:text-content-1 dark:hover:text-white hover:bg-surface-3 dark:hover:bg-surface-1/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand motion cursor-pointer shrink-0">

            <i className="fa-solid fa-xmark text-base"></i>
          </button>
        </div>

        {/* Cuerpo */}
        <div className="p-7 space-y-5 bg-surface-1 dark:bg-surface-2">

          {!isBulk ? (
            <>
              {/* Selector de Pestañas: Etiqueta vs QR Simple */}
              <div className="flex rounded-card bg-surface-3 dark:bg-surface-1/5 p-1 border border-line/60 dark:border-white/5">
                <button
                  onClick={() => setPreviewType('label')}
                  className={`flex-1 py-2.5 rounded-control text-xs font-semibold motion cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${ previewType === 'label' ? 'bg-surface-1 dark:bg-surface-3 text-content-1 dark:text-white shadow-xs' : 'text-content-3 hover:text-content-1 dark:hover:text-zinc-200' }`}
                >
                  Etiqueta Completa
                </button>
                <button
                  onClick={() => setPreviewType('simple')}
                  className={`flex-1 py-2.5 rounded-control text-xs font-semibold motion cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${ previewType === 'simple' ? 'bg-surface-1 dark:bg-surface-3 text-content-1 dark:text-white shadow-xs' : 'text-content-3 hover:text-content-1 dark:hover:text-zinc-200' }`}
                >
                  Solo Código QR
                </button>
              </div>

              {/* Visor de Previsualización */}
              <div className="flex flex-col items-center justify-center p-6 bg-surface-3 dark:bg-surface-1 rounded-card border border-line/80 dark:border-zinc-800 min-h-[240px] relative">
                {isGenerating ? (
                  <div className="flex flex-col items-center justify-center gap-2.5">
                    <i className="fa-solid fa-circle-notch fa-spin text-2xl text-content-3"></i>
                    <span className="text-xs font-medium text-content-3">Generando código QR...</span>
                  </div>
                ) : previewUrl ? (
                  <div className="p-3 bg-surface-1 rounded-card shadow-sm border border-line/80 flex items-center justify-center">
                    <img
                      src={previewUrl}
                      alt="Vista previa del QR"
                      className="max-h-[210px] max-w-full object-contain rounded-lg"
                    />
                  </div>
                ) : (
                  <span className="text-xs font-medium text-content-3">No hay vista previa disponible</span>
                )}
              </div>

              <div className="space-y-3 rounded-card border border-line bg-surface-2 p-4">
                <div>
                  <h4 className="text-sm font-bold text-content-1">Brother QL-800 · DK-1201</h4>
                  <p className="mt-1 text-xs text-content-3">Imprime el diseño de P-touch con el QR de este bien.</p>
                </div>
                <label className="block text-xs font-semibold text-content-2" htmlFor="brother-template-path">
                  Plantilla .lbx en esta PC
                </label>
                <input
                  id="brother-template-path"
                  type="text"
                  value={templatePath}
                  onChange={(event) => setTemplatePath(event.target.value)}
                  placeholder="C:\\ruta\\de\\la\\plantilla.lbx"
                  spellCheck={false}
                  className="w-full rounded-control border border-line bg-surface-1 px-3 py-2 text-xs text-content-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                />
                <div className="flex items-end gap-2">
                  <label className="text-xs font-semibold text-content-2" htmlFor="brother-copies">
                    Copias
                    <input id="brother-copies" type="number" min="1" max="20" value={copies}
                      onChange={(event) => setCopies(event.target.value)}
                      className="mt-1 block w-20 rounded-control border border-line bg-surface-1 px-2 py-2 text-sm text-content-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand" />
                  </label>
                  <button type="button" onClick={printBrother} disabled={isPrinting || !templatePath.trim()}
                    className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-control bg-zinc-900 px-4 text-sm font-bold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-surface-1 dark:text-content-1">
                    <i className={`fa-solid ${isPrinting ? 'fa-circle-notch fa-spin' : 'fa-print'}`} aria-hidden="true" />
                    {isPrinting ? 'Enviando...' : 'Imprimir etiqueta'}
                  </button>
                </div>
                <a href="/templates/ql800-dk1201.lbx" download="SIGEP_QL800_DK1201.lbx" className="inline-block text-xs font-semibold text-brand-text underline underline-offset-2">
                  Descargar copia de la plantilla
                </a>
                {sentToPrinter && (
                  <button type="button" onClick={async () => { if (await onConfirmPrinted?.(bien.id)) setSentToPrinter(false); }}
                    className="w-full min-h-10 rounded-control border border-brand/40 bg-brand-soft px-3 text-sm font-bold text-brand-text">
                    Confirmar que la etiqueta salió correctamente
                  </button>
                )}
              </div>

              {/* Botones de Descarga */}
              <div className="pt-2 grid grid-cols-1 gap-2.5">
                <button
                  onClick={() => onDownloadLabel(bien, false)}
                  className="w-full h-10 px-5 rounded-control bg-zinc-900 hover:bg-zinc-800 dark:bg-surface-1 dark:hover:bg-surface-3 text-white dark:text-content-1 text-[13px] font-bold motion flex items-center justify-center gap-2 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <i className="fa-solid fa-download"></i> Descargar Etiqueta Completa (PNG)
                </button>

                <button
                  onClick={() => onDownloadSimpleQR(bien, false)}
                  className="w-full h-10 px-4 rounded-control text-[13px] font-semibold text-content-2 dark:text-content-3 hover:bg-surface-3 dark:hover:bg-surface-1/10 motion border border-line dark:border-zinc-800 flex items-center justify-center gap-2 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <i className="fa-solid fa-qrcode"></i> Descargar Solo Código QR (PNG)
                </button>
              </div>
            </>
          ) : (
            /* Lote Masivo (ZIP) */
            <div className="space-y-4">
              <div className="p-4 rounded-card bg-surface-3 dark:bg-surface-1/5 border border-line/80 dark:border-white/5">
                <p className="text-xs font-medium text-content-1 dark:text-content-3 leading-relaxed">
                  Se generará un paquete comprimido <strong>.ZIP</strong> con todos los bienes actualmente filtrados.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  onClick={onBulkLabelZip}
                  className="py-3 px-4 h-10 rounded-control bg-zinc-900 hover:bg-zinc-800 dark:bg-surface-1 dark:hover:bg-surface-3 text-white dark:text-content-1 text-[13px] font-bold motion flex items-center justify-center gap-2 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <i className="fa-solid fa-file-zipper"></i> Descargar Etiquetas ZIP
                </button>
                <button
                  onClick={onBulkSimpleZip}
                  className="py-3 px-4 h-10 rounded-control text-[13px] font-semibold text-content-2 dark:text-content-3 hover:bg-surface-3 dark:hover:bg-surface-1/10 motion border border-line dark:border-zinc-800 flex items-center justify-center gap-2 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <i className="fa-solid fa-qrcode"></i> Descargar QRs Simples ZIP
                </button>
              </div>
            </div>
          )}

        </div>

      </div>
    </Dialogo>
  );
}
