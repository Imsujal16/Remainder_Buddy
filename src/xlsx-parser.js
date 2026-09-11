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
 * Parse XLSX ArrayBuffer using SheetJS — lazy-loaded on first call.
 * Returns { sections: string[], timetable: Reminder[] }
 */

/** Lazy-loads SheetJS CDN script on first use. No-op if already loaded. */
let _xlsxReady = false;
function ensureXLSX() {
  if (_xlsxReady || window.XLSX) { _xlsxReady = true; return Promise.resolve(); }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js';
    s.onload  = () => { _xlsxReady = true; resolve(); };
    s.onerror = () => reject(new Error('Failed to load SheetJS'));
    document.head.appendChild(s);
  });
}

async function parseXLSX(arrayBuffer) {
  await ensureXLSX(); // loads SheetJS lazily — ~0ms after first call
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
        choices:   parsed.choices,
        room:      parsed.room,
        isLab:     parsed.isLab,
        rawCell:   cellValue,
      });
    }
  }

  return reminders;
}

/**
 * Extract a clean subject name from a single timetable cell segment.
 * Strips room codes, LAB suffix, section tags, and parenthetical codes.
 *
 * Examples:
 *   "AD&ST LAB (NB309)"            → "AD&ST"
 *   "ADS CSE V +CSEVI NB 315"      → "ADS"
 *   "BDA LAB NB102"                → "BDA"
 *   "SAD NB311"                    → "SAD"
 *   "CE&DHA NB 314"                → "CE&DHA"
 *   "ML NB 415"                    → "ML"
 */
function extractSubjectFromSegment(seg) {
  let s = seg.trim();
  s = s.replace(/\s*\([^)]*\)/g, '');                          // strip (NB309), (BKT-2)
  s = s.replace(/\s+(?:LAB|WORKSHOP|TUTORIAL|TUT)\b.*/i, ''); // strip "LAB/WORKSHOP" and everything after
  s = s.replace(/\s+(?:NB|GA|SKL|LT|GAL|SJ)\s*\d{2,4}[A-Z]?.*/i, ''); // strip room codes
  s = s.replace(/\s+CSE\s*[IVXivx]+/g, '');                   // strip "CSE V", "CSE VI"
  s = s.replace(/\s*\+\s*[A-Z0-9&]+/gi, '');                  // strip "+CSEVI", "+ ECOM", "+ME"
  s = s.replace(/\s+[A-Z]{2,4}[IVXivx]+[A-Z]*/g, '');         // strip CSEI, CSEII etc.
  s = s.replace(/\s+\d{2,3}[A-Z]?\s*$/, '');                  // strip trailing bare room numbers
  return s.trim();
}

/**
 * Parse CELL VALUE into { subject, choices, room, isLab, fullText }.
 *
 * CONTRACT:
 *   - `subject`  — Short label (first clean segment); used as fallback/default.
 *   - `choices`  — Array of ALL subjects when cell is a multi-choice elective slot
 *                  (e.g. "ADS/CE&DHA/BDA/SAD"). null for single-subject cells.
 *   - `room`     — First room code found anywhere in the full string.
 *   - `isLab`    — true if 'LAB' appears anywhere in the full string.
 *   - `fullText` — Complete raw cell string (used for display).
 */
