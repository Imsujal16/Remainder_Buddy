/**
 * XLSX Parser for "2024 Batch Timetable 5th Sem" format
 * No circular imports — notifications.js is NOT imported here.
 *
 * Timetable structure (from the actual file):
 *   Row 1: [Section Name] [9:00 AM-9:55 AM] [10:00 AM-10:55 AM] ... [05:00 PM-05:55 PM]
 *           C1             C2                C3                      C10
 *   Row 2: MON  | subject+room | subject+room | LUNCH | ...
 *   Row 3: TUE  | ...
 *   Row 4: WED  | ...
 *   Row 5: THU  | ...
 *   Row 6: FRI  | ...
 *
 * Time slots: C2=9:00, C3=10:00, C4=11:00, C5=12:00(LUNCH), C6=13:00, C7=14:00, C8=15:00, C9=16:00, C10=17:00
 *
 * Each cell may contain: "SE NB 311", "IoT-NAA NB 312", "ML LAB NB209", etc.
 */


/* Map column index (1-based) → start time (24h) */
const COL_TO_TIME = {
  2: { h: 9,  m: 0,  label: '9:00 AM'  },
  3: { h: 10, m: 0,  label: '10:00 AM' },
  4: { h: 11, m: 0,  label: '11:00 AM' },
  5: null,              // LUNCH
  6: { h: 13, m: 0,  label: '1:00 PM'  },
  7: { h: 14, m: 0,  label: '2:00 PM'  },
  8: { h: 15, m: 0,  label: '3:00 PM'  },
  9: { h: 16, m: 0,  label: '4:00 PM'  },
  10: { h: 17, m: 0, label: '5:00 PM'  },
};

const DAY_MAP = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, SUN: 0 };

/* All known class sections from the 5th Sem timetable file */
const KNOWN_SECTIONS = [
  '24-CSE I', '24-CSE II', '24-CSE III', '24-CSE IV',
  '24-CSE V',  '24-CSE VI', '24-CSE VII', '24-CSE VIII',
  '24-ME', '24-ECoM',
];

/**
 * Parse XLSX ArrayBuffer using SheetJS (XLSX global from CDN).
 * Returns { sections: string[], timetable: Reminder[] }
 */
function parseXLSX(arrayBuffer) {
  /* global XLSX */
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellText: true, cellDates: false });

  // Find available class-section sheets
  const classSectionSheets = workbook.SheetNames.filter(name =>
    /24-CSE|24-ME|24-ECoM/i.test(name)
  );

  if (classSectionSheets.length === 0) {
    throw new Error('No class section sheets found. Make sure the file is the correct timetable.');
  }

  // Parse all found sections
  const allReminders = [];
  const parsedSections = [];

  for (const sheetName of classSectionSheets) {
    const ws = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      blankrows: true,
      raw: false,
    });

    const reminders = parseSectionSheet(rows, sheetName.trim());
    if (reminders.length > 0) {
      allReminders.push(...reminders);
      parsedSections.push(sheetName.trim());
    }
  }

  return { sections: parsedSections, timetable: allReminders };
}

/**
 * Parse a single section worksheet (2D array from sheet_to_json header:1).
 * @param {Array[]} rows
 * @param {string} sectionName
 * @returns {Reminder[]}
 */
