import React, { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { resolveApiUrl } from '../utils/api.ts';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

function isSafeImageSrc(src?: string): boolean {
  if (!src) return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return true;
    if (parsed.protocol === 'data:') {
      return /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,/i.test(trimmed);
    }
    return false;
  } catch {
    return false;
  }
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  className = '',
  fallbackLabel,
}) => {
  const [failed, setFailed] = useState(false);

  const resolvedSrc = src ? resolveApiUrl(src) : src;

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  const safe = isSafeImageSrc(resolvedSrc);

  if (!safe || !resolvedSrc || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#1C1C26] via-[#121218] to-[#261E0D] text-[#D4AF37]/80 p-3 text-center ${className}`}
      >
        <Disc3 className="w-7 h-7 opacity-80" />
        {fallbackLabel && (
          <span className="mt-1.5 text-[11px] font-medium text-slate-300 line-clamp-2">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
