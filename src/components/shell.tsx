"use client";

import {
  Books,
  ChatCircle,
  ClipboardText,
  Files,
  Gear,
  Heartbeat,
  House,
  Keyboard,
  List,
  MagnifyingGlass,
  Moon,
  NotePencil,
  Pulse,
  Queue,
  SidebarSimple,
  SignOut,
  SquaresFour,
  Sun,
  Timer,
  UserPlus,
  Users,
} from "@phosphor-icons/react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { call } from "@/api/client";
import { HelpSheet } from "@/components/help-sheet";
import { Mark } from "@/components/mark";
import { flushPendingSaves } from "@/components/space/save-queue";
import { useToast } from "@/components/providers";
import { cn } from "@/lib/cn";
import type { Role } from "@/lib/domain";
import { Badge } from "@/components/ui/badge";
import { compactInputClass } from "@/components/ui/field";
import { focusMenuItem, menuKeys } from "@/components/ui/menu-keys";
import { RowMenu } from "@/components/ui/row-menu";
import { useModalDialog } from "@/components/ui/use-modal-dialog";
import { groupThreads } from "@/lib/chat-history";
import { navigation, type NavBadge } from "@/lib/rbac";
import { applySchoolColors, readSchoolColors, subscribeSchoolColors } from "@/lib/school-colors";
import type { SearchResults } from "@/server/search";

type Me = { userId: string; role: Role; name: string; username: string; institutionId: string | null; institutionName: string; dismissed: string[] };
type ChatSummary = { id: string; title: string; updatedAt: string; preview: string; pinned?: boolean; match?: string | null };
type ThreadList = { threads: ChatSummary[] };
type BoardList = { boards: { id: string; title: string }[] };

const icons: Record<string, React.ComponentType<{ size?: number; weight?: "regular" | "fill" }>> = {
  Chat: ChatCircle,
  Library: Books,
  Space: SquaresFour,
  Forms: ClipboardText,
  Eval: Timer,
  Queue: Queue,
  "OCR review": Queue,
  Documents: Files,
  People: Users,
  Tickets: ClipboardText,
  Home: House,
  Audit: Pulse,
  Overview: SquaresFour,
  Accounts: UserPlus,
  Institutions: Users,
  Health: Heartbeat,
};

const roleLabel: Record<Role, string> = {
  faculty: "Faculty",
  institution_admin: "Institution admin",
  super_admin: "Super admin",
};

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => call<Me>("/api/auth/me"),
  });
}

function useThreads(enabled: boolean) {
  return useQuery({
    queryKey: ["threads"],
    enabled,
    queryFn: () => call<ThreadList>("/api/harness/threads"),
  });
}

/** Nav badge counts for the institution admin, from the same rules as the Home tiles. */
function useCounts(enabled: boolean) {
  return useQuery({
    queryKey: ["counts"],
    enabled,
    refetchInterval: 30_000,
    queryFn: () => call<Partial<Record<NavBadge, number>>>("/api/harness/counts"),
  });
}

/** How long signing out waits for a pending save before it goes on without it, in milliseconds. */
const SIGN_OUT_FLUSH_MS = 3000;

const badgeWords: Record<NavBadge, string> = { queue: "waiting", people: "pending", tickets: "open", accounts: "without a school" };

function useBoards(enabled: boolean) {
  return useQuery({
    queryKey: ["boards"],
    enabled,
    queryFn: () => call<BoardList>("/api/harness/boards"),
  });
}

function inChatPath(pathname: string) {
  return pathname === "/chat" || pathname.startsWith("/chat/");
}

function inSpacePath(pathname: string) {
  return pathname === "/space" || pathname.startsWith("/space/");
}

function setCollapsed(next: boolean) {
  window.localStorage.setItem("harness-sidebar", next ? "collapsed" : "open");
  window.dispatchEvent(new Event("harness-sidebar"));
}

