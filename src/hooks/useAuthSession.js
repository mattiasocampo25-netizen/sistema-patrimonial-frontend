import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { INACTIVITY_LIMIT_MS } from '../constants/appConstants';
import { leerUsuarioLocal, registrarActividadLocal, sesionLocalExpirada, sesionMarcadaLocal } from '../utils/sesionLocal';
import { normalizarEntradaAcceso, validarPassword, construirSesion, estadoProteccionLogin, registrarFalloLogin, limpiarProteccionLogin, CORREOS_AUTH_PERSONALES } from '../utils/authInput';
import { APP_VERSION } from '../utils/helpers';
import { clearOfflineQueue } from '../services/offlineSyncService';

// Sesión y autenticación (extraído de App.jsx, Fase 6).
// Autosuficiente a propósito: incluye dependenciaActual, isProcessing y
// showLogoutConfirm para no crear referencias circulares por orden de
// declaración. Único parámetro: notify (addToast estable).
export function useAuthSession({ notify }) {
  // La marca local sirve para recuperar el perfil, pero no es prueba de una
  // sesión vigente. Esperar la confirmación de Supabase evita que el motor de
  // datos consulte las tablas con el rol `anon` durante el arranque.
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => leerUsuarioLocal());
  const vencimientoProcesadoRef = useRef(false);
  // La sincronización se cancela antes de retirar las credenciales, sin
  // esperar al cleanup de los efectos de React.
  const sincronizacionAbortRef = useRef(null);
  if (!sincronizacionAbortRef.current) sincronizacionAbortRef.current = new AbortController();

  // Admin solo por rol. Antes comparaba además `cargo === 'cargo'`, que no es un
  // rol sino el nombre del campo: cualquier registro con ese texto quedaba como
  // administrador.
  const isAdmin = useMemo(() => currentUser?.role === 'admin' || currentUser?.role === 'dev', [currentUser]);
  const isInventoryViewer = useMemo(() => currentUser?.role === 'inventory_viewer', [currentUser]);
  // Desarrollador: mismas capacidades que admin, pero nunca bloqueado por mantenimiento
  // y único con acceso al módulo de mantenimiento.
  const esDesarrollador = useMemo(() => currentUser?.role === 'dev', [currentUser]);

  const [loginUser, setLoginUser] = useState(''); 
  const [loginPass, setLoginPass] = useState(''); 
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [mfaSetup, setMfaSetup] = useState(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState('');
  const [modoRecuperacion, setModoRecuperacion] = useState(false);
  const [recuperacionError, setRecuperacionError] = useState('');

  const [isProcessing, setIsProcessing] = useState({ active: false, text: '' });

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const [mantenimiento, setMantenimiento] = useState(null);
  const [isMantenimientoModalOpen, setIsMantenimientoModalOpen] = useState(false);
  const [isSavingMant, setIsSavingMant] = useState(false);
  // Puerta de acceso dev: si el muro te agarra sin sesión, este flag muestra
  // el login en vez del muro. Solo una sesión con cargo 'desarrollador'
  // levanta el bloqueo (misma validación de siempre, sin atajos nuevos).
  const [mostrarLoginDev, setMostrarLoginDev] = useState(false);

  useEffect(() => {
    let alive = true;
    const cargar = async () => {
      if (document.hidden) return;
      try {
        const { data, error } = await supabase.from('app_config').select('*').eq('id', 'global').limit(1);
        if (!error && data && data[0] && alive) setMantenimiento(data[0]);
      } catch {}
    };
    cargar();
    const t = setInterval(cargar, 60000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const [dependenciaActual, setDependenciaActual] = useState(() => {
    if (currentUser?.dependencia) return currentUser.dependencia;
    return isAdmin ? 'Rectorado' : 'Rectorado';
  });

  const handleLogout = useCallback(() => {
    sincronizacionAbortRef.current.abort();
    // La cola offline se conserva al cerrar sesión para no perder trabajo
    // durante el cierre automático por inactividad.
    localStorage.removeItem('is_logged_in');
    localStorage.removeItem('current_user');
    localStorage.removeItem('unp_session_last_activity');
    setIsAuthenticated(false);
    setCurrentUser(null);
    setShowLogoutConfirm(false);
    void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  }, []);

  // Sesión real: al arrancar, solo vale si Supabase confirma sesión activa.
  // Sin sesión no hay acceso aunque exista bandera local (cierra la puerta de DevTools).
  useEffect(() => {
    let vivo = true;
    const prepararSesionDesdeEnlace = async () => {
      if (typeof window === 'undefined') return null;
      const url = new URL(window.location.href);
      const code = url.searchParams.get('code');
      if (code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
        return data?.session || null;
      }
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const accessToken = hash.get('access_token');
      const refreshToken = hash.get('refresh_token');
      if (accessToken && refreshToken) {
        const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (error) throw error;
        return data?.session || null;
      }
      return null;
    };
    (async () => {
      try { await prepararSesionDesdeEnlace(); } catch {
        if (vivo) setRecuperacionError('El enlace expiró o ya fue utilizado. Solicitá un enlace nuevo.');
      }
      const { data } = await supabase.auth.getSession();
      if (!vivo) return;
      const esRecuperacion = typeof window !== 'undefined'
        && /(?:type=recovery|access_token=)/i.test(`${window.location.hash} ${window.location.search}`);
      if (esRecuperacion) {
        setModoRecuperacion(true);
        setRecuperacionError('');
        setIsAuthenticated(false);
        return;
      }
      if (!data.session || !sesionMarcadaLocal()) {
        void clearOfflineQueue();
        localStorage.removeItem('is_logged_in');
        localStorage.removeItem('current_user');
        localStorage.removeItem('unp_session_last_activity');
        if (data.session) {
          try { await supabase.auth.signOut({ scope: 'local' }); } catch {}
        }
        if (!vivo) return;
        setIsAuthenticated(false);
        setCurrentUser(null);
      } else {
        if (sincronizacionAbortRef.current.signal.aborted) return;
        setIsAuthenticated(true);
      }
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === 'PASSWORD_RECOVERY') {
        setModoRecuperacion(true);
        setRecuperacionError('');
      }
      if (evento === 'SIGNED_OUT') {
        sincronizacionAbortRef.current.abort();
        void clearOfflineQueue();
        localStorage.removeItem('is_logged_in');
        localStorage.removeItem('current_user');
        localStorage.removeItem('unp_session_last_activity');
        setIsAuthenticated(false);
        setCurrentUser(null);
      }
    });
    return () => { vivo = false; try { sub.subscription.unsubscribe(); } catch {} };
  }, []);

  const solicitarRecuperacion = useCallback(async (email, captchaToken = '') => {
    const correo = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
      throw new Error('Ingresá un correo válido para recuperar el acceso.');
    }
    // Los enlaces de correo deben volver siempre a la aplicación publicada.
    // Si se usa window.location.origin durante una prueba local, el correo
    // queda apuntando a localhost y falla para el usuario final.
    const redirectTo = 'https://sigep-inventario.vercel.app/';
    const { error } = await supabase.auth.resetPasswordForEmail(correo, { redirectTo, captchaToken: captchaToken || undefined });
    if (error) throw error;
  }, []);

  const actualizarPassword = useCallback(async (password) => {
    const clave = validarPassword(password);
    if (!clave.ok) throw new Error(clave.error);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    setModoRecuperacion(false);
    setRecuperacionError('');
    await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    // Se limpia el error previo: si no, la clase 'animate-shake' ya estaba
    // activa y la animacion no volvia a reproducirse en el siguiente intento.
    setLoginError(false);
    const proteccion = estadoProteccionLogin();
    if (proteccion.bloqueado) {
      const segundos = Math.ceil(proteccion.restanteMs / 1000);
      setLoginError(true);
      notify(`Demasiados intentos. Esperá ${segundos} segundos antes de volver a intentar.`, 'warning');
      return;
    }
    setIsProcessing({ active: true, text: 'Verificando credenciales...' });

    // Validación y normalización antes de tocar la red: evita mandar basura a
    // Supabase y da una respuesta inmediata cuando falta un campo.
    const acceso = normalizarEntradaAcceso(loginUser);
    if (!acceso.ok) {
      setLoginError(true);
      notify(acceso.error, 'error');
      setIsProcessing({ active: false, text: '' });
      return;
    }
    const clave = validarPassword(loginPass);
    if (!clave.ok) {
      notify(clave.error, 'error');
      setIsProcessing({ active: false, text: '' });
      return;
    }
    if (!captchaToken) {
      setLoginError(true);
      notify('Completa la verificación de seguridad antes de continuar.', 'warning');
      setIsProcessing({ active: false, text: '' });
      return;
    }

    try {
        // Acepta usuario o email completo (el email siempre es usuario@unp.edu.py)
        // Sesión real con Supabase Auth
        const { error: errorAuth } = await supabase.auth.signInWithPassword({
            email: acceso.emailAcceso,
            password: loginPass,
            options: { captchaToken }
        });

        if (errorAuth) {
            const bloqueo = registrarFalloLogin();
            setLoginError(true);
            const msgAuth = String(errorAuth.message || '');
            if (/confirm/i.test(msgAuth)) {
                notify("Cuenta sin confirmar. Pide al administrador que la confirme en Supabase.", "error");
            } else {
                notify(bloqueo.bloqueado
                  ? 'Demasiados intentos. El acceso queda pausado temporalmente.'
                  : "Credenciales incorrectas. Verifique su usuario y contraseña.", bloqueo.bloqueado ? 'warning' : 'error');
            }
            setIsProcessing({ active: false, text: '' });
            return;
        }

        // Perfil y rol desde la tabla usuarios (solo legible con sesión)
        const usernamePerfil = Object.entries(CORREOS_AUTH_PERSONALES).find(([, correo]) => correo === acceso.emailAcceso)?.[0] || acceso.nombreUsuario;
        const { data: perfil, error: errorPerfil } = await supabase
            .from('usuarios')
            .select('username, nombre, cargo, dependencia')
            .eq('username', usernamePerfil)
            .maybeSingle();

        if (errorPerfil || !perfil) {
            await supabase.auth.signOut();
            setLoginError(true);
            notify("Usuario sin perfil en el sistema. Contacte al administrador.", "error");
            setIsProcessing({ active: false, text: '' });
            return;
        }

        const userSession = construirSesion(perfil);

        // MFA queda opcional durante esta etapa. No se fuerza un segundo paso
        // que pueda bloquear a los usuarios existentes; la configuración TOTP
        // se conserva para habilitarla desde el perfil cuando corresponda.

        limpiarProteccionLogin();

        localStorage.setItem('is_logged_in', 'true'); 
        localStorage.setItem('current_user', JSON.stringify(userSession)); 
        registrarActividadLocal();
        
        setLoginError(false); 
        setCurrentUser(userSession); 
        sincronizacionAbortRef.current = new AbortController();
        setIsAuthenticated(true); 
        setDependenciaActual(userSession.dependencia);
        // Cierra la puerta dev: el gate decide según el rol (dev entra, resto al muro).
        setMostrarLoginDev(false); 
        
        notify(`Bienvenido, ${perfil.nombre} (${userSession.dependencia})`, "success"); 
      } catch (error) {
        setLoginError(true);
        const detalle = String(error?.message || '').toLowerCase();
        if (/mfa|factor|aal|multi.factor|authenticator|second factor/.test(detalle)) {
          notify(`No se pudo activar la verificación del desarrollador: ${error.message}`, 'error');
        } else {
          notify("Error al conectar con la base de datos", "error");
        }
    } finally {
        setIsProcessing({ active: false, text: '' });
    }
  };

  const verificarMfaDesarrollador = useCallback(async () => {
    if (!mfaSetup?.factor?.id || !/^\d{6}$/.test(mfaCode)) {
      setMfaError('Ingresa el código de 6 dígitos de Google Authenticator.');
      return;
    }
    setIsProcessing({ active: true, text: 'Verificando segundo factor…' });
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: mfaSetup.factor.id });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({ factorId: mfaSetup.factor.id, challengeId: challenge.id, code: mfaCode });
      if (verifyError) throw verifyError;
      const userSession = mfaSetup.userSession;
      limpiarProteccionLogin();
      localStorage.setItem('is_logged_in', 'true');
      localStorage.setItem('current_user', JSON.stringify(userSession));
      registrarActividadLocal();
      sincronizacionAbortRef.current = new AbortController();
      setCurrentUser(userSession);
      setIsAuthenticated(true);
      setDependenciaActual(userSession.dependencia);
      setMfaSetup(null);
      setMfaCode('');
      setMfaError('');
      notify(`Bienvenido, ${userSession.nombre || userSession.username}`, 'success');
    } catch {
      setMfaError('Código incorrecto o vencido. Inténtalo nuevamente.');
    } finally {
      setIsProcessing({ active: false, text: '' });
    }
  }, [mfaCode, mfaSetup, notify]);

  const restablecerMfaDesarrollador = useCallback(async () => {
    if (!mfaSetup?.factor?.id) return;
    setIsProcessing({ active: true, text: 'Preparando nuevo autenticador…' });
    try {
      const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: mfaSetup.factor.id });
      if (removeError) throw removeError;
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Google Authenticator · SIGEP' });
      if (enrollError || !enrolled) throw enrollError || new Error('No se pudo generar el nuevo QR.');
      setMfaSetup(prev => ({ ...prev, factor: enrolled }));
      setMfaCode('');
      setMfaError('');
    } catch (error) {
      const detalle = String(error?.message || '');
      if (/AAL2 required|aal2 required|verified factor/i.test(detalle)) {
        setMfaError('Este autenticador ya está verificado, pero Supabase exige el código anterior para eliminarlo. Un administrador debe quitar el factor MFA desde Supabase y luego podrás registrar Google Authenticator nuevamente.');
      } else {
        setMfaError(`No se pudo restablecer el autenticador: ${detalle || 'verifica la sesión en Supabase'}`);
      }
    } finally {
      setIsProcessing({ active: false, text: '' });
    }
  }, [mfaSetup]);

  // --- MANEJO DE INACTIVIDAD Y CIERRE AUTOMÁTICO DE SESIÓN (15 Minutos) ---
  // INACTIVITY_LIMIT_MS vive en constants/appConstants (Fase 0 del split).

