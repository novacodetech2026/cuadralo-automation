import { useId, useState } from 'react';

interface ProductImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  boxClassName?: string;
  dimmed?: boolean;
  onImageError?: () => void;
}

/**
 * Shared 3D isometric brown cardboard parcel box with packing tape (📦 aesthetic).
 * Uses unique SVG gradient IDs per instance to avoid collisions in long product lists.
 */
export function DefaultProductBoxGraphic({
  className = 'h-[64%] w-[64%]',
}: {
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const topGradId = `box-top-${uid}`;
  const leftGradId = `box-left-${uid}`;
  const rightGradId = `box-right-${uid}`;
  const tapeTopGradId = `box-tape-top-${uid}`;
  const tapeSideGradId = `box-tape-side-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-testid="default-product-box"
      className={`select-none ${className}`}
    >
      <defs>
        <linearGradient id={topGradId} x1="12" y1="10" x2="52" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EAC08E" />
          <stop offset="100%" stopColor="#D79F62" />
        </linearGradient>
        <linearGradient id={leftGradId} x1="10" y1="20" x2="32" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#CE9153" />
          <stop offset="100%" stopColor="#B87A3E" />
        </linearGradient>
        <linearGradient id={rightGradId} x1="32" y1="20" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B0723A" />
          <stop offset="100%" stopColor="#945B29" />
        </linearGradient>
        <linearGradient id={tapeTopGradId} x1="18" y1="12" x2="46" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F6E5C4" />
          <stop offset="100%" stopColor="#E9CFA0" />
        </linearGradient>
        <linearGradient id={tapeSideGradId} x1="40" y1="24" x2="46" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DFC18F" />
          <stop offset="100%" stopColor="#CCA972" />
        </linearGradient>
      </defs>

      {/* Subtle grounding shadow */}
      <ellipse cx="32" cy="55.5" rx="18" ry="4.5" fill="#17191C" fillOpacity="0.08" />

      {/* Top face */}
      <polygon
        points="32,8 54,20 32,32 10,20"
        fill={`url(#${topGradId})`}
      />

      {/* Left front face */}
      <polygon
        points="10,20 32,32 32,55 10,43"
        fill={`url(#${leftGradId})`}
      />

      {/* Right side face */}
      <polygon
        points="32,32 54,20 54,43 32,55"
        fill={`url(#${rightGradId})`}
      />

      {/* Top center flap seam */}
      <line
        x1="20.5"
        y1="14.2"
        x2="43.5"
        y2="25.8"
        stroke="#A46833"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* Packing tape strip across top face */}
      <polygon
        points="18.2,15.5 23.8,12.5 45.8,24.5 40.2,27.5"
        fill={`url(#${tapeTopGradId})`}
      />

      {/* Packing tape folded down the front-right side */}
      <polygon
        points="40.2,27.5 45.8,24.5 45.8,36.8 40.2,39.8"
        fill={`url(#${tapeSideGradId})`}
      />

      {/* Crisp crease & tape edge highlights */}
      <polyline
        points="18.2,15.5 40.2,27.5 40.2,39.8"
        stroke="#B6834B"
        strokeOpacity="0.35"
        strokeWidth="0.75"
        fill="none"
      />
      <polyline
        points="23.8,12.5 45.8,24.5 45.8,36.8"
        stroke="#FFF7E6"
        strokeOpacity="0.55"
        strokeWidth="0.75"
        fill="none"
      />
      <line
        x1="40.2"
        y1="27.5"
        x2="45.8"
        y2="24.5"
        stroke="#FFF8EA"
        strokeOpacity="0.75"
        strokeWidth="0.9"
      />

      {/* Subtle box edge highlights and outer silhouette */}
      <polyline
        points="10,20 32,32 54,20"
        stroke="#F6D8B0"
        strokeOpacity="0.55"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <line
        x1="32"
        y1="32"
        x2="32"
        y2="55"
        stroke="#E4B57E"
        strokeOpacity="0.4"
        strokeWidth="1"
      />
      <polygon
        points="32,8 54,20 54,43 32,55 10,43 10,20"
        stroke="#8B5424"
        strokeOpacity="0.32"
        strokeWidth="1.15"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

export function ProductImage({
  src,
  alt,
  className = '',
  imgClassName = '',
  boxClassName = 'h-[64%] w-[64%]',
  dimmed = false,
  onImageError,
}: ProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const normalizedSrc = typeof src === 'string' ? src.trim() : '';
  const shouldRenderPhoto =
    normalizedSrc.length > 0 && failedSrc !== normalizedSrc;

  return (
    <div
      className={`flex items-center justify-center overflow-hidden bg-[#F4F5F7] ${
        dimmed ? 'opacity-60' : ''
      } ${className}`}
    >
      {shouldRenderPhoto ? (
        <img
          src={normalizedSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => {
            setFailedSrc(normalizedSrc);
            onImageError?.();
          }}
          className={`h-full w-full object-cover ${imgClassName}`}
        />
      ) : (
        <DefaultProductBoxGraphic className={boxClassName} />
      )}
    </div>
  );
}
