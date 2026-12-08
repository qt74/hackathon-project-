import { config } from './config.js';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
});
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Local (Asia/Qatar by default) clock parts for a given instant. */
export function local(d = new Date()) {
  const p = {};
  for (const { type, value } of fmt.formatToParts(d)) p[type] = value;
  const minute = Number(p.hour) * 60 + Number(p.minute);
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    month: `${p.year}-${p.month}`,
    minute,
    weekday: WD[p.weekday],
    hhmm: `${p.hour}:${p.minute}`,
  };
}
export const today = () => local().day;
export const thisMonth = () => local().month;
export const hhmm = (min) =>
  `${String(Math.floor(((min % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((min % 60) + 60) % 60).padStart(2, '0')}`;
export const parseHhmm = (s) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h > 23 || mi > 59 ? null : h * 60 + mi;
};
