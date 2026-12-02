import type { Account, LibraryDocument, QueueItem, Thread, Ticket } from "@/lib/domain";
import { page } from "@/server/sample-admin";
import type { UsageProfile } from "@/server/sample-usage";

/*
 * North Demo School, the second sample school (PR 6, TC3). Small on purpose: enough to prove that
 * nothing crosses between schools, in either direction. Times count back from `now`.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (time: number) => new Date(time).toISOString();
const NORTH = "inst-north";

export const northUsage: UsageProfile = {
  institutionId: NORTH,
  idPrefix: "north-",
  actors: [
    { id: "user-faculty-north", name: "Ben Placeholder" },
    { id: "user-lea-north", name: "Lea Placeholder" },
  ],
  // Newest last: 8 weeks of 25 questions, no ratings, no older weeks.
  weeks: [23, 23, 22, 22, 23, 22, 22, 21].map((answered) => ({ total: 25, answered, rated: 0, helpful: 0 })),
  olderWeeks: 0,
  answeredTopics: [
    { topic: "Attendance policy", question: "What is the attendance policy?", documentIds: ["doc-north-attendance"] },
    { topic: "Field trip guide", question: "What do students bring on a field trip?", documentIds: ["doc-north-trips"] },
  ],
  topicCycle: [0, 0, 0, 1],
  gapTopics: {
    "Library hours": "When does the library close?",
    "Enrollment dates": "When does enrollment open?",
  },
  thisWeekGaps: ["Library hours", "Library hours", "Enrollment dates", "Enrollment dates"],
  reasonCycle: ["wrong", "not_in_documents", "outdated", "other"],
  thisWeekReasons: [],
  sources: [
    { title: "North Demo Attendance Policy (sample)", page: 4, documentId: "doc-north-attendance" },
    { title: "North Demo Field Trip Guide (sample)", page: 1, documentId: "doc-north-trips" },
  ],
  opensPerWeek: [4, 4],
};

function doc(id: string, title: string, pages: string[], at: number): LibraryDocument {
  return {
    id,
    title,
    scope: "institution",
    ownerId: "user-admin-north",
    institutionId: NORTH,
    department: "Records",
    subject: "General",
    grade: "All",
    kind: "pdf",
    visibility: "institution",
    status: "approved",
    retrieval: true,
    version: 1,
    pageCount: pages.length,
    pages,
    updatedAt: iso(at),
    approvedAt: iso(at),
    versions: [{ version: 1, updatedAt: iso(at), note: "Sample policy." }],
  };
}

export function northSchool(now: number): {
  users: Account[];
  documents: LibraryDocument[];
  queue: QueueItem[];
  tickets: Ticket[];
  threads: Thread[];
} {
  const person = (id: string, name: string, username: string, role: Account["role"], department: string, status: Account["status"], extra: Partial<Account> = {}): Account => ({
    id,
    username,
    password: "123456",
    name,
    email: `${username}@northdemo.test`,
    role,
    department,
    institutionId: NORTH,
    status,
    ...extra,
  });
  const users = [
    person("user-faculty-north", "Ben Placeholder", "faculty-north", "faculty", "Records", "active"),
    person("user-lea-north", "Lea Placeholder", "lea-north", "faculty", "Science", "active"),
    person("user-noel-north", "Noel Demo", "noel-north", "faculty", "Math", "active"),
    person("user-admin-north", "Ana Placeholder", "admin-north", "institution_admin", "Records", "active", { lastSignInAt: iso(now - 6 * DAY - 2 * HOUR) }),
    person("user-rosa-north", "Rosa Placeholder", "rosa-north", "faculty", "English", "pending", { requestedAt: iso(now - 30 * HOUR) }),
  ];
  const ago = (hours: number) => now - hours * HOUR;
  const waiting = (id: string, title: string, confidence: number, hours: number) =>
    page({ id, title, confidence, institutionId: NORTH, uploadedBy: "Ana Placeholder", scanLines: [title], ocrText: title }, ago(hours));
  const queue = [
    waiting("queue-north-roster", "North roster scan (sample)", 76, 50),
    waiting("queue-north-circular", "North circular (sample)", 84, 30),
    waiting("queue-north-schedule", "North schedule (sample)", 88, 20),
    waiting("queue-north-menu", "North notice (sample)", 90, 6),
    waiting("queue-north-form", "North form (sample)", 93, 2),
  ];
  const tickets: Ticket[] = [
    {
      id: "ticket-north-library",
      kind: "missing_document",
      status: "open",
      title: "Missing library hours",
      detail: "Ben Placeholder asked when the library closes. No approved page matched.",
      topic: "Library hours",
      question: "When does the library close?",
      openedBy: "Ben Placeholder",
      institutionId: NORTH,
      createdAt: iso(now - 2 * DAY),
    },
  ];
  const documents = [
    doc(
      "doc-north-attendance",
      "North Demo Attendance Policy (sample)",
      [
        "North Demo Attendance Policy (sample). This policy covers school days, late arrivals, and absences at North Demo School.",
        "Late arrivals. A student who arrives after the bell signs in at the front office.",
        "Excused absences. A note from a parent or guardian excuses an absence.",
        "Unexcused absences. Four unexcused absences lead to a meeting with the class adviser. The adviser records the meeting in the student file.",
      ],
      now - 20 * DAY,
    ),
    doc(
      "doc-north-trips",
      "North Demo Field Trip Guide (sample)",
      [
        "North Demo Field Trip Guide (sample). Students bring a water bottle, a signed slip, and a packed lunch.",
        "Rules on the bus. Stay seated and follow the chaperone.",
      ],
      now - 14 * DAY,
    ),
  ];
  const at = iso(now - 3 * DAY);
  const threads: Thread[] = [
    {
      id: "thread-north-attendance",
      title: "Attendance policy",
      ownerId: "user-faculty-north",
      institutionId: NORTH,
      updatedAt: at,
      messages: [
        { id: "msg-north-user", role: "user", content: "What is the attendance policy?", createdAt: at },
        {
          id: "msg-north-assistant",
          role: "assistant",
          kind: "grounded",
          createdAt: at,
          source: "sample",
          content: "North Demo Attendance Policy (sample) says a student with four unexcused absences meets the class adviser.⟦1⟧",
          followUps: ["How do absences affect a field trip?", "What happens after four unexcused absences?"],
          citations: [
            {
              id: "cite-north-attendance",
              docId: "doc-north-attendance",
              title: "North Demo Attendance Policy (sample)",
              page: 4,
              snippet: "Four unexcused absences lead to a meeting with the class adviser.",
              highlightTop: 36,
              highlightHeight: 16,
              status: "current",
            },
          ],
        },
      ],
    },
  ];
  return { users, documents, queue, tickets, threads };
}
