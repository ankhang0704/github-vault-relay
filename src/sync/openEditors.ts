import { App, MarkdownView } from "obsidian";

const normalizeText = (text: string): string => text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");

/**
 * True when an open note holds text that is not on disk yet.
 * Obsidian saves an open note about 2 seconds after the last change.
 */
export function hasUnsavedEditorText(app: App, path: string, savedBytes: ArrayBuffer): boolean {
  let isUnsaved = false;
  app.workspace.iterateAllLeaves((leaf) => {
    const view = leaf.view;
    if (!(view instanceof MarkdownView) || view.file?.path !== path) return;
    if (normalizeText(view.getViewData()) !== normalizeText(new TextDecoder().decode(savedBytes))) isUnsaved = true;
  });
  return isUnsaved;
}
