"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface WakeLockState {
  supported: boolean;
  held: boolean;
}

/**
 * Mantiene la pantalla encendida durante la navegación. El navegador libera
 * el bloqueo al ocultar la pestaña, así que se vuelve a pedir al volver.
 */
export function useWakeLock(active: boolean): WakeLockState {
  const [supported, setSupported] = useState(false);
  const [held, setHeld] = useState(false);
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    setSupported(
      typeof navigator !== "undefined" && "wakeLock" in navigator,
    );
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
      !active ||
      typeof navigator === "undefined" ||
      !("wakeLock" in navigator) ||
      document.visibilityState !== "visible"
    ) {
      return;
    }

    if (sentinelRef.current) return;

    try {
      const sentinel = await navigator.wakeLock.request("screen");
      sentinelRef.current = sentinel;
      setHeld(true);

      sentinel.addEventListener("release", () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          setHeld(false);
        }
      });
    } catch {
      setHeld(false);
    }
  }, [active]);

  useEffect(() => {
    if (!active) {
      void release();
      return;
    }

    void request();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void request();
      } else {
        void release();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void release();
    };
  }, [active, release, request]);

  return { supported, held };
}
