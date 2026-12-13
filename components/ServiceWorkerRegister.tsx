"use client";

import { useEffect, useRef, useState } from "react";

import { CloseIcon, RefreshIcon } from "@/components/icons";

/** Cada cuánto se busca una versión nueva del SW con la PWA abierta. */
const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

export function ServiceWorkerRegister() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const waitingRef = useRef<ServiceWorker | null>(null);
  const acceptingRef = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let cancelled = false;
    let intervalId: number | undefined;
    let onVisible: (() => void) | null = null;

    // Al activar la versión nueva (tras pulsar Recargar), recargar la página
    // una sola vez para servir los assets nuevos.
    const onControllerChange = () => {
      if (acceptingRef.current) window.location.reload();
    };
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange,
    );

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        if (cancelled) return;

        // Solo avisar si ya había un SW controlando (no en la 1ª instalación).
        const hadController = Boolean(navigator.serviceWorker.controller);
        const showUpdate = (worker: ServiceWorker | null) => {
          if (!worker) return;
          waitingRef.current = worker;
          if (hadController) setUpdateReady(true);
        };

        showUpdate(registration.waiting);

        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed") showUpdate(installing);
          });
        });

        const checkForUpdate = () => {
          void registration.update().catch(() => undefined);
        };
        intervalId = window.setInterval(
          checkForUpdate,
          UPDATE_CHECK_INTERVAL_MS,
        );
        onVisible = () => {
          if (document.visibilityState === "visible") checkForUpdate();
        };
        document.addEventListener("visibilitychange", onVisible);
      } catch {
        // Sin SW: la app sigue funcionando online.
      }
    };

    if (document.readyState === "complete") {
      void register();
    } else {
      window.addEventListener("load", register, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", register);
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
      if (intervalId !== undefined) window.clearInterval(intervalId);
      if (onVisible) document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const acceptUpdate = () => {
    acceptingRef.current = true;
    const waiting = waitingRef.current;
    if (!waiting) {
      window.location.reload();
      return;
    }
    waiting.postMessage({ type: "SKIP_WAITING" });
    // Respaldo por si el evento controllerchange no llega.
    window.setTimeout(() => window.location.reload(), 1500);
  };

  if (!updateReady || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-[9998] mx-auto flex max-w-sm items-center gap-3 rounded-2xl border border-neon/40 bg-ink-900/95 p-3 shadow-panel backdrop-blur"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-extrabold text-white">Nueva versión disponible</p>
        <p className="text-xs text-muted">Recarga para actualizar la app.</p>
      </div>
      <button
        type="button"
        onClick={acceptUpdate}
        className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-neon px-3 text-sm font-extrabold text-ink-950 active:scale-[0.98]"
      >
        <RefreshIcon className="h-4 w-4" />
        Recargar
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Descartar aviso de actualización"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted active:scale-95"
      >
        <CloseIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