useEffect(() => {
  if (!isAuthenticated) return;

  let inactivityTimer;
  let warningTimer;
  vencimientoProcesadoRef.current = false;

  const handleInactivityLogout = () => {
    if (vencimientoProcesadoRef.current) return;
    vencimientoProcesadoRef.current = true;
    notify("Sesión cerrada automáticamente por inactividad (15 min).", "warning");
    handleLogout();
  };

  const resetTimer = () => {
    if (sesionLocalExpirada()) {
      handleInactivityLogout();
      return;
    }
    registrarActividadLocal();
    if (inactivityTimer) clearTimeout(inactivityTimer);
    if (warningTimer) clearTimeout(warningTimer);
    warningTimer = setTimeout(() => {
      if (sesionLocalExpirada()) return;
      notify('Tu sesión se cerrará pronto por inactividad. Guarda tu trabajo y continúa usando el sistema para mantenerla activa.', 'warning', {
        duration: 50000,
        action: { label: 'Mantener sesión', onClick: resetTimer }
      });
    }, Math.max(0, INACTIVITY_LIMIT_MS - 60000));
    inactivityTimer = setTimeout(handleInactivityLogout, INACTIVITY_LIMIT_MS);
  };

  const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart', 'focus'];

  resetTimer();
  events.forEach(event => window.addEventListener(event, resetTimer));
  document.addEventListener('visibilitychange', resetTimer);

  return () => {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    if (warningTimer) clearTimeout(warningTimer);
    events.forEach(event => window.removeEventListener(event, resetTimer));
    document.removeEventListener('visibilitychange', resetTimer);
  };
}, [isAuthenticated, handleLogout, notify]);

