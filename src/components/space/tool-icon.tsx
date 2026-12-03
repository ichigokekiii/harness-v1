import { ChatCircle, Circle, Cursor, FolderSimple, HandGrabbing, PencilSimple, Square, Stack, TextT } from "@phosphor-icons/react";
import { layerTool } from "@/components/space/space-utils";
import type { Shape, Tool } from "@/lib/domain";

export function ToolIcon({ tool, size = 18 }: { tool: Tool; size?: number }) {
  switch (tool) {
    case "select":
      return <Cursor size={size} />;
    case "frame":
      return <Stack size={size} />;
    case "rect":
      return <Square size={size} />;
    case "ellipse":
      return <Circle size={size} />;
    case "text":
      return <TextT size={size} />;
    case "draw":
      return <PencilSimple size={size} />;
    case "hand":
      return <HandGrabbing size={size} />;
    case "comment":
      return <ChatCircle size={size} />;
    default:
      return tool satisfies never;
  }
}

/** The Layers row icon: the tool that makes the shape, and a folder for a group (no tool makes one). */
export function LayerIcon({ shape, size = 14 }: { shape: Shape; size?: number }) {
  if (shape.kind === "group") return <FolderSimple size={size} />;
  return <ToolIcon tool={layerTool(shape)} size={size} />;
}
