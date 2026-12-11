"use client";

import { Eraser, FilePdf, FloppyDisk, UploadSimple } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useTheme } from "next-themes";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import SignaturePad from "signature_pad";
import { call } from "@/api/client";
import { FileCard } from "@/components/file-card";
import { useToast } from "@/components/providers";
import { Panel, Shell, StateMessage } from "@/components/shell";
import { Button, buttonClass, ErrorState, Field, Skeleton } from "@/components/ui";
import type { FormDraft } from "@/lib/domain";

export function FormsHome() {
  const query = useQuery({ queryKey: ["forms"], queryFn: () => call<{ forms: FormDraft[] }>("/api/harness/forms") });
  return (
    <Shell>
      <Panel title="Forms">
        {query.isLoading ? (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" role="status">
            <span className="sr-only">Loading forms</span>
            {[0, 1, 2].map((card) => (
              <div key={card}>
                <Skeleton className="h-44 w-full rounded-xl" />
                <Skeleton className="mt-2 h-4 w-2/3" />
              </div>
            ))}
          </div>
        ) : null}
        {query.isError && !query.data ? <ErrorState onRetry={() => void query.refetch()} /> : null}
        {query.data?.forms.length === 0 ? <StateMessage title="No forms" body="A scanned form will show up here." /> : null}
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {(query.data?.forms ?? []).map((form) => (
            <li key={form.id} className="min-w-0">
              <Link href={`/forms/${form.id}`}>
                <FileCard title={form.title} detail={form.sourceLabel} preview={form.title} image={form.sourcePreview} fit="contain" />
              </Link>
            </li>
          ))}
        </ul>
      </Panel>
    </Shell>
  );
}

type Profile = { name: string; department: string };
type FormRead = { form: FormDraft; profile: Profile };

const isNameField = (label: string) => /^(employee |your |full )?name$/i.test(label.trim());
const isDepartmentField = (label: string) => /^department$/i.test(label.trim());

/** WCAG 3.3.7: fill an empty name or department from the signed-in profile. A value that is already there is never replaced. */
function withProfile(form: FormDraft, profile: Profile): FormDraft {
  return {
    ...form,
    fields: form.fields.map((field) => {
      if (field.value.trim() !== "") return field;
      if (isNameField(field.label) && profile.name) return { ...field, value: profile.name };
      if (isDepartmentField(field.label) && profile.department) return { ...field, value: profile.department };
      return field;
    }),
  };
}

export function FormEditor({ id }: { id: string }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["form", id], queryFn: () => call<FormRead>(`/api/harness/forms/${id}`) });
  const [draft, setDraft] = useState<FormDraft | null>(null);
  // Once the person edits, the draft is theirs and the profile no longer fills anything in.
  const form = draft ?? (query.data ? withProfile(query.data.form, query.data.profile) : null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<SignaturePad | null>(null);
  const { resolvedTheme } = useTheme();
  const pen = resolvedTheme === "dark" ? "#edecec" : "#26251e";
  const signatureUrl = form?.signature ?? null;
  const formId = form?.id;
  useEffect(() => {
    if (!canvas.current) return;
    const signature = new SignaturePad(canvas.current, { penColor: pen });
    pad.current = signature;
    if (signatureUrl) void signature.fromDataURL(signatureUrl);
    return () => signature.off();
  }, [formId, signatureUrl, pen]);
  const toast = useToast();
  const save = useMutation({
    mutationFn: () =>
      call<{ ok: boolean; savedAt: string }>(`/api/harness/forms/${id}`, {
        method: "PUT",
        body: { fields: form?.fields ?? [], signature: pad.current && !pad.current.isEmpty() ? pad.current.toDataURL() : form?.signature ?? null },
      }),
    onSuccess: (result) => {
      // The time comes from the save itself, formatted here in the handler, never during render.
      const time = new Date(result.savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      toast.push(`Saved locally at ${time}`);
      void client.invalidateQueries({ queryKey: ["form", id] });
    },
    onError: () => toast.push("Couldn't save the draft. Try again."),
  });
  const setValue = (fieldId: string, value: string) => {
    if (!form) return;
    setDraft({ ...form, fields: form.fields.map((item) => (item.id === fieldId ? { ...item, value } : item)) });
  };
  return (
    <Shell>
      <Panel title={form?.title ?? "Form"}>
        {query.isLoading ? (
          <div className="grid items-start gap-6 lg:grid-cols-2" role="status">
            <span className="sr-only">Loading the form</span>
            <Skeleton className="aspect-[540/700] w-full rounded-lg" />
            <div className="space-y-3">
              {[0, 1, 2, 3].map((row) => (
                <Skeleton key={row} className="h-14 w-full" />
              ))}
            </div>
          </div>
        ) : null}
        {query.isError ? <StateMessage title="Form missing" body="Open the form list." /> : null}
        {form ? (
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <section
              aria-label={form.sourceLabel}
              className="overflow-hidden rounded-lg bg-white shadow-[0_1px_2px_rgb(38_37_30/8%),0_8px_24px_-12px_rgb(38_37_30/25%)] ring-1 ring-black/5 lg:sticky lg:top-4"
            >
              <p className="px-4 pb-2 pt-3 text-12 text-[#67665f]">{form.sourceLabel}</p>
              {form.sourcePreview && form.sourceFile ? (
                <a className="block focus-visible:-outline-offset-2 focus-visible:outline-[#26251e]" href={form.sourceFile} target="_blank" rel="noreferrer" aria-label={`Open ${form.sourceLabel}`}>
                  <Image src={form.sourcePreview} alt="" width={540} height={700} className="h-auto w-full" />
                </a>
              ) : null}
            </section>
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                save.mutate();
              }}
            >
              {form.fields.map((field) => {
                const label = `${field.label}${field.required ? " *" : ""}`;
                return (
                  <Field key={field.id} label={label}>
                    {(props) =>
                      field.kind === "long" ? (
                        <textarea {...props} className={`${props.className} min-h-24 py-2`} value={field.value} onChange={(event) => setValue(field.id, event.target.value)} />
                      ) : field.kind === "yesno" ? (
                        <select {...props} value={field.value} onChange={(event) => setValue(field.id, event.target.value)}>
                          <option value="">Choose</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      ) : (
                        <input {...props} type={field.kind === "date" ? "date" : "text"} value={field.value} onChange={(event) => setValue(field.id, event.target.value)} />
                      )
                    }
                  </Field>
                );
              })}
              <div>
                <p className="text-13 font-medium text-ink">Signature</p>
                <canvas ref={canvas} width={480} height={160} className="mt-1 w-full rounded-control border border-line bg-panel" aria-label="Signature pad" />
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => pad.current?.clear()}>
                    <Eraser size={16} />
                    Clear signature
                  </Button>
                  <label className={`${buttonClass("secondary")} cursor-pointer focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-2`}>
                    <UploadSimple size={16} />
                    Upload signature
                    <input
                      className="sr-only"
                      aria-label="Upload signature"
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          const url = String(reader.result);
                          setDraft({ ...form, signature: url });
                          void pad.current?.fromDataURL(url);
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={save.isPending}>
                  <FloppyDisk size={16} />
                  Save draft
                </Button>
                <Button variant="secondary" onClick={() => window.print()}>
                  <FilePdf size={16} />
                  Export PDF
                </Button>
              </div>
            </form>
          </div>
        ) : null}
      </Panel>
    </Shell>
  );
}
