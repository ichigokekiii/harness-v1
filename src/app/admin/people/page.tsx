import { PeopleScreen } from "@/components/admin/people-screen";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab } = await searchParams;
  return <PeopleScreen initialTab={typeof tab === "string" ? tab : undefined} />;
}
