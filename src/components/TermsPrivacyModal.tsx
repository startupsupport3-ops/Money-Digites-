import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CreditCard,
  FileText,
  Info,
  Lock,
  LogOut,
  Mail,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { LanguageCode, OnboardingState } from '../types/finance';
import { translateText } from '../utils/i18n';

export const CURRENT_TERMS_VERSION = '2026-12';
export const CURRENT_PRIVACY_POLICY_VERSION = '2026-12';
const TERMS_LOCAL_CACHE_PREFIX = 'kutumba_terms_accepted_';

export function hasAcceptedTerms(
  onboarding?: OnboardingState | null,
  userId?: string | null,
): boolean {
  if (onboarding?.termsStatus === 'declined') {
    return false;
  }
  if (onboarding?.termsAcceptedAt && String(onboarding.termsAcceptedAt).trim().length > 0) {
    return true;
  }
  const cleanUid = String(userId || '').trim();
  if (cleanUid && typeof window !== 'undefined') {
    try {
      const cached = window.localStorage.getItem(`${TERMS_LOCAL_CACHE_PREFIX}${cleanUid}`);
      if (cached && cached.trim().length > 0) {
        return true;
      }
    } catch {
      // Ignore storage read error
    }
  }
  return false;
}

export function markTermsAcceptedLocally(userId?: string | null, acceptedAt?: string): void {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${TERMS_LOCAL_CACHE_PREFIX}${cleanUid}`,
      acceptedAt || new Date().toISOString(),
    );
  } catch {
    // Ignore storage write error
  }
}

interface TermsPrivacyModalProps {
  isOpen: boolean;
  mode?: 'view' | 'accept';
  language?: LanguageCode;
  onClose?: () => void;
  onAccept?: () => Promise<void> | void;
  onDecline?: () => Promise<void> | void;
  isSaving?: boolean;
}

export const TermsPrivacyModal: React.FC<TermsPrivacyModalProps> = ({
  isOpen,
  mode = 'view',
  language = 'en',
  onClose,
  onAccept,
  onDecline,
  isSaving = false,
}) => {
  const [checked, setChecked] = useState(false);
  const [declining, setDeclining] = useState(false);

  const t = (key: string, fallback: string) => translateText(language, key, fallback);

  useEffect(() => {
    if (isOpen) {
      setChecked(false);
      setDeclining(false);
    }
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isAcceptMode = mode === 'accept';

  const handleDeclineClick = async () => {
    if (!onDecline || declining || isSaving) return;
    setDeclining(true);
    try {
      await onDecline();
    } finally {
      setDeclining(false);
    }
  };

  const content = (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/65 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-privacy-modal-title"
      data-testid="terms-privacy-modal"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-emerald-900/15 bg-[#FAF8F3] text-slate-900 shadow-2xl dark:border-emerald-700/40 dark:bg-[#0D201A] dark:text-emerald-50 flex max-h-[90dvh] flex-col overflow-hidden animate-modal-enter">
        {/* Fixed Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-emerald-900/10 bg-white/90 px-5 py-4 dark:border-emerald-800/50 dark:bg-[#091813]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="terms-privacy-modal-title"
                className="text-base sm:text-lg font-extrabold text-[#064E3B] dark:text-emerald-100 truncate"
              >
                {t('terms.title', 'Terms of Service & Privacy Policy')}
              </h2>
              <p className="text-xs text-slate-600 dark:text-emerald-200/75">
                Kutumba Finance • India Legal Framework • Terms v{CURRENT_TERMS_VERSION} • Privacy v{CURRENT_PRIVACY_POLICY_VERSION}
              </p>
            </div>
          </div>

          {!isAcceptMode && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Terms and Privacy Policy"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-emerald-800 dark:bg-[#10261F] dark:text-emerald-200 dark:hover:bg-emerald-900/50"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Scrollable Legal Sections */}
        <div
          data-testid="terms-scrollable-body"
          className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 text-sm leading-relaxed text-slate-700 dark:text-emerald-100/85"
        >
          {isAcceptMode && (
            <div className="rounded-xl border border-emerald-700/20 bg-emerald-50/90 px-4 py-3 text-xs sm:text-sm text-emerald-900 dark:border-emerald-600/35 dark:bg-emerald-950/60 dark:text-emerald-100">
              {t(
                'terms.acceptBanner',
                'Please review and accept the Kutumba Finance Terms of Service and Privacy Policy to continue using your workspace. Your existing records and balances remain completely intact.'
              )}
            </div>
          )}

          {/* Non-Legal-Advice Notice */}
          <div
            data-testid="terms-legal-review-notice"
            className="rounded-xl border border-amber-300/70 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 dark:border-amber-700/50 dark:bg-amber-950/45 dark:text-amber-100 flex items-start gap-2.5"
          >
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
            <span>
              <strong>Notice:</strong> This document is provided as clear user terms and privacy disclosures and does not constitute formal legal advice. Before broad commercial distribution, operators should have these terms reviewed by qualified Indian legal counsel.
            </span>
          </div>

          <section className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-emerald-800/40 dark:bg-[#10261F]">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B] dark:text-emerald-200">
              <FileText className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              1. Service Scope — Personal, Family &amp; Small-Business Tracking
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                <strong>Bookkeeping Utility Only:</strong> Kutumba Finance provides personal, household, and small-proprietor financial ledger tools for tracking expenses, income, bank/cash balances, Chitty groups, loans, rentals, vehicles, and reminders.
              </li>
              <li>
                <strong>Not Regulated Financial, Tax, or Legal Advice:</strong> Calculations, summaries, and smart insights inside the application are informational only. Kutumba Finance is not a bank, NBFC, SEBI-registered adviser, or chartered accountancy service.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-emerald-800/40 dark:bg-[#10261F]">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B] dark:text-emerald-200">
              <Lock className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              2. Data Privacy &amp; No-Data-Selling Commitment (DPDP Act, 2023)
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                <strong>Zero Data Selling:</strong> We NEVER sell, rent, trade, or monetize your personal identity, household spending entries, bank account masks, or receipts to advertisers, lenders, or third-party data brokers.
              </li>
              <li>
                <strong>Owner-Scoped Privacy:</strong> Customer ledger records are scoped to your authenticated user ID and any family members you explicitly invite.
              </li>
              <li>
                <strong>Purpose Limitation:</strong> Account metadata (email, login verification, device/session count) is processed solely to provide authentication, synchronization, abuse prevention, and backup reliability.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-emerald-800/40 dark:bg-[#10261F]">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B] dark:text-emerald-200">
              <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              3. Accurate Security &amp; Data Storage Practices
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                <strong>Cloud Workspace Storage:</strong> Synchronized customer records are stored in Google Firebase Cloud Firestore protected by HTTPS/TLS encryption in transit, Firebase Authentication, and owner-scoped Firestore security rules.
              </li>
              <li>
                <strong>Offline Cache:</strong> Your device stores an offline local copy in browser storage (IndexedDB) so you can view and record entries offline; anyone with physical unlocked access to your browser could view local cached state unless you sign out or configure device security.
              </li>
              <li>
                <strong>Encrypted Backup Archives:</strong> When exporting or backing up ZIP archives with a backup password or server-side encrypted archive protection, AES-256-GCM encryption and SHA-256 checksum verification are applied to the archive file.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-emerald-800/40 dark:bg-[#10261F]">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B] dark:text-emerald-200">
              <Cloud className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              4. Customer Google Drive Backup Ownership &amp; Failure Disclaimers
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                <strong>Your Own Google Drive:</strong> Google Drive backup uses limited <code>drive.file</code> scope so backups are saved exclusively into your own Google Drive folder (&quot;Kutumba Finance Backups&quot;). You retain full ownership and responsibility for your Google account access, Drive storage quota, and optional backup passwords.
              </li>
              <li>
                <strong>Backup Failure &amp; Data-Loss Disclaimer:</strong> Backups require an active Google Drive authorization, internet connectivity, and available Drive space. If Google Drive is disconnected, permissions expire, or a backup fails before syncing, unbacked local changes may be lost if your device is reset or damaged.
              </li>
              <li>
                <strong>Service Availability:</strong> While we maintain automated monitoring and pre-upgrade safety snapshots, temporary outages or third-party cloud service disruptions may occur without liability for indirect or consequential losses.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-emerald-800/40 dark:bg-[#10261F]">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B] dark:text-emerald-200">
              <CreditCard className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              5. Future Paid Subscriptions, Suspension &amp; Export Rights
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                <strong>Future Subscription Tiers:</strong> Optional paid plans or expanded cloud storage/analytics features may be introduced in the future. Pricing, billing cycles, and cancellation terms will always be clearly disclosed before any charge, and existing user records will remain exportable.
              </li>
              <li>
                <strong>Data Export &amp; Account Closure:</strong> You may export your records via CSV, Excel, or Drive backup files at any time, or request account deletion in accordance with applicable Indian data protection law.
              </li>
              <li>
                <strong>Suspension / Termination:</strong> Accounts engaged in unauthorized access attempts, automated abuse, or unlawful activity may be restricted or suspended to protect platform integrity.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-emerald-800/40 dark:bg-[#10261F]">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B] dark:text-emerald-200">
              <Scale className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              6. Governing Law, Liability &amp; Contact Information (India)
            </h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                <strong>Limitation of Liability:</strong> To the maximum extent permitted under Indian law, Kutumba Finance and its operators shall not be liable for indirect, incidental, or consequential damages resulting from user entry errors, lost backup passwords, third-party outages, or unauthorized device access.
              </li>
              <li>
                <strong>Governing Law &amp; Jurisdiction:</strong> These Terms are governed by the laws of India, including the Information Technology Act, 2000 and the Digital Personal Data Protection Act, 2023. Disputes shall be subject to the exclusive jurisdiction of competent courts in Bengaluru, Karnataka, India.
              </li>
              <li className="flex items-start gap-1.5">
                <Mail className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-1" />
                <span>
                  <strong>Grievance &amp; Support Contact:</strong>{' '}
                  <span className="font-semibold text-[#064E3B] dark:text-emerald-200">
                    startupsupport3@gmail.com
                  </span>
                </span>
              </li>
            </ul>
          </section>
        </div>

        {/* Fixed Footer */}
        <div className="shrink-0 border-t border-emerald-900/10 bg-white px-5 py-4 dark:border-emerald-800/50 dark:bg-[#091813]">
          {isAcceptMode ? (
            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs sm:text-sm text-slate-700 dark:text-emerald-100">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                  data-testid="first-login-terms-checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-emerald-700/40 text-emerald-700 focus:ring-emerald-600"
                />
                <span>
                  {t(
                    'terms.agreeCheckbox',
                    'I have read and agree to the Kutumba Finance Terms of Service and Privacy Policy (Version 2026-12).'
                  )}
                </span>
              </label>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
                {onDecline && (
                  <button
                    type="button"
                    disabled={isSaving || declining}
                    onClick={() => void handleDeclineClick()}
                    data-testid="first-login-decline-terms-btn"
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{declining ? 'Signing out...' : t('terms.declineBtn', 'Decline & Sign Out')}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!checked || isSaving || declining}
                  onClick={() => onAccept?.()}
                  data-testid="first-login-accept-terms-btn"
                  className="flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{isSaving ? t('terms.savingBtn', 'Saving Acceptance...') : t('terms.acceptBtn', 'I Agree & Continue')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl bg-emerald-700 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-800 transition"
              >
                {t('action.close', 'Close')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};
