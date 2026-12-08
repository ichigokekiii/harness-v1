import { notFound } from "next/navigation";
import { KitShowcase } from "./showcase";

export const metadata = { title: "Kit" };

// Phase 0 review page for the shared kit (docs/ui-redesign-plan.md §3). Development only.
export default function KitPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <KitShowcase />;
}
