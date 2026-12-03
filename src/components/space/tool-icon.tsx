import { ChatCircle, Circle, Cursor, FolderSimple, HandGrabbing, PencilSimple, Square, Stack, TextT } from "@phosphor-icons/react";
import { layerTool } from "@/components/space/space-utils";
import type { Shape, Tool } from "@/lib/domain";

export function ToolIcon({ tool, size = 18 }: { tool: Tool; size?: number }) {
  if (tool === "select") return <Cursor size={size} />;
  if (tool === "frame") return <Stack size={size} />;
  if (tool === "rect") return <Square size={size} />;
  if (tool === "ellipse") return <Circle size={size} />;
  if (tool === "text") return <TextT size={size} />;
  if (tool === "draw") return <PencilSimple size={size} />;
  if (tool === "hand") return <HandGrabbing size={size} />;
  return <ChatCircle size={size} />;
}

/** The Layers row icon: the tool that makes the shape, and a folder for a group (no tool makes one). */
export function LayerIcon({ shape, size = 14 }: { shape: Shape; size?: number }) {
  if (shape.kind === "group") return <FolderSimple size={size} />;
  return <ToolIcon tool={layerTool(shape)} size={size} />;
}
