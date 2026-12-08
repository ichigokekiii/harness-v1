/** Present mode as a state machine: which slide of the deck is on screen. No React, no store, no DOM. */

export type PresentState = { kind: "idle" } | { kind: "presenting"; ids: readonly string[]; index: number };

export type PresentEvent =
  | { type: "start"; ids: readonly string[]; at: string | null }
  | { type: "next" }
  | { type: "prev" }
  | { type: "first" }
  | { type: "last" }
  | { type: "exit" };

const IDLE: PresentState = { kind: "idle" };

/** The slide at `index`, held to the ends: there is no wrap. The same state when that is where it already is. */
function goTo(state: PresentState, index: (current: number, last: number) => number): PresentState {
  if (state.kind !== "presenting") return state;
  const last = state.ids.length - 1;
  const next = Math.max(0, Math.min(index(state.index, last), last));
  return next === state.index ? state : { ...state, index: next };
}

/** The next state. An event that changes nothing returns `state` itself. */
export function present(state: PresentState, event: PresentEvent): PresentState {
  switch (event.type) {
    case "start":
      if (!event.ids.length) return state;
      return { kind: "presenting", ids: event.ids, index: Math.max(0, event.at === null ? 0 : event.ids.indexOf(event.at)) };
    case "next":
      return goTo(state, (current) => current + 1);
    case "prev":
      return goTo(state, (current) => current - 1);
    case "first":
      return goTo(state, () => 0);
    case "last":
      return goTo(state, (_, last) => last);
    case "exit":
      return state.kind === "idle" ? state : IDLE;
    default:
      return event satisfies never;
  }
}

/** The id of the slide on screen, or null when nothing is presented. */
export function shown(state: PresentState): string | null {
  return state.kind === "presenting" ? (state.ids[state.index] ?? null) : null;
}

/** The counter, how far through the deck it is, and what a screen reader hears. */
export function readout(state: PresentState, titleOf: (id: string) => string): { label: string; percent: number; announcement: string } | null {
  const id = shown(state);
  if (state.kind !== "presenting" || id === null) return null;
  const number = state.index + 1;
  const count = state.ids.length;
  return { label: `${number} / ${count}`, percent: Math.round((number * 100) / count), announcement: `Slide ${number} of ${count}, ${titleOf(id)}` };
}
