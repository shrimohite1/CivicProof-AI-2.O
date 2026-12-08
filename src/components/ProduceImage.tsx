import { useState } from 'react';
import { Sprout } from 'lucide-react';

interface ProduceImageProps {
  src: string;
  alt: string;
  label: string;
  className?: string;
}

/**
 * Renders produce photography with a clean botanical fallback if an asset fails to load.
 */
export function ProduceImage({
  src,
  alt,
  label,
  className = 'w-full h-52 object-cover',
}: ProduceImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`bg-emerald-50 border-b border-slate-200 flex flex-col items-center justify-center text-emerald-900 px-4 text-center ${className}`}
      >
        <Sprout className="w-7 h-7 text-emerald-700 mb-1.5" aria-hidden="true" />
        <span className="text-xs font-semibold">{label}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
