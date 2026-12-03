import { selectPrimary, selectionRoots, useSpace } from "../src/components/space-store";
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

console.log("space ok");