export function Shell({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const collapsed = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("harness-sidebar", onStoreChange);
      return () => window.removeEventListener("harness-sidebar", onStoreChange);
    },
    () => window.localStorage.getItem("harness-sidebar") === "collapsed",
    () => false,
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const meta = event.metaKey || event.ctrlKey;
      if (!meta) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        setPalette(true);
      }
      if (key === "b") {
        event.preventDefault();
        setCollapsed(!collapsed);
      }
      // Command-Shift-O is the new chat shortcut. Command-N stays as an alias (a browser may keep it for a new window).
      if ((key === "n" || (key === "o" && event.shiftKey)) && me.data?.role === "faculty") {
        event.preventDefault();
        router.push("/chat");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, me.data?.role, router]);

  const [contentOn, setContentOn] = useState(true);
  const fadeTimer = useRef<number | null>(null);
  function goMode(href: string) {
    if (href === "/space" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      router.push(href);
      return;
    }
    setContentOn(false);
    if (fadeTimer.current) window.clearTimeout(fadeTimer.current);
    fadeTimer.current = window.setTimeout(() => {
      router.push(href);
      requestAnimationFrame(() => setContentOn(true));
    }, 200);
  }

  // The drawer is the phone layout's. Left open on a wider window it would hold the page inert.
  useEffect(() => {
    if (!open) return;
    const wide = window.matchMedia("(min-width: 768px)");
    const shut = () => {
      if (wide.matches) setOpen(false);
    };
    wide.addEventListener("change", shut);
    return () => wide.removeEventListener("change", shut);
  }, [open]);

  useEffect(() => {
    if (pathname === "/space") setCollapsed(false);
    else if (pathname.startsWith("/space/")) setCollapsed(true);
  }, [pathname]);

  const schoolOn = useSyncExternalStore(subscribeSchoolColors, readSchoolColors, () => false);
  useEffect(() => {
    applySchoolColors(me.data?.institutionId ?? null, schoolOn);
  }, [me.data?.institutionId, schoolOn]);

  if (me.isLoading) {
    return <div className="min-h-dvh bg-root" role="status" aria-label="Loading Tabi" />;
  }
  if (me.isError || !me.data) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <p className="text-15">Your session ended.</p>
          <Link className="mt-3 inline-flex h-9 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-ink" href="/login">
            Sign in again
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-root text-ink">
      <a className="skip-link sr-only" href="#content">
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <aside
          className={cn(
            "sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-sidebar md:block",
            pathname === "/space" ? "transition-none" : "transition-[width] duration-200 ease-out",
            collapsed ? "w-[52px]" : "w-[260px]",
          )}
          data-mp-def="sidebar"
          data-mp-id="sidebar"
        >
          <SidebarBody me={me.data} collapsed={collapsed} onSearch={() => setPalette(true)} onMode={goMode} onHelp={() => setHelp(true)} onSignedOut={() => router.push("/login")} />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header data-mobile-header className="sticky top-0 z-20 grid h-12 grid-cols-[2.5rem_1fr_2.5rem] items-center gap-1 bg-root/90 px-2 backdrop-blur md:hidden">
            <button className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-soft" type="button" aria-label="Open menu" onClick={() => setOpen(true)}>
              <List size={20} />
            </button>
            <div className="flex justify-center">
              {me.data.role === "faculty" ? <ModeSwitch edge onMode={goMode} /> : <Mark href={navigation[me.data.role][0]?.href ?? "/"} />}
            </div>
            {me.data.role === "faculty" ? (
              <Link className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-soft" href="/chat" aria-label="New chat">
                <NotePencil size={20} />
              </Link>
            ) : <span aria-hidden="true" />}
          </header>
          <main id="content" className={cn("min-w-0 flex-1 transition-opacity duration-200 ease-out motion-reduce:transition-none", contentOn ? "opacity-100" : "opacity-0")}>
            {children}
          </main>
        </div>
      </div>
      {open ? (
        <NavDrawer onClose={() => setOpen(false)}>
          <SidebarBody
            me={me.data}
            collapsed={false}
            onMode={goMode}
            onSearch={() => {
              setOpen(false);
              setPalette(true);
            }}
            onClose={() => setOpen(false)}
            onHelp={() => setHelp(true)}
            onSignedOut={() => router.push("/login")}
          />
        </NavDrawer>
      ) : null}
      {palette ? <Palette role={me.data.role} onClose={() => setPalette(false)} /> : null}
      {help ? <HelpSheet role={me.data.role} onClose={() => setHelp(false)} /> : null}
    </div>
  );
}

