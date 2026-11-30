import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "count";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-soft text-secondary",
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-danger/10 text-danger",
  info: "bg-chart-2/20 text-ink",
  count: "min-w-5 justify-center bg-primary px-1.5 text-primary-ink",
};

/** Status words, never color alone: the text carries the meaning. */
export function Badge({ tone = "neutral", className, children }: { tone?: BadgeTone; className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-12 font-medium tabular-nums", tones[tone], className)}>{children}</span>;
}
