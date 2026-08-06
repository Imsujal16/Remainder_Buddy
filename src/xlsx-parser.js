/**
 * XLSX Parser — Generic Timetable Format
 *
 * Works with ANY timetable that follows this structure:
 *   Row 0: [Section Name] | [9:00 AM-9:55 AM] | [10:00 AM-10:55 AM] | ...
 *   Row 1: MON | subject+room | subject+room | LUNCH | ...
 *   Row 2: TUE | ...
 *   Row 3: WED | ...
 *   Row 4: THU | ...
 *   Row 5: FRI | ...
 *
 * No batch names, semesters, or section names are hardcoded.
 * Time slots are dynamically parsed from the header row.
 */

const DAY_MAP = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, SUN: 0 };

/* ─────────────────────────────────────────────
   Time parsing — handles formats like:
     "9:00 AM-9:55 AM"  →  { h:9,  m:0,  label:'9:00 AM' }
     "13:00-13:55"      →  { h:13, m:0,  label:'1:00 PM'  }
     "09:00"            →  { h:9,  m:0,  label:'9:00 AM'  }
   ───────────────────────────────────────────── */
function parseTimeFromHeader(str) {
  if (!str) return null;
  const s = String(str).trim();

  // Match first time in the cell: "9:00 AM", "09:00", "5:00 PM" etc.
  const match = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return null;

  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const period = (match[3] || '').toUpperCase();

  if (period === 'PM' && h !== 12) h += 12;
  if (period === 'AM' && h === 12) h = 0;

  // Build a pretty label
  const displayH = h % 12 === 0 ? 12 : h % 12;
  const displayP = h < 12 ? 'AM' : 'PM';
  const label = `${displayH}:${String(m).padStart(2, '0')} ${displayP}`;

  return { h, m, label };
}

/* ─────────────────────────────────────────────
   Detect if a sheet looks like a timetable.
   A timetable sheet must have:
     • At least one cell in the header row (row 0)
       that contains a time pattern (AM/PM or HH:MM)
     • At least one row with a day name (MON/TUE/...)
   ───────────────────────────────────────────── */
function isTimetableSheet(rows) {
  if (!rows || rows.length < 2) return false;

  const header = rows[0];
  const hasTime = header.some(cell =>
    /\d{1,2}:\d{2}\s*(AM|PM)?/i.test(String(cell || ''))
  );
  if (!hasTime) return false;

  const hasDayRow = rows.slice(1, 8).some(row => {
    const first = String(row[0] || '').trim().toUpperCase();
    return Object.prototype.hasOwnProperty.call(DAY_MAP, first);
  });

  return hasDayRow;
}

/* ─────────────────────────────────────────────
   Build a COL_TO_TIME map dynamically from
   the header row of a sheet.
   ───────────────────────────────────────────── */
function buildColToTime(headerRow) {
  const map = {};
  for (let i = 1; i < headerRow.length; i++) {
    const time = parseTimeFromHeader(String(headerRow[i] || ''));
    if (time) {
      map[i] = time; // key = 0-based column index (col 0 = day label)
    }
    // If cell is empty / LUNCH / no time → stays undefined → will be skipped
  }
  return map;
}

/**
 * Parse XLSX ArrayBuffer using SheetJS (XLSX global from CDN).
 * Returns { sections: string[], timetable: Reminder[] }
 */
function parseXLSX(arrayBuffer) {
  /* global XLSX */
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellText: true, cellDates: false });

  const allReminders = [];
  const parsedSections = [];

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      blankrows: true,
      raw: false,
    });

    // Skip sheets that don't look like timetables
    if (!isTimetableSheet(rows)) continue;

    const reminders = parseSectionSheet(rows, sheetName.trim());
    if (reminders.length > 0) {
      allReminders.push(...reminders);
      parsedSections.push(sheetName.trim());
    }
  }

  if (parsedSections.length === 0) {
    throw new Error(
      'No timetable sheets found. Make sure the file has a standard timetable format ' +
      '(header row with AM/PM times, day rows MON-FRI).'
    );
  }

  return { sections: parsedSections, timetable: allReminders };
}

/**
 * Parse a single section worksheet.
 * @param {Array[]} rows   — 2D array from sheet_to_json header:1
 * @param {string}  sectionName
 * @returns {Reminder[]}
 */
