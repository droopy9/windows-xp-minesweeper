/* ------------------------------------------------------------------ *
 * Luna icon set
 *
 * Hand-authored rather than generated: XP's icons are 32px-grid objects
 * with a fixed light source (upper-left), a warm mid-tone body and a
 * cool rim. Image models approximate that; they do not land it. Every
 * icon below is drawn on a 32x32 viewBox so it stays crisp at the three
 * sizes the shell actually uses — 16 (titlebar/taskbar), 24 (start menu)
 * and 32 (desktop).
 * ------------------------------------------------------------------ */

export interface IconProps {
  size?: number | undefined
  /** Explicitly optional-or-undefined so callers can forward a prop
   *  straight through under exactOptionalPropertyTypes. */
  className?: string | undefined
  style?: React.CSSProperties | undefined
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 32 32',
  xmlns: 'http://www.w3.org/2000/svg',
  'aria-hidden': true as const,
  focusable: 'false' as const,
})

/* -- My Computer ---------------------------------------------------- */

export function MyComputerIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="mc-screen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8fd0f5" />
          <stop offset="0.45" stopColor="#3a86d4" />
          <stop offset="1" stopColor="#12447f" />
        </linearGradient>
        <linearGradient id="mc-case" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor="#fdfcf4" />
          <stop offset="0.5" stopColor="#ded8c0" />
          <stop offset="1" stopColor="#a9a288" />
        </linearGradient>
        <linearGradient id="mc-tower" x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" stopColor="#f2eee0" />
          <stop offset="1" stopColor="#b0a98f" />
        </linearGradient>
      </defs>
      {/* monitor body */}
      <path
        d="M3.5 5.5h25a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-25a2 2 0 0 1-2-2v-14a2 2 0 0 1 2-2z"
        fill="url(#mc-case)"
        stroke="#6d6852"
        strokeWidth="1"
      />
      {/* screen */}
      <rect x="4" y="8" width="22" height="12.5" rx="1" fill="url(#mc-screen)" stroke="#2a4f78" />
      <path d="M4.6 8.6h20.8l-6.5 5.4H4.6z" fill="#fff" opacity="0.22" />
      {/* neck + foot */}
      <path d="M12.5 23.5h7l.8 3.2h-8.6z" fill="#cdc6ac" stroke="#6d6852" strokeWidth="0.9" />
      <rect x="8.5" y="26.4" width="15" height="2.6" rx="1.2" fill="url(#mc-case)" stroke="#6d6852" strokeWidth="0.9" />
      {/* tower at right of the monitor base */}
      <rect x="22" y="20" width="8.5" height="9" rx="1" fill="url(#mc-tower)" stroke="#6d6852" strokeWidth="0.9" />
      <rect x="23.4" y="21.6" width="5.6" height="1.3" rx="0.5" fill="#8f8974" />
      <rect x="23.4" y="24" width="5.6" height="0.9" rx="0.4" fill="#b8b199" />
      <circle cx="24.4" cy="27" r="0.9" fill="#5fbf3f" />
    </svg>
  )
}

/* -- Folder --------------------------------------------------------- */

export function FolderIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="fld-back" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe9a8" />
          <stop offset="1" stopColor="#f5c24b" />
        </linearGradient>
        <linearGradient id="fld-front" x1="0.1" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#ffdd80" />
          <stop offset="0.55" stopColor="#fcc63f" />
          <stop offset="1" stopColor="#e09b18" />
        </linearGradient>
      </defs>
      <path
        d="M2 8.5a1.6 1.6 0 0 1 1.6-1.6h8.1l2.6 2.9h14.1a1.6 1.6 0 0 1 1.6 1.6v3H2z"
        fill="url(#fld-back)"
        stroke="#c08a13"
        strokeWidth="0.9"
      />
      <path
        d="M2.2 12.6h27.6a1.4 1.4 0 0 1 1.38 1.65l-2.1 10.4a1.7 1.7 0 0 1-1.66 1.35H4.6a1.7 1.7 0 0 1-1.67-1.4L1.1 14.2A1.4 1.4 0 0 1 2.2 12.6z"
        fill="url(#fld-front)"
        stroke="#c08a13"
        strokeWidth="0.9"
      />
      <path d="M3.4 14.4h25.4l-.3 1.5H3.7z" fill="#fff" opacity="0.4" />
    </svg>
  )
}

