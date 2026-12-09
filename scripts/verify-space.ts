import { isDeepStrictEqual } from "node:util";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LayerTree } from "../src/components/space/space-layers";
import { type Draft, contentOf, nestParts, resetSpace, shouldLoad, snapshot, selectFlushable, selectPrimary, selectUnsaved, selectUnsynced, selectionRoots, useSpace } from "../src/components/space-store";
import { enqueue } from "../src/components/space/save-queue";
import { formatKeys, shortcutFor, shortcuts } from "../src/components/space/space-shortcuts";
import { announcement } from "../src/components/space/space-announcer";
import { BOARD_FULL_NOTE, FIT_PADDING, LOCKED_NOTE, MAX_ZOOM, MIN_ZOOM, SPACE_DOC_TYPE, citedShape, creationKind, docFromDrag, newShape, normalizeDeg } from "../src/components/space/space-utils";
import { runShortcut } from "../src/components/space/use-space-keys";
import { addCitedDoc, addDroppedText, dropSlides, exitPresent, placeArmedShape, startPresent } from "../src/components/space/space-commands";
import { type Board, type Shape, templateIds } from "../src/lib/domain";
import { boundsOf, canvasLayout, firstSelectable, fitAllBounds, fitCamera, fitSelectionBounds, marqueeHits, placeIsFixed, resolveTarget, scopeOf, snapMove, snapResize, snapTargets, toLocal, toWorld, visibleShapes, worldBounds, worldDeltaToLocal, worldOf } from "../src/lib/space-geometry";
import { alignShapes, cloneSubtrees, fitAllGroups, fitGroupBounds, groupShapes, holdsTopFrame, isHidden, isLocked, moveSelection, moveSibling, moveSiblings, simplifyStroke, strokeExtent, strokeToShape, toggleHidden, toggleLocked, ungroupShapes } from "../src/lib/space-ops";
import { LOG_LIMIT, NO_FILE_NOTE, capLog, draftFrame, frameCount, linkedLabel, linkedSources } from "../src/lib/space-log";
import { GRID, deckSlides, moveSlides, needsReview, slideTitle, slides, viewOf } from "../src/lib/space-slides";
import { splitFrame } from "../src/lib/space-parts";
import { type PresentState, present, readout, shown } from "../src/lib/space-present";
import { buildTemplate, framePresets, templates } from "../src/lib/space-templates";
import { freshDb } from "../src/server/db";
import { MAX_SHAPES, MAX_TEXT, clipText } from "../src/lib/space-limits";
import { copySelection, cutSelection, duplicateSelection, pasteClipboard, useSpaceClipboard } from "../src/components/space-clipboard";

// Space checks. Later Phase 4a tasks append blocks below, each marked `// P4.n topic`.
/** Strict deep equality: NaN, Infinity, undefined and a missing key are all told apart (JSON would turn each into null or drop it). */
const same = (actual: unknown, wanted: unknown) => isDeepStrictEqual(actual, wanted);
const show = (value: unknown) => (typeof value === "number" || value === undefined ? String(value) : JSON.stringify(value));
const check = (label: string, actual: unknown, wanted: unknown) => {
  if (!same(actual, wanted)) {
    console.error(`${label}: expected ${show(wanted)}, got ${show(actual)}`);
    process.exit(1);
  }
};

// P4.0 harness self-test
check("check passes on equal values", { a: [1, 2] }, { a: [1, 2] });
check("check compares by value", [{ id: "a" }], [{ id: "a" }]);
check("check tells NaN from null", same(Number.NaN, null), false);
check("check tells Infinity from null", same(Number.POSITIVE_INFINITY, null), false);
check("check tells undefined from null", same(undefined, null), false);
check("check tells a missing key from an undefined one", same({ a: 1 }, { a: 1, b: undefined }), false);
check("check accepts NaN against NaN", same(Number.NaN, Number.NaN), true);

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
  // selectAll with a hidden shape and a locked shape: both stay out, here and through an ancestor.
  const flagged = [
    shape("a"),
    shape("hid", { hidden: true }),
    shape("lock", { locked: true }),
    shape("c"),
    shape("lg", { kind: "group", locked: true }),
    shape("lgc", { parentId: "lg" }),
    shape("fr", { kind: "frame" }),
    shape("f1", { parentId: "fr" }),
    shape("f2", { parentId: "fr", locked: true }),
    shape("f3", { parentId: "fr" }),
    shape("hf", { kind: "frame", hidden: true }),
    shape("hfc", { parentId: "hf" }),
  ];
  store.getState().load(boardOf(flagged));
  store.getState().select(["a"]);
  store.getState().selectAll();
  check("selectAll skips hidden and locked shapes", store.getState().selectedIds, ["a", "c", "fr"]);
  // The scope is the common parent of the selection: a child selected means its siblings, mixed parents means the top level.
  store.getState().select(["f1"]);
  store.getState().selectAll();
  check("selectAll with a child selected takes its siblings, not a locked one", store.getState().selectedIds, ["f1", "f3"]);
  store.getState().select(["f1", "a"]);
  store.getState().selectAll();
  check("selectAll with mixed parents takes the top level", store.getState().selectedIds, ["a", "c", "fr"]);
  store.getState().select(["lgc"]);
  store.getState().selectAll();
  check("selectAll inside a locked group finds nothing to select", store.getState().selectedIds, []);
  store.getState().select([]);
  store.getState().selectAll();
  check("selectAll with an empty selection takes the top level", store.getState().selectedIds, ["a", "c", "fr"]);

  // Undo and redo drop selected ids that no longer exist, and never bring them back.
  store.getState().load(boardOf([shape("a"), shape("b")]));
  store.getState().select(["a"]);
  store.getState().addShape(shape("n"));
  check("addShape selects the new shape", store.getState().selectedIds, ["n"]);
  store.getState().select(["a", "n"]);
  store.getState().undo();
  check("undo drops the id of a shape that is gone", store.getState().selectedIds, ["a"]);
  store.getState().redo();
  check("redo does not bring the dropped id back", [ids(), store.getState().selectedIds], [["a", "b", "n"], ["a"]]);
  store.getState().select(["a", "n"]);
  store.getState().removeSelected();
  check("removeSelected leaves nothing selected", store.getState().selectedIds, []);
  store.getState().undo();
  check("undo of a delete does not reselect", [ids(), store.getState().selectedIds], [["a", "b", "n"], []]);
  store.getState().select(["a", "b"]);
  store.getState().undo();
  check("undo of the add keeps the ids that still exist", [ids(), store.getState().selectedIds], [["a", "b"], ["a", "b"]]);
  store.getState().redo();
  check("redo keeps the selection", store.getState().selectedIds, ["a", "b"]);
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

