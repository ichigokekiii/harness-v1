import { cn } from "@/lib/cn";
import { Button } from "./button";

/** One sentence, one action. Matches today's StateMessage (shell.tsx). */
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-panel border border-dashed border-line px-6 py-12 text-center">
      <h2 className="text-15 font-medium">{title}</h2>
      {body ? <p className="mx-auto mt-1 max-w-sm text-14 text-secondary">{body}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ title = "Couldn't load this", body = "The local server didn't answer.", onRetry }: { title?: string; body?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-panel border border-dashed border-danger/40 px-6 py-12 text-center">
      <h2 className="text-15 font-medium">{title}</h2>
      <p className="mx-auto mt-1 max-w-sm text-14 text-secondary">{body}</p>
      {onRetry ? (
        <Button className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-control bg-soft motion-reduce:animate-none", className)} />;
}