// El muro de mantenimiento solo lo salta una sesión con cargo desarrollador.
// Un `?mant=off` público (o un leftover en sessionStorage) ya no abre la app.
// La limpieza va en un efecto (una vez al montar): en el cuerpo del hook
// escribía en sessionStorage en CADA render.
useEffect(() => {
  if (typeof window === 'undefined') return;
  try { sessionStorage.removeItem('mant_bypass'); } catch { /* ignore */ }
}, []);
const mantBypass = false;

// Auto-reparación de rol: si el mantenimiento está activo y la sesión local no
// refleja el rol desarrollador, se verifica en vivo contra la base (cubre
// cambios de rol posteriores al login y sesiones locales viejas).
useEffect(() => {
  if (!mantenimiento?.en_mantenimiento || esDesarrollador || !currentUser?.username) return;
  let vivo = true;
  (async () => {
    try {
      const { data, error } = await supabase.from('usuarios').select('cargo').eq('username', currentUser.username).maybeSingle();
      if (!vivo || error || !data) return;
      if (data.cargo === 'desarrollador') {
        const actualizado = { ...currentUser, cargo: 'desarrollador', role: 'dev' };
        setCurrentUser(actualizado);
        try {
          localStorage.setItem('is_logged_in', 'true');
          localStorage.setItem('current_user', JSON.stringify(actualizado));
        } catch {}
      }
    } catch {}
  })();
  return () => { vivo = false; };
}, [mantenimiento?.en_mantenimiento, esDesarrollador, currentUser]);

