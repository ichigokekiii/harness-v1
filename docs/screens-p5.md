# Phase 5 screens, before and after

Run on 11 Dec 2026. Before: the app at `8918f03`. After: the app at `0ba27df`.

Both sets are git-ignored. To remake the after set, start the app on port 3200 on the mock API, then:

```bash
PORT=3200 pnpm exec tsx scripts/loop-shots.mts --out docs/screens/loop/after-p5
node scripts/diff-shots.mjs docs/screens/loop/before-p5 docs/screens/loop/after-p5
```

## Result

156 shots before, 164 after. 118 changed, 38 the same, 8 new, none removed.

`diff-shots` exits 1 only because of the 8 new shots: they show states that did not exist when the before set was taken.

## What changed and which task did it

| Code | What you see | Task, commit | Shots |
| --- | --- | --- | --- |
| A | Text fields and selects have a darker edge, and the focused one a solid ring (the empty Chat box and the search palette show it on opening) | Task 7, `96a3947`, `d263606` | 96 |
| B | A "Getting started" strip on the Chat home pushes the rest down. It also shows behind the palette and the phone menu | Task 13, `0ba27df` | 10 |
| C | Below 768 px a Space board says "Use a larger screen to edit." and the board moves down a line | Task 9, `99b0949` | 4 |
| D | "Runs on your school's server" under the sign-in card | Task 11, `869ac59` | 4 |
| E | The palette says "Search pages, chats and documents", and its first group is "Pages" | Task 12, `95bef7c` | 4 |
| F | On a phone, the page behind the Reject dialog rests a few pixels differently, from the new scroll padding under the header | Task 8, `6a7013c` | 2 |
| date | Dates, ages and charts moved three days on. The sample data counts back from the day it is made | No task | 30 (18 of them changed for this reason alone) |

Capture noise: in the `space-board.shortcuts-and-menu` pairs the canvas menu can land 1 px lower, with the same items. It differed between two captures of the same code.

Looked at side by side: at least one pair for each code, and dark pairs of the sign-in, Chat and Audit pages. The other shots are assigned by page, from where their pixels differ.

## New shots

| Shots | State | Added by |
| --- | --- | --- |
| `chat.first-run-tips`, light and dark, 1440 and 375 | The Getting started strip | Task 13 |
| `admin-home.palette-results`, light and dark, 1440 | Search results for documents, people and tickets | Task 12 |
| `space-board.help`, light and dark, 1440 | The Keyboard shortcuts sheet from the account menu | Task 5 |

The last two open from the sidebar, which a phone does not have, so they are shot at 1440 only.

## Capture fix

`loop-shots.mts` now waits for pictures before each shot. Without that, one run caught the leave form's scan still blank.

## diff-shots output

The codes in brackets are added; the rest is as printed.

