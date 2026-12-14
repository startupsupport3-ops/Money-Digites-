export type PaymentStatus = 'paid' | 'received' | 'pending' | 'overdue' | 'partial';
export type MoneyGivenStatus = 'pending' | 'partial' | 'returned';

export interface DocumentPhoto {
  id: string;
  type: 'house' | 'rent_receipt' | 'bescom_bill' | 'expense_receipt' | 'general';
  name: string;
  url: string; // URL path or base64 data URL
  uploadedAt: string;
  updatedAt?: string;
}

export interface RentalMonthlySnapshot {
  monthKey: string; // YYYY-MM
  monthlyRent: number;
  rentReceivedAmount: number;
  rentStatus: PaymentStatus;
  rentPaymentDate?: string;
  bescomAmount: number;
  bescomStatus: 'paid' | 'unpaid';
  bescomPaymentDate?: string;
  bescomBankAccountId?: string;
  otherCharges: number;
  otherChargesNotes?: string;
  updatedAt?: string;
}

export interface RentalHouse {
  id: string;
  name: string;
  address: string;
  tenantName: string;
  tenantContact: string;
  monthlyRent: number;
  rentDueDate: number; // Day of month (1-31)
  rentStatus: PaymentStatus;
  rentPaymentDate?: string;
  bescomAccountNumber: string;
  bescomAmount: number;
  bescomDueDate: string;
  bescomStatus: 'paid' | 'unpaid';
  bescomPaymentDate?: string;
  otherCharges?: number;
  otherChargesNotes?: string;
  monthlyRecords?: Record<string, RentalMonthlySnapshot>;
  notes: string;
  photos: DocumentPhoto[];
  paymentHistory: {
    id: string;
    date: string;
    monthKey?: string;
    amount: number;
    type: 'rent' | 'bescom' | 'other';
    bankAccountId?: string;
    notes?: string;
  }[];
  updatedAt?: string;
}

export interface BankReconciliationEntry {
  id: string;
  date: string; // YYYY-MM-DD
  openingBalance: number;
  totalCredits: number;
  totalDebits: number;
  calculatedBalance: number;
  actualBalance: number;
  difference: number;
  matched: boolean;
  notes?: string;
  reconciledAt: string;
}

export type LanguageCode = 'en' | 'kn' | 'ta' | 'te' | 'ml' | 'hi';

export type VisibilityScope = 'family' | 'personal';

export type WorkspaceMode = 'personal' | 'family';

export type AppSectionId =
  | 'dashboard'
  | 'expenses'
  | 'income'
  | 'business'
  | 'vehicles'
  | 'chitti'
  | 'bankAccounts'
  | 'cashManagement'
  | 'loans'
  | 'moneyGiven'
  | 'savings'
  | 'rentalHouses'
  | 'calendar'
  | 'reports'
  | 'history'
  | 'settings';

export type PermissionAction =
  | 'view'
  | 'add'
  | 'edit'
  | 'delete'
  | 'manageSettings'
  | 'manageAccess';

export type SectionPermissionSet = Record<PermissionAction, boolean>;
export type SectionPermissionsMatrix = Record<AppSectionId, SectionPermissionSet>;

export type FamilyWorkspaceRole = 'Owner' | 'Family Admin' | 'Family Member' | 'View Only';

export interface FamilyWorkspaceMember {
  uid: string;
  userId?: string;
  email: string;
  displayName: string;
  role: FamilyWorkspaceRole;
  active: boolean;
  permissions: SectionPermissionsMatrix;
  invitedByUid?: string;
  joinedAt: string;
  updatedAt?: string;
}

export interface FamilyWorkspaceInvite {
  id: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail?: string;
  invitedEmail: string;
  invitedEmailLower: string;
  invitedName?: string;
  role: Exclude<FamilyWorkspaceRole, 'Owner'>;
  permissions: SectionPermissionsMatrix;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
  acceptedByUid?: string;
  acceptedAt?: string;
  revokedAt?: string;
  updatedAt?: string;
}

export interface UserWorkspaceLink {
  uid: string;
  activeWorkspaceOwnerUid: string;
  workspaceName?: string;
  role: FamilyWorkspaceRole;
  updatedAt?: string;
}

export type RentLeaseDirection =
  | 'rent_paid'
  | 'rent_received'
  | 'lease_paid'
  | 'lease_received';

