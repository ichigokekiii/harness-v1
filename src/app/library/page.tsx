import { Suspense } from "react";
import { LibraryScreen } from "@/components/library-screen";

export default function Page() {
  return (
    <Suspense fallback={<p className="p-8 text-sm">Loading the library</p>}>
      <LibraryScreen />
    </Suspense>
  );
}
