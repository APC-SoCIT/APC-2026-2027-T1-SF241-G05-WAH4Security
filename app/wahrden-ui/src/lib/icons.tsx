import {
  LuActivity, LuArrowLeft, LuBell, LuCalendar, LuCheck, LuChevronDown, LuChevronLeft, LuChevronRight, LuCircleCheck,
  LuClipboardCheck, LuClock, LuContrast, LuEllipsis, LuEye, LuEyeOff, LuFileText, LuFilter, LuFlaskConical, LuHospital,
  LuHouse, LuInbox, LuInfo, LuLayoutGrid, LuLink, LuLock, LuLogOut, LuMapPin, LuMenu, LuPencil, LuPill, LuPlus,
  LuPrinter, LuRefreshCw, LuSearch, LuSend, LuShield, LuSmile, LuSun, LuTrash2, LuTriangleAlert, LuType, LuUser,
  LuUsers, LuX,
} from 'react-icons/lu';
import type { IconType } from 'react-icons';

/**
 * One icon, one meaning (Core rule). Every icon in the app is named here by what it MEANS.
 * The first block is the guideline set. "Proposed" icons are not in the Batch 2 icon page yet and need Gelo's OK.
 */
const ICONS = {
  // Guideline set (Icons page)
  search: LuSearch, add: LuPlus, close: LuX, check: LuCheck, next: LuChevronRight, previous: LuChevronLeft, down: LuChevronDown,
  back: LuArrowLeft, calendar: LuCalendar, notifications: LuBell, warning: LuTriangleAlert, info: LuInfo, success: LuCircleCheck,
  print: LuPrinter, person: LuUser, lab: LuFlaskConical, send: LuSend, facility: LuHospital, document: LuFileText, activity: LuActivity,
  edit: LuPencil, remove: LuTrash2, signOut: LuLogOut, view: LuEye, textSize: LuType, contrast: LuContrast, time: LuClock,
  friendly: LuSmile, inbox: LuInbox, link: LuLink, filter: LuFilter, more: LuEllipsis, lock: LuLock, people: LuUsers, location: LuMapPin,
  home: LuHouse, menu: LuMenu, settings: LuSun, medicine: LuPill,
  // Proposed additions (confirm with Gelo before treating as Core)
  modules: LuLayoutGrid, approvals: LuClipboardCheck, security: LuShield, hide: LuEyeOff, refresh: LuRefreshCw,
} satisfies Record<string, IconType>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, small = false }: { name: IconName; small?: boolean }) {
  const Glyph = ICONS[name];
  return <Glyph className={small ? 'wah-icon wah-icon--small' : 'wah-icon'} aria-hidden="true" focusable="false" />;
}
