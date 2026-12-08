import { AuditScreen } from "@/components/admin/audit-screen";

export const metadata = { title: "Audit" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  return <AuditScreen scope="admin" initial={{ action: one("action"), q: one("q"), show: one("show") }} />;
}
