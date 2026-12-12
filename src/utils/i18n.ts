import { LanguageCode } from '../types/finance';

export interface LanguageOption {
  code: LanguageCode;
  label: string;
  nativeLabel: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
];

export type TranslationKey =
  | 'nav.dashboard'
  | 'nav.expenses'
  | 'nav.credits'
  | 'nav.bankAccounts'
  | 'nav.rentalHouses'
  | 'nav.business'
  | 'nav.savings'
  | 'nav.loans'
  | 'nav.chitti'
  | 'nav.moneyGiven'
  | 'nav.reminders'
  | 'nav.reports'
  | 'nav.settings'
  | 'nav.more'
  | 'nav.calendar'
  | 'nav.budgets'
  | 'nav.creditCards'
  | 'nav.csvImport'
  | 'nav.aiCoach'
  | 'nav.vehicleManager'
  | 'kpi.vehicleManager'
  | 'action.addTransaction'
  | 'action.transferMoney'
  | 'action.save'
  | 'action.cancel'
  | 'action.close'
  | 'action.viewAll'
  | 'action.exportCsv'
  | 'action.exportExcel'
  | 'action.printPdf'
  | 'action.undo'
  | 'action.calculator'
  | 'calc.title'
  | 'calc.clear'
  | 'calc.del'
  | 'calc.useAmount'
  | 'calc.close'
  | 'calc.openTooltip'
  | 'kpi.totalIncome'
  | 'kpi.totalExpenses'
  | 'kpi.availableBalance'
  | 'kpi.monthlySavings'
  | 'kpi.pendingPayments'
  | 'kpi.upcomingBills'
  | 'kpi.totalBankBalance'
  | 'kpi.cashInHand'
  | 'kpi.totalSavings'
  | 'kpi.outstandingLoans'
  | 'kpi.moneyGiven'
  | 'kpi.moneyBorrowed'
  | 'section.latestTransactions'
  | 'section.bankBalances'
  | 'section.chartsTitle'
  | 'section.donutChartsTitle'
  | 'section.expenseAnalysisTitle'
  | 'chart.incomeDistribution'
  | 'chart.expenseDistribution'
  | 'chart.bankAccountBalances'
  | 'chart.cashVsBank'
  | 'chart.savingsPercentage'
  | 'chart.personalVsBusiness'
  | 'chart.businessWiseIncomeExpense'
  | 'analysis.houseRent'
  | 'analysis.bescom'
  | 'analysis.groceries'
  | 'analysis.food'
  | 'analysis.education'
  | 'analysis.medical'
  | 'analysis.transport'
  | 'analysis.salaries'
  | 'analysis.business'
  | 'analysis.other'
  | 'empty.noFinancialActivity'
  | 'filter.today'
  | 'filter.yesterday'
  | 'filter.thisWeek'
  | 'filter.thisMonth'
  | 'filter.previousMonth'
  | 'filter.last3Months'
  | 'filter.last6Months'
  | 'filter.thisYear'
  | 'filter.singleDate'
  | 'filter.customRange'
  | 'reminder.frequencyQuestion'
  | 'reminder.thisMonth'
  | 'reminder.monthly'
  | 'reminder.annual'
  | 'reminder.oneTime'
  | 'demo.tryDemo'
  | 'demo.exitDemo'
  | 'demo.resetDemo'
  | 'demo.banner'
  | 'onboarding.title'
  | 'onboarding.skip'
  | 'onboarding.finish'
  | 'budget.title'
  | 'card.title'
  | 'coach.title'
  | 'coach.truthfulSubtitle'
  | 'dashboard.incomeVsExpense'
  | 'categories.title'
  | 'categories.manage'
  | 'categories.manageShort'
  | 'categories.searchPlaceholder'
  | 'categories.addNew'
  | 'drive.statusFailed'
  | 'drive.statusDisconnected'
  | 'drive.statusPending'
  | 'drive.statusProtected'
  | 'drive.connectedLabel'
  | 'drive.disconnectedLabel'
  | 'drive.connectPrompt'
  | 'drive.connecting'
  | 'drive.reconnect'
  | 'drive.connect'
  | 'drive.disconnect'
  | 'drive.backupStatusHeading'
  | 'drive.lastSuccessHeading'
  | 'drive.neverBackedUp'
  | 'drive.scheduleHeading'
  | 'drive.scheduleConnected'
  | 'drive.scheduleDisconnected'
  | 'drive.failedTitle'
  | 'drive.failedDesc'
  | 'drive.responsibilityTitle'
  | 'drive.responsibilityBody'
  | 'terms.title'
  | 'terms.acceptBanner'
  | 'terms.agreeCheckbox'
  | 'terms.declineBtn'
  | 'terms.savingBtn'
  | 'terms.acceptBtn';

