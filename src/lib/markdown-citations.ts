/** A citation is `⟦n⟧` after the sentence it supports; `n` is 1-based into the message's citations. */
export const MARKER = /⟦(\d+)⟧/g;

/** The few mdast fields the plugin touches, so the app needs no `@types/mdast`. */
export type MdNode = {
  type: string;
  value?: string;
  index?: number;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, string | number> };
};
export type Root = MdNode;

/** The end of a sentence inside a run of text: `.`, `!` or `?` (and closing marks) followed by a space and more text. */
const SENTENCE_END = /[.!?]["')\]]*(?=\s+\S)/g;

function text(value: string): MdNode {
  return { type: "text", value };
}

function citation(index: number, sentence: string): MdNode {
  return {
    type: "citation",
    index,
    // react-markdown turns this into <mark data-cite="n">; the ChatMarkdown `mark` component adds the marker button.
    data: { hName: "mark", hProperties: { dataCite: index } },
    children: sentence ? [text(sentence)] : [],
  };
}

function split(value: string, count: number): MdNode[] {
  const out: MdNode[] = [];
  let cursor = 0;
  for (const match of value.matchAll(MARKER)) {
    const index = Number(match[1]);
    if (index < 1 || index > count) continue;
    const run = value.slice(cursor, match.index);
    // Only the sentence right before the marker is highlighted; earlier sentences in the run stay plain.
    let cut = 0;
    for (const end of run.matchAll(SENTENCE_END)) cut = end.index + end[0].length;
    if (cut > 0) out.push(text(run.slice(0, cut)));
    out.push(citation(index, run.slice(cut)));
    cursor = match.index + match[0].length;
  }
  if (cursor === 0) return [];
  if (cursor < value.length) out.push(text(value.slice(cursor)));
  return out;
}

/** mdast transform: the sentence before each in-range marker becomes a `citation` node. Out-of-range markers stay text. */
export function remarkCitations(options: { count: number }): (tree: Root) => void {
  const walk = (node: MdNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text" || child.value === undefined) {
        walk(child);
        return [child];
      }
      const parts = split(child.value, options.count);
      return parts.length ? parts : [child];
    });
  };
  return walk;
}

/** The answer as plain markdown without markers, for copy and previews. */
export function stripMarkers(content: string): string {
  return content.replace(MARKER, "");
}

/** What Copy puts on the clipboard: the answer without its markers, then the pages it leans on. No sources, no Sources line. */
export function copyWithSources(content: string, citations: { title: string; page: number }[]): string {
  const text = stripMarkers(content);
  if (citations.length === 0) return text;
  return `${text}\n\nSources: ${citations.map((citation) => `${citation.title}, page ${citation.page}`).join("; ")}`;
}

/** Renumber markers after some citations were dropped. `keep[i]` says whether citation i + 1 stays; dropped markers vanish. */
export function renumberMarkers(content: string, keep: boolean[]): string {
  return content.replace(MARKER, (_marker, digits: string) => {
    const index = Number(digits);
    if (index < 1 || index > keep.length) return _marker;
    if (!keep[index - 1]) return "";
    return `⟦${keep.slice(0, index).filter(Boolean).length}⟧`;
  });
}
