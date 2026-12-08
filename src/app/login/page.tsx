import { Suspense } from "react";
import { LoginScreen } from "@/components/login-screen";

export const metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense fallback={<p className="p-8 text-sm">Loading sign in</p>}>
      <LoginScreen />
    </Suspense>
  );
}