export const EN_DICT: Record<TranslationKey, string> = {
  'nav.dashboard': 'Dashboard',
  'nav.expenses': 'Expenses',
  'nav.credits': 'Family Income',
  'nav.bankAccounts': 'Banks & Cash',
  'nav.rentalHouses': 'Rental Houses',
  'nav.business': 'Business Finance',
  'nav.savings': 'Savings & Gold',
  'nav.loans': 'Loans',
  'nav.chitti': 'Chitty',
  'nav.moneyGiven': 'Given & Borrowed',
  'nav.reminders': 'Reminders',
  'nav.reports': 'Reports',
  'nav.settings': 'Settings',
  'nav.more': 'More',
  'nav.calendar': 'Calendar & Agenda',
  'nav.budgets': 'Monthly Budgets',
  'nav.creditCards': 'Credit Cards',
  'nav.csvImport': 'CSV Statement Import',
  'nav.aiCoach': 'AI Financial Coach',
  'nav.vehicleManager': 'Vehicle Manager',
  'kpi.vehicleManager': 'Vehicle Manager',
  'action.addTransaction': 'Add Transaction',
  'action.transferMoney': 'Transfer Money',
  'action.save': 'Save',
  'action.cancel': 'Cancel',
  'action.close': 'Close',
  'action.viewAll': 'View All →',
  'action.exportCsv': 'Export CSV',
  'action.exportExcel': 'Export Excel',
  'action.printPdf': 'Print / PDF',
  'action.undo': 'Undo',
  'action.calculator': 'Calculator',
  'calc.title': 'Quick Calculator',
  'calc.clear': 'Clear',
  'calc.del': 'Del',
  'calc.useAmount': 'Use Amount',
  'calc.close': 'Close',
  'calc.openTooltip': 'Open built-in amount calculator',
  'kpi.totalIncome': 'Total Income',
  'kpi.totalExpenses': 'Total Expenses',
  'kpi.availableBalance': 'Available Balance',
  'kpi.monthlySavings': 'Monthly Savings',
  'kpi.pendingPayments': 'Pending Payments',
  'kpi.upcomingBills': 'Upcoming Bills',
  'kpi.totalBankBalance': 'Total Bank Balance',
  'kpi.cashInHand': 'Cash in Hand',
  'kpi.totalSavings': 'Total Savings',
  'kpi.outstandingLoans': 'Outstanding Loans',
  'kpi.moneyGiven': 'Money Given to Others',
  'kpi.moneyBorrowed': 'Money Borrowed',
  'section.latestTransactions': 'Recent Transactions',
  'section.bankBalances': 'Bank & Cash Balances',
  'section.chartsTitle': 'Financial Insights & Trends',
  'section.donutChartsTitle': 'Circular Financial Breakdowns',
  'section.expenseAnalysisTitle': 'Expense Analysis (10 Categories)',
  'chart.incomeDistribution': 'Income Distribution',
  'chart.expenseDistribution': 'Expense Distribution',
  'chart.bankAccountBalances': 'Bank Account Balances',
  'chart.cashVsBank': 'Cash vs Bank Balance',
  'chart.savingsPercentage': 'Savings Percentage',
  'chart.personalVsBusiness': 'Personal vs Business Expenses',
  'chart.businessWiseIncomeExpense': 'Business-Wise Income & Expenditure',
  'analysis.houseRent': 'House Rent',
  'analysis.bescom': 'BESCOM',
  'analysis.groceries': 'Groceries',
  'analysis.food': 'Food',
  'analysis.education': 'Education',
  'analysis.medical': 'Medical',
  'analysis.transport': 'Transport',
  'analysis.salaries': 'Salaries',
  'analysis.business': 'Business Expenses',
  'analysis.other': 'Other Expenses',
  'empty.noFinancialActivity': 'No financial activity recorded yet.',
  'filter.today': 'Today',
  'filter.yesterday': 'Yesterday',
  'filter.thisWeek': 'This Week',
  'filter.thisMonth': 'This Month',
  'filter.previousMonth': 'Previous Month',
  'filter.last3Months': 'Last 3 Months',
  'filter.last6Months': 'Last 6 Months',
  'filter.thisYear': 'This Year',
  'filter.singleDate': 'Single Date',
  'filter.customRange': 'Custom Date Range',
  'reminder.frequencyQuestion': 'How often would you like to receive this reminder?',
  'reminder.thisMonth': 'This Month Only',
  'reminder.monthly': 'Every Month',
  'reminder.annual': 'Every Year',
  'reminder.oneTime': 'One-Time Reminder',
  'demo.tryDemo': 'Try Demo Mode (Safe Sandbox)',
  'demo.exitDemo': 'Exit Demo Mode',
  'demo.resetDemo': 'Reset Demo Data',
  'demo.banner': 'Demo Mode Active — Practice safely with sample data. Zero changes to your real records.',
  'onboarding.title': 'Kutumba Finance Guided Setup',
  'onboarding.skip': 'Skip Optional Steps',
  'onboarding.finish': 'Finish & Start',
  'budget.title': 'Monthly Expense Budget',
  'card.title': 'Credit Cards & Dues',
  'coach.title': 'Smart Financial Insights',
  'coach.truthfulSubtitle': 'Calculated live from your actual ledger balances & dues',
  'dashboard.incomeVsExpense': 'Income vs Expenses',
  'categories.title': 'Expense Category',
  'categories.manage': 'Manage & Budgets',
  'categories.manageShort': 'Manage',
  'categories.searchPlaceholder': 'Search category...',
  'categories.addNew': 'Add Category',
  'drive.statusFailed': 'Backup Failed / Reconnect Needed',
  'drive.statusDisconnected': 'Not Protected — Drive Disconnected',
  'drive.statusPending': 'Pending First Verified Backup',
  'drive.statusProtected': 'Verified & Active',
  'drive.connectedLabel': 'Connected',
  'drive.disconnectedLabel': 'Disconnected — Google Drive Not Connected',
  'drive.connectPrompt': 'Connect your personal Google Drive so your family ledger snapshots are stored safely in your own Drive folder.',
  'drive.connecting': 'Connecting...',
  'drive.reconnect': 'Reconnect Google Drive',
  'drive.connect': 'Connect Google Drive',
  'drive.disconnect': 'Disconnect',
  'drive.backupStatusHeading': 'Backup Status',
  'drive.lastSuccessHeading': 'Last Successful Backup',
  'drive.neverBackedUp': 'Never',
  'drive.scheduleHeading': 'Backup Schedule',
  'drive.scheduleConnected': 'Automatic sync on active session + manual backup anytime',
  'drive.scheduleDisconnected': 'Paused until Google Drive is connected',
  'drive.failedTitle': 'Google Drive Backup Failed or Session Expired',
  'drive.failedDesc': 'Your last Google Drive backup did not complete. Reconnect Google Drive and click "Backup Now to Google Drive" to protect recent entries.',
  'drive.responsibilityTitle': 'Customer Backup Responsibility & Data-Loss Notice',
  'drive.responsibilityBody': 'Your Drive backups are stored exclusively in your personal Google Drive account. If Google Drive remains disconnected, lacks storage space, or fails to complete a backup, unsynced local changes cannot be restored from Google Drive if your device is lost or reset.',
  'terms.title': 'Terms of Service & Privacy Policy',
  'terms.acceptBanner': 'Please review and accept the Kutumba Finance Terms of Service and Privacy Policy to continue using your workspace. Your existing records and balances remain completely intact.',
  'terms.agreeCheckbox': 'I have read and agree to the Kutumba Finance Terms of Service and Privacy Policy (Version 2026-12).',
  'terms.declineBtn': 'Decline & Sign Out',
  'terms.savingBtn': 'Saving Acceptance...',
  'terms.acceptBtn': 'I Agree & Continue',
};

