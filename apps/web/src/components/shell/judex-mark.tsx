const JUDEX_MARK_VIEWBOX = '0 0 100 100';
const JUDEX_MARK_PRIMARY_PATH = 'M 50 10 A 40 40 0 1 1 10 50 H 30 A 20 20 0 0 0 50 70 Z';
const JUDEX_MARK_ACCENT_PATH = 'M 10.62 43 A 40 40 0 0 1 43 10.62 V 43 Z';

export interface JudexMarkProps {
  readonly size?: number;
  readonly className?: string;
  readonly label?: string;
}

export function JudexMark({ size = 24, className, label }: JudexMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={JUDEX_MARK_VIEWBOX}
      fill="none"
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={JUDEX_MARK_PRIMARY_PATH} className="fill-ink" />
      <path d={JUDEX_MARK_ACCENT_PATH} className="fill-accent" />
    </svg>
  );
}
