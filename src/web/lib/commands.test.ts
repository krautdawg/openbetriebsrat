import { expect, it } from 'vitest';
import { search } from './commands.ts';

it('puts the command that carries the word in its name before one that only knows it as a keyword', () => {
  const c = (id: string, label: string, keywords?: string) => ({ id, label, keywords, run: () => undefined });
  const all = [c('cases', 'Anfragen', 'einstellung kündigung'), c('settings', 'Einstellungen'), c('tasks', 'Aufgaben')];
  expect(search(all, 'einst').map((x) => x.id)).toEqual(['settings', 'cases']);
  expect(search(all, 'kündig').map((x) => x.id)).toEqual(['cases']);
});
