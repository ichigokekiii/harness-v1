"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ToastCard, type Toast, type ToastAction } from "@/components/toast-card";

type ToastValue = { text: string | null; push: (text: string, action?: ToastAction) => void };

const ToastContext = createContext<ToastValue>({ text: null, push: () => undefined });

/** Plan §3.1: every mutation says what happened; pass an action for Undo where it can be undone. */
export function useToast() {
  return useContext(ToastContext);
}

type AddToastHost = (host: HTMLElement) => () => void;

const ToastHostContext = createContext<AddToastHost>(() => () => undefined);

/**
 * A modal dialog makes the rest of the page inert, toasts included. `useModalDialog` hands a node inside the dialog to this,
 * and the toasts show there until the returned function is called.
 */
export function useToastHost() {
  return useContext(ToastHostContext);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient());
  const [toast, setToast] = useState<Toast | null>(null);
  const [hosts, setHosts] = useState<HTMLElement[]>([]);
  const lastId = useRef(0);
  const addHost = useCallback<AddToastHost>((host) => {
    setHosts((current) => [...current, host]);
    return () => setHosts((current) => current.filter((item) => item !== host));
  }, []);
  const dismiss = useCallback((id: number) => setToast((current) => (current?.id === id ? null : current)), []);
  const value = useMemo<ToastValue>(
    () => ({
      text: toast?.text ?? null,
      push(text, action) {
        lastId.current += 1;
        setToast({ id: lastId.current, text, action });
      },
    }),
    [toast],
  );
  const top = hosts.at(-1);
  // Every region stays in the page, empty or not, so a screen reader hears words that arrive in it.
  const region = (shown: boolean) => (
    <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2">
      {shown && toast ? <ToastCard key={toast.id} toast={toast} onDone={dismiss} /> : null}
    </div>
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <QueryClientProvider client={client}>
        <ToastContext.Provider value={value}>
          <ToastHostContext.Provider value={addHost}>{children}</ToastHostContext.Provider>
          {region(!top)}
          {hosts.map((host, index) => createPortal(region(host === top), host, String(index)))}
        </ToastContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
