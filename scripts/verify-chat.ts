import { MARKER, remarkCitations, renumberMarkers, stripMarkers, type MdNode } from "../src/lib/markdown-citations";

// Chat checks. Later Phase 3 tasks append blocks below.
const check = (label: string, actual: unknown, wanted: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
    process.exit(1);
  }
};

// P3.1 markers
const sample = "Producers make food.⟦1⟧ Decomposers recycle.⟦2⟧ Extra.⟦9⟧";
const tree = (text: string): MdNode => ({
  type: "root",
  children: [{ type: "paragraph", children: [{ type: "text", value: text }] }],
});
const cites = (node: MdNode): MdNode[] => (node.type === "citation" ? [node] : (node.children ?? []).flatMap(cites));
const texts = (node: MdNode): string[] => (node.type === "text" ? [node.value ?? ""] : (node.children ?? []).flatMap(texts));

const root = tree(sample);
remarkCitations({ count: 2 })(root);
const found = cites(root);
check("two cite nodes", found.map((node) => node.index), [1, 2]);
check("cite sentence text", found.map((node) => texts(node).join("")), ["Producers make food.", " Decomposers recycle."]);
check("out of range marker stays literal", texts(root).filter((value) => !found.some((node) => texts(node).includes(value))), [" Extra.⟦9⟧"]);
check("stripMarkers", stripMarkers(sample), "Producers make food. Decomposers recycle. Extra.");
check("MARKER matches whole markers", sample.match(MARKER)?.length, 3);

const mixed = tree("Intro line. Cited line.⟦1⟧");
remarkCitations({ count: 1 })(mixed);
check("only the cited sentence is wrapped", [texts(mixed)[0], cites(mixed).map((node) => texts(node).join(""))], ["Intro line.", [" Cited line."]]);

const none = tree("No citations here.");
remarkCitations({ count: 0 })(none);
check("no markers, no cite nodes", cites(none).length, 0);

check("renumber drops a removed source and shifts the rest", renumberMarkers("A.⟦1⟧ B.⟦2⟧ C.⟦3⟧ D.⟦9⟧", [true, false, true]), "A.⟦1⟧ B. C.⟦2⟧ D.⟦9⟧");

console.log("chat ok");
