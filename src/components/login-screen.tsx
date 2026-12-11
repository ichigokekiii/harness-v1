"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ApiError, call } from "@/api/client";
import { AuthField } from "@/components/auth-field";
import { Mark } from "@/components/mark";

const schema = z.object({
  username: z.string().min(1, "Enter a username."),
  password: z.string().min(1, "Enter a password."),
});

type FormValues = z.infer<typeof schema>;

export function LoginScreen() {
  const router = useRouter();
  const client = useQueryClient();
  const params = useSearchParams();
  const failed = params.get("error") === "google";
  // `refused`: the server turned down what was typed (401), so the two fields point at the message. A waiting or declined
  // account (403) and a lost request say nothing about the fields.
  const [error, setError] = useState<{ message: string; refused: boolean } | null>(failed ? { message: "Google sign-in is not set up on this server.", refused: false } : null);
  const errorId = useId();
  const alertId = error?.refused ? errorId : undefined;
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { username: "", password: "" } });
  const reduceMotion = useReducedMotion();

  async function onSubmit(values: FormValues) {
    setError(null);
    try {
      const result = await call<{ home: string }>("/api/auth/login", { method: "POST", body: values });
      // A leftover cache from whoever used this tab before must not show while this person's data loads.
      client.clear();
      // A board or copied shapes left in memory by whoever used this tab before are not for this person.
      const { resetSpaceSession } = await import("@/components/space-session");
      resetSpaceSession();
      router.push(result.home);
      router.refresh();
    } catch (caught) {
      setError({ message: caught instanceof Error ? caught.message : "Sign-in failed.", refused: caught instanceof ApiError && caught.status === 401 });
    }
  }

  return (
    <main className="flex min-h-dvh flex-col bg-root">
      <header className="flex h-16 shrink-0 items-center px-6">
        <Mark />
      </header>
      <section className="flex flex-1 items-center justify-center px-5 pb-24">
        <div className="relative w-full max-w-[400px]">
          <motion.div
            className="rounded-panel border border-line bg-panel p-7 shadow-resting"
            data-mp-def="login-form"
            data-mp-id="login-form"
            // The server does not know the motion setting, so the first frame is the same for everyone.
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          >
            <h1 className="text-2xl font-semibold leading-tight tracking-[-0.02em]">
              Sign in to Tabi
              <span className="mt-1.5 block text-base font-normal text-muted">Your school library, on this machine.</span>
            </h1>

            <a
              className="mt-8 flex h-10 items-center justify-center gap-2.5 rounded-control border border-line bg-panel text-15 font-medium transition-colors hover:bg-soft"
              href="/api/auth/google"
            >
                  <GoogleMark />
                  Continue with Google
                </a>
                <div className="my-6 flex items-center gap-3 text-12 text-muted" aria-hidden>
                  <span className="h-px flex-1 bg-line" />
                  or
                  <span className="h-px flex-1 bg-line" />
                </div>
                <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
                  <AuthField label="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} error={form.formState.errors.username?.message} alertId={alertId} {...form.register("username")} />
                  <AuthField label="Password" type="password" autoComplete="current-password" error={form.formState.errors.password?.message} alertId={alertId} {...form.register("password")} />
                  {error ? <p id={errorId} className="text-14 text-danger" role="alert">{error.message}</p> : null}
                  <button
                    className="h-10 w-full rounded-control bg-primary text-15 font-medium text-primary-ink shadow-resting transition-[background-color,box-shadow] duration-150 hover:bg-primary-hover hover:shadow-hover disabled:opacity-60"
                    type="submit"
                    disabled={form.formState.isSubmitting}
                  >
                    {form.formState.isSubmitting ? "Signing in" : "Log in"}
                  </button>
                  <p className="text-14 text-secondary">
                    New here?{" "}
                    <Link className="font-medium text-ink underline underline-offset-4" href="/register">
                      Create an account
                    </Link>
                  </p>
                </form>
          </motion.div>
          {/* Hung below the card, in the section's own bottom padding, so the card sits where it did. */}
          <p className="absolute inset-x-0 top-full mt-3 text-center text-12 text-muted">{"Runs on your school's server"}</p>
        </div>
      </section>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