const saveMantenimiento = async (data) => {
  setIsSavingMant(true);
  try {
    const payload = { id: 'global', ...data };
    const { error } = await supabase.from('app_config').upsert(payload, { onConflict: 'id' });
    if (error) throw error;
    setMantenimiento(payload);
    setIsMantenimientoModalOpen(false);
    notify(
      data.en_mantenimiento ? 'Modo mantenimiento activado para todos.' : 'Sistema habilitado nuevamente.',
      data.en_mantenimiento ? 'warning' : 'success'
    );
  } catch {
    notify('No se pudo guardar. Crea la tabla app_config en Supabase (te pasé el SQL).', 'error');
  } finally {
    setIsSavingMant(false);
  }
};

  // La versión visible acompaña al código desplegado. La versión de app_config
  // se conserva para el panel de novedades, que puede tener su propio texto.
  const versionApp = APP_VERSION;

  return {
    isAuthenticated, setIsAuthenticated, currentUser, setCurrentUser,
    isAdmin, esDesarrollador, isInventoryViewer,
    loginUser, setLoginUser, loginPass, setLoginPass, captchaToken, setCaptchaToken,
    showPassword, setShowPassword, loginError, setLoginError,
    isProcessing, setIsProcessing,
    dependenciaActual, setDependenciaActual,
    showLogoutConfirm, setShowLogoutConfirm,
    mantenimiento, setMantenimiento,
    versionApp,
    isMantenimientoModalOpen, setIsMantenimientoModalOpen, isSavingMant,
    mostrarLoginDev, setMostrarLoginDev, mantBypass,
    handleLogin, handleLogout, saveMantenimiento, sincronizacionAbortRef,
    mfaSetup, mfaCode, setMfaCode, mfaError, verificarMfaDesarrollador, restablecerMfaDesarrollador
    , modoRecuperacion, recuperacionError, setRecuperacionError, solicitarRecuperacion, actualizarPassword
  };
}
