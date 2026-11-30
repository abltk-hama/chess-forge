/// <reference lib="webworker" />
import { previewMove } from "./movePreview";
import type { Definition, Match, Move } from "./types";

self.onmessage = ({ data }: MessageEvent<{ match: Match; move: Move; defs: Definition[] }>) => {
  try {
    self.postMessage(previewMove(data.match, data.move, data.defs));
  } catch {
    self.postMessage({ label: "評価できませんでした", reasons: [] });
  }
};
