import { useSyncExternalStore } from "react";
import { patternRules, translations } from "./translations";

export type Language = "zh" | "en";
let language: Language = "zh";
const listeners = new Set<() => void>();

export function setLanguage(next: Language) {
  if (language === next) return;
  language = next;
  for (const listener of listeners) listener();
}

export function getLanguage() { return language; }

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getLanguage, getLanguage);
}

function applyPatterns(text: string): string | null {
  for (const rule of patternRules) {
    const match = rule.pattern.exec(text);
    if (match) return rule.format(match);
  }
  return null;
}

export function translate(text: string): string {
  if (language !== "en" || !text) return text;
  const exact = translations[text];
  if (exact !== undefined) return exact;
  const edge = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (edge && edge[2] !== text) {
    const core = translations[edge[2]];
    if (core !== undefined) return edge[1] + core + edge[3];
    const ruledCore = applyPatterns(edge[2]);
    if (ruledCore !== null) return edge[1] + ruledCore + edge[3];
  }
  const ruled = applyPatterns(text);
  return ruled ?? text;
}
