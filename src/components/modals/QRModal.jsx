import Dialogo from '../ui/Dialogo';
import React, { useState, useEffect } from 'react';
import { BROTHER_TEMPLATE_KEY, DEFAULT_BROTHER_TEMPLATE_PATH } from '../../services/brotherPrint';

export default function QRModal({ isOpen, onClose, isBulk, bien, onPrintBrother, onConfirmPrinted, onDownloadLabel, onBulkLabelZip, onBulkSimpleZip, STYLES }) {
  const [isPrinting, setIsPrinting] = useState(false);
  const [sentToPrinter, setSentToPrinter] = useState(false);
  const [templatePath, setTemplatePath] = useState(() => {
    try {
      const saved = localStorage.getItem(BROTHER_TEMPLATE_KEY) || '';
      return !saved || /(?:^|[\\/])ql800-dk1201\.lbx$/i.test(saved) ? DEFAULT_BROTHER_TEMPLATE_PATH : saved;
    } catch { return DEFAULT_BROTHER_TEMPLATE_PATH; }
  });
  const [copies, setCopies] = useState(1);

  useEffect(() => { setSentToPrinter(false); }, [bien?.id, isOpen]);
  const printBrother = async () => {
    if (isPrinting || !bien) return;
    setIsPrinting(true); setSentToPrinter(false);
    try {
      localStorage.setItem(BROTHER_TEMPLATE_KEY, templatePath.trim());
      const result = await onPrintBrother?.(bien, templatePath, Number(copies));
      if (result) setSentToPrinter(true);
    } finally { setIsPrinting(false); }
  };
  if (!isOpen) return null;

  const title = isBulk ? 'Generar lote de QRs' : 'Código QR del bien';
  const subtitle = isBulk ? 'Exportá las etiquetas de los bienes filtrados' : (bien?.rotulo || 'Bien patrimonial');
  const buttonClass = 'flex min-h-11 items-center justify-center gap-2 rounded-control px-4 text-sm font-bold transition-all active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50';
  const primary = `${buttonClass} bg-brand text-content-inverse hover:bg-brand-hover`;
  const secondary = `${buttonClass} border border-line bg-surface-1 text-content-2 hover:bg-surface-3`;

  return (
    <Dialogo className={STYLES.modalOverlay}>
      <div className={`${STYLES.modalContent} qr-modal-dialog w-full max-w-xl overflow-hidden !rounded-[20px] border border-line shadow-pop`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line bg-surface-1 px-5 py-4 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-text shadow-sm"><i className="fa-solid fa-qrcode text-xl" aria-hidden="true" /></div>
            <div className="min-w-0"><p className="mb-0.5 text-[10px] font-black uppercase tracking-[.18em] text-brand-text">Gestión patrimonial</p><h3 className="truncate text-lg font-black tracking-tight text-content-1 sm:text-xl">{title}</h3><p className="truncate text-xs text-content-3">{subtitle}</p></div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-content-3 transition hover:bg-surface-3 hover:text-content-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"><i className="fa-solid fa-xmark text-lg" aria-hidden="true" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface-2/30 p-4 custom-scrollbar sm:p-6">
          {!isBulk ? (
            <div className="mx-auto max-w-2xl">
                <section className="rounded-2xl border border-brand/25 bg-gradient-to-br from-brand-soft/70 to-surface-1 p-5 shadow-card sm:p-6" aria-label="Impresión Brother">
                  <div className="mb-4 flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-content-inverse"><i className="fa-solid fa-print" aria-hidden="true" /></div><div><h4 className="text-sm font-black text-content-1">Imprimir en Brother QL-800</h4><p className="mt-0.5 text-xs leading-relaxed text-content-3">Envío directo a la plantilla de etiqueta conectada por USB.</p></div></div>
                  <details className="qr-template-settings mb-4 rounded-xl border border-line bg-surface-1/60 px-3 py-2">
                    <summary className="cursor-pointer list-none text-xs font-bold text-content-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">Configurar ruta de plantilla (.lbx)</summary>
                    <div className="mt-3"><label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-content-3" htmlFor="brother-template-path">Ruta local de la plantilla</label><input id="brother-template-path" type="text" value={templatePath} onChange={event => setTemplatePath(event.target.value)} placeholder="C:\\Etiquetas\\SIGEP_QL800.lbx" spellCheck={false} className="mb-1 w-full rounded-xl border border-line bg-surface-1 px-3 py-2.5 text-xs text-content-1 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20" /><p className="text-xs text-content-3">Usá la ruta completa si la plantilla está en otra carpeta. Requiere b-PAC instalado y activo en el navegador.</p></div>
                  </details>
                  <div className="flex items-end gap-2"><label className="text-[11px] font-bold uppercase tracking-wide text-content-3">Copias<input id="brother-copies" type="number" min="1" max="20" value={copies} onChange={event => setCopies(event.target.value)} className="mt-1 block h-11 w-20 rounded-xl border border-line bg-surface-1 px-3 text-sm font-bold text-content-1 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20" /></label><button type="button" onClick={printBrother} disabled={isPrinting || !templatePath.trim() || !Number.isInteger(Number(copies)) || Number(copies) < 1 || Number(copies) > 20} className={`${buttonClass} flex-1 bg-brand text-content-inverse hover:bg-brand-hover`}>{isPrinting ? <><i className="fa-solid fa-circle-notch fa-spin" />Enviando…</> : <><i className="fa-solid fa-print" />Imprimir QR directo</>}</button></div>
                  <a href="/templates/SIGEP_QL800_CORREGIDO.lbx" download="SIGEP_QL800.lbx" className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand-text underline underline-offset-2"><i className="fa-solid fa-download" />Descargar plantilla</a>
                  {sentToPrinter && <button type="button" onClick={async () => { if (await onConfirmPrinted?.(bien.id)) setSentToPrinter(false); }} className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-success/30 bg-success-soft px-3 text-xs font-black text-success"><i className="fa-solid fa-check" />Confirmar etiqueta impresa</button>}
                </section>
                <div className="mt-3" aria-label="Descargas"><button type="button" onClick={() => onDownloadLabel(bien, false)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-line bg-transparent px-3 text-xs font-semibold text-content-2 transition hover:border-brand hover:bg-brand-soft hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"><i className="fa-solid fa-file-image" />Descargar etiqueta PNG</button></div>
            </div>
          ) : (
            <section className="mx-auto max-w-2xl rounded-2xl border border-line bg-surface-1 p-5 shadow-card sm:p-7"><div className="mb-6 flex items-start gap-4"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-text"><i className="fa-solid fa-layer-group text-lg" /></div><div><h4 className="text-lg font-black text-content-1">Lote masivo de códigos QR</h4><p className="mt-1 text-sm leading-relaxed text-content-3">Se generará un archivo ZIP con los bienes actualmente filtrados.</p></div></div><div className="grid gap-3 sm:grid-cols-2"><button type="button" onClick={onBulkLabelZip} className={primary}><i className="fa-solid fa-file-zipper" />Etiquetas completas ZIP</button><button type="button" onClick={onBulkSimpleZip} className={secondary}><i className="fa-solid fa-qrcode" />QR simples ZIP</button></div></section>
          )}
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-surface-1 px-5 py-3 sm:px-7"><span className="text-[11px] text-content-3"><i className="fa-solid fa-shield-halved mr-1.5 text-brand-text" />QR vinculado al identificador del bien</span><button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-xs font-bold text-content-2 transition hover:bg-surface-3">Cerrar</button></footer>
      </div>
    </Dialogo>
  );
}