function parseSectionSheet(rows, sectionName) {
  if (!rows || rows.length < 2) return [];

  // Row 0 (index 0) = header: [section, time1, time2, ...]
  // Rows 1-5 = MON-FRI
  const headerRow = rows[0];
  const reminders = [];

  // Validate: header row col C1 should contain section name or be empty
  // Time slots are in cols C2–C10 (index 1–9)
  // Check if this looks like a timetable header
  const hasTimeSlots = String(headerRow[1] || '').includes('AM') || String(headerRow[1] || '').includes('PM');
  const hasColTen = headerRow.length >= 9;
  if (!hasTimeSlots && !hasColTen) return [];

  // Row indices 1–5 are the day rows
  const dayRows = rows.slice(1, 7); // MON–FRI (and possibly SAT)

  for (const row of dayRows) {
    const dayStr = String(row[0] || '').trim().toUpperCase();
    const dayNum = DAY_MAP[dayStr];
    if (dayNum === undefined) continue;

    // Columns 1–9 (0-indexed) correspond to time-slot columns C2–C10
    for (let colIdx = 1; colIdx <= 9; colIdx++) {
      const timeSlotColNum = colIdx + 1; // 1-based
      const timeInfo = COL_TO_TIME[timeSlotColNum];
      if (!timeInfo) continue; // skip LUNCH (C5)

      const cellValue = String(row[colIdx] || '').trim();
      if (!cellValue || cellValue.toUpperCase() === 'LUNCH') continue;

      // Skip DSW/mentor/industry expert free slots
      if (/dsw|mentor|industry expert/i.test(cellValue)) continue;

      // Parse subject and room from cell like "SE NB 311" or "ML LAB NB209"
      const parsed = parseCell(cellValue);
      if (!parsed) continue;

      reminders.push({
        id: `${sectionName}-${dayStr}-${timeSlotColNum}-${parsed.subject}`.replace(/\s+/g, '-'),
        section: sectionName,
        day: dayNum,        // 0=Sun, 1=Mon ... 5=Fri
        dayStr,
        hour: timeInfo.h,
        minute: timeInfo.m,
        timeLabel: timeInfo.label,
        subject: parsed.subject,
        room: parsed.room,
        isLab: parsed.isLab,
        rawCell: cellValue,
      });
    }
  }

  return reminders;
}

/**
 * Parse a cell value and return structured data.
 *
 * CONTRACT:
 *   - `subject`  — Short label for notification titles only (extracted from the
 *                   START of the string, before the first '/').
 *   - `room`     — First room code found anywhere in the full string.
 *   - `isLab`    — true if 'LAB' appears anywhere in the full string.
 *   - `fullText` — The COMPLETE, UNMODIFIED raw cell string. Never truncated.
 *                   The dashboard MUST use `r.rawCell` (which is set to the raw
 *                   cellValue before this function is called) for display, NOT
 *                   `r.subject`, so that multi-class cells like:
 *                     "ADS CSEI+CSEII NB 313 /CE&DHA 314 /BDA 307 /SAD 311"
 *                   are shown in full.
 *
 * Bug fix: Previously `rawValue.split('/')[0]` was used as the only data source,
 * silently discarding everything after the first slash. This is now only used
 * to extract the short subject label; the full string is always preserved.
 */
function parseCell(rawValue) {
  if (!rawValue || !rawValue.trim()) return null;

  // ── Full-string checks (do NOT truncate at '/') ──
  const isLab = /\bLAB\b/i.test(rawValue);

  // First room code found anywhere in the complete cell string
  const roomMatch = rawValue.match(/\b([A-Z]{1,3}\s?\d{3}[A-Z]?)\b/i);
  const room = roomMatch ? roomMatch[1].replace(/\s+/g, ' ').toUpperCase() : '';

  // ── Short subject label — from the FIRST segment only, for notification titles ──
  // We still split here, but ONLY to derive the short label; the full text
  // is returned separately and stored as rawCell on the Reminder object.
  const firstSegment = rawValue.split('/')[0].trim();
  let subject = firstSegment
    .replace(/\s+LAB\b.*/i, '')
    .replace(/\s+(NB|GA|SKL)\s*\d+.*/i, '')
    .replace(/\s+CSE[IVX]+\+?CSE[IVX]*/ig, '')
    .replace(/\s+CSE\s*[IVX]+/ig, '')
    .trim();

  subject = subject.replace(/\s+\d+$/, '').trim();
  if (!subject) return null;

  return {
    subject,   // Short label — use for notification titles
    room,      // First room in full cell
    isLab,     // Detected from full cell
    fullText: rawValue,  // Complete untruncated cell string
  };
}

/**
 * Get today's reminders from the full timetable for a given section.
 * @param {Reminder[]} timetable
 * @param {string} section
 * @returns {Reminder[]} sorted by time
 */
function getTodayReminders(timetable, section) {
  const today = new Date().getDay(); // 0=Sun, 6=Sat
  return timetable
    .filter(r => r.section === section && r.day === today)
    .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
}

/**
 * Get week reminders (all days) for a section.
 */
function getWeekReminders(timetable, section) {
  return timetable
    .filter(r => r.section === section)
    .sort((a, b) => a.day - b.day || (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute));
}

export { parseXLSX, getTodayReminders, getWeekReminders, parseCell, KNOWN_SECTIONS };
