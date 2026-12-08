"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { createContext, useContext, useMemo, useState } from "react";
import { createPortal } from "react-dom";

type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; text: string; action?: ToastAction };
type ToastValue = { text: string | null; push: (text: string, action?: ToastAction) => void };

const ToastContext = createContext<ToastValue>({ text: null, push: () => undefined });

/** Plan §3.1: every mutation says what happened; pass an action for Undo where it can be undone. */
export function useToast() {
  return useContext(ToastContext);
}

const ToastHostContext = createContext<(host: HTMLElement | null) => void>(() => undefined);

/** A modal dialog makes the rest of the page inert, toasts included. Put this ref inside it and the toasts show there while it is open. */
export function useToastHost() {
  return useContext(ToastHostContext);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient());
  const [toast, setToast] = useState<Toast | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const value = useMemo<ToastValue>(
    () => ({
      text: toast?.text ?? null,
      push(text, action) {
        const id = Date.now();
        setToast({ id, text, action });
        window.setTimeout(() => setToast((current) => (current?.id === id ? null : current)), action ? 5000 : 2800);
      },
    }),
    [toast],
  );
  const region = (
    <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2">
      {toast ? (
        <div className="pointer-events-auto flex items-center gap-3 rounded-panel bg-primary px-4 py-2.5 text-13 text-primary-ink shadow-popover">
          <span>{toast.text}</span>
          {toast.action ? (
            <button
              className="font-semibold underline underline-offset-2"
              type="button"
              onClick={() => {
                toast.action?.onClick();
                setToast(null);
              }}
            >
              {toast.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <QueryClientProvider client={client}>
        <ToastContext.Provider value={value}>
          <ToastHostContext.Provider value={setHost}>{children}</ToastHostContext.Provider>
          {host ? createPortal(region, host) : region}
        </ToastContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
