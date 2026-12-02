# Decisions

## Canvas

The board is DOM, not tldraw and not react-konva. tldraw shows a watermark without a license key. Konva draws text into a bitmap, so the lesson text would not be selectable or available to a screen reader. Frames, inspector fields, and keyboard delete stay normal HTML. Draw strokes are stored as points. A later license can replace the stage without changing `Board` or `Shape`.

## Sign-in

Auth.js was not used. Its Google provider refuses to boot when `AUTH_GOOGLE_ID` is empty, and the demo has to sign in with no keys. The session is an HMAC cookie in `src/lib/session.ts`. Username and password always hit the sample accounts. `GET /api/auth/google` redirects to the local account chooser when keys are missing, and to the real OAuth callback when they are present. Unknown Google emails become faculty unless `AUTH_GOOGLE_ROLES` names them.

## Data

One handler module, `src/server/handlers.ts`, is the mock API. The browser calls `/api/harness/*`. FastAPI is used only for `/auth/login` and `/chat`, and only when `NEXT_PUBLIC_HARNESS_API=fastapi` and a token exists. If that call fails, chat stays on the sample threads.

## Theme

Light is the default. Dark is a class on `html`.

The palette is Cursor's, read from cursor.com on 2026-11-09. Light uses `#f7f7f4` canvas, `#f2f1ed` chrome, and `#26251e` ink. Dark uses `#1b1913` canvas, `#14120b` chrome, and `#edecec` ink. Primary buttons are ink, not navy. Citation yellow is the only accent, and it marks sources only. The text selection is not yellow, so yellow always means a source.

Color roles (2026-11-29, v2 Phase 0, capstone `docs/ui-redesign-plan.md` D4). Ink is for buttons, selected states and the focus ring. Yellow is for citations only. The school color (`data-school`, opt-in in Settings) is for identity. The `--chart-*` palette is used only inside charts. The gold `--accent` added on 2026-11-28 is gone, along with the unused `--gold` and `--navy`.

The chart palette is Paul Tol Muted, which is color-blind safe. Colors are chosen by meaning, not by order: `chart-7` rose means needs a person or bad, `chart-6` sand means quick check, `chart-3` teal means good, and `chart-1` indigo is a plain count. Teal is darkened one step to `#41a392` so that a teal line with no label still passes 3:1. Sand and cyan stay light because they only fill segments that also carry a number and a legend.

Sizes come from tokens: `text-9` to `text-22` match the pixel sizes the app already used, and `text-xs` to `text-2xl` are the scale. ESLint bans arbitrary `text-[Npx]`. `scripts/codemod-text-sizes.mjs` did the switch with no visual change.

v2 upgrades this look and does not replace it. `e2e/visual-lock.spec.ts` screenshots the sidebar and header for each role, plus the Space board. A change to those fails the test until a commit names it and updates the baseline.

The chat layout is ChatGPT's, read from chatgpt.com the same day. That means a 260px sidebar that holds the chat history, a centered heading on an empty chat, and a pill composer with a 26px radius. User turns are right-aligned bubbles and assistant turns have no box. The model name sits in the composer as muted text with a chevron, the way Cursor shows it.

`node scripts/loop-shots.mjs` captures every role at 1440 and 390 in both themes into `docs/screens/loop/`, which git ignores. `node scripts/contrast.mjs` reads the tokens from `globals.css`, so it cannot drift from the real palette.

## Composition

The running UI uses the Cursor reading column and docked composer for Chat, and the Figma-style agent, canvas, tool dock, and inspector for Space. Admin screens are tables. The four static studies in `bakeoff/` are the composition check. The product was not held for a second pick because this run was told to finish every role.

## Page viewer

Citations open an HTML page with a yellow passage. `react-pdf` was left out so the worker and a sample PDF would not become a second document system. The passage and the page number are the thing a teacher checks.

## Admin data (Phase 1, 2026-11-30)

Usage is not a separate store. A question writes an `ask` audit row with `meta.kind = "question"` (topic, answered, cited documents, and later a rating), and opening a citation writes a `source_opened` row. The admin Home, Most asked and Most opened are computed from these rows in `src/server/admin-home.ts`, so the same code reads real usage when FastAPI writes the log.

Retire removes a document from search and keeps it listed for the audit trail (TC11). Only Delete permanently removes it, with its queue pages and the chat answers that cited it (PR 3).

Every queue decision stores a snapshot of the page and its document on the item (`before`), and Undo restores both. Bulk approve and the review screen share one `decide()`.

## Super admin data (Phase 2, 2026-12-02)

- **Health is a log of checks** (`db.healthChecks`, `src/server/health.ts`). "Now" is the latest check per service, so the pill and the 24 hour strip cannot disagree. A live backend will write the same log with `source: "live"`.
- **Sign-ups can have no school.** `Account.institutionId` is `string | null`. A sign-up joins the school whose `emailDomain` matches its email; otherwise it waits for the super admin on Accounts (D8). The super admin's own school is `null`.
- **One `decideSignup`** (`src/server/signups.ts`) serves the school admin's People and the super admin's Accounts. The second decision on the same sign-up gets 409.
- **Overview totals are sums of school rows** (`src/server/super-overview.ts`), so a tile cannot disagree with the table. School flags live in `src/lib/school-status.ts`.
- **The school detail is the school admin's Home, read only** (`Bento` with `HomeLinks`, no actions).
- **Every school-scoped route checks the school once** in `handle()` (`schoolOf`); a missing school is a 401, never another school's data.
- **The Health demo toggle** is behind `?demo=1` (UI only; the PUT route is unchanged).
