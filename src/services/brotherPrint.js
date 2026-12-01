// b-PAC solo puede abrir una plantilla del sistema de archivos de la PC que
// tiene conectada la impresora. La ruta se guarda únicamente en este navegador.
export const BROTHER_TEMPLATE_KEY = 'sigep_brother_ql800_template';
export const BROTHER_AGENT_URLS = ['https://localhost:49190', 'https://127.0.0.1:49190'];
export const BROTHER_AGENT_URL = BROTHER_AGENT_URLS[0];
async function firstAgentResponse(requests) {
  const results = await Promise.allSettled(requests);
  const fulfilled = results.find(result => result.status === 'fulfilled');
  if (!fulfilled) throw new Error('Agente local no disponible. Iniciá SIGEP Print Agent.');
  return fulfilled.value;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function printBrotherLabel({ bien, templatePath, copies = 1 }) {
  const id = String(bien?.id || '').trim();
  if (!UUID_PATTERN.test(id)) throw new Error('El bien no tiene un identificador QR válido.');
  const path = String(templatePath || '').trim();
  if (!Number.isInteger(copies) || copies < 1 || copies > 20) {
    throw new Error('La cantidad debe estar entre 1 y 20 etiquetas.');
  }
  if (typeof navigator === 'undefined' || !/Win/i.test(navigator.platform)) {
    throw new Error('La impresión Brother por USB requiere Windows.');
  }

  // Camino recomendado: el agente local incluye la plantilla y evita rutas
  // dependientes del usuario. Si no está instalado, se conserva el b-PAC web.
  const origin = window.location.hostname === 'localhost'
    ? 'https://sigep-inventario.vercel.app'
    : window.location.origin;
  const qrUrl = `${origin}/?id=${encodeURIComponent(id)}`;
  try {
    const agentRequest = firstAgentResponse(BROTHER_AGENT_URLS.map(url => fetch(`${url}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, qrUrl, copies, rotulo: bien.rotulo || id }),
    })));
    const timeout = new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('Agente no disponible.'), { name: 'AgentTimeout' })), 1800));
    const response = await Promise.race([agentRequest, timeout]);
    const result = await response.json().catch(() => ({}));
    if (response.ok && result.ok) return { qrUrl, copies, agent: true };
    if (response.status !== 404 && result.error) throw new Error(result.error);
  } catch (error) {
    if (error?.name !== 'TypeError' && error?.name !== 'AbortError' && error?.name !== 'TimeoutError') throw error;
  }

  // Archivo oficial de Brother copiado del SDK instalado, servido sin modificar.
  if (!path) throw new Error('Indicá la ruta local de la plantilla .lbx.');

  const bpacUrl = '/vendor/bpac.js';
  const bpac = await import(/* @vite-ignore */ bpacUrl);
  if (!bpac.IsExtensionInstalled()) {
    throw new Error('Falta activar la extensión Brother b-PAC en este navegador.');
  }

  const document = bpac.IDocument;
  let opened = false;
  let started = false;
  try {
    opened = await document.Open(path);
    if (!opened) throw new Error('No se pudo abrir la plantilla .lbx en esta PC. Revisá su ruta.');

    const barcodeIndex = await document.GetBarcodeIndex('QRBien');
    if (!Number.isInteger(barcodeIndex) || barcodeIndex < 0) {
      throw new Error('La plantilla no contiene el objeto QRBien.');
    }
    if (!await document.SetBarcodeData(barcodeIndex, qrUrl)) {
      throw new Error('Brother no pudo actualizar el QR de la plantilla.');
    }

    started = await document.StartPrint(`SIGEP ${bien.rotulo || id}`, 0);
    if (!started) throw new Error('La QL-800 no aceptó el trabajo de impresión.');
    if (!await document.PrintOut(copies, 0)) {
      throw new Error('No se pudo enviar la etiqueta a la QL-800.');
    }
    if (!await document.EndPrint()) {
      throw new Error('Brother no pudo finalizar el trabajo de impresión.');
    }
    started = false;
    return { qrUrl, copies };
  } finally {
    if (started) {
      try { await document.EndPrint(); } catch { /* conservar el error principal */ }
    }
    if (opened) {
      try { await document.Close(); } catch { /* conservar el error principal */ }
    }
  }
}
