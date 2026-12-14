import { BrandingSettings } from '../types/finance';

export const DEFAULT_BRANDING: BrandingSettings = {
  appName: 'TM Cashbook',
  shortName: 'TM Cashbook',
  headerText: 'Powered by TM Digital',
  dashboardTitle: 'Household Expenses',
  loginTitle: 'TM Cashbook',
  loginSubtitle: 'Powered by TM Digital',
  footerText: 'Powered by TM Digital • Private & Secure',
  logoUrl: null,
};

const LEGACY_DEFAULT_APP_NAMES = new Set([
  'kutumba finance',
  'kutumba family finance',
  'family finance',
  'kutumba',
]);

const LEGACY_DEFAULT_SHORT_NAMES = new Set(['kutumba']);

const LEGACY_DEFAULT_SUBTITLES = new Set([
  'family finance',
  'kutumba family finance',
  'powered by tm digits',
  'control modules, settings & finances',
]);

const LEGACY_DEFAULT_FOOTERS = new Set([
  'private & secure • stored persistently on your cloud server.',
  'powered by tm digits',
]);

function isLegacyDefaultAppName(value?: string | null): boolean {
  const clean = (value || '').trim().toLowerCase();
  return clean.length > 0 && LEGACY_DEFAULT_APP_NAMES.has(clean);
}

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
  const rawLegacyTitle = legacyAppTitle && legacyAppTitle.trim() ? legacyAppTitle.trim() : '';
  const fallbackName =
    rawLegacyTitle && !isLegacyDefaultAppName(rawLegacyTitle)
      ? rawLegacyTitle
      : DEFAULT_BRANDING.appName;

  const rawAppName =
    typeof partial?.appName === 'string' && partial.appName.trim()
      ? partial.appName.trim()
      : '';
  const appNameWasLegacyDefault =
    (!rawAppName && (!rawLegacyTitle || isLegacyDefaultAppName(rawLegacyTitle))) ||
    isLegacyDefaultAppName(rawAppName);
  const appName =
    rawAppName && !isLegacyDefaultAppName(rawAppName) ? rawAppName : fallbackName;

  const rawShortName =
    typeof partial?.shortName === 'string' && partial.shortName.trim()
      ? partial.shortName.trim()
      : '';
  const shouldUpgradeShort =
    !rawShortName ||
    (appNameWasLegacyDefault && LEGACY_DEFAULT_SHORT_NAMES.has(rawShortName.toLowerCase()));
  const shortName = !shouldUpgradeShort
    ? rawShortName
    : appName === DEFAULT_BRANDING.appName
      ? DEFAULT_BRANDING.shortName
      : appName.split(/\s+/)[0].slice(0, 16) || DEFAULT_BRANDING.shortName;

  const rawHeader =
    typeof partial?.headerText === 'string' && partial.headerText.trim()
      ? partial.headerText.trim()
      : '';
  const headerText =
    rawHeader && !LEGACY_DEFAULT_SUBTITLES.has(rawHeader.toLowerCase())
      ? rawHeader
      : DEFAULT_BRANDING.headerText;

  const rawLoginTitle =
    typeof partial?.loginTitle === 'string' && partial.loginTitle.trim()
      ? partial.loginTitle.trim()
      : '';
  const loginTitle =
    rawLoginTitle &&
    !isLegacyDefaultAppName(rawLoginTitle) &&
    rawLoginTitle.toLowerCase() !== 'admin unlock'
      ? rawLoginTitle
      : DEFAULT_BRANDING.loginTitle;

  const rawLoginSubtitle =
    typeof partial?.loginSubtitle === 'string' && partial.loginSubtitle.trim()
      ? partial.loginSubtitle.trim()
      : '';
  const loginSubtitle =
    rawLoginSubtitle && !LEGACY_DEFAULT_SUBTITLES.has(rawLoginSubtitle.toLowerCase())
      ? rawLoginSubtitle
      : DEFAULT_BRANDING.loginSubtitle;

  const rawFooter =
    typeof partial?.footerText === 'string' && partial.footerText.trim()
      ? partial.footerText.trim()
      : '';
  const footerText =
    rawFooter && !LEGACY_DEFAULT_FOOTERS.has(rawFooter.toLowerCase())
      ? rawFooter
      : DEFAULT_BRANDING.footerText;

  return {
    appName,
    shortName,
    headerText,
    dashboardTitle:
      typeof partial?.dashboardTitle === 'string' && partial.dashboardTitle.trim()
        ? partial.dashboardTitle.trim()
        : DEFAULT_BRANDING.dashboardTitle,
    loginTitle,
    loginSubtitle,
    footerText,
    logoUrl:
      partial && 'logoUrl' in partial
        ? sanitizeBrandingLogoUrl(partial.logoUrl)
        : DEFAULT_BRANDING.logoUrl,
    updatedAt: partial?.updatedAt,
  };
}