const KN_DICT: Record<TranslationKey, string> = {
  'nav.dashboard': 'ಮುಖಪುಟ',
  'nav.expenses': 'ಖರ್ಚುಗಳು',
  'nav.credits': 'ಕುಟುಂಬ ಆದಾಯ',
  'nav.bankAccounts': 'ಬ್ಯಾಂಕ್ ಮತ್ತು ನಗದು',
  'nav.rentalHouses': 'ಬಾಡಿಗೆ ಮನೆಗಳು',
  'nav.business': 'ವ್ಯಾಪಾರ ಹಣಕಾಸು',
  'nav.savings': 'ಉಳಿತಾಯ ಮತ್ತು ಚಿನ್ನ',
  'nav.loans': 'ಸಾಲಗಳು',
  'nav.chitti': 'ಚಿಟ್ಟಿ (Chitty)',
  'nav.moneyGiven': 'ಕೊಟ್ಟ ಮತ್ತು ಪಡೆದ ಹಣ',
  'nav.reminders': 'ಜ್ಞಾಪನೆಗಳು',
  'nav.reports': 'ವರದಿಗಳು',
  'nav.settings': 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
  'nav.more': 'ಇನ್ನಷ್ಟು',
  'nav.calendar': 'ಕ್ಯಾಲೆಂಡರ್ ಮತ್ತು ವೇಳಾಪಟ್ಟಿ',
  'nav.budgets': 'ಮಾಸಿಕ ಬಜೆಟ್‌ಗಳು',
  'nav.creditCards': 'ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್‌ಗಳು',
  'nav.csvImport': 'CSV ಸ್ಟೇಟ್‌ಮೆಂಟ್ ಆಮದು',
  'nav.aiCoach': 'ಸ್ಮಾರ್ಟ್ ಹಣಕಾಸು ಸಲಹೆಗಾರ',
  'nav.vehicleManager': 'ವಾಹನ ನಿರ್ವಹಣೆ',
  'kpi.vehicleManager': 'ವಾಹನ ನಿರ್ವಹಣೆ',
  'action.addTransaction': 'ವಹಿವಾಟು ಸೇರಿಸಿ',
  'action.transferMoney': 'ಹಣ ವರ್ಗಾಯಿಸಿ',
  'action.save': 'ಉಳಿಸಿ',
  'action.cancel': 'ರದ್ದುಮಾಡಿ',
  'action.close': 'ಮುಚ್ಚಿ',
  'action.viewAll': 'ಎಲ್ಲಾ ನೋಡಿ →',
  'action.exportCsv': 'CSV ಡೌನ್‌ಲೋಡ್',
  'action.exportExcel': 'Excel ಡೌನ್‌ಲೋಡ್',
  'action.printPdf': 'ಪ್ರಿಂಟ್ / PDF',
  'action.undo': 'ಹಿಂದಕ್ಕೆ ತೆಗೆ',
  'action.calculator': 'ಕ್ಯಾಲ್ಕುಲೇಟರ್',
  'calc.title': 'ತ್ವರಿತ ಕ್ಯಾಲ್ಕುಲೇಟರ್',
  'calc.clear': 'ಅಳಿಸಿ',
  'calc.del': 'ಹಿಂದೆ',
  'calc.useAmount': 'ಮೊತ್ತ ಬಳಸಿ',
  'calc.close': 'ಮುಚ್ಚಿ',
  'calc.openTooltip': 'ಅಂತರ್ನಿರ್ಮಿತ ಕ್ಯಾಲ್ಕುಲೇಟರ್ ತೆರೆಯಿರಿ',
  'kpi.totalIncome': 'ಒಟ್ಟು ಆದಾಯ',
  'kpi.totalExpenses': 'ಒಟ್ಟು ಖರ್ಚು',
  'kpi.availableBalance': 'ಲಭ್ಯವಿರುವ ಬ್ಯಾಲೆನ್ಸ್',
  'kpi.monthlySavings': 'ಮಾಸಿಕ ಉಳಿತಾಯ',
  'kpi.pendingPayments': 'ಬಾಕಿ ಪಾವತಿಗಳು',
  'kpi.upcomingBills': 'ಮುಂಬರುವ ಬಿಲ್‌ಗಳು',
  'kpi.totalBankBalance': 'ಒಟ್ಟು ಬ್ಯಾಂಕ್ ಬ್ಯಾಲೆನ್ಸ್',
  'kpi.cashInHand': 'ಕೈಯಲ್ಲಿರುವ ನಗದು',
  'kpi.totalSavings': 'ಒಟ್ಟು ಉಳಿತಾಯ',
  'kpi.outstandingLoans': 'ಬಾಕಿ ಸಾಲಗಳು',
  'kpi.moneyGiven': 'ಇತರರಿಗೆ ಕೊಟ್ಟ ಹಣ',
  'kpi.moneyBorrowed': 'ಪಡೆದ ಸಾಲ (ಕೈಸಾಲ)',
  'section.latestTransactions': 'ಇತ್ತೀಚಿನ ವಹಿವಾಟುಗಳು',
  'section.bankBalances': 'ಬ್ಯಾಂಕ್ ಮತ್ತು ನಗದು ಬ್ಯಾಲೆನ್ಸ್',
  'section.chartsTitle': 'ಹಣಕಾಸು ವಿಶ್ಲೇಷಣೆ ಮತ್ತು ಪ್ರವೃತ್ತಿ',
  'section.donutChartsTitle': 'ವೃತ್ತಾಕಾರದ ಹಣಕಾಸು ವಿವರಗಳು',
  'section.expenseAnalysisTitle': 'ಖರ್ಚು ವಿಶ್ಲೇಷಣೆ (10 ವರ್ಗಗಳು)',
  'chart.incomeDistribution': 'ಆದಾಯ ಹಂಚಿಕೆ',
  'chart.expenseDistribution': 'ಖರ್ಚು ಹಂಚಿಕೆ',
  'chart.bankAccountBalances': 'ಬ್ಯಾಂಕ್ ಖಾತೆ ಬ್ಯಾಲೆನ್ಸ್',
  'chart.cashVsBank': 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಬ್ಯಾಲೆನ್ಸ್',
  'chart.savingsPercentage': 'ಉಳಿತಾಯ ಶೇಕಡಾವಾರು',
  'chart.personalVsBusiness': 'ವೈಯಕ್ತಿಕ ಮತ್ತು ವ್ಯಾಪಾರ ಖರ್ಚು',
  'chart.businessWiseIncomeExpense': 'ವ್ಯಾಪಾರವಾರು ಆದಾಯ ಮತ್ತು ಖರ್ಚು',
  'analysis.houseRent': 'ಮನೆ ಬಾಡಿಗೆ',
  'analysis.bescom': 'ಬೆಸ್ಕಾಂ (ವಿದ್ಯುತ್)',
  'analysis.groceries': 'ದಿನಸಿ ಸಾಮಗ್ರಿ',
  'analysis.food': 'ಆಹಾರ ಮತ್ತು ಊಟ',
  'analysis.education': 'ಶಿಕ್ಷಣ ಮತ್ತು ಶುಲ್ಕ',
  'analysis.medical': 'ವೈದ್ಯಕೀಯ ಖರ್ಚು',
  'analysis.transport': 'ಪ್ರಯಾಣ ಮತ್ತು ಇಂಧನ',
  'analysis.salaries': 'ಸಂಬಳ ಮತ್ತು ಕೂಲಿ',
  'analysis.business': 'ವ್ಯಾಪಾರ ಖರ್ಚುಗಳು',
  'analysis.other': 'ಇತರೆ ಖರ್ಚುಗಳು',
  'empty.noFinancialActivity': 'ಇನ್ನೂ ಯಾವುದೇ ಹಣಕಾಸು ವಹಿವಾಟು ದಾಖಲಾಗಿಲ್ಲ.',
  'filter.today': 'ಇಂದು',
  'filter.yesterday': 'ನಿನ್ನೆ',
  'filter.thisWeek': 'ಈ ವಾರ',
  'filter.thisMonth': 'ಈ ತಿಂಗಳು',
  'filter.previousMonth': 'ಹಿಂದಿನ ತಿಂಗಳು',
  'filter.last3Months': 'ಕಳೆದ 3 ತಿಂಗಳು',
  'filter.last6Months': 'ಕಳೆದ 6 ತಿಂಗಳು',
  'filter.thisYear': 'ಈ ವರ್ಷ',
  'filter.singleDate': 'ಒಂದು ದಿನಾಂಕ',
  'filter.customRange': 'ದಿನಾಂಕ ಶ್ರೇಣಿ',
  'reminder.frequencyQuestion': 'ಈ ಜ್ಞಾಪನೆಯನ್ನು ಎಷ್ಟು ಬಾರಿ ಪಡೆಯಲು ಬಯಸುತ್ತೀರಿ?',
  'reminder.thisMonth': 'ಈ ತಿಂಗಳು ಮಾತ್ರ',
  'reminder.monthly': 'ಪ್ರತಿ ತಿಂಗಳು',
  'reminder.annual': 'ಪ್ರತಿ ವರ್ಷ',
  'reminder.oneTime': 'ಒಂದು ಬಾರಿಯ ಜ್ಞಾಪನೆ',
  'demo.tryDemo': 'ಡೆಮೊ ಮೋಡ್ ಪ್ರಯತ್ನಿಸಿ (ಸುರಕ್ಷಿತ ಪರೀಕ್ಷೆ)',
  'demo.exitDemo': 'ಡೆಮೊದಿಂದ ನಿರ್ಗಮಿಸಿ',
  'demo.resetDemo': 'ಡೆಮೊ ಡೇಟಾ ಮರುಹೊಂದಿಸಿ',
  'demo.banner': 'ಡೆಮೊ ಮೋಡ್ ಸಕ್ರಿಯವಾಗಿದೆ — ಮಾದರಿ ಡೇಟಾದೊಂದಿಗೆ ಸುರಕ್ಷಿತವಾಗಿ ಅಭ್ಯಾಸ ಮಾಡಿ.',
  'onboarding.title': 'ಕುಟುಂಬ ಫೈನಾನ್ಸ್ ಮಾರ್ಗದರ್ಶಿತ ಸೆಟಪ್',
  'onboarding.skip': 'ಐಚ್ಛಿಕ ಹಂತಗಳನ್ನು ಬಿಟ್ಟುಬಿಡಿ',
  'onboarding.finish': 'ಮುಗಿಸಿ ಮತ್ತು ಪ್ರಾರಂಭಿಸಿ',
  'budget.title': 'ಮಾಸಿಕ ಖರ್ಚು ಬಜೆಟ್',
  'card.title': 'ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಮತ್ತು ಬಾಕಿ',
  'coach.title': 'ಸ್ಮಾರ್ಟ್ ಹಣಕಾಸು ಒಳನೋಟಗಳು',
  'coach.truthfulSubtitle': 'ನಿಮ್ಮ ನೈಜ ಲೆಡ್ಜರ್ ಬ್ಯಾಲೆನ್ಸ್ ಮತ್ತು ಬಾಕಿಗಳಿಂದ ಲೆಕ್ಕಹಾಕಲಾಗಿದೆ',
  'dashboard.incomeVsExpense': 'ಆದಾಯ ಮತ್ತು ಖರ್ಚು',
  'categories.title': 'ಖರ್ಚು ವರ್ಗ',
  'categories.manage': 'ನಿರ್ವಹಿಸಿ ಮತ್ತು ಬಜೆಟ್‌ಗಳು',
  'categories.manageShort': 'ನಿರ್ವಹಿಸಿ',
  'categories.searchPlaceholder': 'ವರ್ಗವನ್ನು ಹುಡುಕಿ...',
  'categories.addNew': 'ಹೊಸ ವರ್ಗ ಸೇರಿಸಿ',
  'drive.statusFailed': 'ಬ್ಯಾಕಪ್ ವಿಫಲವಾಗಿದೆ / ಮರುಸಂಪರ್ಕಿಸಿ',
  'drive.statusDisconnected': 'ಸುರಕ್ಷಿತವಾಗಿಲ್ಲ — Google Drive ಸಂಪರ್ಕ ಕಡಿತಗೊಂಡಿದೆ',
  'drive.statusPending': 'ಮೊದಲ ಬ್ಯಾಕಪ್ ಬಾಕಿ ಇದೆ',
  'drive.statusProtected': 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ ಮತ್ತು ಸಕ್ರಿಯವಾಗಿದೆ',
  'drive.connectedLabel': 'ಸಂಪರ್ಕಗೊಂಡಿದೆ',
  'drive.disconnectedLabel': 'ಸಂಪರ್ಕ ಕಡಿತಗೊಂಡಿದೆ — Google Drive ಸಂಪರ್ಕಗೊಂಡಿಲ್ಲ',
  'drive.connectPrompt': 'ನಿಮ್ಮ ಕುಟುಂಬ ಲೆಡ್ಜರ್ ಬ್ಯಾಕಪ್‌ಗಳನ್ನು ನಿಮ್ಮ ಸ್ವಂತ Google Drive ನಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಸಲು ಸಂಪರ್ಕಿಸಿ.',
  'drive.connecting': 'ಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ...',
  'drive.reconnect': 'Google Drive ಮರುಸಂಪರ್ಕಿಸಿ',
  'drive.connect': 'Google Drive ಸಂಪರ್ಕಿಸಿ',
  'drive.disconnect': 'ಸಂಪರ್ಕ ಕಡಿತಗೊಳಿಸಿ',
  'drive.backupStatusHeading': 'ಬ್ಯಾಕಪ್ ಸ್ಥಿತಿ',
  'drive.lastSuccessHeading': 'ಕೊನೆಯ ಯಶಸ್ವಿ ಬ್ಯಾಕಪ್',
  'drive.neverBackedUp': 'ಎಂದಿಗೂ ಇಲ್ಲ',
  'drive.scheduleHeading': 'ಬ್ಯಾಕಪ್ ವೇಳಾಪಟ್ಟಿ',
  'drive.scheduleConnected': 'ಸಕ್ರಿಯ ಸೆಷನ್‌ನಲ್ಲಿ ಸ್ವಯಂಚಾಲಿತ ಸಿಂಕ್ + ಹಸ್ತಚಾಲಿತ ಬ್ಯಾಕಪ್',
  'drive.scheduleDisconnected': 'Google Drive ಸಂಪರ್ಕಿಸುವವರೆಗೆ ವಿರಾಮಗೊಳಿಸಲಾಗಿದೆ',
  'drive.failedTitle': 'Google Drive ಬ್ಯಾಕಪ್ ವಿಫಲವಾಗಿದೆ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ',
  'drive.failedDesc': 'ನಿಮ್ಮ ಕೊನೆಯ ಬ್ಯಾಕಪ್ ಪೂರ್ಣಗೊಳ್ಳಲಿಲ್ಲ. ಇತ್ತೀಚಿನ ದಾಖಲೆಗಳನ್ನು ರಕ್ಷಿಸಲು ಮರುಸಂಪರ್ಕಿಸಿ ಮತ್ತು ಬ್ಯಾಕಪ್ ಮಾಡಿ.',
  'drive.responsibilityTitle': 'ಬ್ಯಾಕಪ್ ಜವಾಬ್ದಾರಿ ಮತ್ತು ಡೇಟಾ ನಷ್ಟದ ಸೂಚನೆ',
  'drive.responsibilityBody': 'ನಿಮ್ಮ Drive ಬ್ಯಾಕಪ್‌ಗಳು ನಿಮ್ಮ ವೈಯಕ್ತಿಕ Google Drive ಖಾತೆಯಲ್ಲಿ ಉಳಿಯುತ್ತವೆ. Drive ಸಂಪರ್ಕ ಕಡಿತಗೊಂಡಿದ್ದರೆ ಅಥವಾ ವಿಫಲವಾದರೆ ಸ್ಥಳೀಯ ಬದಲಾವಣೆಗಳನ್ನು ಮರುಸ್ಥಾಪಿಸಲಾಗುವುದಿಲ್ಲ.',
  'terms.title': 'ಸೇವಾ ನಿಯಮಗಳು ಮತ್ತು ಗೌಪ್ಯತಾ ನೀತಿ',
  'terms.acceptBanner': 'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ಮುಂದುವರಿಸಲು ದಯವಿಟ್ಟು ಸೇವಾ ನಿಯಮಗಳು ಮತ್ತು ಗೌಪ್ಯತಾ ನೀತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ ಒಪ್ಪಿಕೊಳ್ಳಿ. ನಿಮ್ಮ ಹಳೆಯ ದಾಖಲೆಗಳು ಸುರಕ್ಷಿತವಾಗಿರುತ್ತವೆ.',
  'terms.agreeCheckbox': 'ನಾನು ಕುಟುಂಬ ಫೈನಾನ್ಸ್ ಸೇವಾ ನಿಯಮಗಳು ಮತ್ತು ಗೌಪ್ಯತಾ ನೀತಿಯನ್ನು (ಆವೃತ್ತಿ 2026-12) ಓದಿ ಒಪ್ಪಿಕೊಳ್ಳುತ್ತೇನೆ.',
  'terms.declineBtn': 'ನಿರಾಕರಿಸಿ ಮತ್ತು ಸೈನ್ ಔಟ್',
  'terms.savingBtn': 'ಉಳಿಸಲಾಗುತ್ತಿದೆ...',
  'terms.acceptBtn': 'ನಾನು ಒಪ್ಪುತ್ತೇನೆ ಮತ್ತು ಮುಂದುವರಿಸಿ',
};

