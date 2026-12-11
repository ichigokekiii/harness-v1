"use client";

import { ArrowRight, ShareNetwork, SquaresFour, UploadSimple } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { call } from "@/api/client";
import { FileCard } from "@/components/file-card";
import { useToast } from "@/components/providers";
import { Panel, Shell, StateMessage, useMe } from "@/components/shell";
import { Badge, Button, buttonClass, Field, Tabs } from "@/components/ui";
import { badgesOf, kindLabels, pages } from "@/components/library/doc-info";
import type { Board, LibraryDocument } from "@/lib/domain";
import { cn } from "@/lib/cn";

type Scope = "institution" | "personal";
const scopeOf = (value: string | null): Scope => (value === "personal" ? "personal" : "institution");

type TypeFilter = "all" | "pdf" | "policy" | "form";
type Sort = "newest" | "title";
type View = "grid" | "list";

/** The library has no "form" kind of its own: a form is a file that is neither a PDF nor a policy (a scan or a DOCX). */
const matchesType = (doc: LibraryDocument, type: TypeFilter) => (type === "all" ? true : type === "form" ? doc.kind === "image" || doc.kind === "docx" : doc.kind === type);
const stamp = (doc: LibraryDocument) => Date.parse(doc.approvedAt ?? doc.updatedAt);

