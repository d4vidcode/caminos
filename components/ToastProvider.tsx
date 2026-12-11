"use client";

import { createContext, useContext, useState, ReactNode, useEffect } from "react";
import { Toast, toast, ToastProvider as HeroUIToastProvider } from "@heroui/react";

const ToastContext = createContext<typeof toast | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {mounted && (
        <HeroUIToastProvider
          className="caminos-toasts fixed z-[100] w-[360px] max-w-[calc(100vw-1.5rem)] pointer-events-none"
          placement="top end"
          gap={8}
          maxVisibleToasts={3}
        />
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}