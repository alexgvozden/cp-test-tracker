import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 20, ...rest }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    ...rest,
  };
}

export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#b5542f" />
      <path d="M31.5 11.5c-6.5 2.2-11.3 7.4-12.8 14.6l-1.1 5.2 5.2-1.1c7.2-1.5 12.4-6.3 14.6-12.8-2.3.4-4.2 1.2-5.9 2.4" fill="none" stroke="#fff8ee" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15.5 36.5l10-10" stroke="#fff8ee" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="17.4" cy="31.2" r="1.5" fill="#fff8ee" />
    </svg>
  );
}

export function IconToday(p: IconProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
    </svg>
  );
}

export function IconWeek(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8.5 5v15M13 5v15M17.5 5v15" />
    </svg>
  );
}

export function IconProjects(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h3.2l2 2.2h5.8A2.5 2.5 0 0 1 20 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z" />
      <path d="M4 11.5h16" />
    </svg>
  );
}

export function IconClients(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 20c.7-3.4 3.7-5.4 8-5.4s7.3 2 8 5.4" />
      <circle cx="12" cy="8.5" r="3.5" />
    </svg>
  );
}

export function IconInvoices(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M6 3.5h12v17l-2.2-1.4-1.9 1.4-1.9-1.4-1.9 1.4-1.3-1.4L6 20.5z" />
      <path d="M9 8.5h6M9 12h6M9 15.5h4" />
    </svg>
  );
}

export function IconTeam(p: IconProps) {
  return (
    <svg {...base(p)}>
      <circle cx="9" cy="9" r="3.2" />
      <path d="M3.5 19.5c.5-2.8 2.6-4.5 5.5-4.5s5 1.7 5.5 4.5" />
      <circle cx="16.5" cy="9.5" r="2.4" />
      <path d="M16 15c2.2.1 3.9 1.5 4.5 4" />
    </svg>
  );
}

export function IconSettings(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="17" r="2" />
    </svg>
  );
}

export function IconMail(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <path d="M4.5 7.5l7.5 6 7.5-6" />
    </svg>
  );
}

export function IconPlay(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconStop(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconLock(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="5.5" y="10.5" width="13" height="9" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </svg>
  );
}

export function IconPlus(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconArrowLeft(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}

export function IconChevronLeft(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

export function IconChevronRight(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

export function IconPrint(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2" />
      <rect x="7" y="14" width="10" height="6.5" rx="1" />
    </svg>
  );
}

export function IconCheck(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** Small warm illustration of a desk with a lamp and sketches, used on the sign-in page. */
export function DeskIllustration() {
  return (
    <svg viewBox="0 0 360 200" className="desk-art" role="img" aria-label="A studio desk with a lamp, sketchbook and cup of tea">
      <rect x="0" y="156" width="360" height="10" rx="4" fill="#e9d9c2" />
      <rect x="20" y="166" width="12" height="34" rx="3" fill="#d9c4a6" />
      <rect x="328" y="166" width="12" height="34" rx="3" fill="#d9c4a6" />
      {/* lamp */}
      <rect x="96" y="118" width="44" height="8" rx="4" fill="#5d7d63" />
      <path d="M118 118V72c0-16 12-28 28-28" fill="none" stroke="#5d7d63" strokeWidth="5" strokeLinecap="round" />
      <path d="M128 44h40l14 30h-64z" fill="#d7a13c" />
      <path d="M140 74l6 26M168 74l-4 24" stroke="#f2c66d" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5" />
      {/* sketchbook */}
      <rect x="164" y="128" width="112" height="28" rx="4" fill="#fffdf9" stroke="#d9c4a6" strokeWidth="2" />
      <path d="M178 140h52M178 147h32" stroke="#c8b494" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="238" y="134" width="24" height="16" rx="2" fill="#e7b9a4" />
      <rect x="243" y="139" width="14" height="6" rx="1" fill="#b5542f" />
      {/* pencil */}
      <path d="M160 118l48-16 4 10-48 16z" fill="#b5542f" />
      <path d="M160 118l-12 4 8 6z" fill="#f1d9b5" />
      {/* cup */}
      <rect x="288" y="130" width="30" height="26" rx="5" fill="#fffdf9" stroke="#d9c4a6" strokeWidth="2" />
      <path d="M318 136h6a7 7 0 0 1 0 14h-6" fill="none" stroke="#d9c4a6" strokeWidth="2.5" />
      <path d="M298 124c0-4 4-4 4-8M306 124c0-4 4-4 4-8" stroke="#c8b494" strokeWidth="2" strokeLinecap="round" fill="none" />
      {/* plant */}
      <rect x="44" y="132" width="26" height="24" rx="4" fill="#b5542f" />
      <path d="M57 132c-6-14-16-18-20-16 2 8 8 14 20 16zm0 0c6-16 14-24 22-24-2 12-8 20-22 24zm0 0c0-12 2-22 8-30" fill="none" stroke="#5d7d63" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function EmptySketch({ label }: { label: string }) {
  return (
    <div className="empty">
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        <rect x="18" y="16" width="84" height="52" rx="6" fill="#fffdf9" stroke="#d9c4a6" strokeWidth="2" />
        <path d="M30 32h34M30 42h48M30 52h26" stroke="#d9c4a6" strokeWidth="3" strokeLinecap="round" />
        <circle cx="90" cy="56" r="12" fill="#f2e3cf" />
        <path d="M85 56l4 4 7-8" fill="none" stroke="#b5542f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p>{label}</p>
    </div>
  );
}
