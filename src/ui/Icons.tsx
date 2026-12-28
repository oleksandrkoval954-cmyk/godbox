import type { CSSProperties, ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  // ---------- tools ----------
  inspect: <path d="M5 3l14.5 8.2-6.2 1.5L10.8 19z" />,
  up: (
    <>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 20h16" />
    </>
  ),
  down: (
    <>
      <path d="M12 4v12M7 11l5 5 5-5" />
      <path d="M4 20h16" />
    </>
  ),
  water: (
    <>
      <path d="M12 3c3.4 4.4 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 2.6-6.6 6-11z" />
      <path d="M9.3 14.5c.4 1.6 1.4 2.4 2.9 2.6" />
    </>
  ),
  sand: (
    <>
      <path d="M2.5 19.5c2.6-4.6 5.4-4.6 8 0" />
      <path d="M10.5 19.5c3-6.5 7-8 11.5 0" />
      <path d="M2 21.5h20" />
      <circle cx="17.5" cy="6.5" r="2.6" />
      <path d="M17.5 1.8v1M22.2 6.5h-1M20.8 3.2l-.7.7M20.8 9.8l-.7-.7" />
    </>
  ),
  grass: (
    <>
      <path d="M12 21v-9" />
      <path d="M12 13.5c0-4.2-3-6.4-7.2-6.2 0 4.1 3 6.2 7.2 6.2z" />
      <path d="M12 13.5c0-4.2 3-6.4 7.2-6.2 0 4.1-3 6.2-7.2 6.2z" />
      <path d="M12 11c0-3.2 1.4-5.2 3.4-6.6" />
      <path d="M5 21h14" />
    </>
  ),
  hills: (
    <>
      <path d="M2 19l6.5-9.5 4.2 6.2 2.8-3.8L22 19z" />
      <path d="M2 21.5h20" />
      <path d="M7.2 12.2l1.3 1.5 1.5-1.4" />
    </>
  ),
  mountain: (
    <>
      <path d="M2 20l7.5-14 4.6 7.6 2.4-3.6L22 20z" />
      <path d="M2 21.5h20" />
      <path d="M7.6 11.6l1.9 1.7 1.8-1.9" />
    </>
  ),
  tree: (
    <>
      <path d="M12 3l4.6 6.2h-2.9l4 6H6.3l4-6H7.4z" />
      <path d="M12 15.2V21" />
    </>
  ),
  flower: (
    <>
      <circle cx="12" cy="5.6" r="2.5" />
      <circle cx="15.9" cy="8.4" r="2.5" />
      <circle cx="14.4" cy="12.8" r="2.5" />
      <circle cx="9.6" cy="12.8" r="2.5" />
      <circle cx="8.1" cy="8.4" r="2.5" />
      <circle cx="12" cy="9.4" r="1.7" fill="currentColor" stroke="none" />
      <path d="M12 15.4V21" />
      <path d="M12 18.4c1.8 0 3-1 3.4-2.6" />
    </>
  ),
  lava: (
    <>
      <path d="M12 2.5c1.5 1.9 2.6 3.1 2.6 4.7a2.6 2.6 0 0 1-5.2 0c0-1.6 1.1-2.8 2.6-4.7z" />
      <path d="M2.5 13c2.8 0 2.8 1.8 5.6 1.8s2.8-1.8 5.6-1.8 2.8 1.8 5.6 1.8 2.2-1 3.2-1.4" />
      <path d="M2.5 19c2.8 0 2.8 1.8 5.6 1.8s2.8-1.8 5.6-1.8 2.8 1.8 5.6 1.8 2.2-1 3.2-1.4" />
    </>
  ),
  wolf: (
    <>
      <path d="M5 3.5l3.2 4.2h7.6L19 3.5l-1 7.4-2.6 4.6L12 20l-3.4-4.5L6 10.9z" />
      <path d="M9.6 10.4h.01M14.4 10.4h.01" strokeWidth="2.4" />
      <path d="M12 13.2v3.4" />
      <path d="M10.2 16.6l1.8 1 1.8-1" />
    </>
  ),
  bear: (
    <>
      <circle cx="6.4" cy="6.6" r="2.6" />
      <circle cx="17.6" cy="6.6" r="2.6" />
      <circle cx="12" cy="13" r="7" />
      <ellipse cx="12" cy="15.6" rx="2.8" ry="2.2" />
      <path d="M10.3 10.2h.01M13.7 10.2h.01" strokeWidth="2.4" />
      <path d="M12 14.4v1" />
    </>
  ),
  deer: (
    <>
      <path d="M9 7.5L5.6 3.2M9 7.5l-3.4.4M9 7.5l.4-4.2M15 7.5l3.4-4.3M15 7.5l3.4.4M15 7.5l-.4-4.2" />
      <path d="M8.4 8.6h7.2l1.2 4.6-2.4 5.8h-4.8l-2.4-5.8z" />
      <path d="M10.3 12h.01M13.7 12h.01" strokeWidth="2.4" />
      <path d="M12 15v1.6" />
    </>
  ),
  rabbit: (
    <>
      <path d="M9.3 9.5C7.2 6.8 7 2.6 9.1 2.4c1.6-.2 2.4 3.2 2 6.6" />
      <path d="M14.7 9.5c2.1-2.7 2.3-6.9.2-7.1-1.6-.2-2.4 3.2-2 6.6" />
      <circle cx="12" cy="14" r="5.4" />
      <path d="M10.1 13.4h.01M13.9 13.4h.01" strokeWidth="2.4" />
      <path d="M12 15.6l-.9 1h1.8z" fill="currentColor" stroke="none" />
    </>
  ),
  horse: (
    <>
      <path d="M5 21c-.2-5 .6-8 2.6-10.2L10 5.6l3.2 1.1 1 3 3.8 2 2 4.2-2.6 2.2-2.8-1.8-2 4.7" />
      <path d="M10 5.6L8.2 4l.6 2.8" />
      <path d="M14.6 11.2h.01" strokeWidth="2.4" />
      <path d="M17 14.5l2.4.6" />
    </>
  ),
  sheep: (
    <>
      <circle cx="9" cy="10.6" r="3.4" />
      <circle cx="13" cy="8.6" r="3.6" />
      <circle cx="16.6" cy="11.2" r="3.2" />
      <circle cx="12.4" cy="12.6" r="3.4" />
      <path d="M7.2 17.4v3.2M12 17.4v3.2M16.6 17.4v3.2" />
      <circle cx="5.8" cy="12.6" r="2.2" fill="currentColor" stroke="none" />
    </>
  ),
  human: (
    <>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.6 20.4c.9-4.2 3.8-6.4 7.4-6.4s6.5 2.2 7.4 6.4" />
    </>
  ),
  elf: (
    <>
      <circle cx="12" cy="8.4" r="3.6" />
      <path d="M15.3 8l4.6-2.8-1.7 4.4" />
      <path d="M8.7 8L4.1 5.2l1.7 4.4" />
      <path d="M4.8 20.4c.9-4 3.7-6.2 7.2-6.2s6.3 2.2 7.2 6.2" />
    </>
  ),
  dwarf: (
    <>
      <path d="M8.3 8.6a3.7 3.7 0 0 1 7.4 0" />
      <path d="M8.3 8.6v1.2M15.7 8.6v1.2" />
      <path d="M8.6 11.8l3.4 6.4 3.4-6.4" />
      <path d="M10.4 13.4l.4 3.4M13.6 13.4l-.4 3.4" />
      <path d="M4.8 20.6c.9-2.6 3.6-4.2 7.2-4.2s6.3 1.6 7.2 4.2" />
    </>
  ),
  orc: (
    <>
      <circle cx="12" cy="8.6" r="3.7" />
      <path d="M10 7.4l1.8.8M14 7.4l-1.8.8" />
      <path d="M10 11.2l-.7 2.6M14 11.2l.7 2.6" />
      <path d="M4.6 20.4c.9-4.2 3.8-6.2 7.4-6.2s6.5 2 7.4 6.2" />
    </>
  ),
  rain: (
    <>
      <path d="M7.2 15.2a4 4 0 0 1-.6-7.9 5.4 5.4 0 0 1 10.4 1.3 3.4 3.4 0 0 1 .2 6.6z" />
      <path d="M8.4 18l-1 2.8M12 18l-1 2.8M15.6 18l-1 2.8" />
    </>
  ),
  snow: (
    <>
      <path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8" />
      <path d="M9.6 4.6L12 6.4l2.4-1.8M9.6 19.4L12 17.6l2.4 1.8M4.9 12l2.6-.6-.8-2.5M19.1 12l-2.6-.6.8-2.5" />
    </>
  ),
  storm: (
    <>
      <path d="M7 13.6A3.8 3.8 0 0 1 6.4 6a5.2 5.2 0 0 1 10 1.2A3.3 3.3 0 0 1 16.2 13.6z" />
      <path d="M12.8 12.6l-3 4.6h2.8l-1.3 4.6 4.4-5.6h-2.8l1.3-3.6z" fill="currentColor" stroke="none" />
    </>
  ),
  fog: (
    <>
      <path d="M4 6.5h12M4 11h16M4 15.5h9M7.5 20h10" />
    </>
  ),
  wind: (
    <>
      <path d="M3 8h10.4a2.6 2.6 0 1 0-2.5-3.3" />
      <path d="M3 12.2h15.2a2.6 2.6 0 1 1-2.5 3.3" />
      <path d="M3 16.4h7.6a2.3 2.3 0 1 1-2.2 2.9" />
    </>
  ),
  lightning: (
    <>
      <path d="M13.2 2L4.4 13.6h6.4L9.4 22l9.2-12.4h-6.4z" fill="currentColor" stroke="none" />
    </>
  ),
  fire: (
    <>
      <path d="M12 22c4 0 6.6-2.8 6.6-6.4 0-2.6-1.4-4.6-3-6.2-.4 1.4-1.2 2.2-2.2 2.8.3-3.3-1-6.6-3.6-9.4-.4 3.5-2.4 5.3-4 7.6C4.6 12.5 4 14.5 4 16 4 19.4 7.6 22 12 22z" />
      <path d="M12 21.6c1.8 0 3-1.4 3-3 0-1.6-1.5-2.6-3-4.5-1.5 1.9-3 2.9-3 4.5 0 1.6 1.2 3 3 3z" fill="currentColor" stroke="none" opacity="0.55" />
    </>
  ),
  meteor: (
    <>
      <circle cx="16.6" cy="7.4" r="3.6" fill="currentColor" stroke="none" />
      <path d="M13.6 10.6L3.4 20.8M10.2 11.4L5 16.6M15 15L10 20" />
      <path d="M18.2 5.8l1.4-1.4M14.6 5.2l.4-2" />
    </>
  ),
  volcano: (
    <>
      <path d="M2.4 20.5l6.2-10.2h6.8l6.2 10.2z" />
      <path d="M9.4 10.3c.9 1.5 1.9-1 2.9 0s1.9 1.3 2.9-.2" />
      <path d="M12 7.2c-1-1.4.6-2.3.1-3.8M9.4 6.6c-.8-1 .2-1.9-.2-2.9M14.6 6.6c-.6-1 .4-1.9 0-2.9" />
      <path d="M11 12.4l1 4.2 1.4-3 1 4.6" />
    </>
  ),
  earthquake: (
    <>
      <path d="M2 20.5h20" />
      <path d="M12.4 3l-3 5 3.8 3-2.8 4 2 5.5" />
      <path d="M5.4 9.6L3.2 11.6l2.2 2M18.6 9.6l2.2 2-2.2 2" />
    </>
  ),
  bless: (
    <>
      <path d="M11 2.6l2 5.9 5.9 2-5.9 2-2 5.9-2-5.9-5.9-2 5.9-2z" />
      <path d="M18.6 15.2l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" />
    </>
  ),
  temp: (
    <>
      <path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z" />
      <path d="M12 9.4v5.8" />
      <path d="M16.4 6h2M16.4 9h1.4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.2l3.2 2" />
    </>
  ),
  speed: (
    <>
      <path d="M4.5 5.5l6.5 6.5-6.5 6.5" />
      <path d="M12.5 5.5l6.5 6.5-6.5 6.5" />
    </>
  ),
  climate: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
    </>
  ),
  // ---------- ui ----------
  pause: (
    <>
      <rect x="6.5" y="5" width="3.8" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.7" y="5" width="3.8" height="14" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  play: <path d="M7.5 4.6l12 7.4-12 7.4z" fill="currentColor" stroke="none" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 14.6a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.88z" />
    </>
  ),
  save: (
    <>
      <path d="M5 3.5h11l3 3V19a1.8 1.8 0 0 1-1.8 1.8H5A1.8 1.8 0 0 1 3.2 19V5.3A1.8 1.8 0 0 1 5 3.5z" />
      <path d="M7.2 3.5v5h8v-5" />
      <path d="M7 20.8v-7.2h10v7.2" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.2 9.1a2.9 2.9 0 1 1 4.4 2.5c-1 .6-1.6 1.2-1.6 2.6" />
      <circle cx="12" cy="17.3" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  flag: <path d="M6 21V4m0 0h11.5l-2.4 3.9 2.4 3.9H6" />,
  world: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c3.2 3.2 3.2 14.8 0 18M12 3c-3.2 3.2-3.2 14.8 0 18" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  camera: (
    <>
      <path d="M4 7.6h3l1.5-2.2h7L17 7.6h3a1.4 1.4 0 0 1 1.4 1.4v9.2a1.4 1.4 0 0 1-1.4 1.4H4a1.4 1.4 0 0 1-1.4-1.4V9A1.4 1.4 0 0 1 4 7.6z" />
      <circle cx="12" cy="13.4" r="3.3" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.6-6.6 10-6.6S22 12 22 12s-3.6 6.6-10 6.6S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  circle: <circle cx="12" cy="12" r="7.5" />,
  square: <rect x="4.5" y="4.5" width="15" height="15" rx="2.5" />,
  minus: <path d="M5 12h14" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: (
    <>
      <path d="M4 7h16M9.2 7V4h5.6v3" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v5.6M14 11v5.6" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12M7 10l5 5 5-5" />
      <path d="M4 20h16" />
    </>
  ),
  upload: (
    <>
      <path d="M12 21V9M7 14l5-5 5 5" />
      <path d="M4 4h16" />
    </>
  ),
  shuffle: (
    <>
      <path d="M3 7h3.4c4.6 0 6.6 10 11.2 10H21" />
      <path d="M3 17h3.4c1.2 0 2.2-.6 3.1-1.6M21 7h-3.4c-1.2 0-2.2.6-3.1 1.6" />
      <path d="M17.2 4l3.8 3-3.8 3M17.2 14l3.8 3-3.8 3" />
    </>
  ),
  book: (
    <>
      <path d="M4.5 5.2A2.2 2.2 0 0 1 6.7 3H19.5v15.6H6.7a2.2 2.2 0 0 0-2.2 2.2z" />
      <path d="M4.5 19.2a2.2 2.2 0 0 1 2.2-2.2h12.8" />
      <path d="M8.4 7.2h6.6M8.4 10.6h4.6" />
    </>
  ),
  crown: (
    <>
      <path d="M3 8l4.6 4L12 5.2 16.4 12 21 8l-1.9 11H4.9z" />
      <path d="M5 16.4h14" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.3" />
      <path d="M2.6 20c0-3.6 2.9-6 6.4-6s6.4 2.4 6.4 6" />
      <path d="M16 5.2a3 3 0 0 1 0 5.8M18.3 14.4c1.9.9 3 3 3 5.6" />
    </>
  ),
  paw: (
    <>
      <ellipse cx="6" cy="9.4" rx="1.7" ry="2.1" />
      <ellipse cx="10" cy="5.6" rx="1.7" ry="2.2" />
      <ellipse cx="14" cy="5.6" rx="1.7" ry="2.2" />
      <ellipse cx="18" cy="9.4" rx="1.7" ry="2.1" />
      <path d="M12 11.2c-2.7 0-5.2 3.3-5.2 5.8 0 1.8 1.4 2.9 3 2.9 1 0 1.5-.4 2.2-.4s1.2.4 2.2.4c1.6 0 3-1.1 3-2.9 0-2.5-2.5-5.8-5.2-5.8z" />
    </>
  ),
  users2: <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" />,
  leaf: (
    <>
      <path d="M5 19c0-8 5-14 14-14 0 9-6 14-14 14z" />
      <path d="M5 19c3-5 6-8 10-10" />
    </>
  ),
  sword: (
    <>
      <path d="M4.5 3.5l3.6.8 10.4 10.4-2.8 2.8L5.3 7.1z" />
      <path d="M19.5 3.5l-3.6.8L5.5 14.7l2.8 2.8L18.7 7.1z" />
      <path d="M5 16l3 3M19 16l-3 3" />
    </>
  ),
  heart: (
    <path d="M12 20.5S3.5 15.4 3.5 9.4A4.6 4.6 0 0 1 12 6.4a4.6 4.6 0 0 1 8.5 3c0 6-8.5 11.1-8.5 11.1z" />
  ),
  dot: <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />,
  star: <path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z" />,
  shield: <path d="M12 3l8 3.2v5.6c0 4.6-3.3 7.9-8 9.4-4.7-1.5-8-4.8-8-9.4V6.2z" />,
  coins: (
    <>
      <ellipse cx="12" cy="6.5" rx="7" ry="2.8" />
      <path d="M5 6.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5" />
      <path d="M5 11.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5" />
    </>
  ),
  // ---------- logo ----------
  logo: (
    <>
      <path d="M12 2.2l8.6 5v9.6l-8.6 5-8.6-5V7.2z" fill="url(#gb-gold)" stroke="none" />
      <path d="M12 6.2l5 2.9v5.8l-5 2.9-5-2.9V9.1z" fill="#0d1526" stroke="none" />
      <circle cx="12" cy="12" r="2.1" fill="#ffd97a" stroke="none" />
    </>
  ),
};

export type IconName = keyof typeof P | string;

export function Icon({ name, size = 20, className, style, strokeWidth = 1.7 }: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
  strokeWidth?: number;
}) {
  const content = P[name] || P.dot;
  const isLogo = name === 'logo';
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {isLogo && (
        <defs>
          <linearGradient id="gb-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffe08a" />
            <stop offset="1" stopColor="#f59e0b" />
          </linearGradient>
        </defs>
      )}
      {content}
    </svg>
  );
}