/* -- My Documents (folder with a page) ------------------------------ */

export function MyDocumentsIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="doc-front" x1="0.1" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#ffdd80" />
          <stop offset="0.55" stopColor="#fcc63f" />
          <stop offset="1" stopColor="#e09b18" />
        </linearGradient>
      </defs>
      <path
        d="M2 9.5a1.6 1.6 0 0 1 1.6-1.6h8.1l2.6 2.9h13.1a1.6 1.6 0 0 1 1.6 1.6v2.2H2z"
        fill="#f5c957"
        stroke="#c08a13"
        strokeWidth="0.9"
      />
      {/* the sheet peeking above the folder front */}
      <rect x="10" y="4.5" width="13" height="12" rx="0.8" fill="#fff" stroke="#9a9a8c" strokeWidth="0.9" />
      <g fill="#7f9ec4">
        <rect x="12" y="7" width="9" height="1.1" rx="0.5" />
        <rect x="12" y="9.4" width="9" height="1.1" rx="0.5" />
        <rect x="12" y="11.8" width="6" height="1.1" rx="0.5" />
      </g>
      <path
        d="M2.2 13.8h27.6a1.4 1.4 0 0 1 1.38 1.65l-1.9 9.6a1.7 1.7 0 0 1-1.66 1.35H4.4a1.7 1.7 0 0 1-1.67-1.4L1.1 15.4A1.4 1.4 0 0 1 2.2 13.8z"
        fill="url(#doc-front)"
        stroke="#c08a13"
        strokeWidth="0.9"
      />
      <path d="M3.4 15.6h25.4l-.3 1.5H3.7z" fill="#fff" opacity="0.4" />
    </svg>
  )
}

/* -- Recycle Bin ---------------------------------------------------- */

export function RecycleBinIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="rb-body" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#cfe6f2" stopOpacity="0.95" />
          <stop offset="0.35" stopColor="#8fc3dd" stopOpacity="0.9" />
          <stop offset="0.75" stopColor="#5f9dbe" stopOpacity="0.92" />
          <stop offset="1" stopColor="#a8d2e6" stopOpacity="0.9" />
        </linearGradient>
      </defs>
      {/* bin */}
      <path
        d="M7 9.5h18l-2.1 18.2a1.6 1.6 0 0 1-1.6 1.4H10.7a1.6 1.6 0 0 1-1.6-1.4z"
        fill="url(#rb-body)"
        stroke="#4d7f9c"
        strokeWidth="0.9"
      />
      {/* ribs */}
      <g stroke="#5f9dbe" strokeWidth="0.8" opacity="0.75">
        <path d="M12.2 11.5 11.4 27" />
        <path d="M16 11.5 16 27" />
        <path d="M19.8 11.5 20.6 27" />
      </g>
      {/* lid */}
      <ellipse cx="16" cy="9.3" rx="9.6" ry="2.9" fill="#bfe0ee" stroke="#4d7f9c" strokeWidth="0.9" />
      <ellipse cx="16" cy="8.9" rx="7.4" ry="1.9" fill="#8bc0d8" opacity="0.7" />
      {/* recycle arrows */}
      <g fill="#2f7d34" transform="translate(16 18) scale(0.62) translate(-16 -18)">
        <path d="M16 8.4l3.4 5.9h-2.1v3.1h-2.6v-3.1h-2.1z" />
        <path d="M8.6 22.6l1.1-6.7 1.8 1.1 1.6-2.7 2.2 1.3-1.6 2.7 1.8 1.1z" />
        <path d="M23.4 22.6l-6.9-.4 1.1-1.8-2.7-1.6 1.3-2.2 2.7 1.6 1.1-1.8z" />
      </g>
      <path d="M8.4 11.6c1.4 1 4 1.7 7.6 1.7" stroke="#fff" strokeWidth="1.2" fill="none" opacity="0.55" />
    </svg>
  )
}

/* -- Minesweeper ---------------------------------------------------- */

