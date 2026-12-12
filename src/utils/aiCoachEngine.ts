import { getISTDateString, getISTYearMonth } from './dateIST';
import { FamilyFinanceDB, LanguageCode } from '../types/finance';

export interface AiCoachInsight {
  id: string;
  severity: 'critical' | 'warning' | 'positive' | 'info';
  titleEn: string;
  titleKn: string;
  titleTe?: string;
  titleTa?: string;
  bodyEn: string;
  bodyKn: string;
  bodyTe?: string;
  bodyTa?: string;
  metricValue?: string;
}

export interface AiCoachSummaryMetrics {
  monthKey: string;
  todayIST: string;
  totalLiquidBalance: number;
  bankBalance: number;
  cashBalance: number;
  monthIncome: number;
  monthExpenses: number;
  monthNetSavings: number;
  upcomingFixedDues: number;
  safeToSpend: number;
  creditCardOutstanding: number;
  totalLoanEmiMonthly: number;
  pendingReceivables: number;
  businessNetMonth: number;
  businessReceivables: number;
  businessPayables: number;
  budgetAlerts: {
    categoryName: string;
    spent: number;
    limit: number;
    percent: number;
  }[];
  topExpenseCategories: {
    categoryName: string;
    amount: number;
  }[];
}

export function formatINRSimple(amount: number): string {
  return `₹${Math.round(Number(amount || 0)).toLocaleString('en-IN')}`;
}

export function getLocalizedInsightText(
  insight: AiCoachInsight,
  lang: LanguageCode = 'en'
): { title: string; body: string } {
  if (lang === 'kn') {
    return {
      title: insight.titleKn || insight.titleEn,
      body: insight.bodyKn || insight.bodyEn,
    };
  }
  if (lang === 'te') {
    return {
      title: insight.titleTe || insight.titleEn,
      body: insight.bodyTe || insight.bodyEn,
    };
  }
  if (lang === 'ta') {
    return {
      title: insight.titleTa || insight.titleEn,
      body: insight.bodyTa || insight.bodyEn,
    };
  }
  return { title: insight.titleEn, body: insight.bodyEn };
}

