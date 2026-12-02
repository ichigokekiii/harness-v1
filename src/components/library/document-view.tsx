"use client";

import { Archive } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { call } from "@/api/client";
import { badgesOf, kindLabels, pages } from "@/components/library/doc-info";
import { useToast } from "@/components/providers";
import { Panel, Shell } from "@/components/shell";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { shortDate } from "@/lib/dates";
import type { LibraryDocument } from "@/lib/domain";

type DocumentRead = {
  document: LibraryDocument;
  pages: string[];
  citedBy: { threadId: string; title: string }[];
  newer: { id: string; title: string } | null;
};

const NOT_FOUND = "Document not found.";
const ALREADY_OPEN = "A retirement request for this document is already open.";

export function DocumentView({ id }: { id: string }) {
  const toast = useToast();
  const read = useQuery({
    queryKey: ["library", "doc", id],
    queryFn: () => call<DocumentRead>(`/api/harness/library/${id}`),
    // A document the viewer cannot see will not appear on a retry.
    retry: (failures, error) => failures < 3 && error.message !== NOT_FOUND,
  });
  const retire = useMutation({
    mutationFn: () => call(`/api/harness/library/${id}/retire`, { method: "POST", body: {} }),
    onSuccess: () => toast.push(`Asked your admins to retire ${read.data?.document.title ?? "the document"}.`),
    onError: (error) => toast.push(error.message === ALREADY_OPEN ? "Your school's admins already have a request to retire this document." : "Couldn't send the request. Try again."),
  });

  if (read.isError && read.error.message === NOT_FOUND) {
    return (
      <Shell>
        <Panel title="Document not found" crumbs={[{ label: "Library", href: "/library" }]}>
          <EmptyState title="This document does not exist" body="It may have been removed, or it is not in your library." action={<Link className="text-14 text-primary underline" href="/library">Back to the library</Link>} />
        </Panel>
      </Shell>
    );
  }
  if (read.isError) {
    return (
      <Shell>
        <Panel title="Document" crumbs={[{ label: "Library", href: "/library" }]}>
          <ErrorState title="This document could not load" body="Try again in a moment." onRetry={() => void read.refetch()} />
        </Panel>
      </Shell>
    );
  }
  if (!read.data) {
    return (
      <Shell>
        <Panel title="Document" crumbs={[{ label: "Library", href: "/library" }]}>
          <p className="sr-only" role="status">Loading the document</p>
          <Skeleton className="h-24 w-full" />
        </Panel>
      </Shell>
    );
  }

  const { document: doc, pages: text, citedBy, newer } = read.data;
  const canRetire = doc.scope === "institution" && doc.status === "approved";
  const history = [...doc.versions].sort((a, b) => b.version - a.version);
  return (
    <Shell>
      <Panel
        title={doc.title}
        crumbs={[{ label: "Library", href: doc.scope === "personal" ? "/library?tab=personal" : "/library" }]}
        action={
          canRetire ? (
            <Button variant="secondary" loading={retire.isPending} onClick={() => retire.mutate()}>
              <Archive size={16} />
              Request retirement
            </Button>
          ) : undefined
        }
      >
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {badgesOf(doc).map((badge) => (
            <Badge key={badge.label} tone={badge.tone}>
              {badge.label}
            </Badge>
          ))}
          {doc.status === "superseded" ? <Badge>Superseded</Badge> : null}
        </div>
        {doc.status === "superseded" && newer ? (
          <p className="mb-6 text-14 text-secondary">
            A newer document replaced this one.{" "}
            <Link className="font-medium text-ink underline" href={`/library/${newer.id}`}>
              {newer.title}
            </Link>
          </p>
        ) : null}

        <section aria-labelledby="doc-details" className="mb-8">
          <h2 id="doc-details" className="mb-2 text-15 font-medium">Details</h2>
          <dl className="grid gap-x-8 gap-y-2 text-14 sm:grid-cols-2">
            <Detail label="Type" value={kindLabels[doc.kind] ?? doc.kind} />
            <Detail label="Pages" value={pages(doc.pageCount)} />
            <Detail label="Versions" value={String(doc.versions.length)} />
            <Detail label="Approved" value={doc.approvedAt ? shortDate(doc.approvedAt) : "Not approved yet"} />
            <Detail label="Folder" value={doc.scope === "institution" ? "Institution" : "Personal. Only you can see it."} />
            <Detail label="Subject" value={`${doc.subject}, ${doc.grade}`} />
          </dl>
        </section>

        <section aria-labelledby="doc-pages" className="mb-8">
          <h2 id="doc-pages" className="mb-3 text-15 font-medium">Pages</h2>
          <ol className="space-y-4">
            {text.map((body, index) => (
              <li key={index}>
                <article className="rounded-lg bg-white px-7 py-6 text-14 leading-6 text-[#26251e] ring-1 ring-black/5" aria-labelledby={`doc-page-${index + 1}`}>
                  <h3 id={`doc-page-${index + 1}`} className="mb-2 text-12 font-medium text-[#67665f]">
                    Page {index + 1}
                  </h3>
                  <p>{body}</p>
                </article>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="doc-versions" className="mb-8">
          <h2 id="doc-versions" className="mb-2 text-15 font-medium">Version history</h2>
          <ol className="space-y-2 text-14">
            {history.map((version) => (
              <li key={version.version} className="flex flex-wrap gap-x-3">
                <span className="font-medium">Version {version.version}</span>
                <span className="text-muted">{shortDate(version.updatedAt)}</span>
                <span className="text-secondary">{version.note}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="doc-cited">
          <h2 id="doc-cited" className="mb-2 text-15 font-medium">Cited in your chats</h2>
          {citedBy.length === 0 ? (
            <p className="text-14 text-secondary">None of your chats cite this document yet.</p>
          ) : (
            <ul className="space-y-1.5 text-14">
              {citedBy.map((chat) => (
                <li key={chat.threadId}>
                  <Link className="underline underline-offset-2 hover:text-ink" href={`/chat/${chat.threadId}`}>
                    {chat.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Panel>
    </Shell>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
