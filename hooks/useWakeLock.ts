"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface WakeLockState {
  supported: boolean;
  held: boolean;
}

/**
 * Mantiene la pantalla encendida durante la navegación. El navegador libera
 * el bloqueo al ocultar la página (cambio de app, apagar la pantalla a mano,
 * etc.) y en Chrome —también en la PWA instalada— volver a pedirlo puede
 * exigir una interacción del usuario. Por eso se reintenta al volver a ser
 * visible, al tocar o usar el teclado, al recuperar el foco, tras cada
 * liberación/fallo y periódicamente mientras esté activo.
 */
export function useWakeLock(active: boolean): WakeLockState {
  const [supported, setSupported] = useState(false);
  const [held, setHeld] = useState(false);
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const requestingRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const scheduleRetryRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    setSupported(
      typeof navigator !== "undefined" && "wakeLock" in navigator,
    );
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

  const request = useCallback(async () => {
    if (
      !activeRef.current ||
      requestingRef.current ||
      sentinelRef.current ||
      typeof navigator === "undefined" ||
      !("wakeLock" in navigator) ||
      document.visibilityState !== "visible"
    ) {
      return;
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

      sentinel.addEventListener("release", () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          setHeld(false);
          scheduleRetryRef.current();
        }
      });
    } catch {
      setHeld(false);
      scheduleRetryRef.current();
    } finally {
      requestingRef.current = false;
    }
  }, []);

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
      void release();
      return;
    }

    void request();

    const interval = window.setInterval(() => {
      void request();
    }, 15_000);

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
    window.addEventListener("keydown", onUserActivation);
    window.addEventListener("focus", onUserActivation);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointerdown", onUserActivation);
      window.removeEventListener("keydown", onUserActivation);
      window.removeEventListener("focus", onUserActivation);
      window.clearInterval(interval);
      clearRetry();
      void release();
    };
  }, [active, request, release, clearRetry]);

  return { supported, held };
}