function parseSectionSheet(rows, sectionName) {
  if (!rows || rows.length < 2) return [];

  const headerRow = rows[0];

  // Dynamically map column index → time info
  const colToTime = buildColToTime(headerRow);
  if (Object.keys(colToTime).length === 0) return [];

  const reminders = [];

  // Rows 1 onwards are day rows (stop at first row that has no day keyword)
  for (let ri = 1; ri < rows.length; ri++) {
    const row = rows[ri];
    const dayStr = String(row[0] || '').trim().toUpperCase();
    const dayNum = DAY_MAP[dayStr];
    if (dayNum === undefined) continue; // skip non-day rows (blank lines, notes, etc.)

    // Iterate over all time-mapped columns
    for (const [colIdxStr, timeInfo] of Object.entries(colToTime)) {
      const colIdx = Number(colIdxStr);
      const cellValue = String(row[colIdx] || '').trim();

      if (!cellValue) continue;
      if (/^lunch$/i.test(cellValue)) continue;
      if (/dsw|mentor|industry expert/i.test(cellValue)) continue;

      const parsed = parseCell(cellValue);
      if (!parsed) continue;

      reminders.push({
        id: `${sectionName}-${dayStr}-${colIdx}-${parsed.subject}`.replace(/\s+/g, '-'),
        section: sectionName,
        day: dayNum,       // 0=Sun, 1=Mon … 6=Sat
        dayStr,
        hour:      timeInfo.h,
        minute:    timeInfo.m,
        timeLabel: timeInfo.label,
        subject:   parsed.subject,
        room:      parsed.room,
        isLab:     parsed.isLab,
        rawCell:   cellValue,
      });
    }
  }

  return reminders;
}

/**
 * Parse a cell value into { subject, room, isLab, fullText }.
 *
 * CONTRACT:
 *   - `subject`  — Short label for notification titles (first segment before '/').
 *   - `room`     — First room code found anywhere in the full string.
 *   - `isLab`    — true if 'LAB' appears anywhere in the full string.
 *   - `fullText` — Complete, unmodified raw cell string. Never truncated.
 *                  Dashboard uses `r.rawCell` for display so multi-class cells like:
 *                    "ADS CSEI+CSEII NB 313 /CE&DHA 314 /BDA 307 /SAD 311"
 *                  are shown in full.
 */
function parseCell(rawValue) {
  if (!rawValue || !rawValue.trim()) return null;
  // Clean embedded newlines (e.g. "OE & MDC\r\n (BKT-2)")
  rawValue = rawValue.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();

  const isLab = /\bLAB\b/i.test(rawValue);

  // First room code (e.g. "NB 311", "GA209", "SKL 3A")
  const roomMatch = rawValue.match(/\b([A-Z]{1,3}\s?\d{3}[A-Z]?)\b/i);
  const room = roomMatch ? roomMatch[1].replace(/\s+/g, ' ').toUpperCase() : '';

  // Short subject label from first segment only (before first '/')
  const firstSegment = rawValue.split('/')[0].trim();
  let subject = firstSegment
    .replace(/\s+LAB\b.*/i, '')
    .replace(/\s+(NB|GA|SKL|LT)\s*\d+.*/i, '')    // strip room codes
    .replace(/\s+[A-Z]{2,4}[IVX]+\+?[A-Z]*[IVX]*/g, '') // strip section tags like CSEI, CSEII
    .replace(/\s+\d+$/, '')                          // strip trailing room numbers
    .trim();

  if (!subject) return null;

  return { subject, room, isLab, fullText: rawValue };
}

/**
 * Get today's reminders from the full timetable for a given section.
 * @param {Reminder[]} timetable
 * @param {string}     section
 * @returns {Reminder[]} sorted by time
 */
function getTodayReminders(timetable, section) {
  const today = new Date().getDay(); // 0=Sun … 6=Sat
  return timetable
    .filter(r => r.section === section && r.day === today)
    .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
}

/**
 * Get full-week reminders for a section, sorted by day then time.
 */
function getWeekReminders(timetable, section) {
  return timetable
    .filter(r => r.section === section)
    .sort((a, b) => a.day - b.day || (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute));
}

/**
 * Detect all unique subjects for a section from the parsed timetable.
 * Returns metadata for each subject to drive the subject picker UI.
 */
function detectSubjectsForSection(timetable, section) {
  const seen = new Set();
  const subjects = [];

  for (const r of timetable) {
    if (r.section !== section || !r.subject) continue;
    const key = r.subject.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const raw = (r.rawCell || r.subject || '').toLowerCase();
    const isMinor    = /\bminor\b/i.test(raw);
    const isOE       = /\bOE\b|\bopen.?elective\b/i.test(r.subject);
    const isMDC      = /\bMDC\b/i.test(raw);
    const isElective = isOE || isMDC;

    subjects.push({
      subject:   r.subject,
      rawCell:   r.rawCell,
      isMinor,
      isOE,
      isMDC,
      isElective,
      defaultOn: !isMinor,  // Minor subjects OFF by default
    });
  }

  // Sort: normal first, then OE, then minors
  return subjects.sort((a, b) => {
    const ra = a.isMinor ? 2 : a.isElective ? 1 : 0;
    const rb = b.isMinor ? 2 : b.isElective ? 1 : 0;
    return ra - rb || a.subject.localeCompare(b.subject);
  });
}

// KNOWN_SECTIONS kept for backward-compat — now always empty (dynamic detection)
const KNOWN_SECTIONS = [];

export { parseXLSX, getTodayReminders, getWeekReminders, parseCell, KNOWN_SECTIONS, detectSubjectsForSection };
