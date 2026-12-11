"use client";

import { Key, Moon, Sun } from "@phosphor-icons/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useId, useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ApiError, call } from "@/api/client";
import { useToast } from "@/components/providers";
import { Panel, Shell, useMe } from "@/components/shell";
import { roleLabel } from "@/lib/domain";
import { readSchoolColors, subscribeSchoolColors, writeSchoolColors } from "@/lib/school-colors";

const schema = z.object({
  current: z.string().min(1, "Enter the current password."),
  next: z.string().min(6, "Use at least 6 characters."),
});

/** A password box and the line under it, which stays in the page while empty so a screen reader hears what arrives. */
function PasswordField({ label, error, alertId, ...input }: React.ComponentProps<"input"> & { label: string; error?: string; alertId?: string }) {
  const errorId = useId();
  return (
    <div>
      <label className="block text-sm">
        {label}
        <input
          className="mt-1 min-h-9 w-full rounded-control border border-field px-3"
          type="password"
          aria-invalid={error || alertId ? true : undefined}
          aria-describedby={[error ? errorId : null, alertId].filter(Boolean).join(" ") || undefined}
          {...input}
        />
      </label>
      <span id={errorId} className={error ? "mt-1 block text-sm text-danger" : "block"} aria-live="polite">
        {error}
      </span>
    </div>
  );
}

export function SettingsScreen() {
  const me = useMe();
  const { resolvedTheme, setTheme } = useTheme();
  const ready = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { current: "", next: "" } });
  const toast = useToast();
  const save = useMutation({
    mutationFn: (values: z.infer<typeof schema>) => call("/api/harness/settings/password", { method: "POST", body: values }),
    onSuccess: () => toast.push("Password updated."),
  });
  const dark = ready && resolvedTheme === "dark";
  const refusalId = useId();
  // The server's one refusal of a well-formed request is a wrong current password.
  const refused = save.error instanceof ApiError && save.error.status === 400;
  const [themeSpin, setThemeSpin] = useState(false);
  const schoolOn = useSyncExternalStore(subscribeSchoolColors, readSchoolColors, () => false);
  const schoolId = me.data?.institutionId ?? null;
  return (
    <Shell>
      <Panel title="Settings">
        <section className="max-w-lg rounded-panel border border-line bg-panel p-4">
          <h2 className="text-sm font-medium">Profile</h2>
          <p className="mt-2 text-sm">{me.data?.name}</p>
          <p className="text-sm text-secondary">{me.data?.username}</p>
          <p className="text-xs text-muted">{me.data ? roleLabel(me.data.role) : null}</p>
        </section>
        <section className="mt-4 max-w-lg rounded-panel border border-line bg-panel p-4">
          <h2 className="text-sm font-medium">Theme</h2>
          <button className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm" type="button" onClick={() => { setThemeSpin(true); setTheme(dark ? "light" : "dark"); }}>
            <span key={dark ? "sun" : "moon"} className={themeSpin ? "theme-icon inline-flex" : "inline-flex"}>
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </span>
            {dark ? "Switch to light theme" : "Switch to dark theme"}
          </button>
          {schoolId ? (
            <button className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm" type="button" onClick={() => writeSchoolColors(!schoolOn)}>
              {schoolOn ? `Turn off ${me.data?.institutionName} colors` : `Use ${me.data?.institutionName} colors`}
            </button>
          ) : null}
        </section>
        <form
          className="mt-4 max-w-lg space-y-3 rounded-panel border border-line bg-panel p-4"
          // An answer from the last try must not stay beside what is wrong with this one.
          onSubmit={form.handleSubmit((values) => save.mutate(values), () => save.reset())}
        >
          <h2 className="text-sm font-medium">Password</h2>
          <PasswordField label="Current password" autoComplete="current-password" error={form.formState.errors.current?.message} alertId={refused ? refusalId : undefined} {...form.register("current")} />
          <PasswordField label="New password" autoComplete="new-password" error={form.formState.errors.next?.message} {...form.register("next")} />
          {save.isError ? <p id={refusalId} className="text-sm text-danger" role="alert">{save.error.message}</p> : null}
          {save.isSuccess ? <p className="text-sm" role="status">Password updated.</p> : null}
          <button className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-ink disabled:opacity-60" type="submit" disabled={save.isPending}>
            <Key size={16} />
            Update password
          </button>
        </form>
      </Panel>
    </Shell>
  );
}