```
changed admin-audit-dark-1440.png 0.0264  [A, date]
changed admin-audit-dark-375.png 0.0129  [A, date]
changed admin-audit-light-1440.png 0.0282  [A, date]
changed admin-audit-light-375.png 0.0133  [A, date]
changed admin-documents-dark-1440.png 0.0005  [A]
changed admin-documents-dark-375.png 0.0024  [A]
changed admin-documents-light-1440.png 0.0006  [A]
changed admin-documents-light-375.png 0.0024  [A]
changed admin-documents.confirm-delete-dark-1440.png 0.0005  [A]
same admin-documents.confirm-delete-dark-375.png
changed admin-documents.confirm-delete-light-1440.png 0.0005  [A]
same admin-documents.confirm-delete-light-375.png
changed admin-home-dark-1440.png 0.0008  [date]
changed admin-home-dark-375.png 0.0018  [date]
changed admin-home-light-1440.png 0.0008  [date]
changed admin-home-light-375.png 0.0019  [date]
same admin-home.error-dark-1440.png
same admin-home.error-dark-375.png
same admin-home.error-light-1440.png
same admin-home.error-light-375.png
missing admin-home.palette-results-dark-1440.png in docs/screens/loop/before-p5
missing admin-home.palette-results-light-1440.png in docs/screens/loop/before-p5
changed admin-people-dark-1440.png 0.0005  [A]
changed admin-people-dark-375.png 0.0024  [A]
changed admin-people-light-1440.png 0.0006  [A]
changed admin-people-light-375.png 0.0024  [A]
changed admin-queue-dark-1440.png 0.0005  [A]
changed admin-queue-dark-375.png 0.0024  [A]
changed admin-queue-item-dark-1440.png 0.0032  [A]
same admin-queue-item-dark-375.png
changed admin-queue-item-light-1440.png 0.0033  [A]
same admin-queue-item-light-375.png
changed admin-queue-item.reject-dark-1440.png 0.0028  [A]
changed admin-queue-item.reject-dark-375.png 0.0112  [A, F]
changed admin-queue-item.reject-light-1440.png 0.0029  [A]
changed admin-queue-item.reject-light-375.png 0.0115  [A, F]
changed admin-queue-item.review-shortcuts-dark-1440.png 0.0030  [A]
same admin-queue-item.review-shortcuts-dark-375.png
changed admin-queue-item.review-shortcuts-light-1440.png 0.0031  [A]
same admin-queue-item.review-shortcuts-light-375.png
changed admin-queue-light-1440.png 0.0006  [A]
changed admin-queue-light-375.png 0.0024  [A]
changed admin-queue-memo-dark-1440.png 0.0032  [A]
same admin-queue-memo-dark-375.png
changed admin-queue-memo-light-1440.png 0.0033  [A]
same admin-queue-memo-light-375.png
changed admin-settings-dark-1440.png 0.0016  [A]
changed admin-settings-dark-375.png 0.0043  [A]
changed admin-settings-light-1440.png 0.0016  [A]
changed admin-settings-light-375.png 0.0045  [A]
changed admin-tickets-dark-1440.png 0.0005  [A]
changed admin-tickets-dark-375.png 0.0024  [A]
changed admin-tickets-light-1440.png 0.0006  [A]
changed admin-tickets-light-375.png 0.0024  [A]
changed chat-dark-1440.png 0.0296  [A, B]
changed chat-dark-375.png 0.1029  [A, B]
changed chat-light-1440.png 0.0317  [A, B]
changed chat-light-375.png 0.1080  [A, B]
same chat-thread-dark-1440.png
same chat-thread-dark-375.png
same chat-thread-light-1440.png
same chat-thread-light-375.png
same chat-thread.source-preview-dark-1440.png
same chat-thread.source-preview-dark-375.png
same chat-thread.source-preview-light-1440.png
same chat-thread.source-preview-light-375.png
same chat-thread.source-rail-dark-1440.png
same chat-thread.source-rail-dark-375.png
same chat-thread.source-rail-light-1440.png
same chat-thread.source-rail-light-375.png
missing chat.first-run-tips-dark-1440.png in docs/screens/loop/before-p5
missing chat.first-run-tips-dark-375.png in docs/screens/loop/before-p5
missing chat.first-run-tips-light-1440.png in docs/screens/loop/before-p5
missing chat.first-run-tips-light-375.png in docs/screens/loop/before-p5
changed chat.nav-drawer-dark-375.png 0.0057  [A, B]
changed chat.nav-drawer-light-375.png 0.0060  [A, B]
changed chat.palette-dark-1440.png 0.0107  [A, B, E]
changed chat.palette-dark-375.png 0.0480  [A, B, E]
changed chat.palette-light-1440.png 0.0123  [A, B, E]
changed chat.palette-light-375.png 0.0527  [A, B, E]
changed eval-dark-1440.png 0.0006  [A]
changed eval-dark-375.png 0.0024  [A]
changed eval-light-1440.png 0.0007  [A]
changed eval-light-375.png 0.0024  [A]
same forms-dark-1440.png
same forms-dark-375.png
changed forms-detail-dark-1440.png 0.0049  [A]
changed forms-detail-dark-375.png 0.0059  [A]
changed forms-detail-light-1440.png 0.0050  [A]
changed forms-detail-light-375.png 0.0061  [A]
same forms-light-1440.png
same forms-light-375.png
changed library-dark-1440.png 0.0010  [A]
changed library-dark-375.png 0.0046  [A]
same library-doc-dark-1440.png
same library-doc-dark-375.png
same library-doc-light-1440.png
same library-doc-light-375.png
changed library-light-1440.png 0.0010  [A]
changed library-light-375.png 0.0048  [A]
changed library.library-personal-dark-1440.png 0.0010  [A]
changed library.library-personal-dark-375.png 0.0046  [A]
changed library.library-personal-light-1440.png 0.0010  [A]
changed library.library-personal-light-375.png 0.0048  [A]
changed login-dark-1440.png 0.0016  [A, D]
changed login-dark-375.png 0.0060  [A, D]
changed login-light-1440.png 0.0016  [A, D]
changed login-light-375.png 0.0061  [A, D]
changed register-dark-1440.png 0.0027  [A]
changed register-dark-375.png 0.0096  [A]
changed register-light-1440.png 0.0027  [A]
changed register-light-375.png 0.0099  [A]
changed settings-dark-1440.png 0.0016  [A]
changed settings-dark-375.png 0.0043  [A]
changed settings-light-1440.png 0.0016  [A]
changed settings-light-375.png 0.0045  [A]
changed space-board-dark-1440.png 0.0005  [A]
changed space-board-dark-375.png 0.2273  [C]
changed space-board-light-1440.png 0.0005  [A]
changed space-board-light-375.png 0.1706  [C]
missing space-board.help-dark-1440.png in docs/screens/loop/before-p5
missing space-board.help-light-1440.png in docs/screens/loop/before-p5
changed space-board.open-slide-dark-1440.png 0.0005  [A]
changed space-board.open-slide-dark-375.png 0.0917  [C]
changed space-board.open-slide-light-1440.png 0.0005  [A]
changed space-board.open-slide-light-375.png 0.1107  [C]
same space-board.present-dark-1440.png
same space-board.present-dark-375.png
same space-board.present-light-1440.png
same space-board.present-light-375.png
changed space-board.shortcuts-and-menu-dark-1440.png 0.0031  [A]
changed space-board.shortcuts-and-menu-light-1440.png 0.0032  [A]
changed space-dark-1440.png 0.0002  [date]
same space-dark-375.png
changed space-light-1440.png 0.0003  [date]
same space-light-375.png
changed super-accounts-dark-1440.png 0.0005  [A]
changed super-accounts-dark-375.png 0.0024  [A]
changed super-accounts-light-1440.png 0.0006  [A]
changed super-accounts-light-375.png 0.0024  [A]
changed super-audit-dark-1440.png 0.0291  [A, date]
changed super-audit-dark-375.png 0.0146  [A, date]
changed super-audit-light-1440.png 0.0309  [A, date]
changed super-audit-light-375.png 0.0153  [A, date]
changed super-health-dark-1440.png 0.0011  [date]
changed super-health-dark-375.png 0.0032  [date]
changed super-health-light-1440.png 0.0012  [date]
changed super-health-light-375.png 0.0033  [date]
changed super-institution-dark-1440.png 0.0006  [date]
changed super-institution-dark-375.png 0.0018  [date]
changed super-institution-light-1440.png 0.0006  [date]
changed super-institution-light-375.png 0.0019  [date]
changed super-institutions-dark-1440.png 0.0070  [A, date]
changed super-institutions-dark-375.png 0.0048  [A, date]
changed super-institutions-light-1440.png 0.0073  [A, date]
changed super-institutions-light-375.png 0.0051  [A, date]
changed super-overview-dark-1440.png 0.0063  [date]
changed super-overview-dark-375.png 0.0017  [date]
changed super-overview-light-1440.png 0.0066  [date]
changed super-overview-light-375.png 0.0018  [date]
changed super-settings-dark-1440.png 0.0016  [A]
changed super-settings-dark-375.png 0.0043  [A]
changed super-settings-light-1440.png 0.0016  [A]
changed super-settings-light-375.png 0.0045  [A]
```
