import { useId } from "react";

/**
 * A label and input on the sign-in and register cards, with the card's own look. The wiring follows ui/field.tsx.
 * The line under the input stays in the page while empty, so a screen reader hears what is written into it.
 * `alertId` names a message elsewhere on the form that refused what was typed here.
 */
export function AuthField({ label, error, alertId, ...input }: React.ComponentProps<"input"> & { label: string; error?: string; alertId?: string }) {
  const id = useId();
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, alertId].filter(Boolean).join(" ");
  return (
    <div>
      <label className="block text-13 font-medium text-secondary">
        {label}
        <input
          className="mt-1.5 h-10 w-full rounded-control border border-line bg-panel px-3 text-15 transition-colors hover:border-ink/25 focus:border-ink/40 focus-visible:outline-none"
          aria-invalid={error || alertId ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...input}
        />
      </label>
      <span id={errorId} className={error ? "mt-1.5 block text-13 font-normal text-danger" : "block"} aria-live="polite">
        {error}
      </span>
    </div>
  );
}
