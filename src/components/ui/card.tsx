import Link from "next/link";
import { cn } from "@/lib/cn";

/** Today's admin card: panel fill, 12px radius, resting shadow, no border. One elevation only. */
export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("min-w-0 rounded-panel bg-panel p-6 shadow-resting", className)} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({ title, meta, href, linkLabel }: { title: string; meta?: React.ReactNode; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-15 font-semibold">{title}</h2>
        {meta ? <p className="mt-0.5 text-12 text-muted">{meta}</p> : null}
      </div>
      {href ? (
        <Link className="shrink-0 text-13 text-secondary hover:text-ink hover:underline" href={href}>
          {linkLabel ?? "Open"} →
        </Link>
      ) : null}
    </div>
  );
}
