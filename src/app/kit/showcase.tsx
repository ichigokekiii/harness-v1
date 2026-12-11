"use client";

import { useState } from "react";
import { RankedBars, Sparkline, StackedBars, StatusPill } from "@/components/charts";
import { useToast } from "@/components/providers";
import { SlideThumb } from "@/components/space/space-thumb";
import { Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, Drawer, EmptyState, ErrorState, Field, Menu, RowMenu, Skeleton, StatTile, Tabs, inputClass, type Column, type MenuEntry } from "@/components/ui";
import { slideFrame } from "@/lib/space-templates";

type Doc = { id: string; title: string; status: "Approved" | "Waiting" | "Removed from search"; approved: string; pages: number };

const docs: Doc[] = [
  { id: "d1", title: "Attendance memo 2025 (sample)", status: "Approved", approved: "2026-11-26", pages: 1 },
  { id: "d2", title: "Sample Lab Safety", status: "Approved", approved: "2026-11-20", pages: 2 },
  { id: "d3", title: "Grade 7 Ecosystems (sample)", status: "Approved", approved: "2026-11-12", pages: 4 },
  { id: "d4", title: "Lab hours memo B (sample)", status: "Removed from search", approved: "2026-11-18", pages: 1 },
  { id: "d5", title: "Grade 7 worksheet scan (sample)", status: "Waiting", approved: "", pages: 1 },
];

const statusTone = { Approved: "success", Waiting: "warning", "Removed from search": "neutral" } as const;

const columns: Column<Doc>[] = [
  { key: "title", header: "Document", cell: (row) => <span className="font-medium">{row.title}</span>, sortValue: (row) => row.title },
  { key: "status", header: "Status", cell: (row) => <Badge tone={statusTone[row.status]}>{row.status}</Badge>, sortValue: (row) => row.status },
  { key: "approved", header: "Approved", cell: (row) => <span className="tabular-nums text-secondary">{row.approved || "Not yet"}</span>, sortValue: (row) => row.approved },
  { key: "pages", header: "Pages", cell: (row) => <span className="tabular-nums">{row.pages}</span>, sortValue: (row) => row.pages, className: "text-right" },
];

const waiting = [9, 9, 10, 8, 9, 11, 10, 9, 12, 11, 10, 12].map((count, index) => ({ date: `2026-11-${String(18 + index).padStart(2, "0")}`, count }));

// Unsplit on purpose: the thumbnail has to split a frame's text itself.
const thumbSlide = slideFrame({ id: "kit-slide", x: 96, y: 96, text: "Food chains\nName one producer.", fontSize: 28, fontWeight: 600 });
// A4 portrait.
const thumbPage = { ...thumbSlide, id: "kit-page", w: 595, h: 842 };
const thumbShapes = [thumbSlide, thumbPage];

function Section({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mb-4 mt-1 text-13 text-muted">{note}</p>
      {children}
    </section>
  );
}

