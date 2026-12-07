import type { Board, Shape, TemplateId } from "@/lib/domain";

/** The starting boards and the frame sizes: no React, no store. */

type TemplateDef = { name: string; blurb: string; mode: Board["mode"]; frames: readonly { title: string; lines: readonly string[] }[] };

export const templates = {
  "lesson-45": {
    name: "45-minute lesson plan",
    blurb: "Hook, teach, practice, exit",
    mode: "freeform",
    frames: [
      { title: "Hook (5 min)", lines: ["A question or image that opens the topic.", "What students do in the first five minutes."] },
      { title: "Teach (15 min)", lines: ["The one idea students must leave with.", "Two examples, then one non-example."] },
      { title: "Practice (15 min)", lines: ["A task students do in pairs.", "What you check as you walk the room."] },
      { title: "Discuss (5 min)", lines: ["One question for the whole class.", "What a strong answer sounds like."] },
      { title: "Exit ticket (5 min)", lines: ["One question every student answers alone.", "How you will sort the answers."] },
    ],
  },
  syllabus: {
    name: "Syllabus outline",
    blurb: "Units, weeks, assessments",
    mode: "freeform",
    frames: [
      { title: "Course overview", lines: ["What the course covers and why.", "What students can do by the end."] },
      { title: "Units and weeks", lines: ["Unit 1: weeks 1 to 3.", "Unit 2: weeks 4 to 6."] },
      { title: "Assessments", lines: ["Quizzes, projects and the final task.", "How each one is weighted."] },
      { title: "Policies", lines: ["Late and make-up work.", "How students reach you."] },
    ],
  },
  "exit-ticket": {
    name: "Exit ticket",
    blurb: "Three quick checks",
    mode: "slides",
    frames: [
      { title: "Exit ticket", lines: ["Name and date.", "Answer on your own."] },
      { title: "Check 1: recall", lines: ["Write one thing you learned today."] },
      { title: "Check 2: apply", lines: ["Use today's idea on a new example."] },
      { title: "Check 3: confidence", lines: ["How sure are you, from 1 to 4?"] },
    ],
  },
  "deck-16x9": {
    name: "16:9 slide deck",
    blurb: "Title plus six slides",
    mode: "slides",
    frames: [
      { title: "Title", lines: ["Lesson title", "Class and date"] },
      { title: "Learning goal", lines: ["By the end, students can explain one idea."] },
      { title: "Hook", lines: ["A question that opens the topic."] },
      { title: "Teach", lines: ["The key idea in one sentence."] },
      { title: "Practice", lines: ["A short task for pairs."] },
      { title: "Check", lines: ["One question to check understanding."] },
      { title: "Exit ticket", lines: ["One question every student answers alone."] },
    ],
  },
  blank: { name: "Blank board", blurb: "Start from nothing", mode: "slides", frames: [] },
} satisfies Record<TemplateId, TemplateDef>;

const SLIDE_SIZE = { w: 640, h: 360 };

export type FramePresetId = "slide" | "a4" | "letter";

export const framePresets: readonly { id: FramePresetId; label: string; w: number; h: number }[] = [
  { id: "slide", label: "Slide 16:9", ...SLIDE_SIZE },
  { id: "a4", label: "A4 portrait", w: 595, h: 842 },
  { id: "letter", label: "Letter", w: 612, h: 792 },
];

/** Where a new board's first frame goes, and the space between its frames. */
const ORIGIN = 96;
const GAP = 40;

/** A new board's top-level slide frame. */
export function slideFrame(frame: Pick<Shape, "id" | "x" | "y" | "text" | "fontSize" | "fontWeight">): Shape {
  return { kind: "frame", ...SLIDE_SIZE, fill: "#ffffff", color: "#1a1a18", align: "left", opacity: 1, radius: 12, stroke: "#e6e4de", slide: true, ...frame };
}

/** The template's frames, unsplit: rows of three on a Freeform board, one row on a Slides board. */
export function buildTemplate(id: TemplateId, newId: () => string): Shape[] {
  const { mode, frames } = templates[id];
  const columns = mode === "freeform" ? 3 : frames.length;
  return frames.map(({ title, lines }, index) =>
    slideFrame({
      id: newId(),
      x: ORIGIN + (index % columns) * (SLIDE_SIZE.w + GAP),
      y: ORIGIN + Math.floor(index / columns) * (SLIDE_SIZE.h + GAP),
      text: [title, ...lines].join("\n"),
      fontSize: 22,
      fontWeight: 400,
    }),
  );
}
