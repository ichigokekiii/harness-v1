import { Suspense } from "react";
import { LibraryScreen } from "@/components/library-screen";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <LibraryScreen />
    </Suspense>
  );
}
