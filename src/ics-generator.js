/**
 * ICS Generator — Web Slinger Reminders
 *
 * Generates a standards-compliant iCalendar (.ics) file from parsed timetable data.
 * Each class becomes a weekly recurring VEVENT with a VALARM 10 minutes before.
 *
 * RFC 5545 compliance:
 *   - Lines folded at 75 octets (CRLF + SPACE)
 *   - VTIMEZONE block for Asia/Kolkata (IST, UTC+05:30)
 *   - RRULE:FREQ=WEEKLY — one event entry covers the entire semester
 *   - VALARM TRIGGER:-PT10M for native OS alarm
 *
 * No dependencies — pure vanilla JS.
 */

/* ── Constants ── */
const PROD_ID      = '-//Web Slinger Reminders//THWIP 1.0//EN';
const CAL_NAME     = 'Web Slinger \u2014 5th Sem Schedule';
const TIMEZONE     = 'Asia/Kolkata';

// Semester window: Aug 3 2026 (first day) → Nov 30 2026 (last day)
// Adjust UNTIL if your college extends the semester.
const SEMESTER_START_DATE = '2026-08-03';   // ISO date string
const SEMESTER_UNTIL      = '20261130';      // RRULE UNTIL (YYYYMMDD)

// Each slot is 55 minutes (9:00–9:55 AM, 10:00–10:55 AM, etc.)
const SLOT_DURATION_MINUTES = 55;

// JS getDay() → iCal BYDAY string (0=Sun is excluded as no classes)
const DAY_TO_BYDAY = { 1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR' };

/* ── Tiny utilities ── */

function pad(n, len = 2) {
  return String(n).padStart(len, '0');
}

/**
 * Escape special characters for iCal property values.
 * RFC 5545 §3.3.11: backslash, semicolon, comma, newline
 */
function esc(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n|\r\n/g, '\\n')
    .replace(/\r/g, '\\n');
}

/**
 * Fold a long iCal content line at 75 octets per RFC 5545 §3.1.
 * Folded lines are separated by CRLF followed by a single SPACE or TAB.
 */
function fold(line) {
  // Fast-path for short lines
  if (line.length <= 75) return line;
  const result = [];
  let remaining = line;
  while (remaining.length > 75) {
    result.push(remaining.slice(0, 75));
    remaining = ' ' + remaining.slice(75);
  }
  result.push(remaining);
  return result.join('\r\n');
}

/**
 * Format a local datetime as iCal DTSTART/DTEND value string (no Z suffix = local time).
 * Returns: YYYYMMDDTHHMMSS
 */
function fmtLocal(year, month, day, hour, minute, second = 0) {
  return `${year}${pad(month)}${pad(day)}T${pad(hour)}${pad(minute)}${pad(second)}`;
}

/**
 * Current UTC timestamp in iCal DTSTAMP format (YYYYMMDDTHHMMSSZ).
 */