export function MinesweeperIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <radialGradient id="ms-mine" cx="0.34" cy="0.3" r="0.78">
          <stop offset="0" stopColor="#7d7d7d" />
          <stop offset="0.4" stopColor="#2c2c2c" />
          <stop offset="1" stopColor="#000" />
        </radialGradient>
      </defs>
      {/* the grey field behind the mine */}
      <rect x="1.5" y="1.5" width="29" height="29" rx="1" fill="#c0c0c0" stroke="#7c7c7c" />
      <path d="M1.5 1.5h29v2h-29z" fill="#fff" opacity="0.7" />
      <g stroke="#9a9a9a" strokeWidth="1">
        <path d="M11 2v28M21 2v28M2 11h28M2 21h28" />
      </g>
      {/* spikes */}
      <g stroke="#000" strokeWidth="2.1" strokeLinecap="round">
        <path d="M16 5.5v21M5.5 16h21M8.6 8.6l14.8 14.8M23.4 8.6 8.6 23.4" />
      </g>
      <circle cx="16" cy="16" r="7.4" fill="url(#ms-mine)" />
      <circle cx="13.2" cy="13" r="2.1" fill="#fff" />
      {/* the small red flag, as on the winmine shortcut */}
      <path d="M22.5 4.2v8.4" stroke="#000" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M22.5 4.4 28.6 6.6l-6.1 2.3z" fill="#e02020" stroke="#8a1010" strokeWidth="0.7" />
    </svg>
  )
}

/* -- Internet Explorer ---------------------------------------------- */

export function InternetIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="ie-e" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#6fc4f2" />
          <stop offset="0.45" stopColor="#1f6fc4" />
          <stop offset="1" stopColor="#0b3d80" />
        </linearGradient>
        <linearGradient id="ie-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe9a0" />
          <stop offset="0.5" stopColor="#f0c33c" />
          <stop offset="1" stopColor="#c98d10" />
        </linearGradient>
      </defs>
      <text
        x="16"
        y="25.5"
        textAnchor="middle"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="26"
        fontStyle="italic"
        fontWeight="700"
        fill="url(#ie-e)"
        stroke="#08356f"
        strokeWidth="0.5"
      >
        e
      </text>
      <path
        d="M2.5 15c6-4.5 22-9 27.2-4.6 2.2 1.9-.6 5.2-4 7.4"
        fill="none"
        stroke="url(#ie-ring)"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.95"
      />
      <path
        d="M2.5 15c6-4.5 22-9 27.2-4.6"
        fill="none"
        stroke="#fff5cf"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.8"
      />
    </svg>
  )
}

/* -- Notepad -------------------------------------------------------- */

export function NotepadIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="np-page" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e4e8ee" />
        </linearGradient>
      </defs>
      <rect x="5.5" y="2.5" width="21" height="27" rx="1.2" fill="url(#np-page)" stroke="#7d8794" strokeWidth="0.9" />
      <rect x="5.5" y="2.5" width="21" height="5" rx="1.2" fill="#4f8ad8" stroke="#2f66ab" strokeWidth="0.9" />
      <rect x="7" y="4.3" width="12" height="1.5" rx="0.7" fill="#cfe2f8" />
      <g fill="#8e99a8">
        <rect x="8.5" y="11" width="15" height="1.3" rx="0.6" />
        <rect x="8.5" y="14.5" width="15" height="1.3" rx="0.6" />
        <rect x="8.5" y="18" width="15" height="1.3" rx="0.6" />
        <rect x="8.5" y="21.5" width="10" height="1.3" rx="0.6" />
      </g>
      {/* pencil */}
      <g transform="rotate(38 22 22)">
        <rect x="20.6" y="14" width="3.4" height="13" fill="#f5c23c" stroke="#a97c10" strokeWidth="0.7" />
        <path d="M20.6 27h3.4l-1.7 3.2z" fill="#f2ddb4" stroke="#a97c10" strokeWidth="0.7" />
        <path d="M21.75 29.1 22.3 30.2h-1.1z" fill="#333" />
        <rect x="20.6" y="12.4" width="3.4" height="1.8" fill="#9aa4b0" stroke="#6c7480" strokeWidth="0.6" />
      </g>
    </svg>
  )
}

/* -- Paint ---------------------------------------------------------- */

