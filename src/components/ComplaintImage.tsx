import { useState } from 'react';
import { Camera } from 'lucide-react';

interface ComplaintImageProps {
  src?: string;
  alt: string;
  category?: string;
  className?: string;
}

/**
 * Displays a complaint or verification photo with an accessible fallback card.
 */
export function ComplaintImage({
  src,
  alt,
  category,
  className = 'w-full h-48 object-cover',
}: ComplaintImageProps) {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div
        className={`bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-slate-600 px-4 text-center ${className}`}
      >
        <Camera className="w-6 h-6 mb-1.5 text-slate-500" aria-hidden="true" />
        <span className="text-xs font-medium text-slate-700">
          {category || 'Civic Report Record'}
        </span>
        <span className="text-[11px] text-slate-500 mt-0.5">
          No field photograph attached
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
}
