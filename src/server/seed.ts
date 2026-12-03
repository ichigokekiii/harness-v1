import type { AuditEvent, DB, EvalAttempt, EvalTask, Shape } from "@/lib/domain";
import { sampleAdminAudit, samplePeople, sampleQueue, sampleTickets } from "@/server/sample-admin";
import { frameCount, draftedLabel, REVIEW_NOTE } from "@/lib/space-log";
import { CANNED_THREAD_IDS } from "@/server/canned";
import { sampleChecks } from "@/server/health";
import { northSchool, northUsage } from "@/server/sample-north";
import { sampleUsage } from "@/server/sample-usage";

const now = "2026-03-02T09:00:00.000Z";

function frame(partial: Partial<Shape> & Pick<Shape, "id" | "text" | "x" | "y">): Shape {
  return {
    kind: "frame",
    w: 640,
    h: 360,
    fill: "#ffffff",
    color: "#1a1a18",
    fontSize: 28,
    fontWeight: 600,
    align: "left",
    opacity: 1,
    radius: 12,
    stroke: "#e6e4de",
    slide: true,
    ...partial,
  };
}

const tasks: EvalTask[] = [
  ["Find the lab rule from the paper packet.", "Find the lab rule with Tabi."],
  ["List three ecosystem roles from the packet.", "List three ecosystem roles with Tabi."],
  ["Check which attendance memo is current.", "Check the current attendance memo with Tabi."],
  ["Draft a slide title from the packet.", "Draft a slide title in Space."],
  ["Fill the leave date on the paper form.", "Fill the leave date on the screen form."],
].flatMap(([baseline, harness], index): EvalTask[] => {
  const pair = index + 1;
  return [
    {
      id: `task-${pair}-baseline`,
      pair,
      arm: "baseline",
      title: `Pair ${pair}, paper`,
      prompt: baseline,
    },
    {
      id: `task-${pair}-harness`,
      pair,
      arm: "harness",
      title: `Pair ${pair}, Tabi`,
      prompt: harness,
    },
  ];
});

// Every study task starts unscored. Scores come only from a real session.
const attempts: EvalAttempt[] = tasks.map((task) => ({
  taskId: task.id,
  outcome: "pending",
  score: null,
  ms: null,
  notes: "",
  participantId: "",
}));

/** Bump when the seed changes so a stale local store resets on load. */
export const SEED_VERSION = 10;

