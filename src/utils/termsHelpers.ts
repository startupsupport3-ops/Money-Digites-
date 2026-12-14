import type { OnboardingState } from '../types/finance';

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
