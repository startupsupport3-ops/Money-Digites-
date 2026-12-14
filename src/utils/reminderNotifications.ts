import { FamilyFinanceDB } from '../types/finance';
import { getISTDateString, getISTYearMonth } from './dateIST';
import {
  OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
  computeMonthlyExpenseBudgetStatus,
  shiftISTDate,
} from './dashboardFilters';
import {
  getBescomMonthState,
  getCustomUserReminders,
  getHouseRentMonthState,
  getNotificationSettings,
} from './houseRentBescom';
import { getHouseForMonth } from './finance';

export type BillReminderKind = 'house_rent' | 'bescom' | 'vehicle_alert';

export interface ActiveBillNotification {
  kind: BillReminderKind;
  cycleKey: string;
  monthKey: string;
  title: string;
  message: string;
  amount: number;
  dueDate: string;
  consumerNumber?: string;
}

export interface EvaluatedBillNotifications {
  houseRent: ActiveBillNotification | null;
  bescom: ActiveBillNotification | null;
  all: ActiveBillNotification[];
}

export type BrowserNotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export interface ChimePlaybackResult {
  played: boolean;
  blockedByAutoplay: boolean;
  unsupported: boolean;
}

const NOTIFIED_CYCLES_STORAGE_PREFIX = 'kutumba_notified_cycles_v1_';
const SOUND_CYCLES_STORAGE_PREFIX = 'kutumba_sound_cycles_v1_';

/**
 * Pure deterministic evaluator for House Rent and BESCOM monthly reminders.
 * Strict rules:
 * - Monthly payment record MUST exist (hasMonthRecord !== false).
 * - Zero or blank amount (<= 0) NEVER triggers a reminder.
 * - Status === 'paid' NEVER triggers a reminder.
 * - Triggers ONLY when due date has arrived or is overdue (or within explicit advance daysBefore).
 */
export function evaluateBillNotifications(
  db: FamilyFinanceDB | null | undefined,
  options?: {
    todayDateIST?: string;
    targetMonth?: string;
  }
): EvaluatedBillNotifications {
  if (!db) {
    return { houseRent: null, bescom: null, all: [] };
  }

  const todayIST =
    options?.todayDateIST && /^\d{4}-\d{2}-\d{2}$/.test(options.todayDateIST)
      ? options.todayDateIST
      : getISTDateString();
  const monthKey =
    options?.targetMonth && /^\d{4}-\d{2}$/.test(options.targetMonth)
      ? options.targetMonth
      : todayIST.slice(0, 7) || getISTYearMonth();

  const settings = getNotificationSettings(db);
  if (!settings.enabled) {
    return { houseRent: null, bescom: null, all: [] };
  }

  let houseRent: ActiveBillNotification | null = null;
  let bescom: ActiveBillNotification | null = null;

  if (settings.houseRentEnabled) {
    const hr = getHouseRentMonthState(db, monthKey);
    if (!hr.paused && hr.hasMonthRecord && hr.amount > 0 && hr.status === 'pending') {
      const triggerFrom = shiftISTDate(hr.dueDate, -Math.max(0, settings.daysBefore));
      if (todayIST >= triggerFrom) {
        const isOverdue = todayIST > hr.dueDate;
        const isDueToday = todayIST === hr.dueDate;
        houseRent = {
          kind: 'house_rent',
          cycleKey: `house_rent:${monthKey}`,
          monthKey,
          title: isOverdue
            ? 'House Rent Overdue'
            : isDueToday
              ? 'House Rent Due Today'
              : 'House Rent Upcoming Reminder',
          message: `Monthly house rent for ${monthKey} is pending (Due: ${hr.dueDate}).`,
          amount: hr.amount,
          dueDate: hr.dueDate,
        };
      }
    }
  }

  if (settings.bescomEnabled) {
    const bs = getBescomMonthState(db, monthKey);
    if (!bs.paused && bs.hasMonthRecord && bs.amount > 0 && bs.status === 'pending') {
      const triggerFrom = shiftISTDate(bs.dueDate, -Math.max(0, settings.daysBefore));
      if (todayIST >= triggerFrom) {
        const isOverdue = todayIST > bs.dueDate;
        const isDueToday = todayIST === bs.dueDate;
        bescom = {
          kind: 'bescom',
          cycleKey: `bescom:${monthKey}`,
          monthKey,
          title: isOverdue
            ? 'BESCOM Bill Overdue'
            : isDueToday
              ? 'BESCOM Bill Due Today'
              : 'BESCOM Electricity Bill Reminder',
          message: `BESCOM bill for ${monthKey}${bs.consumerNumber ? ` (${bs.consumerNumber})` : ''} is pending (Due: ${bs.dueDate}).`,
          amount: bs.amount,
          dueDate: bs.dueDate,
          consumerNumber: bs.consumerNumber || undefined,
        };
      }
    }
  }

  const all: ActiveBillNotification[] = [];
  if (houseRent) all.push(houseRent);
  if (bescom) all.push(bescom);
  return { houseRent, bescom, all };
}