export function KitShowcase() {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"active" | "pending" | "disabled">("pending");
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState<{ at: { x: number; y: number } | { anchor: HTMLElement }; from: HTMLElement } | null>(null);
  const [lastAction, setLastAction] = useState<{ name: string; runs: number } | null>(null);
  const [grid, setGrid] = useState(true);
  const run = (name: string, extra?: () => void) => () => {
    extra?.();
    setLastAction((last) => ({ name, runs: (last?.runs ?? 0) + 1 }));
  };
  const menuEntries: MenuEntry[] = [
    { type: "item", label: "Cut", shortcut: "⌘X", onSelect: run("Cut") },
    { type: "item", label: "Copy", shortcut: "⌘C", onSelect: run("Copy") },
    { type: "item", label: "Paste", shortcut: "⌘V", onSelect: run("Paste") },
    { type: "separator" },
    { type: "item", label: "Delete", shortcut: "⌫", tone: "danger", onSelect: run("Delete") },
    { type: "item", label: "Duplicate", shortcut: "⌘D", disabled: true, title: "Nothing is selected to duplicate.", onSelect: run("Duplicate") },
    { type: "item", label: "Show grid", checked: grid, onSelect: run("Show grid", () => setGrid((on) => !on)) },
  ];
  const withMenu: Column<Doc>[] = [
    ...columns,
    {
      key: "menu",
      header: "Actions",
      cell: (row) => (
        <RowMenu
          label={`More actions for ${row.title}`}
          items={[
            { label: "Toggle visibility", onSelect: () => toast.push(`Changed who can see ${row.title}.`) },
            { label: "Delete permanently", tone: "danger", onSelect: () => setConfirm(true) },
          ]}
        />
      ),
    },
  ];

  return (
    <main className="mx-auto w-full max-w-[1080px] px-5 pb-24 pt-8 md:px-10 md:pt-12">
      <p className="text-13 text-muted">Phase 0 · src/components/ui</p>
      <h1 className="mt-1 text-xl font-semibold tracking-[-0.02em] sm:text-2xl">Component kit</h1>
      <p className="mt-2 max-w-2xl text-14 text-secondary">
        Every new screen is built from these. They copy today&apos;s look, so adopting them changes nothing you can see unless a phase says so.
      </p>

      <Section title="Buttons" note="Pills, as today. Loading disables the button, so it can't be clicked twice.">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => toast.push("Approved Grade 7 worksheet scan. It is now searchable.", { label: "Undo", onClick: () => toast.push("Approval undone.") })}>Approve</Button>
          <Button variant="secondary">Export CSV</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            Delete permanently
          </Button>
          <Button
            loading={busy}
            onClick={() => {
              setBusy(true);
              window.setTimeout(() => setBusy(false), 1500);
            }}
          >
            {busy ? "Approving" : "Try loading"}
          </Button>
          <Button size="sm">Review</Button>
          <Button size="sm" variant="secondary">
            Small
          </Button>
        </div>
      </Section>

      <Section title="Fields and badges" note="Label, control, and a hint or an error tied to the field for screen readers.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Department" hint="Shown on every citation">
            {(props) => <input {...props} defaultValue="Science" />}
          </Field>
          <Field label="Grade" error="Grade is required to approve">
            {(props) => <input {...props} defaultValue="" />}
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge>Draft</Badge>
          <Badge tone="success">Approved</Badge>
          <Badge tone="warning">Quick check</Badge>
          <Badge tone="danger">Needs a person</Badge>
          <Badge tone="info">Personal</Badge>
          <Badge tone="count">12</Badge>
        </div>
      </Section>

      <Section title="Stat tiles and charts" note="Deltas are colored by good or bad and always carry a word. Chart color means something: rose needs a person, sand is a quick check, teal is good.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile label="Waiting for review" value="12" unit="pages" delta={{ text: "3 pages", direction: "up", good: false, context: "vs 9 last week" }} note="Oldest: 9 days" href="/kit">
            <Sparkline data={waiting} label="Pages waiting each day" unit="pages" height={36} tone="bad" kind="level" />
          </StatTile>
          <StatTile label="Answered with a source" value="91%" delta={{ text: "3 pts", direction: "down", good: false, context: "vs 94%" }} note="284 of 312 questions" />
          <StatTile label="Rated helpful" value="92%" delta={{ text: "1 pt", direction: "up", good: true, context: "vs 91%" }} note="103 of 112 rated" />
          <StatTile label="Open tickets" value="5" note="2 are gaps in the library" />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Review queue by age" meta="12 pages waiting. Pages at 95% or more were indexed on upload and never waited." href="/kit" linkLabel="Open queue" />
            <StackedBars
              label="Pages waiting by age"
              unit="pages"
              series={[
                { label: "Needs a person (under 80%)", tone: "bad" },
                { label: "Quick check (80 to 95%)", tone: "warn" },
              ]}
              rows={[
                { label: "Under 1 day", values: [0, 5] },
                { label: "1 to 3 days", values: [1, 3] },
                { label: "3 to 7 days", values: [1, 1] },
                { label: "Over 7 days", values: [1, 0] },
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="Most asked" meta="Faculty questions, last 7 days" />
            <RankedBars
              label="Most asked questions"
              unit="asks"
              tone="neutral"
              rows={[
                { label: "Grade 7 ecosystems coverage", value: 42 },
                { label: "Assessment windows this term", value: 27 },
                { label: "Science curriculum guide pages", value: 19 },
                { label: "Lesson materials for food chains", value: 14 },
              ]}
            />
          </Card>
        </div>
        <div className="mt-4 flex gap-2">
          <StatusPill state="up" label="Model" />
          <StatusPill state="down" label="OCR" />
        </div>
      </Section>

      <Section title="Tabs, row menu, drawer" note="Phase 1. Tabs carry a count; an urgent count uses the ink badge. The row menu sits in the top layer so a table can't clip it. The drawer holds a short form.">
        <Tabs
          label="People"
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "active", label: "Active", count: 6 },
            { key: "pending", label: "Pending", count: 2, urgent: true },
            { key: "disabled", label: "Disabled", count: 1 },
          ]}
        >
          <p className="mb-3 text-13 text-secondary">Showing {tab} people.</p>
        </Tabs>
        <Button variant="secondary" onClick={() => setDrawer(true)}>
          Invite person
        </Button>
        <Drawer open={drawer} title="Invite person" onClose={() => setDrawer(false)}>
          <Field label="Name">{(props) => <input {...props} className={inputClass} />}</Field>
        </Drawer>
      </Section>

      <Section title="Menu" note="Opens at the pointer or under a button. Arrows, Home, End and a typed letter move; Enter or Space runs an item; Esc, Tab or a click outside closes it.">
        <div className="flex flex-wrap items-start gap-4">
          <div
            role="region"
            aria-label="Right-click area"
            tabIndex={0}
            className="flex h-40 min-w-0 grow basis-64 items-center justify-center rounded-panel bg-soft text-14 text-secondary"
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ at: { x: event.clientX, y: event.clientY }, from: event.currentTarget });
            }}
          >
            Right-click anywhere in this box
          </div>
          <Button
            variant="secondary"
            aria-haspopup="menu"
            onClick={(event) => {
              const button = event.currentTarget;
              setMenu((current) => (current && "anchor" in current.at ? null : { at: { anchor: button }, from: button }));
            }}
          >
            Open edit menu
          </Button>
        </div>
        <p className="mt-3 text-13 text-muted" aria-live="polite">
          {lastAction ? `Last action: ${lastAction.name}, ${lastAction.runs} ${lastAction.runs === 1 ? "run" : "runs"}` : "No action yet"}
        </p>
        <Menu
          label="Edit actions"
          at={menu?.at ?? null}
          entries={menuEntries}
          onClose={() => setMenu(null)}
          restoreFocus={menu?.from}
        />
      </Section>

      <Section title="Data table" note="Search, filter chips with counts, sortable headers, row selection with a bulk bar, 25 per page. Stacks into cards on a phone.">
        <DataTable
          label="Documents"
          rows={docs}
          columns={withMenu}
          rowLabel={(row) => row.title}
          canSelect={(row) => row.status !== "Waiting"}
          rowKey={(row) => row.id}
          search={{ placeholder: "Search documents", text: (row) => row.title }}
          filters={[
            { label: "Approved", test: (row) => row.status === "Approved" },
            { label: "Waiting", test: (row) => row.status === "Waiting" },
          ]}
          bulkActions={(selected, clear) => (
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                toast.push(`Removed ${selected.length} from search.`);
                clear();
              }}
            >
              Remove {selected.length} from search
            </button>
          )}
          empty={{ title: "No documents yet", body: "Approved uploads appear here." }}
        />
      </Section>

      <Section title="States" note="One pattern each for empty, error, and loading.">
        <div className="grid gap-4 md:grid-cols-3">
          <EmptyState title="Nothing waiting" body="New uploads appear here." action={<Button size="sm" variant="secondary">Upload document</Button>} />
          <ErrorState onRetry={() => toast.push("Retried.")} />
          <Card className="space-y-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </Card>
        </div>
      </Section>

      <Section title="Slide thumbnail" note="A slide scaled to fit a 16:9 tile. A page of another shape is centered inside it. Nothing in it can be clicked or focused.">
        <div className="grid gap-4 sm:grid-cols-3">
          <SlideThumb shapes={thumbShapes} frameId={thumbSlide.id} label="Sample slide with text" />
          <SlideThumb shapes={thumbShapes} frameId={thumbPage.id} label="Sample A4 page" />
          <SlideThumb shapes={thumbShapes} frameId={thumbSlide.id} />
        </div>
      </Section>

      <ConfirmDialog
        open={confirm}
        title="Delete permanently?"
        body="Lab hours memo B (sample), its search entries and cached answers will be removed. This can't be undone."
        confirmLabel="Delete permanently"
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          toast.push("Deleted Lab hours memo B (sample).");
        }}
      />
    </main>
  );
}
