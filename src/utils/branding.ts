import { BrandingSettings } from '../types/finance';

export const DEFAULT_BRANDING: BrandingSettings = {
  appName: 'Kutumba Finance',
  shortName: 'Kutumba',
  headerText: 'Family Finance',
  dashboardTitle: 'Household Expenses',
  loginTitle: 'Admin Unlock',
  loginSubtitle: 'Control modules, settings & finances',
  footerText: 'Private & Secure • Stored persistently on your cloud server.',
  logoUrl: null,
};

export const ALLOWED_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
] as const;

export const MAX_LOGO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function mergeBrandingWithDefaults(
  partial?: Partial<BrandingSettings> | null,
  legacyAppTitle?: string
): BrandingSettings {
  const fallbackName =
    legacyAppTitle && legacyAppTitle.trim() ? legacyAppTitle.trim() : DEFAULT_BRANDING.appName;

  const appName =
    typeof partial?.appName === 'string' && partial.appName.trim()
      ? partial.appName.trim()
      : fallbackName;

  const shortName =
    typeof partial?.shortName === 'string' && partial.shortName.trim()
      ? partial.shortName.trim()
      : appName === DEFAULT_BRANDING.appName
      ? DEFAULT_BRANDING.shortName
      : appName.split(/\s+/)[0].slice(0, 16) || DEFAULT_BRANDING.shortName;

  return {
    appName,
    shortName,
    headerText:
      typeof partial?.headerText === 'string' && partial.headerText.trim()
        ? partial.headerText.trim()
        : DEFAULT_BRANDING.headerText,
    dashboardTitle:
      typeof partial?.dashboardTitle === 'string' && partial.dashboardTitle.trim()
        ? partial.dashboardTitle.trim()
        : DEFAULT_BRANDING.dashboardTitle,
    loginTitle:
      typeof partial?.loginTitle === 'string' && partial.loginTitle.trim()
        ? partial.loginTitle.trim()
        : DEFAULT_BRANDING.loginTitle,
    loginSubtitle:
      typeof partial?.loginSubtitle === 'string' && partial.loginSubtitle.trim()
        ? partial.loginSubtitle.trim()
        : DEFAULT_BRANDING.loginSubtitle,
    footerText:
      typeof partial?.footerText === 'string' && partial.footerText.trim()
        ? partial.footerText.trim()
        : DEFAULT_BRANDING.footerText,
    logoUrl:
      partial && 'logoUrl' in partial
        ? partial.logoUrl || null
        : DEFAULT_BRANDING.logoUrl,
    updatedAt: partial?.updatedAt,
  };
}

export function normalizeBrandingInput(
  input: Partial<BrandingSettings>,
  base: BrandingSettings = DEFAULT_BRANDING
): BrandingSettings {
  const clean = (val: unknown, fallback: string) =>
    typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;

  return {
    appName: clean(input.appName, base.appName),
    shortName: clean(input.shortName, base.shortName),
    headerText: clean(input.headerText, base.headerText),
    dashboardTitle: clean(input.dashboardTitle, base.dashboardTitle),
    loginTitle: clean(input.loginTitle, base.loginTitle),
    loginSubtitle: clean(input.loginSubtitle, base.loginSubtitle),
    footerText: clean(input.footerText, base.footerText),
    logoUrl: input.logoUrl === undefined ? base.logoUrl : input.logoUrl || null,
    updatedAt: new Date().toISOString(),
  };
}

export function validateLogoFileMeta(
  mimeType: string,
  sizeBytes: number
): { valid: boolean; error?: string } {
  const normalizedMime = (mimeType || '').toLowerCase().trim();
  if (!ALLOWED_LOGO_MIME_TYPES.includes(normalizedMime as any)) {
    return {
      valid: false,
      error: 'Unsupported logo format. Please upload PNG, JPG, WEBP, or SVG.',
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      valid: false,
      error: 'Logo file appears to be empty.',
    };
  }
  if (sizeBytes > MAX_LOGO_SIZE_BYTES) {
    return {
      valid: false,
      error: 'Logo file is too large. Maximum allowed size is 5 MB.',
    };
  }
  return { valid: true };
}

export function sanitizeSvgContent(svgText: string): {
  safe: boolean;
  sanitized: string;
  reason?: string;
} {
  if (typeof svgText !== 'string' || !/<svg[\s>]/i.test(svgText)) {
    return { safe: false, sanitized: '', reason: 'Invalid SVG markup: missing <svg> root.' };
  }

  let cleaned = svgText
    // Strip dangerous embedded elements
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<foreignObject\b[^<]*(?:(?!<\/foreignObject>)<[^<]*)*<\/foreignObject>/gi, '')
    .replace(/<iframe\b[^>]*>.*?<\/iframe>/gi, '')
    .replace(/<(iframe|object|embed|meta|link)\b[^>]*\/?>/gi, '')
    // Strip inline event handlers (e.g. onload=, onclick=, onerror=)
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Neutralize javascript: and data:text/html URIs in href/src
    .replace(/(href|xlink:href|src)\s*=\s*(['"])\s*(?:javascript:|vbscript:|data:text\/html)[^'"]*\2/gi, '$1=$2#$2');

  if (!/<svg[\s>]/i.test(cleaned)) {
    return { safe: false, sanitized: '', reason: 'SVG failed safety validation.' };
  }

  return { safe: true, sanitized: cleaned.trim() };
}
