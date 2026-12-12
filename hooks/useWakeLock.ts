"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface WakeLockState {
  supported: boolean;
  held: boolean;
  /** Último error de solicitud (nombre + mensaje), null si va bien. */
  error: string | null;
}

function wakeLockSupported(): boolean {
  return typeof navigator !== "undefined" && "wakeLock" in navigator;
}

export function formatWakeError(error: unknown): string {
  if (error instanceof DOMException) {
    return error.message ? `${error.name}: ${error.message}` : error.name;
  }
  if (error instanceof Error) return error.message || error.name;
  return "Error desconocido al pedir el bloqueo de pantalla.";
}

/** Bloqueo ya pedido durante un gesto, pendiente de adopción por el hook. */
let primedSentinel: WakeLockSentinel | null = null;

/**
 * Pide el bloqueo de pantalla *durante* un gesto del usuario (confirmar el
 * inicio de la navegación). Chrome puede denegar la solicitud sin activación
 * transitoria reciente; pidiendo aquí, el sentinel queda listo y el hook lo
 * adopta en cuanto la navegación está activa. Si nadie lo adopta en 30 s se
 * libera solo para no dejar la pantalla bloqueada sin navegar.
 */
export async function primeWakeLock(): Promise<boolean> {
  if (!wakeLockSupported() || document.visibilityState !== "visible") {
    return false;
  }
  if (primedSentinel && !primedSentinel.released) return true;
  primedSentinel = null;
  try {
    const sentinel = await navigator.wakeLock.request("screen");
    primedSentinel = sentinel;
    window.setTimeout(() => {
      if (primedSentinel === sentinel) {
        primedSentinel = null;
        void sentinel.release().catch(() => undefined);
      }
    }, 30_000);
    return true;
  } catch {
    return false;
  }
}

export interface WakeLockTestResult {
  ok: boolean;
  message: string;
}

/**
 * Comprobación manual desde Ajustes (con gesto de usuario): pide el bloqueo,
 * confirma que se concede y lo suelta a los pocos segundos. Si el sistema lo
 * deniega, explica la causa más probable en Android (Ahorro de batería).
 */
export async function testWakeLock(): Promise<WakeLockTestResult> {
  if (!wakeLockSupported()) {
    return {
      ok: false,
      message:
        "Este navegador no soporta el bloqueo de pantalla. Hace falta Chrome o Edge en Android, o Safari 16.4+ en iPhone, abierto en conexión segura (HTTPS).",
    };
  }
  if (document.visibilityState !== "visible") {
    return {
      ok: false,
      message: "La página no está visible ahora mismo; vuelve a la app y reintenta.",
    };
  }

  let sentinel: WakeLockSentinel;
  try {
    sentinel =
      primedSentinel && !primedSentinel.released
        ? primedSentinel
        : await navigator.wakeLock.request("screen");
    primedSentinel = null;
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    return {
      ok: false,
      message:
        name === "NotAllowedError"
          ? "El sistema denegó el bloqueo. En Android casi siempre es el Ahorro de batería: Ajustes → Aplicaciones → Caminos (o Chrome) → Batería → Sin restricciones, y desactiva el ahorro de batería del sistema mientras pruebas."
          : `No se pudo bloquear la pantalla: ${formatWakeError(error)}`,
    };
  }

  window.setTimeout(() => {
    void sentinel.release().catch(() => undefined);
  }, 2_500);
  return {
    ok: true,
    message:
      "Bloqueo conseguido: el sistema mantiene la pantalla encendida mientras Caminos está en primer plano. Si se apaga al navegar, el bloqueo se habrá liberado (p. ej. al bloquear el teléfono o cambiar de app) y la app lo volverá a pedir al volver.",
  };
}

/**
 * Mantiene la pantalla encendida durante la navegación. El navegador libera
 * el bloqueo al ocultar la página (cambio de app, apagar la pantalla a mano,
 * etc.) y en Chrome —también en la PWA instalada— volver a pedirlo puede
 * exigir una interacción del usuario. Por eso se reintenta al volver a ser
 * visible, al tocar/pulsar, al recuperar el foco, tras cada liberación/fallo
 * y periódicamente mientras esté activo. El último error queda expuesto en
 * `error` para poder mostrar el motivo (p. ej. Ahorro de batería).
 */
export function useWakeLock(active: boolean): WakeLockState {
  const [supported, setSupported] = useState(false);
  const [held, setHeld] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const requestingRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const scheduleRetryRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    setSupported(wakeLockSupported());
  }, []);

  const clearRetry = useCallback(() => {
    if (retryTimerRef.current != null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const release = useCallback(async () => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    setHeld(false);
    if (!sentinel) return;
    try {
      await sentinel.release();
    } catch {
      // Ya estaba liberado.
    }
  }, []);

  const attachRelease = useCallback((sentinel: WakeLockSentinel) => {
    sentinel.addEventListener("release", () => {
      if (sentinelRef.current === sentinel) {
        sentinelRef.current = null;
        setHeld(false);
        scheduleRetryRef.current();
      }
    });
  }, []);

  const request = useCallback(async () => {
    if (
      !activeRef.current ||
      requestingRef.current ||
      sentinelRef.current ||
      !wakeLockSupported() ||
      document.visibilityState !== "visible"
    ) {
      return;
    }

    // Adopta el bloqueo pedido durante el gesto de inicio, si sigue vivo.
    if (primedSentinel) {
      const primed = primedSentinel;
      primedSentinel = null;
      if (!primed.released) {
        sentinelRef.current = primed;
        setHeld(true);
        setError(null);
        attachRelease(primed);
        return;
      }
    }

    requestingRef.current = true;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!activeRef.current) {
        try {
          await sentinel.release();
        } catch {
          // Ya estaba liberado.
        }
        return;
      }
      sentinelRef.current = sentinel;
      setHeld(true);
      setError(null);
      attachRelease(sentinel);
    } catch (requestError) {
      setHeld(false);
      setError(formatWakeError(requestError));
      scheduleRetryRef.current();
    } finally {
      requestingRef.current = false;
    }
  }, [attachRelease]);

  scheduleRetryRef.current = () => {
    if (retryTimerRef.current != null) return;
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      void request();
    }, 3_000);
  };

  useEffect(() => {
    if (!active) {
      clearRetry();
      setError(null);
      void release();
      return;
    }

    void request();

    const interval = window.setInterval(() => {
      void request();
    }, 10_000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void request();
      } else {
        void release();
      }
    };
    const onUserActivation = () => {
      void request();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pointerdown", onUserActivation, {
      passive: true,
    });
    window.addEventListener("click", onUserActivation);
    window.addEventListener("keydown", onUserActivation);
    window.addEventListener("focus", onUserActivation);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointerdown", onUserActivation);
      window.removeEventListener("click", onUserActivation);
      window.removeEventListener("keydown", onUserActivation);
      window.removeEventListener("focus", onUserActivation);
      window.clearInterval(interval);
      clearRetry();
      void release();
    };
  }, [active, request, release, clearRetry]);

  return { supported, held, error };
}
