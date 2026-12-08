import { DocumentsScreen } from "@/components/admin/documents-screen";

export const metadata = { title: "Documents" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { doc } = await searchParams;
  return <DocumentsScreen focus={typeof doc === "string" ? doc : undefined} />;
}
