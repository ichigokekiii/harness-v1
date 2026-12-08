import { SchoolScreen } from "@/components/super/school-screen";

export const metadata = { title: "Institution" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SchoolScreen id={id} />;
}