const TE_DICT: Record<TranslationKey, string> = {
  'nav.dashboard': 'హోమ్',
  'nav.expenses': 'ఖర్చులు',
  'nav.credits': 'కుటుంబ ఆదాయం',
  'nav.bankAccounts': 'బ్యాంక్ & నగదు',
  'nav.rentalHouses': 'అద్దె ఇళ్ళు',
  'nav.business': 'వ్యాపార ఆర్థికం',
  'nav.savings': 'పొదుపు & బంగారం',
  'nav.loans': 'రుణాలు',
  'nav.chitti': 'చిట్టీ (Chitty)',
  'nav.moneyGiven': 'ఇచ్చిన & తీసుకున్న డబ్బు',
  'nav.reminders': 'రిమైండర్లు',
  'nav.reports': 'నివేదికలు',
  'nav.settings': 'సెట్టింగులు',
  'nav.more': 'మరిన్ని',
  'nav.calendar': 'క్యాలెండర్ & షెడ్యూల్',
  'nav.budgets': 'నెలవారీ బడ్జెట్‌లు',
  'nav.creditCards': 'క్రెడిట్ కార్డులు',
  'nav.csvImport': 'CSV స్టేట్‌మెంట్ దిగుమతి',
  'nav.aiCoach': 'స్మార్ట్ ఆర్థిక సహాయకుడు',
  'nav.vehicleManager': 'వాహన నిర్వహణ',
  'kpi.vehicleManager': 'వాహన నిర్వహణ',
  'action.addTransaction': 'లావాదేవీ జోడించు',
  'action.transferMoney': 'డబ్బు బదిలీ',
  'action.save': 'సేవ్ చేయి',
  'action.cancel': 'రద్దు చేయి',
  'action.close': 'మూసివేయి',
  'action.viewAll': 'అన్నీ చూడండి →',
  'action.exportCsv': 'CSV డౌన్‌లోడ్',
  'action.exportExcel': 'Excel డౌన్‌లోడ్',
  'action.printPdf': 'ప్రింట్ / PDF',
  'action.undo': 'వెనక్కి తీయి',
  'action.calculator': 'క్యాలిక్యులేటర్',
  'calc.title': 'త్వరిత క్యాలిక్యులేటర్',
  'calc.clear': 'క్లియర్',
  'calc.del': 'తొలగించు',
  'calc.useAmount': 'మొత్తం ఉపయోగించు',
  'calc.close': 'మూసివేయి',
  'calc.openTooltip': 'అంతర్నిర్మిత క్యాలిక్యులేటర్ తెరవండి',
  'kpi.totalIncome': 'మొత్తం ఆదాయం',
  'kpi.totalExpenses': 'మొత్తం ఖర్చులు',
  'kpi.availableBalance': 'అందుబాటులో ఉన్న బ్యాలెన్స్',
  'kpi.monthlySavings': 'నెలవారీ పొదుపు',
  'kpi.pendingPayments': 'పెండింగ్ చెల్లింపులు',
  'kpi.upcomingBills': 'రాబోయే బిల్లులు',
  'kpi.totalBankBalance': 'మొత్తం బ్యాంక్ బ్యాలెన్స్',
  'kpi.cashInHand': 'చేతిలో ఉన్న నగదు',
  'kpi.totalSavings': 'మొత్తం పొదుపు',
  'kpi.outstandingLoans': 'మిగిలిన రుణాలు',
  'kpi.moneyGiven': 'ఇతరులకు ఇచ్చిన డబ్బు',
  'kpi.moneyBorrowed': 'తీసుకున్న డబ్బు',
  'section.latestTransactions': 'తాజా లావాదేవీలు',
  'section.bankBalances': 'బ్యాంక్ & నగదు బ్యాలెన్సులు',
  'section.chartsTitle': 'ఆర్థిక విశ్లేషణ & ట్రెండ్స్',
  'section.donutChartsTitle': 'వృత్తాకార ఆర్థిక వివరాలు',
  'section.expenseAnalysisTitle': 'ఖర్చు విశ్లేషణ (10 విభాగాలు)',
  'chart.incomeDistribution': 'ఆదాయ పంపిణీ',
  'chart.expenseDistribution': 'ఖర్చు పంపిణీ',
  'chart.bankAccountBalances': 'బ్యాంక్ ఖాతా బ్యాలెన్సులు',
  'chart.cashVsBank': 'నగదు vs బ్యాంక్ బ్యాలెన్స్',
  'chart.savingsPercentage': 'పొదుపు శాతం',
  'chart.personalVsBusiness': 'వ్యక్తిగత vs వ్యాపార ఖర్చులు',
  'chart.businessWiseIncomeExpense': 'వ్యాపారం వారీగా ఆదాయం & ఖర్చు',
  'analysis.houseRent': 'ఇంటి అద్దె',
  'analysis.bescom': 'విద్యుత్ బిల్లు',
  'analysis.groceries': 'కిరాణా సామాగ్రి',
  'analysis.food': 'ఆహారం & భోజనం',
  'analysis.education': 'విద్య & ఫీజులు',
  'analysis.medical': 'వైద్య ఖర్చులు',
  'analysis.transport': 'ప్రయాణం & ఇంధనం',
  'analysis.salaries': 'జీతాలు',
  'analysis.business': 'వ్యాపార ఖర్చులు',
  'analysis.other': 'ఇతర ఖర్చులు',
  'empty.noFinancialActivity': 'ఇంకా ఎలాంటి ఆర్థిక లావాదేవీలు నమోదు కాలేదు.',
  'filter.today': 'ఈరోజు',
  'filter.yesterday': 'నిన్న',
  'filter.thisWeek': 'ఈ వారం',
  'filter.thisMonth': 'ఈ నెల',
  'filter.previousMonth': 'గత నెల',
  'filter.last3Months': 'గత 3 నెలలు',
  'filter.last6Months': 'గత 6 నెలలు',
  'filter.thisYear': 'ఈ సంవత్సరం',
  'filter.singleDate': 'ఒక తేదీ',
  'filter.customRange': 'కస్టమ్ తేదీ శ్రేణి',
  'reminder.frequencyQuestion': 'ఈ రిమైండర్ ఎంత తరచుగా రావాలని కోరుకుంటున్నారు?',
  'reminder.thisMonth': 'ఈ నెల మాత్రమే',
  'reminder.monthly': 'ప్రతి నెల',
  'reminder.annual': 'ప్రతి సంవత్సరం',
  'reminder.oneTime': 'ఒకసారి రిమైండర్',
  'demo.tryDemo': 'డెమో మోడ్ ప్రయత్నించండి',
  'demo.exitDemo': 'డెమో నుండి నిష్క్రమించండి',
  'demo.resetDemo': 'డెమో డేటా రీసెట్ చేయండి',
  'demo.banner': 'డెమో మోడ్ సక్రియంగా ఉంది — నమూనా డేటాతో సురక్షితంగా సాధన చేయండి.',
  'onboarding.title': 'కుటుంబ ఫైనాన్స్ మార్గదర్శి సెటప్',
  'onboarding.skip': 'ఐచ్ఛిక దశలను దాటవేయండి',
  'onboarding.finish': 'పూర్తి చేసి ప్రారంభించండి',
  'budget.title': 'నెలవారీ ఖర్చు బడ్జెట్',
  'card.title': 'క్రెడిట్ కార్డులు & బకాయిలు',
  'coach.title': 'స్మార్ట్ ఆర్థిక సూచనలు',
  'coach.truthfulSubtitle': 'మీ అసలు ఖాతా బ్యాలెన్స్‌లు మరియు బకాయిల ఆధారంగా లెక్కించబడింది',
  'dashboard.incomeVsExpense': 'ఆదాయం vs ఖర్చులు',
  'categories.title': 'ఖర్చు విభాగం',
  'categories.manage': 'నిర్వహించండి & బడ్జెట్‌లు',
  'categories.manageShort': 'నిర్వహించు',
  'categories.searchPlaceholder': 'విభాగాన్ని వెతకండి...',
  'categories.addNew': 'విభాగాన్ని జోడించు',
  'drive.statusFailed': 'బ్యాకప్ విఫలమైంది / మళ్లీ కనెక్ట్ చేయండి',
  'drive.statusDisconnected': 'సురక్షితంగా లేదు — Google Drive కనెక్ట్ కాలేదు',
  'drive.statusPending': 'మొదటి ధృవీకరించిన బ్యాకప్ పెండింగ్‌లో ఉంది',
  'drive.statusProtected': 'ధృవీకరించబడింది & సక్రియంగా ఉంది',
  'drive.connectedLabel': 'కనెక్ట్ చేయబడింది',
  'drive.disconnectedLabel': 'డిస్కనెక్ట్ అయింది — Google Drive కనెక్ట్ కాలేదు',
  'drive.connectPrompt': 'మీ కుటుంబ లెడ్జర్ బ్యాకప్‌లను మీ స్వంత Google Drive లో సురక్షితంగా నిల్వ చేయడానికి కనెక్ట్ చేయండి.',
  'drive.connecting': 'కనెక్ట్ అవుతోంది...',
  'drive.reconnect': 'Google Drive మళ్లీ కనెక్ట్ చేయండి',
  'drive.connect': 'Google Drive కనెక్ట్ చేయండి',
  'drive.disconnect': 'డిస్కనెక్ట్ చేయండి',
  'drive.backupStatusHeading': 'బ్యాకప్ స్థితి',
  'drive.lastSuccessHeading': 'చివరి విజయవంతమైన బ్యాకప్',
  'drive.neverBackedUp': 'ఎప్పుడూ లేదు',
  'drive.scheduleHeading': 'బ్యాకప్ షెడ్యూల్',
  'drive.scheduleConnected': 'సక్రియ సెషన్‌లో ఆటోమేటిక్ సింక్ + మాన్యువల్ బ్యాకప్',
  'drive.scheduleDisconnected': 'Google Drive కనెక్ట్ అయ్యే వరకు నిలిపివేయబడింది',
  'drive.failedTitle': 'Google Drive బ్యాకప్ విఫలమైంది లేదా సెషన్ ముగిసింది',
  'drive.failedDesc': 'మీ చివరి Google Drive బ్యాకప్ పూర్తి కాలేదు. ఇటీవలి ఎంట్రీలను రక్షించడానికి మళ్లీ కనెక్ట్ చేసి బ్యాకప్ చేయండి.',
  'drive.responsibilityTitle': 'బ్యాకప్ బాధ్యత & డేటా నష్ట హెచ్చరిక',
  'drive.responsibilityBody': 'మీ Drive బ్యాకప్‌లు మీ వ్యక్తిగత Google Drive ఖాతాలో మాత్రమే నిల్వ చేయబడతాయి. Drive డిస్కనెక్ట్ అయినా లేదా విఫలమైనా స్థానిక మార్పులను పునరుద్ధరించడం సాధ్యం కాదు.',
  'terms.title': 'సేవా నిబంధనలు & గోప్యతా విధానం',
  'terms.acceptBanner': 'మీ ఖాతాను కొనసాగించడానికి దయచేసి సేవా నిబంధనలు మరియు గోప్యతా విధానాన్ని సమీక్షించి అంగీకరించండి. మీ ప్రస్తుత డేటా సురక్షితంగా ఉంటుంది.',
  'terms.agreeCheckbox': 'నేను కుటుంబ ఫైనాన్స్ సేవా నిబంధనలు మరియు గోప్యతా విధానాన్ని (వెర్షన్ 2026-12) చదివి అంగీకరిస్తున్నాను.',
  'terms.declineBtn': 'తిరస్కరించి సైన్ అవుట్ చేయండి',
  'terms.savingBtn': 'సేవ్ అవుతోంది...',
  'terms.acceptBtn': 'అంగీకరించి కొనసాగించండి',
};

