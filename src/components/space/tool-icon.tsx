import { ChatCircle, Cursor, PencilSimple, Square, Stack, TextT } from "@phosphor-icons/react";
import type { Tool } from "@/lib/domain";

export function ToolIcon({ tool, size = 18 }: { tool: Tool; size?: number }) {
  if (tool === "select") return <Cursor size={size} />;
  if (tool === "frame") return <Stack size={size} />;
  if (tool === "rect") return <Square size={size} />;
  if (tool === "text") return <TextT size={size} />;
  if (tool === "draw") return <PencilSimple size={size} />;
  return <ChatCircle size={size} />;
}
