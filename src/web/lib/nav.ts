import { CalendarDays, FolderOpen, Gavel, Inbox, LayoutGrid, ListChecks, type LucideIcon, Mail, Settings, Users, UsersRound } from 'lucide-react';
import type { OverviewCounts } from '../../shared/auth.ts';
import type { TextKey } from '../lang/index.ts';
import { webExtension } from '../extensions.ts';

export interface NavItem {
  /** Catalog key of the label (shown in the interface language). */
  label: TextKey;
  path: string;
  icon: LucideIcon;
  /** Extra search words for the command palette, German and English (never shown). */
  keywords?: string;
  /** Module the user needs at least read access to; undefined = everyone. */
  module?: string;
  /** Rail section: top (no label), the labelled group, or the rail foot; `palette` only in the command palette. */
  group: 'top' | 'main' | 'foot' | 'palette';
  /** Own tab in the phone tab bar; everything else sits behind "Mehr". */
  tab?: boolean;
}

/** Label of the labelled rail group; a product names it after its domain (catalog key nav.group.main). */
export const NAV_GROUPS: Record<'main', TextKey> = { main: 'nav.group.main' };

/** Main navigation. Each module adds its entry here; the command palette reads the same list. */
export const nav: NavItem[] = [
  { label: 'nav.overview', path: '/', icon: LayoutGrid, keywords: 'start dashboard home now jetzt dran übersicht overview', group: 'top', tab: true },
  { label: 'nav.cases', path: '/anfragen', icon: Inbox, keywords: 'requests cases employer deadlines hiring dismissal frist fristen vorgang vorgänge einstellung kündigung versetzung anhörung', module: 'cases', group: 'top', tab: true },
  { label: 'nav.meetings', path: '/sitzungen', icon: CalendarDays, keywords: 'meetings agenda minutes invitation tagesordnung einladung niederschrift protokoll termin sitzung', group: 'top', tab: true },
  { label: 'nav.resolutions', path: '/beschluesse', icon: Gavel, keywords: 'resolutions votes decisions abstimmung beschluss beschlüsse', module: 'meetings', group: 'top' },
  { label: 'nav.council', path: '/gremium', icon: UsersRound, keywords: 'council members mandate chair substitutes absence mitglieder ersatz vorsitz amtszeit abwesenheit urlaub zugang', module: 'council', group: 'top' },
  // Its routes need no module, but nobody who is only invited to a meeting has tasks here.
  { label: 'nav.tasks', path: '/aufgaben', icon: ListChecks, keywords: 'todo tasks due assigned erledigen zuständig aufgaben', module: 'meetings', group: 'top' },
  { label: 'nav.documents', path: '/dokumente', icon: FolderOpen, keywords: 'documents files folders upload dateien ordner formulare unterlagen', module: 'documents', group: 'top' },
  // Behind the cases and the council, not beside them: found by search only.
  { label: 'nav.persons', path: '/personen', icon: Users, keywords: 'persons contacts addresses list kontakte adressen liste personen', module: 'persons', group: 'palette' },
  { label: 'nav.communication', path: '/kommunikation', icon: Mail, keywords: 'e-mail message mail rundschreiben nachricht kommunikation', module: 'communication', group: 'palette' },
  { label: 'nav.settings', path: '/einstellungen', icon: Settings, keywords: 'settings organisation accounts roles api audit stammdaten zugänge rollen protokoll einstellungen', group: 'foot' },
  // A fork's entries (extensions.ts); none upstream.
  ...webExtension.nav,
];

/** Somebody with no right of their own: a guest, a stand-in, or an account without a mandate today. */
export const invitedOnly = (permissions: Record<string, string>) => Object.values(permissions).every((l) => l === 'none');

/** The entries a user sees: modules with read access. */
export function navFor(permissions: Record<string, string>): NavItem[] {
  return nav.filter((n) => !n.module || (permissions[n.module] ?? 'none') !== 'none');
}

/** Waiting work per rail entry: a plain number at its right edge (0 or unknown shows nothing). */
export function navCount(path: string, c: OverviewCounts | undefined): number {
  if (!c) return 0;
  return path === '/aufgaben' ? c.myTasks : path === '/anfragen' ? (c.cases ?? 0) : 0;
}
