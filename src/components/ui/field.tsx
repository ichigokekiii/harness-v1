import { useId } from "react";
import { cn } from "@/lib/cn";

/** Today's input look (admin and settings forms), shared so new forms match. */
const inputShape =
  "min-h-9 w-full rounded-control border border-line bg-panel text-14 transition-colors hover:border-ink/25 focus:border-ink/40 focus-visible:outline-none aria-[invalid=true]:border-danger";
export const inputClass = `${inputShape} px-3`;
/** The same input with tighter side padding, for a text box that replaces a list row. */
export const compactInputClass = `${inputShape} px-2`;

/** Label + control + hint or error. The control gets its id and aria wiring from the render prop. */
export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean; className: string }) => React.ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="block text-13 font-medium text-ink">
        {label}
      </label>
      <div className="mt-1">{children({ id, "aria-describedby": note ? noteId : undefined, "aria-invalid": error ? true : undefined, className: inputClass })}</div>
      {note ? (
        <p id={noteId} className={cn("mt-1 text-12", error ? "text-danger" : "text-muted")}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
