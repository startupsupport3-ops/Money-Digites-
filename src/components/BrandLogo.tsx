import React, { useState, useEffect, useRef } from 'react';
import { useResolvedMediaUrl } from './ResolvedImage';

interface BrandLogoProps {
  logoUrl?: string | null;
  cachedLogoDataUrl?: string | null;
  appName?: string;
  sizeClassName?: string;
  textSizeClassName?: string;
}

export const DEFAULT_OFFICIAL_LOGO_URL = '/pwa-192x192.png';
export const DEFAULT_OFFICIAL_LOGO_HIGHRES_URL = '/tm-cashbook-logo.png';

export const TMCashbookMark: React.FC<{ className?: string; alt?: string }> = ({
  className = 'w-full h-full',
  alt = 'TM Cashbook official logo',
}) => {
  const [src, setSrc] = useState<string>(DEFAULT_OFFICIAL_LOGO_URL);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const handleFallback = () => {
    if (src === DEFAULT_OFFICIAL_LOGO_URL) {
      setSrc(DEFAULT_OFFICIAL_LOGO_HIGHRES_URL);
    } else {
      setFallbackFailed(true);
    }
  };

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      handleFallback();
    }
  }, [src]);

  if (fallbackFailed) {
    return (
      <span
        aria-label={alt}
        className={`${className} rounded-full bg-gradient-to-br from-[#047857] to-[#064E3B] border border-[#D4AF37]/70 flex items-center justify-center text-[11px] font-black tracking-tight text-[#FDE68A] select-none`}
      >
        TM
      </span>
    );
  }

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      width={44}
      height={44}
      loading="eager"
      decoding="sync"
      onError={handleFallback}
      className={`${className} object-contain select-none block`}
    />
  );
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  logoUrl,
  cachedLogoDataUrl,
  appName = 'TM Cashbook',
  sizeClassName = 'h-9 w-9 sm:h-10 sm:w-10',
}) => {
  const resolvedLogoUrl = useResolvedMediaUrl(logoUrl);
  const primarySrc = resolvedLogoUrl || cachedLogoDataUrl || null;
  const [activeSrc, setActiveSrc] = useState<string | null>(primarySrc);
  const customImgRef = useRef<HTMLImageElement | null>(null);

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

  useEffect(() => {
    const img = customImgRef.current;
    if (activeSrc && img && img.complete && img.naturalWidth === 0) {
      handleImageError();
    }
  }, [activeSrc]);

  if (activeSrc) {
    return (
      <div
        data-testid="brand-logo-container"
        className={`${sizeClassName} rounded-xl bg-white/95 dark:bg-[#0D231C]/95 border border-[#E3EAE5] dark:border-emerald-700/50 flex items-center justify-center overflow-hidden shadow-xs ring-1 ring-[#D6B46A]/45 shrink-0`}
      >
        <img
          ref={customImgRef}
          src={activeSrc}
          alt={`${appName} logo`}
          width={44}
          height={44}
          loading="eager"
          decoding="sync"
          onError={handleImageError}
          className="w-full h-full object-contain p-0.5 select-none block"
        />
      </div>
    );
  }

  return (
    <div
      data-testid="brand-logo-container"
      className={`${sizeClassName} rounded-full flex items-center justify-center overflow-visible shrink-0 drop-shadow-[0_2px_6px_rgba(6,78,59,0.22)] dark:drop-shadow-[0_2px_8px_rgba(255,255,255,0.16)]`}
    >
      <TMCashbookMark className="w-full h-full" alt={`${appName} logo`} />
    </div>
  );
};
