import React, { useEffect, useRef, useState } from 'react';
import { APP_VERSION } from '../utils/helpers';
import Dialogo from './ui/Dialogo';
import Button from './ui/Button';
import rectoradoPilar from '../assets/rectorado-pilar.webp';
import QRCode from 'qrcode';

export default function LoginScreen({
  handleLogin,
  loginUser,
  setLoginUser,
  loginPass,
  setLoginPass,
  showPassword,
  setShowPassword,
  loginError,
  darkMode = false,
  appLogo,
  toasts,
  isProcessing = false,
  setCaptchaToken = () => {},
  captchaToken = '',
  quitarToast = () => {},
  version = APP_VERSION
  ,mfaSetup = null
  ,mfaCode = ''
  ,setMfaCode = () => {}
  ,mfaError = ''
  ,verificarMfaDesarrollador = () => {}
  ,restablecerMfaDesarrollador = () => {}
  ,modoRecuperacion = false
  ,solicitarRecuperacion = async () => {}
  ,actualizarPassword = async () => {}
}) {
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [showAyudaModal, setShowAyudaModal] = useState(false);
  const [showPrivacidadModal, setShowPrivacidadModal] = useState(false);
  const [recordarUsuario, setRecordarUsuario] = useState(() => {
    try { return Boolean(localStorage.getItem('unp_login_usuario_recordado')); } catch { return false; }
  });
  const [capsLock, setCapsLock] = useState(false);
  const [mfaQr, setMfaQr] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryPasswordConfirm, setRecoveryPasswordConfirm] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoverySent, setRecoverySent] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const captchaRef = useRef(null);
  const captchaWidgetId = useRef(null);
  useEffect(() => {
    let activo = true;
    const qr = mfaSetup?.factor?.totp?.qr_code;
    const uri = mfaSetup?.factor?.totp?.uri;
    if (!qr && !uri) { setMfaQr(''); return () => { activo = false; }; }
    // Supabase entrega qr_code como SVG. No hay que volver a codificar ese
    // SVG con la librería QR: se muestra como imagen directamente.
    if (typeof qr === 'string' && qr.trim().startsWith('<svg')) {
      setMfaQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`);
      return () => { activo = false; };
    }
    QRCode.toDataURL(uri || qr, { width: 190, margin: 1 })
      .then(url => { if (activo) setMfaQr(url); }).catch(() => { if (activo) setMfaQr(''); });
    return () => { activo = false; };
  }, [mfaSetup]);
  useEffect(() => {
    window.__sigepTurnstileSuccess = token => setCaptchaToken(token);
    window.__sigepTurnstileExpired = () => setCaptchaToken('');
    window.__sigepTurnstileError = () => setCaptchaToken('');
    const renderCaptcha = () => {
      if (!window.turnstile || !captchaRef.current || captchaWidgetId.current !== null) return;
      captchaWidgetId.current = window.turnstile.render(captchaRef.current, {
        sitekey: '0x4AAAAAAGfjGsExggIFOI0_',
        theme: darkMode ? 'dark' : 'light',
        size: 'flexible',
        appearance: 'always',
        callback: window.__sigepTurnstileSuccess,
        'expired-callback': window.__sigepTurnstileExpired,
        'error-callback': window.__sigepTurnstileError
      });
    };
    const existing = document.querySelector('script[data-turnstile-script]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      script.onload = renderCaptcha;
      script.dataset.turnstileScript = 'true';
      document.head.appendChild(script);
    } else if (window.turnstile) {
      // La API ya está disponible; renderizar directamente evita el error de
      // Cloudflare que aparece al usar ready() con cargas previas asíncronas.
      renderCaptcha();
    } else {
      existing.addEventListener('load', renderCaptcha, { once: true });
    }
    return () => {
      if (window.turnstile && captchaWidgetId.current !== null) {
        window.turnstile.remove(captchaWidgetId.current);
      }
      captchaWidgetId.current = null;
      delete window.__sigepTurnstileSuccess;
      delete window.__sigepTurnstileExpired;
      delete window.__sigepTurnstileError;
    };
  }, [darkMode, setCaptchaToken]);

  useEffect(() => {
    try {
      const guardado = localStorage.getItem('unp_login_usuario_recordado');
      if (guardado) setLoginUser(guardado);
    } catch { /* el acceso funciona aunque el almacenamiento esté deshabilitado */ }
  }, [setLoginUser]);

  useEffect(() => {
    try {
      if (recordarUsuario && loginUser.trim()) localStorage.setItem('unp_login_usuario_recordado', loginUser.trim());
      else if (!recordarUsuario) localStorage.removeItem('unp_login_usuario_recordado');
    } catch { /* preferencia opcional */ }
  }, [recordarUsuario, loginUser]);

  const detectarCaps = (e) => {
    try { setCapsLock(!!(e.getModifierState && e.getModifierState('CapsLock'))); } catch { /* noop */ }
  };

  const enviarRecuperacion = async (e) => {
    e.preventDefault(); setRecoveryBusy(true); setRecoveryMessage('');
    try { await solicitarRecuperacion(recoveryEmail, captchaToken); setRecoverySent(true); setRecoveryMessage('Enlace enviado. Revisá tu Gmail personal para continuar.'); }
    catch (error) { setRecoveryMessage(error?.message || 'No se pudo enviar el enlace.'); }
    finally { setRecoveryBusy(false); }
  };

  const guardarNuevaPassword = async (e) => {
    e.preventDefault(); setRecoveryBusy(true); setRecoveryMessage('');
    if (!requisitosPassword.every(item => item.ok)) { setRecoveryMessage('Completá todos los requisitos de seguridad.'); setRecoveryBusy(false); return; }
    if (recoveryPassword !== recoveryPasswordConfirm) { setRecoveryMessage('Las contraseñas no coinciden.'); setRecoveryBusy(false); return; }
    try { await actualizarPassword(recoveryPassword); setRecoveryMessage('Contraseña actualizada. Ya podés iniciar sesión.'); }
    catch (error) { setRecoveryMessage(error?.message || 'No se pudo actualizar la contraseña.'); }
    finally { setRecoveryBusy(false); }
  };

  const requisitosPassword = [
    { texto: 'Al menos 8 caracteres', ok: recoveryPassword.length >= 8 },
    { texto: 'Una letra mayúscula', ok: /[A-ZÁÉÍÓÚÑ]/.test(recoveryPassword) },
    { texto: 'Una letra minúscula', ok: /[a-záéíóúñ]/.test(recoveryPassword) },
    { texto: 'Un número', ok: /\d/.test(recoveryPassword) },
    { texto: 'Un símbolo (ej.: ! @ # $)', ok: /[^A-Za-zÁÉÍÓÚáéíóúÑñ\d\s]/.test(recoveryPassword) }
  ];

  if (modoRecuperacion) return (
    <div className={`relative flex min-h-dvh w-full items-center justify-center bg-canvas px-4 py-8 font-sans text-content-1 ${darkMode ? 'dark' : ''}`}>
      <section className="w-full max-w-md rounded-3xl border border-line bg-surface-1 p-7 shadow-pop sm:p-9">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-text"><i className="fa-solid fa-key" aria-hidden="true" /></div>
        <p className="mt-5 text-center text-label font-bold uppercase tracking-[0.16em] text-brand-text">Recuperación segura</p>
        <h1 className="mt-2 text-center text-2xl font-bold tracking-tight">Crear nueva contraseña</h1>
        <p className="mt-3 text-center text-sm leading-6 text-content-3">Usá una contraseña nueva para volver a entrar al sistema.</p>
        <form onSubmit={guardarNuevaPassword} className="mt-7 space-y-4">
          <div>
            <label htmlFor="new-password" className="mb-2 block text-xs font-semibold text-content-2">Nueva contraseña</label>
            <input id="new-password" type="password" value={recoveryPassword} onChange={e => setRecoveryPassword(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="Creá una contraseña segura" aria-describedby="password-requirements" className="w-full rounded-control border border-line bg-surface-2 px-4 py-3.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/30" />
            <ul id="password-requirements" aria-label="Requisitos de la contraseña" className="mt-3 grid gap-1.5 text-xs text-content-3 sm:grid-cols-2">
              {requisitosPassword.map(item => <li key={item.texto} className={item.ok ? 'font-semibold text-success' : ''}><i className={`fa-solid ${item.ok ? 'fa-circle-check' : 'fa-circle'} mr-2`} aria-hidden="true" />{item.texto}</li>)}
            </ul>
          </div>
          <div><label htmlFor="confirm-password" className="mb-2 block text-xs font-semibold text-content-2">Repetir contraseña</label><input id="confirm-password" type="password" value={recoveryPasswordConfirm} onChange={e => setRecoveryPasswordConfirm(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="Repetí la contraseña" className="w-full rounded-control border border-line bg-surface-2 px-4 py-3.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/30" /></div>
          {recoveryMessage && <p role="alert" className="rounded-xl bg-surface-2 p-3 text-sm font-medium text-content-2">{recoveryMessage}</p>}
          <Button type="submit" variante="primary" tamano="lg" cargando={recoveryBusy} disabled={recoveryBusy || !requisitosPassword.every(item => item.ok) || recoveryPassword !== recoveryPasswordConfirm} className="w-full !rounded-xl">Guardar nueva contraseña</Button>
        </form>
      </section>
    </div>
  );

  if (mfaSetup) {
    const qrSvg = mfaSetup.factor?.totp?.qr_code;
    const qrDisponible = Boolean(qrSvg || mfaSetup.factor?.totp?.uri);
    const qrSrc = typeof qrSvg === 'string' && qrSvg.trim().startsWith('<svg')
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`
      : mfaQr;
    return (
      <div className="mfa-premium-shell flex min-h-dvh w-full items-center justify-center bg-canvas px-4 py-8 font-sans text-content-1">
        <section className="mfa-premium-card w-full max-w-[30rem] overflow-hidden rounded-[1.75rem] border border-line bg-surface-1 shadow-pop">
          <div className="mfa-premium-topbar" />
          <div className="p-7 text-center sm:p-9">
            <div className="mfa-premium-icon mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl"><i className="fa-solid fa-shield-halved" /></div>
            <p className="text-label font-bold uppercase tracking-[0.18em] text-brand-text">Segundo factor · desarrollador</p>
            <h1 className="mt-3 text-[1.8rem] font-bold tracking-[-0.045em] text-content-1">{qrDisponible ? 'Configura tu acceso seguro' : 'Confirma tu identidad'}</h1>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-content-3">{qrDisponible ? 'Vincula Google Authenticator una sola vez. Después usarás un código temporal en cada acceso.' : 'Abre Google Authenticator e ingresa el código vigente de SIGEP.'}</p>
            {qrDisponible && qrSrc && <div className="mfa-qr-frame mx-auto mt-6 flex h-52 w-52 items-center justify-center rounded-2xl"><img src={qrSrc} alt="Código QR para configurar Google Authenticator" className="h-44 w-44" /></div>}
            {qrDisponible && <p className="mt-4 text-xs font-medium text-content-3">Escanéalo con Google Authenticator</p>}
            <div className="mfa-code-wrap mt-6">
              <label htmlFor="mfa-code" className="mb-2 block text-left text-xs font-bold uppercase tracking-[0.12em] text-content-2">Código de 6 dígitos</label>
              <input id="mfa-code" value={mfaCode} onChange={e => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000 000" className="w-full rounded-xl border border-line bg-surface-2 px-4 py-4 text-center text-2xl font-bold tracking-[0.3em] outline-none focus:border-brand" aria-label="Código de verificación" autoFocus />
            </div>
            {mfaError && <p role="alert" className="mt-3 rounded-xl bg-danger-soft p-3 text-sm font-medium text-danger">{mfaError}</p>}
            <Button type="button" variante="primary" tamano="lg" onClick={verificarMfaDesarrollador} cargando={isProcessing} disabled={isProcessing || mfaCode.length !== 6} className="mt-5 w-full !rounded-xl">Verificar y entrar</Button>
            {!qrDisponible && <button type="button" onClick={restablecerMfaDesarrollador} disabled={isProcessing} className="mt-4 text-xs font-semibold text-content-3 underline underline-offset-4 hover:text-brand-text">¿Borraste Google Authenticator? Generar un QR nuevo</button>}
            <p className="mt-5 text-xs leading-5 text-content-3">El código cambia cada 30 segundos. Conserva tus códigos de recuperación.</p>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div
      className={`relative flex h-dvh min-h-dvh w-full items-center justify-center overflow-x-hidden overflow-y-auto bg-canvas px-4 py-5 font-sans antialiased text-content-1 selection:bg-brand/20 sm:px-8 md:py-8 ${darkMode ? 'dark' : ''}`}
    >
      {/* Fondo limpio: el campus queda como acento dentro del panel institucional. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <span className="absolute -left-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-brand/10 blur-[110px]" />
        <span className="absolute -bottom-48 -right-40 h-[32rem] w-[32rem] rounded-full bg-brand/10 blur-[120px]" />
      </div>

      <div className="relative z-10 flex w-full max-w-5xl flex-col items-center justify-center">
        <div className="login-card-in login-experience login-redesign grid w-full overflow-hidden rounded-3xl border border-line bg-surface-1 shadow-pop md:grid-cols-[.94fr_1.06fr]">
            <aside className="relative hidden min-h-[520px] flex-col justify-between overflow-hidden bg-[#0b2833] p-8 text-white md:flex lg:p-10">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <img src={rectoradoPilar} alt="" className="absolute inset-0 h-full w-full object-cover object-[58%_center] opacity-60" />
              <div className="absolute inset-0 bg-gradient-to-b from-[#081f28]/80 via-[#0c3540]/72 to-[#071c24]/95" />
              <div className="absolute -right-32 -top-28 h-96 w-96 rounded-full bg-teal-400/20 blur-3xl" />
              <div className="absolute -bottom-36 -left-32 h-96 w-96 rounded-full bg-amber-400/15 blur-3xl" />
              <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,.35)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.35)_1px,transparent_1px)] [background-size:42px_42px]" />
            </div>
            <div className="relative z-10 flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl border border-white/40 bg-white p-2 shadow-card">
                <img src={appLogo || '/publiclogo_unp.png'} alt="Logo de la Universidad Nacional de Pilar" className="h-full w-full object-contain" />
              </span>
              <span>
                <span className="block max-w-[15rem] text-sm font-bold leading-tight tracking-wide text-white">Bienes Patrimoniales</span>
                <span className="mt-0.5 block text-label font-medium uppercase tracking-[0.16em] text-teal-100/80">Universidad Nacional de Pilar</span>
              </span>
            </div>

            <div className="relative z-10 my-8 lg:my-10">
              <h1 className="max-w-md text-3xl font-bold leading-tight tracking-tight text-white lg:text-4xl">Tu gestión patrimonial, en un solo lugar.</h1>
              <p className="mt-4 max-w-sm text-sm leading-6 text-slate-200/90">Inventario y trazabilidad por dependencia.</p>
            </div>

            <div className="relative z-10 flex items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.07] p-4 backdrop-blur-sm">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300" aria-hidden="true"><i className="fa-solid fa-lock" /></span>
              <span><span className="block text-sm font-semibold text-white">Acceso seguro</span><span className="mt-0.5 block text-xs text-slate-200/80">Solo para personal autorizado</span></span>
            </div>
          </aside>

          <section className="flex min-w-0 flex-col justify-between bg-surface-1">
          {/* Logo institucional prominente */}
          <div className="login-rise login-rise-1 flex items-center gap-3 border-b border-line px-6 py-5 md:hidden">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-soft text-brand-text ring-1 ring-brand/15">
              <img src={appLogo || '/publiclogo_unp.png'} alt="Logo de la Universidad Nacional de Pilar" className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="block max-w-[16rem] text-sm font-bold leading-tight tracking-tight text-content-1">Bienes Patrimoniales</span>
              <span className="mt-0.5 block text-label font-medium text-content-2">Universidad Nacional de Pilar</span>
            </div>
          </div>

          <div className="px-6 pb-6 pt-6 sm:px-9 sm:pb-7 md:px-10 md:py-8">
            <div className="login-rise login-rise-2 mb-5">
              <span className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand-text md:hidden" aria-hidden="true"><i className="fa-solid fa-right-to-bracket" /></span>
              <p className="text-label font-bold uppercase tracking-[0.16em] text-brand-text">Acceso institucional</p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-content-1 sm:text-3xl">Iniciar sesión</h2>
            </div>

            <form onSubmit={handleLogin} className="login-redesign-form w-full space-y-4">
              {loginError && (
                <div id="login-error" role="alert" className="rounded-xl bg-danger-soft p-3.5 text-sm text-danger font-medium flex items-center gap-3 border border-danger/25 animate-slide-up shadow-sm">
                  <i className="fa-solid fa-circle-exclamation text-base text-danger shrink-0" aria-hidden="true"></i>
                  <span>No pudimos iniciar sesión. Revisa tu usuario y contraseña.</span>
                </div>
              )}

              <div className="login-rise login-rise-3 space-y-2 text-left">
                <label htmlFor="user" className="block text-xs font-semibold uppercase tracking-wider text-content-2">Usuario</label>
                <div className="relative group">
                  <i className="fa-solid fa-user pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-content-3 group-focus-within:text-brand transition-colors"></i>
                  <input
                    type="text"
                    id="user"
                    name="username"
                    value={loginUser}
                    onChange={e => setLoginUser(e.target.value)}
                    onKeyDown={detectarCaps}
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={isProcessing}
                    aria-invalid={loginError || undefined}
                    aria-describedby={loginError ? 'login-error' : undefined}
                    className="block w-full rounded-control border border-line bg-surface-2/70 pl-10 pr-4 py-3.5 text-sm font-medium text-content-1 caret-brand placeholder:text-content-3 focus:border-brand focus:bg-surface-1 focus-visible:ring-2 focus-visible:ring-brand/40 motion disabled:opacity-60 outline-none"
                    placeholder="Escribe tu usuario"
                  />
                </div>
              </div>

              <label htmlFor="remember-username" className="login-remember inline-flex min-h-10 cursor-pointer items-start gap-2.5 text-xs font-medium text-content-2">
                <input id="remember-username" type="checkbox" checked={recordarUsuario} onChange={e => setRecordarUsuario(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong accent-[var(--brand)]" />
                <span className="login-remember-copy">
                  <span className="block font-semibold text-content-2">Recordar usuario</span>
                  <span className="mt-0.5 block text-content-3">No guarda la contraseña</span>
                </span>
              </label>

              <div className="login-rise login-rise-3 space-y-2 text-left">
                <div className="flex justify-between items-center">
                  <label htmlFor="pass" className="block text-xs font-semibold uppercase tracking-wider text-content-2">Contraseña</label>
                  <button
                    type="button"
                    onClick={() => { setRecoverySent(false); setRecoveryMessage(''); setRecoveryEmail(''); setShowRecoveryModal(true); }}
                    className="text-xs font-bold text-content-1 underline underline-offset-2 hover:text-brand cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    ¿Olvidaste tu contraseña?
                  </button>
                </div>
                <div className="relative group">
                  <i className="fa-solid fa-lock pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-content-3 group-focus-within:text-brand transition-colors"></i>
                  <input
                    type={showPassword ? "text" : "password"}
                    id="pass"
                    name="password"
                    value={loginPass}
                    onChange={e => setLoginPass(e.target.value)}
                    onKeyDown={detectarCaps}
                    onKeyUp={detectarCaps}
                    required
                    autoComplete="current-password"
                    disabled={isProcessing}
                    aria-invalid={loginError || undefined}
                    aria-describedby={loginError ? 'login-error' : undefined}
                    className="block w-full rounded-control border border-line bg-surface-2/70 pl-10 pr-11 py-3.5 text-sm font-medium text-content-1 caret-brand placeholder:text-content-3 focus:border-brand focus:bg-surface-1 focus-visible:ring-2 focus-visible:ring-brand/40 motion disabled:opacity-60 outline-none"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-content-3 hover:bg-surface-3 hover:text-brand-text transition-colors cursor-pointer"
                    title={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    <i className={`fa-solid ${showPassword ? 'fa-eye-slash' : 'fa-eye'} text-xs`}></i>
                  </button>
                </div>
                {capsLock && (
                  <p className="flex items-center gap-1.5 text-[10px] font-bold text-warn dark:text-amber-400">
                    <i className="fa-solid fa-triangle-exclamation text-[9px]"></i>
                    Bloq Mayús activado
                  </p>
                )}
              </div>

              <Button
                type="submit"
                variante="primary"
                tamano="lg"
                cargando={isProcessing}
                disabled={isProcessing}
                className="!h-12 w-full !rounded-full shadow-md shadow-brand/20"
              >
                {isProcessing ? 'Verificando…' : 'Acceder'}
              </Button>
              <div
                ref={captchaRef}
                className="login-captcha-shell flex min-h-[65px] justify-center"
                aria-label="Verificación de seguridad para iniciar sesión"
                role="status"
              />
            </form>
          </div>

          <footer className="login-page-footer" aria-label="Enlaces y versión">
          <div className="login-page-footer-actions">
            <Button
              variante="ghost"
              tamano="sm"
              icono="fa-circle-question"
              onClick={() => setShowAyudaModal(true)}
              className="login-help-button"
            >
              Ayuda
            </Button>
            <button type="button" onClick={() => setShowPrivacidadModal(true)} className="login-page-footer-link">Privacidad</button>
          </div>
          </footer>
          </section>
        </div>
        <div className="login-page-copyright">
          <span className="login-page-footer-version">
            © {new Date().getFullYear()} Universidad Nacional de Pilar · v{version}
          </span>
        </div>
      </div>

      {/* TOASTS FLOTANTES */}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] flex flex-col gap-2 pointer-events-none">
        {toasts?.map(t => (
          <div key={t.id} className="pointer-events-auto flex items-center gap-3 px-5 py-3 min-w-[280px] max-w-[calc(100vw-3rem)] rounded-2xl shadow-xl text-sm font-bold bg-surface-1 text-content-1 dark:bg-surface-1 dark:text-white border border-line dark:border-line motion animate-slide-up login-rise login-rise-2">
            <i className={`fa-solid ${t.type === 'success' ? 'fa-circle-check text-ok' : t.type === 'error' ? 'fa-circle-exclamation text-danger' : t.type === 'warning' ? 'fa-triangle-exclamation text-warn' : 'fa-circle-info text-brand-text'} text-base`}></i>
            <span className="flex-1">{t.message}</span>
            {t.action && (
              <button
                onClick={() => { try { t.action.onClick(); } catch {} quitarToast(t.id); }}
                className="shrink-0 px-3 py-1.5 rounded-2xl text-sm font-bold bg-brand text-content-inverse hover:bg-brand-hover motion cursor-pointer active:scale-95"
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>

      {/* MODAL DE RECUPERACIÓN / SOPORTE */}
      {showRecoveryModal && (
        <Dialogo className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-fade-in" onCerrar={() => setShowRecoveryModal(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-surface-1 p-6 shadow-pop border border-line text-center text-content-1 animate-slide-up">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-brand/20 bg-brand-soft text-brand-text">
              <i className="fa-solid fa-headset text-xl"></i>
            </div>
            <h3 className="text-lg font-bold text-content-1 tracking-tight">Recuperar acceso</h3>
            <form onSubmit={enviarRecuperacion} className="mt-4 text-left">
              <label htmlFor="recovery-email" className="block text-xs font-semibold text-content-2">Correo registrado en el sistema</label>
              <input id="recovery-email" type="email" value={recoveryEmail} onChange={e => setRecoveryEmail(e.target.value)} disabled={recoveryBusy || recoverySent} required placeholder="tu-correo@unp.edu.py" className="mt-2 w-full rounded-control border border-line bg-surface-2 px-3.5 py-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/30" />
              {recoveryMessage && <p role="alert" className="mt-3 rounded-xl bg-surface-2 p-3 text-sm font-medium text-content-2">{recoveryMessage}</p>}
              {!recoverySent && <button type="submit" disabled={recoveryBusy} className="mt-4 w-full rounded-control bg-brand py-3 text-sm font-bold text-content-inverse hover:bg-brand-hover disabled:opacity-60">Enviar enlace</button>}
            </form>
            <p className="text-sm text-content-2 dark:text-content-3 font-medium mt-2 leading-relaxed">
              No necesitás iniciar sesión. El enlace llegará al correo registrado y será enviado desde patrimonio@unp.edu.py.
            </p>
            <div className="mt-4 p-3 rounded-xl bg-surface-2 dark:bg-surface-3/50 border border-line text-sm font-bold text-content-1 dark:text-content-3">
              <i className="fa-solid fa-envelope mr-2 text-brand-text" aria-hidden="true"></i>
              <a href="mailto:patrimonio@unp.edu.py?subject=Recuperar%20acceso%20al%20sistema" className="text-brand-text underline-offset-2 hover:underline dark:text-brand">patrimonio@unp.edu.py</a>
            </div>
            <button
              onClick={() => setShowRecoveryModal(false)}
              className="mt-5 w-full py-2.5 rounded-control border border-line bg-transparent text-content-2 text-sm font-bold motion cursor-pointer hover:bg-surface-2"
            >
              Entendido
            </button>
          </div>
        </Dialogo>
      )}

      {/* MODAL CENTRO DE AYUDA */}
      {showAyudaModal && (
        <Dialogo className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-fade-in" onCerrar={() => setShowAyudaModal(false)}>
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface-1 text-content-1 shadow-pop animate-slide-up">
            <div className="border-b border-line bg-gradient-to-br from-brand-soft/70 via-surface-1 to-surface-1 px-6 py-5">
              <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-text shadow-sm ring-1 ring-brand/10">
                <i className="fa-solid fa-circle-question text-lg" aria-hidden="true"></i>
              </div>
              <div>
                <h3 className="text-lg font-bold text-content-1 tracking-tight">Centro de Ayuda</h3>
                <p className="mt-1 text-sm leading-relaxed text-content-2">Respuestas rápidas para acceder y utilizar el sistema.</p>
              </div>
              </div>
            </div>
            <div className="space-y-3 px-6 py-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-content-3">¿Qué necesitas?</p>
              <button type="button" className="group flex w-full items-start gap-3 rounded-xl border border-line bg-surface-2 p-3.5 text-left transition-colors hover:border-brand/30 hover:bg-brand-soft/40 motion" onClick={() => { window.location.href = '/ayuda'; setShowAyudaModal(false); }}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text"><i className="fa-solid fa-book-open text-sm" aria-hidden="true"></i></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-content-1">Guía de uso del sistema</span><span className="mt-1 block text-xs leading-relaxed text-content-3">Inventario, actas, firmas y trazabilidad QR.</span></span>
                <i className="fa-solid fa-arrow-up-right-from-square mt-1 text-xs text-content-3 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-text" aria-hidden="true"></i>
              </button>
              <button type="button" className="group flex w-full items-start gap-3 rounded-xl border border-line bg-surface-2 p-3.5 text-left transition-colors hover:border-brand/30 hover:bg-brand-soft/40 motion" onClick={() => { setRecoverySent(false); setRecoveryMessage(''); setRecoveryEmail(''); setShowRecoveryModal(true); setShowAyudaModal(false); }}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text"><i className="fa-solid fa-headset text-sm" aria-hidden="true"></i></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-content-1">Necesito soporte</span><span className="mt-1 block text-xs leading-relaxed text-content-3">¿No puedes ingresar o olvidaste tu contraseña?</span></span>
                <i className="fa-solid fa-chevron-right mt-1 text-xs text-content-3 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-text" aria-hidden="true"></i>
              </button>
              <div className="flex items-start gap-3 rounded-xl border border-info/15 bg-info-soft/50 p-3.5">
                <i className="fa-solid fa-shield-halved mt-0.5 shrink-0 text-info" aria-hidden="true"></i>
                <p className="text-xs leading-relaxed text-content-2">Para iniciar sesión necesitas tu usuario institucional, contraseña y completar la verificación de seguridad.</p>
              </div>
            </div>
            <div className="border-t border-line bg-surface-2/50 px-6 py-4">
              <button
                onClick={() => setShowAyudaModal(false)}
                className="w-full rounded-xl bg-brand py-2.5 font-bold text-content-inverse motion cursor-pointer hover:bg-brand-hover active:scale-[0.98]"
              >
                Entendido
              </button>
            </div>
          </div>
        </Dialogo>
      )}
      {showPrivacidadModal && (
        <Dialogo className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-fade-in" onCerrar={() => setShowPrivacidadModal(false)}>
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface-1 p-6 text-content-1 shadow-pop animate-slide-up">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text"><i className="fa-solid fa-shield-halved" aria-hidden="true" /></span>
              <div><h3 className="text-lg font-bold">Privacidad y datos personales</h3><p className="mt-2 text-sm leading-relaxed text-content-2">La Universidad Nacional de Pilar trata datos personales de funcionarios y usuarios para administrar bienes patrimoniales, asignaciones, responsables, ubicaciones, actas y trazabilidad institucional.</p></div>
            </div>
            <div className="mt-4 space-y-3 text-xs leading-relaxed text-content-3">
              <p className="rounded-xl border border-line bg-surface-2 p-3">Los datos se utilizan para gestionar el inventario, identificar responsables y dependencias, mantener registros administrativos y de auditoría, proteger el acceso al sistema y cumplir las funciones institucionales aplicables.</p>
              <p>El acceso está restringido al personal autorizado según sus funciones y permisos. Los datos no se utilizarán para fines incompatibles con la gestión institucional ni se conservarán por más tiempo del necesario, salvo cuando exista una obligación legal o administrativa de conservación.</p>
              <p>Las personas titulares pueden solicitar el acceso, rectificación, actualización, supresión, oposición o portabilidad de sus datos. Para realizar una consulta o solicitud, escriba a <a href="mailto:patrimonio@unp.edu.py?subject=Consulta%20sobre%20datos%20personales" className="font-semibold text-brand-text underline underline-offset-2">patrimonio@unp.edu.py</a>, indicando nombre completo, usuario institucional y una descripción clara del pedido.</p>
              <p className="text-[11px]">Este tratamiento se realiza de acuerdo con la Constitución Nacional, la normativa institucional aplicable y la Ley N.º 7593/2025, “De Protección de Datos Personales en la República del Paraguay”. La ley fue promulgada el 27 de noviembre de 2025 y establece su entrada en vigor luego de transcurridos 24 meses desde su publicación oficial.</p>
            </div>
            <Button variante="primary" className="mt-5 w-full" onClick={() => setShowPrivacidadModal(false)}>Entendido</Button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}
