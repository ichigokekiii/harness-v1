import { TicketsScreen } from "@/components/admin/tickets-screen";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { kind } = await searchParams;
  return <TicketsScreen kind={typeof kind === "string" ? kind : undefined} />;
}
