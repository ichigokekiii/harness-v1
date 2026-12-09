"use client";

import { X } from "@phosphor-icons/react";
import { usePathname } from "next/navigation";
import { useId, useRef } from "react";
import { reviewShortcuts } from "@/components/admin/review-shortcuts";
import { formatKeys, isMacPlatform, shortcuts } from "@/components/space/space-shortcuts";
import { useModalDialog } from "@/components/ui/use-modal-dialog";
import type { Role } from "@/lib/domain";

type Group = { title: string; rows: { label: string; keys: string }[] };

/** The keys that work on this page: the shell's, then the screen's own. A phone has no sidebar, and its board takes no keys. */
function groupsFor(pathname: string, role: Role, mac: boolean, phone: boolean): Group[] {
  const anywhere = [
    { label: "Search", keys: formatKeys("Mod+K", mac) },
    ...(phone ? [] : [{ label: "Show or hide the sidebar", keys: formatKeys("Mod+B", mac) }]),
    { label: "Move to Undo", keys: formatKeys("Alt+T", mac) },
    ...(role === "faculty" ? [{ label: "New chat", keys: formatKeys("Mod+Shift+O", mac) }] : []),
  ];
  const groups: Group[] = [{ title: "Anywhere", rows: anywhere }];
  if (pathname.startsWith("/admin/queue/")) groups.push({ title: "Review", rows: reviewShortcuts.map(([keys, label]) => ({ keys, label })) });
  if (pathname.startsWith("/space/") && !phone) {
    for (const title of new Set(shortcuts.map((row) => row.group))) {
      groups.push({ title, rows: shortcuts.filter((row) => row.group === title).map((row) => ({ label: row.label, keys: formatKeys(row.keys, mac) })) });
    }
  }
  return groups;
}

/** The one place for keyboard help, opened from the account menu on every screen. Mounted only while open. */
export function HelpSheet({ role, onClose }: { role: Role; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const pathname = usePathname();
  useModalDialog(ref, true);
  return (
    <dialog
      ref={ref}
      data-help-sheet
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-4rem)] w-[min(360px,calc(100vw-32px))] overflow-y-auto rounded-panel bg-elevated p-0 text-ink shadow-popover backdrop:bg-black/30"
    >
      <div className="p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id={id} className="text-14 font-semibold">
            Keyboard shortcuts
          </h2>
          <button type="button" aria-label="Close" title="Close (Esc)" className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-soft hover:text-ink" onClick={onClose}>
            <X size={14} aria-hidden />
          </button>
        </div>
        {groupsFor(pathname, role, isMacPlatform(), window.matchMedia("(max-width: 767px)").matches).map((group) => (
          <section key={group.title} className="mt-3" aria-labelledby={`${id}-${group.title}`}>
            <h3 id={`${id}-${group.title}`} className="mb-1 text-12 font-medium text-muted">
              {group.title}
            </h3>
            <dl className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 text-13">
              {group.rows.map((row) => (
                <div key={`${row.label} ${row.keys}`} className="contents">
                  <dt className="text-secondary">{row.label}</dt>
                  <dd>
                    <kbd className="inline-flex h-5 min-w-5 items-center justify-center whitespace-nowrap rounded border border-line px-1 font-sans text-11 text-muted">{row.keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