/** `at` is the moment the sample store is made; admin queue ages and usage weeks count back from it. */
export function createSeed(at: Date = new Date()): DB {
  const clock = at.getTime();
  const north = northSchool(clock);
  const queue = [...sampleQueue(clock), ...north.queue];
  const people = [...samplePeople(clock), ...north.users];
  const tickets = [...sampleTickets(clock), ...north.tickets];
  const fixed: AuditEvent[] = [
    { id: "audit-1", at: now, actor: "Demo Teacher", action: "ask", detail: "Asked about Grade 7 ecosystems.", institutionId: "inst-sample" },
    { id: "audit-2", at: now, actor: "Demo Registrar", action: "upload", detail: "Uploaded Grade 7 worksheet scan (sample).", institutionId: "inst-sample" },
  ];
  const audit = [...sampleUsage(clock), ...sampleUsage(clock, northUsage), ...sampleAdminAudit(queue, people, tickets).map((row, index) => ({ id: `audit-a-${index}`, ...row })), ...fixed].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );
  const db: DB = {
    seedVersion: SEED_VERSION,
    users: [
      {
        id: "user-faculty",
        username: "faculty",
        password: "123456",
        name: "Demo Teacher",
        email: "teacher@sampleacademy.test",
        role: "faculty",
        department: "Science",
        institutionId: "inst-sample",
        status: "active",
      },
      {
        id: "user-admin",
        username: "admin",
        password: "123456",
        name: "Demo Registrar",
        email: "registrar@sampleacademy.test",
        role: "institution_admin",
        department: "Records",
        institutionId: "inst-sample",
        status: "active",
      },
      {
        id: "user-super",
        username: "superadmin",
        password: "123456",
        name: "Demo Operator",
        email: "operator@sampleacademy.test",
        role: "super_admin",
        department: "Platform",
        institutionId: null,
        status: "active",
      },
    ],
    institutions: [
      { id: "inst-sample", name: "Sample Academy", city: "Demo City", emailDomain: "sampleacademy.test" },
      { id: "inst-north", name: "North Demo School", city: "Demo Harbor", emailDomain: "northdemo.test" },
    ],
    documents: [
      {
        id: "doc-ecosystems",
        title: "Grade 7 Ecosystems (sample)",
        scope: "institution",
        ownerId: "user-admin",
        institutionId: "inst-sample",
        department: "Science",
        subject: "Science",
        grade: "Grade 7",
        kind: "pdf",
        visibility: "institution",
        status: "approved",
        retrieval: true,
        version: 2,
        pageCount: 4,
        updatedAt: now,
        pages: [
          "Grade 7 Ecosystems (sample). This unit looks at how living things and their surroundings depend on each other. Students name the parts of an ecosystem and describe how they connect.",
          "Energy in an ecosystem. A food web shows how energy moves through producers, consumers, and decomposers. Grass is a producer, a rabbit is a consumer, and fungi are decomposers. Draw one food web from your own schoolyard.",
          "Changes in an ecosystem. Weather, new species, and people can change a food web. Students predict what happens to the other parts when one species is removed.",
          "Review. Check that each student can name a producer, a consumer, and a decomposer, and can explain the arrows in a food web.",
        ],
        versions: [
          { version: 1, updatedAt: "2025-08-01T00:00:00.000Z", note: "First sample upload." },
          { version: 2, updatedAt: now, note: "Corrected the food web paragraph." },
        ],
      },
      {
        id: "doc-safety",
        title: "Sample Lab Safety",
        scope: "institution",
        ownerId: "user-admin",
        institutionId: "inst-sample",
        department: "Science",
        subject: "Science",
        grade: "Grade 7",
        kind: "pdf",
        visibility: "department",
        status: "approved",
        retrieval: true,
        version: 1,
        pageCount: 2,
        updatedAt: now,
        pages: [
          "Sample Lab Safety. Wear goggles whenever a lab bench is in use. Wash hands before and after a live specimen lab. Report spills to the teacher right away.",
          "Equipment. Return tools to the tray and wipe the bench before leaving. This sheet is a sample for demonstration only.",
        ],
        versions: [{ version: 1, updatedAt: now, note: "Sample safety sheet." }],
      },
      {
        id: "doc-attendance-old",
        title: "Attendance memo 2024 (sample)",
        scope: "institution",
        ownerId: "user-admin",
        institutionId: "inst-sample",
        department: "Records",
        subject: "Attendance",
        grade: "All",
        kind: "policy",
        visibility: "institution",
        status: "superseded",
        retrieval: true,
        version: 1,
        pageCount: 1,
        updatedAt: "2024-06-01T00:00:00.000Z",
        pages: [
          "Attendance memo 2024 (sample). Three unexcused absences start a review. Parents are told by letter. This memo is superseded by the 2025 memo.",
        ],
        versions: [{ version: 1, updatedAt: "2024-06-01T00:00:00.000Z", note: "Superseded sample." }],
      },
      {
        id: "doc-attendance-new",
        title: "Attendance memo 2025 (sample)",
        scope: "institution",
        ownerId: "user-admin",
        institutionId: "inst-sample",
        department: "Records",
        subject: "Attendance",
        grade: "All",
        kind: "policy",
        visibility: "institution",
        status: "approved",
        retrieval: true,
        version: 1,
        pageCount: 1,
        updatedAt: "2025-06-01T00:00:00.000Z",
        pages: [
          "Attendance memo 2025 (sample). Five unexcused absences start a review with the class adviser. The adviser contacts the family within one week. This memo replaces the 2024 memo.",
        ],
        versions: [{ version: 1, updatedAt: "2025-06-01T00:00:00.000Z", note: "Current sample memo." }],
      },
      {
        id: "doc-hours-a",
        title: "Lab hours memo A (sample)",
        scope: "institution",
        ownerId: "user-admin",
        institutionId: "inst-sample",
        department: "Science",
        subject: "Science",
        grade: "Grade 7",
        kind: "policy",
        visibility: "department",
        status: "approved",
        retrieval: true,
        version: 1,
        pageCount: 1,
        updatedAt: now,
        pages: [
          "Lab hours memo A (sample). Lab hours end at 15:00. Teachers lock the lab after the last class.",
        ],
        versions: [{ version: 1, updatedAt: now, note: "Says lab hours end at 15:00." }],
      },
      {
        id: "doc-hours-b",
        title: "Lab hours memo B (sample)",
        scope: "institution",
        ownerId: "user-admin",
        institutionId: "inst-sample",
        department: "Science",
        subject: "Science",
        grade: "Grade 7",
        kind: "policy",
        visibility: "department",
        status: "approved",
        retrieval: true,
        version: 1,
        pageCount: 1,
        updatedAt: now,
        pages: [
          "Lab hours memo B (sample). Lab hours end at 16:00. Teachers lock the lab after the last class.",
        ],
        versions: [{ version: 1, updatedAt: now, note: "Says lab hours end at 16:00." }],
      },
      {
        id: "doc-notes",
        title: "My field notes (sample)",
        scope: "personal",
        ownerId: "user-faculty",
        institutionId: "inst-sample",
        department: "Science",
        subject: "Science",
        grade: "Grade 7",
        kind: "pdf",
        visibility: "private",
        status: "approved",
        retrieval: true,
        version: 1,
        pageCount: 1,
        updatedAt: now,
        shareStatus: "pending",
        pages: [
          "My field notes (sample). Notes for the pond visit: bring boots, a notebook, and a hand lens.",
        ],
        versions: [{ version: 1, updatedAt: now, note: "Private sample notes." }],
      },
    ],
    cannedAnswers: {},
    threads: [
      {
        id: "thread-ecosystems",
        title: "Grade 7 ecosystems",
        ownerId: "user-faculty",
        institutionId: "inst-sample",
        updatedAt: now,
        messages: [
          {
            id: "msg-eco-user",
            role: "user",
            content: "What should Grade 7 study about ecosystems?",
            createdAt: now,
          },
          {
            id: "msg-eco-assistant",
            role: "assistant",
            kind: "grounded",
            createdAt: now,
            source: "sample",
            content:
              "Grade 7 Ecosystems (sample) says a food web shows how energy moves through producers, consumers, and decomposers.⟦1⟧ Sample Lab Safety says students wash hands before and after a live specimen lab.⟦2⟧\n\n| Role | Example |\n| --- | --- |\n| Producer | Grass |\n| Decomposer | Fungi |",
            followUps: ["What are the lab safety rules?", "When do lab hours end?"],
            citations: [
              {
                id: "cite-eco",
                docId: "doc-ecosystems",
                title: "Grade 7 Ecosystems (sample)",
                page: 2,
                snippet: "A food web shows how energy moves through producers, consumers, and decomposers.",
                highlightTop: 28,
                highlightHeight: 18,
                status: "current",
              },
              {
                id: "cite-safety",
                docId: "doc-safety",
                title: "Sample Lab Safety",
                page: 1,
                snippet: "Wash hands before and after a live specimen lab.",
                highlightTop: 46,
                highlightHeight: 14,
                status: "current",
              },
            ],
          },
        ],
      },
      {
        id: "thread-conflict",
        title: "Lab hours disagree",
        ownerId: "user-faculty",
        institutionId: "inst-sample",
        updatedAt: now,
        messages: [
          {
            id: "msg-conflict-user",
            role: "user",
            content: "When do lab hours end?",
            createdAt: now,
          },
          {
            id: "msg-conflict-assistant",
            role: "assistant",
            kind: "conflict",
            createdAt: now,
            source: "sample",
            content:
              "Lab hours memo A (sample) says lab hours end at 15:00.⟦1⟧ Lab hours memo B (sample) says lab hours end at 16:00.⟦2⟧ The two sources disagree. Confirm the current memo before posting a schedule.",
            citations: [
              {
                id: "cite-hours-a",
                docId: "doc-hours-a",
                title: "Lab hours memo A (sample)",
                page: 1,
                snippet: "Lab hours end at 15:00.",
                highlightTop: 32,
                highlightHeight: 16,
                status: "conflict",
                note: "Disagrees with memo B.",
              },
              {
                id: "cite-hours-b",
                docId: "doc-hours-b",
                title: "Lab hours memo B (sample)",
                page: 1,
                snippet: "Lab hours end at 16:00.",
                highlightTop: 32,
                highlightHeight: 16,
                status: "conflict",
                note: "Disagrees with memo A.",
              },
            ],
          },
        ],
      },
      {
        id: "thread-superseded",
        title: "Attendance policy",
        ownerId: "user-faculty",
        institutionId: "inst-sample",
        updatedAt: now,
        messages: [
          {
            id: "msg-super-user",
            role: "user",
            content: "What is the attendance policy?",
            createdAt: now,
          },
          {
            id: "msg-super-assistant",
            role: "assistant",
            kind: "grounded",
            createdAt: now,
            source: "sample",
            content:
              "Attendance memo 2025 (sample) says five unexcused absences start a review with the class adviser.⟦1⟧ For history only: the older Attendance memo 2024 (sample) started a review at three absences. That memo is superseded and no longer applies.",
            followUps: ["When do lab hours end?", "What are the lab safety rules?"],
            citations: [
              {
                id: "cite-2025",
                docId: "doc-attendance-new",
                title: "Attendance memo 2025 (sample)",
                page: 1,
                snippet: "Five unexcused absences start a review with the class adviser.",
                highlightTop: 36,
                highlightHeight: 16,
                status: "current",
              },
              {
                id: "cite-2024",
                docId: "doc-attendance-old",
                title: "Attendance memo 2024 (sample)",
                page: 1,
                snippet: "Three unexcused absences start a review.",
                highlightTop: 36,
                highlightHeight: 16,
                status: "superseded",
                note: "History only. Attendance memo 2024 (sample) is superseded by Attendance memo 2025 (sample).",
              },
            ],
          },
        ],
      },
      {
        id: "thread-safety",
        title: "Lab safety rules",
        ownerId: "user-faculty",
        institutionId: "inst-sample",
        updatedAt: now,
        messages: [
          {
            id: "msg-safety-user",
            role: "user",
            content: "What are the lab safety rules?",
            createdAt: now,
          },
          {
            id: "msg-safety-assistant",
            role: "assistant",
            kind: "grounded",
            createdAt: now,
            source: "sample",
            content: "Sample Lab Safety says students wash hands before and after a live specimen lab.⟦1⟧",
            followUps: ["What should Grade 7 study about ecosystems?", "What is the attendance policy?"],
            citations: [
              {
                id: "cite-safety-rules",
                docId: "doc-safety",
                title: "Sample Lab Safety",
                page: 1,
                snippet: "Wash hands before and after a live specimen lab.",
                highlightTop: 46,
                highlightHeight: 14,
                status: "current",
              },
            ],
          },
        ],
      },
      {
        // Fixture for the markdown safety specs. Reachable by link, left out of the chat list.
        id: "thread-markdown-test",
        title: "Markdown test (sample)",
        ownerId: "user-faculty",
        institutionId: "inst-sample",
        updatedAt: now,
        unlisted: true,
        messages: [
          { id: "msg-md-user", role: "user", content: "Show the markdown test.", createdAt: now },
          {
            id: "msg-md-assistant",
            role: "assistant",
            kind: "grounded",
            createdAt: now,
            source: "sample",
            content:
              "Here is the answer. <script>window.__x=1</script>\n\n<img src=x onerror=\"window.__x=1\">\n\n[click](javascript:window.__x=1)\n\n![beacon](https://x.test/p.png)\n\nThis marker has no source.⟦9⟧",
            citations: [
              {
                id: "cite-md-eco",
                docId: "doc-ecosystems",
                title: "Grade 7 Ecosystems (sample)",
                page: 2,
                snippet: "A food web shows how energy moves through producers, consumers, and decomposers.",
                highlightTop: 28,
                highlightHeight: 18,
                status: "current",
              },
              {
                id: "cite-md-safety",
                docId: "doc-safety",
                title: "Sample Lab Safety",
                page: 1,
                snippet: "Wash hands before and after a live specimen lab.",
                highlightTop: 46,
                highlightHeight: 14,
                status: "current",
              },
            ],
          },
        ],
      },
    ],
    queue,
    tickets,
    audit,
    boards: [
      {
        id: "board-ecosystems",
        title: "Show, don't tell",
        ownerId: "user-faculty",
        institutionId: "inst-sample",
        mode: "slides",
        prompt: "A grade 7 writing lesson on showing instead of telling.",
        updatedAt: now,
        log: [
          { id: "log-1", kind: "user", text: "A grade 7 writing lesson on showing instead of telling.", at: now },
          { id: "log-2", kind: "step", label: "Load sample frames", state: "done" },
          { id: "log-3", kind: "step", label: "Draft section", state: "done" },
          { id: "log-6", kind: "note", text: REVIEW_NOTE },
        ],
        shapes: [
          frame({ id: "shape-title", text: "Show, don't tell\nA grade 7 writing lesson", x: 80, y: 80, fill: "#26251e", color: "#f7f7f4", image: "/lesson/lesson-notebook.jpg" }),
          frame({ id: "shape-tell", text: "Telling names the feeling\n\"She was sad.\"\nThe reader is told. They see nothing.", x: 800, y: 80, fontSize: 22, fontWeight: 400 }),
          frame({ id: "shape-show", text: "Showing gives the camera\n\"She pushed the peas around her plate and would not look up.\"", x: 1520, y: 80, fontSize: 22, fontWeight: 400 }),
          frame({ id: "shape-camera", text: "Write what a camera would catch\nOne object. One action.\nNo emotion word.", x: 2240, y: 80, fontSize: 22, fontWeight: 400, fill: "#f7f7f4", image: "/lesson/lesson-books.jpg" }),
          frame({ id: "shape-senses", text: "Use two senses\nSight, sound, smell, taste, touch.\nPick two for one sentence.", x: 2960, y: 80, fontSize: 22, fontWeight: 400 }),
          frame({ id: "shape-practice", text: "Practice\nRewrite: \"The room was messy.\"\nName three things on the floor.", x: 3680, y: 80, fontSize: 22, fontWeight: 400, fill: "#f6e7a8" }),
          frame({ id: "shape-picture", text: "Put the sentence next to a picture\nIf the picture already says it, cut the sentence.", x: 4400, y: 80, fontSize: 22, fontWeight: 400, image: "/lesson/lesson-desk.jpg" }),
          frame({ id: "shape-dialogue", text: "Dialogue can show character\n\"I'm fine,\" she said, and shut the book.", x: 5120, y: 80, fontSize: 22, fontWeight: 400 }),
          frame({ id: "shape-check", text: "Before you hand it in\nA camera could film it.\nTwo senses.\nNo word like sad, angry, or happy.", x: 5840, y: 80, fontSize: 20, fontWeight: 400 }),
          frame({ id: "shape-exit", text: "Exit ticket\nRewrite one telling sentence from your draft before the bell.", x: 6560, y: 80, fill: "#26251e", color: "#f7f7f4", fontSize: 24 }),
        ],
      },
    ],
    forms: [
      {
        id: "form-leave",
        title: "Leave form (sample)",
        sourceLabel: "Scanned leave form",
        sourceFile: "/lesson/leave.pdf",
        sourcePreview: "/lesson/leave.png",
        ownerId: "user-faculty",
        updatedAt: now,
        signature: null,
        fields: [
          // Name and department start empty: the form screen fills them from the signed-in profile.
          { id: "field-name", label: "Employee name", kind: "text", required: true, value: "" },
          { id: "field-department", label: "Department", kind: "text", required: true, value: "" },
          { id: "field-start", label: "Leave start date", kind: "date", required: true, value: "" },
          { id: "field-end", label: "Leave end date", kind: "date", required: true, value: "" },
          { id: "field-approved", label: "Manager approved", kind: "yesno", required: true, value: "" },
          { id: "field-note", label: "Note", kind: "long", required: false, value: "" },
        ],
      },
    ],
    evalTasks: tasks,
    evalAttempts: attempts,
    healthChecks: sampleChecks(clock),
  };
  db.users.push(...people);
  db.documents.push(...north.documents);
  db.threads.push(...north.threads);
  // A sign-up no school has claimed yet: only the super admin sees it (D8).
  const kaiAt = new Date(clock - 50 * 3_600_000).toISOString();
  db.users.push({ id: "user-kai", username: "kai", password: "123456", name: "Kai Sample", email: "kai@example.test", role: "faculty", department: "General", institutionId: null, status: "pending", requestedAt: kaiAt });
  db.audit.unshift({ id: "audit-kai-register", at: kaiAt, actor: "Kai Sample", action: "register", detail: "Kai Sample asked to join.", institutionId: null });
  db.audit.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const registrar = db.users.find((user) => user.id === "user-admin");
  if (registrar) registrar.lastSignInAt = new Date(clock - 90 * 60_000).toISOString();
  for (const doc of db.documents) {
    if (doc.status === "approved" && doc.scope === "institution") doc.approvedAt = doc.updatedAt;
  }
  // The log says what the board holds: its draft step names the board's own frame count.
  for (const board of db.boards) {
    for (const entry of board.log) if (entry.kind === "step" && entry.label === "Draft section") entry.label = draftedLabel(frameCount(board.shapes));
  }
  // Canned questions answer from these copies, never from the owner's chat, which the owner can edit.
  for (const id of CANNED_THREAD_IDS) {
    const answer = db.threads.find((thread) => thread.id === id)?.messages.find((message) => message.role === "assistant");
    if (answer) db.cannedAnswers[id] = structuredClone(answer);
  }
  const old = db.documents.find((doc) => doc.id === "doc-attendance-old");
  if (old) old.supersededBy = "doc-attendance-new";
  return db;
}
