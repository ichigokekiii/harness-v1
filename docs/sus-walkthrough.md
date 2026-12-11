# SUS session walkthrough

One participant, one sitting. This is the session in Test case 8 (Table 14), in the order `SUS/FINAL-SUS.md` Part C fixes: brief the participant, time the finding tasks, walk through one draft, then hand over the SUS form.

`e2e/sus-walkthrough.spec.ts` runs sections 3 and 4 with the keyboard alone. Names in **bold** are what the screen calls each control.

## 1. Accounts

| Who | Username | Opens on |
| --- | --- | --- |
| Participant | `faculty` | Chat |
| Facilitator | `admin` | Home |

The password is in [README.md](../README.md), under "Run locally".

You need two windows, one signed in as each. A browser holds one sign-in, so open the second in a private window or another browser.

## 2. Reset before each participant

From `harness-v2/`, start the app and leave it running (first-time setup is in the README):

```bash
pnpm exec next dev --port 3200
```

Then, in a second terminal:

```bash
curl -X POST http://127.0.0.1:3200/api/harness/reset
```

It answers `{"ok":true}`. The reset erases every board, saved form and task time, so export the last participant's CSV first (section 6).

The reset address exists only on the development server above. On a production build, stop the app, delete `.data/db.json` and start it again.

Then log out in both windows (click the name at the bottom of the sidebar, then **Log out**), or reload them. Windows that are already open do not notice a reset. An **Eval** page left open keeps the last participant's results, and the next one you record saves them all again under the new ID.

## 3. Timed tasks

First, brief the participant: taking part is voluntary, their responses are anonymized, and the rating evaluates the platform, not them.

If a window is still signed in, the address below opens straight on its page (Chat or Home), so skip the sign-in there.

Participant window: open `http://127.0.0.1:3200/login`, type `faculty` in **Username** and the password in **Password**, and click **Log in**.

Facilitator window:

1. Open the same address. Type `admin` in **Username**, the password in **Password**, and click **Log in**.
2. In the sidebar, click **Eval**.
3. In **Participant id, optional**, type the participant's ID, for example `P01`.

Run the five paper cards first, then the five Tabi cards. For each card:

1. Read the task on the card aloud.
2. Click **Start** as the participant begins.
3. Click **Success** when they have it. Click **Skip** if they give up, or **Timeout** if you stop them. Those two record no time.

| Pair | Paper card | Tabi card |
| --- | --- | --- |
| 1 | Find the lab rule from the paper packet. | Find the lab rule with Tabi. |
| 2 | List three ecosystem roles from the packet. | List three ecosystem roles with Tabi. |
| 3 | Check which attendance memo is current. | Check the current attendance memo with Tabi. |
| 4 | Draft a slide title from the packet. | Draft a slide title in Space. |
| 5 | Fill the leave date on the paper form. | Fill the leave date on the screen form. |

Pairs 1 to 3 are finding tasks, which is what Table 15 times. Pairs 4 and 5 are drafting and form filling, so keep them out of the time-to-correct-document median.

## 4. Drafting walkthrough

The participant does this in their own window, starting from Chat. It makes a four-slide exit ticket and downloads it. With a keyboard, press Tab to reach each control and Enter to use it; the last column says where that differs.

| Step | Click | What appears | Keyboard |
| --- | --- | --- | --- |
| 1 | **Space**, at the top of the sidebar | The Space page | |
| 2 | **Exit ticket**, under "Start from a template" | A board with four slides | |
| 3 | The second slide, "Check 1: recall", once | The slide is outlined, and the Inspector on the right shows its words | Tab to the first slide, **Exit ticket**, press the right arrow, then Space |
| 4 | The end of the last line in the Inspector's **Text** box. Type ` Give one example.` | The slide shows the new sentence | Tab to the box, press the down arrow until the cursor is on the last line, then End |
| 5 | **Save**, at the top | "Edits since last save" goes away | |
| 6 | **Present** | The slide fills the screen. The right arrow shows the next one. Esc leaves | |
| 7 | **PPTX**, at the top right | `Exit ticket (sample).pptx` downloads | |

The file says "Sample draft" on every slide. That is expected: this version drafts samples and reads no source file.

## 5. SUS form

Give the participant the form in [`SUS/FINAL-SUS.md`](../../SUS/FINAL-SUS.md), Part B, with the instructions in Part A, as they are. (`SUS/` is in the capstone repository, beside this app's folder.) Step away while they fill it in, and do not coach. Score it later with Part D.

## 6. After each participant

In the facilitator window, on **Eval**, click **Export CSV**. It downloads `export.csv`; rename it with the participant's ID. Then reset (section 2).

Eval holds one participant at a time. Recording a task stamps every row with the ID in the box, so a second participant without a reset overwrites the first one's ID.

## Manuscript check

Checked against the body of `docs/Group3 - Capstone 1 Chapter 1-3 REVISED 4.docx` in the capstone repository.

These match: Table 2 (the Usability row), Table 14 (Test case 8, usability), Table 15 (Test case 9, timed findability) and Table 19 (the schedule).

These do not:

| Where | It says | The body of the manuscript says |
| --- | --- | --- |
| List of Tables, Table 5 | Scrum roles | FDD roles |
| List of Tables, Table 6 | Sprint planning | Feature-set plan |
| List of Tables, Table 14 | Not listed | Test case 8, usability evaluation |
| List of Tables, Table 16 | Test case 10, timed document findability | Test case 10, conflict resolution |
| List of Tables, Table 17 | Test case 10, document supersede | Test case 11, document supersede |
| List of Tables, Table 18 | Sprint schedule (Weeks 1 to 10) | Test case 12, form fill and slides |
| List of Tables, Table 19 | Not listed | Feature-set schedule (Weeks 1 to 9) |
| `SUS/05-chapter-alignment.md` | Table 19 is the "Sprint 4 schedule" | Table 19 is the feature-set schedule |
| `SUS/` files | Cite `docs/revisions-3/` | The current text is revision 4 |
| Table 15, step 1 | The baseline is the participant's shared drive | The app's baseline cards say "paper" |

The captions of Tables 14 and 16 are not in the heading style the other captions use, so updating the list in Word may still leave them out.
