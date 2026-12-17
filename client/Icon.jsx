const paths = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  image: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M3 16l5-5 5 5 3-3 5 5 M15 7h.01',
  plus: 'M12 5v14 M5 12h14',
  search: 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  upload: 'M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5',
  check: 'M5 12l4 4L19 6',
  pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  close: 'M6 6l12 12 M6 18L18 6',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  team: 'M3 20v-2a5 5 0 0 1 10 0v2 M11 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z M16 4a3 3 0 0 1 0 6 M17 14a4 4 0 0 1 4 4v2',
  logs: 'M5 3h14v18H5z M8 7h8 M8 12h8 M8 17h5',
  logout: 'M9 4H4v16h5 M10 12h11 M17 8l4 4-4 4',
  chevron: 'M9 5l7 7-7 7',
  panel: 'M4 4h16v16H4z M9 4v16',
  crop: 'M6 2v16h16 M2 6h16v16',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z M9 4v14 M15 6v14',
  chart: 'M3 20h18 M6 20v-8 M11 20V5 M16 20v-11',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
};
export function Icon({name, ...props}) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name] || paths.image}/></svg>;
}