export function computeAiCoachMetrics(db: FamilyFinanceDB): AiCoachSummaryMetrics {
  const monthKey = getISTYearMonth();
  const todayIST = getISTDateString();

  const bankAccounts = db.bankAccounts || [];
  const bankBalance = bankAccounts
    .filter((a) => a.accountType !== 'cash' && a.id !== 'acc-cash')
    .reduce((s, a) => s + Number(a.currentBalance || 0), 0);
  const cashBalance = bankAccounts
    .filter((a) => a.accountType === 'cash' || a.id === 'acc-cash')
    .reduce((s, a) => s + Number(a.currentBalance || 0), 0);
  const totalLiquidBalance = bankBalance + cashBalance;

  const monthIncome = (db.incomes || [])
    .filter((i) => i.date?.startsWith(monthKey) && i.incomeStatus !== 'expected')
    .reduce((s, i) => s + Number(i.amount || 0), 0);

  const monthExpenseRecords = (db.expenses || []).filter(
    (e) => e.date?.startsWith(monthKey) && e.paymentStatus === 'paid'
  );
  const monthExpenses = monthExpenseRecords.reduce((s, e) => s + Number(e.amount || 0), 0);

  const categoryTotals: Record<string, { categoryName: string; amount: number }> = {};
  for (const exp of monthExpenseRecords) {
    const key = exp.categoryId || exp.categoryName;
    if (!categoryTotals[key]) {
      categoryTotals[key] = { categoryName: exp.categoryName, amount: 0 };
    }
    categoryTotals[key].amount += Number(exp.amount || 0);
  }
  const topExpenseCategories = Object.values(categoryTotals)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  const budgetAlerts: AiCoachSummaryMetrics['budgetAlerts'] = [];
  for (const b of db.budgets || []) {
    if (b.monthKey !== monthKey && b.monthKey !== 'recurring') continue;
    const spent = monthExpenseRecords
      .filter((e) => e.categoryId === b.categoryId || e.categoryName.toLowerCase() === b.categoryName.toLowerCase())
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const limit = Number(b.limitAmount || 0);
    if (limit > 0) {
      const percent = Math.round((spent / limit) * 100);
      if (percent >= (b.alertThresholdPercent ?? 80)) {
        budgetAlerts.push({ categoryName: b.categoryName, spent, limit, percent });
      }
    }
  }

  const creditCardOutstanding = (db.creditCards || [])
    .filter((c) => c.status !== 'inactive')
    .reduce((s, c) => s + Math.max(0, Number(c.currentOutstanding || 0)), 0);

  const totalLoanEmiMonthly = (db.loans || [])
    .filter((l) => Number(l.remainingBalance || 0) > 0)
    .reduce((s, l) => {
      const paidThisMonth = (l.paymentHistory || []).some((p) => p.date?.startsWith(monthKey));
      return paidThisMonth ? s : s + Number(l.emiAmount || 0);
    }, 0);

  const pendingExpenseDues = (db.expenses || [])
    .filter((e) => e.paymentStatus === 'pending' || e.paymentStatus === 'overdue')
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const pendingReminders = (db.recurringReminders || [])
    .filter((r) => !r.paused && r.status === 'pending' && Number(r.amount || 0) > 0 && !r.id.startsWith('sys-'))
    .reduce((s, r) => s + Number(r.amount || 0), 0);

  const upcomingFixedDues =
    creditCardOutstanding + totalLoanEmiMonthly + pendingExpenseDues + pendingReminders;

  const safeToSpend = Math.max(0, totalLiquidBalance - upcomingFixedDues);

  const pendingReceivables = (db.moneyGiven || [])
    .filter((m) => m.direction !== 'borrowed' && m.status !== 'returned')
    .reduce((s, m) => s + Number(m.remainingAmount || 0), 0);

  const monthBiz = (db.businessRecords || []).filter((b) => b.date?.startsWith(monthKey));
  const bizInflow = monthBiz
    .filter((b) => b.entryType !== 'expense')
    .reduce((s, b) => s + Number(b.netSettlement || 0), 0);
  const bizOutflow = monthBiz
    .filter((b) => b.entryType === 'expense')
    .reduce((s, b) => s + Number(b.advertisingExpenses || 0) + Number(b.groceryDeductions || 0) + Number(b.otherExpenses || 0), 0);
  const businessNetMonth = bizInflow - bizOutflow;

  const businessReceivables = (db.businessParties || [])
    .filter((p) => p.partyType === 'customer')
    .reduce((s, p) => s + Math.max(0, Number(p.balanceAmount || 0)), 0);
  const businessPayables = (db.businessParties || [])
    .filter((p) => p.partyType === 'supplier')
    .reduce((s, p) => s + Math.max(0, Number(p.balanceAmount || 0)), 0);

  return {
    monthKey,
    todayIST,
    totalLiquidBalance,
    bankBalance,
    cashBalance,
    monthIncome,
    monthExpenses,
    monthNetSavings: monthIncome - monthExpenses,
    upcomingFixedDues,
    safeToSpend,
    creditCardOutstanding,
    totalLoanEmiMonthly,
    pendingReceivables,
    businessNetMonth,
    businessReceivables,
    businessPayables,
    budgetAlerts,
    topExpenseCategories,
  };
}

