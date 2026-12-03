import { type Draft, nestParts, selectPrimary, selectUnsaved, selectUnsynced, selectionRoots, useSpace } from "../src/components/space-store";
import type { Board, Shape } from "../src/lib/domain";

// Space checks. Later Phase 4a tasks append blocks below, each marked `// P4.n topic`.
const check = (label: string, actual: unknown, wanted: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
    process.exit(1);
  }
};

// P4.0 harness self-test
check("check passes on equal values", { a: [1, 2] }, { a: [1, 2] });
check("check compares by serialization", [{ id: "a" }], [{ id: "a" }]);

const shape = (id: string, extra: Partial<Shape> = {}): Shape => ({
  id,
  kind: "rect",
  x: 0,
  y: 0,
  w: 100,
  h: 60,
  text: "",
  fill: "#ffffff",
  color: "#1a1a18",
  fontSize: 16,
  fontWeight: 400,
  align: "left",
  opacity: 1,
  radius: 0,
  stroke: "#e6e4de",
  slide: false,
  ...extra,
});
const boardOf = (shapes: Shape[], mode: Board["mode"] = "freeform"): Board => ({
  id: "b1",
  title: "T",
  ownerId: "u",
  institutionId: "i",
  mode,
  prompt: "",
  shapes,
  log: [],
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const ids = () => useSpace.getState().board?.shapes.map((item) => item.id);

// P4.1 selection
{
  const tree = [shape("a", { kind: "frame" }), shape("a1", { parentId: "a" }), shape("a2", { parentId: "a" }), shape("b"), shape("c"), shape("d")];
  check("selectionRoots drops a child whose parent is selected", selectionRoots(tree, ["a", "a1", "b"]), ["a", "b"]);
  check("selectionRoots keeps a child when its parent is not selected", selectionRoots(tree, ["a1", "b"]), ["a1", "b"]);
  check("selectionRoots drops a grandchild", selectionRoots([...tree, shape("g", { parentId: "a1" })], ["a", "g"]), ["a"]);
  check("selectionRoots keeps selection order", selectionRoots(tree, ["c", "b"]), ["c", "b"]);

  const store = useSpace;
  store.getState().load(boardOf(tree));
  check("load selects the first shape", store.getState().selectedIds, ["a"]);
  check("selectPrimary reads the first id", selectPrimary(store.getState()), "a");
  store.getState().select(["b", "nope", "c"]);
  check("select drops unknown ids", store.getState().selectedIds, ["b", "c"]);
  store.getState().select([]);
  check("selectPrimary is null when nothing is selected", selectPrimary(store.getState()), null);
  store.getState().toggleSelect("b");
  store.getState().toggleSelect("d");
  store.getState().toggleSelect("c");
  check("toggleSelect adds in order", store.getState().selectedIds, ["b", "d", "c"]);
  store.getState().toggleSelect("d");
  check("toggleSelect removes and keeps order", store.getState().selectedIds, ["b", "c"]);
  store.getState().toggleSelect("nope");
  check("toggleSelect ignores an unknown id", store.getState().selectedIds, ["b", "c"]);

  store.getState().select(["a", "a1", "b"]);
  const stepsBefore = store.getState().past.length;
  store.getState().removeSelected();
  check("removeSelected leaves the rest", ids(), ["c", "d"]);
  check("removeSelected records exactly one history step", store.getState().past.length - stepsBefore, 1);
  check("removeSelected clears the selection", store.getState().selectedIds, []);
  store.getState().undo();
  check("undo brings every removed shape back", ids(), ["a", "a1", "a2", "b", "c", "d"]);

  store.getState().select([]);
  const none = store.getState().past.length;
  store.getState().removeSelected();
  check("removeSelected with nothing selected records no step", store.getState().past.length, none);

  // selectAll: the top-level shapes only (a child is not one).
  store.getState().load(boardOf(tree));
  store.getState().selectAll();
  check("selectAll returns the top-level ids", store.getState().selectedIds, ["a", "b", "c", "d"]);
  // selectAll with a hidden shape: enabled in P4.4
  // selectAll skips a locked shape: enabled in P4.4
}

// P4.2 save
{
  const store = useSpace;
  const state = () => store.getState();
  const content = (): Draft => {
    const board = state().board;
    if (!board) throw new Error("no board");
    return { title: board.title, mode: board.mode, shapes: board.shapes, log: board.log };
  };
  const moveTo = (id: string, x: number) => (draft: Draft): Draft => ({ ...draft, shapes: draft.shapes.map((item) => (item.id === id ? { ...item, x } : item)) });
  const xOf = (id: string) => state().board?.shapes.find((item) => item.id === id)?.x;
  const flags = () => [selectUnsynced(state()), selectUnsaved(state())];
  const base = [shape("a"), shape("b")];
  const savedOf = (): Draft => ({ title: "T", mode: "freeform", shapes: structuredClone(base), log: [] });

  // After load: nothing is unsynced or unsaved, with and without a `saved` copy.
  store.getState().load(boardOf(base));
  check("flags are false after load without saved", flags(), [false, false]);
  store.getState().load({ ...boardOf(base), saved: savedOf() });
  check("flags are false after load with saved", flags(), [false, false]);
  check("saved is the loaded content when the server has none", (store.getState().load(boardOf(base)), JSON.stringify(state().saved) === JSON.stringify(content())), true);
  check("load does not count as an edit", state().past.length, 0);

  // A patch marks both; undo back to the loaded content clears unsaved.
  store.getState().patch("a", { x: 5 });
  check("patch makes both true", flags(), [true, true]);
  store.getState().load(boardOf(base));
  state().commit(moveTo("a", 50));
  check("commit makes both true", flags(), [true, true]);
  state().undo();
  check("undo back to the loaded content clears both", flags(), [false, false]);
  state().redo();
  check("redo makes both true again", flags(), [true, true]);

  // markSynced clears only unsynced; markSaved clears both.
  state().markSynced(content());
  check("markSynced clears only unsynced", flags(), [false, true]);
  state().commit(moveTo("a", 60));
  check("a new edit after markSynced is unsynced again", flags(), [true, true]);
  state().markSaved(content());
  check("markSaved clears both", flags(), [false, false]);
  check("markSaved sets saved to the content", JSON.stringify(state().saved), JSON.stringify(content()));

  // Selection and tool changes never count.
  state().select(["a", "b"]);
  state().setTool("rect");
  state().selectAll();
  check("selection and tool changes leave the flags alone", flags(), [false, false]);
  state().commit(moveTo("a", 70));
  state().select([]);
  state().setTool("select");
  check("selection and tool changes leave the flags alone after an edit", flags(), [true, true]);

  // discard: one undoable step back to saved.
  state().load(boardOf(base));
  state().commit(moveTo("a", 10));
  state().markSaved(content());
  state().commit(moveTo("a", 20));
  state().commit(moveTo("b", 30));
  state().markSynced(content());
  const before = state().past.length;
  state().discard();
  check("discard restores the saved content", [xOf("a"), xOf("b")], [10, 0]);
  check("discard records exactly one step", state().past.length - before, 1);
  check("discard leaves unsaved false", selectUnsaved(state()), false);
  check("discard after an autosave leaves unsynced true, so autosave persists it", selectUnsynced(state()), true);
  state().undo();
  check("undo brings the discarded draft back", [xOf("a"), xOf("b")], [20, 30]);

  // A seed frame is stored unsplit; content and saved are normalized the same way.
  const frame = shape("f", { kind: "frame", text: "Hello", x: 10, y: 10, w: 300, h: 200 });
  const unsplit = boardOf([frame]);
  state().load({ ...unsplit, saved: { title: "T", mode: "freeform", shapes: [frame], log: [] } });
  check("load splits the frame in content", state().board?.shapes.map((item) => item.id), ["f", "f-text"]);
  check("load splits the frame in saved the same way", JSON.stringify(state().saved?.shapes), JSON.stringify(state().board?.shapes));
  check("an unsplit saved copy is not an edit", flags(), [false, false]);
  state().load(unsplit);
  const normalized = JSON.stringify(content());
  state().commit(moveTo("f", 99));
  state().discard();
  check("discard on a never-saved board restores the normalized loaded content", JSON.stringify(content()), normalized);

  // One cap of 50, on every path, redo included.
  state().load(boardOf([shape("a"), shape("b"), shape("c")]));
  for (let round = 0; round < 15; round += 1) {
    state().commit(moveTo("a", round + 1));
    state().addShape(shape(`n${round}`));
    state().updateBoard({ title: `T${round}` });
    state().select([`n${round}`]);
    state().removeSelected();
  }
  check("60 edits through four paths keep past at 50", state().past.length, 50);
  for (let step = 0; step < 10; step += 1) state().undo();
  for (let step = 0; step < 10; step += 1) state().redo();
  check("past stays within 50 after 10 undos and 10 redos", state().past.length <= 50, true);
  check("redo restores the last edit", state().board?.shapes.map((item) => item.id), ["a", "b", "c"]);

  // A key coalesces one control into one step until closeEdit.
  state().load(boardOf(base));
  state().commit(moveTo("a", 1), { key: "x:a" });
  state().commit(moveTo("a", 2), { key: "x:a" });
  state().commit(moveTo("a", 3), { key: "x:a" });
  check("same key makes one step", state().past.length, 1);
  state().closeEdit();
  state().commit(moveTo("a", 4), { key: "x:a" });
  check("closeEdit splits the next edit into a new step", state().past.length, 2);
  state().commit(moveTo("a", 5), { key: "x:other" });
  check("a different key is a new step", state().past.length, 3);
  state().undo();
  state().undo();
  check("undo returns to the value before the burst", xOf("a"), 3);
  state().undo();
  check("one undo undoes a whole burst", xOf("a"), 0);
  check("a no-op commit records nothing", (state().commit((draft) => draft), state().past.length), 0);

  // Title and mode are history.
  state().load(boardOf(base));
  state().updateBoard({ title: "Renamed" });
  state().updateBoard({ mode: "slides" });
  state().undo();
  check("undo takes back the mode", state().board?.mode, "freeform");
  state().undo();
  check("undo takes back the title", state().board?.title, "T");

  // Selection ids that vanish after undo are dropped.
  state().load(boardOf(base));
  state().addShape(shape("added"));
  check("addShape selects the new shape", state().selectedIds, ["added"]);
  state().undo();
  check("undo drops a selected id that no longer exists", state().selectedIds, []);
  state().redo();
  state().select(["added", "a"]);
  state().removeSelected();
  state().undo();
  state().select(["added"]);
  state().commit((draft) => ({ ...draft, shapes: draft.shapes.filter((item) => item.id !== "added") }));
  check("commit drops a selected id the mutator removed", state().selectedIds, []);

  // nestParts is idempotent, so a second load of already split content is a no-op.
  check("nestParts leaves split content alone", JSON.stringify(nestParts(state().board?.shapes ?? [])), JSON.stringify(state().board?.shapes));
}

// P4.2 gesture
{
  const store = useSpace;
  const state = () => store.getState();
  const content = (): Draft => {
    const board = state().board;
    if (!board) throw new Error("no board");
    return { title: board.title, mode: board.mode, shapes: board.shapes, log: board.log };
  };
  const xOf = (id: string) => state().board?.shapes.find((item) => item.id === id)?.x;
  const flags = () => [selectUnsynced(state()), selectUnsaved(state())];
  const base = [shape("a"), shape("b")];

  store.getState().load(boardOf(base));
  check("a loaded board is not gesturing", state().gesturing, false);
  let before = content();
  state().beginGesture();
  state().patch("a", { x: 40 });
  check("a gesture is on after beginGesture", state().gesturing, true);
  check("a gesture counts as unsynced and unsaved", flags(), [true, true]);
  state().endGesture(before);
  check("endGesture clears the flag", state().gesturing, false);
  check("endGesture records exactly one step", state().past.length, 1);
  check("endGesture keeps the result", xOf("a"), 40);
  state().undo();
  check("undo takes the whole gesture back", [xOf("a"), ...flags()], [0, false, false]);

  before = content();
  state().beginGesture();
  state().patch("a", { x: 77 });
  state().abortGesture(before);
  check("abortGesture puts the pre-gesture content back", xOf("a"), 0);
  check("abortGesture clears the flag and records no step", [state().gesturing, state().past.length, ...flags()], [false, 0, false, false]);

  state().beginGesture();
  state().beginGesture();
  state().load(boardOf(base));
  check("load clears a stuck gesture", state().gesturing, false);
  state().endGesture(content());
  check("endGesture with nothing changed records no step", state().past.length, 0);
}

console.log("space ok");
