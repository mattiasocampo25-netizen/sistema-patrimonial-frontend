/**
 * ============================================================================
 * NORMALIZACIÓN DE ACCESO Y CONSTRUCCIÓN DE SESIÓN (lógica pura)
 * ============================================================================
 * Se extrae de `useAuthSession` para que el pipeline del login (entrada del
 * usuario -> email de Supabase -> perfil -> sesión con rol) se pueda probar
 * sin montar React ni Supabase.
 *
 * Reglas:
 *   - El usuario puede escribir su nombre corto (`admin`) o su email completo
 *     (`admin@unp.edu.py`). En ambos casos se normaliza a minúsculas.
 *   - Todo se acota en longitud: un valor gigante no debe llegar a la consulta.
 *   - La sesión siempre lleva un rol derivado del cargo, nunca del cliente.
 * ========================================================================== */

import { rolDesdeCargo } from './postgrest.js';

export const DOMINIO_ACCESO = 'unp.edu.py';
// Correos de autenticación personalizados. El nombre de usuario del sistema
// permanece institucional, aunque la cuenta Auth use un correo personal.
export const CORREOS_AUTH_PERSONALES = Object.freeze({
  mocampo: 'mattiasocampo25@gmail.com',
  lsanchez: 'lsanchez@unp.edu.py',
  jsanchez: 'jsanchez@unp.edu.py',
  dquintana: 'dquintana@unp.edu.py',
  contables: 'velazcohector917@gmail.com'
});
export const LIMITE_ENTRADA = 254;   // límite práctico de un email
export const LIMITE_PASSWORD = 200;
const CLAVE_PROTECCION_LOGIN = 'unp_login_guard_v1';
const UMBRAL_BLOQUEO_LOGIN = 5;
const MAX_BLOQUEO_LOGIN_MS = 15 * 60 * 1000;

const leerProteccionLogin = () => {
  try {
    const valor = JSON.parse(localStorage.getItem(CLAVE_PROTECCION_LOGIN) || 'null');
    return valor && Number.isFinite(valor.fallos) && Number.isFinite(valor.hasta)
      ? valor
      : { fallos: 0, hasta: 0 };
  } catch {
    return { fallos: 0, hasta: 0 };
  }
};

/** Defensa de interfaz: ralentiza intentos repetidos en el mismo navegador. */
export function estadoProteccionLogin(ahora = Date.now()) {
  const estado = leerProteccionLogin();
  if (estado.hasta <= ahora) return { bloqueado: false, fallos: estado.fallos, restanteMs: 0 };
  return { bloqueado: true, fallos: estado.fallos, restanteMs: estado.hasta - ahora };
}

export function registrarFalloLogin(ahora = Date.now()) {
  const anterior = leerProteccionLogin();
  const fallos = anterior.fallos + 1;
  const demora = fallos < UMBRAL_BLOQUEO_LOGIN
    ? 0
    : Math.min(MAX_BLOQUEO_LOGIN_MS, 15000 * (2 ** (fallos - UMBRAL_BLOQUEO_LOGIN)));
  const siguiente = { fallos, hasta: ahora + demora };
  try { localStorage.setItem(CLAVE_PROTECCION_LOGIN, JSON.stringify(siguiente)); } catch { /* defensa opcional */ }
  return estadoProteccionLogin(ahora);
}

export function limpiarProteccionLogin() {
  try { localStorage.removeItem(CLAVE_PROTECCION_LOGIN); } catch { /* opcional */ }
}

/**
 * Normaliza lo que el usuario tipea en el campo "Usuario (ID)".
 *
 * @param {string} entrada  texto crudo del input
 * @returns {{ok: boolean, esEmail?: boolean, emailAcceso?: string,
 *            nombreUsuario?: string, error?: string}}
 */
export function normalizarEntradaAcceso(entrada) {
  const limpio = String(entrada ?? '').trim();
  if (!limpio) return { ok: false, error: 'Ingresá tu usuario.' };
  if (limpio.length > LIMITE_ENTRADA) return { ok: false, error: 'El usuario es demasiado largo.' };

  const minus = limpio.toLowerCase();
  const esEmail = minus.includes('@');
  return {
    ok: true,
    esEmail,
    emailAcceso: esEmail ? minus : (CORREOS_AUTH_PERSONALES[minus] || `${minus}@${DOMINIO_ACCESO}`),
    // El perfil se busca por nombre de usuario: para el email se toma la parte
    // antes de la @, en minúsculas (mismo criterio que el backend).
    nombreUsuario: esEmail ? minus.split('@')[0] : minus
  };
}

/** Valida la contraseña antes de mandarla a Supabase. */
export function validarPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    return { ok: false, error: 'Ingresá tu contraseña.' };
  }
  if (password.length > LIMITE_PASSWORD) {
    return { ok: false, error: 'La contraseña es demasiado larga.' };
  }
  return { ok: true };
}

/**
 * Arma la sesión local a partir del perfil de la tabla `usuarios`.
 * El rol sale del cargo de la base, nunca de lo que el cliente recuerde.
 */
export function construirSesion(perfil) {
  const cargo = typeof perfil?.cargo === 'string' && perfil.cargo.trim()
    ? perfil.cargo.trim()
    : 'funcionario';
  return {
    username: perfil.username,
    nombre: perfil.nombre,
    cargo,
    role: rolDesdeCargo(cargo),
    dependencia: perfil.dependencia || 'Rectorado'
  };
}
