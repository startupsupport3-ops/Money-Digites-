import React, { useState, useEffect } from 'react';
import { useResolvedMediaUrl } from './ResolvedImage';

interface BrandLogoProps {
  logoUrl?: string | null;
  cachedLogoDataUrl?: string | null;
  appName?: string;
  sizeClassName?: string;
  textSizeClassName?: string;
}

export const TMCashbookMark: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="tmMarkBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#053E2F" />
        <stop offset="55%" stopColor="#047857" />
        <stop offset="100%" stopColor="#0D9488" />
      </linearGradient>
      <linearGradient id="tmMarkGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#FEF08A" />
        <stop offset="50%" stopColor="#FBBF24" />
        <stop offset="100%" stopColor="#C89B2B" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="15" fill="url(#tmMarkBg)" />
    <rect
      x="3"
      y="3"
      width="58"
      height="58"
      rx="12.5"
      stroke="url(#tmMarkGold)"
      strokeOpacity="0.55"
      strokeWidth="1.2"
    />
    {/* Cashbook Ledger Body */}
    <rect x="13" y="11" width="38" height="42" rx="6" fill="#FAF8F3" />
    {/* Deep Emerald Spine */}
    <path d="M19 11H22.5V53H19C15.686 53 13 50.314 13 47V17C13 13.686 15.686 11 19 11Z" fill="#064E3B" />
    <rect x="22" y="11" width="1.5" height="42" fill="url(#tmMarkGold)" />
    {/* Gold Bookmark Ribbon */}
    <path d="M40.5 11H45.5V20.5L43 18.2L40.5 20.5V11Z" fill="url(#tmMarkGold)" />
    {/* TM Monogram */}
    <path d="M26 22.5H35.2V25.6H32.1V36.5H29.1V25.6H26V22.5Z" fill="#064E3B" />
    <path
      d="M36.6 36.5V22.5H39.8L42.3 28.8L44.8 22.5H48V36.5H45.1V28.3L43 33.4H41.6L39.5 28.3V36.5H36.6Z"
      fill="#064E3B"
    />
    {/* Ledger Lines */}
    <rect x="26" y="40.5" width="21" height="2" rx="1" fill="#047857" fillOpacity="0.3" />
    <rect x="26" y="44.8" width="14" height="2" rx="1" fill="url(#tmMarkGold)" />
    {/* Gold Accent Seal */}
    <circle cx="48" cy="46.5" r="7.5" fill="url(#tmMarkGold)" stroke="#064E3B" strokeWidth="1.4" />
    <path
      d="M45.3 43.2H50.7V44.4H48.7C49.6 44.7 50.1 45.4 50.1 46.3C50.1 47.4 49.2 48.2 47.8 48.4L50 50.3H48.2L45.7 48.2V47.1H47.3C48.1 47.1 48.6 46.7 48.6 46.1C48.6 45.5 48.1 45.1 47.3 45.1H45.3V43.2Z"
      fill="#064E3B"
    />
  </svg>
);

export const BrandLogo: React.FC<BrandLogoProps> = ({
  logoUrl,
  cachedLogoDataUrl,
  appName = 'TM Cashbook',
  sizeClassName = 'h-9 w-9 sm:h-10 sm:w-10',
}) => {
  const resolvedLogoUrl = useResolvedMediaUrl(logoUrl);
  const primarySrc = resolvedLogoUrl || cachedLogoDataUrl || null;
  const [activeSrc, setActiveSrc] = useState<string | null>(primarySrc);

  useEffect(() => {
    setActiveSrc(resolvedLogoUrl || cachedLogoDataUrl || null);
  }, [resolvedLogoUrl, cachedLogoDataUrl]);

  const handleImageError = () => {
    if (activeSrc && cachedLogoDataUrl && activeSrc !== cachedLogoDataUrl) {
      setActiveSrc(cachedLogoDataUrl);
    } else {
      setActiveSrc(null);
    }
  };

  if (activeSrc) {
    return (
      <div
        className={`${sizeClassName} rounded-xl bg-white border border-[#E3EAE5] flex items-center justify-center overflow-hidden shadow-xs ring-1 ring-[#D6B46A]/45 shrink-0`}
      >
        <img
          src={activeSrc}
          alt={`${appName} logo`}
          onError={handleImageError}
          className="w-full h-full object-contain p-0.5"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClassName} rounded-xl overflow-hidden shadow-xs ring-1 ring-[#D4AF37]/60 shrink-0`}
      role="img"
      aria-label={`${appName} emblem`}
    >
      <TMCashbookMark className="w-full h-full" />
    </div>
  );
};