export function LibraryScreen() {
  const router = useRouter();
  const tab = scopeOf(useSearchParams().get("tab"));
  // The address names the tab. A tap changes it, and so does arriving from a link.
  const [scope, setScope] = useState<Scope>(tab);
  const [seen, setSeen] = useState(tab);
  if (seen !== tab) {
    setSeen(tab);
    setScope(tab);
  }
  const [search, setSearch] = useState("");
  const [type, setType] = useState<TypeFilter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [view, setView] = useState<View>("grid");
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
    mutationFn: (file: File) => call<{ message: string; status: "pending" | "approved" }>("/api/harness/library/upload", { method: "POST", body: { name: file.name, mime: file.type } }),
    onSuccess: async (result, file) => {
      toast.push(result.status === "pending" ? `Uploaded ${file.name}. It is waiting for your school's review.` : `Uploaded ${file.name} to Personal.`);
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
  const all = query.data?.documents ?? [];
  const needle = search.trim().toLowerCase();
  const docs = all
    .filter((doc) => matchesType(doc, type) && (!needle || doc.title.toLowerCase().includes(needle)))
    .sort((a, b) => (sort === "title" ? a.title.localeCompare(b.title) : stamp(b) - stamp(a)));
  return (
    <Shell>
      <Panel
        title="Library"
        action={
          scope === "personal" ? (
            <label className={cn(buttonClass("primary", "md", "cursor-pointer focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-2"), upload.isPending && "pointer-events-none opacity-60")}>
              <UploadSimple size={16} />
              Upload to personal
              <input
                className="sr-only"
                aria-label="Upload to personal"
                type="file"
                disabled={upload.isPending}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) upload.mutate(file);
                  event.target.value = "";
                }}
              />
            </label>
          ) : undefined
        }
      >
        <Tabs
          label="Library folders"
          tabs={[
            { key: "institution", label: "Institution" },
            { key: "personal", label: "Personal" },
          ]}
          value={scope}
          onChange={(next) => {
            setScope(next);
            router.replace(`/library?tab=${next}`, { scroll: false });
          }}
        >
          {scope === "personal" ? <p className="-mt-2 mb-4 text-13 text-secondary">Private until an admin approves it.</p> : null}
          <div className="mb-5 flex flex-wrap items-end gap-3" role="search" aria-label="Filter documents">
            <Field label="Search" className="w-full sm:w-64">
              {(props) => <input {...props} type="search" value={search} placeholder="Search by title" onChange={(event) => setSearch(event.target.value)} />}
            </Field>
            <Field label="Type" className="w-36">
              {(props) => (
                <select {...props} value={type} onChange={(event) => setType(event.target.value as TypeFilter)}>
                  <option value="all">All types</option>
                  <option value="pdf">PDF</option>
                  <option value="policy">Policy</option>
                  <option value="form">Form</option>
                </select>
              )}
            </Field>
            <Field label="Sort" className="w-36">
              {(props) => (
                <select {...props} value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                  <option value="newest">Newest</option>
                  <option value="title">Title</option>
                </select>
              )}
            </Field>
            <div className="flex gap-1.5" role="group" aria-label="Layout">
              {(["grid", "list"] as const).map((item) => (
                <Button key={item} variant={view === item ? "primary" : "secondary"} aria-pressed={view === item} onClick={() => setView(item)}>
                  {item === "grid" ? "Grid" : "List"}
                </Button>
              ))}
            </div>
          </div>
          {upload.isError ? <p className="mb-3 text-sm text-danger" role="alert">{upload.error.message}</p> : null}
          {upload.data ? <p className="mb-3 text-sm text-secondary" role="status">{upload.data.message}</p> : null}
          {query.isLoading ? <p role="status">Loading the library</p> : null}
          {query.isError ? <StateMessage title="Library unavailable" body="Try the folder again." onRetry={() => void query.refetch()} /> : null}
          {!query.isLoading && all.length === 0 ? <StateMessage
              title="Nothing in this folder"
              body={scope === "personal" ? "Upload a PDF, JPEG, or PNG. A DOCX file can be a slide source." : "Approved school documents appear here."}
            /> : null}
          {all.length > 0 && docs.length === 0 ? <StateMessage title="No documents match" body="Try a different search or type." /> : null}
          <ul aria-label="Documents" data-view={view} className={cn("grid gap-5", view === "grid" ? "sm:grid-cols-2 xl:grid-cols-3" : "grid-cols-1")}>
            {docs.map((doc) => (
              <li key={doc.id} className={cn("min-w-0", view === "list" && "flex flex-wrap items-center gap-x-6 gap-y-2")}>
                <div className={view === "list" ? "w-44 shrink-0" : undefined}>
                  <Link className="block rounded-xl" href={`/library/${doc.id}`}>
                    <FileCard
                      title={doc.title}
                      detail={[kindLabels[doc.kind] ?? doc.kind, pages(doc.pageCount), doc.scope === "institution" ? me.data?.institutionName : undefined].filter(Boolean).join(" · ")}
                      preview={doc.firstPage || doc.versions.at(-1)?.note || doc.title}
                      compact={view === "list"}
                      paper
                      lift
                      layered={doc.versions.length > 1}
                      faded={doc.status === "superseded"}
                    />
                  </Link>
                </div>
                <div className={cn("flex flex-wrap items-center gap-2 px-0.5", view === "grid" && "mt-2")}>
                  {badgesOf(doc).map((badge) => (
                    <Badge key={badge.label} tone={badge.tone}>
                      {badge.label}
                    </Badge>
                  ))}
                  {doc.status === "superseded" ? (
                    doc.supersededBy ? (
                      <Link
                        className="inline-flex h-5 items-center gap-1 rounded-full bg-soft px-2 text-12 font-medium text-ink underline-offset-2 hover:underline"
                        href={`/library/${doc.supersededBy}`}
                        aria-label="Superseded. Open the current version."
                      >
                        Superseded
                        <ArrowRight size={11} aria-hidden />
                      </Link>
                    ) : (
                      <Badge tone="neutral">Superseded</Badge>
                    )
                  ) : null}
                  {doc.scope === "personal" && doc.status === "approved" && doc.shareStatus !== "pending" && doc.shareStatus !== "approved" ? (
                    <Button variant="ghost" size="sm" disabled={share.isPending} onClick={() => share.mutate(doc.id)}>
                      <ShareNetwork size={15} />
                      Share to institution library
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Tabs>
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