/** The phone layout's menu: a native modal dialog on the left, mounted only while open. A link or the scrim closes it. */
function NavDrawer({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref, true);
  return (
    <dialog
      ref={ref}
      aria-label="Menu"
      className="m-0 h-dvh max-h-none w-[280px] max-w-none bg-sidebar p-0 text-ink shadow-popover backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        const target = event.target;
        if (target === event.currentTarget || (target instanceof Element && target.closest("a"))) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

function SidebarBody({
  me,
  collapsed,
  onSearch,
  onMode,
  onClose,
  onHelp,
  onSignedOut,
}: {
  me: Me;
  collapsed: boolean;
  onSearch: () => void;
  onMode: (href: string) => void;
  onClose?: () => void;
  onHelp: () => void;
  onSignedOut: () => void;
}) {
  const pathname = usePathname();
  const faculty = me.role === "faculty";
  const inSpace = inSpacePath(pathname);
  const threads = useThreads(faculty && !inSpace);
  const chatActions = useChatActions();
  const boards = useBoards(faculty && inSpace);
  const counts = useCounts(me.role === "institution_admin" || me.role === "super_admin");
  const items = navigation[me.role].filter((item) => !(faculty && (item.label === "Chat" || item.label === "Space")));
  const row = (active: boolean) =>
    cn(
      "group flex h-9 items-center gap-2.5 rounded-lg px-2 text-14 transition-colors duration-150",
      collapsed && "justify-center px-0",
      active ? "bg-soft text-ink" : "text-ink/85 hover:bg-soft/70 hover:text-ink",
    );

  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex shrink-0 px-2 py-2", collapsed ? "flex-col items-center gap-1" : "items-start justify-between")}>
        <div className={cn("min-w-0", collapsed && "flex justify-center")}>
          <Mark href={navigation[me.role][0]?.href ?? "/"} compact={collapsed} />
          {collapsed ? null : <p className="truncate px-1 text-12 text-muted">{me.institutionName}</p>}
        </div>
        <button
          className="inline-flex size-9 items-center justify-center rounded-lg text-secondary hover:bg-soft/70 hover:text-ink"
          type="button"
          aria-label={onClose ? "Close menu" : collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={onClose ? undefined : "Toggle sidebar  ⌘B"}
          onClick={() => (onClose ? onClose() : setCollapsed(!collapsed))}
        >
          <SidebarSimple size={20} />
        </button>
      </div>

      {faculty ? <ModeSwitch collapsed={collapsed} onMode={onMode} /> : null}

      <nav className="flex flex-col gap-px px-2" aria-label="Primary">
        {faculty ? (
          <Link className={row(false)} href="/chat" title="New chat" aria-current={pathname === "/chat" ? "page" : undefined}>
            <NotePencil size={18} />
            {collapsed ? <span className="sr-only">New chat</span> : <span className="flex-1">New chat</span>}
            {collapsed ? null : <Kbd>⌘⇧O</Kbd>}
          </Link>
        ) : null}
        <button className={cn(row(false), "w-full text-left")} type="button" onClick={onSearch} title="Search">
          <MagnifyingGlass size={18} />
          {collapsed ? <span className="sr-only">Search</span> : <span className="flex-1">Search</span>}
          {collapsed ? null : <Kbd>⌘K</Kbd>}
        </button>
        {faculty ? <div className="my-2 h-px" aria-hidden /> : null}
        {items.map((item) => {
          const Icon = icons[item.label] ?? SquaresFour;
          const deeper = items.some((other) => other.href.length > item.href.length && other.href.startsWith(`${item.href}/`) && pathname.startsWith(other.href));
          const active = !deeper && (pathname === item.href || pathname.startsWith(`${item.href}/`));
          const count = item.badge ? (counts.data?.[item.badge] ?? 0) : 0;
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} title={item.label} className={cn(row(active), "relative")}>
              <Icon size={18} weight={active ? "fill" : "regular"} />
              {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
              {count > 0 && item.badge ? (
                collapsed ? (
                  <>
                    <span aria-hidden className="absolute right-2 top-1.5 size-1.5 rounded-full bg-ink" />
                    <span className="sr-only">
                      , {count} {badgeWords[item.badge]}
                    </span>
                  </>
                ) : (
                  <Badge tone="count" className="ml-auto">
                    {count}
                    <span className="sr-only"> {badgeWords[item.badge]}</span>
                  </Badge>
                )
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="mt-5 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {faculty && !collapsed && !inSpace && threads.data?.threads.length ? (
          <RecentList
            label="Chats"
            activePath={pathname}
            now={threads.dataUpdatedAt}
            actions={chatActions}
            items={threads.data.threads.map((thread) => ({ id: thread.id, title: thread.title, href: `/chat/${thread.id}`, updatedAt: thread.updatedAt, pinned: thread.pinned }))}
          />
        ) : null}
        {faculty && !collapsed && inSpace && boards.data?.boards.length ? (
          <RecentList label="Boards" activePath={pathname} items={boards.data.boards.map((board) => ({ id: board.id, title: board.title, href: `/space/${board.id}` }))} />
        ) : null}
      </div>

      <AccountRow me={me} collapsed={collapsed} onHelp={onHelp} onSignedOut={onSignedOut} />
    </div>
  );
}

function ModeSwitch({ collapsed = false, edge = false, onMode }: { collapsed?: boolean; edge?: boolean; onMode: (href: string) => void }) {
  const pathname = usePathname();
  const inChat = inChatPath(pathname);
  const inSpace = inSpacePath(pathname);
  if (collapsed) {
    return (
      <div className="mb-1 flex flex-col items-center gap-0.5" role="navigation" aria-label="Chat or Space">
        <ModeIcon href="/chat" label="Chat" active={inChat} icon={ChatCircle} onMode={onMode} />
        <ModeIcon href="/space" label="Space" active={inSpace} icon={SquaresFour} onMode={onMode} />
      </div>
    );
  }
  return (
    <nav aria-label="Chat or Space" className={cn("grid grid-cols-2 rounded-full bg-soft p-0.5 dark:bg-black/45 dark:ring-1 dark:ring-white/12", edge ? "w-[168px]" : "mx-2 mb-2")}>
      <ModeLink href="/chat" label="Chat" active={inChat} icon={ChatCircle} onMode={onMode} />
      <ModeLink href="/space" label="Space" active={inSpace} icon={SquaresFour} onMode={onMode} />
    </nav>
  );
}

function leaveForMode(event: React.MouseEvent, href: string, active: boolean, onMode: (href: string) => void) {
  if (active || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  onMode(href);
}

function ModeLink({
  href,
  label,
  active,
  icon: Icon,
  onMode,
}: {
  href: string;
  label: string;
  active: boolean;
  icon: React.ComponentType<{ size?: number; weight?: "regular" | "fill" }>;
  onMode: (href: string) => void;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      onClick={(event) => leaveForMode(event, href, active, onMode)}
      className={cn(
        "flex h-8 items-center justify-center gap-1.5 rounded-full text-13 font-medium transition-colors duration-150",
        active ? "bg-panel text-ink shadow-[0_1px_2px_rgb(0_0_0/8%)] dark:bg-[#3f3d36] dark:shadow-[0_0_0_1px_rgb(255_255_255/14%)]" : "text-secondary hover:text-ink",
      )}
    >
      <Icon size={15} weight={active ? "fill" : "regular"} />
      {label}
    </Link>
  );
}

function ModeIcon({
  href,
  label,
  active,
  icon: Icon,
  onMode,
}: {
  href: string;
  label: string;
  active: boolean;
  icon: React.ComponentType<{ size?: number; weight?: "regular" | "fill" }>;
  onMode: (href: string) => void;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={label}
      onClick={(event) => leaveForMode(event, href, active, onMode)}
      className={cn("inline-flex size-9 items-center justify-center rounded-lg transition-colors duration-150", active ? "bg-soft text-ink" : "text-secondary hover:bg-soft/70 hover:text-ink")}
    >
      <Icon size={18} weight={active ? "fill" : "regular"} />
      <span className="sr-only">{label}</span>
    </Link>
  );
}

type RecentItem = { id: string; title: string; href: string; updatedAt?: string; pinned?: boolean };

/** What the ⋯ menu on a chat row does. Each one saves, says what happened in a toast, and refreshes the list. */
type ChatActions = {
  rename: (item: RecentItem, title: string) => void;
  pin: (item: RecentItem) => void;
  /** Resolves once the chat is gone from the list (or the delete failed). */
  remove: (item: RecentItem, open: boolean) => Promise<void>;
};

/** Chat row actions: rename, pin or unpin, and delete with a 5 second Undo. Plain functions, so an Undo outlives the row. */
function useChatActions(): ChatActions {
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();

  async function refresh(id: string) {
    await Promise.all([client.invalidateQueries({ queryKey: ["threads"] }), client.invalidateQueries({ queryKey: ["thread", id] })]);
  }
  async function change(item: RecentItem, body: { title?: string; pinned?: boolean }, done: string) {
    try {
      await call(`/api/harness/threads/${item.id}`, { method: "POST", body });
      toast.push(done);
      await refresh(item.id);
    } catch (error) {
      toast.push(error instanceof Error && error.message !== "Request failed." ? error.message : "Couldn't save that. Try again.");
    }
  }
  async function restore(item: RecentItem, open: boolean) {
    try {
      await call(`/api/harness/threads/${item.id}/restore`, { method: "POST", body: {} });
      toast.push(`Restored ${item.title}.`);
      await refresh(item.id);
      // Deleting the chat you were reading sent you to /chat, so Undo takes you back to it.
      if (open && window.location.pathname === "/chat") router.push(item.href);
    } catch {
      toast.push("Couldn't restore that chat.");
    }
  }

  return {
    rename: (item, title) => void change(item, { title }, "Renamed the chat."),
    pin: (item) => void change(item, { pinned: !item.pinned }, item.pinned ? `Unpinned ${item.title}.` : `Pinned ${item.title}.`),
    remove: async (item, open) => {
      try {
        await call(`/api/harness/threads/${item.id}`, { method: "DELETE" });
        if (open) router.push("/chat");
        toast.push(`Deleted ${item.title}.`, { label: "Undo", onClick: () => void restore(item, open) });
        await client.invalidateQueries({ queryKey: ["threads"] });
      } catch {
        toast.push("Couldn't delete that chat. Try again.");
      }
    },
  };
}

function RecentList({
  label,
  items,
  activePath,
  now,
  actions,
}: {
  label: string;
  items: RecentItem[];
  activePath: string;
  /** With `now` the list is grouped under date labels (a time from the query, never read while rendering). */
  now?: number;
  /** With `actions` each row gets a ⋯ menu. */
  actions?: ChatActions;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dated = items.map((item) => ({ ...item, updatedAt: item.updatedAt ?? "" }));
  const groups = now === undefined ? null : groupThreads(dated, now);
  const order = groups ? groups.flatMap((entry) => entry.threads) : items;

  /** Puts focus back on a row link once the list has re-rendered, so a keyboard user is not left on the page body. */
  function focusRow(href: string | undefined) {
    if (!href) return;
    window.setTimeout(() => {
      for (const link of box.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []) {
        if (link.getAttribute("href") === href) link.focus();
      }
    }, 0);
  }

  const list = (rows: RecentItem[]) => (
    <ul className="flex flex-col gap-px">
      {rows.map((item) => {
        const active = activePath === item.href;
        if (renaming === item.id && actions) {
          return (
            <li key={item.id}>
              <RenameRow
                title={item.title}
                onSave={(title, refocus) => {
                  setRenaming(null);
                  actions.rename(item, title);
                  if (refocus) focusRow(item.href);
                }}
                onCancel={(refocus) => {
                  setRenaming(null);
                  if (refocus) focusRow(item.href);
                }}
              />
            </li>
          );
        }
        return (
          <li key={item.id} className="group/row relative">
            <Link
              className={cn(
                "flex h-9 items-center truncate rounded-lg px-2 text-14 transition-colors duration-150",
                actions && "pr-8",
                active ? "bg-soft text-ink" : "text-ink/85 hover:bg-soft/70",
              )}
              href={item.href}
              aria-current={active ? "page" : undefined}
            >
              {item.title}
            </Link>
            {actions ? (
              <span className="absolute right-0.5 top-0.5 opacity-0 focus-within:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100">
                <RowMenu
                  label={`Actions for ${item.title}`}
                  items={[
                    { label: "Rename", onSelect: () => setRenaming(item.id) },
                    { label: item.pinned ? "Unpin" : "Pin", onSelect: () => actions.pin(item) },
                    {
                      label: "Delete",
                      tone: "danger",
                      onSelect: () => {
                        // Focus moves to the next chat (or the one before it), because this row is about to go.
                        const at = order.findIndex((other) => other.id === item.id);
                        const neighbour = order[at + 1] ?? order[at - 1];
                        void actions.remove(item, active).then(() => focusRow(neighbour?.href));
                      },
                    },
                  ]}
                />
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  if (groups) {
    return (
      <div ref={box}>
        {groups.map(({ group, threads }, index) => (
          <section key={group} aria-label={group} className={index > 0 ? "mt-3" : undefined}>
            <h2 className="px-2 pb-1 text-12 font-medium text-muted">{group}</h2>
            {list(threads)}
          </section>
        ))}
      </div>
    );
  }
  return (
    <div ref={box}>
      <h2 className="px-2 pb-1 text-12 font-medium text-muted">{label}</h2>
      {list(items)}
    </div>
  );
}

/** The row turns into a text box. Enter or leaving the box saves, Esc leaves the name as it was. */
function RenameRow({ title, onSave, onCancel }: { title: string; onSave: (title: string, refocus: boolean) => void; onCancel: (refocus: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const [value, setValue] = useState(title);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  /** `refocus` is true for Enter and Esc. Leaving the box by clicking elsewhere keeps focus where the click went. */
  function finish(save: boolean, refocus: boolean) {
    if (finished.current) return;
    finished.current = true;
    const next = value.trim();
    if (save && next && next !== title) onSave(next, refocus);
    else onCancel(refocus);
  }

  return (
    <input
      ref={input}
      className={cn(compactInputClass, "h-9")}
      aria-label="Chat name"
      maxLength={80}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true, false)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(true, true);
        }
        if (event.key === "Escape") {
          event.preventDefault();
          finish(false, true);
        }
      }}
    />
  );
}

function AccountRow({ me, collapsed, onHelp, onSignedOut }: { me: Me; collapsed: boolean; onHelp: () => void; onSignedOut: () => void }) {
  const { resolvedTheme, setTheme } = useTheme();
  const ready = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const dark = ready && resolvedTheme === "dark";
  const [menu, setMenu] = useState(false);
  const [themeSpin, setThemeSpin] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const account = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const initials = me.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2);

  useEffect(() => {
    if (!menu) return;
    focusMenuItem(list.current, "first");
    function onDown(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setMenu(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Only the menu closes: in the phone drawer, an Esc left alone would close the drawer too.
      event.preventDefault();
      if (ref.current?.contains(document.activeElement)) account.current?.focus();
      setMenu(false);
    }
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  async function signOut() {
    // An edit from the last second is still waiting for its autosave. Send it while the session still works.
    // A save that never answers must not keep someone signed in: give it a few seconds, then go on.
    let timer: number | undefined;
    const gaveUp = new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, SIGN_OUT_FLUSH_MS);
    });
    await Promise.race([flushPendingSaves(), gaveUp]);
    window.clearTimeout(timer);
    await call("/api/auth/logout", { method: "POST", body: {} });
    // The board and the clipboard live in memory beyond this page: the next person must not find them.
    const { resetSpaceSession } = await import("@/components/space-session");
    resetSpaceSession();
    // The cache is cleared on the next sign-in (login-screen.tsx), once no shell query is mounted to refetch into a 401.
    onSignedOut();
  }

  const themeLabel = dark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <div ref={ref} className={cn("relative shrink-0 border-t border-line p-2", collapsed ? "flex flex-col items-center gap-1" : "flex items-center gap-1")}>
      {menu ? (
        <div
          ref={list}
          className="absolute bottom-[calc(100%+4px)] left-2 z-30 w-[236px] rounded-xl bg-elevated p-1.5 shadow-popover"
          role="menu"
          onKeyDown={(event) =>
            menuKeys(event, () => {
              account.current?.focus();
              setMenu(false);
            })
          }
        >
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="truncate text-14 font-medium">{me.name}</p>
            <p className="truncate text-12 text-muted">{me.username}</p>
          </div>
          <div className="my-1 h-px bg-line" />
          <Link className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-14 hover:bg-soft" href="/settings" role="menuitem" tabIndex={-1} onClick={() => setMenu(false)}>
            <Gear size={18} />
            Settings
          </Link>
          <button
            className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-14 hover:bg-soft"
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              // This item is about to go, so the sheet must find focus on the button to give it back to.
              account.current?.focus();
              setMenu(false);
              onHelp();
            }}
          >
            <Keyboard size={18} />
            Keyboard shortcuts
          </button>
          <button className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-14 hover:bg-soft" type="button" role="menuitem" tabIndex={-1} onClick={() => void signOut()}>
            <SignOut size={18} />
            Log out
          </button>
        </div>
      ) : null}
      <button
        ref={account}
        className={cn("flex min-w-0 items-center gap-2.5 rounded-lg text-left hover:bg-soft/70", collapsed ? "size-9 justify-center" : "h-11 flex-1 px-1.5")}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu}
        aria-label={collapsed ? `${initials}, account for ${me.name}` : undefined}
        onClick={() => setMenu((value) => !value)}
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-11 font-semibold text-primary-ink">{initials}</span>
        {collapsed ? null : (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-14 leading-5">{me.name}</span>
            <span className="block truncate text-12 leading-4 text-muted">{roleLabel[me.role]}</span>
          </span>
        )}
      </button>
      <button
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-soft/70 hover:text-ink"
        type="button"
        aria-label={themeLabel}
        title={themeLabel}
        onClick={() => {
          setThemeSpin(true);
          setTheme(dark ? "light" : "dark");
        }}
      >
        <span key={dark ? "sun" : "moon"} className={themeSpin ? "theme-icon inline-flex" : "inline-flex"}>
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </span>
      </button>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="font-sans text-12 text-muted opacity-0 transition-opacity group-hover:opacity-100">{children}</kbd>;
}

const searchLabels: Record<Role, string> = {
  faculty: "Search pages, chats and documents",
  institution_admin: "Search documents, people and tickets",
  super_admin: "Search pages, documents and people",
};

type PaletteItem = { key: string; href: string; label: string; group: "Pages" | "Chats" | "Documents" | "People" | "Tickets"; match: string | null };

function Palette({ role, onClose }: { role: Role; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const router = useRouter();
  const faculty = role === "faculty";
  const threads = useThreads(faculty);
  // Chats are searched on the server by what was said in them. The box waits a moment after typing so one word is one request.
  const [searched, setSearched] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearched(query.trim()), 150);
    return () => window.clearTimeout(timer);
  }, [query]);
  const found = useQuery({
    queryKey: ["threads", "search", searched],
    enabled: faculty && searched !== "",
    placeholderData: keepPreviousData,
    queryFn: () => call<ThreadList>(`/api/harness/threads?q=${encodeURIComponent(searched)}`),
  });
  // Documents, people and tickets: the server returns only what this person may open.
  const results = useQuery({
    queryKey: ["search", searched],
    enabled: searched !== "",
    placeholderData: keepPreviousData,
    queryFn: () => call<SearchResults>(`/api/harness/search?q=${encodeURIComponent(searched)}`),
  });
  const searching = query.trim() !== "" && (query.trim() !== searched || results.isFetching || found.isFetching);
  const items = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const pages: PaletteItem[] = [...navigation[role], { href: "/settings", label: "Settings" }]
      .filter((item) => item.label.toLowerCase().includes(needle))
      .map((item) => ({ key: item.href, href: item.href, label: item.label, group: "Pages", match: null }));
    const everyChat = threads.data?.threads ?? [];
    // Until the search answers, titles still filter at once.
    const chats: PaletteItem[] = (needle ? (found.data?.threads ?? everyChat.filter((thread) => thread.title.toLowerCase().includes(needle))) : everyChat).map((thread) => ({
      key: thread.id,
      href: `/chat/${thread.id}`,
      label: thread.title,
      group: "Chats",
      match: thread.match ?? null,
    }));
    // An empty box shows no records, whatever the last search left behind.
    const records = needle ? results.data : undefined;
    const rows = (group: PaletteItem["group"], hits: SearchResults[keyof SearchResults] = []): PaletteItem[] =>
      hits.map((hit) => ({ key: `${group}:${hit.id}`, href: hit.href, label: hit.label, group, match: hit.detail }));
    return [...pages, ...chats, ...rows("Documents", records?.documents), ...rows("People", records?.people), ...rows("Tickets", records?.tickets)];
  }, [query, role, threads.data?.threads, found.data?.threads, results.data]);
  const selected = Math.min(cursor, Math.max(items.length - 1, 0));
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const groups = [...new Set(items.map((item) => item.group))];
  useModalDialog(ref, true);

  function move(to: number) {
    const next = Math.max(0, Math.min(to, items.length - 1));
    setCursor(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  }

  return (
    <dialog
      ref={ref}
      aria-label="Command palette"
      className="mx-auto mb-auto mt-[14vh] max-h-none w-[min(560px,calc(100vw-32px))] max-w-none overflow-hidden rounded-2xl bg-elevated p-0 text-ink shadow-popover backdrop:bg-black/25 dark:backdrop:bg-black/50"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex items-center gap-2.5 px-4">
        <MagnifyingGlass size={18} className="text-muted" />
        <input
          className="h-[52px] w-full bg-transparent text-15 focus-visible:-outline-offset-2"
          placeholder={searchLabels[role]}
          aria-label={searchLabels[role]}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-activedescendant={items.length > 0 ? optionId(selected) : undefined}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              move(selected + 1);
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              move(selected - 1);
            }
            if (event.key === "Enter" && items[selected]) {
              event.preventDefault();
              router.push(items[selected].href);
              onClose();
            }
          }}
        />
      </div>
      {/* Focus stays in the box; the options are reached with the arrows. */}
      <div id={listId} role="listbox" aria-label="Search results" tabIndex={-1} hidden={items.length === 0} className="max-h-[360px] overflow-auto border-t border-line p-1.5">
        {groups.map((group) => (
          <div key={group} role="group" aria-label={group}>
            <p role="presentation" className="px-2.5 pb-1 pt-2 text-12 font-medium text-muted">
              {group}
            </p>
            {items.map((item, index) =>
              item.group === group ? (
                <Link
                  key={item.key}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === selected}
                  tabIndex={-1}
                  className={cn("flex min-h-9 flex-col justify-center rounded-lg px-2.5 py-1 text-14", index === selected ? "bg-soft" : "hover:bg-soft/70")}
                  href={item.href}
                  onMouseEnter={() => setCursor(index)}
                  onClick={onClose}
                >
                  <span className="truncate">{item.label}</span>
                  {item.match ? <span className="truncate text-12 text-muted">{item.match}</span> : null}
                </Link>
              ) : null,
            )}
          </div>
        ))}
      </div>
      {items.length === 0 ? (
        <div className="border-t border-line p-1.5">
          <p role="status" className="px-2.5 py-6 text-center text-14 text-muted">
            {searching ? "Searching…" : results.isError ? "Search could not load. Try again." : "Nothing matches that."}
          </p>
        </div>
      ) : null}
    </dialog>
  );
}

export function Panel({
  title,
  action,
  description,
  crumbs,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  /** One line under the title, e.g. what this page is for. */
  description?: React.ReactNode;
  /** Trail back to a parent page, e.g. [{ label: "OCR review", href: "/admin/queue" }]. */
  crumbs?: { label: string; href: string }[];
  children: React.ReactNode;
}) {
  return (
    <section className="mx-auto w-full max-w-[1080px] px-5 pb-12 pt-8 md:px-10 md:pt-12">
      {crumbs?.length ? (
        <nav aria-label="Breadcrumb" className="mb-2 text-13 text-muted">
          {crumbs.map((crumb) => (
            <span key={crumb.href}>
              <Link className="hover:text-ink hover:underline" href={crumb.href}>
                {crumb.label}
              </Link>
              <span aria-hidden> / </span>
            </span>
          ))}
        </nav>
      ) : null}
      <div className={cn("flex flex-wrap items-center justify-between gap-3", description ? "mb-2" : "mb-7")}>
        <h1 className="text-xl font-semibold tracking-[-0.02em] sm:text-2xl">{title}</h1>
        {action}
      </div>
      {description ? <p className="mb-7 text-14 text-secondary">{description}</p> : null}
      {children}
    </section>
  );
}

export function StateMessage({ title, body, onRetry }: { title: string; body: string; onRetry?: () => void }) {
  return (
    <div className="rounded-panel border border-dashed border-line px-6 py-12 text-center">
      <h2 className="text-15 font-medium">{title}</h2>
      <p className="mx-auto mt-1 max-w-sm text-14 text-secondary">{body}</p>
      {onRetry ? (
        <button className="mt-4 h-9 rounded-full bg-primary px-4 text-14 font-medium text-primary-ink hover:bg-primary-hover" type="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}
