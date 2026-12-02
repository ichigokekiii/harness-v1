import type { AnswerKind } from "@/lib/domain";

/** The note above an answer whose sources need a second look. */
export function answerFlag(kind: AnswerKind | undefined): string | null {
  switch (kind) {
    case undefined:
    case "grounded":
    case "decline":
    case "search":
    case "out_of_scope":
      return null;
    case "conflict":
      return "Sources disagree";
    case "superseded":
      return "This passage is superseded";
    default: {
      const unhandled: never = kind;
      throw new Error(`Unhandled answer kind: ${String(unhandled)}`);
    }
  }
}

/** Only a decline offers Report missing document: an out of scope question is not a gap in the library. */
export function canReport(kind: AnswerKind | undefined): boolean {
  switch (kind) {
    case "decline":
      return true;
    case undefined:
    case "grounded":
    case "search":
    case "conflict":
    case "superseded":
    case "out_of_scope":
      return false;
    default: {
      const unhandled: never = kind;
      throw new Error(`Unhandled answer kind: ${String(unhandled)}`);
    }
  }
}
