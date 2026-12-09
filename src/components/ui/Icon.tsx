import { HugeiconsIcon } from '@hugeicons/react';
import {
  Home01Icon, CheckmarkSquare02Icon, InboxIcon, Clock01Icon, Calendar03Icon, DashboardSquare01Icon,
  Folder01Icon, Message01Icon, Analytics01Icon, Shield01Icon, PlugSocketIcon, Settings02Icon,
  Search01Icon, Add01Icon, Video01Icon, Notification03Icon, Sun03Icon, Moon02Icon, ComputerIcon,
  ArrowDown01Icon, ArrowRight01Icon, ArrowLeft01Icon, Cancel01Icon, MoreHorizontalIcon, Menu01Icon,
  Logout03Icon, UserIcon, UserGroupIcon, CheckmarkCircle02Icon, Alert02Icon, InformationCircleIcon,
  Copy01Icon, Refresh01Icon, Download04Icon, Wifi01Icon, WifiOff01Icon, Timer02Icon,
  KanbanIcon, LeftToRightListBulletIcon, ChartGanttIcon, ChartBarLineIcon, Delete02Icon, PencilEdit02Icon,
  Flag02Icon, Link01Icon, Tick02Icon, CustomerSupportIcon, UserAdd01Icon, MessageMultiple01Icon, FilterHorizontalIcon, Copy02Icon,
} from '@hugeicons/core-free-icons';

/** One registry so every screen uses the same Hugeicons glyph for the same idea. */
const ICONS = {
  home: Home01Icon, tasks: CheckmarkSquare02Icon, inbox: InboxIcon, clock: Clock01Icon, calendar: Calendar03Icon,
  workspaces: DashboardSquare01Icon, folder: Folder01Icon, chat: Message01Icon, analytics: Analytics01Icon,
  admin: Shield01Icon, integrations: PlugSocketIcon, settings: Settings02Icon, search: Search01Icon, plus: Add01Icon,
  video: Video01Icon, bell: Notification03Icon, sun: Sun03Icon, moon: Moon02Icon, auto: ComputerIcon,
  down: ArrowDown01Icon, right: ArrowRight01Icon, left: ArrowLeft01Icon, close: Cancel01Icon, more: MoreHorizontalIcon,
  menu: Menu01Icon, logout: Logout03Icon, user: UserIcon, users: UserGroupIcon, success: CheckmarkCircle02Icon,
  error: Alert02Icon, info: InformationCircleIcon, copy: Copy01Icon, refresh: Refresh01Icon, download: Download04Icon,
  online: Wifi01Icon, offline: WifiOff01Icon, timer: Timer02Icon,
  board: KanbanIcon, list: LeftToRightListBulletIcon, timeline: ChartGanttIcon, workload: ChartBarLineIcon,
  trash: Delete02Icon, edit: PencilEdit02Icon, flag: Flag02Icon, link: Link01Icon, check: Tick02Icon,
  invite: UserAdd01Icon, discussion: MessageMultiple01Icon, filter: FilterHorizontalIcon, duplicate: Copy02Icon, help: CustomerSupportIcon,
} as const;

export type IconName = keyof typeof ICONS;

export default function Icon({ name, size = 18, strokeWidth = 1.6, className }: { name: IconName; size?: number; strokeWidth?: number; className?: string }) {
  return <HugeiconsIcon icon={ICONS[name]} size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
}

/** Filled glyphs for transport controls read better than outlines at small sizes. */
export function PlayGlyph({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7.5 5.4v13.2c0 .8.9 1.3 1.6.9l10.4-6.6c.6-.4.6-1.3 0-1.7L9.1 4.5c-.7-.4-1.6.1-1.6.9z" /></svg>;
}
export function StopGlyph({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><rect fill="currentColor" x="6" y="6" width="12" height="12" rx="3" /></svg>;
}
export function PauseGlyph({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><rect fill="currentColor" x="6.5" y="5" width="3.8" height="14" rx="1.3" /><rect fill="currentColor" x="13.7" y="5" width="3.8" height="14" rx="1.3" /></svg>;
}