const TA_DICT: Record<TranslationKey, string> = {
  'nav.dashboard': 'முகப்பு',
  'nav.expenses': 'செலவுகள்',
  'nav.credits': 'குடும்ப வருமானம்',
  'nav.bankAccounts': 'வங்கி & ரொக்கம்',
  'nav.rentalHouses': 'வாடகை வீடுகள்',
  'nav.business': 'வணிக நிதி',
  'nav.savings': 'சேமிப்பு & தங்கம்',
  'nav.loans': 'கடன்கள்',
  'nav.chitti': 'சிட் ஃபண்ட் (Chitty)',
  'nav.moneyGiven': 'கொடுத்த & வாங்கிய பணம்',
  'nav.reminders': 'நினைவூட்டல்கள்',
  'nav.reports': 'அறிக்கைகள்',
  'nav.settings': 'அமைப்புகள்',
  'nav.more': 'மேலும்',
  'nav.calendar': 'நாட்காட்டி & அட்டவணை',
  'nav.budgets': 'மாதாந்திர பட்ஜெட்',
  'nav.creditCards': 'கிரெடிட் கார்டுகள்',
  'nav.csvImport': 'CSV அறிக்கை இறக்குமதி',
  'nav.aiCoach': 'ஸ்மார்ட் நிதி ஆலோசகர்',
  'nav.vehicleManager': 'வாகன மேலாண்மை',
  'kpi.vehicleManager': 'வாகன மேலாண்மை',
  'action.addTransaction': 'பரிவர்த்தனை சேர்',
  'action.transferMoney': 'பணம் மாற்று',
  'action.save': 'சேமி',
  'action.cancel': 'ரத்து',
  'action.close': 'மூடு',
  'action.viewAll': 'அனைத்தும் காண்க →',
  'action.exportCsv': 'CSV பதிவிறக்கம்',
  'action.exportExcel': 'Excel பதிவிறக்கம்',
  'action.printPdf': 'அச்சிடு / PDF',
  'action.undo': 'செயல்தவிர்',
  'action.calculator': 'கால்குலேட்டர்',
  'calc.title': 'விரைவு கால்குலேட்டர்',
  'calc.clear': 'அழி',
  'calc.del': 'நீக்கு',
  'calc.useAmount': 'தொகையை பயன்படுத்து',
  'calc.close': 'மூடு',
  'calc.openTooltip': 'உள்ளமைக்கப்பட்ட கால்குலேட்டரைத் திற',
  'kpi.totalIncome': 'மொத்த வருமானம்',
  'kpi.totalExpenses': 'மொத்த செலவு',
  'kpi.availableBalance': 'இருப்புத் தொகை',
  'kpi.monthlySavings': 'மாத சேமிப்பு',
  'kpi.pendingPayments': 'நிலுவை தொகை',
  'kpi.upcomingBills': 'வரவிருக்கும் பில்கள்',
  'kpi.totalBankBalance': 'மொத்த வங்கி இருப்பு',
  'kpi.cashInHand': 'கையில் உள்ள ரொக்கம்',
  'kpi.totalSavings': 'மொத்த சேமிப்பு',
  'kpi.outstandingLoans': 'நிலுவை கடன்கள்',
  'kpi.moneyGiven': 'மற்றவர்களுக்கு கொடுத்த பணம்',
  'kpi.moneyBorrowed': 'கடன் வாங்கிய பணம்',
  'section.latestTransactions': 'சமீபத்திய பரிவர்த்தனைகள்',
  'section.bankBalances': 'வங்கி & ரொக்க இருப்பு',
  'section.chartsTitle': 'நிதி விளக்கப்படம் & போக்குகள்',
  'section.donutChartsTitle': 'வட்ட நிதி விவரங்கள்',
  'section.expenseAnalysisTitle': 'செலவு பகுப்பாய்வு (10 வகைகள்)',
  'chart.incomeDistribution': 'வருமான பகிர்வு',
  'chart.expenseDistribution': 'செலவு பகிர்வு',
  'chart.bankAccountBalances': 'வங்கி கணக்கு இருப்பு',
  'chart.cashVsBank': 'ரொக்கம் vs வங்கி இருப்பு',
  'chart.savingsPercentage': 'சேமிப்பு சதவீதம்',
  'chart.personalVsBusiness': 'தனிப்பட்ட vs வணிக செலவுகள்',
  'chart.businessWiseIncomeExpense': 'வணிக வாரியான வருமானம் & செலவு',
  'analysis.houseRent': 'வீட்டு வாடகை',
  'analysis.bescom': 'மின்சாரக் கட்டணம்',
  'analysis.groceries': 'மளிகைப் பொருட்கள்',
  'analysis.food': 'உணவு',
  'analysis.education': 'கல்வி & கட்டணம்',
  'analysis.medical': 'மருத்துவ செலவு',
  'analysis.transport': 'போக்குவரத்து & எரிபொருள்',
  'analysis.salaries': 'சம்பளம்',
  'analysis.business': 'வணிக செலவுகள்',
  'analysis.other': 'மற்ற செலவுகள்',
  'empty.noFinancialActivity': 'இதுவரை நிதி பரிவர்த்தனை எதுவும் பதிவு செய்யப்படவில்லை.',
  'filter.today': 'இன்று',
  'filter.yesterday': 'நேற்று',
  'filter.thisWeek': 'இந்த வாரம்',
  'filter.thisMonth': 'இந்த மாதம்',
  'filter.previousMonth': 'கடந்த மாதம்',
  'filter.last3Months': 'கடந்த 3 மாதங்கள்',
  'filter.last6Months': 'கடந்த 6 மாதங்கள்',
  'filter.thisYear': 'இந்த ஆண்டு',
  'filter.singleDate': 'ஒரு தேதி',
  'filter.customRange': 'தேதி வரம்பு',
  'reminder.frequencyQuestion': 'இந்த நினைவூட்டலை எத்தனை முறை பெற விரும்புகிறீர்கள்?',
  'reminder.thisMonth': 'இந்த மாதம் மட்டும்',
  'reminder.monthly': 'மாதாந்திரம்',
  'reminder.annual': 'வருடாந்திரம்',
  'reminder.oneTime': 'ஒரு முறை மட்டும்',
  'demo.tryDemo': 'டெமோ பயன்முறையை முயற்சிக்கவும்',
  'demo.exitDemo': 'டெமோவிலிருந்து வெளியேறு',
  'demo.resetDemo': 'டெமோ தரவை மீட்டமை',
  'demo.banner': 'டெமோ பயன்முறை செயலில் உள்ளது — மாதிரி தரவுடன் பாதுகாப்பாகப் பயிற்சி செய்யுங்கள்.',
  'onboarding.title': 'குடும்ப நிதி வழிகாட்டி அமைப்பு',
  'onboarding.skip': 'விருப்ப படிகளைத் தவிர்க்கவும்',
  'onboarding.finish': 'முடித்துத் தொடங்கு',
  'budget.title': 'மாதாந்திர செலவு பட்ஜெட்',
  'card.title': 'கிரெடிட் கார்டுகள் & நிலுவை',
  'coach.title': 'ஸ்மார்ட் நிதி நுண்ணறிவுகள்',
  'coach.truthfulSubtitle': 'உங்கள் உண்மையான கணக்கு இருப்பு மற்றும் நிலுவைகளிலிருந்து கணக்கிடப்பட்டது',
  'dashboard.incomeVsExpense': 'வருமானம் vs செலவுகள்',
  'categories.title': 'செலவு வகை',
  'categories.manage': 'நிர்வகி & பட்ஜெட்',
  'categories.manageShort': 'நிர்வகி',
  'categories.searchPlaceholder': 'வகையைத் தேடு...',
  'categories.addNew': 'புதிய வகை சேர்',
  'drive.statusFailed': 'காப்புப்பிரதி தோல்வியடைந்தது / மீண்டும் இணைக்கவும்',
  'drive.statusDisconnected': 'பாதுகாக்கப்படவில்லை — Google Drive இணைக்கப்படவில்லை',
  'drive.statusPending': 'முதல் சரிபார்க்கப்பட்ட காப்புப்பிரதி நிலுவையில் உள்ளது',
  'drive.statusProtected': 'சரிபார்க்கப்பட்டது & செயலில் உள்ளது',
  'drive.connectedLabel': 'இணைக்கப்பட்டது',
  'drive.disconnectedLabel': 'துண்டிக்கப்பட்டது — Google Drive இணைக்கப்படவில்லை',
  'drive.connectPrompt': 'உங்கள் குடும்ப கணக்கு காப்புப்பிரதிகளை உங்கள் சொந்த Google Drive-இல் பாதுகாப்பாக சேமிக்க இணைக்கவும்.',
  'drive.connecting': 'இணைக்கிறது...',
  'drive.reconnect': 'Google Drive மீண்டும் இணைக்கவும்',
  'drive.connect': 'Google Drive இணைக்கவும்',
  'drive.disconnect': 'துண்டிக்கவும்',
  'drive.backupStatusHeading': 'காப்புப்பிரதி நிலை',
  'drive.lastSuccessHeading': 'கடைசி வெற்றிகரமான காப்புப்பிரதி',
  'drive.neverBackedUp': 'ஒருபோதும் இல்லை',
  'drive.scheduleHeading': 'காப்புப்பிரதி அட்டவணை',
  'drive.scheduleConnected': 'செயலில் உள்ள அமர்வில் தானியங்கி ஒத்திசைவு + கைமுறை காப்புப்பிரதி',
  'drive.scheduleDisconnected': 'Google Drive இணைக்கப்படும் வரை இடைநிறுத்தப்பட்டுள்ளது',
  'drive.failedTitle': 'Google Drive காப்புப்பிரதி தோல்வியடைந்தது அல்லது அமர்வு காலாவதியானது',
  'drive.failedDesc': 'உங்கள் கடைசி Google Drive காப்புப்பிரதி முடிவடையவில்லை. சமீபத்திய பதிவுகளைப் பாதுகாக்க மீண்டும் இணைத்து காப்புப்பிரதி எடுக்கவும்.',
  'drive.responsibilityTitle': 'வாடிக்கையாளர் காப்புப்பிரதி பொறுப்பு & தரவு இழப்பு அறிவிப்பு',
  'drive.responsibilityBody': 'உங்கள் Drive காப்புப்பிரதிகள் உங்கள் தனிப்பட்ட Google Drive கணக்கில் மட்டுமே சேமிக்கப்படுகின்றன. Drive துண்டிக்கப்பட்டாலோ தோல்வியடைந்தாலோ உள்ளூர் மாற்றங்களை மீட்டெடுக்க முடியாது.',
  'terms.title': 'சேவை விதிமுறைகள் & தனியுரிமைக் கொள்கை',
  'terms.acceptBanner': 'உங்கள் கணக்கைத் தொடர சேவை விதிமுறைகள் மற்றும் தனியுரிமைக் கொள்கையை மதிப்பாய்வு செய்து ஏற்கவும். உங்கள் பழைய பதிவுகள் பாதுகாப்பாக இருக்கும்.',
  'terms.agreeCheckbox': 'குடும்ப நிதி சேவை விதிமுறைகள் மற்றும் தனியுரிமைக் கொள்கையை (பதிப்பு 2026-12) படித்து ஏற்றுக்கொள்கிறேன்.',
  'terms.declineBtn': 'மறுத்து வெளியேறு',
  'terms.savingBtn': 'சேமிக்கிறது...',
  'terms.acceptBtn': 'ஏற்றுக்கொண்டு தொடரவும்',
};

