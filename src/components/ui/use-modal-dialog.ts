import { useLayoutEffect, type RefObject } from "react";

/**
 * Shows the native <dialog> in `ref` as a modal while `open`: the browser traps focus and, on close, gives it back to
 * what had it. A layout effect, so a dialog that unmounts is closed while still in the page and focus still goes back.
 */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, [ref, open]);
}
