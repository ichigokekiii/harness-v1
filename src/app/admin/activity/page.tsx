import { redirect } from "next/navigation";

export const metadata = { title: "Activity" };

/** Activity merged into Home (plan §5.1, D7). Old links still land somewhere useful. */
export default function Page() {
  redirect("/admin");
}