function nowUTCStamp() {
  const d = new Date();
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/**
 * Find the first calendar date >= SEMESTER_START_DATE that falls on targetDayOfWeek.
 * targetDayOfWeek: 1=Mon … 5=Fri (matching JS Date.getDay())
 */
function firstOccurrence(targetDayOfWeek) {
  const base = new Date(SEMESTER_START_DATE + 'T00:00:00');
  // Walk forward until weekday matches
  while (base.getDay() !== targetDayOfWeek) {
    base.setDate(base.getDate() + 1);
  }
  return base;
}

/**
 * Build DTSTART local string for a given reminder.
 * e.g. reminder.day=2 (Tue), .hour=10, .minute=0 → "20260804T100000"
 */
function makeDTSTART(reminder) {
  const d = firstOccurrence(reminder.day);
  return fmtLocal(d.getFullYear(), d.getMonth() + 1, d.getDate(), reminder.hour, reminder.minute);
}

/**
 * Build DTEND by adding SLOT_DURATION_MINUTES to the start.
 */
function makeDTEND(reminder) {
  const d = firstOccurrence(reminder.day);
  const totalMin = reminder.hour * 60 + reminder.minute + SLOT_DURATION_MINUTES;
  const endH = Math.floor(totalMin / 60);
  const endM = totalMin % 60;
  return fmtLocal(d.getFullYear(), d.getMonth() + 1, d.getDate(), endH, endM);
}

/**
 * Generate a stable, collision-safe UID for a reminder event.
 * Format: section-dayStr-HHMM-subject@webslinger.thwip
 */
function makeUID(r) {
  const base = `${r.section}-${r.dayStr}-${pad(r.hour)}${pad(r.minute)}-${r.subject}`
    .replace(/[^\w\-]/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase();
  return `${base}@webslinger.thwip`;
}

/* ── VTIMEZONE block (IST, no DST) ── */
const VTIMEZONE_IST = [
  'BEGIN:VTIMEZONE',
  `TZID:${TIMEZONE}`,
  'X-LIC-LOCATION:Asia/Kolkata',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0530',
  'TZOFFSETTO:+0530',
  'TZNAME:IST',
  'DTSTART:19700101T000000',
  'END:STANDARD',
  'END:VTIMEZONE',
].join('\r\n');

/* ── VEVENT builder ── */
function makeVEVENT(r, dtstamp) {
  const byday = DAY_TO_BYDAY[r.day];
  if (!byday) return ''; // Skip weekends (should not exist in timetable)

  const dtstart  = makeDTSTART(r);
  const dtend    = makeDTEND(r);
  const uid      = makeUID(r);
  const summary  = esc(r.rawCell || r.subject);           // Full cell text as title
  const location = esc(r.room || 'TBA');
  const desc     = esc(
    `${r.rawCell || r.subject}\nSection: ${r.section}\nTime: ${r.timeLabel}\n10-min alarm set by Web Slinger \u2014 THWIP!`
  );

  const lines = [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    fold(`DTSTART;TZID=${TIMEZONE}:${dtstart}`),
    fold(`DTEND;TZID=${TIMEZONE}:${dtend}`),
    fold(`RRULE:FREQ=WEEKLY;BYDAY=${byday};UNTIL=${SEMESTER_UNTIL}T180000Z`),
    fold(`SUMMARY:${summary}`),
    fold(`LOCATION:${location}`),
    fold(`DESCRIPTION:${desc}`),
    // 10-minute native OS alarm
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    fold('DESCRIPTION:Class starting in 10 minutes! \ud83d\udd77\ufe0f Web Slinger Alert'),
    'END:VALARM',
    'END:VEVENT',
  ];

  return lines.join('\r\n');
}

/* ── Public API ── */

/**
 * Generate a full iCalendar string for the given section.
 *
 * @param {Array}  timetable - Full parsed timetable (all sections)
 * @param {string} section   - Section name to filter (e.g. '24-CSE III')
 *                             Pass null/'' to export ALL sections.
 * @returns {string}  iCal content string (UTF-8, CRLF line endings)
 * @throws  {Error}   if no events found for the section
 */
export function generateICS(timetable, section) {
  const events = section
    ? timetable.filter(r => r.section && r.section.trim() === section.trim())
    : timetable;

  if (!events || events.length === 0) {
    throw new Error(
      section
        ? `No classes found for section "${section}". Try uploading the timetable first.`
        : 'Timetable is empty. Upload your .xlsx before syncing.'
    );
  }

  const dtstamp = nowUTCStamp();
  const vevents = events
    .map(r => makeVEVENT(r, dtstamp))
    .filter(Boolean)
    .join('\r\n');

  const calLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PROD_ID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    fold(`X-WR-CALNAME:${CAL_NAME} \u2014 ${section || 'All Sections'}`),
    `X-WR-TIMEZONE:${TIMEZONE}`,
    VTIMEZONE_IST,
    vevents,
    'END:VCALENDAR',
  ].join('\r\n');

  return calLines;
}

/**
 * Trigger a browser download of the .ics file.
 * On iOS Safari / Android Chrome, opening this file prompts the native Calendar app.
 *
 * @param {Array}  timetable - Full parsed timetable
 * @param {string} section   - Section name (or null for all)
 * @returns {number} Number of events exported
 */
export function downloadICS(timetable, section) {
  const icsContent = generateICS(timetable, section); // throws on empty

  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url  = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href     = url;
  anchor.download = `WebSlinger-${(section || 'AllSections').replace(/[^\w-]/g, '_')}.ics`;
  anchor.rel      = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  // Clean up object URL after a short delay
  setTimeout(() => URL.revokeObjectURL(url), 8000);

  // Return event count for the success toast
  const count = section
    ? timetable.filter(r => r.section && r.section.trim() === section.trim()).length
    : timetable.length;
  return count;
}