function parseCell(rawValue) {
  if (!rawValue || !rawValue.trim()) return null;
  rawValue = rawValue.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();

  const isLab = /\bLAB\b/i.test(rawValue);

  const roomMatch = rawValue.match(/\b([A-Z]{1,3}\s?\d{3}[A-Z]?)\b/i);
  const room = roomMatch ? roomMatch[1].replace(/\s+/g, ' ').toUpperCase() : '';

  const segments = rawValue.split('/').map(s => s.trim()).filter(Boolean);

  if (segments.length > 1) {
    // Multi-subject cell — each segment is one elective option
    const choices = [...new Set(
      segments.map(seg => extractSubjectFromSegment(seg)).filter(Boolean)
    )];
    if (choices.length > 1) {
      return { subject: choices[0], choices, room, isLab, fullText: rawValue };
    }
  }

  // Single subject
  const subject = extractSubjectFromSegment(segments[0] || rawValue);
  if (!subject) return null;
  return { subject, choices: null, room, isLab, fullText: rawValue };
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
 * Returns two kinds of entries:
 *
 *   { type:'subject', subject, rawCell, isMinor, isOE, isMDC, isElective, defaultOn }
 *     — a regular subject that can be toggled ON/OFF
 *
 *   { type:'choice_group', groupKey, choices[], rawCell }
 *     — an elective slot where the student picks exactly ONE option
 *     — groupKey is choices sorted + joined with '|' (stable ID for localStorage)
 */
function detectSubjectsForSection(timetable, section) {
  const seenSubjects = new Set();
  const seenGroups   = new Map(); // groupKey → entry
  const result = [];

  for (const r of timetable) {
    if (r.section !== section || !r.subject) continue;

    if (r.choices && r.choices.length > 1) {
      // Elective choice slot — group by sorted choices for dedup
      const groupKey = r.choices.slice().sort().join('|');
      if (!seenGroups.has(groupKey)) {
        seenGroups.set(groupKey, {
          type:    'choice_group',
          groupKey,
          choices: r.choices,   // in display order (as they appear in cell)
          rawCell: r.rawCell,
        });
      }
    } else {
      const key = r.subject.trim();
      if (!key || seenSubjects.has(key)) continue;
      seenSubjects.add(key);

      const raw = (r.rawCell || r.subject || '').toLowerCase();
      const isMinor    = /\bminor\b/i.test(raw);
      const isOE       = /\bOE\b|\bopen.?elective\b/i.test(r.subject);
      const isMDC      = /\bMDC\b/i.test(raw);
      const isElective = isOE || isMDC;

      result.push({
        type:      'subject',
        subject:   r.subject,
        rawCell:   r.rawCell,
        isMinor,
        isOE,
        isMDC,
        isElective,
        defaultOn: !isMinor,   // Minor subjects OFF by default
      });
    }
  }

  const mergedGroups = mergeOverlappingChoiceGroups([...seenGroups.values()]);
  
  // Subjects that appear in any elective choice group should NOT be shown 
  // as standalone toggles. The user picking them from the choice group will 
  // automatically enable their standalone slots too.
  const electiveSubjects = new Set();
  for (const group of mergedGroups) {
    for (const c of group.choices) electiveSubjects.add(c);
    result.push(group);
  }

  // Filter out the standalone entries for any subject that is an elective option
  const finalResult = result.filter(item => 
    item.type === 'choice_group' || !electiveSubjects.has(item.subject)
  );

  // Sort: regular core → regular OE/MDC → regular minors → choice groups
  return finalResult.sort((a, b) => {
    if (a.type === 'choice_group' && b.type !== 'choice_group') return  1;
    if (a.type !== 'choice_group' && b.type === 'choice_group') return -1;
    if (a.type === 'subject' && b.type === 'subject') {
      const ra = a.isMinor ? 2 : a.isElective ? 1 : 0;
      const rb = b.isMinor ? 2 : b.isElective ? 1 : 0;
      return ra - rb || a.subject.localeCompare(b.subject);
    }
    return 0;
  });
}

/**
 * Merge overlapping choice groups into one.
 *
 * Two groups "overlap" if they share ANY subject (meaning they're the same
 * elective pool appearing in different time slots / day combinations).
 * Uses iterative union-find until stable.
 *
 * E.g.:
 *   Group A: {ADS, CE&DHA, BDA, SAD, AD&ST}
 *   Group B: {ADS, CE&DHA}           ← shares ADS
 *   Group C: {AD&ST, BDA, SAD, CE&DHA} ← shares AD&ST
 *   Group D: {AD&ST, ADS, BDA}        ← shares ADS
 *   → All merged into ONE group: {ADS, CE&DHA, BDA, SAD, AD&ST}
 */
function mergeOverlappingChoiceGroups(groups) {
  // Work with mutable sets internally
  let sets = groups.map(g => ({
    choices: new Set(g.choices),
    rawCell: g.rawCell,       // keep the richest rawCell for display
  }));

  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        // Check for any shared subject
        const overlaps = [...sets[i].choices].some(c => sets[j].choices.has(c));
        if (overlaps) {
          // Merge j into i — keep the rawCell of the larger group for display
          for (const c of sets[j].choices) sets[i].choices.add(c);
          if (sets[j].choices.size > sets[i].choices.size) {
            sets[i].rawCell = sets[j].rawCell;
          }
          sets.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }

  // Convert back to proper group objects
  return sets.map(s => {
    const choices = [...s.choices];
    return {
      type:     'choice_group',
      choices,
      groupKey: choices.slice().sort().join('|'),
      rawCell:  s.rawCell,
    };
  });
}

// KNOWN_SECTIONS kept for backward-compat — now always empty (dynamic detection)
const KNOWN_SECTIONS = [];

export { parseXLSX, getTodayReminders, getWeekReminders, parseCell, KNOWN_SECTIONS, detectSubjectsForSection };