export interface ActionableAlertItem {
  id: string;
  kind: 'credit_card' | 'business_party' | 'budget';
  title: string;
  message: string;
  dueDate?: string;
  amount: number;
  severity: 'info' | 'warning' | 'danger';
}

export function collectActionableAlerts(
  db: FamilyFinanceDB | null | undefined,
  selectedMonth: string,
  todayDateIST?: string
): ActionableAlertItem[] {
  if (!db) return [];
  const today =
    todayDateIST && /^\d{4}-\d{2}-\d{2}$/.test(todayDateIST)
      ? todayDateIST
      : getISTDateString();
  const monthKey = /^\d{4}-\d{2}$/.test(selectedMonth)
    ? selectedMonth
    : today.slice(0, 7) || getISTYearMonth();

  const alerts: ActionableAlertItem[] = [];

  // 1. Credit Card upcoming/overdue bills (only if currentOutstanding > 0 and not yet paid this cycle)
  (db.creditCards || []).forEach((card) => {
    const outstanding = Number(card.currentOutstanding || 0);
    if (card.status === 'inactive' || outstanding <= 0) return;
    const dueDay = Math.min(28, Math.max(1, Number(card.paymentDueDay || 15)));
    const dueDate = `${monthKey}-${String(dueDay).padStart(2, '0')}`;
    const triggerFrom = shiftISTDate(dueDate, -5);
    const paidThisMonth = (db.creditCardPayments || []).some(
      (p) => p.cardId === card.id && (p.date || '').startsWith(monthKey) && Number(p.amount || 0) >= outstanding
    );
    if (!paidThisMonth && today >= triggerFrom) {
      alerts.push({
        id: `cc-due-${card.id}-${monthKey}`,
        kind: 'credit_card',
        title: `${card.cardName} (•••• ${card.last4}) Bill Due`,
        message: `Outstanding balance ₹${outstanding.toLocaleString('en-IN')} due by ${dueDate}.`,
        dueDate,
        amount: outstanding,
        severity: today > dueDate ? 'danger' : 'warning',
      });
    }
  });

  // 2. Business Party due dates (when outstanding balanceAmount > 0)
  (db.businessParties || []).forEach((party) => {
    const bal = Number(party.balanceAmount || 0);
    if (bal <= 0 || !party.dueDate) return;
    const triggerFrom = shiftISTDate(party.dueDate, -3);
    if (today >= triggerFrom) {
      alerts.push({
        id: `party-due-${party.id}`,
        kind: 'business_party',
        title: `${party.partyType === 'customer' ? 'Customer Receivable' : 'Supplier Payable'}: ${party.name}`,
        message: `Pending ₹${bal.toLocaleString('en-IN')} (Due: ${party.dueDate}).`,
        dueDate: party.dueDate,
        amount: bal,
        severity: today > party.dueDate ? 'danger' : 'warning',
      });
    }
  });

  // 4. Overall Monthly Expense Limit + Category Budgets reaching >= threshold (default 80%)
  const hasOverallBudgetRule = (db.budgets || []).some(
    (b) =>
      b.categoryId === OVERALL_MONTHLY_LIMIT_CATEGORY_ID &&
      (b.monthKey === monthKey || b.monthKey === 'recurring') &&
      Number(b.limitAmount || 0) > 0
  );
  if (hasOverallBudgetRule) {
    const overallBudget = computeMonthlyExpenseBudgetStatus(db, monthKey);
    if (overallBudget.status === 'warning' || overallBudget.status === 'exceeded') {
      alerts.push({
        id: `budget-overall-${monthKey}`,
        kind: 'budget',
        title: `Monthly Expense Limit ${overallBudget.status === 'exceeded' ? 'Exceeded' : 'Alert'} (${Math.round(overallBudget.percentUsed)}%)`,
        message: `Spent ₹${overallBudget.spentAmount.toLocaleString('en-IN')} of ₹${overallBudget.limitAmount.toLocaleString('en-IN')} limit.`,
        amount: overallBudget.spentAmount,
        severity: overallBudget.status === 'exceeded' ? 'danger' : 'warning',
      });
    }
  }

  const monthExpenses = (db.expenses || []).filter((e) => (e.date || '').startsWith(monthKey));
  const monthCardTxs = (db.creditCardTransactions || []).filter((t) => (t.date || '').startsWith(monthKey));
  (db.budgets || []).forEach((b) => {
    if (b.categoryId === OVERALL_MONTHLY_LIMIT_CATEGORY_ID) return;
    const appliesToMonth = b.monthKey === monthKey || b.monthKey === 'recurring';
    if (!appliesToMonth || Number(b.limitAmount || 0) <= 0) return;
    const spentCash = monthExpenses
      .filter((e) => e.categoryId === b.categoryId)
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const spentCard = monthCardTxs
      .filter((t) => t.categoryId === b.categoryId)
      .reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const spent = spentCash + spentCard;
    const pct = (spent / Number(b.limitAmount)) * 100;
    const threshold = Number(b.alertThresholdPercent || 80);
    if (pct >= threshold) {
      alerts.push({
        id: `budget-${b.id}-${monthKey}`,
        kind: 'budget',
        title: `${b.categoryName || 'Budget'} ${pct >= 100 ? 'Exceeded' : 'Alert'} (${Math.round(pct)}%)`,
        message: `Spent ₹${spent.toLocaleString('en-IN')} of ₹${Number(b.limitAmount).toLocaleString('en-IN')} limit.`,
        amount: spent,
        severity: pct >= 100 ? 'danger' : 'warning',
      });
    }
  });

  return alerts;
}

