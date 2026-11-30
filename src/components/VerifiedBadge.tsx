import type { VerifiedBadgeColor } from '../types';

interface VerifiedBadgeProps {
  size?: 'sm' | 'md' | 'lg';
  color?: VerifiedBadgeColor | null;
  className?: string;
}

export function VerifiedBadge({ size = 'md', color = 'blue', className = '' }: VerifiedBadgeProps) {
  const dim =
    size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-[18px] w-[18px]';

  const effColor = color || 'blue';
  const fillColor =
    effColor === 'gold' ? '#D4AF37' : effColor === 'red' ? '#EF4444' : '#1D9BF0';

  const titleText =
    effColor === 'gold'
      ? 'Gold Verified (VeriBox Executive)'
      : effColor === 'red'
        ? 'Red Verified (VeriBox VIP Authenticated)'
        : 'Verified Account (VeriBox Verified)';

  return (
    <span
      data-blue-badge="true"
      className={`inline-flex shrink-0 items-center justify-center align-middle ${className}`}
      title={titleText}
      aria-label="Verified account"
    >
      <svg
        viewBox="0 0 24 24"
        className={dim}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34Z"
          fill={fillColor}
        />
        <path
          d="M10.54 15.88 7.36 12.7a.9.9 0 0 1 1.27-1.27l1.91 1.91 4.82-4.82a.9.9 0 1 1 1.27 1.27l-5.45 5.45a.9.9 0 0 1-1.28 0Z"
          fill="#FFFFFF"
        />
      </svg>
    </span>
  );
}
