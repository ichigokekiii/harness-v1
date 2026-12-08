import { SuperAuditScreen } from "@/components/super/audit-screen";

export const metadata = { title: "Platform audit" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  return <SuperAuditScreen initial={{ action: one("action"), q: one("q"), show: one("show"), school: one("school") }} />;
}