/**
 * Total pending reminder badge count across House Rent, BESCOM, Custom Reminders, Landlord Rental Houses, and Actionable Module Alerts.
 */
export function computePendingRemindersBadgeCount(
  db: FamilyFinanceDB | null | undefined,
  selectedMonth: string,
  todayDateIST?: string
): number {
  if (!db) return 0;
  const activeBills = evaluateBillNotifications(db, {
    todayDateIST: todayDateIST || getISTDateString(),
    targetMonth: selectedMonth,
  });

  const customPending = getCustomUserReminders(db.recurringReminders || []).filter(
    (r) => !r.paused && r.status === 'pending' && Number(r.amount || 0) > 0
  ).length;

  const rentalEnabled = db.settings?.modules?.rentalHouses !== false;

  const rentHousesPending = rentalEnabled
    ? (db.rentalHouses || []).filter((h) => {
        const snap = getHouseForMonth(h, selectedMonth);
        return Number(snap.monthlyRent || 0) > 0 && snap.rentStatus !== 'received';
      }).length
    : 0;

  const rentalBescomPending = rentalEnabled
    ? (db.rentalHouses || []).filter((h) => {
        const snap = getHouseForMonth(h, selectedMonth);
        return Number(snap.bescomAmount || 0) > 0 && snap.bescomStatus === 'unpaid';
      }).length
    : 0;

  const extraAlerts = collectActionableAlerts(db, selectedMonth, todayDateIST).length;

  return activeBills.all.length + customPending + rentHousesPending + rentalBescomPending + extraAlerts;
}