export function generateProactiveAiInsights(db: FamilyFinanceDB): AiCoachInsight[] {
  const m = computeAiCoachMetrics(db);
  const dismissedIds = new Set(
    (db.settings?.aiCoachFeedback || [])
      .filter((f) => f.status === 'dismissed')
      .map((f) => f.insightId)
  );

  const insights: AiCoachInsight[] = [];

  // Truthful onboarding insight when no balances or transactions exist yet
  if (
    m.totalLiquidBalance === 0 &&
    m.monthIncome === 0 &&
    m.monthExpenses === 0 &&
    m.upcomingFixedDues === 0
  ) {
    insights.push({
      id: `starter-${m.monthKey}`,
      severity: 'info',
      titleEn: 'Add Balances or Entries to See Smart Insights',
      titleKn: 'ಸ್ಮಾರ್ಟ್ ಒಳನೋಟಗಳಿಗಾಗಿ ಬ್ಯಾಲೆನ್ಸ್ ಅಥವಾ ವಹಿವಾಟು ಸೇರಿಸಿ',
      titleTe: 'స్మార్ట్ ఇన్‌సైట్‌ల కోసం బ్యాలెన్స్ లేదా ఖర్చులు జోడించండి',
      titleTa: 'ஸ்மார்ட் தகவல்களுக்கு இருப்பு அல்லது செலவுகளைச் சேர்க்கவும்',
      bodyEn: 'Your live insights are calculated strictly from your recorded bank balances, cash wallet, income, expenses, and upcoming dues.',
      bodyKn: 'ನಿಮ್ಮ ಬ್ಯಾಂಕ್ ಬ್ಯಾಲೆನ್ಸ್, ನಗದು, ಆದಾಯ, ಖರ್ಚು ಮತ್ತು ಬಾಕಿ ಬಿಲ್‌ಗಳ ಆಧಾರದ ಮೇಲೆ ಮಾತ್ರ ನಿಜವಾದ ಸಲಹೆಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತದೆ.',
      bodyTe: 'మీ నిజమైన బ్యాంక్ బ్యాలెన్స్, నగదు, ఆదాయం, ఖర్చులు మరియు బకాయిల ఆధారంగా మాత్రమే స్మార్ట్ సూచనలు లెక్కించబడతాయి.',
      bodyTa: 'உங்கள் வங்கி இருப்பு, பணம், வருமானம், செலவுகள் மற்றும் நிலுவைகளின் அடிப்படையில் மட்டுமே நுண்ணறிவுகள் கணக்கிடப்படும்.',
      metricValue: '₹0',
    });
    return insights.filter((ins) => !dismissedIds.has(ins.id));
  }

  // 1. Upcoming shortfall vs Safe-to-spend check
  if (m.upcomingFixedDues > m.totalLiquidBalance) {
    const gap = m.upcomingFixedDues - m.totalLiquidBalance;
    insights.push({
      id: `shortfall-${m.monthKey}`,
      severity: 'critical',
      titleEn: 'Upcoming Payment Shortfall Warning',
      titleKn: 'ಮುಂಬರುವ ಪಾವತಿ ಕೊರತೆ ಎಚ್ಚರಿಕೆ',
      titleTe: 'రాబోయే చెల్లింపుల లోటు హెచ్చరిక',
      titleTa: 'வரவிருக்கும் கட்டணப் பற்றாக்குறை எச்சரிக்கை',
      bodyEn: `Your upcoming EMIs, credit card bills, and pending bills total ${formatINRSimple(m.upcomingFixedDues)}, which exceeds your current liquid cash & bank balance (${formatINRSimple(m.totalLiquidBalance)}) by ${formatINRSimple(gap)}.`,
      bodyKn: `ನಿಮ್ಮ ಮುಂಬರುವ EMI, ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಮತ್ತು ಬಾಕಿ ಬಿಲ್‌ಗಳು ಒಟ್ಟು ${formatINRSimple(m.upcomingFixedDues)} ಆಗಿದ್ದು, ಪ್ರಸ್ತುತ ಬ್ಯಾಂಕ್ ಮತ್ತು ನಗದು ಬ್ಯಾಲೆನ್ಸ್ (${formatINRSimple(m.totalLiquidBalance)}) ಗಿಂತ ${formatINRSimple(gap)} ಕಡಿಮೆ ಇದೆ.`,
      bodyTe: `మీ రాబోయే EMIలు, క్రెడిట్ కార్డ్ మరియు పెండింగ్ బిల్లులు ${formatINRSimple(m.upcomingFixedDues)} కాగా, ప్రస్తుత బ్యాలెన్స్ (${formatINRSimple(m.totalLiquidBalance)}) కంటే ${formatINRSimple(gap)} తక్కువగా ఉంది.`,
      bodyTa: `உங்கள் வரவிருக்கும் EMI, கிரெடிட் கார்டு மற்றும் நிலுவை பில்கள் ${formatINRSimple(m.upcomingFixedDues)}; இது தற்போதைய இருப்பை (${formatINRSimple(m.totalLiquidBalance)}) விட ${formatINRSimple(gap)} அதிகம்.`,
      metricValue: formatINRSimple(gap),
    });
  } else {
    insights.push({
      id: `safe-to-spend-${m.monthKey}`,
      severity: 'positive',
      titleEn: 'Safe-to-Spend Cushion Ready',
      titleKn: 'ಖರ್ಚು ಮಾಡಲು ಸುರಕ್ಷಿತ ಹಣ',
      titleTe: 'ఖర్చు చేయడానికి సురక్షిత నిల్వ సిద్ధంగా ఉంది',
      titleTa: 'செலவழிக்க பாதுகாப்பான இருப்பு தயாராக உள்ளது',
      bodyEn: `After keeping ${formatINRSimple(m.upcomingFixedDues)} aside for EMIs, credit cards, and pending bills, you have ${formatINRSimple(m.safeToSpend)} safely available across bank and cash.`,
      bodyKn: `EMI, ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಮತ್ತು ಬಾಕಿ ಬಿಲ್‌ಗಳಿಗೆ ${formatINRSimple(m.upcomingFixedDues)} ಮೀಸಲಿಟ್ಟ ನಂತರ, ನಿಮಗೆ ${formatINRSimple(m.safeToSpend)} ಸುರಕ್ಷಿತವಾಗಿ ಲಭ್ಯವಿದೆ.`,
      bodyTe: `EMIలు, కార్డ్ బిల్లులు మరియు పెండింగ్ బిల్లులకు ${formatINRSimple(m.upcomingFixedDues)} పక్కన పెట్టిన తర్వాత, ${formatINRSimple(m.safeToSpend)} సురక్షితంగా అందుబాటులో ఉంది.`,
      bodyTa: `EMI மற்றும் பில்களுக்கு ${formatINRSimple(m.upcomingFixedDues)} ஒதுக்கிய பிறகு, ${formatINRSimple(m.safeToSpend)} பாதுகாப்பாக கையிருப்பில் உள்ளது.`,
      metricValue: formatINRSimple(m.safeToSpend),
    });
  }

  // 2. Budget alerts
  for (const alert of m.budgetAlerts) {
    insights.push({
      id: `budget-${m.monthKey}-${alert.categoryName.toLowerCase()}`,
      severity: alert.percent >= 100 ? 'critical' : 'warning',
      titleEn: `${alert.categoryName} Budget at ${alert.percent}%`,
      titleKn: `${alert.categoryName} ಬಜೆಟ್ ${alert.percent}% ತಲುಪಿದೆ`,
      titleTe: `${alert.categoryName} బడ్జెట్ ${alert.percent}%కి చేరింది`,
      titleTa: `${alert.categoryName} பட்ஜெட் ${alert.percent}% எட்டியுள்ளது`,
      bodyEn: `You have spent ${formatINRSimple(alert.spent)} out of your ${formatINRSimple(alert.limit)} monthly budget for ${alert.categoryName}.`,
      bodyKn: `${alert.categoryName} ತಿಂಗಳ ಬಜೆಟ್ ${formatINRSimple(alert.limit)} ರಲ್ಲಿ ನೀವು ಈಗಾಗಲೇ ${formatINRSimple(alert.spent)} ಖರ್ಚು ಮಾಡಿದ್ದೀರಿ.`,
      bodyTe: `${alert.categoryName} నెలవారీ బడ్జెట్ ${formatINRSimple(alert.limit)} లో మీరు ${formatINRSimple(alert.spent)} ఖర్చు చేశారు.`,
      bodyTa: `${alert.categoryName} மாதாந்திர பட்ஜெட் ${formatINRSimple(alert.limit)} இல் ${formatINRSimple(alert.spent)} செலவிடப்பட்டுள்ளது.`,
      metricValue: `${alert.percent}%`,
    });
  }

  // 3. Top Expense Category highlight when monthly expenses exist
  if (m.topExpenseCategories.length > 0 && m.monthExpenses > 0) {
    const top = m.topExpenseCategories[0];
    const pct = Math.round((top.amount / m.monthExpenses) * 100);
    insights.push({
      id: `top-cat-${m.monthKey}`,
      severity: 'info',
      titleEn: `Top Spend: ${top.categoryName} (${pct}%)`,
      titleKn: `ಹೆಚ್ಚು ಖರ್ಚು: ${top.categoryName} (${pct}%)`,
      titleTe: `అత్యధిక ఖర్చు: ${top.categoryName} (${pct}%)`,
      titleTa: `அதிக செலவு: ${top.categoryName} (${pct}%)`,
      bodyEn: `${top.categoryName} accounts for ${formatINRSimple(top.amount)} of your ${formatINRSimple(m.monthExpenses)} paid expenses in ${m.monthKey}.`,
      bodyKn: `${m.monthKey} ರಲ್ಲಿ ಒಟ್ಟು ${formatINRSimple(m.monthExpenses)} ಖರ್ಚಿನಲ್ಲಿ ${top.categoryName} ಪಾಲು ${formatINRSimple(top.amount)} ಆಗಿದೆ.`,
      bodyTe: `${m.monthKey} లో మొత్తం ${formatINRSimple(m.monthExpenses)} ఖర్చులలో ${top.categoryName} వాటా ${formatINRSimple(top.amount)}.`,
      bodyTa: `${m.monthKey} மாத மொத்த செலவு ${formatINRSimple(m.monthExpenses)} இல் ${top.categoryName} பங்கு ${formatINRSimple(top.amount)} ஆகும்.`,
      metricValue: formatINRSimple(top.amount),
    });
  }

  // 4. Pending receivables & business collections
  if (m.pendingReceivables > 0 || m.businessReceivables > 0) {
    const totalRecoverable = m.pendingReceivables + m.businessReceivables;
    insights.push({
      id: `receivables-${m.monthKey}`,
      severity: 'info',
      titleEn: 'Pending Collections & Receivables',
      titleKn: 'ಬರಬೇಕಾದ ಬಾಕಿ ಹಣ',
      titleTe: 'రావాల్సిన బకాయిలు',
      titleTa: 'வரவேண்டிய நிலுவைத் தொகை',
      bodyEn: `You have ${formatINRSimple(m.pendingReceivables)} pending from friends/family returns and ${formatINRSimple(m.businessReceivables)} receivable from business customers.`,
      bodyKn: `ವ್ಯಕ್ತಿಗಳಿಂದ ಬರಬೇಕಾದ ಸಾಲ/ಬಾಕಿ ${formatINRSimple(m.pendingReceivables)} ಹಾಗೂ ವ್ಯಾಪಾರ ಗ್ರಾಹಕರಿಂದ ಬರಬೇಕಾದ ಬಾಕಿ ${formatINRSimple(m.businessReceivables)} ಇದೆ.`,
      bodyTe: `వ్యక్తుల నుండి రావాల్సింది ${formatINRSimple(m.pendingReceivables)} మరియు వ్యాపార కస్టమర్ల నుండి రావాల్సింది ${formatINRSimple(m.businessReceivables)} ఉంది.`,
      bodyTa: `தனிநபர்களிடம் இருந்து ${formatINRSimple(m.pendingReceivables)} மற்றும் வணிக வாடிக்கையாளர்களிடம் இருந்து ${formatINRSimple(m.businessReceivables)} வரவேண்டியுள்ளது.`,
      metricValue: formatINRSimple(totalRecoverable),
    });
  }

  // 5. Credit card utilization warning
  const totalLimit = (db.creditCards || [])
    .filter((c) => c.status !== 'inactive')
    .reduce((s, c) => s + Number(c.creditLimit || 0), 0);
  if (totalLimit > 0 && m.creditCardOutstanding / totalLimit >= 0.35) {
    const utilPct = Math.round((m.creditCardOutstanding / totalLimit) * 100);
    insights.push({
      id: `cc-util-${m.monthKey}`,
      severity: 'warning',
      titleEn: `Credit Card Utilization at ${utilPct}%`,
      titleKn: `ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಬಳಕೆ ${utilPct}% ಇದೆ`,
      titleTe: `క్రెడిట్ కార్డ్ వినియోగం ${utilPct}%`,
      titleTa: `கிரெடிட் கார்டு பயன்பாடு ${utilPct}%`,
      bodyEn: `Your current unpaid card balance is ${formatINRSimple(m.creditCardOutstanding)} against a ${formatINRSimple(totalLimit)} total limit. Paying early keeps your credit score strong.`,
      bodyKn: `ಒಟ್ಟು ${formatINRSimple(totalLimit)} ಮಿತಿಯಲ್ಲಿ ${formatINRSimple(m.creditCardOutstanding)} ಕಾರ್ಡ್ ಬಾಕಿ ಇದೆ. ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ ಪಾವತಿಸುವುದರಿಂದ ಕ್ರೆಡಿಟ್ ಸ್ಕೋರ್ ಉತ್ತಮವಾಗಿರುತ್ತದೆ.`,
      bodyTe: `మొత్తం ${formatINRSimple(totalLimit)} పరిమితిలో ${formatINRSimple(m.creditCardOutstanding)} బకాయి ఉంది. సమయానికి చెల్లించడం మంచిది.`,
      bodyTa: `மொத்த வரம்பு ${formatINRSimple(totalLimit)} இல் ${formatINRSimple(m.creditCardOutstanding)} நிலுவையில் உள்ளது.`,
      metricValue: `${utilPct}%`,
    });
  }

  // 6. Business profit summary
  if ((db.businessRecords || []).length > 0) {
    insights.push({
      id: `biz-net-${m.monthKey}`,
      severity: m.businessNetMonth >= 0 ? 'positive' : 'warning',
      titleEn: `Business Net Result (${m.monthKey})`,
      titleKn: `ವ್ಯಾಪಾರದ ನಿವ್ವಳ ಫಲಿತಾಂಶ (${m.monthKey})`,
      titleTe: `వ్యాపార నికర ఫలితం (${m.monthKey})`,
      titleTa: `வணிக நிகர முடிவு (${m.monthKey})`,
      bodyEn: `This month's business net profit/loss stands at ${formatINRSimple(m.businessNetMonth)} with supplier payables of ${formatINRSimple(m.businessPayables)}.`,
      bodyKn: `ಈ ತಿಂಗಳ ವ್ಯಾಪಾರದ ನಿವ್ವಳ ಲಾಭ/ನಷ್ಟ ${formatINRSimple(m.businessNetMonth)} ಆಗಿದ್ದು, ಪೂರೈಕೆದಾರರಿಗೆ ${formatINRSimple(m.businessPayables)} ಪಾವತಿ ಬಾಕಿ ಇದೆ.`,
      bodyTe: `ఈ నెల వ్యాపార నికర ఫలితం ${formatINRSimple(m.businessNetMonth)}, సప్లయర్ బకాయిలు ${formatINRSimple(m.businessPayables)}.`,
      bodyTa: `இந்த மாத வணிக நிகர லாபம்/நஷ்டம் ${formatINRSimple(m.businessNetMonth)}; சப்ளையர் நிலுவை ${formatINRSimple(m.businessPayables)}.`,
      metricValue: formatINRSimple(m.businessNetMonth),
    });
  }

  return insights.filter((ins) => !dismissedIds.has(ins.id));
}