export function PaintIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="pt-pal" x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#fff4dc" />
          <stop offset="1" stopColor="#d5b483" />
        </linearGradient>
      </defs>
      <path
        d="M15 4c6.8 0 12.6 4.2 12.6 9.6 0 3.3-2.6 4.2-4.7 4.2h-2.6c-1.6 0-2.7 1-2.7 2.3 0 1 .6 1.6.6 2.5 0 1.6-1.4 2.8-3.4 2.8C8.1 25.4 3 20.6 3 14.7S8.1 4 15 4z"
        fill="url(#pt-pal)"
        stroke="#8d6d3e"
        strokeWidth="1"
      />
      <circle cx="10" cy="9.6" r="2" fill="#e02424" stroke="#8d6d3e" strokeWidth="0.5" />
      <circle cx="6.6" cy="14.6" r="2" fill="#2255cc" stroke="#8d6d3e" strokeWidth="0.5" />
      <circle cx="9.6" cy="19.6" r="2" fill="#22a03c" stroke="#8d6d3e" strokeWidth="0.5" />
      <circle cx="16" cy="8.4" r="2" fill="#f2c81e" stroke="#8d6d3e" strokeWidth="0.5" />
      <circle cx="21.4" cy="11" r="2" fill="#8b2fb0" stroke="#8d6d3e" strokeWidth="0.5" />
      {/* brush */}
      <g transform="rotate(-34 24 22)">
        <rect x="22.6" y="12" width="3" height="11" fill="#c08a3e" stroke="#7a5520" strokeWidth="0.7" />
        <rect x="22.2" y="22.6" width="3.8" height="3" fill="#b8c0c8" stroke="#7c848c" strokeWidth="0.7" />
        <path d="M22.4 25.4h3.4l-1.7 4.4z" fill="#2255cc" stroke="#143a8a" strokeWidth="0.7" />
      </g>
    </svg>
  )
}

/* -- Windows flag (Start button + logo) ----------------------------- */

export function WindowsFlagIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="wf-r" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff8a5c" />
          <stop offset="1" stopColor="#d8391b" />
        </linearGradient>
        <linearGradient id="wf-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a5e06a" />
          <stop offset="1" stopColor="#3d9c1e" />
        </linearGradient>
        <linearGradient id="wf-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7cc4ff" />
          <stop offset="1" stopColor="#1a5fc4" />
        </linearGradient>
        <linearGradient id="wf-y" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe37a" />
          <stop offset="1" stopColor="#e8a80c" />
        </linearGradient>
      </defs>
      <g transform="rotate(-9 16 16)">
        <path d="M4.5 8.5c4-1.6 7.6-2.4 11-2.6v9.4c-3.6.1-7.2.7-11 2z" fill="url(#wf-r)" />
        <path d="M17 5.9c3.6-.1 7 .4 10.5 1.4v9.2c-3.6-.9-7-1.3-10.5-1.2z" fill="url(#wf-g)" />
        <path d="M4.5 19c3.8-1.3 7.4-1.9 11-2v9.5c-3.4.2-7 1-11 2.6z" fill="url(#wf-b)" />
        <path d="M17 17c3.5-.1 6.9.3 10.5 1.2v9.2c-3.5-1-6.9-1.5-10.5-1.4z" fill="url(#wf-y)" />
      </g>
    </svg>
  )
}

/* -- Small shell glyphs --------------------------------------------- */

export function HelpIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <circle cx="16" cy="16" r="13" fill="#f2f5f8" stroke="#7d8794" strokeWidth="1.4" />
      <circle cx="16" cy="16" r="11" fill="#4f8ad8" />
      <text
        x="16"
        y="23"
        textAnchor="middle"
        fontFamily="Tahoma, sans-serif"
        fontSize="17"
        fontWeight="700"
        fill="#fff"
      >
        ?
      </text>
    </svg>
  )
}

export function SearchIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <circle cx="14" cy="13.5" r="8" fill="#cfe4f7" stroke="#2f66ab" strokeWidth="2.2" />
      <circle cx="14" cy="13.5" r="5.4" fill="#8fc3ee" opacity="0.7" />
      <path d="M19.8 19.6 28 27.5" stroke="#6b6b63" strokeWidth="4" strokeLinecap="round" />
    </svg>
  )
}

export function RunIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <rect x="3" y="7" width="26" height="18" rx="2" fill="#f4f6f8" stroke="#7d8794" strokeWidth="1.2" />
      <rect x="3" y="7" width="26" height="4.5" rx="2" fill="#4f8ad8" />
      <path d="M7 16.5l3.4 3.2L7 22.9" stroke="#222" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M12.6 22.9h7" stroke="#222" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function ShutDownIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <circle cx="16" cy="16" r="12" fill="#d84a2c" stroke="#9c2c14" strokeWidth="1.4" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="#fff" strokeWidth="2.4" strokeDasharray="38 60" transform="rotate(-70 16 16)" />
      <path d="M16 6.5v9" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}