export const TRANSLATIONS: Record<LanguageCode, Partial<Record<TranslationKey, string>>> = {
  en: EN_DICT,
  kn: KN_DICT,
  ta: TA_DICT,
  te: TE_DICT,
  ml: {
    'nav.dashboard': 'ഡാഷ്‌ബോർഡ്',
    'nav.expenses': 'ചെലവുകൾ',
    'nav.credits': 'കുടുംബ വരുമാനം',
    'nav.bankAccounts': 'ബാങ്ക് & പണം',
    'nav.rentalHouses': 'വാടക വീടുകൾ',
    'nav.business': 'ബിസിനസ് ഫിനാൻസ്',
    'nav.savings': 'സമ്പാദ്യം & സ്വർണ്ണം',
    'nav.loans': 'വായ്പകൾ',
    'nav.chitti': 'ചിട്ടി (Chitty)',
    'nav.moneyGiven': 'നൽകിയ & കടം വാങ്ങിയ പണം',
    'nav.reminders': 'ഓർമ്മപ്പെടുത്തലുകൾ',
    'nav.reports': 'റിപ്പോർട്ടുകൾ',
    'nav.settings': 'ക്രമീകരണങ്ങൾ',
    'action.addTransaction': 'ഇടപാട് ചേർക്കുക',
    'action.transferMoney': 'പണം കൈമാറുക',
    'action.save': 'സേവ് ചെയ്യുക',
    'action.cancel': 'റദ്ദാക്കുക',
    'kpi.totalIncome': 'ആകെ വരുമാനം',
    'kpi.totalExpenses': 'ആകെ ചെലവുകൾ',
    'kpi.availableBalance': 'ലഭ്യമായ ബാലൻസ്',
    'kpi.monthlySavings': 'മാസ സമ്പാദ്യം',
    'kpi.pendingPayments': 'കുടിശ്ശിക പേയ്‌മെന്റുകൾ',
    'kpi.upcomingBills': 'വരാനിരിക്കുന്ന ബില്ലുകൾ',
    'section.latestTransactions': 'ഏറ്റവും പുതിയ ഇടപാടുകൾ',
    'section.bankBalances': 'ബാങ്ക് & ക്യാഷ് ബാലൻസ്',
    'section.chartsTitle': 'സാമ്പത്തിക അവലോകനം',
    'empty.noFinancialActivity': 'ഇതുവരെ സാമ്പത്തിക ഇടപാടുകളൊന്നും രേഖപ്പെടുത്തിയിട്ടില്ല.',
    'filter.today': 'ഇന്ന്',
    'filter.yesterday': 'ഇന്നലെ',
    'filter.thisWeek': 'ഈ ആഴ്ച',
    'filter.thisMonth': 'ഈ മാസം',
    'filter.previousMonth': 'കഴിഞ്ഞ മാസം',
    'filter.last3Months': 'കഴിഞ്ഞ 3 മാസം',
    'filter.last6Months': 'കഴിഞ്ഞ 6 മാസം',
    'filter.thisYear': 'ഈ വർഷം',
    'reminder.frequencyQuestion': 'ഈ ഓർമ്മപ്പെടുത്തൽ എത്ര തവണ ലഭിക്കണം?',
    'reminder.thisMonth': 'ഈ മാസം മാത്രം',
    'reminder.monthly': 'എല്ലാ മാസവും',
    'reminder.annual': 'എല്ലാ വർഷവും',
    'reminder.oneTime': 'ഒറ്റത്തവണ ഓർമ്മപ്പെടുത്തൽ',
  },
  hi: {
    'nav.dashboard': 'डैशबोर्ड',
    'nav.expenses': 'खर्च',
    'nav.credits': 'पारिवारिक आय',
    'nav.bankAccounts': 'बैंक और नकद',
    'nav.rentalHouses': 'किराए के घर',
    'nav.business': 'व्यापार वित्त',
    'nav.savings': 'बचत और सोना',
    'nav.loans': 'ऋण',
    'nav.chitti': 'चिट्टी (Chitty)',
    'nav.moneyGiven': 'दिया और उधार पैसा',
    'nav.reminders': 'रिमाइंडर',
    'nav.reports': 'रिपोर्ट',
    'nav.settings': 'सेटिंग्स',
    'action.addTransaction': 'लेन-देन जोड़ें',
    'action.transferMoney': 'पैसे ट्रांसफर करें',
    'action.save': 'सहेजें',
    'action.cancel': 'रद्द करें',
    'action.exportCsv': 'CSV डाउनलोड',
    'action.exportExcel': 'Excel डाउनलोड',
    'action.printPdf': 'प्रिंट / PDF',
    'kpi.totalIncome': 'कुल आय',
    'kpi.totalExpenses': 'कुल खर्च',
    'kpi.availableBalance': 'उपलब्ध बैलेंस',
    'kpi.monthlySavings': 'मासिक बचत',
    'kpi.pendingPayments': 'बकाया भुगतान',
    'kpi.upcomingBills': 'आगामी बिल',
    'section.latestTransactions': 'नवीनतम लेन-देन',
    'section.bankBalances': 'बैंक और नकद बैलेंस',
    'section.chartsTitle': 'वित्तीय विश्लेषण',
    'empty.noFinancialActivity': 'अभी तक कोई वित्तीय गतिविधि दर्ज नहीं की गई है।',
    'filter.today': 'आज',
    'filter.yesterday': 'कल',
    'filter.thisWeek': 'इस सप्ताह',
    'filter.thisMonth': 'इस महीने',
    'filter.previousMonth': 'पिछला महीना',
    'filter.last3Months': 'पिछले 3 महीने',
    'filter.last6Months': 'पिछले 6 महीने',
    'filter.thisYear': 'इस वर्ष',
    'filter.singleDate': 'एक तिथि',
    'filter.customRange': 'कस्टम रेंज',
    'reminder.frequencyQuestion': 'आप यह रिमाइंडर कितनी बार प्राप्त करना चाहते हैं?',
    'reminder.thisMonth': 'केवल इस महीने',
    'reminder.monthly': 'हर महीने',
    'reminder.annual': 'हर साल',
    'reminder.oneTime': 'एक बार का रिमाइंडर',
  },
};

export function translate(
  language: LanguageCode | undefined,
  key: TranslationKey,
  fallback?: string
): string {
  const code: LanguageCode = language && TRANSLATIONS[language] ? language : 'en';
  return TRANSLATIONS[code]?.[key] || EN_DICT[key] || fallback || key;
}

export function translateText(
  language: LanguageCode | undefined,
  key: string,
  fallback: string
): string {
  const code: LanguageCode = language && TRANSLATIONS[language] ? language : 'en';
  return (TRANSLATIONS[code] as Record<string, string | undefined>)?.[key] || (EN_DICT as Record<string, string | undefined>)[key] || fallback;
}
