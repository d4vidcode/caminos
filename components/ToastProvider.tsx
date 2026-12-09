"use client";

import { createContext, useContext, useState, ReactNode, useEffect } from "react";
import { usePromiseToast, Toaster, type PromiseToaster } from "@/components/kokonutui/promise-toast";

const ToastContext = createContext<PromiseToaster | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const toaster = usePromiseToast();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <ToastContext.Provider value={toaster}>
      {children}
      {mounted && (
        <Toaster toaster={toaster} className="fixed bottom-4 right-4 z-[100] w-[360px] max-w-[calc(100vw-2rem)] pointer-events-none" />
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