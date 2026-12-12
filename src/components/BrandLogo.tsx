import React, { useState, useEffect } from 'react';
import { useResolvedMediaUrl } from './ResolvedImage';

interface BrandLogoProps {
  logoUrl?: string | null;
  cachedLogoDataUrl?: string | null;
  appName?: string;
  sizeClassName?: string;
  textSizeClassName?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  logoUrl,
  cachedLogoDataUrl,
  appName = 'Kutumba Finance',
  sizeClassName = 'h-9 w-9 sm:h-10 sm:w-10',
  textSizeClassName = 'text-lg',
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
      className={`${sizeClassName} rounded-xl bg-[#087F5B] flex items-center justify-center text-white shadow-xs ring-1 ring-[#D6B46A]/70 font-extrabold font-display ${textSizeClassName} shrink-0`}
      aria-label={`${appName} default emblem`}
    >
      ₹
    </div>
  );
};
