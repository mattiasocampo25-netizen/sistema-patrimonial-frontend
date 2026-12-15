import { useState, useCallback, useRef, useEffect } from 'react';

// Sistema de notificaciones flotantes (extraído de App.jsx, Fase 1).
// Misma API que el código original: [toasts, addToast].
// opts: { duration, action: { label, onClick } } para toasts con acción.
export function useToasts() {
  const [toasts, setToasts] = useState([]);
  // Los timers se guardan para poder cancelarlos: antes el setTimeout de
  // auto-descarte no se limpiaba nunca, disparaba contra toasts ya quitados
  // y sobrevivia al desmontaje del componente.
  const timersRef = useRef(new Map());
  const keysRef = useRef(new Map());

  const quitarToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
      keysRef.current.delete(id);
    }
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const addToast = useCallback((message, type = 'success', opts = {}) => {
    const id = Date.now() + Math.random().toString(36).slice(2, 11);
    setToasts(prev => {
      // No apilar confirmaciones idénticas: actualizamos el aviso existente
      // y mantenemos una cola corta para no tapar la interfaz.
      const repetido = prev.find(t => t.message === message && t.type === type);
      if (repetido) {
        const actualizado = { ...repetido, id, action: opts.action || repetido.action || null };
        return [...prev.filter(t => t.id !== repetido.id), actualizado].slice(-4);
      }
      return [...prev, { id, message, type, action: opts.action || null }].slice(-4);
    });
    const toastKey = `${type}:${message}`;
    const anterior = [...keysRef.current.entries()].find(([, key]) => key === toastKey);
    if (anterior) {
      const anteriorTimer = timersRef.current.get(anterior[0]);
      if (anteriorTimer) clearTimeout(anteriorTimer);
      timersRef.current.delete(anterior[0]);
      keysRef.current.delete(anterior[0]);
    }
    const timer = setTimeout(() => {
      timersRef.current.delete(id);
      keysRef.current.delete(id);
      setToasts(prev => prev.filter(t => t.id !== id));
    }, opts.duration || 4500);
    timersRef.current.set(id, timer);
    keysRef.current.set(id, toastKey);
    return id;
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    const keys = keysRef.current;
    return () => {
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
      keys.clear();
    };
  }, []);

  return { toasts, addToast, quitarToast };
}
