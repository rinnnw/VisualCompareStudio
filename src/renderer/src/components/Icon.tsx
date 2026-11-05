const PATHS: Record<string, string> = {
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z',
  prev: 'M15.5 5 8 12l7.5 7z M6 5h2v14H6z',
  next: 'M8.5 5 16 12l-7.5 7z M16 5h2v14h-2z',
  start: 'M6 5h2v14H6z M19 5l-9 7 9 7z',
  end: 'M16 5h2v14h-2z M5 5l9 7-9 7z',
  loop: 'M7 7h10l-2.5-2.5L16 3l5 5-5 5-1.5-1.5L17 9H7a3 3 0 0 0-3 3v1H2v-1a5 5 0 0 1 5-5zm10 10H7l2.5 2.5L8 21l-5-5 5-5 1.5 1.5L7 15h10a3 3 0 0 0 3-3v-1h2v1a5 5 0 0 1-5 5z',
  volume: 'M4 9h4l5-4v14l-5-4H4z M16 8.5a5 5 0 0 1 0 7l-1.4-1.4a3 3 0 0 0 0-4.2z',
  mute: 'M4 9h4l5-4v14l-5-4H4z M16.3 9.3l1.4-1.4L20 10.2l2.3-2.3 1.4 1.4-2.3 2.3 2.3 2.3-1.4 1.4-2.3-2.3-2.3 2.3-1.4-1.4 2.3-2.3z',
  eye: 'M12 5c5 0 9 4.5 10 7-1 2.5-5 7-10 7S3 14.5 2 12c1-2.5 5-7 10-7zm0 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  eyeOff: 'M3.3 2 22 20.7 20.7 22l-3.4-3.4A10.6 10.6 0 0 1 12 20c-5 0-9-4.5-10-7a14 14 0 0 1 4.2-5.1L2 3.3zm5.3 7.9a3.5 3.5 0 0 0 4.9 4.9zM12 5c5 0 9 4.5 10 7a13.4 13.4 0 0 1-2.8 3.9L15.4 12A3.5 3.5 0 0 0 12 8.6L9.3 5.9A10 10 0 0 1 12 5z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  close: 'M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z',
  upload: 'M11 16V7.8l-3.3 3.3-1.4-1.4L12 4l5.7 5.7-1.4 1.4L13 7.8V16zm-6 2h14v2H5z',
  grid: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
  side: 'M3 5h8v14H3zm10 0h8v14h-8z',
  slider: 'M3 5h18v14H3zm2 2v10h6V7zm8 0v10h6V7z M11.25 3h1.5v18h-1.5z',
  diff: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2v14a7 7 0 0 1 0-14z',
  fit: 'M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z',
  zoomIn: 'M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm-1 2h2v2h2v2h-2v2H9v-2H7V9h2z',
  zoomOut: 'M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM7 9h6v2H7z',
  drag: 'M8 5h2v2H8zm6 0h2v2h-2zM8 11h2v2H8zm6 0h2v2h-2zM8 17h2v2H8zm6 0h2v2h-2z',
  chart: 'M4 19h16v2H4zM5 11h3v6H5zm5.5-5h3v11h-3zM16 8h3v9h-3z',
  folder: 'M3 5h7l2 2h9v12H3zm2 4v8h14V9z',
  download: 'M11 4h2v8.2l3.3-3.3 1.4 1.4L12 16l-5.7-5.7 1.4-1.4 3.3 3.3zM5 18h14v2H5z',
  bolt: 'M13 2 4 14h6l-1 8 9-12h-6z',
  align: 'M3 3h8v2H5v6H3zm18 0v8h-2V5h-6V3zM3 21v-8h2v6h6v2zm18 0h-8v-2h6v-6h2zM9 9h6v6H9z',
  chevron: 'M7.4 9 12 13.6 16.6 9 18 10.4l-6 6-6-6z',
  pipette: 'M19.4 3.2a2.7 2.7 0 0 1 1.4 4.6l-2.5 2.5 1 1-1.4 1.4-1-1-7.6 7.6H5.5L3 21.1 2.9 21l2.4-2.5v-3.8l7.6-7.6-1-1L13.3 4.7l1 1 2.5-2.5a2.7 2.7 0 0 1 2.6-1zM7.3 15.6v1.1h1.1l7.6-7.6-1.1-1.1z',
  info: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm-1 6h2v7h-2zm0-3h2v2h-2z',
  layers: 'M12 2 2 7l10 5 10-5zM4.2 11.4 2 12.5l10 5 10-5-2.2-1.1L12 15.3zm0 5L2 17.5l10 5 10-5-2.2-1.1L12 20.3z'
}

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 16 }: { name: IconName; size?: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={PATHS[name]} fillRule="evenodd" />
    </svg>
  )
}