export function sanitizeBrandingLogoUrl(rawUrl?: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html') ||
    lower.startsWith('data:application/')
  ) {
    return null;
  }

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..')) return null;
    return trimmed;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (/^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  if (/^data:image\/svg\+xml(;charset=[^;,]+)?(;base64)?,/i.test(trimmed)) {
    if (/<script|on[a-z]+\s*=|javascript:/i.test(trimmed)) return null;
    return trimmed;
  }

  return null;
}

export function detectLogoMimeType(logoSrc: string): string {
  const clean = (logoSrc || '').trim().toLowerCase();
  if (clean.startsWith('data:image/svg+xml') || clean.split('?')[0].endsWith('.svg')) {
    return 'image/svg+xml';
  }
  if (clean.startsWith('data:image/webp') || clean.split('?')[0].endsWith('.webp')) {
    return 'image/webp';
  }
  if (
    clean.startsWith('data:image/jpeg') ||
    clean.startsWith('data:image/jpg') ||
    clean.split('?')[0].endsWith('.jpg') ||
    clean.split('?')[0].endsWith('.jpeg')
  ) {
    return 'image/jpeg';
  }
  if (clean.split('?')[0].endsWith('.ico')) {
    return 'image/x-icon';
  }
  return 'image/png';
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
    logoUrl:
      input.logoUrl === undefined
        ? sanitizeBrandingLogoUrl(base.logoUrl)
        : sanitizeBrandingLogoUrl(input.logoUrl),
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

export function buildWebManifestPayload(
  brandingInput: Partial<BrandingSettings> | null | undefined,
  options?: { hasCustomLogoFile?: boolean }
) {
  const branding = mergeBrandingWithDefaults(brandingInput);
  const appName = (branding.appName || DEFAULT_BRANDING.appName).trim() || DEFAULT_BRANDING.appName;
  const shortName = ((branding.shortName || DEFAULT_BRANDING.shortName).trim() || DEFAULT_BRANDING.shortName).slice(0, 12);
  const safeCustomLogo =
    options?.hasCustomLogoFile === false ? null : sanitizeBrandingLogoUrl(branding.logoUrl);

  const defaultIcons = [
    { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/pwa-maskable-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ];

  const icons = safeCustomLogo
    ? (() => {
        const mime = detectLogoMimeType(safeCustomLogo);
        if (mime === 'image/svg+xml') {
          return [
            { src: safeCustomLogo, sizes: 'any', type: mime, purpose: 'any' },
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          ];
        }
        return [
          { src: safeCustomLogo, sizes: '192x192', type: mime, purpose: 'any' },
          { src: safeCustomLogo, sizes: '512x512', type: mime, purpose: 'any' },
        ];
      })()
    : defaultIcons;

  return {
    id: '/',
    name: appName,
    short_name: shortName,
    description: `${appName} (Powered by TM Digital) — Private personal and family cashbook management app.`,
    lang: 'en',
    theme_color: '#047857',
    background_color: '#FAF8F3',
    display: 'standalone',
    start_url: '/',
    scope: '/',
    prefer_related_applications: false,
    icons,
  };
}

export function syncDocumentBrandingHead(
  branding: BrandingSettings,
  cachedLogoDataUrl?: string | null
): void {
  if (typeof document === 'undefined') return;

  const appName = (branding.appName || DEFAULT_BRANDING.appName).trim() || DEFAULT_BRANDING.appName;
  const headerText = (branding.headerText || DEFAULT_BRANDING.headerText).trim();
  const pageTitle = headerText ? `${appName} — ${headerText}` : appName;
  document.title = pageTitle;

  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', pageTitle);

  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) appleTitle.setAttribute('content', (branding.shortName || appName).trim());

  const activeLogoSrc =
    sanitizeBrandingLogoUrl(branding.logoUrl) || sanitizeBrandingLogoUrl(cachedLogoDataUrl);

  const iconLinks = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="icon"], link[rel="apple-touch-icon"]'
  );
  iconLinks.forEach((linkEl) => {
    if (!linkEl.dataset.defaultHref) {
      linkEl.dataset.defaultHref = linkEl.getAttribute('href') || '';
    }
    if (!('defaultType' in linkEl.dataset)) {
      linkEl.dataset.defaultType = linkEl.getAttribute('type') || '';
    }

    if (activeLogoSrc) {
      linkEl.setAttribute('href', activeLogoSrc);
      linkEl.setAttribute('type', detectLogoMimeType(activeLogoSrc));
    } else {
      const defHref = linkEl.dataset.defaultHref;
      const defType = linkEl.dataset.defaultType;
      if (defHref) linkEl.setAttribute('href', defHref);
      if (defType) {
        linkEl.setAttribute('type', defType);
      } else {
        linkEl.removeAttribute('type');
      }
    }
  });
}
