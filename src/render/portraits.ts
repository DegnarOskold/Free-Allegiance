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
    case 'krellian':
      return `<svg viewBox="0 0 64 64" class="portrait-svg" aria-hidden="true">
        <rect width="64" height="64" fill="#1b120b"/>
        <path d="M8 62 L14 40 L50 40 L56 62 Z" fill="#4f331d" stroke="#fb923c" stroke-width="1.6"/>
        <polygon points="18,14 46,14 50,36 40,44 24,44 14,36" fill="#6b4423" stroke="#fed7aa" stroke-width="1.6"/>
        <rect x="20" y="21" width="24" height="7" fill="#1c1108" stroke="#fb923c"/>
        <line x1="22" y1="24.5" x2="42" y2="24.5" stroke="#fdba74" stroke-width="2.4"/>
        <path d="M24 35 L28 38 L36 38 L40 35" fill="none" stroke="#fb923c" stroke-width="1.8"/>
      </svg>`;
    case 'zephyri':
      return `<svg viewBox="0 0 64 64" class="portrait-svg" aria-hidden="true">
        <rect width="64" height="64" fill="#091a1a"/>
        <path d="M12 62 C14 44 22 39 32 39 C42 39 50 44 52 62 Z" fill="#134e4a" stroke="#2dd4bf" stroke-width="1.5"/>
        <path d="M32 7 C44 11 47 26 42 38 C38 44 26 44 22 38 C17 26 20 11 32 7 Z" fill="#0f766e" stroke="#99f6e4" stroke-width="1.5"/>
        <ellipse cx="25" cy="25" rx="3.2" ry="5" fill="#99f6e4"/>
        <ellipse cx="39" cy="25" rx="3.2" ry="5" fill="#99f6e4"/>
        <circle cx="32" cy="17" r="2.2" fill="#5eead4"/>
        <path d="M27 34 Q32 37 37 34" fill="none" stroke="#99f6e4" stroke-width="1.4"/>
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
