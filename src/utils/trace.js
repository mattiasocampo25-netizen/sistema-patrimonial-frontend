export function crearTraceId(prefijo = 'sigep') {
  const uuid = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefijo}-${uuid}`;
}

export function conTrace(detalles, traceId = crearTraceId()) {
  if (!detalles || typeof detalles !== 'object' || Array.isArray(detalles)) {
    return { trace_id: traceId, detalle: detalles ?? '' };
  }
  return { ...detalles, trace_id: traceId };
}
