import { useLayoutEffect, type RefObject } from "react";
import { useToastHost } from "@/components/providers";

/**
 * Shows the native <dialog> in `ref` as a modal while `open`: the browser traps focus and, on close, gives it back to
 * what had it. A layout effect, so a dialog that unmounts is closed while still in the page and focus still goes back.
 * Toasts move inside the dialog while it is open, so they stay visible and usable.
 */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>, open: boolean) {
  const addToastHost = useToastHost();
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    if (!dialog.open) dialog.showModal();
    const slot = dialog.appendChild(document.createElement("div"));
    const leave = addToastHost(slot);
    return () => {
      dialog.close();
      leave();
      slot.remove();
    };
  }, [ref, open, addToastHost]);
}
