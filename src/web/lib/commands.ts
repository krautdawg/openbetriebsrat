import type { LucideIcon } from 'lucide-react';

export interface Command {
  id: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
  keywords?: string;
  run: () => void;
}

/** Async sources for the command palette (persons, files …). Modules push their provider here. */
export type SearchProvider = (query: string, go: (path: string) => void) => Promise<Command[]>;
export const searchProviders: SearchProvider[] = [];

/** Commands that match every word, those that carry the words in their name first: Enter takes the first row. */
export function search(commands: Command[], q: string) {
  const parts = q.toLowerCase().split(/\s+/);
  const hit = (text: string) => parts.every((part) => text.toLowerCase().includes(part));
  const found = commands.filter((c) => hit(`${c.label} ${c.keywords ?? ''}`));
  return [...found.filter((c) => hit(c.label)), ...found.filter((c) => !hit(c.label))];
}
