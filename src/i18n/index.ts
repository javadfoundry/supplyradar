import { fa, type MessageKey } from "./fa";

export type { MessageKey } from "./fa";
export * from "./format";

/** Translate a dictionary key. `{name}` placeholders are replaced from `params`. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let text: string = fa[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}
