"use client";

import { Archive, ShareNetwork, SquaresFour, UploadSimple } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { call } from "@/api/client";
import { FileCard, lessonCover } from "@/components/file-card";
import { useToast } from "@/components/providers";
import { Panel, Shell, StateMessage, useMe } from "@/components/shell";
import type { Board, LibraryDocument } from "@/lib/domain";

const kindLabels: Record<LibraryDocument["kind"], string> = {
  pdf: "PDF",
  image: "Image",
  docx: "DOCX",
  policy: "Policy",
};

function pages(count: number) {
  return `${count} ${count === 1 ? "page" : "pages"}`;
}

function statusLabel(doc: LibraryDocument) {
  if (doc.scope === "personal") {
    if (doc.shareStatus === "pending") return "Waiting for review";
    if (doc.shareStatus === "approved") return "Shared";
    if (doc.shareStatus === "rejected") return "Share declined";
    return "Private";
  }
  if (doc.status === "approved") return "Approved";
  if (doc.status === "pending") return "Waiting";
  if (doc.status === "rejected") return "Removed from search";
  return "Superseded";
}

export function LibraryScreen() {
  const [scope, setScope] = useState<"institution" | "personal">("institution");
  const client = useQueryClient();
  const me = useMe();
  const boards = useQuery({
    queryKey: ["boards"],
    queryFn: () => call<{ boards: Board[] }>("/api/harness/boards"),
  });
  const query = useQuery({
    queryKey: ["library", scope],
    queryFn: () => call<{ documents: LibraryDocument[] }>(`/api/harness/library?scope=${scope}`),
  });
  const toast = useToast();
  const titleOf = (id: string) => query.data?.documents.find((doc) => doc.id === id)?.title ?? "the document";
  const upload = useMutation({
    mutationFn: (file: File) => call<{ message: string }>("/api/harness/library/upload", { method: "POST", body: { name: file.name, mime: file.type } }),
    onSuccess: async (_result, file) => {
      toast.push(`Uploaded ${file.name} to My folder.`);
      await client.invalidateQueries({ queryKey: ["library"] });
    },
  });
  const share = useMutation({
    mutationFn: (id: string) => call(`/api/harness/library/${id}/share`, { method: "POST", body: {} }),
    onSuccess: async (_result, id) => {
      toast.push(`Shared ${titleOf(id)}. It is waiting for review.`);
      await client.invalidateQueries({ queryKey: ["library"] });
    },
    onError: () => toast.push("Couldn't share. Try again."),
  });
  const retire = useMutation({
    mutationFn: (id: string) => call(`/api/harness/library/${id}/retire`, { method: "POST", body: {} }),
    onSuccess: (_result, id) => toast.push(`Asked your admins to retire ${titleOf(id)}.`),
    onError: () => toast.push("Couldn't send the request. Try again."),
  });
  const docs = query.data?.documents ?? [];
  return (
    <Shell>
      <Panel
        title="Library"
        action={
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-ink">
            <UploadSimple size={16} />
            Upload
            <input
              className="sr-only"
              aria-label="Upload"
              type="file"
              disabled={upload.isPending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload.mutate(file);
              }}
            />
          </label>
        }
      >
        <div className="mb-4 flex gap-2" role="tablist" aria-label="Library folders">
          {(["institution", "personal"] as const).map((item) => (
            <button
              key={item}
              className={`min-h-9 rounded-control px-3 text-sm ${scope === item ? "bg-panel font-medium shadow-sm" : "text-secondary"}`}
              type="button"
              role="tab"
              aria-selected={scope === item}
              onClick={() => setScope(item)}
            >
              {item === "institution" ? "Slides" : "My folder"}
            </button>
          ))}
        </div>
        {upload.isError ? <p className="mb-3 text-sm text-danger" role="alert">{upload.error.message}</p> : null}
        {upload.data ? <p className="mb-3 text-sm text-secondary" role="status">{upload.data.message}</p> : null}
        {retire.isSuccess ? <p className="mb-3 text-sm text-secondary" role="status">Retirement request sent.</p> : null}
        {query.isLoading ? <p role="status">Loading the library</p> : null}
        {query.isError ? <StateMessage title="Library unavailable" body="Try the folder again." onRetry={() => void query.refetch()} /> : null}
        {!query.isLoading && docs.length === 0 ? <StateMessage title="Nothing in this folder" body="Upload a PDF, JPEG, or PNG. A DOCX file can be a slide source." /> : null}
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {docs.map((doc, index) => (
            <li key={doc.id} className="min-w-0">
              <FileCard
                title={doc.title}
                detail={[
                  kindLabels[doc.kind] ?? doc.kind,
                  pages(doc.pageCount),
                  statusLabel(doc),
                  doc.scope === "institution" ? me.data?.institutionName : undefined,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                preview={doc.versions.at(-1)?.note || doc.title}
                image={lessonCover(index)}
              />
              <div className="mt-2 flex flex-wrap items-center gap-2 px-0.5">
                {doc.scope === "personal" && doc.shareStatus !== "pending" && doc.shareStatus !== "approved" ? (
                  <button className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-13 text-secondary hover:bg-soft hover:text-ink disabled:opacity-60" type="button" disabled={share.isPending} onClick={() => share.mutate(doc.id)}>
                    <ShareNetwork size={15} />
                    Share to institution library
                  </button>
                ) : null}
                {doc.scope === "institution" && doc.status === "approved" ? (
                  <button className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-13 text-secondary hover:bg-soft hover:text-ink disabled:opacity-60" type="button" disabled={retire.isPending} onClick={() => retire.mutate(doc.id)}>
                    <Archive size={15} />
                    Request retirement
                  </button>
                ) : null}
                <details className="text-12 text-secondary">
                  <summary className="cursor-pointer rounded-lg px-2 py-1 hover:bg-soft">Version history</summary>
                  <ul className="mt-1 space-y-1 px-2">
                    {doc.versions.map((version) => (
                      <li key={`${doc.id}-${version.version}`}>
                        v{version.version}: {version.note}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            </li>
          ))}
        </ul>
        {boards.data?.boards.length ? (
          <section className="mt-8" aria-labelledby="library-boards">
            <h2 id="library-boards" className="mb-2 text-sm font-medium">Boards</h2>
            <p className="mb-3 text-13 text-secondary">Your Space boards. They are drafts, not library documents.</p>
            <ul className="flex flex-wrap gap-2">
              {boards.data.boards.map((board) => (
                <li key={board.id}>
                  <Link
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-13 hover:bg-soft"
                    href={`/space/${board.id}`}
                  >
                    <SquaresFour size={15} aria-hidden />
                    {board.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </Panel>
    </Shell>
  );
}
