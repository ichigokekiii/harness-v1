import { PeopleScreen } from "@/components/admin/people-screen";

export const metadata = { title: "People" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab } = await searchParams;
  const initialTab = typeof tab === "string" ? tab : undefined;
  // Keyed, so a link to another tab from this page (the command palette) opens that tab.
  return <PeopleScreen key={initialTab ?? ""} initialTab={initialTab} />;
}