// P4.3 geometry
{
  const EPS = 1e-6;
  const near = (label: string, actual: number[], wanted: number[]) => {
    const off = actual.length !== wanted.length || actual.some((value, index) => !(Math.abs(value - wanted[index]) <= EPS));
    if (off) {
      console.error(`${label}: expected ${JSON.stringify(wanted)} within ${EPS}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  // Raw objects, so group, locked and hidden are read exactly as the Shape type will carry them in P4.4.
  const raw = (id: string, extra: object): Shape => ({ ...shape(id), ...extra }) as Shape;
  const worldArr = (w: { cx: number; cy: number; w: number; h: number; rot: number }) => [w.cx, w.cy, w.w, w.h, w.rot];
  const rectArr = (r: { x: number; y: number; w: number; h: number } | null) => (r ? [r.x, r.y, r.w, r.h] : []);
  const SQ3 = Math.sqrt(3);

  // worldOf. Parent P: box (100,50) 200x100, rotated 90, so its center is (200,100).
  // Child C: local box (10,20) 40x20, own rotation 15, so its local center is (30,30).
  // Relative to the parent center (100,50) that is (-70,-20). Turning it 90 degrees clockwise
  // on screen maps (x,y) to (-y,x) = (20,-70). World center (220,30), total rotation 105.
  {
    const tree = [shape("p", { kind: "frame", x: 100, y: 50, w: 200, h: 100, rotation: 90 }), shape("c", { x: 10, y: 20, w: 40, h: 20, rotation: 15, parentId: "p" })];
    const world = worldOf(tree);
    near("worldOf root keeps its center and rotation", worldArr(world.get("p") ?? { cx: NaN, cy: NaN, w: NaN, h: NaN, rot: NaN }), [200, 100, 200, 100, 90]);
    near("worldOf child of a 90 degree parent", worldArr(world.get("c") ?? { cx: NaN, cy: NaN, w: NaN, h: NaN, rot: NaN }), [220, 30, 40, 20, 105]);
    const loop = [shape("x", { parentId: "y" }), shape("y", { parentId: "x" }), shape("z", { parentId: "nope", x: 5, y: 5, w: 10, h: 10 })];
    const looped = worldOf(loop);
    check("worldOf survives a parent cycle", looped.size, 3);
    near("worldOf treats a missing parent as the root", worldArr(looped.get("z") ?? { cx: NaN, cy: NaN, w: NaN, h: NaN, rot: NaN }), [10, 10, 10, 10, 0]);
    near("toWorld reads one shape", worldArr(toWorld(tree, "c")), [220, 30, 40, 20, 105]);
  }

  // worldBounds. A 100x50 box centered (200,100): rotated 90 it is 50 wide and 100 tall, so the
  // box is x 175..225, y 50..150. Rotated 45 about (0,0): the extent along each axis is
  // (100 + 50) * sin45 = 75 * sqrt(2) in both directions, so the box is centered on the origin.
  near("worldBounds with no rotation", rectArr(worldBounds({ cx: 200, cy: 100, w: 100, h: 50, rot: 0 })), [150, 75, 100, 50]);
  near("worldBounds at 90 degrees swaps the sides about the same center", rectArr(worldBounds({ cx: 200, cy: 100, w: 100, h: 50, rot: 90 })), [175, 50, 50, 100]);
  near("worldBounds at 45 degrees matches the closed form", rectArr(worldBounds({ cx: 0, cy: 0, w: 100, h: 50, rot: 45 })), [-37.5 * Math.SQRT2, -37.5 * Math.SQRT2, 75 * Math.SQRT2, 75 * Math.SQRT2]);
  near("worldBounds at 180 degrees is unchanged", rectArr(worldBounds({ cx: 200, cy: 100, w: 100, h: 50, rot: 180 })), [150, 75, 100, 50]);

  // boundsOf: a is x 0..100, y 0..60; b is x 200..300, y 100..160. The union is x 0..300, y 0..160.
  {
    const two = [shape("a"), shape("b", { x: 200, y: 100 })];
    const world = worldOf(two);
    near("boundsOf is the union", rectArr(boundsOf(["a", "b"], world)), [0, 0, 300, 160]);
    near("boundsOf skips an unknown id", rectArr(boundsOf(["b", "nope"], world)), [200, 100, 100, 60]);
    check("boundsOf of nothing is null", boundsOf([], world), null);
    check("boundsOf of only unknown ids is null", boundsOf(["nope"], world), null);
  }

  // marqueeHits. The marquee is x 100..150, y 0..50. Shape a spans x 0..100, so it only touches at x = 100.
  {
    const set = [
      shape("a"),
      raw("hid", { x: 110, y: 10, hidden: true }),
      raw("lock", { x: 120, y: 20, locked: true }),
      raw("far", { x: 400, y: 400 }),
      shape("f", { kind: "frame", x: 100, y: 0, w: 300, h: 300 }),
      shape("fc", { x: 20, y: 20, parentId: "f" }),
      raw("hg", { kind: "group", x: 110, y: 30, w: 30, h: 30, hidden: true }),
      shape("hgc", { x: 0, y: 0, w: 10, h: 10, parentId: "hg" }),
    ];
    const box = { x: 100, y: 0, w: 50, h: 50 };
    check("marqueeHits counts touching, drops hidden and locked, and stays in scope", marqueeHits(box, set, null), ["a", "f"]);
    check("marqueeHits in a scope returns only that scope's children", marqueeHits({ x: 100, y: 0, w: 300, h: 300 }, set, "f"), ["fc"]);
    check("marqueeHits drops the children of a hidden parent", marqueeHits({ x: 100, y: 0, w: 300, h: 300 }, set, "hg"), []);
    check("marqueeHits normalizes a rectangle dragged up and left", marqueeHits({ x: 150, y: 50, w: -50, h: -50 }, set, null), ["a", "f"]);
    check("marqueeHits misses a shape one unit away", marqueeHits({ x: 100.5, y: 0, w: 50, h: 50 }, [shape("a")], null), []);
    // A 100x60 box centered (50,30) rotated 90 spans x 20..80, y -20..80, so a marquee at y -15..-10 hits it.
    check("marqueeHits uses the rotated box", marqueeHits({ x: 40, y: -15, w: 10, h: 5 }, [shape("a", { rotation: 90 })], null), ["a"]);
  }

  // resolveTarget. g1 > g2 > leaf (groups); fr > fc (frame); r at the root.
  {
    const set = [raw("g1", { kind: "group" }), raw("g2", { kind: "group", parentId: "g1" }), shape("leaf", { parentId: "g2" }), shape("fr", { kind: "frame" }), shape("fc", { parentId: "fr" }), shape("r")];
    check("a click inside a group resolves to the group", resolveTarget(set, "g2", null), "g1");
    check("a click inside a group inside a group resolves to the outer one", resolveTarget(set, "leaf", null), "g1");
    check("with the outer group entered it resolves to the inner one", resolveTarget(set, "leaf", "g1"), "g2");
    check("with both groups entered it resolves to the leaf", resolveTarget(set, "leaf", "g2"), "leaf");
    check("a frame child resolves to itself", resolveTarget(set, "fc", null), "fc");
    check("a root shape resolves to itself", resolveTarget(set, "r", null), "r");
    check("an unknown id comes back unchanged", resolveTarget(set, "nope", null), "nope");
    check("a cycle does not hang resolveTarget", resolveTarget([shape("x", { parentId: "y" }), shape("y", { parentId: "x" })], "x", null), "x");
  }

  // scopeOf
  {
    const set = [shape("fr", { kind: "frame" }), shape("a", { parentId: "fr" }), shape("b", { parentId: "fr" }), shape("c"), shape("d", { parentId: "other" })];
    check("scopeOf a common parent", scopeOf(["a", "b"], set), "fr");
    check("scopeOf one child", scopeOf(["a"], set), "fr");
    check("scopeOf mixed parents is null", scopeOf(["a", "c"], set), null);
    check("scopeOf two roots is null", scopeOf(["c", "fr"], set), null);
    check("scopeOf empty is null", scopeOf([], set), null);
    check("scopeOf a child of a missing parent is the root", scopeOf(["d"], set), null);
  }

  // Reparent round trip. F: box (100,50) 400x300, rotated 30, center (300,200).
  // c2: local box (250,200) 60x60, center (280,230), so relative to F's center (200,150) it is (80,80).
  // Turning 30 degrees clockwise: x' = 80 cos30 - 80 sin30 = 40 sqrt(3) - 40, y' = 80 sin30 + 80 cos30 = 40 + 40 sqrt(3).
  // World center (300 + 40 (sqrt(3) - 1), 200 + 40 (1 + sqrt(3))), total rotation 30. Dropped at the root,
  // its top-left is that center minus (30,30), and its rotation is 30.
  {
    const frame = shape("f", { kind: "frame", x: 100, y: 50, w: 400, h: 300, rotation: 30 });
    const c1 = shape("c1", { x: 20, y: 30, w: 80, h: 40, rotation: 10, parentId: "f" });
    const c2 = shape("c2", { x: 250, y: 200, w: 60, h: 60, parentId: "f" });
    const tree = [frame, c1, c2];
    const w2 = toWorld(tree, "c2");
    near("toWorld c2 in a 30 degree frame", worldArr(w2), [300 + 40 * (SQ3 - 1), 200 + 40 * (1 + SQ3), 60, 60, 30]);
    const atRoot = toLocal(null, w2, { w: 60, h: 60 });
    near("toLocal with no parent is the top-left and the world rotation", [atRoot.x, atRoot.y, atRoot.rotation], [300 + 40 * (SQ3 - 1) - 30, 200 + 40 * (1 + SQ3) - 30, 30]);
    for (const original of [c1, c2]) {
      const world = toWorld(tree, original.id);
      const out = toLocal(null, world, { w: original.w, h: original.h });
      const moved: Shape = { ...original, parentId: undefined, x: out.x, y: out.y, rotation: out.rotation };
      const rootWorld = toWorld([frame, moved], original.id);
      near(`reparenting ${original.id} to the root keeps its world box`, worldArr(rootWorld), worldArr(world));
      const back = toLocal(toWorld(tree, "f"), rootWorld, { w: original.w, h: original.h });
      near(`reparenting ${original.id} back returns x, y and rotation`, [back.x, back.y, back.rotation], [original.x, original.y, original.rotation ?? 0]);
    }
  }

  // worldDeltaToLocal. Under a parent rotated 90 clockwise, the local +x axis points down the screen
  // and the local +y axis points left. A world move of (10,0) is local (0,-10); a world move of (0,10) is local (10,0).
  {
    const set = [shape("p", { kind: "frame", rotation: 90 }), shape("c", { parentId: "p" }), shape("r")];
    const a = worldDeltaToLocal(set, "c", 10, 0);
    near("worldDeltaToLocal sideways under a 90 degree parent", [a.dx, a.dy], [0, -10]);
    const b = worldDeltaToLocal(set, "c", 0, 10);
    near("worldDeltaToLocal down under a 90 degree parent", [b.dx, b.dy], [10, 0]);
    const root = worldDeltaToLocal(set, "r", 7, -3);
    near("worldDeltaToLocal at the root is the same vector", [root.dx, root.dy], [7, -3]);
    // 90 inside 90 is a half turn, so the local vector is the world vector reversed.
    const deep = [shape("g", { kind: "frame", rotation: 90 }), shape("p2", { kind: "frame", rotation: 90, parentId: "g" }), shape("c", { parentId: "p2" })];
    const d = worldDeltaToLocal(deep, "c", 10, 4);
    near("worldDeltaToLocal through two rotated parents", [d.dx, d.dy], [-10, -4]);
  }

  // canvasLayout. Freeform is one canvas whatever the view; Slides is the grid or one open slide.
  check("canvasLayout", [canvasLayout("freeform", GRID), canvasLayout("freeform", { kind: "slide", id: "f1" }), canvasLayout("slides", GRID), canvasLayout("slides", { kind: "slide", id: "f1" })], ["free", "free", "grid", "slide"]);

  // fitCamera. The seed board is 7120 wide. In an 870 stage with 24 padding the room is 870 - 48 = 822,
  // so the zoom is 822 / 7120 = 0.11545. The 0.25 minimum of the old clamp would have changed it; the 0.05 minimum does not.
  // Centering: stage center 435 = x + 3560 z, so x = 435 - 411 = 24. Height 400 * z = 46.18, so y = 300 - 23.09.
  {
    const seed = { x: 0, y: 0, w: 7120, h: 400 };
    const cam = fitCamera(seed, { w: 870, h: 600 }, 24, 0.05, 4);
    near("fitCamera seed board zoom", [cam.z], [822 / 7120]);
    check("fitCamera seed board zoom is about 0.12", Math.abs(cam.z - 0.12) < 0.01, true);
    near("fitCamera centers the bounds", [cam.x, cam.y], [24, 300 - 200 * (822 / 7120)]);
    near("fitCamera of the seed board is no longer clamped by the default minimum", [fitCamera(seed, { w: 870, h: 600 }, 24).z], [822 / 7120]);
    near("fitCamera clamps a huge rectangle to the minimum", [fitCamera({ x: 0, y: 0, w: 100000, h: 400 }, { w: 870, h: 600 }, 24).z], [MIN_ZOOM]);
    near("fitCamera clamps a tiny rectangle to the maximum", [fitCamera({ x: 0, y: 0, w: 10, h: 10 }, { w: 870, h: 600 }, 24).z], [MAX_ZOOM]);
    near("fitCamera allows a wider maximum", [fitCamera({ x: 0, y: 0, w: 10, h: 10 }, { w: 870, h: 600 }, 24, 0.05, 4).z], [4]);
    const tall = fitCamera({ x: 100, y: 200, w: 400, h: 1000 }, { w: 800, h: 600 }, 50);
    // Height rules: (600 - 100) / 1000 = 0.5. Center (300,700): x = 400 - 300 * 0.5 = 250, y = 300 - 700 * 0.5 = -50.
    near("fitCamera is limited by the tighter side", [tall.z, tall.x, tall.y], [0.5, 250, -50]);
    const empty = fitCamera({ x: 0, y: 0, w: 0, h: 0 }, { w: 870, h: 600 }, 24);
    near("fitCamera of an empty rectangle is zoom 1 on its center", [empty.z, empty.x, empty.y], [1, 435, 300]);
  }
}

// P4.3 carried: rotations that are not round
{
  const near = (label: string, actual: number[], wanted: number[]) => {
    if (actual.length !== wanted.length || actual.some((value, index) => !(Math.abs(value - wanted[index]) <= 1e-6))) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  check("normalizeDeg never returns 360", [normalizeDeg(359.96), normalizeDeg(-0.04), normalizeDeg(360), normalizeDeg(720.04)], [0, 0, 0, 0]);
  check("normalizeDeg wraps and rounds to a tenth", [normalizeDeg(390), normalizeDeg(-90), normalizeDeg(17.34), normalizeDeg(Number.NaN)], [30, 270, 17.3, 0]);

  // A 100x100 frame rotated 12.7 holds a 20x20 child at (10,10) rotated 17.3. The child's center sits (-30,-30) from the frame's center (50,50).
  const frame = shape("f", { kind: "frame", w: 100, h: 100, rotation: 12.7 });
  const child = shape("c", { x: 10, y: 10, w: 20, h: 20, rotation: 17.3, parentId: "f" });
  const turn = (12.7 * Math.PI) / 180;
  const at = toWorld([frame, child], "c");
  near(
    "a 17.3 degree child in a 12.7 degree frame",
    [at.cx, at.cy, at.rot],
    [50 + -30 * Math.cos(turn) + 30 * Math.sin(turn), 50 + -30 * Math.sin(turn) + -30 * Math.cos(turn), 30],
  );
  const back = toLocal(toWorld([frame, child], "f"), at, { w: 20, h: 20 });
  near("toLocal gives the 17.3 degree child its numbers back", [back.x, back.y, back.rotation], [10, 10, 17.3]);

  // 300 plus 90 is 390, which is a 30 degree turn.
  const deep = toWorld([shape("p", { kind: "frame", w: 100, h: 100, rotation: 300 }), shape("k", { w: 20, h: 20, parentId: "p", rotation: 90 })], "k");
  near("a 90 degree child in a 300 degree parent wraps past 360", [deep.rot], [30]);
}

// P4.4 model
{
  const near = (label: string, actual: number[], wanted: number[]) => {
    if (actual.length !== wanted.length || actual.some((value, index) => !(Math.abs(value - wanted[index]) <= 1e-6))) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  const box = (set: Shape[], id: string) => {
    const found = set.find((item) => item.id === id);
    return found ? [found.x, found.y, found.w, found.h] : [];
  };
  const worlds = (set: Shape[], wanted: string[]) => wanted.flatMap((id) => {
    const entry = toWorld(set, id);
    return [entry.cx, entry.cy, entry.w, entry.h, entry.rot];
  });

  // fitGroupBounds: children c1 (10,20,40,20) and c2 (100,60,50,30) span x 10..150 and y 20..90, so the group
  // becomes (110,70) 140x70 and the children shift by (-10,-20). Nothing moves in the world.
  {
    const set = [shape("g", { kind: "group", x: 100, y: 50, w: 200, h: 100 }), shape("c1", { x: 10, y: 20, w: 40, h: 20, parentId: "g" }), shape("c2", { x: 100, y: 60, w: 50, h: 30, parentId: "g" })];
    const fit = fitGroupBounds(set, "g");
    near("fitGroupBounds hugs the children", box(fit, "g"), [110, 70, 140, 70]);
    near("fitGroupBounds shifts the children", [...box(fit, "c1"), ...box(fit, "c2")], [0, 0, 40, 20, 90, 40, 50, 30]);
    near("fitGroupBounds keeps every world position", worlds(fit, ["c1", "c2"]), worlds(set, ["c1", "c2"]));
    check("fitGroupBounds does not touch the input", box(set, "g"), [100, 50, 200, 100]);
    check("fitGroupBounds on a fitted group returns the same array", fitGroupBounds(fit, "g") === fit, true);
    check("fitGroupBounds on a rect or an unknown id returns the same array", [fitGroupBounds(set, "c1") === set, fitGroupBounds(set, "nope") === set], [true, true]);
    check("fitGroupBounds on an empty group returns the same array", fitGroupBounds([shape("e", { kind: "group" })], "e").length, 1);
  }
  // A rotated group (90, box (100,50) 200x100, center (200,100)) with one child at (10,20) 40x20. The child's center
  // is (-70,-20) from the group's center; turned 90 degrees it is (20,-70), so the world center is (220,30).
  // After the fit the group is 40x20 centered there: x 200, y 20.
  {
    const set = [shape("g", { kind: "group", x: 100, y: 50, w: 200, h: 100, rotation: 90 }), shape("c", { x: 10, y: 20, w: 40, h: 20, parentId: "g" })];
    const fit = fitGroupBounds(set, "g");
    near("fitGroupBounds keeps the world position of a rotated group", box(fit, "g"), [200, 20, 40, 20]);
    near("fitGroupBounds moves the child to the group's corner", box(fit, "c"), [0, 0, 40, 20]);
    near("fitGroupBounds leaves a rotated group's child where it was in the world", worlds(fit, ["c"]), worlds(set, ["c"]));
    check("fitGroupBounds keeps the group's rotation", fit.find((item) => item.id === "g")?.rotation, 90);
  }
  // A rotated child: 100x40 at (50,50), turned 90 about its center (100,70), covers x 80..120 and y 20..120.
  {
    const set = [shape("g", { kind: "group", x: 0, y: 0, w: 300, h: 300 }), shape("c", { x: 50, y: 50, w: 100, h: 40, rotation: 90, parentId: "g" })];
    const fit = fitGroupBounds(set, "g");
    near("fitGroupBounds uses the rotated child's box", box(fit, "g"), [80, 20, 40, 100]);
    near("fitGroupBounds places a rotated child", box(fit, "c"), [-30, 30, 100, 40]);
    near("fitGroupBounds keeps a rotated child in place", worlds(fit, ["c"]), worlds(set, ["c"]));
  }
  // Nested groups fit from the inside out, and a board without groups comes back as the same array.
  {
    const set = [
      shape("og", { kind: "group", x: 0, y: 0, w: 500, h: 500 }),
      shape("ig", { kind: "group", x: 100, y: 100, w: 300, h: 300, parentId: "og" }),
      shape("leaf", { x: 20, y: 30, w: 50, h: 40, parentId: "ig" }),
    ];
    const fit = fitAllGroups(set);
    // The inner group is fitted first, to (120,130) 50x40. The outer group then hugs it and the inner group moves to its corner.
    near("fitAllGroups fits the outer group around the inner one", box(fit, "og"), [120, 130, 50, 40]);
    near("fitAllGroups leaves the inner group at the outer group's corner", box(fit, "ig"), [0, 0, 50, 40]);
    near("fitAllGroups leaves the leaf at the inner group's corner", box(fit, "leaf"), [0, 0, 50, 40]);
    near("fitAllGroups keeps the leaf's world box", worlds(fit, ["leaf"]), worlds(set, ["leaf"]));
    check("fitAllGroups is stable", fitAllGroups(fit) === fit, true);
    const plain = [shape("a"), shape("b")];
    check("fitAllGroups without groups returns the same array", fitAllGroups(plain) === plain, true);
  }

  // isLocked and isHidden inherit from ancestors, and one does not imply the other.
  {
    const set = [
      shape("lg", { kind: "group", locked: true }),
      shape("lc", { parentId: "lg" }),
      shape("lgc", { kind: "group", parentId: "lg" }),
      shape("lgcc", { parentId: "lgc" }),
      shape("hf", { kind: "frame", hidden: true }),
      shape("hc", { parentId: "hf" }),
      shape("free"),
    ];
    check("isLocked on the locked shape", isLocked(set, "lg"), true);
    check("isLocked inherits from a parent and a grandparent", [isLocked(set, "lc"), isLocked(set, "lgcc")], [true, true]);
    check("isLocked is false for a free shape, a hidden one and an unknown id", [isLocked(set, "free"), isLocked(set, "hc"), isLocked(set, "nope")], [false, false, false]);
    check("isHidden inherits from a parent", [isHidden(set, "hf"), isHidden(set, "hc")], [true, true]);
    check("isHidden is false for a free shape, a locked one and an unknown id", [isHidden(set, "free"), isHidden(set, "lc"), isHidden(set, "nope")], [false, false, false]);
    check("visibleShapes drops hidden shapes and their descendants, in order", visibleShapes(set).map((item) => item.id), ["lg", "lc", "lgc", "lgcc", "free"]);
    check("visibleShapes with nothing hidden is every shape", visibleShapes([shape("a"), shape("b")]).length, 2);
  }

  // The store keeps a group's box in step with its children after an edit.
  {
    const store = useSpace;
    store.getState().load(boardOf([shape("g", { kind: "group", x: 0, y: 0, w: 100, h: 60 }), shape("c", { x: 0, y: 0, w: 100, h: 60, parentId: "g" })]));
    store.getState().commit((draft) => ({ ...draft, shapes: draft.shapes.map((item) => (item.id === "c" ? { ...item, w: 160 } : item)) }));
    const group = store.getState().board?.shapes.find((item) => item.id === "g");
    check("a child edit refits the group in the same step", [group?.w, store.getState().past.length], [160, 1]);
    store.getState().undo();
    check("undo puts the group back with the child", [store.getState().board?.shapes.find((item) => item.id === "g")?.w, store.getState().board?.shapes.find((item) => item.id === "c")?.w], [100, 100]);
    store.getState().load(boardOf([shape("a", { locked: true }), shape("b")]));
    store.getState().select(["a", "b"]);
    store.getState().removeSelected();
    check("removeSelected leaves a locked shape alone", ids(), ["a"]);
  }
}

// Review fixes
{
  const store = useSpace;
  const state = () => store.getState();
  // removeSelected: a parent that holds a locked child is not deleted, so the locked child is not deleted through it.
  store.getState().load(boardOf([shape("g", { kind: "group" }), shape("c", { parentId: "g", locked: true }), shape("d", { parentId: "g" }), shape("z")]));
  store.getState().select(["g", "z"]);
  store.getState().removeSelected();
  check("removeSelected keeps an ancestor of a locked shape, with its children", ids(), ["g", "c", "d"]);

  // endGesture records no step when the content ends up equal by value.
  store.getState().load(boardOf([shape("a"), shape("b")]));
  const before = { title: "T", mode: "freeform" as const, shapes: state().board!.shapes, log: [] };
  state().beginGesture();
  state().patch("a", { x: 30 });
  state().patch("a", { x: 0 });
  state().endGesture(before);
  check("a gesture that ends where it began records no step", state().past.length, 0);

  // discard records no step when the saved copy equals the content by value but is another object.
  store.getState().load(boardOf([shape("a")]));
  const copy = JSON.parse(JSON.stringify({ title: state().board!.title, mode: state().board!.mode, shapes: state().board!.shapes, log: state().board!.log })) as Draft;
  state().markSaved(copy);
  state().discard();
  check("discard of equal content records no step", state().past.length, 0);

  // load bumps the epoch a gesture compares against.
  const epoch = state().epoch;
  state().load(boardOf([shape("a")]));
  check("load bumps the store epoch", state().epoch, epoch + 1);

  // The save queue keeps running after a task throws.
  const order: string[] = [];
  let chain = Promise.resolve();
  chain = enqueue(chain, async () => { throw new Error("boom"); }, () => order.push("failed"));
  chain = enqueue(chain, async () => { order.push("second"); }, () => order.push("failed2"));
  void chain.then(() => {
    check("a throwing save does not stop the next one", order, ["failed", "second"]);
    console.log("space ok");
  });
}

// P4.5 camera
{
  const near = (label: string, actual: number[], wanted: number[]) => {
    if (actual.length !== wanted.length || actual.some((value, index) => !(Math.abs(value - wanted[index]) <= 1e-6))) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  check("the zoom clamp is 5% to 400%", [MIN_ZOOM, MAX_ZOOM], [0.05, 4]);
  check("fitCamera clamps to the new limits by default", [fitCamera({ x: 0, y: 0, w: 1e6, h: 1e6 }, { w: 800, h: 600 }, 0).z, fitCamera({ x: 0, y: 0, w: 1, h: 1 }, { w: 800, h: 600 }, 0).z], [0.05, 4]);

  // The seed layout: ten Slides frames, 7120 wide. Fit all of a Freeform copy, then of one open slide.
  const frames = Array.from({ length: 10 }, (_, index) => shape(`f${index}`, { kind: "frame", x: index * 700, y: index % 2 ? 500 : 0, w: 640, h: 360 }));
  const store = useSpace;
  const view = { w: 1000, h: 700 };
  const covers = (label: string, cam: { x: number; y: number; z: number }, box: { x: number; y: number; w: number; h: number }) => {
    const left = box.x * cam.z + cam.x;
    const top = box.y * cam.z + cam.y;
    const right = (box.x + box.w) * cam.z + cam.x;
    const bottom = (box.y + box.h) * cam.z + cam.y;
    check(`${label} keeps the bounds inside the viewport`, [left >= FIT_PADDING - 1e-6, top >= FIT_PADDING - 1e-6, right <= view.w - FIT_PADDING + 1e-6, bottom <= view.h - FIT_PADDING + 1e-6], [true, true, true, true]);
  };

  store.getState().load(boardOf(frames));
  store.getState().setViewport(view);
  store.getState().fitAll();
  const all = store.getState().camera;
  covers("fitAll on the seed layout", all, { x: 0, y: 0, w: 6940, h: 860 });
  near("fitAll zoom is the tighter side", [all.z], [(view.w - FIT_PADDING * 2) / 6940]);
  near("fitAll centers the bounds", [(3470 * all.z + all.x), (430 * all.z + all.y)], [view.w / 2, view.h / 2]);

  store.getState().load(boardOf(frames, "slides"));
  store.getState().setViewport(view);
  store.getState().fitAll();
  check("fitAll on the Slides grid leaves the camera", store.getState().camera, all);
  store.getState().openSlide("f3");
  store.getState().setCamera({ x: 1, y: 2, z: 0.5 });
  store.getState().fitAll();
  covers("fitAll in an open slide fits its stored box", store.getState().camera, { x: 2100, y: 500, w: 640, h: 360 });
  near("fitAll in an open slide centers it", [2420 * store.getState().camera.z + store.getState().camera.x, 680 * store.getState().camera.z + store.getState().camera.y], [view.w / 2, view.h / 2]);

  store.getState().load(boardOf([shape("a"), shape("b", { x: 400, y: 300 })]));
  store.getState().setViewport(view);
  store.getState().select([]);
  store.getState().setCamera({ x: 7, y: 9, z: 0.5 });
  store.getState().fitSelection();
  check("fitSelection with nothing selected leaves the camera", store.getState().camera, { x: 7, y: 9, z: 0.5 });
  store.getState().select(["b"]);
  store.getState().fitSelection();
  covers("fitSelection", store.getState().camera, { x: 400, y: 300, w: 100, h: 60 });
  near("fitSelection centers the shape", [450 * store.getState().camera.z + store.getState().camera.x, 330 * store.getState().camera.z + store.getState().camera.y], [view.w / 2, view.h / 2]);

  // zoomBy keeps the world point under the pointer fixed, and zoomTo(100) is a zoom of exactly 1.
  store.getState().setCamera({ x: 120, y: -40, z: 0.8 });
  const at = { x: 300, y: 200 };
  const world = { x: (at.x - 120) / 0.8, y: (at.y + 40) / 0.8 };
  store.getState().zoomBy(1.25, at);
  const zoomed = store.getState().camera;
  near("zoomBy zooms by the factor", [zoomed.z], [1]);
  near("zoomBy keeps the point under the pointer fixed", [world.x * zoomed.z + zoomed.x, world.y * zoomed.z + zoomed.y], [at.x, at.y]);
  store.getState().zoomBy(1.25);
  const centered = store.getState().camera;
  near("zoomBy with no point keeps the viewport center fixed", [(view.w / 2 - zoomed.x) / zoomed.z * centered.z + centered.x, (view.h / 2 - zoomed.y) / zoomed.z * centered.z + centered.y], [view.w / 2, view.h / 2]);
  store.getState().zoomTo(100);
  check("zoomTo(100) is zoom 1", store.getState().camera.z, 1);
  for (let step = 0; step < 40; step += 1) store.getState().zoomBy(1.25);
  check("zoomBy stops at the maximum", store.getState().camera.z, MAX_ZOOM);
  for (let step = 0; step < 80; step += 1) store.getState().zoomBy(1 / 1.25);
  check("zoomBy stops at the minimum", store.getState().camera.z, MIN_ZOOM);

  // The camera is not content: no dirty state, no history, no board.
  store.getState().load(boardOf([shape("a")]));
  store.getState().setViewport(view);
  store.getState().zoomBy(1.25);
  store.getState().fitAll();
  store.getState().setCamera({ x: 1, y: 2, z: 3 });
  check("the camera never makes the board dirty or adds history", [selectUnsynced(store.getState()), selectUnsaved(store.getState()), store.getState().past.length], [false, false, 0]);
  check("the camera is not part of the board", "camera" in (store.getState().board ?? {}), false);
}

// P4.6 keys
{
  const keysList = shortcuts.map((row) => row.keys);
  check("the shortcut table has no duplicate keys", keysList.filter((value, index) => keysList.indexOf(value) !== index), []);
  const idsList = shortcuts.map((row) => row.id);
  check("the shortcut table has no duplicate ids", idsList.filter((value, index) => idsList.indexOf(value) !== index), []);
  check("every row has a label and a group", shortcuts.filter((row) => !row.label || !row.group).length, 0);
  check("the tools are V F R O T P C H", shortcuts.filter((row) => row.id.startsWith("tool-")).map((row) => row.keys), ["V", "F", "R", "O", "T", "P", "C", "H"]);
  check("the camera keys come from the same table", ["fit-all", "fit-selection", "zoom-100", "zoom-in", "zoom-out"].map((id) => shortcuts.find((row) => row.id === id)?.keys), ["Shift+1", "Shift+2", "Mod+0", "Mod+=", "Mod+-"]);

  // Every id is handled: the dispatcher throws on one it does not know.
  const store = useSpace;
  store.getState().load(boardOf([shape("a"), shape("b", { x: 200 })]));
  store.getState().setViewport({ w: 800, h: 600 });
  let saves = 0;
  const fake = { preventDefault() {}, shiftKey: false, key: "", code: "", repeat: false, target: null } as unknown as KeyboardEvent;
  for (const row of shortcuts) runShortcut(row.id, fake, { onSave: () => { saves += 1; }, notify: () => {} });
  check("every shortcut id is handled", saves, 1);

  // Matching: tool keys by `event.key`, never with a modifier; digits by `event.code`.
  const press = (init: Partial<KeyboardEvent>) => shortcutFor({ key: "", code: "", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...init } as KeyboardEvent);
  check("v is the select tool", press({ key: "v" }), "tool-select");
  check("caps lock V is still the select tool", press({ key: "V" }), "tool-select");
  check("Shift+R is no tool key", press({ key: "R", shiftKey: true }), null);
  check("Ctrl+V is paste, never the select tool", press({ key: "v", ctrlKey: true }), "paste");
  check("Ctrl+B is no tool key", press({ key: "b", ctrlKey: true }), null);
  check("Alt+F is no tool key", press({ key: "f", altKey: true }), null);
  check("Shift+1 by code", press({ key: "!", code: "Digit1", shiftKey: true }), "fit-all");
  check("plain 1 is nothing", press({ key: "1", code: "Digit1" }), null);
  check("Cmd+Shift+Z is redo", press({ key: "z", code: "KeyZ", metaKey: true, shiftKey: true }), "redo");
  check("Ctrl+Z is undo", press({ key: "z", code: "KeyZ", ctrlKey: true }), "undo");
  check("Cmd+Plus is zoom in", press({ key: "+", code: "Equal", metaKey: true, shiftKey: true }), "zoom-in");
  check("Backspace deletes", press({ key: "Backspace" }), "delete");
  check("Space holds the hand", press({ key: " " }), "pan-hold");
  check("an arrow nudges, with Shift it nudges by ten", [press({ key: "ArrowUp" }), press({ key: "ArrowUp", shiftKey: true })], ["nudge", "nudge-large"]);

  // Labels: ⌘ on macOS, Ctrl elsewhere.
  check("modifier labels on macOS", formatKeys("Mod+Shift+Z", true), "⌘⇧Z");
  check("modifier labels elsewhere", formatKeys("Mod+Shift+Z", false), "Ctrl+Shift+Z");
  check("a lone key is shown as it is", formatKeys("V", true), "V");
}

// P4.7 draw
{
  const line = [0, 1, 2, 3, 4].map((step) => ({ x: step * 10, y: step * 5 }));
  check("simplifyStroke drops collinear points and keeps both endpoints", simplifyStroke(line, 0.5), [line[0], line[4]]);
  const bend = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 20, y: 20 }];
  check("simplifyStroke keeps the corner", simplifyStroke(bend, 0.5), [bend[0], bend[2], bend[4]]);
  check("simplifyStroke keeps a loop that ends where it began", simplifyStroke([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 0 }], 0.5).length, 3);
  check("simplifyStroke leaves one or two points alone", [simplifyStroke([{ x: 1, y: 1 }], 1).length, simplifyStroke([{ x: 1, y: 1 }, { x: 2, y: 2 }], 1).length], [1, 2]);
  check("simplifyStroke with a wide tolerance still keeps the endpoints", simplifyStroke(bend, 100), [bend[0], bend[4]]);

  const curve = [{ x: 100, y: 50 }, { x: 140, y: 20 }, { x: 180, y: 80 }, { x: 160, y: 120 }];
  const made = strokeToShape(curve, 4);
  check("strokeToShape yields a box containing every point", curve.every((p) => p.x >= made.x && p.x <= made.x + made.w && p.y >= made.y && p.y <= made.y + made.h), true);
  check("strokeToShape adds the line width around the bounds", [made.x, made.y, made.w, made.h], [98, 18, 84, 104]);
  check("strokeToShape stores the points relative to the box", made.points.map((p) => ({ x: made.x + p.x, y: made.y + p.y })), curve);
  const flat = strokeToShape([{ x: 10, y: 10 }, { x: 60, y: 10 }], 4);
  check("a flat line still has the line width as its height", [flat.h, flat.points.every((p) => p.y === 2)], [4, true]);
  check("strokeExtent is the points plus half the width", strokeExtent(made.points, 4), { w: 84, h: 104 });
}

// P4.10 clone
{
  const near = (label: string, actual: number[], wanted: number[]) => {
    if (actual.length !== wanted.length || actual.some((value, index) => !(Math.abs(value - wanted[index]) <= 1e-6))) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  const counter = () => {
    let n = 0;
    return () => `n${(n += 1)}`;
  };
  const place = (set: Shape[], id: string) => {
    const entry = toWorld(set, id);
    return [entry.cx, entry.cy, entry.w, entry.h, entry.rot];
  };
  const tree = [
    shape("f", { kind: "frame", x: 100, y: 50, w: 300, h: 200, fill: "#ffffff" }),
    shape("f-text", { kind: "text", parentId: "f", x: 10, y: 20, w: 100, h: 30, text: "Hello" }),
    shape("r", { x: 500, y: 40 }),
    shape("n1", { x: 700 }),
  ];

  // Ids are all new, unique, and skip the ones the board already has (n1 is taken).
  const made = cloneSubtrees(tree, ["f"], { offset: { x: 10, y: 10 }, parentId: null, newId: counter() });
  check("a frame with a text child clones to two shapes", made.length, 2);
  check("clone ids are new and unique", made.map((item) => item.id), ["n2", "n3"]);
  check("clone ids never collide with the board", made.some((item) => tree.some((old) => old.id === item.id)), false);
  check("the text child points at the new frame", [made[1]?.parentId, made[0]?.parentId], [made[0]?.id, undefined]);
  check("the clone is one child, not two", made.filter((item) => item.parentId === made[0]?.id).length, 1);
  near("the root moves by the offset", [made[0]?.x ?? NaN, made[0]?.y ?? NaN], [110, 60]);
  near("the child keeps its local box", [made[1]?.x ?? NaN, made[1]?.y ?? NaN, made[1]?.w ?? NaN, made[1]?.h ?? NaN], [10, 20, 100, 30]);
  check("the input board is not touched", tree.map((item) => [item.id, item.x, item.y]), [["f", 100, 50], ["f-text", 10, 20], ["r", 500, 40], ["n1", 700, 0]]);

  // A descendant listed with its parent is not cloned twice.
  check("a selected child under a selected frame clones once", cloneSubtrees(tree, ["f", "f-text"], { offset: { x: 0, y: 0 }, parentId: null, newId: counter() }).length, 2);
  check("an unknown id clones nothing", cloneSubtrees(tree, ["nope"], { offset: { x: 0, y: 0 }, parentId: null, newId: counter() }), []);

  // A child alone becomes a top-level shape at its world position plus the offset.
  const alone = cloneSubtrees(tree, ["f-text"], { offset: { x: 10, y: 10 }, parentId: null, newId: counter() });
  check("a lone child lands at the top level", [alone.length, alone[0]?.parentId], [1, undefined]);
  near("a lone child keeps its world position, plus the offset", [alone[0]?.x ?? NaN, alone[0]?.y ?? NaN], [120, 80]);

  // A rotated parent: world position and rotation survive a clone to the top level and into another parent.
  const turned = [shape("p", { kind: "frame", x: 100, y: 50, w: 300, h: 200, rotation: 90 }), shape("k", { kind: "text", parentId: "p", x: 10, y: 20, w: 100, h: 30, rotation: 15 }), shape("q", { x: 600, y: 300, w: 80, h: 40, rotation: 30 })];
  const out = cloneSubtrees(turned, ["k"], { offset: { x: 0, y: 0 }, parentId: null, newId: counter() });
  near("a child of a rotated parent keeps its world box and rotation at the top level", place([...turned, ...out], out[0]?.id ?? ""), place(turned, "k"));
  const into = cloneSubtrees(turned, ["q"], { offset: { x: 0, y: 0 }, parentId: "p", newId: counter() });
  check("a clone into a parent points at it", into[0]?.parentId, "p");
  near("a clone into a rotated parent keeps its world box and rotation", place([...turned, ...into], into[0]?.id ?? ""), place(turned, "q"));
  const shifted = cloneSubtrees(turned, ["q"], { offset: { x: 10, y: 20 }, parentId: "p", newId: counter() });
  const [qx, qy, qw, qh, qr] = place(turned, "q");
  near("the offset is in world pixels even inside a rotated parent", place([...turned, ...shifted], shifted[0]?.id ?? ""), [qx + 10, qy + 20, qw, qh, qr]);
  check("a missing parent makes a top-level clone", cloneSubtrees(tree, ["r"], { offset: { x: 0, y: 0 }, parentId: "gone", newId: counter() })[0]?.parentId, undefined);

  // locked and hidden stay as the originals had them, children too.
  const flagged = [shape("lf", { kind: "frame", locked: true, hidden: true }), shape("lc", { parentId: "lf", locked: true }), shape("free")];
  const flags = cloneSubtrees(flagged, ["lf"], { offset: { x: 10, y: 10 }, parentId: null, newId: counter() });
  check("locked and hidden are carried to every clone", flags.map((item) => [item.locked, item.hidden]), [[true, true], [true, undefined]]);
  check("a free shape stays free", cloneSubtrees(flagged, ["free"], { offset: { x: 0, y: 0 }, parentId: null, newId: counter() }).map((item) => [item.locked, item.hidden]), [[undefined, undefined]]);

  // The four keys come from the one table, by chord only.
  const chord = (init: Partial<KeyboardEvent>) => shortcutFor({ key: "", code: "", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...init } as KeyboardEvent);
  check("the clipboard chords", [chord({ key: "c", metaKey: true }), chord({ key: "x", ctrlKey: true }), chord({ key: "v", metaKey: true }), chord({ key: "d", metaKey: true })], ["copy", "cut", "paste", "duplicate"]);
  check("plain c is still the Comment tool, and d is nothing", [chord({ key: "c" }), chord({ key: "d" })], ["tool-comment", null]);
  check("the chords show as ⌘C ⌘X ⌘V ⌘D", ["copy", "cut", "paste", "duplicate"].map((id) => formatKeys(shortcuts.find((row) => row.id === id)?.keys ?? "", true)), ["⌘C", "⌘X", "⌘V", "⌘D"]);

  // The store side: copy, paste (+10 each time), duplicate, cut.
  const store = useSpace;
  const clip = useSpaceClipboard;
  // The P4.6 block above ran every shortcut, copy included.
  clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
  const first = () => store.getState().board?.shapes ?? [];
  const added = (before: Shape[]) => first().filter((item) => !before.some((old) => old.id === item.id));
  store.getState().load(boardOf([shape("a", { x: 100, y: 50 }), shape("b", { x: 300, y: 50 }), shape("lock", { x: 500, y: 50, locked: true })]));
  check("an empty clipboard pastes nothing", [pasteClipboard(), first().length], ["nothing", 3]);
  store.getState().select(["a"]);
  check("copy reports done and leaves the board alone", [copySelection(), first().length, store.getState().past.length], ["done", 3, 0]);
  const xs: number[] = [];
  for (let paste = 1; paste <= 3; paste += 1) {
    const before = first();
    check(`paste ${paste} is done`, pasteClipboard(), "done");
    const fresh = added(before);
    check(`paste ${paste} adds one shape and selects it`, [fresh.length, store.getState().selectedIds], [1, fresh.map((item) => item.id)]);
    xs.push(fresh[0]?.x ?? NaN);
  }
  check("repeated pastes land 10, 20 and 30 from the original", xs, [110, 120, 130]);
  check("each paste is one history step", store.getState().past.length, 3);
  check("pasted ids are unique", new Set(ids()).size, ids()?.length);
  store.getState().undo();
  check("undo takes the last paste away", first().length, 5);

  // A new copy restarts the count.
  store.getState().select(["b"]);
  copySelection();
  const beforeB = first();
  pasteClipboard();
  check("a new copy restarts at 10", added(beforeB)[0]?.x, 310);

  // The clipboard outlives a board switch and is not part of the board.
  store.getState().load({ ...boardOf([shape("z", { x: 20, y: 30 })]), id: "b2" });
  check("the clipboard survives loading another board", clip.getState().roots.length, 1);
  check("the clipboard is not part of the board", "clipboard" in (store.getState().board ?? {}), false);
  const beforeZ = first();
  pasteClipboard();
  const pasted = added(beforeZ);
  check("paste on another board keeps the world position, plus the next offset", [pasted[0]?.x, pasted[0]?.y], [320, 70]);

  // Duplicate stays in the parent, +10, selects the copy, and leaves the clipboard and the paste count alone.
  store.getState().load(boardOf([shape("f", { kind: "frame", x: 100, y: 50, w: 300, h: 200 }), shape("t", { kind: "text", parentId: "f", x: 10, y: 20, w: 100, h: 30 })]));
  store.getState().select(["t"]);
  const beforeDup = first();
  check("duplicate is done", duplicateSelection(), "done");
  const dup = added(beforeDup);
  check("a duplicated child stays in its parent, 10 px along", [dup.length, dup[0]?.parentId, dup[0]?.x, dup[0]?.y], [1, "f", 20, 30]);
  check("the duplicate is selected", store.getState().selectedIds, [dup[0]?.id]);
  check("duplicate is one history step", store.getState().past.length, 1);

  // Cut: copies, removes, one step; a locked shape is not cut and the clipboard keeps what it had.
  store.getState().load(boardOf([shape("c1", { x: 10 }), shape("c2", { x: 200, locked: true })]));
  store.getState().select(["c2"]);
  const keep = clip.getState().roots.slice();
  check("a locked shape is not cut", [cutSelection(), first().map((item) => item.id), clip.getState().roots], ["nothing", ["c1", "c2"], keep]);
  store.getState().select(["c1"]);
  check("cut copies and removes in one step", [cutSelection(), first().map((item) => item.id), store.getState().past.length, clip.getState().roots.length], ["done", ["c2"], 1, 1]);
  store.getState().undo();
  check("undo brings the cut shape back", first().map((item) => item.id), ["c1", "c2"]);

  // Words selected on the page keep their native copy and cut: the board does nothing and leaves the key alone.
  {
    store.getState().load(boardOf([shape("w1", { x: 10 }), shape("w2", { x: 200 })]));
    store.getState().select(["w1"]);
    clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
    const holder = globalThis as { window?: unknown };
    let taken = 0;
    let said = 0;
    const key = { preventDefault() { taken += 1; }, shiftKey: false, key: "", code: "", repeat: false, target: null } as unknown as KeyboardEvent;
    holder.window = { getSelection: () => ({ toString: () => "a sentence from the log" }) };
    runShortcut("copy", key, { onSave() {}, notify: () => { said += 1; } });
    runShortcut("cut", key, { onSave() {}, notify: () => { said += 1; } });
    check("with words selected, copy and cut leave the key and the board alone", [taken, said, clip.getState().roots.length, first().length], [0, 0, 0, 2]);
    holder.window = { getSelection: () => ({ toString: () => "  " }) };
    runShortcut("copy", key, { onSave() {}, notify: () => { said += 1; } });
    check("a selection of only spaces does not count", [taken, said, clip.getState().roots.length], [1, 1, 1]);
    delete holder.window;
  }

  // Slides: only top-level frames copy; anything else says so.
  store.getState().load(boardOf([shape("s1", { kind: "frame", x: 0, y: 0, w: 640, h: 360 }), shape("s1-text", { kind: "text", parentId: "s1", x: 10, y: 10, w: 100, h: 30 })], "slides"));
  store.getState().select(["s1-text"]);
  check("a part inside a slide is refused in Slides", [copySelection(), duplicateSelection(), first().length], ["slides", "slides", 2]);
  store.getState().select(["s1"]);
  const beforeSlide = first();
  check("a slide duplicates in Slides", duplicateSelection(), "done");
  check("a duplicated slide brings its text", [added(beforeSlide).length, added(beforeSlide).filter((item) => item.kind === "frame").length], [2, 1]);
  copySelection();
  store.getState().select(["s1-text"]);
  const beforePaste = first();
  check("paste in Slides lands at the top level even with a part selected", [pasteClipboard(), added(beforePaste).filter((item) => !item.parentId).length], ["done", 1]);
  store.getState().load(boardOf([shape("fr", { x: 0 })]));
  store.getState().select(["fr"]);
  copySelection();
  store.getState().load(boardOf([shape("s2", { kind: "frame", w: 640, h: 360 })], "slides"));
  check("a clipboard holding a rectangle is refused in Slides", [pasteClipboard(), first().length], ["slides", 1]);
}

// P4.11 group
{
  const near = (label: string, actual: number[], wanted: number[]) => {
    if (actual.length !== wanted.length || actual.some((value, index) => !(Math.abs(value - wanted[index]) <= 1e-6))) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  const place = (set: Shape[], id: string) => {
    const entry = toWorld(set, id);
    return [entry.cx, entry.cy, entry.w, entry.h, entry.rot];
  };
  const placesOf = (set: Shape[], list: string[]) => list.flatMap((id) => place(set, id));
  const sameWorld = (label: string, before: Shape[], after: Shape[], list: string[]) => near(label, placesOf(after, list), placesOf(before, list));
  const orderOf = (set: Shape[]) => set.map((item) => item.id);
  const withoutGroup = (set: Shape[], id: string) => set.filter((item) => item.id !== id);

  // Top level, with rotations.
  const flat = [shape("a", { x: 10, y: 20 }), shape("b", { x: 200, y: 40, w: 80, h: 40, rotation: 17.3 }), shape("c", { x: 90, y: 300, rotation: 45 }), shape("z", { x: 500 })];
  const grouped = groupShapes(flat, ["a", "b", "c"], "g1");
  check("grouping three shapes adds one group", [grouped.length, grouped.filter((item) => item.kind === "group").length], [5, 1]);
  const g1 = grouped.find((item) => item.id === "g1");
  check("the group has no fill, stroke or text of its own", [g1?.kind, g1?.text, g1?.fill, g1?.stroke, g1?.parentId, g1?.rotation], ["group", "", "transparent", "transparent", undefined, undefined]);
  check("the members are the group's children", grouped.filter((item) => item.parentId === "g1").map((item) => item.id), ["a", "b", "c"]);
  sameWorld("group keeps every top-level shape in the world", flat, grouped, ["a", "b", "c", "z"]);
  check("the group box already fits its members", fitGroupBounds(grouped, "g1") === grouped, true);
  const g1Box = toWorld(grouped, "g1");
  check("the group is unrotated", g1Box.rot, 0);
  const hug = ["a", "b", "c"].map((id) => worldBounds(toWorld(grouped, id)));
  near("the group box is the members' bounds", [g1Box.cx - g1Box.w / 2, g1Box.cy - g1Box.h / 2, g1Box.cx + g1Box.w / 2, g1Box.cy + g1Box.h / 2], [Math.min(...hug.map((r) => r.x)), Math.min(...hug.map((r) => r.y)), Math.max(...hug.map((r) => r.x + r.w)), Math.max(...hug.map((r) => r.y + r.h))]);
  const freed = ungroupShapes(grouped, ["g1"]);
  sameWorld("ungroup returns every top-level shape", flat, freed, ["a", "b", "c", "z"]);
  check("ungroup removes the group and restores the order", orderOf(freed), ["a", "b", "c", "z"]);
  check("freed shapes are top level again", freed.filter((item) => item.parentId).length, 0);
  near("freed rotations are the originals", freed.map((item) => item.rotation ?? 0), flat.map((item) => item.rotation ?? 0));

  // The slot is the topmost member's; the others keep their order inside the group.
  const stack = [shape("s0"), shape("s1"), shape("s2"), shape("s3"), shape("s4")];
  check("the group takes the topmost member's slot", orderOf(groupShapes(stack, ["s1", "s3", "s0"], "gs")), ["s2", "gs", "s0", "s1", "s3", "s4"]);
  check("a member under the topmost one stays below the group", orderOf(groupShapes(stack, ["s0", "s2"], "gs")), ["s1", "gs", "s0", "s2", "s3", "s4"]);
  check("selection order does not set the inside order", orderOf(groupShapes(stack, ["s2", "s0"], "gs")), ["s1", "gs", "s0", "s2", "s3", "s4"]);

  // Fewer than two returns the input; a taken id too; a child of a selected parent counts once.
  check("grouping one shape returns the input", groupShapes(flat, ["a"], "gx") === flat, true);
  check("grouping nothing returns the input", groupShapes(flat, [], "gx") === flat, true);
  check("grouping unknown ids returns the input", groupShapes(flat, ["nope", "a"], "gx") === flat, true);
  check("grouping with a taken id returns the input", groupShapes(flat, ["a", "b"], "z") === flat, true);
  const tree = [shape("f", { kind: "frame", x: 100, y: 100, w: 300, h: 200 }), shape("f1", { parentId: "f", x: 10, y: 10 }), shape("o", { x: 600 })];
  check("a frame and its own child are one root", groupShapes(tree, ["f", "f1"], "gx") === tree, true);
  const onlyOne = [shape("l1", { locked: true }), shape("l2")];
  check("a locked shape and one free shape are not enough", groupShapes(onlyOne, ["l1", "l2"], "gx") === onlyOne, true);
  const lockedMix = groupShapes([shape("l1", { locked: true }), shape("l2"), shape("l3", { x: 300 })], ["l1", "l2", "l3"], "gx");
  check("a locked member is skipped and the rest are grouped", [lockedMix.find((item) => item.id === "l1")?.parentId, lockedMix.find((item) => item.id === "l2")?.parentId, lockedMix.find((item) => item.id === "l3")?.parentId], [undefined, "gx", "gx"]);

  // Inside a rotated frame.
  const frame = [shape("fr", { kind: "frame", x: 100, y: 80, w: 400, h: 300, rotation: 30 }), shape("k1", { parentId: "fr", x: 20, y: 30 }), shape("k2", { parentId: "fr", x: 200, y: 150, rotation: 12.5 }), shape("k3", { parentId: "fr", x: 40, y: 220 })];
  const inFrame = groupShapes(frame, ["k1", "k2"], "gf");
  check("the group goes into the frame", inFrame.find((item) => item.id === "gf")?.parentId, "fr");
  sameWorld("grouping inside a 30 degree frame keeps the world transform", frame, inFrame, ["fr", "k1", "k2", "k3"]);
  near("the group in the frame turns with the frame, no more", [toWorld(inFrame, "gf").rot], [30]);
  check("the frame's box is untouched", [inFrame.find((item) => item.id === "fr")?.w, inFrame.find((item) => item.id === "fr")?.rotation], [400, 30]);
  sameWorld("ungrouping inside the frame returns the world transform", frame, ungroupShapes(inFrame, ["gf"]), ["fr", "k1", "k2", "k3"]);
  check("ungrouping inside the frame returns the order", orderOf(ungroupShapes(inFrame, ["gf"])), ["fr", "k1", "k2", "k3"]);
  check("freed children are back in the frame", ungroupShapes(inFrame, ["gf"]).filter((item) => item.parentId === "fr").length, 3);

  // Across two parents: the nearest common ancestor is the top level.
  const two = [shape("p", { kind: "frame", x: 50, y: 50, w: 300, h: 200, rotation: 30 }), shape("p1", { parentId: "p", x: 30, y: 20, rotation: 7 }), shape("q", { kind: "frame", x: 600, y: 80, w: 300, h: 200, rotation: 90 }), shape("q1", { parentId: "q", x: 60, y: 40 })];
  const across = groupShapes(two, ["p1", "q1"], "gt");
  check("shapes under two frames group at the top level", [across.find((item) => item.id === "gt")?.parentId, across.filter((item) => item.parentId === "gt").map((item) => item.id)], [undefined, ["p1", "q1"]]);
  sameWorld("grouping across two parents keeps the world transform", two, across, ["p", "p1", "q", "q1"]);
  check("the group is above the later frame's branch", orderOf(across), ["p", "q", "gt", "p1", "q1"]);
  const back = ungroupShapes(across, ["gt"]);
  sameWorld("ungrouping returns the shapes to the top level, in the same place", two, back, ["p", "p1", "q", "q1"]);
  check("they land at the group's slot, not their old parents", [back.find((item) => item.id === "p1")?.parentId, back.find((item) => item.id === "q1")?.parentId], [undefined, undefined]);

  // Mixed depth: a top-level shape and a shape under a frame group at the top level.
  const mixed = groupShapes(two, ["p1", "q"], "gm");
  sameWorld("a frame and a child of another frame keep their world transforms", two, mixed, ["p", "p1", "q", "q1"]);
  const child2 = groupShapes([...frame, shape("n", { x: 900 })], ["k1", "n"], "gc");
  check("a child and a top-level shape group at the top level", child2.find((item) => item.id === "gc")?.parentId, undefined);
  sameWorld("child plus top-level keeps the world transform", [...frame, shape("n", { x: 900 })], child2, ["k1", "n", "k2"]);

  // Ungroup of a rotated group keeps the children's world transform.
  const spun = grouped.map((item) => (item.id === "g1" ? { ...item, rotation: 40.5 } : item));
  const spunFree = ungroupShapes(spun, ["g1"]);
  near("ungroup of a rotated group keeps the world transform", placesOf(spunFree, ["a", "b", "c"]), placesOf(spun, ["a", "b", "c"]));
  near("the freed rotations include the group's turn", [spunFree.find((item) => item.id === "a")?.rotation ?? 0, spunFree.find((item) => item.id === "b")?.rotation ?? 0], [40.5, 57.8]);
  const spunNested = [shape("o2", { kind: "frame", x: 20, y: 20, w: 500, h: 400, rotation: 15 }), { ...shape("gq", { kind: "group", x: 100, y: 80, w: 220, h: 120, rotation: 30 }), parentId: "o2" }, shape("c1", { parentId: "gq", x: 10, y: 10, rotation: 5 }), shape("c2", { parentId: "gq", x: 120, y: 40 })];
  near("a rotated group inside a rotated frame ungroups exactly", placesOf(ungroupShapes(spunNested, ["gq"]), ["c1", "c2"]), placesOf(spunNested, ["c1", "c2"]));

  // Nested group inside a group: ungroup one level.
  const inner = groupShapes(flat, ["a", "b"], "gi");
  const outer = groupShapes(inner, ["gi", "c"], "go");
  check("a group can be grouped again", [outer.find((item) => item.id === "gi")?.parentId, outer.find((item) => item.id === "c")?.parentId, outer.find((item) => item.id === "a")?.parentId], ["go", "go", "gi"]);
  sameWorld("a group of a group keeps the world transform", flat, outer, ["a", "b", "c"]);
  const level = ungroupShapes(outer, ["go"]);
  check("ungrouping the outer group keeps the inner one", [level.some((item) => item.id === "go"), level.find((item) => item.id === "gi")?.kind, level.find((item) => item.id === "a")?.parentId, level.find((item) => item.id === "gi")?.parentId], [false, "group", "gi", undefined]);
  sameWorld("one level of ungroup keeps the world transform", flat, level, ["a", "b", "c"]);
  const inGroup = ungroupShapes(outer, ["gi"]);
  check("ungrouping the inner group frees its children into the outer one", [inGroup.find((item) => item.id === "a")?.parentId, inGroup.some((item) => item.id === "gi")], ["go", false]);
  sameWorld("inner ungroup keeps the world transform", flat, inGroup, ["a", "b", "c"]);

  // Ungroup does nothing it should not.
  check("ungroup of a plain shape returns the input", ungroupShapes(flat, ["a"]) === flat, true);
  check("ungroup of nothing returns the input", ungroupShapes(flat, []) === flat, true);
  check("a locked group is not ungrouped", ungroupShapes(grouped.map((item) => (item.id === "g1" ? { ...item, locked: true } : item)), ["g1"]).length, 5);
  check("a group inside a locked frame is not ungrouped", ungroupShapes([shape("lf", { kind: "frame", locked: true }), { ...shape("lg", { kind: "group" }), parentId: "lf" }, shape("lc", { parentId: "lg" })], ["lg"]).length, 3);
  const keepsLocked = ungroupShapes(grouped.map((item) => (item.id === "b" ? { ...item, locked: true } : item)), ["g1"]);
  check("a group with a locked child ungroups and the child stays locked", [keepsLocked.length, keepsLocked.find((item) => item.id === "b")?.locked], [4, true]);
  check("a hidden group's children stay hidden when freed", ungroupShapes(grouped.map((item) => (item.id === "g1" ? { ...item, hidden: true } : item)), ["g1"]).filter((item) => item.hidden === true).map((item) => item.id), ["a", "b", "c"]);
  const hiddenIn = groupShapes([shape("h1"), shape("h2", { x: 300 })], ["h1", "h2"], "gh");
  check("grouping does not hide anything", hiddenIn.some((item) => item.hidden === true), false);
  check("the input is not changed", [flat.length, flat[1]?.parentId, flat[1]?.x], [4, undefined, 200]);
  check("group and ungroup never leave the group id behind", withoutGroup(ungroupShapes(grouped, ["g1"]), "g1").length, 4);

  // The store: one history step each, selection, Slides, keys.
  const store = useSpace;
  const base = [shape("a", { x: 10, y: 20 }), shape("b", { x: 200, y: 40 }), shape("c", { x: 90, y: 300 })];
  store.getState().load(boardOf(base));
  store.getState().select(["a", "b"]);
  check("the group key does a group", store.getState().groupSelected(), "done");
  const made = store.getState().selectedIds;
  check("the new group is selected, and it is one history step", [made.length, store.getState().board?.shapes.find((item) => item.id === made[0])?.kind, store.getState().past.length], [1, "group", 1]);
  check("the board holds the group and its children", [store.getState().board?.shapes.length, store.getState().board?.shapes.filter((item) => item.parentId === made[0]).length], [4, 2]);
  check("grouping the group alone does nothing", [store.getState().groupSelected(), store.getState().past.length], ["nothing", 1]);
  check("ungroup selects the freed children, one more step", [store.getState().ungroupSelected(), store.getState().selectedIds, store.getState().past.length], ["done", ["a", "b"], 2]);
  check("the board is back to three top-level shapes", [store.getState().board?.shapes.map((item) => item.id), store.getState().board?.shapes.some((item) => item.parentId)], [["a", "b", "c"], false]);
  check("ungroup of a plain shape does nothing", [store.getState().ungroupSelected(), store.getState().past.length], ["nothing", 2]);
  store.getState().undo();
  store.getState().undo();
  check("undo restores the shapes after a group", [store.getState().board?.shapes.map((item) => item.id), store.getState().board?.shapes.map((item) => item.x)], [["a", "b", "c"], [10, 200, 90]]);
  store.getState().select(["a"]);
  check("one shape selected cannot group", [store.getState().groupSelected(), store.getState().past.length], ["nothing", 0]);
  store.getState().select([]);
  check("nothing selected cannot group", store.getState().groupSelected(), "nothing");
  // A child edit refits the group in the same step.
  store.getState().select(["a", "b"]);
  store.getState().groupSelected();
  const gid = store.getState().selectedIds[0] ?? "";
  const gBefore = store.getState().board?.shapes.find((item) => item.id === gid);
  store.getState().commit((draft) => ({ ...draft, shapes: draft.shapes.map((item) => (item.id === "b" ? { ...item, x: item.x + 100 } : item)) }));
  const gAfter = store.getState().board?.shapes.find((item) => item.id === gid);
  near("moving a child refits the group box", [gAfter?.w ?? 0, gAfter?.h ?? 0], [(gBefore?.w ?? 0) + 100, gBefore?.h ?? 0]);
  const worldB = toWorld(store.getState().board?.shapes ?? [], "b");
  near("the moved child is where the edit put it", [worldB.cx - worldB.w / 2], [300]);

  // Slides refuses and changes nothing.
  store.getState().load(boardOf([shape("s1", { kind: "frame", w: 640, h: 360 }), shape("s2", { kind: "frame", w: 640, h: 360 })], "slides"));
  store.getState().select(["s1", "s2"]);
  const slides = store.getState().board?.shapes;
  check("group and align refuse on the grid because slides stay at the top level", [store.getState().groupSelected(), store.getState().alignSelected("left"), store.getState().ungroupSelected(), store.getState().board?.shapes === slides, store.getState().past.length], ["frame", "frame", "slides", true, 0]);
  const notes: string[] = [];
  const press = (init: { key: string; code: string; shiftKey?: boolean }) => {
    let prevented = false;
    const event = { key: init.key, code: init.code, shiftKey: init.shiftKey ?? false, ctrlKey: false, metaKey: true, altKey: false, target: null, preventDefault: () => { prevented = true; } } as unknown as KeyboardEvent;
    const id = shortcutFor(event);
    if (id) runShortcut(id, event, { onSave: () => undefined, notify: (text) => notes.push(text) });
    return [id, prevented];
  };
  check("the group key on the grid says why it refused", [press({ key: "g", code: "KeyG" }), notes], [["group", true], ["Frames stay on the board's top level."]]);
  check("the ungroup key is its own chord", press({ key: "G", code: "KeyG", shiftKey: true }), ["ungroup", true]);
  store.getState().load(boardOf(base));
  store.getState().select(["a", "c"]);
  check("Cmd+G groups through the key table", [press({ key: "g", code: "KeyG" }), store.getState().board?.shapes.filter((item) => item.kind === "group").length], [["group", true], 1]);
  check("Cmd+Shift+G ungroups through the key table", [press({ key: "G", code: "KeyG", shiftKey: true }), store.getState().board?.shapes.filter((item) => item.kind === "group").length], [["ungroup", true], 0]);
  check("the key still matches on another layout", shortcutFor({ key: "ğ", code: "KeyG", shiftKey: false, ctrlKey: true, metaKey: false, altKey: false }), "group");
  check("a bare G is not a chord", shortcutFor({ key: "g", code: "KeyG", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }), null);
  check("the table lists both keys", [shortcuts.find((row) => row.id === "group")?.keys, shortcuts.find((row) => row.id === "ungroup")?.keys], ["Mod+G", "Mod+Shift+G"]);
}

// P4.12 z-order
{
  const orderOf = (set: Shape[]) => set.map((item) => item.id);
  // Ungroup puts the freed children at the group's own array slot, in their own order, even when the group was moved above a sibling.
  const reordered = [shape("X"), shape("c1", { parentId: "G" }), shape("c2", { parentId: "G" }), shape("Y"), shape("G", { kind: "group" })];
  check("ungroup emits the freed children at the group's slot", orderOf(ungroupShapes(reordered, ["G"])), ["X", "Y", "c1", "c2"]);
  const middle = [shape("P"), shape("G", { kind: "group" }), shape("c1", { parentId: "G" }), shape("c2", { parentId: "G" }), shape("Q")];
  check("ungroup in place keeps the order", orderOf(ungroupShapes(middle, ["G"])), ["P", "c1", "c2", "Q"]);
  const children = [shape("c2", { parentId: "G" }), shape("A"), shape("G", { kind: "group" }), shape("c1", { parentId: "G" }), shape("B")];
  check("freed children keep their own relative order", orderOf(ungroupShapes(children, ["G"])), ["A", "c2", "c1", "B"]);
  const nested = [shape("G", { kind: "group" }), shape("k1", { parentId: "G", kind: "group" }), shape("k1a", { parentId: "k1" }), shape("k2", { parentId: "G" }), shape("Z")];
  check("a grandchild stays under its own parent", ungroupShapes(nested, ["G"]).filter((item) => item.parentId === "k1").map((item) => item.id), ["k1a"]);
  check("ungrouping several groups keeps each at its own slot", orderOf(ungroupShapes([shape("g1", { kind: "group" }), shape("m"), shape("a1", { parentId: "g1" }), shape("g2", { kind: "group" }), shape("b1", { parentId: "g2" })], ["g1", "g2"])), ["a1", "m", "b1"]);

  // moveSibling: only the slots of the shape's own siblings are permuted.
  const st = [shape("A"), shape("B"), shape("C"), shape("D")];
  check("forward swaps with the next sibling", orderOf(moveSibling(st, "B", "forward")), ["A", "C", "B", "D"]);
  check("backward swaps with the previous sibling", orderOf(moveSibling(st, "C", "backward")), ["A", "C", "B", "D"]);
  check("front goes to the end", orderOf(moveSibling(st, "B", "front")), ["A", "C", "D", "B"]);
  check("back goes to the start", orderOf(moveSibling(st, "C", "back")), ["C", "A", "B", "D"]);
  check("forward at the top changes nothing", moveSibling(st, "D", "forward") === st, true);
  check("front at the top changes nothing", moveSibling(st, "D", "front") === st, true);
  check("backward at the bottom changes nothing", moveSibling(st, "A", "backward") === st, true);
  check("back at the bottom changes nothing", moveSibling(st, "A", "back") === st, true);
  check("an unknown id changes nothing", moveSibling(st, "nope", "front") === st, true);
  check("the input is not changed", orderOf(st), ["A", "B", "C", "D"]);

  const tree = [shape("f", { kind: "frame" }), shape("f1", { parentId: "f" }), shape("f2", { parentId: "f" }), shape("o1"), shape("o2")];
  check("forward swaps with a sibling only, never a non-sibling", orderOf(moveSibling(tree, "f1", "forward")), ["f", "f2", "f1", "o1", "o2"]);
  check("the last child cannot pass a shape that is not its sibling", moveSibling(tree, "f2", "forward") === tree, true);
  check("the first child cannot go below its parent", moveSibling(tree, "f1", "backward") === tree, true);
  const movedParent = moveSibling(tree, "f", "forward");
  check("a parent passes its sibling and its children stay in their order", [orderOf(movedParent), movedParent.filter((item) => item.parentId === "f").map((item) => item.id)], [["o1", "f1", "f2", "f", "o2"], ["f1", "f2"]]);
  check("top-level order is the same after a child moves", moveSibling(tree, "f1", "front").filter((item) => !item.parentId).map((item) => item.id), ["f", "o1", "o2"]);

  // A child group's order is independent of the top level.
  const nest = [shape("a"), shape("G", { kind: "group" }), shape("g1", { parentId: "G" }), shape("g2", { parentId: "G" }), shape("b")];
  const kidFront = moveSibling(nest, "g1", "front");
  check("a group's children reorder on their own", [orderOf(kidFront), kidFront.filter((item) => !item.parentId).map((item) => item.id)], [["a", "G", "g2", "g1", "b"], ["a", "G", "b"]]);
  const groupFront = moveSibling(nest, "G", "front");
  check("a group goes to the front of its level, its children stay in order", [groupFront.filter((item) => !item.parentId).map((item) => item.id), groupFront.filter((item) => item.parentId === "G").map((item) => item.id)], [["a", "b", "G"], ["g1", "g2"]]);

  // Several selected roots keep their relative order and never pass each other.
  const five = [shape("A"), shape("B"), shape("C"), shape("D"), shape("E")];
  check("forward moves each selected shape one step", orderOf(moveSiblings(five, ["B", "D"], "forward")), ["A", "C", "B", "E", "D"]);
  check("forward ignores the pick order", orderOf(moveSiblings(five, ["D", "B"], "forward")), ["A", "C", "B", "E", "D"]);
  check("backward moves each selected shape one step", orderOf(moveSiblings(five, ["B", "D"], "backward")), ["B", "A", "D", "C", "E"]);
  check("front stacks the selection on top in its order", orderOf(moveSiblings(five, ["D", "B"], "front")), ["A", "C", "E", "B", "D"]);
  check("back stacks the selection at the bottom in its order", orderOf(moveSiblings(five, ["D", "B"], "back")), ["B", "D", "A", "C", "E"]);
  check("a selected pair at the top cannot go forward", moveSiblings(five, ["D", "E"], "forward") === five, true);
  check("a selected pair keeps its order going backward", orderOf(moveSiblings(five, ["C", "D"], "backward")), ["A", "C", "D", "B", "E"]);
  check("a selected parent and its child count once", orderOf(moveSiblings(tree, ["f", "f1"], "forward")), ["o1", "f1", "f2", "f", "o2"]);
  check("selected roots in different parents each move among their own", orderOf(moveSiblings(tree, ["f1", "o1"], "forward")), ["f", "f2", "f1", "o2", "o1"]);
  check("nothing selected changes nothing", moveSiblings(five, [], "front") === five, true);

  // The store actions: one step each, none at an end, selection kept.
  const store = useSpace;
  store.getState().load(boardOf([shape("A"), shape("B"), shape("C"), shape("D")]));
  store.getState().select(["B"]);
  check("the arrange action does the move and is one step", [store.getState().arrange("forward"), ids(), store.getState().past.length, store.getState().selectedIds], ["done", ["A", "C", "B", "D"], 1, ["B"]]);
  check("to the front, then again at the front", [store.getState().arrange("front"), store.getState().arrange("front"), ids(), store.getState().past.length], ["done", "nothing", ["A", "C", "D", "B"], 2]);
  check("backward at the bottom records no step", [store.getState().arrange("back"), store.getState().arrange("backward"), store.getState().past.length], ["done", "nothing", 3]);
  store.getState().undo();
  check("undo takes one move back", ids(), ["A", "C", "D", "B"]);
  store.getState().select([]);
  check("nothing selected, nothing moves", [store.getState().arrange("front"), store.getState().past.length], ["nothing", 2]);

  // Lock and hide toggle the selection's roots.
  const flags = [shape("A"), shape("B"), shape("C", { kind: "frame" }), shape("C1", { parentId: "C" })];
  const lockedB = toggleLocked(flags, ["B"]);
  check("lock sets the flag on the selection", lockedB.map((item) => item.locked === true), [false, true, false, false]);
  check("lock again unlocks and leaves no flag behind", JSON.stringify(toggleLocked(lockedB, ["B"])), JSON.stringify(flags));
  check("a mixed selection locks the rest, then unlocks all", [toggleLocked(lockedB, ["A", "B"]).map((item) => item.locked === true), toggleLocked(toggleLocked(lockedB, ["A", "B"]), ["A", "B"]).some((item) => item.locked === true)], [[true, true, false, false], false]);
  const lockedParent = toggleLocked(flags, ["C"]);
  check("a locked parent locks its child, and unlocking the child clears the parent", [isLocked(lockedParent, "C1"), toggleLocked(lockedParent, ["C1"]).some((item) => item.locked === true)], [true, false]);
  check("lock on nothing returns the input", [toggleLocked(flags, []) === flags, toggleLocked(flags, ["nope"]) === flags], [true, true]);
  const hiddenA = toggleHidden(flags, ["A", "C"]);
  check("hide sets the flag on every root", hiddenA.map((item) => item.hidden === true), [true, false, true, false]);
  check("show clears the flag and leaves none behind", JSON.stringify(toggleHidden(hiddenA, ["A", "C"])), JSON.stringify(flags));
  check("showing a child of a hidden parent clears the parent", toggleHidden(hiddenA, ["C1"]).some((item) => item.id === "C" && item.hidden === true), false);

  store.getState().load(boardOf(flags));
  store.getState().select(["A", "B"]);
  check("hide is one step and hidden shapes drop out of the selection", [store.getState().toggleHide(), store.getState().past.length, store.getState().selectedIds, isHidden(store.getState().board?.shapes ?? [], "A")], ["done", 1, [], true]);
  store.getState().select(["A"]);
  check("a hidden shape picked in Layers can be shown, and stays selected", [store.getState().toggleHide(), store.getState().selectedIds, isHidden(store.getState().board?.shapes ?? [], "A")], ["done", ["A"], false]);
  check("lock keeps the selection", [store.getState().toggleLock(), store.getState().selectedIds, isLocked(store.getState().board?.shapes ?? [], "A"), store.getState().past.length], ["done", ["A"], true, 3]);
  check("lock with nothing selected does nothing", [(store.getState().select([]), store.getState().toggleLock()), store.getState().past.length], ["nothing", 3]);

  // P4.15 a Layers row flips its own shape, whatever is selected, as one step. A flag a parent imposes is not the child's to flip.
  store.getState().load(boardOf(flags));
  store.getState().select(["B"]);
  check("a row locks its own shape and leaves the selection", [store.getState().toggleLayerFlag("A", "locked"), store.getState().selectedIds, isLocked(store.getState().board?.shapes ?? [], "A"), store.getState().past.length], ["done", ["B"], true, 1]);
  check("a row unlocks it again", [store.getState().toggleLayerFlag("A", "locked"), isLocked(store.getState().board?.shapes ?? [], "A"), store.getState().past.length], ["done", false, 2]);
  store.getState().toggleLayerFlag("C", "locked");
  check("a child of a locked parent cannot be flipped from its row, and no step is recorded", [store.getState().toggleLayerFlag("C1", "locked"), isLocked(store.getState().board?.shapes ?? [], "C1"), store.getState().past.length], ["nothing", true, 3]);
  check("an unknown row does nothing", [store.getState().toggleLayerFlag("zz", "hidden"), store.getState().past.length], ["nothing", 3]);
  store.getState().select(["A", "B"]);
  check("hiding a row drops that shape from the selection only", [store.getState().toggleLayerFlag("A", "hidden"), store.getState().selectedIds], ["done", ["B"]]);
  store.getState().undo();
  check("a row hide undoes in one step", [isHidden(store.getState().board?.shapes ?? [], "A"), store.getState().past.length], [false, 3]);

  // The chords: bracket keys by code (Option changes the character on a Mac), no match without Cmd or with a stray Shift, always taken.
  const chord = (init: { key: string; code: string; shiftKey?: boolean; altKey?: boolean }) => shortcutFor({ key: init.key, code: init.code, shiftKey: init.shiftKey ?? false, ctrlKey: false, metaKey: true, altKey: init.altKey ?? false });
  check("Cmd+] is bring forward", chord({ key: "]", code: "BracketRight" }), "bring-forward");
  check("Cmd+[ is send backward", chord({ key: "[", code: "BracketLeft" }), "send-backward");
  check("Cmd+Option+] is bring to front even though Option changes the character", chord({ key: "\u2018", code: "BracketRight", altKey: true }), "bring-to-front");
  check("Cmd+Option+[ is send to back", chord({ key: "\u201c", code: "BracketLeft", altKey: true }), "send-to-back");
  check("Cmd+Shift+L is lock", chord({ key: "L", code: "KeyL", shiftKey: true }), "lock");
  check("Cmd+Shift+H is hide, not the Hand tool", chord({ key: "H", code: "KeyH", shiftKey: true }), "hide");
  check("a bare bracket is not a chord", shortcutFor({ key: "]", code: "BracketRight", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }), null);
  check("Cmd+Shift+] is not a chord", chord({ key: "}", code: "BracketRight", shiftKey: true }), null);
  check("Ctrl works like Cmd", shortcutFor({ key: "]", code: "BracketRight", shiftKey: false, ctrlKey: true, metaKey: false, altKey: false }), "bring-forward");
  check("Shift+F10 opens the menu", shortcutFor({ key: "F10", code: "F10", shiftKey: true, ctrlKey: false, metaKey: false, altKey: false }), "context-menu");
  check("the ContextMenu key opens the menu", shortcutFor({ key: "ContextMenu", code: "ContextMenu", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }), "context-menu-alt");
  check("the table lists the new rows", ["bring-forward", "send-backward", "bring-to-front", "send-to-back", "lock", "hide"].map((id) => shortcuts.find((row) => row.id === id)?.keys), ["Mod+]", "Mod+[", "Mod+Alt+]", "Mod+Alt+[", "Mod+Shift+L", "Mod+Shift+H"]);
  check("the keys read as ⌘ on a Mac", ["Mod+]", "Mod+Alt+[", "Mod+Shift+L"].map((keys) => formatKeys(keys, true)), ["⌘]", "⌘⌥[", "⌘⇧L"]);

  store.getState().load(boardOf([shape("A"), shape("B"), shape("C")]));
  store.getState().select(["A"]);
  const run = (init: { key: string; code: string; shiftKey?: boolean; altKey?: boolean }) => {
    let prevented = false;
    const event = { key: init.key, code: init.code, shiftKey: init.shiftKey ?? false, ctrlKey: false, metaKey: true, altKey: init.altKey ?? false, target: null, preventDefault: () => { prevented = true; } } as unknown as KeyboardEvent;
    const id = shortcutFor(event);
    if (id) runShortcut(id, event, { onSave: () => undefined, notify: () => undefined });
    return [id, prevented];
  };
  check("Cmd+] moves the selection and takes the key", [run({ key: "]", code: "BracketRight" }), ids()], [["bring-forward", true], ["B", "A", "C"]]);
  check("Cmd+Option+] goes to the front", [run({ key: "\u2018", code: "BracketRight", altKey: true }), ids()], [["bring-to-front", true], ["B", "C", "A"]]);
  store.getState().select(["B"]);
  check("Cmd+[ at the bottom is taken and changes nothing", [run({ key: "[", code: "BracketLeft" }), ids(), store.getState().past.length], [["send-backward", true], ["B", "C", "A"], 2]);
  check("Cmd+Shift+L locks through the key table", [run({ key: "L", code: "KeyL", shiftKey: true }), isLocked(store.getState().board?.shapes ?? [], "B")], [["lock", true], true]);
  check("Cmd+Shift+H hides through the key table", [run({ key: "H", code: "KeyH", shiftKey: true }), isHidden(store.getState().board?.shapes ?? [], "B"), store.getState().selectedIds], [["hide", true], true, []]);
  check("the chord with nothing selected is still taken", run({ key: "L", code: "KeyL", shiftKey: true }), ["lock", true]);
}

// P4.13 snap
{
  const box = (x: number, y: number, w = 100, h = 60) => ({ x, y, w, h });
  const other = box(300, 0);
  const r3 = (value: number) => Math.round(value * 1000) / 1000;
  const rect3 = (rect: { x: number; y: number; w: number; h: number } | undefined) => rect && { x: r3(rect.x), y: r3(rect.y), w: r3(rect.w), h: r3(rect.h) };
  // The threshold: 3.9 snaps and 4.1 does not, and at zoom 0.5 the same 4 screen pixels are 8 world pixels.
  const near = (gap: number, threshold: number) => snapMove(box(300 - 100 - gap, 200), [other], threshold);
  check("3.9 px away snaps at zoom 1", [r3(near(3.9, 4).dx), near(3.9, 4).guides.length > 0], [3.9, true]);
  check("4.1 px away does not snap at zoom 1", near(4.1, 4), { dx: 0, dy: 0, guides: [] });
  check("at zoom 0.5 a world distance of 7.9 snaps and 8.1 does not", [r3(near(7.9, 4 / 0.5).dx), near(8.1, 4 / 0.5).dx], [7.9, 0]);
  check("exactly the threshold snaps", r3(near(4, 4).dx), 4);
  // Edges and centers: left, center and right each match left, center and right.
  check("a left edge snaps to a right edge", snapMove(box(403, 200), [other], 4).dx, -3);
  check("a center snaps to a center", snapMove(box(323, 200, 60, 60), [box(300, 0, 100, 60)], 4).dx, -3);
  check("a middle snaps to a middle within the threshold", snapMove(box(0, 17, 100, 60), [box(300, 0, 100, 100)], 4).dy, 3);
  check("a bottom edge snaps to a top edge", snapMove(box(0, 143, 100, 60), [box(300, 200, 100, 60)], 4).dy, -3);
  // Nearest wins; the rest of the candidates are ignored.
  check("the nearest candidate wins", snapMove(box(99, 500), [box(103, 0, 40, 40), box(101, 0, 40, 40)], 4).dx, 2);
  check("a candidate beyond the threshold is ignored", snapMove(box(99, 500), [box(110, 0, 10, 10)], 4).dx, 0);
  // Tie rule: two candidates the same distance away on opposite sides: the nearer box (smaller gap) wins; then the first.
  check("a tie goes to the candidate with the smaller gap", snapMove(box(100, 200), [box(103, 0, 40, 40), box(97, 120, 40, 40)], 4).dx, -3);
  check("a tie with equal gaps goes to the first", snapMove(box(100, 200), [box(97, 100, 40, 40), box(103, 100, 40, 40)], 4).dx, -3);
  check("an exact fit beats a nearby candidate and still shows its guide", [snapMove(box(100, 200), [box(102, 0, 40, 40), box(100, 0, 40, 40)], 4).dx, snapMove(box(100, 200), [box(102, 0, 40, 40), box(100, 0, 40, 40)], 4).guides.length], [0, 1]);
  // Guides: the span covers both boxes, the line sits on the candidate, and the gap is the empty distance on the other axis.
  const moved = snapMove(box(303, 200, 100, 60), [box(300, 0, 100, 60)], 4);
  check("the guide is a vertical line at the candidate", moved.guides.filter((line) => line.axis === "x").map((line) => line.at), [300]);
  check("the guide spans both boxes", moved.guides.filter((line) => line.axis === "x").map((line) => [line.from, line.to]), [[0, 260]]);
  check("the gap is the empty distance between the boxes", moved.guides.filter((line) => line.axis === "x").map((line) => line.gap), [140]);
  check("boxes that overlap on the other axis have no gap", snapMove(box(303, 30, 100, 60), [box(300, 0, 100, 60)], 4).guides.filter((line) => line.axis === "x").map((line) => line.gap), [null]);
  check("boxes that touch have a gap of 0", snapMove(box(303, 60, 100, 60), [box(300, 0, 100, 60)], 4).guides.filter((line) => line.axis === "x").map((line) => line.gap), [0]);
  const both = snapMove(box(302, 62, 100, 60), [box(300, 0, 100, 60)], 4);
  check("both axes snap together", [r3(both.dx), r3(both.dy), both.guides.map((line) => line.axis)], [-2, -2, ["x", "y"]]);
  check("the horizontal guide spans both boxes along x", both.guides.filter((line) => line.axis === "y").map((line) => [line.at, line.from, line.to]), [[60, 300, 400]]);
  check("no candidates gives zero deltas and no guides", snapMove(box(5, 5), [], 4), { dx: 0, dy: 0, guides: [] });
  // Resize: only the dragged edges snap, and the fixed one stays.
  const grown = snapResize(box(0, 200, 297, 60), { right: true }, [other], 4);
  check("the dragged right edge snaps and the left stays", rect3(grown.rect), box(0, 200, 300, 60));
  check("the resize guide lies on the candidate", grown.guides.map((line) => [line.axis, line.at]), [["x", 300]]);
  const fixed = snapResize(box(97, 200, 103, 60), { left: true }, [box(100, 0, 40, 40)], 4);
  check("a fixed edge near a candidate does not snap", snapResize(box(0, 200, 297, 60), { left: true }, [box(300, 0, 40, 40)], 4).rect, box(0, 200, 297, 60));
  check("the dragged left edge snaps and the right stays", [fixed.rect.x + fixed.rect.w, fixed.rect.x], [200, 100]);
  check("a dragged top edge snaps to a candidate's middle", snapResize(box(0, 28, 100, 100), { top: true }, [box(300, 0, 40, 60)], 4).rect, box(0, 30, 100, 98));
  check("a dragged bottom edge snaps", snapResize(box(0, 0, 100, 58), { bottom: true }, [box(300, 0, 40, 60)], 4).rect, box(0, 0, 100, 60));
  check("a corner snaps both of its edges", snapResize(box(0, 0, 98, 59), { right: true, bottom: true }, [box(100, 0, 40, 60)], 4).rect, box(0, 0, 100, 60));
  check("no candidates leaves the resize alone", snapResize(box(0, 0, 98, 59), { right: true, bottom: true }, [], 4), { rect: box(0, 0, 98, 59), guides: [] });

  // The scope: siblings and the parent's box, never the moving selection, hidden shapes or a rotated parent.
  const scoped = [
    shape("P", { kind: "frame", x: 0, y: 0, w: 400, h: 300 }),
    shape("A", { parentId: "P", x: 10, y: 10 }),
    shape("B", { parentId: "P", x: 200, y: 10 }),
    shape("H", { parentId: "P", x: 250, y: 100, hidden: true }),
    shape("L", { parentId: "P", x: 250, y: 200, locked: true }),
    shape("Z", { x: 500, y: 0 }),
  ];
  const target = snapTargets(scoped, ["A"]);
  check("the candidates are the siblings that are drawn plus the parent", target?.others.map((rect) => [rect.x, rect.y, rect.w, rect.h]), [[0, 0, 400, 300], [200, 10, 100, 60], [250, 200, 100, 60]]);
  check("the moving box is the selection's world bounds", rect3(target?.moving), box(10, 10));
  check("two movers snap as one box", rect3(snapTargets(scoped, ["A", "B"])?.moving), box(10, 10, 290, 60));
  check("the children of the moving shape are not candidates", snapTargets([...scoped, shape("C", { parentId: "A", x: 5, y: 5 })], ["A"])?.others.length, 3);
  check("a shape inside a rotated parent does not snap", snapTargets([shape("R", { kind: "frame", w: 400, h: 300, rotation: 10 }), shape("K", { parentId: "R" })], ["K"]), null);
  check("a rotated mover still snaps by its world bounds", rect3(snapTargets([shape("T", { rotation: 90, w: 100, h: 40 }), shape("U", { x: 300 })], ["T"])?.moving), box(30, -30, 40, 100));
  check("the top level has no parent box", snapTargets([shape("A"), shape("B", { x: 300 })], ["A"])?.others, [box(300, 0)]);
  check("an unknown id has no target", snapTargets([shape("A")], ["nope"]), null);
}

// P4.14 align
{
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const worldBox = (list: Shape[], id: string) => {
    const box = worldBounds(worldOf(list).get(id) ?? { cx: 0, cy: 0, w: 0, h: 0, rot: 0 });
    return { x: r3(box.x), y: r3(box.y), w: r3(box.w), h: r3(box.h) };
  };
  const sizes = (list: Shape[]) => list.map((item) => [item.id, item.w, item.h, item.rotation ?? 0]);
  const flat = [shape("A", { x: 50, y: 10, w: 100, h: 40 }), shape("B", { x: 200, y: 100, w: 60, h: 80 }), shape("C", { x: 120, y: 300, w: 140, h: 20 })];
  const all = ["A", "B", "C"];

  const left = alignShapes(flat, all, "left");
  check("align left sets every world left edge equal", left.map((item) => item.x), [50, 50, 50]);
  check("align left changes no y", left.map((item) => item.y), [10, 100, 300]);
  check("align left changes no size or rotation", sizes(left), sizes(flat));
  check("align left does not change the input", flat.map((item) => item.x), [50, 200, 120]);
  // Selection bounds: x 50..260 (C ends at 260), y 10..320, so the middle line is x 155 and y 165.
  check("align right puts every right edge on the bounds' right", alignShapes(flat, all, "right").map((item) => item.x + item.w), [260, 260, 260]);
  check("align horizontal centers", alignShapes(flat, all, "centerX").map((item) => item.x + item.w / 2), [155, 155, 155]);
  check("align top", alignShapes(flat, all, "top").map((item) => item.y), [10, 10, 10]);
  check("align bottom", alignShapes(flat, all, "bottom").map((item) => item.y + item.h), [320, 320, 320]);
  check("align vertical centers", alignShapes(flat, all, "centerY").map((item) => item.y + item.h / 2), [165, 165, 165]);
  check("horizontal aligns change no y", [alignShapes(flat, all, "centerX"), alignShapes(flat, all, "right")].map((list) => list.map((item) => item.y)), [[10, 100, 300], [10, 100, 300]]);
  check("vertical aligns change no x", [alignShapes(flat, all, "top"), alignShapes(flat, all, "bottom"), alignShapes(flat, all, "centerY")].map((list) => list.map((item) => item.x)), [[50, 200, 120], [50, 200, 120], [50, 200, 120]]);
  check("align keeps the shape that is already there as the same object", alignShapes(flat, all, "left")[0], flat[0]);

  // A shape turned 90 degrees swaps its box: 100 x 40 at (50, 10) has center (100, 30) and a world box of 40 x 100 at (80, -20).
  const turned = [shape("R", { x: 50, y: 10, w: 100, h: 40, rotation: 90 }), shape("S", { x: 300, y: 0, w: 60, h: 60 })];
  check("a rotated shape sits in its world box", worldBox(turned, "R"), { x: 80, y: -20, w: 40, h: 100 });
  const turnedLeft = alignShapes(turned, ["R", "S"], "left");
  check("rotated shapes align by their world box", [worldBox(turnedLeft, "R").x, worldBox(turnedLeft, "S").x], [80, 80]);
  check("the rotated shape's own x moves by the world gap", turnedLeft.map((item) => item.x), [50, 80]);
  check("align keeps the rotation", turnedLeft.map((item) => item.rotation ?? 0), [90, 0]);
  const turnedRight = alignShapes(turned, ["R", "S"], "right");
  check("rotated shapes align their world right edges", [worldBox(turnedRight, "R"), worldBox(turnedRight, "S")].map((box) => box.x + box.w), [360, 360]);
  check("a rotated shape moves by the gap between world right edges", turnedRight.map((item) => item.x), [290, 300]);
  const turnedMiddle = alignShapes(turned, ["R", "S"], "centerY");
  // R spans y -20..80 (center 30), S spans 0..60 (center 30): the middles already agree, so nothing moves.
  check("shapes already aligned return the input", turnedMiddle, turned);
  const turnedTop = alignShapes(turned, ["R", "S"], "top");
  check("align top by the world box moves S to the rotated box's top", turnedTop.map((item) => item.y), [10, -20]);

  // Inside a rotated parent: P is turned 90 degrees clockwise about its center (200, 150), so a child's local +x runs down the screen.
  const parent = shape("P", { kind: "frame", x: 100, y: 50, w: 200, h: 200, rotation: 90 });
  const nested = [parent, shape("K", { parentId: "P", x: 20, y: 20, w: 40, h: 40 }), shape("L", { x: 400, y: 300, w: 40, h: 40 })];
  const kBox = worldBox(nested, "K");
  const nestedTop = alignShapes(nested, ["K", "L"], "top");
  check("a child in a rotated parent aligns its world top", [worldBox(nestedTop, "K").y, worldBox(nestedTop, "L").y], [kBox.y, kBox.y]);
  check("only L moved, the child stays", nestedTop.map((item) => [item.id, item.x, item.y]), nested.map((item) => (item.id === "L" ? ["L", 400, kBox.y] : [item.id, item.x, item.y])));
  const nestedLower = [parent, shape("K", { parentId: "P", x: 20, y: 20, w: 40, h: 40 }), shape("L", { x: 400, y: 10, w: 40, h: 40 })];
  const lowerTop = alignShapes(nestedLower, ["K", "L"], "top");
  check("the child moves in the parent's own axes", worldBox(lowerTop, "K").y, 10);
  check("the child's world x does not change when it aligns on y", worldBox(lowerTop, "K").x, worldBox(nestedLower, "K").x);
  check("the child moved along the parent's local x (a world move down the screen is local +x)", lowerTop.find((item) => item.id === "K")?.y, 20);
  check("a world move of 30 up is local -30 on x", lowerTop.find((item) => item.id === "K")?.x, 20 - (kBox.y - 10));
  check("aligning a child with its parent selected too moves the root only", alignShapes(nested, ["P", "K", "L"], "left").find((item) => item.id === "K"), nested[1]);

  check("one shape returns the input", alignShapes(flat, ["A"], "left"), flat);
  check("no ids returns the input", alignShapes(flat, [], "left"), flat);
  check("unknown ids are ignored", alignShapes(flat, ["A", "nope"], "left"), flat);
  check("a parent and its own child are one root, so nothing aligns", alignShapes(nested, ["P", "K"], "left"), nested);
  const even = [shape("A", { x: 5 }), shape("B", { x: 5, y: 100 })];
  check("already aligned is the same array", alignShapes(even, ["A", "B"], "left"), even);

  // Locked roots stay and still count in the bounds.
  const lockedList = [shape("A", { x: 10, locked: true }), shape("B", { x: 200 }), shape("C", { x: 300 })];
  const lockedLeft = alignShapes(lockedList, ["A", "B", "C"], "left");
  check("a locked root does not move", lockedLeft[0], lockedList[0]);
  check("a locked root still sets the bounds", lockedLeft.map((item) => item.x), [10, 10, 10]);
  const lockedRight = alignShapes(lockedList, ["A", "B", "C"], "right");
  check("an unlocked root aligns to a bound set by another", lockedRight.map((item) => item.x + item.w), [110, 400, 400]);
  check("every root locked returns the input", alignShapes(lockedList.map((item) => ({ ...item, locked: true })), ["A", "B", "C"], "left"), lockedList.map((item) => ({ ...item, locked: true })));
  const lockedParent = [shape("G", { kind: "group", x: 0, y: 0, w: 300, h: 100, locked: true }), shape("H", { x: 400, y: 0 }), shape("I", { parentId: "G", x: 10, y: 10 })];
  check("a root under a locked parent is locked", alignShapes(lockedParent, ["I", "H"], "left").find((item) => item.id === "I"), lockedParent[2]);

  // Moving the selection by one delta, for the inspector's X and Y.
  const moved = moveSelection(flat, all, 10, -5);
  check("moveSelection moves every root by the same delta", moved.map((item) => [item.x, item.y]), [[60, 5], [210, 95], [130, 295]]);
  check("moveSelection keeps sizes", sizes(moved), sizes(flat));
  check("moveSelection by zero returns the input", moveSelection(flat, all, 0, 0), flat);
  check("moveSelection leaves locked roots", moveSelection(lockedList, ["A", "B"], 10, 0).map((item) => item.x), [10, 210, 300]);
  const insideParent = moveSelection(nested, ["K", "L"], 0, 30);
  check("moveSelection turns a world move into the parent's axes", [worldBox(insideParent, "K").y - kBox.y, worldBox(insideParent, "K").x - kBox.x], [30, 0]);
}

// P4.16 help and keyboard
{
  const press = (init: Partial<KeyboardEvent>) => shortcutFor({ key: "", code: "", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...init } as KeyboardEvent);
  check("? is the shortcut sheet, with or without Shift", [press({ key: "?", shiftKey: true }), press({ key: "?" })], ["shortcuts", "shortcuts"]);
  check("Ctrl+? is not the sheet", press({ key: "?", ctrlKey: true, shiftKey: true }), null);
  check("Enter places the armed shape, Shift+Enter does not", [press({ key: "Enter" }), press({ key: "Enter", shiftKey: true })], ["place-armed", null]);
  check("the ? row is in the table", shortcuts.find((row) => row.id === "shortcuts")?.keys, "?");
  check("the announcements", [0, 1, 2, 3].map(announcement), ["Nothing selected", "1 object selected", "2 objects selected", "3 objects selected"]);
  check("the creation tools make a kind, the others none", (["select", "frame", "rect", "ellipse", "text", "draw", "comment", "hand"] as const).map(creationKind), [null, "frame", "rect", "ellipse", "text", null, "comment", null]);

  const store = useSpace;
  store.getState().load(boardOf([shape("a"), shape("b", { x: 200 })]));
  const fake = (init: Partial<KeyboardEvent> = {}) => ({ preventDefault() {}, shiftKey: false, key: "", code: "", repeat: false, target: null, ...init }) as unknown as KeyboardEvent;
  const ctx = { onSave: () => undefined, notify: () => undefined };
  runShortcut("shortcuts", fake(), ctx);
  check("? opens the sheet", store.getState().shortcutSheet !== null, true);
  runShortcut("shortcuts", fake(), ctx);
  check("? again closes it", store.getState().shortcutSheet, null);
  runShortcut("shortcuts", fake(), ctx);
  runShortcut("deselect", fake({ key: "Escape" }), ctx);
  check("Esc closes the sheet and keeps the selection", [store.getState().shortcutSheet, store.getState().selectedIds], [null, ["a"]]);
  runShortcut("shortcuts", fake(), ctx);
  store.getState().load(boardOf([shape("a")]));
  check("a new board starts with the sheet closed", store.getState().shortcutSheet, null);
}

// Fix wave: the log limit
{
  const lines = (count: number) => Array.from({ length: count }, (_, index) => index);
  check("capLog leaves a short log alone", capLog(lines(3)), [0, 1, 2]);
  check("capLog keeps the newest lines", [capLog(lines(LOG_LIMIT + 2)).length, capLog(lines(LOG_LIMIT + 2))[0], capLog(lines(LOG_LIMIT + 2)).at(-1)], [LOG_LIMIT, 2, LOG_LIMIT + 1]);
  check("a log at the limit is the same array", (() => { const log = lines(LOG_LIMIT); return capLog(log) === log; })(), true);
}

// Fix wave: fit in Slides, the snap tie, a hidden paste scope
{
  // An open slide draws only itself and what is inside it, so nothing else widens "fit".
  const slides = [
    shape("f1", { kind: "frame", x: 0, y: 0, w: 640, h: 360 }),
    shape("t1", { kind: "text", parentId: "f1", x: 10, y: 10, w: 100, h: 30 }),
    shape("far", { x: 9000, y: 9000 }),
    shape("g", { kind: "group", x: 8000, y: 0 }),
    shape("gc", { parentId: "g", x: 5, y: 5 }),
  ];
  check("fit all in an open slide covers its stored box", fitAllBounds(slides, "f1"), { x: 0, y: 0, w: 640, h: 360 });
  check("fit selection in an open slide skips a shape that is not drawn", [fitSelectionBounds(slides, ["far"], "f1"), fitSelectionBounds(slides, ["gc"], "f1"), fitSelectionBounds(slides, ["g"], "f1")], [null, null, null]);
  check("fit selection in an open slide still fits its part", fitSelectionBounds(slides, ["t1"], "f1"), { x: 10, y: 10, w: 100, h: 30 });
  check("fit all in Freeform still covers every shape", fitAllBounds(slides)?.w, 9100);

  // Overlapping boxes (no gap) are the closest, so they win a tie against a box with a gap, in either order.
  const mover = { x: 100, y: 200, w: 100, h: 60 };
  const apart = { x: 103, y: 0, w: 40, h: 40 };
  const overlapping = { x: 97, y: 220, w: 40, h: 40 };
  check("a tie goes to the overlapping box when it is listed second", snapMove(mover, [apart, overlapping], 4).dx, -3);
  check("a tie goes to the overlapping box when it is listed first", snapMove(mover, [overlapping, apart], 4).dx, -3);
  check("a tie between two with gaps still goes to the smaller gap", snapMove(mover, [apart, { x: 97, y: 120, w: 40, h: 40 }], 4).dx, -3);
  check("a resize tie goes to the overlapping box", snapResize({ x: 0, y: 200, w: 100, h: 60 }, { right: true }, [{ x: 103, y: 0, w: 40, h: 40 }, { x: 97, y: 220, w: 40, h: 40 }], 4).rect.w, 97);

  // A hidden parent is a scope the copies cannot be seen in, so a paste lands at the top level, like a locked one.
  const clip = useSpaceClipboard;
  const store = useSpace;
  const first = () => store.getState().board?.shapes ?? [];
  const pasteInto = (parent: Partial<Shape>) => {
    clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
    store.getState().load(boardOf([shape("p", { kind: "frame", x: 0, y: 0, w: 400, h: 300, ...parent }), shape("c", { parentId: "p", x: 10, y: 10 })]));
    store.getState().select(["c"]);
    copySelection();
    const before = first();
    pasteClipboard();
    return first().filter((item) => !before.some((old) => old.id === item.id)).map((item) => item.parentId ?? null);
  };
  check("paste into an open parent stays in it", pasteInto({}), ["p"]);
  check("paste into a locked parent lands at the top level", pasteInto({ locked: true }), [null]);
  check("paste into a hidden parent lands at the top level", pasteInto({ hidden: true }), [null]);
  // Hidden through an ancestor counts too.
  clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
  store.getState().load(boardOf([shape("o", { kind: "frame", hidden: true }), shape("p", { kind: "group", parentId: "o" }), shape("c", { parentId: "p" })]));
  store.getState().select(["c"]);
  copySelection();
  const beforeDeep = first();
  pasteClipboard();
  check("paste into a parent under a hidden ancestor lands at the top level", first().filter((item) => !beforeDeep.some((old) => old.id === item.id)).map((item) => item.parentId ?? null), [null]);
}

// Fix wave: the Delete hint comes from the table
{
  check("Delete reads as the backspace glyph on a Mac", formatKeys(shortcuts.find((row) => row.id === "delete")?.keys ?? "", true), "⌫");
  check("Delete reads as Delete elsewhere", formatKeys(shortcuts.find((row) => row.id === "delete")?.keys ?? "", false), "Delete");
  check("a chord that ends in another key is untouched", formatKeys("Mod+Delete", true), "⌘⌫");
}

// Fix wave 2: keys, Slides, frames, hidden
{
  const store = useSpace;
  const clip = useSpaceClipboard;
  const around = (label: string, actual: number[], wanted: number[]) => check(label, actual.map((value) => Math.round(value * 1e6) / 1e6), wanted);
  const keyEvent = (key: string, init: { mod?: boolean; shift?: boolean; alt?: boolean; repeat?: boolean; code?: string } = {}) =>
    ({ key, code: init.code ?? "", shiftKey: init.shift ?? false, ctrlKey: false, metaKey: init.mod ?? false, altKey: init.alt ?? false, repeat: init.repeat ?? false, target: null, preventDefault() {} }) as unknown as KeyboardEvent;
  const notes: string[] = [];
  let saves = 0;
  const ctx = { onSave: () => { saves += 1; }, notify: (text: string) => { notes.push(text); } };
  const press = (event: KeyboardEvent) => {
    const id = shortcutFor(event);
    if (id) runShortcut(id, event, ctx);
    return id;
  };
  const worldAt = (id: string) => {
    const box = toWorld(store.getState().board?.shapes ?? [], id);
    return [box.cx, box.cy];
  };
  const steps = () => store.getState().past.length;

  // An arrow nudge is a move on the canvas: a child of a turned frame goes along the screen axes, not the frame's.
  const turned = [shape("fr", { kind: "frame", x: 100, y: 100, w: 400, h: 300, rotation: 90 }), shape("kid", { parentId: "fr", x: 20, y: 30, w: 50, h: 40 })];
  store.getState().load(boardOf(turned));
  store.getState().select(["kid"]);
  const kidAt = worldAt("kid");
  press(keyEvent("ArrowRight"));
  around("an arrow moves a child of a turned frame right on the canvas", worldAt("kid"), [kidAt[0] + 1, kidAt[1]]);
  press(keyEvent("ArrowDown", { shift: true }));
  around("Shift+arrow moves it 10 down on the canvas", worldAt("kid"), [kidAt[0] + 1, kidAt[1] + 10]);
  // Holding an arrow is one history step; the key coming up (closeEdit) ends it.
  store.getState().load(boardOf([shape("a"), shape("b", { x: 300 })]));
  store.getState().select(["a"]);
  for (let held = 0; held < 30; held += 1) press(keyEvent("ArrowRight", { repeat: held > 0 }));
  check("a held arrow is one step and moved 30", [steps(), store.getState().board?.shapes[0].x], [1, 30]);
  store.getState().closeEdit();
  press(keyEvent("ArrowRight"));
  check("the next press after the key came up is a new step", [steps(), store.getState().board?.shapes[0].x], [2, 31]);
  store.getState().undo();
  check("one undo takes back the press, not the whole run", store.getState().board?.shapes[0].x, 30);
  store.getState().undo();
  check("the next undo takes back the held run", [store.getState().board?.shapes[0].x, steps()], [0, 0]);
  store.getState().select(["b"]);
  press(keyEvent("ArrowRight"));
  store.getState().select(["a"]);
  press(keyEvent("ArrowRight"));
  check("a changed selection starts a new step", steps(), 2);

  // Slides draws only its top-level frames.
  const deck = [shape("r1"), shape("g1", { kind: "group" }), shape("s1", { kind: "frame", w: 640, h: 360 }), shape("s2", { kind: "frame", w: 640, h: 360 }), shape("s1k", { parentId: "s1", x: 10, y: 10 })];
  check("a Slides board opens on its first top-level frame", firstSelectable(deck, "slides"), "s1");
  check("a Freeform board opens on its first shape", firstSelectable(deck, "freeform"), "r1");
  check("a hidden first shape is skipped", firstSelectable([shape("h", { hidden: true }), shape("v")], "freeform"), "v");
  check("a shape under a hidden parent is skipped", firstSelectable([shape("p", { kind: "group", hidden: true }), shape("k", { parentId: "p" }), shape("v")], "freeform"), "v");
  check("Slides with no frame selects nothing", firstSelectable([shape("r1")], "slides"), null);
  store.getState().load(boardOf(deck, "slides"));
  check("load selects the drawn frame in Slides", store.getState().selectedIds, ["s1"]);
  store.getState().selectAll();
  check("select all in Slides takes the frames only", store.getState().selectedIds, ["s1", "s2"]);
  store.getState().select(["r1"]);
  const beforeNudge = store.getState().board?.shapes;
  notes.length = 0;
  press(keyEvent("ArrowRight"));
  check("an arrow on an undrawn object does nothing and says why", [store.getState().board?.shapes === beforeNudge, steps(), notes], [true, 0, ["Switch to Freeform to select several, snap, align or group."]]);
  notes.length = 0;
  press(keyEvent("ArrowRight", { repeat: true }));
  check("a repeat of that arrow stays quiet", notes, []);
  store.getState().select(["s1k", "r1"]);
  press(keyEvent("ArrowRight"));
  check("a part of a slide still takes the arrow beside an undrawn one", [store.getState().board?.shapes.find((item) => item.id === "s1k")?.x, store.getState().board?.shapes.find((item) => item.id === "r1")?.x], [11, 0]);
  store.getState().load(boardOf(deck));
  store.getState().selectAll();
  check("select all in Freeform still takes every top-level shape", store.getState().selectedIds, ["r1", "g1", "s1", "s2"]);

  // A slide stays at the top level.
  const slides = [shape("f1", { kind: "frame" }), shape("f2", { kind: "frame" }), shape("r1"), shape("r2", { x: 300 })];
  check("holdsTopFrame sees a slide among the roots", [holdsTopFrame(slides, ["f1", "r1"]), holdsTopFrame(slides, ["r1", "r2"]), holdsTopFrame([...slides, shape("in", { kind: "frame", parentId: "f1" })], ["in"])], [true, false, false]);
  store.getState().load(boardOf(slides));
  store.getState().select(["f1", "r1"]);
  const beforeGroup = store.getState().board?.shapes;
  check("grouping a frame with a rectangle is refused", [store.getState().groupSelected(), store.getState().board?.shapes === beforeGroup, steps()], ["frame", true, 0]);
  notes.length = 0;
  press(keyEvent("g", { mod: true, code: "KeyG" }));
  check("the group key says why", [notes, store.getState().board?.shapes === beforeGroup], [["Frames stay on the board's top level."], true]);
  store.getState().select(["r1", "r2"]);
  check("two rectangles still group", store.getState().groupSelected(), "done");
  // Paste: a copied frame does not go into a group or another frame.
  store.getState().load(boardOf([shape("g", { kind: "group" }), shape("k", { parentId: "g" }), shape("f1", { kind: "frame", x: 400 })]));
  store.getState().select(["f1"]);
  copySelection();
  store.getState().select(["k"]);
  const beforePaste = store.getState().board?.shapes;
  check("pasting a frame into a group is refused", [pasteClipboard(), store.getState().board?.shapes === beforePaste], ["frame", true]);
  store.getState().select(["f1"]);
  check("pasting a frame at the top level works", pasteClipboard(), "done");
  clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
  store.getState().select(["k"]);
  copySelection();
  check("a rectangle still pastes into a group", [pasteClipboard(), store.getState().board?.shapes.filter((item) => item.parentId === "g").length], ["done", 2]);

  // A held key does not repeat paste, duplicate or the toggles, and a full board refuses both.
  store.getState().load(boardOf([shape("a"), shape("b", { x: 300 })]));
  store.getState().select(["a"]);
  copySelection();
  for (let held = 0; held < 5; held += 1) press(keyEvent("v", { mod: true, code: "KeyV", repeat: held > 0 }));
  check("a held Cmd+V pastes once", store.getState().board?.shapes.length, 3);
  store.getState().select(["a"]);
  for (let held = 0; held < 5; held += 1) press(keyEvent("d", { mod: true, code: "KeyD", repeat: held > 0 }));
  check("a held Cmd+D duplicates once", store.getState().board?.shapes.length, 4);
  store.getState().select(["a"]);
  for (let held = 0; held < 4; held += 1) press(keyEvent("L", { mod: true, shift: true, code: "KeyL", repeat: held > 0 }));
  check("a held Cmd+Shift+L locks once", isLocked(store.getState().board?.shapes ?? [], "a"), true);
  store.getState().load(boardOf(Array.from({ length: MAX_SHAPES - 1 }, (_, index) => shape(`m${index}`, { x: index }))));
  store.getState().select(["m0", "m1"]);
  notes.length = 0;
  press(keyEvent("d", { mod: true, code: "KeyD" }));
  check("a duplicate that would pass the shape limit is refused with a note", [store.getState().board?.shapes.length, notes, steps()], [MAX_SHAPES - 1, ["Board is full."], 0]);
  store.getState().select(["m0"]);
  check("one more still fits", [duplicateSelection(), store.getState().board?.shapes.length], ["done", MAX_SHAPES]);
  copySelection();
  notes.length = 0;
  press(keyEvent("v", { mod: true, code: "KeyV" }));
  check("a paste at the limit is refused with a note", [store.getState().board?.shapes.length, notes, clip.getState().pastes], [MAX_SHAPES, ["Board is full."], 0]);

  // While a drag is changing the board live, edit keys and save do nothing.
  store.getState().load(boardOf([shape("a"), shape("b", { x: 300 })]));
  store.getState().select(["a"]);
  const live = store.getState().board;
  if (!live) throw new Error("no board");
  const beforeDrag = snapshot(live);
  store.getState().beginGesture();
  store.getState().patch("a", { x: 50 });
  saves = 0;
  press(keyEvent("z", { mod: true, code: "KeyZ" }));
  press(keyEvent("Delete"));
  press(keyEvent("s", { mod: true, code: "KeyS" }));
  press(keyEvent("ArrowRight"));
  check("undo, delete, save and arrows wait for the drag", [store.getState().board?.shapes.map((item) => item.id), store.getState().board?.shapes[0].x, saves, steps()], [["a", "b"], 50, 0, 0]);
  store.getState().abortGesture(beforeDrag);
  press(keyEvent("s", { mod: true, code: "KeyS" }));
  check("save works again after the drag", saves, 1);

  // Edit commands skip hidden roots, like locked ones.
  const withHidden = [shape("v1"), shape("h1", { hidden: true, x: 200 }), shape("v2", { x: 400 })];
  store.getState().load(boardOf(withHidden));
  store.getState().select(["h1"]);
  check("nudge skips a hidden root", [press(keyEvent("ArrowRight")), store.getState().board?.shapes[1].x, steps()], ["nudge", 200, 0]);
  store.getState().removeSelected();
  check("delete skips a hidden root and records no step", [ids(), steps()], [["v1", "h1", "v2"], 0]);
  check("duplicate skips a hidden root", [duplicateSelection(), ids()?.length], ["nothing", 3]);
  check("cut skips a hidden root", [cutSelection(), ids()?.length], ["nothing", 3]);
  store.getState().select(["v1", "h1", "v2"]);
  store.getState().alignSelected("left");
  check("align leaves a hidden root out", store.getState().board?.shapes.map((item) => item.x), [0, 200, 0]);
  check("the multi move leaves a hidden root", [moveSelection(withHidden, ["v1", "h1"], 10, 0).map((item) => item.x)], [[10, 200, 400]]);
  store.getState().select(["v1", "h1"]);
  store.getState().removeSelected();
  check("delete takes the shown root and keeps the hidden one", ids(), ["h1", "v2"]);
}

// Fix wave 2: text limits and the post-autosave refetch
{
  check("the text limit is the one the server holds", MAX_TEXT, 100_000);
  check("text within the limit comes back whole", clipText("a".repeat(MAX_TEXT)).length, MAX_TEXT);
  check("text past the limit is cut to it", clipText("a".repeat(MAX_TEXT + 50)).length, MAX_TEXT);
  check("short text is untouched", clipText("hi"), "hi");

  // A top-level frame that holds text with no text part: the editor splits it on load, the autosave stores it as it is.
  // The cache then holds the unsplit copy, and handing it back must not count as a new board (it would wipe history and selection).
  const store = useSpace;
  const frame = shape("f", { kind: "frame", text: "Slide copy", w: 640, h: 360 });
  store.getState().load(boardOf([frame, shape("r", { x: 700 })]));
  const live = store.getState().board;
  if (!live) throw new Error("no board");
  // The text part is deleted, then the frame's own Text field is typed into (the inspector edits the frame itself when it has no part).
  store.getState().commit((draft) => ({ ...draft, shapes: draft.shapes.filter((item) => item.id !== "f-text") }));
  store.getState().commit((draft) => ({ ...draft, shapes: draft.shapes.map((item) => (item.id === "f" ? { ...item, text: "Typed on the frame" } : item)) }));
  const edited = store.getState().board;
  if (!edited) throw new Error("no board");
  check("the frame holds text and no part", [edited.shapes.map((item) => item.id), edited.shapes[0].text], [["f", "r"], "Typed on the frame"]);
  store.getState().markSynced(contentOf(edited));
  check("the refetch of what was just saved does not reload", shouldLoad(store.getState(), { ...edited, ...contentOf(edited) }), false);
  check("another board does load", shouldLoad(store.getState(), { ...edited, id: "other" }), true);
  check("a changed copy from the server does load", shouldLoad(store.getState(), { ...edited, shapes: [...edited.shapes, shape("extra")] }), true);
}

// Fix wave 3: a Slides frame's place is not editable, a nested frame can be pasted into a frame, a drag is not flushed
{
  const store = useSpace;
  const clip = useSpaceClipboard;
  const keyEvent = (key: string, init: { mod?: boolean; shift?: boolean; repeat?: boolean; code?: string } = {}) =>
    ({ key, code: init.code ?? "", shiftKey: init.shift ?? false, ctrlKey: false, metaKey: init.mod ?? false, altKey: false, repeat: init.repeat ?? false, target: null, preventDefault() {} }) as unknown as KeyboardEvent;
  const notes: string[] = [];
  const ctx = { onSave: () => {}, notify: (text: string) => { notes.push(text); } };
  const press = (event: KeyboardEvent) => {
    const id = shortcutFor(event);
    if (id) runShortcut(id, event, ctx);
  };
  const steps = () => store.getState().past.length;
  const FREEFORM = "Switch to Freeform to select several, snap, align or group.";
  const PLACE = "A slide's place follows its order. Reorder slides in the grid.";

  const deck = [shape("f1", { kind: "frame", x: 5, w: 640, h: 360 }), shape("f2", { kind: "frame", w: 640, h: 360 }), shape("kid", { parentId: "f1", x: 10, y: 10 }), shape("loose")];
  check("a slide's place is fixed in the grid and in an open slide", (["grid", "slide"] as const).flatMap((layout) => [placeIsFixed(deck, layout, "f1"), placeIsFixed(deck, layout, "f2")]), [true, true, true, true]);
  check("a part inside a slide has a place of its own", [placeIsFixed(deck, "grid", "kid"), placeIsFixed(deck, "slide", "kid")], [false, false]);
  check("a stored top-level rectangle has no place to edit in Slides", placeIsFixed(deck, "slide", "loose"), true);
  check("Freeform fixes no place", ["f1", "kid", "loose"].map((id) => placeIsFixed(deck, "free", id)), [false, false, false]);
  check("an unknown id has no place to edit", placeIsFixed(deck, "free", "nope"), true);

  store.getState().load(boardOf(deck, "slides"));
  store.getState().select(["f1"]);
  const before = store.getState().board?.shapes;
  notes.length = 0;
  press(keyEvent("ArrowRight"));
  check("an arrow on a Slides frame changes nothing and says why", [store.getState().board?.shapes === before, steps(), selectUnsaved(store.getState()), notes], [true, 0, false, [PLACE]]);
  store.getState().select(["loose"]);
  notes.length = 0;
  press(keyEvent("ArrowRight"));
  check("an arrow on a shape no slide holds names Freeform", [notes, steps()], [[FREEFORM], 0]);
  store.getState().select(["f1"]);
  notes.length = 0;
  press(keyEvent("ArrowRight", { repeat: true }));
  press(keyEvent("ArrowDown", { shift: true, repeat: true }));
  check("a held arrow on a Slides frame stays quiet", [notes, steps()], [[], 0]);
  store.getState().select(["kid"]);
  press(keyEvent("ArrowRight"));
  check("a part inside a Slides frame still takes the arrow", [store.getState().board?.shapes.find((item) => item.id === "kid")?.x, steps()], [11, 1]);
  store.getState().load(boardOf(deck));
  store.getState().select(["f1"]);
  press(keyEvent("ArrowRight"));
  check("a Freeform frame still takes the arrow", [store.getState().board?.shapes.find((item) => item.id === "f1")?.x, steps()], [6, 1]);

  // A nested frame is not a slide: it can be pasted into another frame. A slide cannot be pasted into a group.
  const nest = [shape("outer", { kind: "frame", w: 640, h: 360 }), shape("inner", { kind: "frame", parentId: "outer", x: 20, y: 20, w: 200, h: 100 }), shape("slide", { kind: "frame", x: 700, w: 300, h: 200 }), shape("grp", { kind: "group", x: 0, y: 500, w: 100, h: 100 }), shape("gk", { parentId: "grp" })];
  const pasted = () => (store.getState().board?.shapes ?? []).filter((item) => !nest.some((old) => old.id === item.id));
  clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
  store.getState().load(boardOf(nest));
  store.getState().select(["inner"]);
  copySelection();
  store.getState().select(["inner"]);
  check("a nested frame is pasted inside a frame", [pasteClipboard(), pasted().map((item) => [item.kind, item.parentId])], ["done", [["frame", "outer"]]]);
  clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
  store.getState().load(boardOf(nest));
  store.getState().select(["inner"]);
  copySelection();
  store.getState().select(["gk"]);
  check("a nested frame is pasted inside a group", [pasteClipboard(), pasted().map((item) => item.parentId)], ["done", ["grp"]]);
  clip.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
  store.getState().load(boardOf(nest));
  store.getState().select(["slide"]);
  copySelection();
  store.getState().select(["gk"]);
  check("a top-level frame is not pasted inside a group", [pasteClipboard(), pasted().length], ["frame", 0]);
  store.getState().select(["inner"]);
  check("a top-level frame is not pasted inside a frame", [pasteClipboard(), pasted().length], ["frame", 0]);
  store.getState().select([]);
  check("a top-level frame pastes at the top level", [pasteClipboard(), pasted().map((item) => item.parentId ?? null)], ["done", [null]]);

  // A drag in progress is a preview, not an edit: leaving the page must not send it.
  store.getState().load(boardOf(deck));
  store.getState().select(["f1"]);
  check("nothing is flushable before an edit", selectFlushable(store.getState()), false);
  store.getState().beginGesture();
  check("a drag in progress is not flushable", selectFlushable(store.getState()), false);
  store.getState().abortGesture(snapshot(store.getState().board as Board));
  press(keyEvent("ArrowRight"));
  check("a finished edit is flushable", selectFlushable(store.getState()), true);
}

// P4b.1 slides
{
  const frameOf = (id: string, extra: Partial<Shape> = {}) => shape(id, { kind: "frame", w: 640, h: 360, ...extra });
  const idsOf = (shapes: Shape[]) => shapes.map((item) => item.id);
  const deck = [frameOf("s1"), shape("kid", { parentId: "s1" }), frameOf("s2"), shape("loose"), frameOf("hid", { hidden: true }), frameOf("s3"), frameOf("inner", { parentId: "s3" }), frameOf("s4")];
  const untouched = JSON.stringify(deck);

  check("slides are the visible top-level frames, in array order", idsOf(slides(deck)), ["s1", "s2", "s3", "s4"]);
  const seeded = freshDb().boards[0];
  if (!seeded) throw new Error("no seeded board");
  const oldCount = seeded.shapes.filter((item) => item.kind === "frame" && !item.parentId).length;
  check("the seeded board counts the same slides as before", [slides(seeded.shapes).length, frameCount(seeded.shapes)], [oldCount, oldCount]);
  check("the frame count leaves a hidden frame out", frameCount(deck), 4);

  const titled = [frameOf("s1"), shape("t1", { kind: "text", parentId: "s1", text: "\n  Hook  \nA question" }), frameOf("s2", { text: "Unsplit title\nbody" }), frameOf("s3"), shape("t3", { kind: "text", parentId: "s3", text: "  \n " })];
  check("a slide title is the first non-empty line of its text child", slideTitle(titled, titled[0]), "Hook");
  check("an unsplit slide is titled from its own text", slideTitle(titled, titled[2]), "Unsplit title");
  check("a slide with no words is named by its number", slideTitle(titled, titled[3]), "Slide 3");

  const earlier = moveSlides(deck, ["s2"], "earlier");
  check("earlier swaps slide 2 with slide 1 and leaves every other slot alone", idsOf(earlier), ["s2", "kid", "s1", "loose", "hid", "s3", "inner", "s4"]);
  check("later swaps slide 2 with slide 3", idsOf(moveSlides(deck, ["s2"], "later")), ["s1", "kid", "s3", "loose", "hid", "s2", "inner", "s4"]);
  check("two adjacent slides move earlier together", idsOf(slides(moveSlides(deck, ["s3", "s2"], "earlier"))), ["s2", "s3", "s1", "s4"]);
  check("two adjacent slides move later together", idsOf(slides(moveSlides(deck, ["s2", "s3"], "later"))), ["s1", "s4", "s2", "s3"]);
  check("the first slide earlier changes nothing", moveSlides(deck, ["s1"], "earlier") === deck, true);
  check("the last slide later changes nothing", moveSlides(deck, ["s4"], "later") === deck, true);
  check("an index past the end clamps to the end", idsOf(slides(moveSlides(deck, ["s1"], { index: 99 }))), ["s2", "s3", "s4", "s1"]);
  check("an index below zero clamps to the start", idsOf(slides(moveSlides(deck, ["s4"], { index: -3 }))), ["s4", "s1", "s2", "s3"]);
  check("an index places a split selection as one block, in deck order", idsOf(slides(moveSlides(deck, ["s3", "s1"], { index: 1 }))), ["s2", "s1", "s3", "s4"]);
  check("an index where the slide already sits changes nothing", moveSlides(deck, ["s2"], { index: 1 }) === deck, true);
  check("what is not a slide does not move", [moveSlides(deck, ["kid", "loose", "hid", "inner", "nope"], "later") === deck, moveSlides(deck, ["loose"], { index: 0 }) === deck], [true, true]);

  const open = { kind: "slide", id: "s2" } as const;
  check("a view of a slide is kept", viewOf(deck, open) === open, true);
  check("the grid stays the grid", viewOf(deck, { kind: "grid" }) === GRID, true);
  check("an unknown, hidden, loose or nested id is the grid", ["nope", "hid", "loose", "inner"].map((id) => viewOf(deck, { kind: "slide", id }) === GRID), [true, true, true, true]);

  const marked = frameOf("cited", { text: "Words", image: "/lesson/lesson-desk.jpg", generated: true, cite: { docId: "doc-1", title: "Sample policy", page: 1 } });
  check("a split frame keeps cite and generated to itself", splitFrame(marked).map((item) => [item.id, "generated" in item, "cite" in item]), [["cited", true, true], ["cited-text", false, false], ["cited-image", false, false]]);

  const unsplit = frameOf("gen", { text: "Draft\nbody", generated: true });
  const split = splitFrame(unsplit);
  check("a generated slide that was never saved needs review", [needsReview(split, null, "gen"), needsReview(split, [], "gen")], [true, true]);
  check("an unsplit saved copy equals the split slide", needsReview(split, [unsplit], "gen"), false);
  const wire = JSON.parse(JSON.stringify(split)) as Shape[];
  check("a saved copy read back from the server equals the slide", needsReview(split, wire, "gen"), false);
  check("a changed child makes the slide need review", needsReview(split.map((item) => (item.parentId ? { ...item, text: "Edited" } : item)), wire, "gen"), true);
  check("a changed frame makes the slide need review", needsReview(split.map((item) => (item.id === "gen" ? { ...item, fill: "#000000" } : item)), wire, "gen"), true);
  check("a new child makes the slide need review", needsReview([...split, shape("extra", { parentId: "gen" })], wire, "gen"), true);
  check("a slide that is not generated never needs review", [needsReview(deck, null, "s1"), needsReview(deck, null, "nope")], [false, false]);
  const two = [...split, ...splitFrame(frameOf("other", { text: "Other" }))];
  check("reordering saved slides does not ask for review again", needsReview(moveSlides(two, ["other"], "earlier"), two, "gen"), false);

  check("no deck function changes its input", [JSON.stringify(deck), JSON.stringify(split), JSON.stringify([unsplit])], [untouched, JSON.stringify(splitFrame(unsplit)), JSON.stringify([frameOf("gen", { text: "Draft\nbody", generated: true })])]);
}

// P4b.2 templates
{
  check("the table has every template id", Object.keys(templates).sort(), [...templateIds].sort());
  let made = 0;
  const newId = () => `t-${++made}`;
  check("every template but blank has frames", templateIds.map((id) => [id, buildTemplate(id, newId).length]), [["lesson-45", 5], ["syllabus", 4], ["exit-ticket", 4], ["deck-16x9", 7], ["blank", 0]]);
  const minutes = templates["lesson-45"].frames.map((item) => Number(/\((\d+) min\)$/.exec(item.title)?.[1]));
  check("the lesson minutes sum to 45", minutes.reduce((sum, value) => sum + value, 0), 45);
  const first = buildTemplate("lesson-45", newId).map((item) => item.id);
  const second = buildTemplate("lesson-45", newId).map((item) => item.id);
  check("two builds of a template share no id", new Set([...first, ...second]).size, first.length + second.length);
  check("a frame's text is its title and then its lines", buildTemplate("exit-ticket", newId)[0]?.text, "Exit ticket\nName and date.\nAnswer on your own.");
  check("template frames are unsplit top-level frames", templateIds.flatMap((id) => buildTemplate(id, newId)).every((item) => item.kind === "frame" && !item.parentId && item.slide), true);
  const overlap = (a: Shape, b: Shape) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const id of templateIds.filter((item) => templates[item].mode === "freeform")) {
    const frames = buildTemplate(id, newId);
    check(`${id} frames do not overlap`, frames.some((a, i) => frames.some((b, j) => i < j && overlap(a, b))), false);
  }
  check("freeform frames sit in rows of three, 40 px apart, from 96, 96", buildTemplate("lesson-45", newId).map((item) => [item.x, item.y, item.w, item.h]), [[96, 96, 640, 360], [776, 96, 640, 360], [1456, 96, 640, 360], [96, 496, 640, 360], [776, 496, 640, 360]]);
  check("slides templates are one row of 640 x 360 frames, 40 px apart", buildTemplate("deck-16x9", newId).map((item) => [item.x, item.y, item.w, item.h]), Array.from({ length: 7 }, (_, index) => [96 + index * 680, 96, 640, 360]));
  check("the template modes", templateIds.map((id) => templates[id].mode), ["freeform", "freeform", "slides", "slides", "slides"]);
  check("the frame presets", framePresets, [{ id: "slide", label: "Slide 16:9", w: 640, h: 360 }, { id: "a4", label: "A4 portrait", w: 595, h: 842 }, { id: "letter", label: "Letter", w: 612, h: 792 }]);
}

// P4b.3 store
{
  const store = useSpace;
  const frameOf = (id: string, extra: Partial<Shape> = {}) => shape(id, { kind: "frame", w: 640, h: 360, ...extra });
  const deck = [frameOf("s1"), shape("kid", { parentId: "s1" }), frameOf("s2", { x: 700, y: 20 }), shape("loose"), frameOf("s3", { x: 1400 })];
  const view = () => store.getState().slidesView;
  const picked = () => store.getState().selectedIds;
  const steps = () => store.getState().past.length;
  const liveBoard = () => {
    const board = store.getState().board;
    if (!board) throw new Error("no board");
    return board;
  };
  const open = (id: string) => store.getState().openSlide(id);

  store.getState().load(boardOf(deck, "slides"));
  check("a board loads on the grid", view() === GRID, true);

  store.getState().setViewport({ w: 800, h: 600 });
  open("s2");
  check("openSlide shows the slide and selects it", [view(), picked(), steps()], [{ kind: "slide", id: "s2" }, ["s2"], 0]);
  check("openSlide fits the camera to the slide's stored box", store.getState().camera, fitCamera({ x: 700, y: 20, w: 640, h: 360 }, { w: 800, h: 600 }, FIT_PADDING));
  const kept = view();
  const camera = store.getState().camera;
  open("kid");
  open("loose");
  open("nope");
  check("openSlide ignores what is not a slide", [view() === kept, picked(), store.getState().camera === camera], [true, ["s2"], true]);
  store.getState().load(boardOf(deck, "slides"));
  check("another load goes back to the grid", view() === GRID, true);
  store.getState().setViewport({ w: 0, h: 0 });
  const unfitted = store.getState().camera;
  open("s1");
  check("with no measured stage the camera stays put", [view(), store.getState().camera === unfitted], [{ kind: "slide", id: "s1" }, true]);

  store.getState().select(["kid"]);
  store.getState().closeSlide();
  check("closeSlide returns to the grid with the open slide selected", [view() === GRID, picked(), steps()], [true, ["s1"], 0]);
  store.getState().select(["s3"]);
  store.getState().closeSlide();
  check("closeSlide on the grid changes nothing", picked(), ["s3"]);

  // A mode change resets the view, from either side of the history. The same mode again is no change.
  open("s2");
  store.getState().updateBoard({ mode: "slides" });
  check("choosing the current mode keeps the slide open", view(), { kind: "slide", id: "s2" });
  store.getState().updateBoard({ mode: "freeform" });
  check("a mode change goes back to the grid", view() === GRID, true);
  open("s2");
  store.getState().undo();
  check("undoing a mode change goes back to the grid", [liveBoard().mode, view() === GRID], ["slides", true]);
  open("s2");
  store.getState().redo();
  check("redoing a mode change goes back to the grid", [liveBoard().mode, view() === GRID], ["freeform", true]);

  // The view is re-derived from the shapes on every step.
  store.getState().load(boardOf(deck, "slides"));
  open("s2");
  store.getState().commit((draft) => ({ ...draft, shapes: draft.shapes.map((item) => (item.id === "s2" ? { ...item, fill: "#000000" } : item)) }));
  check("an edit of the open slide keeps it open", view(), { kind: "slide", id: "s2" });
  store.getState().undo();
  store.getState().redo();
  check("undo and redo keep a slide that is still there open", view(), { kind: "slide", id: "s2" });
  store.getState().load(boardOf(deck, "slides"));
  open("s2");
  store.getState().removeSelected();
  check("deleting the open slide shows the grid", [view() === GRID, ids()], [true, ["s1", "kid", "loose", "s3"]]);
  store.getState().undo();
  check("Undo brings the slide back in place and does not reopen it", [view() === GRID, ids()], [true, ["s1", "kid", "s2", "loose", "s3"]]);
  open("s2");
  store.getState().toggleHide();
  check("hiding the open slide shows the grid", view() === GRID, true);
  store.getState().load(boardOf(deck, "slides"));
  store.getState().addShape(frameOf("new", { x: 2100 }));
  open("new");
  store.getState().undo();
  check("undoing the slide that is open shows the grid", view() === GRID, true);
  open("s1");
  store.getState().commit((draft) => ({ ...draft, shapes: draft.shapes.filter((item) => item.id !== "s2") }));
  open("s3");
  store.getState().undo();
  store.getState().redo();
  check("a redo that keeps the open slide keeps it open", view(), { kind: "slide", id: "s3" });
  resetSpace();
  check("signing out forgets the view", view() === GRID, true);
  check("with no board there is nothing to move", store.getState().moveSlides("later"), "nothing");

  // moveSlides acts on the selected slides, one step each time.
  store.getState().load(boardOf(deck, "slides"));
  const order = () => slides(liveBoard().shapes).map((item) => item.id);
  store.getState().select(["s2"]);
  const before = liveBoard().shapes;
  check("a slide moves earlier", [store.getState().moveSlides("earlier"), order(), steps(), picked()], ["done", ["s2", "s1", "s3"], 1, ["s2"]]);
  check("the first slide says so and records nothing", [store.getState().moveSlides("earlier"), steps()], ["first", 1]);
  store.getState().undo();
  check("Undo restores the exact order", liveBoard().shapes, before);
  store.getState().select(["s3"]);
  check("the last slide says so and records nothing", [store.getState().moveSlides("later"), steps()], ["last", 0]);
  check("a slide moves to a place", [store.getState().moveSlides({ index: 0 }), order(), steps()], ["done", ["s3", "s1", "s2"], 1]);
  check("the place it already has records nothing", [store.getState().moveSlides({ index: 0 }), steps()], ["nothing", 1]);
  store.getState().select([]);
  check("no selection moves nothing", [store.getState().moveSlides("earlier"), steps()], ["nothing", 1]);
  store.getState().select(["kid", "loose"]);
  check("a selection without a slide moves nothing", [store.getState().moveSlides("later"), store.getState().moveSlides("earlier"), steps()], ["nothing", "nothing", 1]);

  // draftFrame: pure, with ids from the caller.
  const counter = () => {
    let made = 0;
    return () => `n${++made}`;
  };
  const board: Board = { ...boardOf(deck, "slides"), log: [{ id: "old", kind: "note", text: "Earlier" }] };
  const untouched = JSON.stringify(board);
  const drafted = draftFrame(board, "Water cycle\nTwo examples", counter());
  const added = drafted.shapes.slice(deck.length);
  const made = added[0];
  if (!made) throw new Error("no drafted frame");
  check("a draft keeps every shape it had", drafted.shapes.slice(0, deck.length), deck);
  check("a drafted frame is a generated 640 x 360 top-level slide", [made.kind, made.parentId, made.w, made.h, made.generated, made.slide, made.id], ["frame", undefined, 640, 360, true, true, "shape-n1"]);
  check("its words are its text part, which is not itself marked", added.slice(1).map((item) => [item.parentId, item.kind, item.text, item.w, item.h, "generated" in item]), [["shape-n1", "text", "Water cycle\nTwo examples", 592, 304, false]]);
  check("the draft is the newest slide", slides(drafted.shapes).at(-1)?.id, "shape-n1");
  check("the drafted step links to the new slide by its title", drafted.log.find((entry) => entry.kind === "step"), { id: "log-n3", kind: "step", label: "Drafted 1 frame", state: "done", items: [{ text: "Water cycle", shapeId: "shape-n1" }] });
  check("a draft adds the ask, the steps and the note, in that order", drafted.log.map((entry) => (entry.kind === "step" ? entry.label : entry.text)), ["Earlier", "Water cycle\nTwo examples", "Drafted 1 frame", "Check gaps", NO_FILE_NOTE]);
  check("the note is last", drafted.log.at(-1)?.kind, "note");
  check("a draft with no words is a Draft section", [draftFrame(board, "", counter()).shapes.at(-1)?.text, draftFrame(board, "", counter()).log.find((entry) => entry.kind === "user")?.kind], ["Draft section", "user"]);
  const long = draftFrame(board, "w".repeat(MAX_TEXT + 10), counter());
  check("nothing a draft writes is longer than the server takes", [long.shapes.at(-1)?.text.length, JSON.stringify(long.log.find((entry) => entry.kind === "step")).length < MAX_TEXT + 200], [MAX_TEXT, true]);

  const revisable = [frameOf("f1", { generated: undefined }), shape("f1-text", { kind: "text", parentId: "f1", text: "Hook" }), frameOf("f2", { text: "Bare" }), frameOf("f3"), shape("f3-text", { kind: "text", parentId: "f3", text: "Left alone" }), shape("note", { kind: "text", text: "Loose" }), frameOf("shut", { locked: true, text: "Shut" })];
  const source: Board = boardOf(revisable);
  const revised = draftFrame(source, "Shorter", counter(), ["f1", "f2", "note", "shut"]);
  const byId = (id: string) => revised.shapes.find((item) => item.id === id);
  const SUFFIX = " (Sample revision, check before use.)";
  check("a revision tags the words it may edit", ["f1-text", "f2", "note", "f3-text", "shut"].map((id) => byId(id)?.text), [`Hook${SUFFIX}`, `Bare${SUFFIX}`, `Loose${SUFFIX}`, "Left alone", "Shut"]);
  check("a revision marks the frame of what it edited, and only a frame", ["f1", "f1-text", "f2", "note", "f3", "shut"].map((id) => byId(id)?.generated ?? false), [true, false, true, false, false, false]);
  check("a revision of a part marks its slide", draftFrame(source, "", counter(), ["f3-text"]).shapes.find((item) => item.id === "f3")?.generated, true);
  check("a revision adds no shape and logs its steps with the note last", [revised.shapes.length, revised.log.map((entry) => (entry.kind === "step" ? entry.label : entry.text))], [revisable.length, ["Shorter", "Draft section", "Check gaps", NO_FILE_NOTE]]);
  const nothing = draftFrame(source, "Shorter", counter(), ["shut"]);
  check("a revision with nothing it may edit changes nothing", [nothing.shapes === source.shapes, nothing.log === source.log, draftFrame(source, "", counter(), []).log === source.log], [true, true, true]);
  // A new "Draft section" box would lie on top of words the slide already has.
  const covered = (items: Shape[]) => {
    const before: Board = boardOf(items);
    const after = draftFrame(before, "Shorter", counter(), ["f"]);
    return [after.shapes.map((item) => item.id), after.shapes.find((item) => item.id === "t")?.text, after.log === before.log];
  };
  const words = (parentId: string, extra: Partial<Shape> = {}) => shape("t", { kind: "text", parentId, text: "Hook", ...extra });
  check("a slide whose words are locked gets no box over them", covered([frameOf("f"), words("f", { locked: true })]), [["f", "t"], "Hook", true]);
  check("words grouped in a slide are revised where they are", covered([frameOf("f"), shape("g", { kind: "group", parentId: "f" }), words("g")]), [["f", "g", "t"], `Hook${SUFFIX}`, false]);
  check("words in a locked group are left alone, with no box over them", covered([frameOf("f"), shape("g", { kind: "group", parentId: "f", locked: true }), words("g")]), [["f", "g", "t"], "Hook", true]);
  check("draftFrame leaves the board as it was", [JSON.stringify(board), source.shapes === revisable && revisable[1]?.text], [untouched, "Hook"]);

  // A draft stays Draft-AI until it is saved as it is.
  store.getState().load(boardOf(deck, "slides"));
  const next = draftFrame(liveBoard(), "Review me", counter());
  store.getState().commit((draft) => ({ ...draft, ...next }));
  const review = () => needsReview(liveBoard().shapes, store.getState().saved?.shapes ?? null, "shape-n1");
  check("a new draft needs review, as one step", [review(), steps()], [true, 1]);
  store.getState().markSaved(contentOf(liveBoard()));
  check("a saved draft does not", review(), false);
  store.getState().commit((draft) => ({ ...draft, shapes: draft.shapes.map((item) => (item.parentId === "shape-n1" ? { ...item, text: "Edited" } : item)) }));
  check("an edit asks for review again", review(), true);
}

// P4b.5 grid: adding slides, what an open slide lets you select, and the tools and keys of each layout
{
  const store = useSpace;
  const view = () => store.getState().slidesView;
  const picked = () => store.getState().selectedIds;
  const steps = () => store.getState().past.length;
  const shapesNow = () => store.getState().board?.shapes ?? [];
  const frameOf = (id: string, partial: Partial<Shape> = {}) => shape(id, { kind: "frame", w: 640, h: 360, ...partial });
  const deck = [frameOf("s1", { x: 80, y: 80 }), shape("kid", { parentId: "s1", x: 10, y: 10 }), frameOf("s2", { x: 700, y: 20, w: 595, h: 842 }), shape("loose"), frameOf("gone", { hidden: true })];

  store.getState().load(boardOf(deck, "slides"));
  check("a slide is added", store.getState().addSlide(), "done");
  const added = slides(shapesNow()).at(-1);
  if (!added) throw new Error("no added slide");
  check("a new slide is a 640 x 360 top-level frame beside the last one", [added.kind, added.parentId, added.w, added.h, added.x, added.y, added.text, added.slide, "generated" in added], ["frame", undefined, 640, 360, 1335, 20, "", true, false]);
  check("it comes right after the last slide, before what followed it", shapesNow().map((item) => item.id), ["s1", "kid", "s2", added.id, "loose", "gone"]);
  check("it is selected, as one step", [picked(), steps()], [[added.id], 1]);
  store.getState().load(boardOf([shape("only")], "slides"));
  store.getState().addSlide();
  check("the first slide of a deck goes last in the list", shapesNow().map((item) => [item.id === "only", item.kind]), [[true, "rect"], [false, "frame"]]);
  store.getState().load(boardOf(Array.from({ length: MAX_SHAPES }, (_, index) => shape(`r${index}`)), "slides"));
  check("a full board takes no slide", [store.getState().addSlide(), shapesNow().length, steps()], ["full", MAX_SHAPES, 0]);

  // An open slide shows only itself, so a selection that reaches outside it goes back to the grid.
  store.getState().load(boardOf(deck, "slides"));
  store.getState().openSlide("s1");
  store.getState().select(["kid"]);
  check("selecting a part of the open slide keeps it open", view(), { kind: "slide", id: "s1" });
  store.getState().toggleSelect("s1");
  check("so does Shift-adding the slide itself", view(), { kind: "slide", id: "s1" });
  store.getState().select([]);
  check("and selecting nothing", view(), { kind: "slide", id: "s1" });
  store.getState().selectAll();
  check("select all in an open slide takes that slide", [picked(), view()], [["s1"], { kind: "slide", id: "s1" }]);
  store.getState().select(["s2"]);
  check("selecting another slide shows the grid with it selected", [view() === GRID, picked()], [true, ["s2"]]);
  store.getState().openSlide("s1");
  store.getState().toggleSelect("loose");
  check("Shift-adding a shape outside shows the grid", view() === GRID, true);

  // Tools: placed shapes belong to the open slide, and a tool the layout refuses is not armed by its key.
  const key = (value: string) => ({ key: value, code: "", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: null, preventDefault() {} }) as unknown as KeyboardEvent;
  const press = (value: string) => {
    const id = shortcutFor(key(value));
    if (id) runShortcut(id, key(value), { onSave: () => {}, notify: () => {} });
  };
  const armed = (value: string) => {
    store.getState().setTool("select");
    press(value);
    return store.getState().tool;
  };
  store.getState().load(boardOf(deck, "slides"));
  check("the grid arms no tool that adds", ["f", "r", "o", "t", "p", "c"].map(armed), ["select", "select", "select", "select", "select", "select"]);
  store.getState().openSlide("s1");
  check("an open slide arms every tool but Frame", ["f", "r", "o", "t", "p", "c"].map(armed), ["select", "rect", "ellipse", "text", "draw", "comment"]);
  store.getState().setTool("text");
  store.getState().closeSlide();
  check("leaving a slide puts the tool down", store.getState().tool, "select");
  store.getState().load(boardOf(deck));
  store.getState().setTool("frame");
  store.getState().updateBoard({ mode: "slides" });
  check("so does a mode change", store.getState().tool, "select");
  store.getState().load(boardOf([frameOf("shut", { locked: true })], "slides"));
  store.getState().openSlide("shut");
  check("a locked slide arms no tool that adds to it", ["r", "t", "c"].map(armed), ["select", "select", "select"]);

  // Esc: deselect first, then back to the grid.
  store.getState().load(boardOf(deck, "slides"));
  store.getState().openSlide("s1");
  press("Escape");
  check("Esc deselects first", [picked(), view()], [[], { kind: "slide", id: "s1" }]);
  press("Escape");
  check("Esc again returns to the grid with that slide selected", [view() === GRID, picked()], [true, ["s1"]]);

  // The camera does not pan under the grid.
  store.getState().select([]);
  const camera = store.getState().camera;
  press("ArrowDown");
  check("an arrow with nothing selected leaves the grid's camera", store.getState().camera === camera, true);
}

// P4b.6 grid keyboard: the message channel, and what Delete says in Slides
{
  const store = useSpace;
  const frameOf = (id: string, extra: Partial<Shape> = {}) => shape(id, { kind: "frame", w: 640, h: 360, slide: true, ...extra });
  const deck = [frameOf("s1"), shape("p1", { parentId: "s1" }), frameOf("s2"), frameOf("s3", { locked: true })];

  store.getState().load(boardOf(deck, "slides"));
  store.getState().say("Slide 4 added");
  check("say holds a message", store.getState().message, "Slide 4 added");
  store.getState().select(["s1"]);
  check("the same selection keeps it", store.getState().message, "Slide 4 added");
  store.getState().select(["s2"]);
  check("the next selection change clears it", store.getState().message, null);
  store.getState().say("Slide 4 added");
  store.getState().load(boardOf(deck, "slides"));
  check("a new board starts with no message", store.getState().message, null);

  const toasts: { text: string; undo?: () => void }[] = [];
  const ctx = { onSave: () => undefined, notify: (text: string, action?: { label: string; onClick: () => void }) => void toasts.push({ text: action ? `${text} / ${action.label}` : text, undo: action?.onClick }) };
  const remove = (shapes: Shape[], chosen: string[], mode: Board["mode"] = "slides") => {
    toasts.length = 0;
    store.getState().load(boardOf(shapes, mode));
    store.getState().select(chosen);
    runShortcut("delete", { preventDefault() {}, repeat: false, target: null, key: "Delete" } as unknown as KeyboardEvent, ctx);
    return toasts.map((item) => item.text);
  };

  check("one slide", remove(deck, ["s2"]), ["Slide deleted / Undo"]);
  toasts[0]?.undo?.();
  check("Undo restores it, as the undo of that step", [ids(), store.getState().past.length], [["s1", "p1", "s2", "s3"], 0]);
  check("two slides, counted without their parts", remove(deck, ["s1", "s2"]), ["2 slides deleted / Undo"]);
  store.getState().updateBoard({ title: "Renamed since" });
  toasts[0]?.undo?.();
  check("Undo after another edit puts the slides back and keeps the edit", [ids(), store.getState().board?.title], [["s1", "p1", "s2", "s3"], "Renamed since"]);
  remove(deck, ["s2"]);
  store.getState().undo();
  const steps = store.getState().past.length;
  toasts[0]?.undo?.();
  check("Undo after Cmd+Z does nothing more", [ids(), store.getState().past.length], [["s1", "p1", "s2", "s3"], steps]);
  remove(deck, ["s2"]);
  store.getState().load(boardOf([frameOf("other")], "slides"));
  toasts[0]?.undo?.();
  check("Undo leaves another board alone", ids(), ["other"]);
  check("a locked slide stays and nothing is said", remove(deck, ["s3"]), []);
  check("a part inside a slide is not a slide", remove(deck, ["p1"]), []);
  check("Freeform says nothing", remove(deck, ["s2"], "freeform"), []);
}

// P4b.7 reorder: the two keys, what a move says, and one order for the grid, the exports and Layers
{
  const store = useSpace;
  const frameOf = (id: string, extra: Partial<Shape> = {}) => shape(id, { kind: "frame", w: 640, h: 360, slide: true, text: `${id} words`, ...extra });
  const deck = [frameOf("s1"), shape("kid", { kind: "text", parentId: "s1", text: "Typed title\nSecond line" }), frameOf("s2"), shape("loose"), frameOf("hid", { hidden: true }), frameOf("inner", { parentId: "s1" }), frameOf("s3", { text: "" })];
  const board = () => {
    const current = store.getState().board;
    if (!current) throw new Error("no board");
    return current;
  };
  const order = () => slides(board().shapes).map((item) => item.id);

  check("the two reorder rows", shortcuts.filter((row) => row.id === "slide-earlier" || row.id === "slide-later"), [
    { id: "slide-earlier", label: "Move slide earlier", keys: "Alt+ArrowUp", group: "View" },
    { id: "slide-later", label: "Move slide later", keys: "Alt+ArrowDown", group: "View" },
  ]);
  const press = (init: Partial<KeyboardEvent>) => shortcutFor({ key: "", code: "", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...init } as KeyboardEvent);
  check("Alt+Up and Alt+Down match", [press({ key: "ArrowUp", altKey: true }), press({ key: "ArrowDown", altKey: true })], ["slide-earlier", "slide-later"]);
  check("a plain arrow is still a nudge, and more modifiers are nothing", [press({ key: "ArrowUp" }), press({ key: "ArrowUp", altKey: true, metaKey: true }), press({ key: "ArrowUp", altKey: true, shiftKey: true }), press({ key: "ArrowLeft", altKey: true })], ["nudge", null, null, null]);
  check("a Mac shows arrows, other platforms the key names", [formatKeys("Alt+ArrowUp", true), formatKeys("Alt+ArrowDown", true), formatKeys("Alt+ArrowUp", false)], ["\u2325\u2191", "\u2325\u2193", "Alt+ArrowUp"]);

  let prevented = 0;
  const run = (id: "slide-earlier" | "slide-later") =>
    runShortcut(id, { preventDefault: () => void (prevented += 1), repeat: false, target: null, key: "" } as unknown as KeyboardEvent, { onSave: () => undefined, notify: () => {} });
  const state = () => [order(), store.getState().past.length, store.getState().message];

  resetSpace();
  run("slide-earlier");
  check("with no board the key does nothing", store.getState().board, null);

  store.getState().load(boardOf(deck, "slides"));
  store.getState().select(["s2"]);
  prevented = 0;
  run("slide-earlier");
  check("Alt+Up moves the slide, says where, and takes the key", [...state(), prevented], [["s2", "s1", "s3"], 1, "Slide moved to position 1 of 3", 1]);
  const said = store.getState().said;
  run("slide-earlier");
  check("at the start it says so and records nothing", state(), [["s2", "s1", "s3"], 1, "This is the first slide."]);
  run("slide-earlier");
  check("the same line twice counts twice, so it is spoken again", store.getState().said - said, 2);
  store.getState().select(["s3"]);
  run("slide-later");
  check("at the end it says so", state(), [["s2", "s1", "s3"], 1, "This is the last slide."]);
  store.getState().select(["s2", "s1"]);
  run("slide-later");
  check("two slides move together, and the first of them is named", state(), [["s3", "s2", "s1"], 2, "Slide moved to position 2 of 3"]);

  // A drop is given as the place in the deck to put the slides before.
  const drop = (id: string, at: number) => {
    dropSlides(id, at);
    return [order(), store.getState().selectedIds];
  };
  store.getState().load(boardOf(deck, "slides"));
  check("a dropped slide that was not selected becomes the selection", drop("s3", 0), [["s3", "s1", "s2"], ["s3"]]);
  check("a drop is one step and says where", [store.getState().past.length, store.getState().message], [1, "Slide moved to position 1 of 3"]);
  check("dropped beside itself it stays", [drop("s3", 1), store.getState().past.length], [[["s3", "s1", "s2"], ["s3"]], 1]);
  store.getState().select(["s3", "s1"]);
  check("a dropped selected slide takes the selection with it", drop("s1", 3), [["s2", "s3", "s1"], ["s3", "s1"]]);

  store.getState().load(boardOf(deck, "freeform"));
  store.getState().select(["s2"]);
  run("slide-earlier");
  check("Freeform ignores the keys", state(), [["s1", "s2", "s3"], 0, null]);
  store.getState().load(boardOf(deck, "slides"));
  store.getState().openSlide("s2");
  run("slide-earlier");
  check("so does an open slide", state(), [["s1", "s2", "s3"], 0, null]);

  // Both exports read this list.
  check("the exports get every visible top-level frame, with its name and its words", deckSlides(deck), [
    { id: "s1", title: "Typed title", body: "Typed title\nSecond line" },
    { id: "s2", title: "s2 words", body: "s2 words" },
    { id: "s3", title: "Slide 3", body: "" },
  ]);

  // One order: the slides, the export list and the top-level frames of Layers, after every kind of change.
  const layers = (shapes: Shape[]) => {
    // Every frame row is named "Frame", so each shape is handed over as a text named by its id. The order depends only on the list.
    const rows = shapes.map((item): Shape => ({ ...item, kind: "text", text: item.id }));
    const html = renderToStaticMarkup(createElement(LayerTree, { shapes: rows, selectedIds: [], onSelect: () => {}, onToggle: () => {} }));
    const named = Array.from(html.matchAll(/aria-label="Layer ([^"]+)"/g), (match) => match[1]);
    const frames = new Set(slides(shapes).map((item) => item.id));
    // Layers lists the top of the stack first: the deck read from the end.
    return named.filter((id) => frames.has(id ?? "")).reverse();
  };
  const agree = (step: string) => {
    const { shapes } = board();
    check(`${step}: exports`, deckSlides(shapes).map((item) => item.id), order());
    check(`${step}: Layers`, layers(shapes), order());
  };
  store.getState().load(boardOf([frameOf("s1"), frameOf("s2"), shape("loose"), frameOf("s3"), frameOf("s4")], "slides"));
  agree("load");
  const changes: [string, () => void][] = [
    ["reorder", () => void (store.getState().select(["s4"]), store.getState().moveSlides({ index: 0 }))],
    ["delete", () => void (store.getState().select(["s2"]), store.getState().removeSelected())],
    ["hide", () => void (store.getState().select(["s1"]), store.getState().toggleHide())],
    ["duplicate", () => void (store.getState().select(["s4"]), duplicateSelection())],
    ["paste", () => void (store.getState().select(["s3"]), copySelection(), pasteClipboard())],
    ["bring forward", () => void (store.getState().select(["s4"]), store.getState().arrange("forward"))],
    ["undo", () => store.getState().undo()],
    ["redo", () => store.getState().redo()],
  ];
  for (const [step, change] of changes) {
    const before = board().shapes;
    change();
    check(`${step} changed the board`, board().shapes === before, false);
    agree(step);
  }

  // One order is also the stacking order (question 9).
  store.getState().load(boardOf([frameOf("s1"), frameOf("s2"), frameOf("s3")], "freeform"));
  store.getState().select(["s1"]);
  store.getState().arrange("forward");
  check("in Freeform, Bring forward on a frame moves it one slide later", order(), ["s2", "s1", "s3"]);
}

// P4b.8 present
{
  const idle: PresentState = { kind: "idle" };
  const ids = ["a", "b", "c", "d", "e", "f"];
  const at = (state: PresentState) => (state.kind === "presenting" ? state.index : null);
  const start = (from: string | null, list: readonly string[] = ids) => present(idle, { type: "start", ids: list, at: from });
  check("start opens at a known id", start("c"), { kind: "presenting", ids, index: 2 });
  check("start at an unknown id, or at none, opens at the first", [at(start("nope")), at(start(null))], [0, 0]);
  check("an empty deck stays idle, as the same object", [present(idle, { type: "start", ids: [], at: null }) === idle, shown(idle)], [true, null]);

  const first = start("a");
  const last = start("f");
  check("next and prev stop at both ends, as the same object", [present(first, { type: "prev" }) === first, present(last, { type: "next" }) === last], [true, true]);
  check("next and prev step", [at(present(first, { type: "next" })), at(present(last, { type: "prev" }))], [1, 4]);
  check("first and last jump", [at(present(last, { type: "first" })), at(present(first, { type: "last" }))], [0, 5]);
  check("first at the first and last at the last are no-ops", [present(first, { type: "first" }) === first, present(last, { type: "last" }) === last], [true, true]);
  check("idle ignores every move and exit", (["next", "prev", "first", "last", "exit"] as const).map((type) => present(idle, { type }) === idle), [true, true, true, true, true]);
  check("exit ends", present(first, { type: "exit" }), idle);

  const title = (id: string) => (id === "c" ? "Hook" : id);
  check("shown is the slide on screen", [shown(start("c")), shown(idle)], ["c", null]);
  check("readout", readout(start("c"), title), { label: "3 / 6", percent: 50, announcement: "Slide 3 of 6, Hook" });
  check("readout of one slide is full", readout(start(null, ["a"]), title), { label: "1 / 1", percent: 100, announcement: "Slide 1 of 1, a" });
  check("readout rounds the percent", readout(start("a", ["a", "b", "c"]), title)?.percent, 33);
  check("idle has no readout", readout(idle, title), null);

  const row = shortcuts.find((item) => item.id === "present");
  check("the present row", row, { id: "present", label: "Present", keys: "Mod+Alt+Enter", group: "View" });
  const press = (init: Partial<KeyboardEvent>) => shortcutFor({ key: "", code: "", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...init } as KeyboardEvent);
  check("Mod+Alt+Enter presents, a plain Enter does not", [press({ key: "Enter", metaKey: true, altKey: true }), press({ key: "Enter", ctrlKey: true, altKey: true }), press({ key: "Enter" })], ["present", "present", "place-armed"]);

  const store = useSpace;
  const frameOf = (id: string, extra: Partial<Shape> = {}) => shape(id, { kind: "frame", w: 640, h: 360, slide: true, text: `${id} words`, ...extra });
  const deck = [frameOf("s1"), frameOf("s2"), shape("kid", { parentId: "s2" }), shape("loose"), frameOf("hid", { hidden: true }), frameOf("s3")];
  let prevented = 0;
  let saves = 0;
  const fake = (init: Partial<KeyboardEvent> = {}) => ({ preventDefault: () => void (prevented += 1), shiftKey: false, ctrlKey: false, metaKey: false, key: "", code: "", repeat: false, target: null, ...init }) as unknown as KeyboardEvent;
  const run = (id: Parameters<typeof runShortcut>[0], init: Partial<KeyboardEvent> = {}) => runShortcut(id, fake(init), { onSave: () => void (saves += 1), notify: () => {} });
  const state = () => store.getState();
  const current = () => shown(state().presentation);

  // The row survives with no board, and with a board that has no slides.
  resetSpace();
  run("present");
  check("with no board nothing is presented", state().presentation, idle);
  state().load(boardOf([shape("a")], "slides"));
  run("present");
  check("with no slides nothing is presented, and the chord is taken", [state().presentation, prevented > 0], [idle, true]);

  state().load(boardOf(deck, "slides"));
  state().select([]);
  startPresent();
  check("with nothing selected it starts at the first, hidden slides left out", state().presentation, { kind: "presenting", ids: ["s1", "s2", "s3"], index: 0 });
  exitPresent();
  state().select(["kid"]);
  startPresent();
  check("a selected part starts at its slide", current(), "s2");
  exitPresent();
  state().openSlide("s3");
  state().select([]);
  startPresent();
  check("an open slide starts there", current(), "s3");
  state().dispatchPresent({ type: "first" });
  exitPresent();
  check("exit selects the shown slide, and another slide than the open one shows the grid", [state().presentation, state().selectedIds, state().slidesView === GRID], [idle, ["s1"], true]);

  state().load(boardOf(deck));
  state().select(["s2"]);
  state().setTool("rect");
  state().openShortcutSheet(null);
  run("present");
  check("the key starts in Freeform too, and closes the sheet", [current(), state().shortcutSheet], ["s2", null]);
  const before = [state().board?.shapes, state().past.length, state().tool, state().selectedIds];
  prevented = 0;
  saves = 0;
  for (const item of shortcuts) run(item.id);
  check("editor keys do nothing while presenting", [state().board?.shapes === before[0], state().past.length, state().tool, state().selectedIds, saves, state().shortcutSheet, current()], [true, before[1], before[2], before[3], 0, null, "s2"]);
  check("a plain key is left to the overlay and the browser", prevented, 0);
  run("save", { metaKey: true });
  run("send-backward", { ctrlKey: true });
  check("a chord is still taken from the browser", [prevented, saves], [2, 0]);
  state().load(boardOf(deck));
  check("a new board is not presented", state().presentation, idle);
  startPresent();
  resetSpace();
  check("sign out ends it", state().presentation, idle);
}

// P4b.9 frame presets: the size the Frame tool and Add slide use
{
  const store = useSpace;
  const size = (made: Shape | undefined) => (made ? [made.w, made.h] : null);
  const lastSize = () => size(slides(store.getState().board?.shapes ?? []).at(-1));
  check("with no preset a frame keeps its own size", size(newShape("frame", 0, 0)), [320, 180]);
  check("a preset sizes a new frame", [size(newShape("frame", 0, 0, undefined, "slide")), size(newShape("frame", 0, 0, undefined, "a4")), size(newShape("frame", 0, 0, undefined, "letter"))], [[640, 360], [595, 842], [612, 792]]);
  check("and no other kind", [size(newShape("rect", 0, 0, undefined, "a4")), size(newShape("text", 0, 0, undefined, "a4"))], [[320, 180], [220, 80]]);

  resetSpace();
  store.getState().load(boardOf([], "slides"));
  store.getState().addSlide();
  check("with none picked a new slide is 16:9", lastSize(), [640, 360]);
  store.getState().pickFramePreset("a4");
  check("picking one arms Frame and is not an edit", [store.getState().tool, store.getState().framePreset, store.getState().past.length], ["frame", "a4", 1]);
  store.getState().load(boardOf([], "slides"));
  store.getState().addSlide();
  check("Add slide uses the last preset, on another board too", lastSize(), [595, 842]);
  resetSpace();
  check("sign out forgets it", store.getState().framePreset, null);
}

// P4b.11 library citations: what a document becomes in each layout, and its source staying with it
{
  const store = useSpace;
  const state = () => store.getState();
  const doc = { id: "doc-sample", title: "Sample Lab Safety" };
  const cite = { docId: "doc-sample", title: "Sample Lab Safety", page: 1 };
  const made = (layout: "free" | "grid" | "slide", preset: "a4" | null = null) => {
    const { kind, w, h, text, parentId, cite: source } = citedShape(doc, layout, preset);
    return { kind, w, h, text, parentId, cite: source };
  };
  check("in Freeform it is a frame with the title", made("free"), { kind: "frame", w: 320, h: 180, text: doc.title, parentId: undefined, cite });
  check("on the grid it is a slide", made("grid"), { kind: "frame", w: 640, h: 360, text: doc.title, parentId: undefined, cite });
  check("on the grid it takes the last frame preset", [made("grid", "a4").w, made("grid", "a4").h], [595, 842]);
  check("in an open slide it is a text shape", made("slide"), { kind: "text", w: 220, h: 80, text: doc.title, parentId: undefined, cite });

  const listed = freshDb().documents;
  const real = { id: "doc-safety", title: "Sample Lab Safety" };
  const drag = (type: string, data: string) => docFromDrag({ getData: (asked: string) => (asked === type ? data : "") }, listed);
  check("a library card's drag is read back", drag(SPACE_DOC_TYPE, JSON.stringify(real)), real);
  check("the title is the document's, not the drag's", drag(SPACE_DOC_TYPE, JSON.stringify({ id: "doc-safety", title: "Forged" })), real);
  check(
    "an unknown, unapproved or badly formed id is not a document",
    ["doc-nope", "doc-attendance-old", "\ud800", 1].map((id) => drag(SPACE_DOC_TYPE, JSON.stringify({ id, title: "x" }))),
    [null, null, null, null],
  );
  check("anything else is not a document", [drag("text/plain", real.title), drag(SPACE_DOC_TYPE, "{"), drag(SPACE_DOC_TYPE, "null"), drag(SPACE_DOC_TYPE, JSON.stringify({ title: "x" }))], [null, null, null, null]);

  const notes: string[] = [];
  const notify = (text: string) => void notes.push(text);
  const shapesNow = () => state().board?.shapes ?? [];
  const cited = () => shapesNow().filter((item) => item.cite);
  const added = () => cited().at(-1);

  resetSpace();
  state().load(boardOf([]));
  addCitedDoc(doc, notify);
  check("a click in Freeform lands at the usual place, as one step", [added()?.kind, added()?.x, added()?.y, added()?.parentId, state().past.length], ["frame", 140, 160, undefined, 1]);
  check("the frame carries the source and its text part does not", [cited().length, shapesNow().length], [1, 2]);
  addCitedDoc(doc, notify, { x: 7, y: 9 });
  check("a drop lands where it was let go", [added()?.x, added()?.y], [7, 9]);

  state().load(boardOf([shape("s1", { kind: "frame", x: 300, y: 200, w: 640, h: 360 }), shape("loose")], "slides"));
  addCitedDoc(doc, notify);
  check("on the grid it is a new slide after the last, beside it", [slides(shapesNow()).map((slide) => slide.id === added()?.id), added()?.x, added()?.y, state().selectedIds, state().slidesView], [[false, true], 980, 200, [added()?.id], GRID]);

  state().load(boardOf([shape("s1", { kind: "frame", x: 300, y: 200, w: 640, h: 360 })], "slides"));
  state().openSlide("s1");
  addCitedDoc(doc, notify);
  check("a click in an open slide puts a text shape in the middle of it", [added()?.kind, added()?.parentId, added()?.x, added()?.y, state().slidesView], ["text", "s1", 210, 140, { kind: "slide", id: "s1" }]);
  addCitedDoc(doc, notify, { x: 340, y: 260 });
  check("a drop there is in the slide's own coordinates", [added()?.parentId, added()?.x, added()?.y], ["s1", 40, 60]);

  state().load(boardOf([shape("s1", { kind: "frame", w: 640, h: 360, locked: true })], "slides"));
  state().openSlide("s1");
  addCitedDoc(doc, notify);
  check("a locked slide takes nothing", [shapesNow().length, notes.splice(0)], [1, [LOCKED_NOTE]]);
  state().load(boardOf(Array.from({ length: MAX_SHAPES - 1 }, (_, index) => shape(`f${index}`))));
  addCitedDoc(doc, notify);
  check("a board with no room for the frame and its text says so", [shapesNow().length, notes.splice(0)], [MAX_SHAPES - 1, [BOARD_FULL_NOTE]]);

  resetSpace();
  useSpaceClipboard.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
  state().load(boardOf([shape("a", { kind: "text", cite }), shape("b")]));
  state().select(["a", "b"]);
  state().groupSelected();
  check("a source survives group", shapesNow().find((item) => item.id === "a")?.cite, cite);
  duplicateSelection();
  check("and duplicate", cited().map((item) => item.cite), [cite, cite]);
  copySelection();
  pasteClipboard();
  check("and paste", cited().map((item) => item.cite), [cite, cite, cite]);

  state().load(boardOf([]));
  addCitedDoc(doc, notify);
  duplicateSelection();
  copySelection();
  pasteClipboard();
  check("a cited frame keeps one source through duplicate and paste", [cited().map((item) => item.kind), cited().length], [["frame", "frame", "frame"], 3]);

  // Enter on the chip follows the link, whatever tool is armed.
  const before = globalThis.Element;
  class Fake {
    constructor(private readonly link: boolean) {}
    matches() {
      return false;
    }
    closest(selector: string) {
      if (selector === "a[href]") return this.link ? this : null;
      return this;
    }
  }
  Object.assign(globalThis, { Element: Fake, document: { body: null } });
  state().load(boardOf([]));
  state().setViewport({ w: 800, h: 600 });
  state().setTool("rect");
  check("Enter on a link places nothing", [placeArmedShape(new Fake(true) as unknown as EventTarget), shapesNow().length], [false, 0]);
  check("Enter on a shape still does", [placeArmedShape(new Fake(false) as unknown as EventTarget), shapesNow().length], [true, 1]);
  Reflect.deleteProperty(globalThis, "document");
  Object.assign(globalThis, { Element: before });
  resetSpace();
}

// P4b.12 agent log: a revision names the library documents whose chips sit on what it edits
{
  const cite = (docId: string, title: string) => ({ docId, title, page: 1 });
  const alpha = cite("doc-a", "Sample Alpha");
  const beta = cite("doc-b", "Sample Beta");
  const words = (id: string, parentId: string | undefined, extra: Partial<Shape> = {}) => shape(id, { kind: "text", parentId, text: "Words", ...extra });
  const shapes = [
    shape("f1", { kind: "frame", cite: alpha }),
    words("f1-text", "f1", { cite: alpha }),
    shape("f2", { kind: "frame" }),
    words("f2-text", "f2"),
    words("f2-more", "f2", { cite: beta }),
    shape("f3", { kind: "frame", cite: cite("doc-c", "Sample Gamma") }),
    shape("plain", { kind: "frame", text: "No chip" }),
    shape("g", { kind: "group" }),
    words("g-bare", "g"),
    words("g-cited", "g", { cite: beta }),
  ];
  check("each document counts once, wherever its chips sit on the frames", linkedSources(shapes, ["f1", "f2"]), [alpha, beta]);
  check("frames that are not being revised are left out", linkedSources(shapes, ["f1"]), [alpha]);
  check("no chip, no source", [linkedSources(shapes, ["plain"]), linkedSources(shapes, [])], [[], []]);
  check("the step says one source or several", [linkedLabel(1), linkedLabel(2)], ["Linked 1 library source", "Linked 2 library sources"]);

  let made = 0;
  const run = (revise?: string[]) => draftFrame(boardOf(shapes), "Shorter", () => `n${++made}`, revise).log;
  const steps = (log: Board["log"]) => log.flatMap((entry) => (entry.kind === "step" ? [entry] : []));
  const labels = (log: Board["log"]) => log.map((entry) => (entry.kind === "step" ? entry.label : entry.text));
  const both = run(["f1", "f2"]);
  check("a revision of two chip frames logs one source step, and the note stays last", labels(both), ["Shorter", "Linked 2 library sources", "Draft section", "Check gaps", NO_FILE_NOTE]);
  check("its items are the two pages, linked into the library", steps(both)[0]?.items, [
    { text: "Sample Alpha, p. 1", href: "/library/doc-a#doc-page-1" },
    { text: "Sample Beta, p. 1", href: "/library/doc-b#doc-page-1" },
  ]);
  check("a part of a slide brings the slide's chips", labels(run(["f2-text"]))[1], "Linked 1 library source");
  check("a cited text in a group counts by itself", labels(run(["g-cited"]))[1], "Linked 1 library source");
  check("its neighbor's chip does not", labels(run(["g-bare"])), ["Shorter", "Draft section", "Check gaps", NO_FILE_NOTE]);
  check("a revision with no chip has no source step", labels(run(["plain"])), ["Shorter", "Draft section", "Check gaps", NO_FILE_NOTE]);
  const plain = run();
  check("a new draft has no source step, whatever the board cites", labels(plain), ["Shorter", "Drafted 1 frame", "Check gaps", NO_FILE_NOTE]);
  const said = [both, plain].flat().flatMap((entry) => (entry.kind === "step" ? [entry.label, ...(entry.items ?? []).map((item) => item.text)] : [entry.text]));
  check("no line says a file was Read", said.filter((line) => /\bRead\b/.test(line)), []);
}

// P4b.13 fix wave: an export holds every word a slide shows
{
  const frameOf = (id: string, extra: Partial<Shape> = {}) => shape(id, { kind: "frame", w: 640, h: 360, ...extra });
  const words = (id: string, parentId: string | undefined, text: string, extra: Partial<Shape> = {}) => shape(id, { kind: "text", parentId, text, ...extra });
  const bodyOf = (shapes: Shape[]) => deckSlides(shapes)[0]?.body;
  const deck = [
    frameOf("s1"),
    words("first", "s1", "Practice\nA short task.", { y: 20 }),
    words("low", "s1", "Added below", { y: 300 }),
    words("mid", "s1", "Added in the middle", { y: 150 }),
    words("shy", "s1", "Hidden words", { y: 60, hidden: true }),
    shape("pin", { kind: "comment", parentId: "s1", text: "A comment", y: 80 }),
    shape("grp", { kind: "group", parentId: "s1", y: 200, w: 200, h: 60 }),
    words("deep", "grp", "Inside a group"),
    shape("shut", { kind: "group", parentId: "s1", y: 250, hidden: true }),
    words("under", "shut", "Under a hidden group"),
    words("blank", "s1", "  \n ", { y: 100 }),
    words("loose", undefined, "Not on a slide"),
  ];
  check("a slide's export body is every visible text on it, top to bottom", bodyOf(deck), "Practice\nA short task.\nAdded in the middle\nInside a group\nAdded below");
  check("its name is still the first line", deckSlides(deck)[0]?.title, "Practice");
  const side = [frameOf("s1"), words("right", "s1", "Right", { x: 300, y: 40 }), words("left", "s1", "Left", { x: 20, y: 40 })];
  check("boxes level with each other read left to right", bodyOf(side), "Left\nRight");
  const turned = [frameOf("s1", { rotation: 180 }), words("a", "s1", "Top", { y: 20 }), words("b", "s1", "Bottom", { y: 300 })];
  check("a turned slide keeps its own top", bodyOf(turned), "Top\nBottom");
  const own = [frameOf("s1", { text: "Own words" }), shape("grp", { kind: "group", parentId: "s1", y: 100 }), words("deep", "grp", "Grouped")];
  check("with no text part the frame's own words come first", bodyOf(own), "Own words\nGrouped");
}

// P4b.13 fix wave: Generate on an empty slide writes words the open slide draws
{
  const SUFFIX = " (Sample revision, check before use.)";
  const shapes = [shape("e", { kind: "frame", w: 640, h: 360, fontSize: 24, fontWeight: 600 }), shape("f", { kind: "frame", w: 640, h: 360 }), shape("f-text", { kind: "text", parentId: "f", text: "Kept" })];
  let made = 0;
  const run = (board: Board, said: string, ids: string[]) => draftFrame(board, said, () => `n${++made}`, ids);
  const said = run(boardOf(shapes, "slides"), "Water cycle", ["e"]);
  const [frame, part] = said.shapes;
  check("an empty slide takes the words in a text part of its own", [said.shapes.length, said.shapes.map((item) => item.id).slice(2), frame?.text, frame?.generated, part?.parentId, part?.kind, part?.text, part?.w, part?.h, "generated" in (part ?? {})], [4, ["f", "f-text"], "", true, "e", "text", "Water cycle", 592, 304, false]);
  check("its id is new", [part?.id.startsWith("shape-"), new Set(said.shapes.map((item) => item.id)).size], [true, 4]);
  check("it is logged as a revision", said.log.map((entry) => (entry.kind === "step" ? entry.label : entry.text)), ["Water cycle", "Draft section", "Check gaps", NO_FILE_NOTE]);
  check("with no words it is a Draft section", run(boardOf(shapes, "slides"), "", ["e"]).shapes[1]?.text, "Draft section");
  check("a second pass tags that part, and adds no other", run(boardOf(said.shapes, "slides"), "", ["e"]).shapes.map((item) => item.text), ["", `Water cycle${SUFFIX}`, "", "Kept"]);
  check("a slide with words is only tagged", run(boardOf(shapes, "slides"), "Shorter", ["f"]).shapes.map((item) => item.text), ["", "", `Kept${SUFFIX}`]);
  const full = boardOf([...shapes, ...Array.from({ length: MAX_SHAPES - shapes.length }, (_, index) => shape(`r${index}`))], "slides");
  const refused = run(full, "Water cycle", ["e"]);
  check("a full board takes no new part", [refused.shapes === full.shapes, refused.log === full.log], [true, true]);
}

// P4b.13 fix wave: words dropped on the slides grid
{
  const state = () => useSpace.getState();
  const notes: string[] = [];
  const notify = (text: string) => void notes.push(text);
  const texts = () => state().board?.shapes.map((item) => item.text);
  state().load(boardOf([shape("s1", { kind: "frame", w: 640, h: 360 })], "slides"));
  addDroppedText("", notify);
  addDroppedText("  \n ", notify);
  check("an empty drop adds nothing", [state().board?.shapes.length, state().past.length, notes], [1, 0, []]);
  addDroppedText("Dropped words", notify);
  check("words become one frame with them, as one step", [texts(), state().past.length], [["", "", "Dropped words"], 1]);
  state().load(boardOf(Array.from({ length: MAX_SHAPES - 1 }, (_, index) => shape(`f${index}`)), "slides"));
  addDroppedText("Dropped words", notify);
  check("a board with no room for the frame and its text says so", [state().board?.shapes.length, notes.splice(0)], [MAX_SHAPES - 1, [BOARD_FULL_NOTE]]);
}