export function LogOffIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <circle cx="16" cy="16" r="12" fill="#3d8f27" stroke="#256216" strokeWidth="1.4" />
      <circle cx="16" cy="13" r="4.2" fill="#fff" />
      <path d="M8.6 25c1.4-4.2 4.2-6.3 7.4-6.3s6 2.1 7.4 6.3z" fill="#fff" />
    </svg>
  )
}

export function VolumeIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <path d="M5 12.5h5.5L17 7v18l-6.5-5.5H5z" fill="#fff" stroke="#0e3d86" strokeWidth="1.4" strokeLinejoin="round" />
      <g stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round">
        <path d="M20.5 12c1.7 2.4 1.7 5.6 0 8" />
        <path d="M24.4 9c3 4.2 3 9.8 0 14" />
      </g>
    </svg>
  )
}

export function NetworkIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <rect x="2" y="4" width="15" height="11" rx="1.4" fill="#dfe6ee" stroke="#5b6675" strokeWidth="1.2" />
      <rect x="3.6" y="5.6" width="11.8" height="7.8" fill="#2f6fc4" />
      <rect x="15" y="17" width="15" height="11" rx="1.4" fill="#dfe6ee" stroke="#5b6675" strokeWidth="1.2" />
      <rect x="16.6" y="18.6" width="11.8" height="7.8" fill="#2f6fc4" />
      <path d="M9 15.5v3.5h13" stroke="#5b6675" strokeWidth="1.6" fill="none" />
      <circle cx="9" cy="19" r="1.8" fill="#5fbf3f" stroke="#2c6b1c" strokeWidth="0.8" />
    </svg>
  )
}

export function TextFileIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <path
        d="M7 2.5h12.5L26 9v20.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z"
        fill="#fff"
        stroke="#8c96a3"
        strokeWidth="1.1"
      />
      <path d="M19.5 2.5 26 9h-6.5z" fill="#dde4ec" stroke="#8c96a3" strokeWidth="1.1" strokeLinejoin="round" />
      <g fill="#9aa4b0">
        <rect x="9.5" y="13" width="13" height="1.4" rx="0.6" />
        <rect x="9.5" y="16.6" width="13" height="1.4" rx="0.6" />
        <rect x="9.5" y="20.2" width="13" height="1.4" rx="0.6" />
        <rect x="9.5" y="23.8" width="8" height="1.4" rx="0.6" />
      </g>
    </svg>
  )
}

/* -- Winamp --------------------------------------------------------- */

export function WinampIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="wa-body" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#4a4a4a" />
          <stop offset="0.5" stopColor="#232323" />
          <stop offset="1" stopColor="#101010" />
        </linearGradient>
        <linearGradient id="wa-bolt" x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0" stopColor="#fff08a" />
          <stop offset="0.45" stopColor="#f2b70c" />
          <stop offset="1" stopColor="#d17c05" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="28" height="28" rx="4" fill="url(#wa-body)" stroke="#000" strokeWidth="1.2" />
      <rect x="3.4" y="3.4" width="25.2" height="12" rx="3" fill="#fff" opacity="0.07" />
      <path
        d="M18.6 4.5 9.5 18.2h5.3l-1.9 9.6 9.6-14.3h-5.6z"
        fill="url(#wa-bolt)"
        stroke="#8a5200"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/* -- Picture / image file ------------------------------------------- */

export function PictureIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="pic-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#67b6f0" />
          <stop offset="1" stopColor="#c6e6fb" />
        </linearGradient>
      </defs>
      <rect x="2.5" y="5.5" width="27" height="21" rx="1.6" fill="#fff" stroke="#7d8794" strokeWidth="1.2" />
      <rect x="4.5" y="7.5" width="23" height="17" fill="url(#pic-sky)" />
      <circle cx="10" cy="12" r="2.6" fill="#ffe066" stroke="#e0a800" strokeWidth="0.6" />
      <path d="M4.5 24.5 12 15l5.5 6 3.5-3.8 6 7.3z" fill="#3f9a3f" />
      <path d="M4.5 24.5 12 15l5.5 6z" fill="#57b657" />
    </svg>
  )
}

/* -- ICQ flower ----------------------------------------------------- */