// --- BROWSER NOTIFICATION API HELPERS ---

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'unsupported';
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted' || result === 'denied' || result === 'default') {
      return result;
    }
    return 'unsupported';
  } catch {
    return getBrowserNotificationPermission();
  }
}

export function dispatchBrowserNotification(item: ActiveBillNotification): boolean {
  if (getBrowserNotificationPermission() !== 'granted') {
    return false;
  }
  try {
    const notif = new Notification(item.title, {
      body: `${item.message} Amount: ₹${item.amount.toLocaleString('en-IN')}`,
      tag: item.cycleKey,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus errors
      }
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

// --- DUPLICATE NOTIFICATION & SOUND CYCLE PREVENTION ---

function getStorageKey(prefix: string, namespace: string): string {
  return `${prefix}${namespace || 'admin'}`;
}

function readCycleMapWithPrefix(
  prefix: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem'> | null
): Record<string, string> {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return {};
  try {
    const raw = store.getItem(getStorageKey(prefix, namespace));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function markCycleWithPrefix(
  prefix: string,
  cycleKey: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
  timestamp?: string
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  const map = readCycleMapWithPrefix(prefix, namespace, store);
  map[cycleKey] = timestamp || new Date().toISOString();
  try {
    store.setItem(getStorageKey(prefix, namespace), JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

function clearCycleWithPrefix(
  prefix: string,
  cycleKey: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  const map = readCycleMapWithPrefix(prefix, namespace, store);
  if (cycleKey in map) {
    delete map[cycleKey];
    try {
      store.setItem(getStorageKey(prefix, namespace), JSON.stringify(map));
    } catch {
      // Ignore quota errors
    }
  }
}

export function readNotifiedCycleMap(
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem'> | null
): Record<string, string> {
  return readCycleMapWithPrefix(NOTIFIED_CYCLES_STORAGE_PREFIX, namespace, storage);
}

export function hasCycleAlreadyNotified(
  cycleKey: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  return Boolean(readNotifiedCycleMap(namespace, storage)[cycleKey]);
}

export function markCycleAsNotified(
  cycleKey: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
  timestamp?: string
): void {
  markCycleWithPrefix(NOTIFIED_CYCLES_STORAGE_PREFIX, cycleKey, namespace, storage, timestamp);
}

export function clearCycleNotified(
  cycleKey: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): void {
  clearCycleWithPrefix(NOTIFIED_CYCLES_STORAGE_PREFIX, cycleKey, namespace, storage);
  clearCycleWithPrefix(SOUND_CYCLES_STORAGE_PREFIX, cycleKey, namespace, storage);
}

export function hasCycleSoundPlayed(
  cycleKey: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  return Boolean(readCycleMapWithPrefix(SOUND_CYCLES_STORAGE_PREFIX, namespace, storage)[cycleKey]);
}

export function markCycleSoundPlayed(
  cycleKey: string,
  namespace: string = 'admin',
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
  timestamp?: string
): void {
  markCycleWithPrefix(SOUND_CYCLES_STORAGE_PREFIX, cycleKey, namespace, storage, timestamp);
}

// --- SOFT TWO-NOTE WEB AUDIO CHIME ENGINE ("DING-DONG") ---

export interface ChimeNote {
  frequencyHz: number;
  startOffsetSec: number;
  durationSec: number;
  peakGain: number;
  overtoneRatio?: number;
  overtoneGainRatio?: number;
}

export const CHIME_PATTERNS: Record<BillReminderKind, ChimeNote[]> = {
  // House Rent: warm gentle descending two-note doorbell chime (E5 -> C5)
  house_rent: [
    {
      frequencyHz: 659.25,
      startOffsetSec: 0,
      durationSec: 0.24,
      peakGain: 0.12,
      overtoneRatio: 2,
      overtoneGainRatio: 0.16,
    },
    {
      frequencyHz: 523.25,
      startOffsetSec: 0.2,
      durationSec: 0.34,
      peakGain: 0.1,
      overtoneRatio: 2,
      overtoneGainRatio: 0.14,
    },
  ],
  // BESCOM Electricity: distinct light ascending utility chime (D5 -> A5)
  bescom: [
    {
      frequencyHz: 587.33,
      startOffsetSec: 0,
      durationSec: 0.18,
      peakGain: 0.1,
      overtoneRatio: 1.5,
      overtoneGainRatio: 0.12,
    },
    {
      frequencyHz: 880.0,
      startOffsetSec: 0.16,
      durationSec: 0.3,
      peakGain: 0.09,
      overtoneRatio: 1.5,
      overtoneGainRatio: 0.12,
    },
  ],
  // Vehicle Service / Document Alert: crisp two-tone chime (G5 -> B5)
  vehicle_alert: [
    {
      frequencyHz: 783.99,
      startOffsetSec: 0,
      durationSec: 0.18,
      peakGain: 0.11,
      overtoneRatio: 1.5,
      overtoneGainRatio: 0.12,
    },
    {
      frequencyHz: 987.77,
      startOffsetSec: 0.17,
      durationSec: 0.32,
      peakGain: 0.1,
      overtoneRatio: 1.5,
      overtoneGainRatio: 0.12,
    },
  ],
};

let sharedAudioContext: AudioContext | null = null;
let audioUnlockRegistered = false;
const unlockCallbacks = new Set<() => void>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext) {
    try {
      sharedAudioContext = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioContext;
}

export function registerAudioUnlockListener(onUnlock?: () => void): () => void {
  if (onUnlock) {
    unlockCallbacks.add(onUnlock);
  }

  if (!audioUnlockRegistered && typeof window !== 'undefined') {
    audioUnlockRegistered = true;

    const unlock = async () => {
      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // Ignore resume error
        }
      }
      if (ctx && ctx.state === 'running') {
        for (const cb of Array.from(unlockCallbacks)) {
          try {
            cb();
          } catch {
            // Ignore callback error
          }
        }
      }
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  return () => {
    if (onUnlock) unlockCallbacks.delete(onUnlock);
  };
}

const NOTIFICATION_SOUND_URL_KEY = 'tm_active_notification_sound_url_v1';
let activeCustomNotificationSoundUrl: string | null = null;
let currentAudioElement: HTMLAudioElement | null = null;

export function setActiveCustomNotificationSoundUrl(url: string | null | undefined): void {
  const clean =
    typeof url === 'string' && /^\/api\/uploads\/sounds\/[a-zA-Z0-9._-]+\.mp3$/i.test(url.trim())
      ? url.trim()
      : null;
  activeCustomNotificationSoundUrl = clean;
  if (typeof localStorage !== 'undefined') {
    try {
      if (clean) {
        localStorage.setItem(NOTIFICATION_SOUND_URL_KEY, clean);
      } else {
        localStorage.removeItem(NOTIFICATION_SOUND_URL_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function getActiveCustomNotificationSoundUrl(): string | null {
  if (activeCustomNotificationSoundUrl) {
    return activeCustomNotificationSoundUrl;
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const cached = localStorage.getItem(NOTIFICATION_SOUND_URL_KEY);
      if (
        cached &&
        /^\/api\/uploads\/sounds\/[a-zA-Z0-9._-]+\.mp3$/i.test(cached.trim())
      ) {
        activeCustomNotificationSoundUrl = cached.trim();
        return activeCustomNotificationSoundUrl;
      }
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

export function stopNotificationAudioPreview(): void {
  if (currentAudioElement) {
    try {
      currentAudioElement.pause();
      currentAudioElement.currentTime = 0;
    } catch {
      // Ignore cleanup errors
    }
    currentAudioElement = null;
  }
}

export async function previewNotificationAudioUrl(
  url: string | null
): Promise<ChimePlaybackResult> {
  stopNotificationAudioPreview();
  if (!url) {
    return playBuiltInWebAudioChime('house_rent');
  }
  if (typeof Audio === 'undefined') {
    return { played: false, blockedByAutoplay: false, unsupported: true };
  }
  try {
    const audio = new Audio(url);
    audio.volume = 0.85;
    currentAudioElement = audio;
    await audio.play();
    return { played: true, blockedByAutoplay: false, unsupported: false };
  } catch (err: any) {
    if (err?.name === 'NotAllowedError') {
      return { played: false, blockedByAutoplay: true, unsupported: false };
    }
    return { played: false, blockedByAutoplay: false, unsupported: false };
  }
}

async function playBuiltInWebAudioChime(
  kind: BillReminderKind
): Promise<ChimePlaybackResult> {
  const ctx = getAudioContext();
  if (!ctx) {
    return { played: false, blockedByAutoplay: false, unsupported: true };
  }

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  } catch {
    return { played: false, blockedByAutoplay: true, unsupported: false };
  }

  if (ctx.state !== 'running') {
    return { played: false, blockedByAutoplay: true, unsupported: false };
  }

  const notes = CHIME_PATTERNS[kind];
  const baseTime = ctx.currentTime + 0.02;

  for (const note of notes) {
    const start = baseTime + note.startOffsetSec;
    const end = start + note.durationSec;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.frequencyHz, start);

    // Gentle attack & smooth fade-out (no harsh clicks)
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(note.peakGain, start + 0.022);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.02);

    // Soft harmonic shimmer to distinguish the chimes naturally
    if (note.overtoneRatio && note.overtoneGainRatio) {
      const overtoneOsc = ctx.createOscillator();
      const overtoneGain = ctx.createGain();
      overtoneOsc.type = 'sine';
      overtoneOsc.frequency.setValueAtTime(note.frequencyHz * note.overtoneRatio, start);
      overtoneGain.gain.setValueAtTime(0.0001, start);
      overtoneGain.gain.linearRampToValueAtTime(note.peakGain * note.overtoneGainRatio, start + 0.02);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0001, end * 0.92 + start * 0.08);
      overtoneOsc.connect(overtoneGain);
      overtoneGain.connect(ctx.destination);
      overtoneOsc.start(start);
      overtoneOsc.stop(end + 0.02);
    }
  }

  return { played: true, blockedByAutoplay: false, unsupported: false };
}

/**
 * Plays the configured custom MP3 notification sound (if Master Admin selected one),
 * or falls back cleanly to the gentle two-note Web Audio API chime ("ding-dong"),
 * returning detailed playback status.
 */
export async function playReminderChimeWithStatus(
  kind: BillReminderKind
): Promise<ChimePlaybackResult> {
  const customUrl = getActiveCustomNotificationSoundUrl();
  if (customUrl && typeof Audio !== 'undefined') {
    const customRes = await previewNotificationAudioUrl(customUrl);
    if (customRes.played || customRes.blockedByAutoplay) {
      return customRes;
    }
  }
  return playBuiltInWebAudioChime(kind);
}

export async function playReminderChime(kind: BillReminderKind): Promise<boolean> {
  const res = await playReminderChimeWithStatus(kind);
  return res.played;
}