export interface RentLeaseEntry {
  id: string;
  entryType: RentLeaseDirection;
  propertyName: string;
  partyName?: string;
  amount: number;
  date: string; // YYYY-MM-DD (IST)
  monthKey?: string; // YYYY-MM
  description?: string;
  paymentMethod: string;
  bankAccountId: string;
  status?: 'paid' | 'received' | 'pending';
  enteredBy?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface FamilyMemberPermissions {
  canViewAllFamilyRecords: boolean;
  canAddRecords: boolean;
  canEditRecords: boolean;
  canDeleteRecords: boolean;
  canViewReports: boolean;
  canManageBankAccounts: boolean;
  canManageBusiness: boolean;
  canManageSettings: boolean;
  canExportBackup: boolean;
}

export interface FamilyMemberProfile {
  id: string;
  name: string;
  email?: string;
  role?: string;
  isPrimaryOwner?: boolean;
  permissions?: Partial<FamilyMemberPermissions>;
  sectionPermissions?: Partial<SectionPermissionsMatrix>;
}

export interface BankAccount {
  id: string;
  name: string;
  accountType?: 'bank' | 'cash';
  accountSubtype?: 'Savings' | 'Current' | 'Joint' | 'Cash' | 'UPI';
  nickname?: string;
  accountHolder?: string;
  accountStatus?: 'Active' | 'Inactive';
  accountNumberMask: string;
  openingBalance?: number;
  openingBalanceDate?: string;
  currentBalance: number;
  allowOverdraft?: boolean;
  lastReconciledAt?: string;
  lastReconciledBalance?: number;
  reconciliationHistory?: BankReconciliationEntry[];
  notes?: string;
  updatedAt: string;
}

export interface BankTransferRecord {
  id: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  paymentMethod?: string;
  notes?: string;
  enteredBy?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface IncomeRecord {
  id: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  amount: number;
  source: string; // "Salary", "Daily wages", "Business income", "Rental income", etc.
  category: string;
  bankAccountId: string;
  paymentMethod?: string;
  description: string;
  receivedBy?: string;
  isRecurring?: boolean;
  incomeStatus?: 'received' | 'expected';
  notes?: string;
  receiptUrl?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface ExpenseRecord {
  id: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  categoryId: string;
  categoryName: string;
  subcategory?: string;
  amount: number;
  bankAccountId: string;
  paymentMethod?: string; // Cash, UPI, Debit Card, Credit Card, Net Banking, Bank Transfer
  expenseScope?: 'daily' | 'monthly';
  payee: string; // Shop or person name
  description: string;
  enteredBy?: string;
  paymentStatus: PaymentStatus;
  dueDate?: string;
  isRecurring: boolean;
  isFixed: boolean; // Fixed vs Variable
  receiptUrl?: string;
  notes?: string;
  vehicleId?: string;
  vehicleSourceType?: 'fuel' | 'maintenance' | 'document';
  vehicleSourceId?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface RecurringReminder {
  id: string;
  title: string;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  frequency: 'this_month' | 'monthly' | 'quarterly' | 'annual' | 'one-time';
  reminderDaysBefore: number; // e.g. 1
  reminderTime: string; // HH:mm
  reminderMessage: string;
  status: PaymentStatus;
  paused?: boolean;
  category: string;
  relatedType?: 'house_rent' | 'house_bescom' | 'household_expense' | 'money_given' | 'custom';
  relatedId?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface BusinessCustomField {
  id: string;
  label: string;
  type: 'income' | 'deduction';
  amount: number;
}

export type BusinessIndustryType =
  | 'restaurant_cloud_kitchen'
  | 'grocery_kirana'
  | 'bakery_cafe'
  | 'clothing_retail'
  | 'medical_pharmacy'
  | 'hardware_electrical'
  | 'mobile_electronics'
  | 'salon_beauty'
  | 'tailoring_boutique'
  | 'freelance_consulting'
  | 'tuition_coaching'
  | 'transport_cab'
  | 'dairy_farm'
  | 'real_estate_rental'
  | 'construction_contract'
  | 'repair_service'
  | 'ecommerce_online'
  | 'event_catering'
  | 'wholesale_trading'
  | 'custom';

export interface BusinessProfile {
  id: string;
  name: string;
  industryType: BusinessIndustryType;
  usesOnlineDeliveryPlatforms?: boolean;
  defaultBankAccountId?: string;
  customCategories?: string[];
  notes?: string;
  active?: boolean;
  updatedAt?: string;
}

export interface BusinessParty {
  id: string;
  businessId?: string;
  businessName?: string;
  partyType: 'customer' | 'supplier';
  name: string;
  phone?: string;
  openingBalance?: number;
  balanceAmount: number; // positive = receivable (customer owes us) or payable (we owe supplier)
  advanceBalance?: number;
  dueDate?: string;
  notes?: string;
  history?: {
    id: string;
    date: string;
    type: 'credit_sale' | 'payment_received' | 'credit_purchase' | 'payment_made' | 'advance_received' | 'advance_paid';
    amount: number;
    bankAccountId?: string;
    notes?: string;
  }[];
  updatedAt?: string;
}

export interface BusinessInventoryItem {
  id: string;
  businessId?: string;
  businessName?: string;
  itemName: string;
  unit: string;
  quantityOnHand: number;
  reorderLevel: number;
  unitCost: number;
  sellingPrice: number;
  notes?: string;
  updatedAt?: string;
}

export interface BusinessRecord {
  id: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  businessId?: string;
  businessName?: string;
  entryType?: 'settlement' | 'income' | 'expense';
  transferDirection?: 'none' | 'owner_contribution' | 'owner_withdrawal';
  sourceName: string;
  category?: string;
  partyId?: string;
  partyName?: string;
  quantity?: number;
  unitPrice?: number;
  grossSales: number;
  otherIncome?: number;
  platformCommission: number;
  advertisingExpenses?: number;
  groceryDeductions?: number;
  otherExpenses: number;
  customFields?: BusinessCustomField[];
  netSettlement: number; // Gross + otherIncome - deductions
  actualBankReceived: number;
  pendingPayout: number;
  paymentStatus?: 'paid' | 'pending';
  paymentMethod?: string;
  settlementDate: string;
  bankAccountId: string;
  notes?: string;
  receiptUrl?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface SavingsDeposit {
  id: string;
  date: string;
  amount: number;
  entryType?: 'deposit' | 'withdrawal';
  bankAccountId?: string;
  deductFromAccount?: boolean;
  notes?: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  investmentType?: string;
  goalCategory?: 'savings' | 'debt_repayment';
  linkedLoanId?: string;
  goldGrams?: number;
  targetAmount: number;
  currentAmount: number;
  startDate: string;
  targetDate: string;
  notes?: string;
  bankAccountId?: string;
  depositHistory?: SavingsDeposit[];
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface LoanRecord {
  id: string;
  name: string;
  lender: string;
  originalAmount: number;
  interestRate: number;
  emiAmount: number;
  paymentDueDate: number; // Day of month
  startDate?: string;
  amountPaid: number;
  remainingBalance: number;
  notes?: string;
  bankAccountId?: string;
  paymentHistory: {
    id: string;
    date: string;
    amount: number;
    bankAccountId?: string;
    notes?: string;
  }[];
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export type ChittiBiddingType = 'single' | 'double';
export type ChittiSetupType = 'new' | 'running';
export type ChittiHistoryOrigin = 'historical' | 'current';
export type ChittiPaymentStatus = 'paid' | 'pending';

export interface ChittiPaymentEntry {
  id: string;
  date: string; // YYYY-MM-DD (IST)
  amountPaid: number;
  biddingType: ChittiBiddingType;
  monthsCredited: 1 | 2;
  paymentMethod: string;
  bankAccountId: string;
  historyOrigin?: ChittiHistoryOrigin; // 'historical' (never touches Bank/Cash) | 'current' (deducts Bank/Cash when paid)
  paymentStatus?: ChittiPaymentStatus; // 'paid' | 'pending'
  monthNumber?: number; // 1-indexed Chitty month slot
  monthLabel?: string; // Human label e.g. 'Month 1 · Jun 2026'
  notes?: string;
  updatedAt?: string;
}

export interface ChittiRecord {
  id: string;
  name: string;
  setupType?: ChittiSetupType;
  totalPotAmount: number;
  monthlyInstallment: number;
  totalMonths: number;
  startDate: string; // YYYY-MM-DD (IST)
  prizeTaken: boolean;
  prizeReceivedDate?: string;
  actualCashReceived?: number;
  prizeBankAccountId?: string;
  currentBiddingType: ChittiBiddingType;
  status: 'active' | 'completed';
  paymentHistory: ChittiPaymentEntry[];
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface MoneyGivenRecord {
  id: string;
  direction?: 'given' | 'borrowed';
  personName: string;
  contact?: string;
  amountGiven: number;
  dateGiven: string;
  expectedReturnDate: string;
  amountReturned: number;
  remainingAmount: number;
  status: MoneyGivenStatus;
  linkedAccountId?: string;
  affectAccountOnCreate?: boolean;
  splitDetails?: {
    totalExpenseAmount?: number;
    participantCount?: number;
    notes?: string;
  };
  notes?: string;
  returnHistory: {
    id: string;
    date: string;
    amount: number;
    bankAccountId?: string;
    notes?: string;
  }[];
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface CreditCardRecord {
  id: string;
  cardName: string;
  issuerBank: string;
  last4: string; // STRICTLY 4 digits only — never full card numbers, CVV, or PIN
  creditLimit: number;
  currentOutstanding: number;
  billingCycleDay: number;
  paymentDueDay: number;
  rewardPoints?: number;
  defaultBankAccountId?: string;
  status: 'active' | 'inactive';
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface CreditCardTransaction {
  id: string;
  cardId: string;
  date: string;
  amount: number;
  categoryId?: string;
  categoryName: string;
  merchant: string;
  description?: string;
  isEmi?: boolean;
  emiMonths?: number;
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface CreditCardPayment {
  id: string;
  cardId: string;
  date: string;
  amount: number;
  bankAccountId: string;
  paymentMethod?: string;
  notes?: string;
  updatedAt?: string;
}

export interface BudgetRule {
  id: string;
  monthKey: string; // 'YYYY-MM' or 'recurring'
  categoryId: string;
  categoryName: string;
  limitAmount: number;
  alertThresholdPercent?: number; // default 80
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export type BackgroundSceneId =
  | 'pearl_aurora'
  | 'emerald_silk'
  | 'midnight_gold'
  | 'sapphire_mist';

export type DashboardCardStyle =
  | 'aurora_glass'
  | 'minimal_emerald'
  | 'royal_gold';

export type ClockStyle =
  | 'emerald_inr'
  | 'glass_pill'
  | 'compact_minimal';

export interface OnboardingState {
  completed: boolean;
  skipped?: boolean;
  userType?: 'individual' | 'family' | 'business' | 'family_and_business';
  completedAt?: string;
  completedSteps?: number[];
  termsAcceptedAt?: string;
  termsVersion?: string;
  privacyPolicyVersion?: string;
  termsStatus?: 'accepted' | 'declined' | 'pending';
  termsUserId?: string;
  separateBusinessFromFamily?: boolean;
  themePreference?: 'light' | 'dark';
  backgroundScene?: BackgroundSceneId;
}

export interface AiCoachFeedbackItem {
  insightId: string;
  status: 'helpful' | 'dismissed';
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  iconName: string;
  isHouseholdExpense: boolean;
  isEnabled: boolean;
  parentCategoryId?: string;
  archived?: boolean;
  monthlyBudget?: number;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  action: 'create' | 'update' | 'delete' | 'settings' | 'auth' | 'backup';
  entity: string;
  details: string;
  user: string;
}

export interface ModuleVisibility {
  credits: boolean;
  business: boolean;
  savings: boolean;
  loans: boolean;
  moneyGiven: boolean;
  rentalHouses: boolean;
  bankAccounts: boolean;
  reports: boolean;
  creditCards?: boolean;
  budgets?: boolean;
  calendar?: boolean;
  aiCoach?: boolean;
  vehicles?: boolean;
  chitti?: boolean;
}

export type DashboardHomeSectionId =
  | 'availableBalance'
  | 'bankBalances'
  | 'cashBalance'
  | 'familyIncome'
  | 'totalExpenses'
  | 'monthlyExpenseLimit'
  | 'chittiSummary'
  | 'rentalHouses'
  | 'moneyGivenSummary'
  | 'moneyTakenSummary'
  | 'loansSummary'
  | 'vehicleManager'
  | 'goldSummary'
  | 'businessFinance'
  | 'savingsSummary'
  | 'monthlyGraph'
  | 'pendingPayments'
  | 'upcomingBills'
  | 'recentTransactions';

export interface UserHomeCustomization {
  cards?: Partial<Record<DashboardHomeSectionId, boolean>>;
  sectionOrder?: DashboardHomeSectionId[];
  priorityCards?: DashboardHomeSectionId[];
  simplifiedHomeVersion?: number;
  cardStyle?: DashboardCardStyle;
  clockStyle?: ClockStyle;
  showSmartInsights?: boolean;
}

export interface DashboardCardsVisibility {
  availableBalance?: boolean;
  totalExpenses: boolean;
  familyIncome?: boolean;
  bankBalances?: boolean;
  cashBalance?: boolean;
  monthlyExpenseLimit?: boolean;
  moneyGivenSummary?: boolean;
  moneyTakenSummary?: boolean;
  businessFinance?: boolean;
  homeElectricity: boolean;
  rentalHouses: boolean;
  rentalBescom?: boolean;
  tuitionFees: boolean;
  schoolFees: boolean;
  mealFees?: boolean;
  milk: boolean;
  groceries: boolean;
  bakery: boolean;
  otherExpenses: boolean;
  loansSummary?: boolean;
  savingsSummary?: boolean;
  goldSummary?: boolean;
  remindersSummary?: boolean;
  reportsSummary?: boolean;
  vehicleManager?: boolean;
  chittiSummary?: boolean;
  monthlyGraph?: boolean;
  pendingPayments?: boolean;
  upcomingBills?: boolean;
  recentTransactions?: boolean;
  sectionOrder?: DashboardHomeSectionId[];
  priorityCards?: DashboardHomeSectionId[];
  simplifiedHomeVersion?: number;
  cardStyle?: DashboardCardStyle;
  clockStyle?: ClockStyle;
  showSmartInsights?: boolean;
  perUserCustomizations?: Record<string, UserHomeCustomization>;
}

export interface UploadedNotificationSound {
  id: string;
  name: string;
  url: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface NotificationSoundSettings {
  activeSoundId: string; // 'default_chime' or uploaded sound id
  activeSoundUrl: string | null; // null uses built-in two-note chime
  activeSoundName: string;
  uploadedSounds: UploadedNotificationSound[];
  updatedAt?: string;
}

export interface BrandingSettings {
  appName: string;
  shortName: string;
  headerText: string;
  dashboardTitle: string;
  loginTitle: string;
  loginSubtitle: string;
  footerText: string;
  logoUrl: string | null;
  updatedAt?: string;
}

export interface AdminSettings {
  appTitle: string;
  branding?: BrandingSettings;
  notificationSound?: NotificationSoundSettings;
  modules: ModuleVisibility;
  dashboardCards: DashboardCardsVisibility;
  moduleOrder: string[];
  businessCategories?: string[];
  businessNames?: string[];
  deletedCategoryIds?: string[];
  workspaceMode?: WorkspaceMode;
  themeAccent?: 'emerald' | 'teal' | 'gold' | 'sapphire';
  language?: LanguageCode;
  familyMembers?: FamilyMemberProfile[];
  activeMemberName?: string;
  autoLockMinutes: number; // 0 = disabled, 5, 15, 30
  securityQuestion: string;
  securityAnswerHash?: string;
  passwordHash?: string;
  salt?: string;
  currency: string;
  onboarding?: OnboardingState;
  aiCoachFeedback?: AiCoachFeedbackItem[];
  vehicleSettings?: VehicleSettings;
  updatedAt?: string;
}

export interface SyncConflictRecord {
  id: string;
  entityType: string;
  recordId: string;
  mutationId: string;
  mutationType: SyncMutationType;
  clientTimestamp: string;
  serverTimestamp: string;
  localPayload: any;
  serverRecord: any;
  detectedAt: string;
  resolved?: boolean;
  resolution?: 'keep_server' | 'apply_local';
}

export interface FamilyFinanceDB {
  version: number;
  syncRevision?: number;
  lastUpdatedAt?: string;
  appliedMutationIds?: string[];
  syncConflicts?: SyncConflictRecord[];
  settings: AdminSettings;
  bankAccounts: BankAccount[];
  bankTransfers?: BankTransferRecord[];
  rentalHouses: RentalHouse[];
  rentLeaseEntries?: RentLeaseEntry[];
  incomes: IncomeRecord[];
  expenses: ExpenseRecord[];
  recurringReminders: RecurringReminder[];
  businessRecords: BusinessRecord[];
  businessProfiles?: BusinessProfile[];
  businessParties?: BusinessParty[];
  businessInventory?: BusinessInventoryItem[];
  savingsGoals: SavingsGoal[];
  loans: LoanRecord[];
  moneyGiven: MoneyGivenRecord[];
  creditCards?: CreditCardRecord[];
  creditCardTransactions?: CreditCardTransaction[];
  creditCardPayments?: CreditCardPayment[];
  budgets?: BudgetRule[];
  vehicles?: VehicleProfile[];
  vehicleTrips?: VehicleTripRecord[];
  vehicleFuelLogs?: VehicleFuelLog[];
  vehicleMaintenanceLogs?: VehicleMaintenanceLog[];
  vehicleServiceSchedules?: VehicleServiceSchedule[];
  vehicleDocuments?: VehicleDocumentRecord[];
  chittis?: ChittiRecord[];
  categories: Category[];
  auditLogs: AuditLog[];
}

export type SyncStatusState =
  | 'ONLINE_SYNCED'
  | 'OFFLINE_LOCAL'
  | 'SYNCING'
  | 'SYNC_FAILED';

export interface HouseRentMonthRecord {
  monthKey: string; // YYYY-MM
  amount: number;
  dueDate: string; // YYYY-MM-DD
  dueDay: number;
  status: 'paid' | 'pending';
  paused?: boolean;
  frequency?: 'this_month' | 'monthly' | 'quarterly' | 'annual' | 'one-time';
  hasMonthRecord?: boolean;
  paymentDate?: string;
  paymentMethod?: string;
  bankAccountId?: string;
  notes?: string;
  expenseId?: string;
  updatedAt?: string;
}

export interface BescomMonthRecord {
  monthKey: string; // YYYY-MM
  consumerNumber: string;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  dueDay: number;
  status: 'paid' | 'pending';
  paused?: boolean;
  hasMonthRecord?: boolean;
  paymentDate?: string;
  paymentMethod?: string;
  bankAccountId?: string;
  notes?: string;
  expenseId?: string;
  updatedAt?: string;
}

export interface HouseholdNotificationSettings {
  enabled: boolean;
  houseRentEnabled: boolean;
  bescomEnabled: boolean;
  soundEnabled: boolean;
  daysBefore: number;
}

export type SyncMutationType =
  | 'upsert_house'
  | 'delete_house'
  | 'pay_rent'
  | 'pay_house_bescom'
  | 'upsert_rent_lease_entry'
  | 'delete_rent_lease_entry'
  | 'upsert_bank_account'
  | 'save_reconciliation'
  | 'delete_bank_account'
  | 'upsert_bank_transfer'
  | 'delete_bank_transfer'
  | 'upsert_income'
  | 'delete_income'
  | 'upsert_expense'
  | 'delete_expense'
  | 'upsert_house_rent_month'
  | 'upsert_bescom_month'
  | 'update_notification_settings'
  | 'upsert_business'
  | 'delete_business'
  | 'upsert_business_category'
  | 'rename_business_category'
  | 'delete_business_category'
  | 'upsert_business_profile'
  | 'delete_business_profile'
  | 'upsert_business_party'
  | 'delete_business_party'
  | 'settle_business_party'
  | 'upsert_business_inventory'
  | 'delete_business_inventory'
  | 'upsert_savings'
  | 'deposit_savings'
  | 'delete_savings'
  | 'upsert_loan'
  | 'pay_loan_emi'
  | 'delete_loan'
  | 'upsert_money_given'
  | 'return_money_given'
  | 'delete_money_given'
  | 'upsert_credit_card'
  | 'delete_credit_card'
  | 'upsert_credit_card_tx'
  | 'delete_credit_card_tx'
  | 'pay_credit_card_bill'
  | 'upsert_budget'
  | 'delete_budget'
  | 'upsert_category'
  | 'delete_category'
  | 'upsert_reminder'
  | 'delete_reminder'
  | 'update_settings'
  | 'update_branding'
  | 'reset_branding'
  | 'upsert_vehicle'
  | 'delete_vehicle'
  | 'adjust_vehicle_odometer'
  | 'upsert_vehicle_trip'
  | 'delete_vehicle_trip'
  | 'upsert_vehicle_fuel'
  | 'delete_vehicle_fuel'
  | 'upsert_vehicle_maintenance'
  | 'make_vehicle_service'
  | 'delete_vehicle_maintenance'
  | 'upsert_vehicle_schedule'
  | 'delete_vehicle_schedule'
  | 'upsert_vehicle_document'
  | 'delete_vehicle_document'
  | 'update_vehicle_settings'
  | 'upsert_chitti'
  | 'delete_chitti'
  | 'upsert_chitti_payment'
  | 'delete_chitti_payment';

export interface SyncMutation {
  mutationId: string;
  type: SyncMutationType;
  payload: any;
  clientTimestamp: string; // Asia/Kolkata ISO or UTC ISO
  retryCount: number;
  lastError?: string;
  requiresAdmin?: boolean;
}

export interface OfflineMediaItem {
  id: string; // e.g. 'media-17314...'
  documentType: string;
  filename: string;
  mimeType: string;
  dataUrl: string;
  uploadedUrl?: string;
  status: 'pending' | 'uploaded';
  createdAt: string;
}

export interface SyncErrorEntry {
  id: string;
  timestamp: string;
  message: string;
  mutationCount?: number;
}

export interface SyncProgressState {
  active: boolean;
  total: number;
  completed: number;
  label?: string;
}

export type BackupSlotName = 'morning' | 'evening';

export type BackupSlotLifecycleStatus =
  | 'Pending'
  | 'Running'
  | 'Successful'
  | 'Failed'
  | 'Retry Required';

export type DriveConnectionState = 'connected' | 'reconnect_required' | 'not_connected';

export interface BackupSlotSummary {
  slot: BackupSlotName;
  label: string;
  scheduledTimeIST: string;
  status: BackupSlotLifecycleStatus;
  lastAttemptAtIST: string | null;
  lastSuccessAtIST: string | null;
  fileName: string | null;
  sizeBytes: number | null;
  checksumSha256: string | null;
  verified: boolean;
  destination: 'google_drive' | 'local' | null;
  driveFileId?: string | null;
  error: string | null;
  retryCount: number;
  nextRetryAtIST: string | null;
}

export interface BackupUploadProgress {
  active: boolean;
  stage: 'idle' | 'encrypting' | 'verifying' | 'uploading' | 'retrying' | 'pruning';
  fileName?: string | null;
  percent?: number;
  message?: string | null;
}

export interface BackupHistoryEntry {
  id: string;
  fileName: string;
  createdAtIST: string;
  sizeBytes: number;
  sha256: string;
  encrypted: boolean;
  verified: boolean;
  source: 'manual' | 'scheduled' | 'pre_restore';
  slot?: BackupSlotName | 'manual' | 'pre_restore';
  slotKey?: string;
  destination: 'google_drive' | 'firebase_cloud' | 'local';
  driveFileId?: string;
  status: 'success' | 'failed';
  error?: string;
}

export interface BackupAlert {
  id: string;
  timestamp: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface ServerOAuthReadiness {
  appUrlConfigured: boolean;
  clientIdConfigured: boolean;
  clientSecretConfigured: boolean;
  redirectUriOverrideConfigured: boolean;
  resolvedRedirectUri: string;
  missingVariables: string[];
  readyForUnattendedOAuth: boolean;
}

export interface BackupMasterKeyStatus {
  mode: 'env' | 'disk_file' | 'invalid_env' | 'uninitialized';
  persistentEnvConfigured: boolean;
  diskKeyPresent: boolean;
  dataDirConfigured: boolean;
  severity: 'ok' | 'warning' | 'error';
  warning: string | null;
}

export interface BackupStatusSummary {
  driveConnectedAccount: string | null;
  driveDisplayName: string | null;
  driveConnectedAt: string | null;
  driveFolderId: string | null;
  driveFolderName: string;
  driveConnectionState?: DriveConnectionState;
  driveTokenAuthMode?: 'server_offline_oauth' | 'browser_session' | 'none';
  serverOAuthConfigured?: boolean;
  serverOAuthReadiness?: ServerOAuthReadiness;
  backupMasterKeyStatus?: BackupMasterKeyStatus;
  oauthCallbackUrl?: string | null;
  driveReconnectReason?: string | null;
  lastManualBackupAt: string | null;
  lastAutoBackupAt: string | null;
  lastDriveBackupAt?: string | null;
  lastSuccessfulBackupAt?: string | null;
  lastBackupStatus: 'success' | 'failed' | 'never';
  lastBackupFileName: string | null;
  lastBackupFileSize: number | null;
  lastBackupVerified: boolean;
  lastBackupDestination: 'google_drive' | 'firebase_cloud' | 'local' | null;
  lastBackupError: string | null;
  nextScheduledBackupIST: string;
  nextScheduledSlotLabel?: string;
  autoScheduleEnabled?: boolean;
  retentionDays: number;
  morningBackup?: BackupSlotSummary;
  eveningBackup?: BackupSlotSummary;
  pendingUploadCount?: number;
  uploadInProgress?: boolean;
  uploadProgress?: BackupUploadProgress;
  history: BackupHistoryEntry[];
  alerts: BackupAlert[];
}

export interface DriveBackupFileItem {
  id: string;
  name: string;
  sizeBytes: number;
  createdTime: string;
  modifiedTime?: string;
  appProperties?: Record<string, string>;
}

export interface RestoreVerificationReport {
  valid: boolean;
  format: 'encrypted_zip' | 'plain_zip' | 'json';
  fileName: string;
  createdAtIST?: string;
  encrypted: boolean;
  checksumVerified: boolean;
  fileCount: number;
  uploadFileCount: number;
  hasAdminCredentials: boolean;
  hasRecoveryQuestion: boolean;
  hasBrandingSettings?: boolean;
  hasModuleSettings?: boolean;
  manifestVersion?: string;
  backupUserId?: string;
  backupUserEmail?: string;
  attachmentNames?: string[];
  integrityFailureReason?:
    | 'chunk_missing'
    | 'checksum_mismatch'
    | 'corrupted'
    | 'unauthorized_uid'
    | 'invalid_key'
    | 'invalid_schema';
  missingChunkIndices?: number[];
  recordCounts: {
    bankAccounts: number;
    rentalHouses: number;
    incomes: number;
    expenses: number;
    businessRecords: number;
    savingsGoals: number;
    loans: number;
    moneyGiven: number;
    recurringReminders: number;
    categories: number;
    vehicles?: number;
    chittis?: number;
    creditCards?: number;
    budgets?: number;
    rentLeaseEntries?: number;
    bankTransfers?: number;
    businessProfiles?: number;
    businessParties?: number;
    businessInventory?: number;
  };
  warnings: string[];
  errors: string[];
}

export type BackupRecoveryAuditEventType =
  | 'backup_created'
  | 'backup_verified'
  | 'backup_failed'
  | 'restore_initiated'
  | 'restore_completed'
  | 'restore_failed'
  | 'retention_cleanup'
  | 'security_validation_failed';

export type CustomerBackupHealthStatus =
  | 'healthy'
  | 'warning'
  | 'failed'
  | 'delayed'
  | 'never';

export type CustomerBackupIntegrityStatus =
  | 'verified'
  | 'chunk_missing'
  | 'checksum_mismatch'
  | 'corrupted'
  | 'unverified';

export type BackupEncryptionBadge =
  | 'AES-256-GCM'
  | 'Auth + Rules + SHA-256'
  | 'Unencrypted'
  | 'Unknown';

export interface CustomerBackupHealthRecord {
  uid: string;
  userName: string;
  email: string | null;
  lastSuccessfulBackupAt: string | null;
  lastVerifiedBackupAt: string | null;
  lastAttemptAt: string | null;
  status: CustomerBackupHealthStatus;
  integrityStatus: CustomerBackupIntegrityStatus;
  encryptionStatus: BackupEncryptionBadge;
  destination: 'firebase_cloud' | 'google_drive' | 'local' | null;
  backupCount: number;
  chunkedBackupsCount: number;
  totalStorageBytes: number;
  missingChunksCount: number;
  checksumMismatchCount: number;
  lastBackupFileName: string | null;
  lastError: string | null;
  recommendedAction: string;
  restoreInProgress?: boolean;
  updatedAt: string;
}

export interface BackupRecoveryAuditEntry {
  id: string;
  timestamp: string;
  eventType: BackupRecoveryAuditEventType;
  actor: string;
  scope: 'customer' | 'admin_server';
  targetUid?: string | null;
  backupId?: string | null;
  fileName?: string | null;
  status: 'success' | 'failed' | 'blocked' | 'info';
  encryptionStatus?: BackupEncryptionBadge;
  integrityStatus?: CustomerBackupIntegrityStatus | 'verified' | 'failed';
  sizeBytes?: number | null;
  details: string;
}

export interface BackupCleanupCandidate {
  id: string;
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  reason: 'beyond_retention' | 'orphaned_temp' | 'orphaned_chunk' | 'failed_artifact';
  destination: 'local_server' | 'google_drive' | 'firebase_cloud';
}

export interface BackupCleanupPreviewResponse {
  generatedAt: string;
  retentionKeepCount: number;
  restoreInProgress: boolean;
  protectedLatestBackupName: string | null;
  totalBackupsCount: number;
  totalStorageBytes: number;
  recoverableBytes: number;
  candidates: BackupCleanupCandidate[];
}

export interface AdminBackupControlCenterResponse {
  generatedAt: string;
  summary: {
    totalRegisteredCustomers: number;
    customersWithVerifiedBackups: number;
    customersWithFailures: number;
    customersDelayedOrNever: number;
    customersWithChunkedBackups: number;
    totalCustomerStorageBytes: number;
    serverStorageBytes: number;
    totalStorageUsedBytes: number;
    activeRestoreOperations: number;
  };
  serverBackupStatus: BackupStatusSummary | null;
  serverCleanupPreview: BackupCleanupPreviewResponse | null;
  customers: CustomerBackupHealthRecord[];
  auditHistory: BackupRecoveryAuditEntry[];
}

export interface BackupServiceErrorEntry {
  id: string;
  timestamp: string;
  source:
    | 'scheduled'
    | 'manual'
    | 'verify'
    | 'restore'
    | 'key_management'
    | 'storage'
    | 'email'
    | 'drive';
  message: string;
  resolved: boolean;
  resolvedAt?: string | null;
  fileName?: string | null;
}

export interface BackupServiceArchiveItem {
  id: string;
  fileName: string;
  format: 'encrypted_zip' | 'json';
  backupType: 'scheduled' | 'manual' | 'pre_restore' | 'json_snapshot' | 'email_archive';
  createdAt: string;
  sizeBytes: number;
  sha256: string | null;
  encrypted: boolean;
  verified: boolean | null;
  destination: 'local' | 'google_drive' | 'email';
  isLatestProtected: boolean;
}

export interface BackupServiceQuarantineItem {
  fileName: string;
  originalPath: string;
  quarantinedPath: string;
  sizeBytes: number;
  sha256: string;
  quarantinedAt: string;
  reason: string;
}

export interface BackupServiceConfig {
  serviceVersion: string;
  autoScheduleEnabled: boolean;
  morningScheduleIST: string;
  eveningScheduleIST: string;
  emailScheduleIST: string;
  retentionZipCount: number;
  retentionJsonCount: number;
  keyFingerprintSha256: string | null;
  keyConfiguredAt: string | null;
  keyRotatedAt: string | null;
  lastIntegrityCheckAt: string | null;
}

export interface BackupServiceStatusResponse {
  serviceName: string;
  status: 'operational' | 'degraded' | 'warning';
  dataDir: string;
  persistentDiskConfigured: boolean;
  persistentStorageWritable: boolean;
  config: BackupServiceConfig;
  encryption: {
    algorithm: 'AES-256-GCM';
    mode: 'env' | 'disk_file' | 'invalid_env' | 'uninitialized';
    configured: boolean;
    persistentEnvConfigured: boolean;
    diskKeyPresent: boolean;
    fingerprintSha256: string | null;
    severity: 'ok' | 'warning' | 'error';
    warning: string | null;
  };
  lastSuccessfulBackup: {
    timestamp: string | null;
    fileName: string | null;
    sizeBytes: number | null;
    backupType: string | null;
    destination: string | null;
    verified: boolean;
  };
  nextScheduledBackup: {
    timestampIST: string;
    slotLabel: string;
    autoScheduleEnabled: boolean;
    emailScheduleIST: string;
  };
  integritySummary: {
    totalActiveArchives: number;
    verifiedJsonCount: number;
    verifiedZipCount: number;
    quarantinedCount: number;
    lastIntegrityCheckAt: string | null;
    overallStatus: 'verified' | 'quarantined_legacy' | 'attention_required';
  };
  googleDrive: {
    connected: boolean;
    accountEmail: string | null;
    connectionState: string;
    folderName: string;
    pendingUploadCount: number;
  };
  emailBackup: {
    enabled: boolean;
    recipientEmail: string;
    smtpConfigured: boolean;
    lastStatus: string;
    lastSuccessAt: string | null;
    dailyTimeIST: string;
  };
  archives: BackupServiceArchiveItem[];
  quarantinedArchives: BackupServiceQuarantineItem[];
  restoreHistory: BackupRecoveryAuditEntry[];
  errorLogs: BackupServiceErrorEntry[];
  unresolvedErrorCount: number;
}

// --- VEHICLE MANAGER DOMAIN TYPES ---

export type VehicleType = 'motorcycle' | 'scooter' | 'car' | 'other';
export type VehicleFuelType = 'petrol' | 'diesel' | 'electric' | 'cng' | 'hybrid';
export type VehicleStatus = 'active' | 'inactive' | 'sold';
export type VehicleTripPurpose =
  | 'office'
  | 'personal'
  | 'family'
  | 'business'
  | 'shopping'
  | 'other';
export type VehicleMaintenanceLogKind = 'regular' | 'emergency' | 'component' | 'make_service';
export type VehicleComponentType =
  | 'tyre'
  | 'battery'
  | 'chain_sprocket'
  | 'brake_pad'
  | 'air_filter'
  | 'clutch'
  | 'other';
export type VehicleServiceTriggerMode = 'km' | 'date' | 'whichever_first';
export type VehicleServiceStatus = 'upcoming' | 'due_soon' | 'due' | 'overdue' | 'completed';
export type VehicleDocumentType =
  | 'rc'
  | 'insurance'
  | 'puc'
  | 'driving_licence'
  | 'purchase'
  | 'warranty'
  | 'service'
  | 'other';

export interface VehicleOdometerAdjustment {
  id: string;
  date: string;
  previousOdometer: number;
  newOdometer: number;
  reason: string;
  adjustedAt: string;
}

export interface VehicleProfile {
  id: string;
  name: string;
  vehicleType: VehicleType;
  registrationNumber: string;
  brand: string;
  model: string;
  purchaseDate: string;
  purchasePrice?: number;
  fuelType: VehicleFuelType;
  initialOdometer: number;
  currentOdometer: number;
  photoUrl?: string;
  notes?: string;
  status: VehicleStatus;
  saleDate?: string;
  salePrice?: number;
  buyerName?: string;
  resaleNotes?: string;
  odometerAdjustments?: VehicleOdometerAdjustment[];
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface VehicleTripRecord {
  id: string;
  vehicleId: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  time?: string; // HH:mm
  entryMethod: 'odometer' | 'direct_km' | 'gps';
  startOdometer?: number;
  endOdometer?: number;
  distanceKm: number;
  purpose: VehicleTripPurpose;
  odometerPhotoUrl?: string;
  gpsDurationMinutes?: number;
  gpsStartLat?: number;
  gpsStartLng?: number;
  gpsEndLat?: number;
  gpsEndLng?: number;
  gpsRouteSummary?: string;
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface VehicleFuelLog {
  id: string;
  vehicleId: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  odometer: number;
  fuelType: VehicleFuelType;
  quantity: number; // Litres or kWh
  pricePerUnit: number;
  totalAmount: number;
  stationName?: string;
  stationLocation?: string;
  paymentMethod?: string;
  bankAccountId: string;
  isFullTank: boolean;
  receiptUrl?: string;
  notes?: string;
  recordAsExpense?: boolean;
  linkedExpenseId?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface VehicleMaintenanceJob {
  id: string;
  category: string;
  description?: string;
  cost: number;
}

export interface VehicleMaintenanceLog {
  id: string;
  vehicleId: string;
  date: string; // YYYY-MM-DD
  odometer: number;
  logKind: VehicleMaintenanceLogKind;
  categories: string[];
  jobs: VehicleMaintenanceJob[];
  partsCost: number;
  labourCost: number;
  additionalCharges: number;
  totalCost: number;
  workshopName?: string;
  mechanicName?: string;
  emergencyType?: string;
  componentType?: VehicleComponentType;
  componentBrand?: string;
  componentSpec?: string;
  installDate?: string;
  installOdometer?: number;
  replaceDate?: string;
  replaceOdometer?: number;
  nextServiceDate?: string;
  nextServiceOdometer?: number;
  billUrl?: string;
  paymentMethod?: string;
  bankAccountId: string;
  recordAsExpense?: boolean;
  linkedExpenseId?: string;
  completedScheduleIds?: string[];
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface VehicleServiceSchedule {
  id: string;
  vehicleId: string;
  itemName: string;
  triggerMode: VehicleServiceTriggerMode;
  intervalKm?: number;
  intervalDays?: number;
  lastDoneDate?: string;
  lastDoneOdometer?: number;
  nextDueDate?: string;
  nextDueOdometer?: number;
  advanceKmAlerts?: number[];
  advanceDayAlerts?: number[];
  snoozedUntilDate?: string;
  snoozedUntilOdometer?: number;
  completedCount?: number;
  lastCompletedAt?: string;
  active: boolean;
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface VehicleDocumentRecord {
  id: string;
  vehicleId: string;
  documentType: VehicleDocumentType;
  title: string;
  documentNumber?: string;
  providerName?: string;
  issueDate?: string;
  expiryDate?: string;
  feeAmount?: number;
  paymentMethod?: string;
  bankAccountId?: string;
  recordAsExpense?: boolean;
  linkedExpenseId?: string;
  alertDaysBefore?: number[];
  fileUrl?: string;
  fileName?: string;
  notes?: string;
  visibility?: VisibilityScope;
  ownerMemberId?: string;
  updatedAt?: string;
}

export interface VehicleNotificationState {
  readAt?: string;
  dismissedAt?: string;
  snoozedUntilDate?: string;
}

export interface VehicleSettings {
  customMaintenanceCategories?: string[];
  soundAlertsEnabled?: boolean;
  browserAlertsEnabled?: boolean;
  runningCostIncludeFuel?: boolean;
  runningCostIncludeMaintenance?: boolean;
  runningCostIncludeEmergency?: boolean;
  runningCostIncludeComponents?: boolean;
  runningCostIncludeDocuments?: boolean;
  notificationStates?: Record<string, VehicleNotificationState>;
  lastFuelPricesByKey?: Record<string, number>;
}