export function IcqIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <radialGradient id="icq-c" cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#9bf06a" />
          <stop offset="0.6" stopColor="#3fae1e" />
          <stop offset="1" stopColor="#237a0d" />
        </radialGradient>
      </defs>
      {/* Five petals plus the antenna, as on the classic flower. */}
      <g fill="url(#icq-c)" stroke="#1d6b0a" strokeWidth="0.8">
        <ellipse cx="16" cy="10.5" rx="4.6" ry="5.2" />
        <ellipse cx="9.6" cy="15.6" rx="5.1" ry="4.5" />
        <ellipse cx="22.4" cy="15.6" rx="5.1" ry="4.5" />
        <ellipse cx="12" cy="22.6" rx="4.6" ry="4.8" />
        <ellipse cx="20" cy="22.6" rx="4.6" ry="4.8" />
      </g>
      <circle cx="16" cy="17" r="4.3" fill="#d6f5b8" stroke="#1d6b0a" strokeWidth="0.8" />
      <circle cx="16" cy="17" r="2" fill="#e34a1e" />
      <path d="M24.5 8.5 28.5 4" stroke="#1d6b0a" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="29" cy="3.4" r="2" fill="#e34a1e" stroke="#8a2a10" strokeWidth="0.7" />
    </svg>
  )
}

/* -- 3D Pinball ----------------------------------------------------- */

export function PinballIcon({ size = 32, className, style }: IconProps) {
  return (
    <svg {...base(size)} className={className} style={style}>
      <defs>
        <linearGradient id="pb-table" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#2a5bd7" />
          <stop offset="0.5" stopColor="#123a9c" />
          <stop offset="1" stopColor="#071c52" />
        </linearGradient>
        <linearGradient id="pb-rail" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#b9c8e8" />
          <stop offset="1" stopColor="#5b6a92" />
        </linearGradient>
        <radialGradient id="pb-ball" cx="0.34" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#cdd6e6" />
          <stop offset="1" stopColor="#5c667f" />
        </radialGradient>
      </defs>
      {/* Cabinet, seen slightly from above like the real table. */}
      <path
        d="M7 2.5h18a2.5 2.5 0 0 1 2.5 2.5v22a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 27V5A2.5 2.5 0 0 1 7 2.5z"
        fill="url(#pb-table)"
        stroke="#04102f"
        strokeWidth="1.2"
      />
      {/* Horseshoe lane over the top. */}
      <path
        d="M9 13a7 7 0 0 1 14 0"
        fill="none"
        stroke="url(#pb-rail)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Launch lane. */}
      <path d="M24.6 9v16" stroke="url(#pb-rail)" strokeWidth="1.4" strokeLinecap="round" />
      {/* Bumpers. */}
      <circle cx="12" cy="15.5" r="2.4" fill="#4fe3ff" stroke="#0a3d5c" strokeWidth="0.8" />
      <circle cx="18.5" cy="14" r="2.4" fill="#ff5ec7" stroke="#5c1042" strokeWidth="0.8" />
      {/* Flippers. */}
      <path
        d="M9.5 23.5 14 25.6M22 23.5 17.5 25.6"
        stroke="#e8433a"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Ball. */}
      <circle cx="14.6" cy="19.6" r="2.6" fill="url(#pb-ball)" stroke="#2b3350" strokeWidth="0.6" />
    </svg>
  )
}

/* -- Icon registry — apps and shortcuts refer to icons by name ------- */

export const ICONS = {
  myComputer: MyComputerIcon,
  folder: FolderIcon,
  myDocuments: MyDocumentsIcon,
  recycleBin: RecycleBinIcon,
  minesweeper: MinesweeperIcon,
  internet: InternetIcon,
  notepad: NotepadIcon,
  paint: PaintIcon,
  windowsFlag: WindowsFlagIcon,
  help: HelpIcon,
  search: SearchIcon,
  run: RunIcon,
  shutDown: ShutDownIcon,
  logOff: LogOffIcon,
  volume: VolumeIcon,
  network: NetworkIcon,
  textFile: TextFileIcon,
  winamp: WinampIcon,
  picture: PictureIcon,
  icq: IcqIcon,
  pinball: PinballIcon,
} as const

export type IconName = keyof typeof ICONS

export function Icon({
  name,
  size = 32,
  className,
  style,
}: IconProps & { name: IconName }) {
  const Cmp = ICONS[name]
  return <Cmp size={size} className={className} style={style} />
}
