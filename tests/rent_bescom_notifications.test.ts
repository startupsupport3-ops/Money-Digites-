import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMutationToDb } from '../src/utils/syncEngine';
import { ensureDbMigrations } from '../src/utils/migrations';
import {
  getBescomConfig,
  getBescomHistory,
  getBescomMonthState,
  getCustomUserReminders,
  getHouseRentHistory,
  getHouseRentMonthState,
  getNotificationSettings,
} from '../src/utils/houseRentBescom';
import {
  CHIME_PATTERNS,
  clearCycleNotified,
  computePendingRemindersBadgeCount,
  dispatchBrowserNotification,
  evaluateBillNotifications,
  getBrowserNotificationPermission,
  hasCycleAlreadyNotified,
  hasCycleSoundPlayed,
  markCycleAsNotified,
  markCycleSoundPlayed,
  playReminderChimeWithStatus,
  requestBrowserNotificationPermission,
} from '../src/utils/reminderNotifications';
import { FamilyFinanceDB } from '../src/types/finance';

function createFixtureDb(): FamilyFinanceDB {
  return ensureDbMigrations({
    version: 2,
    syncRevision: 1,
    lastUpdatedAt: '2026-11-16T09:00:00+05:30',
    appliedMutationIds: [],
    syncConflicts: [],
    settings: {
      appTitle: 'Kutumba Finance',
      modules: {
        credits: true,
        business: true,
        savings: true,
        loans: true,
        moneyGiven: true,
        rentalHouses: true,
        bankAccounts: true,
        reports: true,
      },
      dashboardCards: {
        totalExpenses: true,
        homeElectricity: true,
        rentalHouses: true,
        tuitionFees: true,
        schoolFees: true,
        milk: true,
        groceries: true,
        bakery: true,
        otherExpenses: true,
      },
      moduleOrder: ['rentalHouses', 'bankAccounts', 'credits'],
      autoLockMinutes: 15,
      securityQuestion: 'Keyword?',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI',
        accountType: 'bank',
        accountNumberMask: '•••• 4892',
        openingBalance: 50000,
        currentBalance: 50000,
        updatedAt: '2026-11-16T09:00:00+05:30',
      },
      {
        id: 'acc-canara',
        name: 'Canara Bank',
        accountType: 'bank',
        accountNumberMask: '•••• 9104',
        openingBalance: 40000,
        currentBalance: 40000,
        updatedAt: '2026-11-16T09:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 6000,
        currentBalance: 6000,
        updatedAt: '2026-11-16T09:00:00+05:30',
      },
    ],
    rentalHouses: [],
    incomes: [],
    expenses: [
      {
        id: 'exp-7',
        date: '2026-11-18',
        categoryId: 'cat-bescom',
        categoryName: 'Home BESCOM bill',
        amount: 1680,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        payee: 'BESCOM Electricity',
        description: 'Monthly BESCOM electricity bill',
        paymentStatus: 'pending',
        dueDate: '2026-11-18',
        isRecurring: true,
        isFixed: true,
      },
    ],
    recurringReminders: [
      {
        id: 'rem-custom-1',
        title: 'School Bus Fee',
        amount: 2500,
        dueDate: '2026-11-25',
        frequency: 'monthly',
        reminderDaysBefore: 3,
        reminderTime: '09:00',
        reminderMessage: 'Pay school bus fee',
        status: 'pending',
        category: 'School fees',
      },
    ],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    categories: [
      {
        id: 'cat-bescom',
        name: 'Home BESCOM bill',
        color: '#F59E0B',
        iconName: 'Zap',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
  });
}

test('Both reminder sounds are independent, soft, short two-note chimes with distinct frequencies and graceful browser checks', async () => {
  const hrNotes = CHIME_PATTERNS.house_rent;
  const bsNotes = CHIME_PATTERNS.bescom;

  // House Rent: descending warm ding-dong
  assert.equal(hrNotes.length, 2);
  assert.ok(hrNotes[0].frequencyHz > hrNotes[1].frequencyHz);
  assert.ok(hrNotes[0].peakGain <= 0.15 && hrNotes[1].peakGain <= 0.15);

  // BESCOM: ascending distinguishable utility chime
  assert.equal(bsNotes.length, 2);
  assert.ok(bsNotes[0].frequencyHz < bsNotes[1].frequencyHz);
  assert.ok(bsNotes[0].peakGain <= 0.15 && bsNotes[1].peakGain <= 0.15);

  // Distinct pitches between House Rent and BESCOM
  assert.notEqual(hrNotes[0].frequencyHz, bsNotes[0].frequencyHz);
  assert.notEqual(hrNotes[1].frequencyHz, bsNotes[1].frequencyHz);

  // Short gentle duration (< 1 second total)
  const hrTotalSec = hrNotes[1].startOffsetSec + hrNotes[1].durationSec;
  const bsTotalSec = bsNotes[1].startOffsetSec + bsNotes[1].durationSec;
  assert.ok(hrTotalSec > 0.3 && hrTotalSec < 1.0);
  assert.ok(bsTotalSec > 0.3 && bsTotalSec < 1.0);

  // Safe headless Node behavior (returns unsupported cleanly, never throws)
  assert.equal(getBrowserNotificationPermission(), 'unsupported');
  const hrRes = await playReminderChimeWithStatus('house_rent');
  assert.equal(hrRes.played, false);
  assert.equal(hrRes.unsupported, true);
  const bsRes = await playReminderChimeWithStatus('bescom');
  assert.equal(bsRes.played, false);
  assert.equal(bsRes.unsupported, true);
  assert.equal(
    dispatchBrowserNotification({
      kind: 'house_rent',
      cycleKey: 'house_rent:2026-11',
      monthKey: '2026-11',
      title: 'Test',
      message: 'Test',
      amount: 1000,
      dueDate: '2026-11-05',
    }),
    false
  );
});

test('House Rent smart conditions: missing record/₹0/before-due-date trigger NO reminder; Pending due/overdue triggers; Paid stops; next month starts fresh', () => {
  const db = createFixtureDb();

  // 1. Monthly payment record does NOT exist yet -> NO reminder
  assert.equal(getHouseRentMonthState(db, '2026-11').hasMonthRecord, false);
  assert.equal(
    evaluateBillNotifications(db, {
      todayDateIST: '2026-11-10',
      targetMonth: '2026-11',
    }).houseRent,
    null
  );

  // 2. Explicit ₹0 rent -> NO reminder
  const zeroSave = applyMutationToDb(db, {
    mutationId: 'mut-hr-zero',
    type: 'upsert_house_rent_month',
    payload: {
      monthKey: '2026-11',
      amount: 0,
      dueDate: '2026-11-05',
      paymentMethod: 'Bank Account',
      bankAccountId: 'acc-canara',
      status: 'pending',
    },
    clientTimestamp: '2026-11-01T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(zeroSave.applied, true);
  assert.equal(
    evaluateBillNotifications(zeroSave.db, {
      todayDateIST: '2026-11-05',
      targetMonth: '2026-11',
    }).houseRent,
    null
  );

  // 3. Pending rent ₹15,000 due 2026-11-05
  const pendingRent = applyMutationToDb(zeroSave.db, {
    mutationId: 'mut-hr-pending',
    type: 'upsert_house_rent_month',
    payload: {
      monthKey: '2026-11',
      amount: 15000,
      dueDate: '2026-11-05',
      paymentMethod: 'Bank Account',
      bankAccountId: 'acc-canara',
      status: 'pending',
      notes: 'Owner Mr. Rao',
    },
    clientTimestamp: '2026-11-02T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(pendingRent.applied, true);

  // Before due date (2026-11-04 < 2026-11-05) with default daysBefore=0 -> NO reminder
  assert.equal(
    evaluateBillNotifications(pendingRent.db, {
      todayDateIST: '2026-11-04',
      targetMonth: '2026-11',
    }).houseRent,
    null
  );

  // Due date arrived (2026-11-05) -> Reminder triggers ("House Rent Due Today")
  const dueTodayAlert = evaluateBillNotifications(pendingRent.db, {
    todayDateIST: '2026-11-05',
    targetMonth: '2026-11',
  });
  assert.ok(dueTodayAlert.houseRent);
  assert.equal(dueTodayAlert.houseRent.title, 'House Rent Due Today');
  assert.equal(dueTodayAlert.houseRent.amount, 15000);

  // Overdue (2026-11-06) -> Overdue reminder triggers
  const overdueAlert = evaluateBillNotifications(pendingRent.db, {
    todayDateIST: '2026-11-06',
    targetMonth: '2026-11',
  });
  assert.ok(overdueAlert.houseRent);
  assert.equal(overdueAlert.houseRent.title, 'House Rent Overdue');

  // 4. Mark November rent Paid -> deducts ₹15,000 & stops November reminder immediately
  const paidRent = applyMutationToDb(pendingRent.db, {
    mutationId: 'mut-hr-paid',
    type: 'upsert_house_rent_month',
    payload: {
      monthKey: '2026-11',
      amount: 15000,
      dueDate: '2026-11-05',
      paymentDate: '2026-11-05',
      paymentMethod: 'Bank Account',
      bankAccountId: 'acc-canara',
      status: 'paid',
      notes: 'Paid NEFT ref 9912',
    },
    clientTimestamp: '2026-11-05T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(
    paidRent.db.bankAccounts.find((b) => b.id === 'acc-canara')?.currentBalance,
    25000
  );
  assert.equal(
    evaluateBillNotifications(paidRent.db, {
      todayDateIST: '2026-11-06',
      targetMonth: '2026-11',
    }).houseRent,
    null
  );

  // 5. Next month (2026-12): Before a 2026-12 record is entered, NO reminder fires & Paid status does NOT carry over
  const uncreatedDec = getHouseRentMonthState(paidRent.db, '2026-12');
  assert.equal(uncreatedDec.hasMonthRecord, false);
  assert.equal(uncreatedDec.status, 'pending');
  assert.equal(
    evaluateBillNotifications(paidRent.db, {
      todayDateIST: '2026-12-06',
      targetMonth: '2026-12',
    }).houseRent,
    null
  );

  // Once December record is created separately (₹15,000 Pending due 2026-12-05), fresh cycle fires!
  const decSaved = applyMutationToDb(paidRent.db, {
    mutationId: 'mut-hr-dec-pending',
    type: 'upsert_house_rent_month',
    payload: {
      monthKey: '2026-12',
      amount: 15000,
      dueDate: '2026-12-05',
      paymentMethod: 'Bank Account',
      bankAccountId: 'acc-canara',
      status: 'pending',
    },
    clientTimestamp: '2026-12-01T09:00:00+05:30',
    retryCount: 0,
  });
  const decAlert = evaluateBillNotifications(decSaved.db, {
    todayDateIST: '2026-12-05',
    targetMonth: '2026-12',
  });
  assert.ok(decAlert.houseRent);
  assert.equal(decAlert.houseRent.cycleKey, 'house_rent:2026-12');
  // 2026-11 remains Paid in history
  const history = getHouseRentHistory(decSaved.db);
  assert.equal(history.length, 2);
  assert.equal(history.find((h) => h.monthKey === '2026-11')?.status, 'paid');
  assert.equal(history.find((h) => h.monthKey === '2026-12')?.status, 'pending');
});

test('BESCOM smart conditions: before due date quiet, triggers on due date, Paid stops, and next-month bill isolates previous history', () => {
  const db = createFixtureDb();

  // exp-7 due 2026-11-18: Quiet on 2026-11-17, fires on 2026-11-18
  assert.equal(
    evaluateBillNotifications(db, {
      todayDateIST: '2026-11-17',
      targetMonth: '2026-11',
    }).bescom,
    null
  );
  const dueNov = evaluateBillNotifications(db, {
    todayDateIST: '2026-11-18',
    targetMonth: '2026-11',
  });
  assert.ok(dueNov.bescom);
  assert.equal(dueNov.bescom.amount, 1680);

  // Mark 2026-11 Paid -> stops reminder & reuses exp-7
  const paidNov = applyMutationToDb(db, {
    mutationId: 'mut-bescom-nov-paid',
    type: 'upsert_bescom_month',
    payload: {
      monthKey: '2026-11',
      consumerNumber: 'W1234567890',
      amount: 1680,
      dueDate: '2026-11-18',
      paymentDate: '2026-11-18',
      paymentMethod: 'UPI',
      bankAccountId: 'acc-sbi',
      status: 'paid',
    },
    clientTimestamp: '2026-11-18T12:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(paidNov.db.expenses.length, 1);
  assert.equal(paidNov.db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 48320);
  assert.equal(
    evaluateBillNotifications(paidNov.db, {
      todayDateIST: '2026-11-19',
      targetMonth: '2026-11',
    }).bescom,
    null
  );

  // Unentered December -> NO reminder & remembered consumerNumber
  assert.equal(getBescomConfig(paidNov.db).consumerNumber, 'W1234567890');
  assert.equal(getBescomMonthState(paidNov.db, '2026-12').hasMonthRecord, false);
  assert.equal(
    evaluateBillNotifications(paidNov.db, {
      todayDateIST: '2026-12-20',
      targetMonth: '2026-12',
    }).bescom,
    null
  );

  // Add 2026-12 BESCOM ₹1,940 Pending -> fires on 2026-12-18 without touching 2026-11
  const pendingDec = applyMutationToDb(paidNov.db, {
    mutationId: 'mut-bescom-dec-pending',
    type: 'upsert_bescom_month',
    payload: {
      monthKey: '2026-12',
      consumerNumber: 'W1234567890',
      amount: 1940,
      dueDate: '2026-12-18',
      paymentMethod: 'UPI',
      bankAccountId: 'acc-sbi',
      status: 'pending',
    },
    clientTimestamp: '2026-12-05T10:00:00+05:30',
    retryCount: 0,
  });
  assert.ok(
    evaluateBillNotifications(pendingDec.db, {
      todayDateIST: '2026-12-18',
      targetMonth: '2026-12',
    }).bescom
  );
  const bescomHist = getBescomHistory(pendingDec.db);
  assert.equal(bescomHist.length, 2);
  assert.equal(bescomHist[0].status, 'pending');
  assert.equal(bescomHist[1].status, 'paid');
});

test('Notification toggles, sound-cycle vs push-cycle duplicate prevention, and Firestore <=300 char guarantee', () => {
  const db = createFixtureDb();

  const withBescom = applyMutationToDb(db, {
    mutationId: 'mut-long-notes',
    type: 'upsert_bescom_month',
    payload: {
      monthKey: '2026-11',
      consumerNumber: 'W987654321012345',
      amount: 1850,
      dueDate: '2026-11-18',
      paymentMethod: 'Bank Account',
      bankAccountId: 'acc-sbi',
      status: 'pending',
      notes: 'Long note '.repeat(25),
    },
    clientTimestamp: '2026-11-16T08:00:00+05:30',
    retryCount: 0,
  });

  for (const rem of withBescom.db.recurringReminders) {
    assert.ok((rem.reminderMessage || '').length <= 300);
  }
  assert.equal(getCustomUserReminders(withBescom.db.recurringReminders).length, 1);

  // Toggle soundEnabled = false & enabled = false tests
  const soundOff = applyMutationToDb(withBescom.db, {
    mutationId: 'mut-sound-off',
    type: 'update_notification_settings',
    payload: {
      enabled: true,
      soundEnabled: false,
      bescomEnabled: false,
    },
    clientTimestamp: '2026-11-18T08:10:00+05:30',
    retryCount: 0,
  });
  assert.equal(getNotificationSettings(soundOff.db).soundEnabled, false);
  assert.equal(getNotificationSettings(soundOff.db).bescomEnabled, false);
  assert.equal(computePendingRemindersBadgeCount(soundOff.db, '2026-11', '2026-11-18'), 1);

  // Separate notification vs sound cycle tracking prevents duplicate sound or lost blocked sound
  const memMap = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem'> = {
    getItem: (k) => memMap.get(k) ?? null,
    setItem: (k, v) => {
      memMap.set(k, v);
    },
  };

  markCycleAsNotified('house_rent:2026-11', 'admin', mockStorage);
  assert.equal(hasCycleAlreadyNotified('house_rent:2026-11', 'admin', mockStorage), true);
  // Sound is still NOT marked played if autoplay had blocked it!
  assert.equal(hasCycleSoundPlayed('house_rent:2026-11', 'admin', mockStorage), false);
  markCycleSoundPlayed('house_rent:2026-11', 'admin', mockStorage);
  assert.equal(hasCycleSoundPlayed('house_rent:2026-11', 'admin', mockStorage), true);

  // Clearing on Paid resets both maps cleanly
  clearCycleNotified('house_rent:2026-11', 'admin', mockStorage);
  assert.equal(hasCycleAlreadyNotified('house_rent:2026-11', 'admin', mockStorage), false);
  assert.equal(hasCycleSoundPlayed('house_rent:2026-11', 'admin', mockStorage), false);
});

test('Mocked Web Audio oscillators & Browser Notification API dispatch behave accurately end-to-end', async () => {
  const scheduledOscs: Array<{
    type: string;
    frequency: number;
    startTime: number;
    stopTime: number;
    peakGain: number;
  }> = [];
  const dispatchedNotifs: Array<{ title: string; options: NotificationOptions }> = [];

  class FakeAudioContext {
    state: AudioContextState = 'running';
    currentTime = 10;
    destination = {};
    async resume() {
      if (this.state === 'suspended') {
        this.state = 'running';
      }
    }
    createOscillator() {
      const record = {
        type: 'sine',
        frequencyValue: 0,
        startTime: 0,
        stopTime: 0,
        peakGain: 0,
      };
      return {
        set type(v: string) {
          record.type = v;
        },
        get type() {
          return record.type;
        },
        frequency: {
          setValueAtTime: (freq: number) => {
            record.frequencyValue = freq;
          },
        },
        connect: (gainNode: { _attachOsc?: (r: typeof record) => void }) => {
          gainNode._attachOsc?.(record);
        },
        start: (when: number) => {
          record.startTime = when;
        },
        stop: (when: number) => {
          record.stopTime = when;
          scheduledOscs.push({
            type: record.type,
            frequency: record.frequencyValue,
            startTime: record.startTime,
            stopTime: record.stopTime,
            peakGain: record.peakGain,
          });
        },
      };
    }
    createGain() {
      let attachedOsc: { peakGain: number } | null = null;
      return {
        _attachOsc: (osc: { peakGain: number }) => {
          attachedOsc = osc;
        },
        gain: {
          setValueAtTime: () => {},
          linearRampToValueAtTime: (val: number) => {
            if (attachedOsc) attachedOsc.peakGain = val;
          },
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
      };
    }
  }

  let latestCtxInstance: FakeAudioContext | null = null;
  class TrackingAudioContext extends FakeAudioContext {
    constructor() {
      super();
      latestCtxInstance = this;
    }
  }

  class FakeNotification {
    static permission: NotificationPermission = 'default';
    static async requestPermission(): Promise<NotificationPermission> {
      FakeNotification.permission = 'granted';
      return 'granted';
    }
    onclick: (() => void) | null = null;
    close() {}
    constructor(title: string, options: NotificationOptions = {}) {
      dispatchedNotifs.push({ title, options });
    }
  }

  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevNotification = g.Notification;

  try {
    g.window = {
      AudioContext: TrackingAudioContext,
      focus: () => {},
    };
    g.Notification = FakeNotification;

    // 1. House Rent sound schedules E5 (659.25) -> C5 (523.25) + 2x soft harmonics
    const hrPlay = await playReminderChimeWithStatus('house_rent');
    assert.deepEqual(hrPlay, { played: true, blockedByAutoplay: false, unsupported: false });
    const hrFreqs = scheduledOscs.map((o) => Number(o.frequency.toFixed(2)));
    assert.ok(hrFreqs.includes(659.25));
    assert.ok(hrFreqs.includes(523.25));
    assert.ok(scheduledOscs.every((o) => o.peakGain <= 0.15));

    // 2. BESCOM sound schedules D5 (587.33) -> A5 (880.00) + 1.5x harmonics
    scheduledOscs.length = 0;
    const bsPlay = await playReminderChimeWithStatus('bescom');
    assert.deepEqual(bsPlay, { played: true, blockedByAutoplay: false, unsupported: false });
    const bsFreqs = scheduledOscs.map((o) => Number(o.frequency.toFixed(2)));
    assert.ok(bsFreqs.includes(587.33));
    assert.ok(bsFreqs.includes(880));
    assert.ok(scheduledOscs.every((o) => o.peakGain <= 0.15));

    // 3. Autoplay suspension detection when AudioContext refuses resume prior to gesture
    if (latestCtxInstance) {
      (latestCtxInstance as FakeAudioContext).state = 'suspended';
      (latestCtxInstance as FakeAudioContext).resume = async () => {
        // Simulate blocked resume without user gesture
      };
    }
    const blockedRes = await playReminderChimeWithStatus('house_rent');
    assert.deepEqual(blockedRes, {
      played: false,
      blockedByAutoplay: true,
      unsupported: false,
    });

    // 4. Browser Notification permission & dispatch
    assert.equal(getBrowserNotificationPermission(), 'default');
    const perm = await requestBrowserNotificationPermission();
    assert.equal(perm, 'granted');
    assert.equal(getBrowserNotificationPermission(), 'granted');

    const sent = dispatchBrowserNotification({
      kind: 'house_rent',
      cycleKey: 'house_rent:2026-11',
      monthKey: '2026-11',
      title: 'House Rent Due Today',
      message: 'Monthly house rent for 2026-11 is pending (Due: 2026-11-05).',
      amount: 15000,
      dueDate: '2026-11-05',
    });
    assert.equal(sent, true);
    assert.equal(dispatchedNotifs.length, 1);
    assert.equal(dispatchedNotifs[0].title, 'House Rent Due Today');
    assert.equal(dispatchedNotifs[0].options.tag, 'house_rent:2026-11');
    assert.match(String(dispatchedNotifs[0].options.body), /15,000/);
  } finally {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
    if (prevNotification === undefined) delete g.Notification;
    else g.Notification = prevNotification;
  }
});