export function answerAiCoachQuestion(
  question: string,
  db: FamilyFinanceDB,
  lang: LanguageCode = 'en'
): string {
  const q = String(question || '').toLowerCase();
  const m = computeAiCoachMetrics(db);

  if (/safe|spend|available|balance|cash|bank|ಎಷ್ಟು.*ಖರ್ಚು|ಬ್ಯಾಲೆನ್ಸ್/.test(q)) {
    if (lang === 'kn') {
      return `ನಿಮ್ಮ ಒಟ್ಟು ಬ್ಯಾಂಕ್ ಬ್ಯಾಲೆನ್ಸ್ ${formatINRSimple(m.bankBalance)} ಮತ್ತು ಕೈಯಲ್ಲಿರುವ ನಗದು ${formatINRSimple(m.cashBalance)} (ಒಟ್ಟು ${formatINRSimple(m.totalLiquidBalance)}). ಮುಂಬರುವ EMI ಮತ್ತು ಕಾರ್ಡ್ ಬಿಲ್‌ಗಳ (${formatINRSimple(m.upcomingFixedDues)}) ನಂತರ ನೀವು ${formatINRSimple(m.safeToSpend)} ಸುರಕ್ಷಿತವಾಗಿ ಖರ್ಚು ಮಾಡಬಹುದು.`;
    }
    if (lang === 'te') {
      return `మీ మొత్తం బ్యాంక్ బ్యాలెన్స్ ${formatINRSimple(m.bankBalance)} మరియు నగదు ${formatINRSimple(m.cashBalance)} (మొత్తం ${formatINRSimple(m.totalLiquidBalance)}). రాబోయే బకాయిలు (${formatINRSimple(m.upcomingFixedDues)}) పోను ${formatINRSimple(m.safeToSpend)} సురక్షితంగా ఖర్చు చేయవచ్చు.`;
    }
    if (lang === 'ta') {
      return `உங்கள் மொத்த வங்கி இருப்பு ${formatINRSimple(m.bankBalance)} மற்றும் பணம் ${formatINRSimple(m.cashBalance)} (மொத்தம் ${formatINRSimple(m.totalLiquidBalance)}). வரவிருக்கும் நிலுவைகள் (${formatINRSimple(m.upcomingFixedDues)}) போக ${formatINRSimple(m.safeToSpend)} பாதுகாப்பாக செலவிடலாம்.`;
    }
    return `Your total liquid balance is ${formatINRSimple(m.totalLiquidBalance)} (${formatINRSimple(m.bankBalance)} in banks + ${formatINRSimple(m.cashBalance)} cash). After reserving ${formatINRSimple(m.upcomingFixedDues)} for upcoming EMIs, credit cards, and bills, your Safe-to-Spend amount is ${formatINRSimple(m.safeToSpend)}.`;
  }

  if (/top|highest|most|spending|expense|category|ಖರ್ಚು|ವರ್ಗ/.test(q)) {
    if (m.topExpenseCategories.length === 0) {
      return lang === 'kn'
        ? `ಈ ತಿಂಗಳು (${m.monthKey}) ಇನ್ನೂ ಯಾವುದೇ ಪಾವತಿಸಿದ ಖರ್ಚುಗಳು ದಾಖಲಾಗಿಲ್ಲ.`
        : `No paid expenses have been recorded yet for ${m.monthKey}.`;
    }
    const listText = m.topExpenseCategories
      .map((c, idx) => `${idx + 1}. ${c.categoryName}: ${formatINRSimple(c.amount)}`)
      .join(', ');
    return lang === 'kn'
      ? `ಈ ತಿಂಗಳ (${m.monthKey}) ಪ್ರಮುಖ ಖರ್ಚುಗಳು (ಒಟ್ಟು ${formatINRSimple(m.monthExpenses)}): ${listText}.`
      : `Your top expense categories in ${m.monthKey} (total ${formatINRSimple(m.monthExpenses)}) are: ${listText}.`;
  }

  if (/budget|limit|overspend|ಬಜೆಟ್/.test(q)) {
    if (m.budgetAlerts.length === 0) {
      return lang === 'kn'
        ? `ಈ ತಿಂಗಳು ಯಾವುದೇ ಬಜೆಟ್ 80% ಮಿತಿಯನ್ನು ದಾಟಿಲ್ಲ. ಎಲ್ಲಾ ಖರ್ಚುಗಳು ನಿಯಂತ್ರಣದಲ್ಲಿವೆ.`
        : `None of your category budgets have crossed the 80% alert threshold in ${m.monthKey}. Spending is well within limits.`;
    }
    const items = m.budgetAlerts
      .map((b) => `${b.categoryName}: ${formatINRSimple(b.spent)} / ${formatINRSimple(b.limit)} (${b.percent}%)`)
      .join('; ');
    return lang === 'kn'
      ? `ಗಮನಿಸಬೇಕಾದ ಬಜೆಟ್‌ಗಳು: ${items}.`
      : `Budgets needing attention right now: ${items}.`;
  }

  if (/card|credit|emi|loan|ಸಾಲ|ಕ್ರೆಡಿಟ್/.test(q)) {
    return lang === 'kn'
      ? `ಒಟ್ಟು ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಬಾಕಿ: ${formatINRSimple(m.creditCardOutstanding)}. ಈ ತಿಂಗಳ ಬಾಕಿ ಸಾಲದ EMI: ${formatINRSimple(m.totalLoanEmiMonthly)}.`
      : `Current Credit Card outstanding balance is ${formatINRSimple(m.creditCardOutstanding)}, and remaining Loan EMI obligations this month total ${formatINRSimple(m.totalLoanEmiMonthly)}.`;
  }

  if (/business|profit|supplier|customer|ವ್ಯಾಪಾರ|ಲಾಭ/.test(q)) {
    return lang === 'kn'
      ? `ಈ ತಿಂಗಳ ವ್ಯಾಪಾರದ ನಿವ್ವಳ ಫಲಿತಾಂಶ ${formatINRSimple(m.businessNetMonth)}. ಗ್ರಾಹಕರಿಂದ ಬರಬೇಕಾದದ್ದು: ${formatINRSimple(m.businessReceivables)}, ಪೂರೈಕೆದಾರರಿಗೆ ಕೊಡಬೇಕಾದದ್ದು: ${formatINRSimple(m.businessPayables)}.`
      : `This month's business net result is ${formatINRSimple(m.businessNetMonth)}. Customer receivables are ${formatINRSimple(m.businessReceivables)}, and supplier payables are ${formatINRSimple(m.businessPayables)}.`;
  }

  if (/due|upcoming|bill|reminder|shortfall|ಬಾಕಿ|ಬಿಲ್/.test(q)) {
    const statusLine =
      m.upcomingFixedDues > m.totalLiquidBalance
        ? `Shortfall alert: ${formatINRSimple(m.upcomingFixedDues - m.totalLiquidBalance)} needed before all dues clear.`
        : `Your current balance comfortably covers all ${formatINRSimple(m.upcomingFixedDues)} in upcoming dues.`;
    return lang === 'kn'
      ? `ಮುಂಬರುವ ಒಟ್ಟು ಬಾಕಿಗಳು (EMI + ಕಾರ್ಡ್ + ಬಿಲ್‌ಗಳು): ${formatINRSimple(m.upcomingFixedDues)}. ಲಭ್ಯವಿರುವ ಒಟ್ಟು ಬ್ಯಾಲೆನ್ಸ್: ${formatINRSimple(m.totalLiquidBalance)}.`
      : `Upcoming dues across EMIs, credit cards, and bills total ${formatINRSimple(m.upcomingFixedDues)}. ${statusLine}`;
  }

  // General summary fallback
  if (lang === 'kn') {
    return `${m.monthKey} ಸಾರಾಂಶ: ಆದಾಯ ${formatINRSimple(m.monthIncome)}, ಖರ್ಚು ${formatINRSimple(m.monthExpenses)}, ನಿವ್ವಳ ಉಳಿತಾಯ ${formatINRSimple(m.monthNetSavings)}. ಒಟ್ಟು ಲಭ್ಯ ಹಣ ${formatINRSimple(m.totalLiquidBalance)} ಮತ್ತು ಸುರಕ್ಷಿತ ಖರ್ಚು ಮಿತಿ ${formatINRSimple(m.safeToSpend)}.`;
  }
  if (lang === 'te') {
    return `${m.monthKey} సారాంశం: ఆదాయం ${formatINRSimple(m.monthIncome)}, ఖర్చులు ${formatINRSimple(m.monthExpenses)}, నికర పొదుపు ${formatINRSimple(m.monthNetSavings)}. మొత్తం బ్యాలెన్స్ ${formatINRSimple(m.totalLiquidBalance)}.`;
  }
  if (lang === 'ta') {
    return `${m.monthKey} சுருக்கம்: வருமானம் ${formatINRSimple(m.monthIncome)}, செலவுகள் ${formatINRSimple(m.monthExpenses)}, நிகர சேமிப்பு ${formatINRSimple(m.monthNetSavings)}. மொத்த இருப்பு ${formatINRSimple(m.totalLiquidBalance)}.`;
  }
  return `Summary for ${m.monthKey}: Income is ${formatINRSimple(m.monthIncome)}, Expenses are ${formatINRSimple(m.monthExpenses)}, Net Savings is ${formatINRSimple(m.monthNetSavings)}. Total liquid balance is ${formatINRSimple(m.totalLiquidBalance)} with ${formatINRSimple(m.safeToSpend)} Safe-to-Spend after upcoming dues of ${formatINRSimple(m.upcomingFixedDues)}.`;
}
