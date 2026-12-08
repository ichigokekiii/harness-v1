import { QueueScreen } from "@/components/admin/queue-screen";

export const metadata = { title: "OCR review" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  return <QueueScreen band={one("band")} ageFilter={one("age")} forTicket={one("for")} />;
}
