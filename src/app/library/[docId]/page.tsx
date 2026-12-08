import { DocumentView } from "@/components/library/document-view";

export const metadata = { title: "Document" };

export default async function Page({ params }: { params: Promise<{ docId: string }> }) {
  const { docId } = await params;
  return <DocumentView id={docId} />;
}
