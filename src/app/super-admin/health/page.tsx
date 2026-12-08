import { HealthScreen } from "@/components/super/health-screen";

export const metadata = { title: "Health" };

export default async function Page({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const { demo } = await searchParams;
  return <HealthScreen demo={demo === "1"} />;
}
