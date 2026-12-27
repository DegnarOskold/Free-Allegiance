import type { FactionId } from '../types/game';

export function getFactionPortraitSvg(factionId: FactionId): string {
  switch (factionId) {
    case 'rigellian':
      return `<svg viewBox="0 0 64 64" class="portrait-svg" aria-hidden="true">
        <rect width="64" height="64" fill="#0d1b18"/>
        <path d="M12 62 C12 46 22 40 32 40 C42 40 52 46 52 62 Z" fill="#1e4d3b" stroke="#4ce07a" stroke-width="1.5"/>
        <ellipse cx="32" cy="26" rx="14" ry="16" fill="#2d6e56" stroke="#4ce07a" stroke-width="1.5"/>
        <ellipse cx="25" cy="24" rx="4.5" ry="3" fill="#b8ffd0"/>
        <ellipse cx="39" cy="24" rx="4.5" ry="3" fill="#b8ffd0"/>
        <circle cx="25" cy="24" r="1.4" fill="#0d1b18"/>
        <circle cx="39" cy="24" r="1.4" fill="#0d1b18"/>
        <path d="M26 33 Q32 36 38 33" fill="none" stroke="#9bf2b7" stroke-width="1.5"/>
        <path d="M20 14 L32 8 L44 14" fill="none" stroke="#4ce07a" stroke-width="1.4"/>
      </svg>`;
    case 'mauna':
      return `<svg viewBox="0 0 64 64" class="portrait-svg" aria-hidden="true">
        <rect width="64" height="64" fill="#1a150b"/>
        <path d="M10 62 L18 42 L46 42 L54 62 Z" fill="#5c4218" stroke="#d9a441" stroke-width="1.5"/>
        <polygon points="32,8 48,22 44,39 32,44 20,39 16,22" fill="#7a5820" stroke="#f0c05a" stroke-width="1.5"/>
        <circle cx="24" cy="24" r="3" fill="#ffe082"/>
        <circle cx="40" cy="24" r="3" fill="#ffe082"/>
        <circle cx="29" cy="19" r="1.8" fill="#ffe082"/>
        <circle cx="35" cy="19" r="1.8" fill="#ffe082"/>
        <path d="M23 36 L28 32 L32 37 L36 32 L41 36" fill="none" stroke="#ffe082" stroke-width="1.6"/>
      </svg>`;
    case 'brak':
      return `<svg viewBox="0 0 64 64" class="portrait-svg" aria-hidden="true">
        <rect width="64" height="64" fill="#1c0d0e"/>
        <path d="M8 62 L16 40 L48 40 L56 62 Z" fill="#5e2020" stroke="#ef5350" stroke-width="1.6"/>
        <polygon points="18,16 32,9 46,16 49,33 38,43 26,43 15,33" fill="#7f2b2b" stroke="#ff8a80" stroke-width="1.6"/>
        <rect x="20" y="22" width="24" height="6" rx="1" fill="#180a0a" stroke="#ef5350"/>
        <rect x="23" y="24" width="6" height="2" fill="#ff5252"/>
        <rect x="35" y="24" width="6" height="2" fill="#ff5252"/>
        <path d="M24 35 L40 35" stroke="#ffab91" stroke-width="2"/>
      </svg>`;
    case 'vexari':
      return `<svg viewBox="0 0 64 64" class="portrait-svg" aria-hidden="true">
        <rect width="64" height="64" fill="#120f1c"/>
        <path d="M12 62 C14 40 20 14 32 10 C44 14 50 40 52 62 Z" fill="#2a2240" stroke="#b085f5" stroke-width="1.5"/>
        <ellipse cx="32" cy="28" rx="10" ry="12" fill="#0d0a14"/>
        <polygon points="24,26 30,27 25,29" fill="#d8b4fe"/>
        <polygon points="40,26 34,27 39,29" fill="#d8b4fe"/>
        <circle cx="32" cy="36" r="1.6" fill="#b085f5"/>
      </svg>`;
    default:
      return `<svg viewBox="0 0 64 64" class="portrait-svg" aria-hidden="true">
        <rect width="64" height="64" fill="#0b151e"/>
        <polygon points="32,8 54,20 54,44 32,56 10,44 10,20" fill="#152c3d" stroke="#38d6d6" stroke-width="2"/>
        <polygon points="32,17 45,39 19,39" fill="none" stroke="#f0a830" stroke-width="2.2"/>
        <circle cx="32" cy="32" r="4" fill="#38d6d6"/>
      </svg>`;
  }
}
