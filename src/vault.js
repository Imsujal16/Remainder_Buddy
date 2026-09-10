/**
 * vault.js — Spider-Vault (Phase 1)
 *
 * Batch-wise academic resource hub.
 * Organises books, PYQs, notes & lab manuals by:
 *   Batch → Branch → Semester → Subject → Category
 *
 * All resources are Google Drive / external links — zero Firebase Storage cost.
 * No login required. Works for every student instantly.
 */

/* ─────────────────────────────────────────────────────────────────────────────
   RESOURCE DATABASE
   To add new resources, just add entries to VAULT_DATA below.
   Format:
   {
     batch:    '2024',          // '2024' | '2023' | '2026'
     branch:   'CSE',           // 'CSE' | 'ECE' | 'ME' etc.
     semester: '5',             // current semester as string
     subject:  'Operating Systems',
     category: 'book',          // 'book' | 'notes' | 'pyq' | 'lab'
     title:    'Modern OS - Tanenbaum',
     url:      'https://drive.google.com/...',
     size:     '12 MB',         // optional, shown as badge
   }
───────────────────────────────────────────────────────────────────────────── */

export const VAULT_DATA = [
  // ── 2026 Batch · CSE · Semester 1 ──────────────────────────────────────────
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Calculus for Engineers', category: 'book',
    title: 'Calculus for Engineers — Reference Book',
    url: 'https://drive.google.com/file/d/1w7a37E8dZ_aaupn8JC36hx8flEw1erA_/view?usp=drive_link',
    size: 'PDF',
  },
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Calculus for Engineers', category: 'book',
    title: 'Calculus for Engineers — Reference Book Solution',
    url: 'https://drive.google.com/file/d/1uEiUJP5zEAYy-dtMMjpACvxtSMSWAaS4/view?usp=drive_link',
    size: 'PDF',
  },
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Calculus for Engineers', category: 'pyq',
    title: 'Calculus PYQ 2023-24 — End Semester',
    url: 'https://drive.google.com/file/d/example_math_pyq/view',
    size: '1.5 MB',
  },
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Programming Fundamentals (C)', category: 'book',
    title: 'C Programming Language — Handbook',
    url: 'https://drive.google.com/file/d/1KjkjypbDhpo_egqAocsBPcbcyM9I3P2H/view?usp=drive_link',
    size: 'PDF',
  },
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Programming Fundamentals (C)', category: 'lab',
    title: 'C Lab Report — BMU',
    url: 'https://drive.google.com/file/d/1jgUa28R92bBQ3Ck-HL7_w52Mlw-yD_ns/view?usp=drive_link',
    size: '1.8 MB',
  },
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Programming Fundamentals (C)', category: 'assignment',
    title: 'C Assignments & Soln (Complete Folder)',
    url: 'https://drive.google.com/drive/folders/14qQclb8MFQFnBQDnMo84LPIXmRm4Horo?usp=drive_link',
    size: 'Drive Folder',
  },
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Communication & Writing Skills', category: 'book',
    title: 'Communication and Writing Skills Book 1',
    url: 'https://drive.google.com/file/d/1bHKBgucGuG1MtRCFOkQE4YWvTMQtfmcu/view?usp=drive_link',
    size: 'PDF',
  },
  {
    batch: '2026', branch: 'CSE', semester: '1',
    subject: 'Basic Electrical and Electronics Engineering', category: 'lab',
    title: 'BEEE Lab Manual & File',
    url: 'https://drive.google.com/file/d/1rwWJfWiKeSjTiEtAYOU5I0LsptUBKiya/view?usp=drive_link',
    size: 'PDF',
  },

  // ── 2025 Batch · CSE · Semester 3 ──────────────────────────────────────────
  // TODO: Replace '#' URLs with real Google Drive links when available
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Data Structures & Algorithms', category: 'book',
    title: 'DSA — Reference Book (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Data Structures & Algorithms', category: 'notes',
    title: 'DSA Notes (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Data Structures & Algorithms', category: 'lab',
    title: 'DSA Lab File (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Python Programming', category: 'book',
    title: 'Python Programming — Reference Book (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Python Programming', category: 'lab',
    title: 'Python Lab File (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Database Management Systems', category: 'book',
    title: 'DBMS — Reference Book (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Database Management Systems', category: 'notes',
    title: 'DBMS Notes (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Discrete Mathematics', category: 'book',
    title: 'Discrete Mathematics — Reference Book (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'Discrete Mathematics', category: 'notes',
    title: 'Discrete Mathematics Notes (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'OOP with Java', category: 'book',
    title: 'Java OOP — Reference Book (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
  {
    batch: '2025', branch: 'CSE', semester: '3',
    subject: 'OOP with Java', category: 'lab',
    title: 'Java Lab File (Coming Soon)',
    url: '#',
    size: 'PDF',
  },
];


/* ─────────────────────────────────────────────────────────────────────────────
   CATEGORY CONFIG
───────────────────────────────────────────────────────────────────────────── */
const CATEGORIES = [
  { id: 'all',        icon: '🗂️',  label: 'ALL'          },
  { id: 'book',       icon: '📖',  label: 'BOOKS'        },
  { id: 'notes',      icon: '📝',  label: 'NOTES'        },
  { id: 'assignment', icon: '📂',  label: 'ASSIGNMENTS'  },
  { id: 'pyq',        icon: '📑',  label: 'PYQs'         },
  { id: 'lab',        icon: '💻',  label: 'LAB / REPORT' },
];

const CATEGORY_COLORS = {
  book:       { bg: '#1565C0', text: '#fff' },
  notes:      { bg: '#2E7D32', text: '#fff' },
  assignment: { bg: '#00695C', text: '#fff' },
  pyq:        { bg: '#E65100', text: '#fff' },
  lab:        { bg: '#6A1B9A', text: '#fff' },
};

/* ─────────────────────────────────────────────────────────────────────────────
   VAULT STATE (module-level, reset on each render call)
───────────────────────────────────────────────────────────────────────────── */
let _vaultState = {
  batch:    null,   // e.g. '2026'
  subject:  'all',  // 'all' or a subject string
  category: 'all',
  search:   '',
};

/* ─────────────────────────────────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────────────────────────────────── */

/** Infer batch year from selected section string, e.g. '24-CSE VI' → '2024' */
export function inferBatchFromSection(section) {
  if (!section) return null;
  const match = section.match(/^(\d{2})-/);
  if (match) {
    const yr = parseInt(match[1], 10);
    return yr >= 20 ? `20${yr}` : `19${yr}`;
  }
  return null;
}

function getUniqueBatches() {
  const defaultBatches = ['2026', '2025', '2024', '2023'];

  const fromData = VAULT_DATA.map(r => r.batch);
  return [...new Set([...defaultBatches, ...fromData])];
}

function getSubjectsForBatch(batch) {
  const filtered = batch ? VAULT_DATA.filter(r => r.batch === batch) : VAULT_DATA;
  return [...new Set(filtered.map(r => r.subject))].sort();
}

function getFilteredResources() {
  return VAULT_DATA.filter(r => {
    if (_vaultState.batch && r.batch !== _vaultState.batch) return false;
    if (_vaultState.subject !== 'all' && r.subject !== _vaultState.subject) return false;
    if (_vaultState.category !== 'all' && r.category !== _vaultState.category) return false;
    if (_vaultState.search) {
      const q = _vaultState.search.toLowerCase();
      return r.title.toLowerCase().includes(q) || r.subject.toLowerCase().includes(q);
    }
    return true;
  });
}

/* ─────────────────────────────────────────────────────────────────────────────
   RENDER
───────────────────────────────────────────────────────────────────────────── */

export function renderVaultTab(selectedSection) {
  // Auto-detect batch from section on first render
  if (!_vaultState.batch) {
    _vaultState.batch = inferBatchFromSection(selectedSection) || getUniqueBatches()[0] || null;
  }

  const batches   = getUniqueBatches();
  const subjects  = getSubjectsForBatch(_vaultState.batch);
  const resources = getFilteredResources();
  const totalCount = resources.length;

  return `
    <div id="vault-root" style="display:flex;flex-direction:column;gap:10px;">

      <!-- ── VAULT HEADER PANEL ── -->
      <div class="panel" style="background:linear-gradient(135deg,#1A237E 0%,#283593 60%,#1565C0 100%);padding:16px;position:relative;overflow:hidden;">
        <div style="position:absolute;top:-10px;right:-10px;font-size:5rem;opacity:0.08;transform:rotate(15deg);">📚</div>
        <div style="position:absolute;top:10px;right:14px;">
          <div class="caption-box" style="background:var(--yellow);color:var(--ink);font-size:0.6rem;letter-spacing:0.12em;">PHASE 1</div>
        </div>
        <div class="font-bangers text-white" style="font-size:1.9rem;letter-spacing:0.08em;line-height:1;">SPIDER-VAULT</div>
        <div class="font-bangers" style="color:var(--yellow);font-size:0.8rem;letter-spacing:0.2em;margin-top:2px;">ACADEMIC RESOURCE ARCHIVE</div>
        <div class="font-comic text-white" style="font-size:0.75rem;margin-top:8px;opacity:0.85;">
          Books, Notes, PYQs & Lab Manuals — all in one place. Free. No login needed.
        </div>
      </div>

      <!-- ── SEARCH BAR ── -->
      <div class="panel panel-paper" style="padding:10px 12px;">
        <div style="display:flex;align-items:center;gap:8px;border:3px solid var(--ink);border-radius:6px;background:var(--white);box-shadow:var(--shadow-sm);padding:6px 10px;">
          <span style="font-size:1rem;">🔍</span>
          <input id="vault-search"
            type="text"
            placeholder="Search books, subjects, notes…"
            value="${_vaultState.search}"
            style="border:none;outline:none;flex:1;font-family:'Comic Neue',cursive;font-size:0.9rem;font-weight:700;background:transparent;"
          >
          ${_vaultState.search ? `<span id="vault-search-clear" style="cursor:pointer;font-size:1rem;opacity:0.6;">✕</span>` : ''}
        </div>
      </div>

      <!-- ── BATCH SELECTOR ── -->
      <div class="panel panel-paper" style="padding:10px 12px;">
        <div class="font-bangers" style="font-size:0.75rem;letter-spacing:0.12em;margin-bottom:8px;color:var(--ink-mid);">SELECT YOUR BATCH:</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${batches.map(b => `
            <button class="vault-batch-btn font-bangers"
              data-batch="${b}"
              style="
                padding:7px 14px;
                border:3px solid var(--ink);
                border-radius:4px;
                background:${_vaultState.batch === b ? 'var(--ink)' : 'var(--white)'};
                color:${_vaultState.batch === b ? 'var(--yellow)' : 'var(--ink)'};
                font-size:0.95rem;
                letter-spacing:0.08em;
                cursor:pointer;
                box-shadow:${_vaultState.batch === b ? '3px 3px 0 var(--red)' : 'var(--shadow-sm)'};
                transition:all 0.12s;
              ">
              ${b === '2026' ? '⚡' : b === '2025' ? '🕷️' : b === '2024' ? '🎓' : b === '2023' ? '🏆' : '📚'} BATCH ${b}
            </button>
          `).join('')}
          <button class="vault-batch-btn font-bangers"
            data-batch=""
            style="
              padding:7px 14px;
              border:3px solid var(--ink);
              border-radius:4px;
              background:${!_vaultState.batch ? 'var(--ink)' : 'var(--white)'};
              color:${!_vaultState.batch ? 'var(--yellow)' : 'var(--ink)'};
              font-size:0.95rem;
              letter-spacing:0.08em;
              cursor:pointer;
              box-shadow:var(--shadow-sm);
              transition:all 0.12s;
            ">🗂️ ALL</button>
        </div>
      </div>

      <!-- ── CATEGORY FILTER ── -->
      <div class="panel panel-paper" style="padding:10px 12px;">
        <div class="font-bangers" style="font-size:0.75rem;letter-spacing:0.12em;margin-bottom:8px;color:var(--ink-mid);">FILTER BY TYPE:</div>
        <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;">
          ${CATEGORIES.map(c => `
            <button class="vault-cat-btn font-bangers"
              data-cat="${c.id}"
              style="
                flex-shrink:0;
                padding:6px 12px;
                border:3px solid var(--ink);
                border-radius:4px;
                background:${_vaultState.category === c.id ? 'var(--red)' : 'var(--white)'};
                color:${_vaultState.category === c.id ? 'var(--white)' : 'var(--ink)'};
                font-size:0.82rem;
                letter-spacing:0.06em;
                cursor:pointer;
                box-shadow:var(--shadow-sm);
                white-space:nowrap;
                transition:all 0.12s;
              ">
              ${c.icon} ${c.label}
            </button>
          `).join('')}
        </div>
      </div>

      <!-- ── SUBJECT TABS (horizontal scroll) ── -->
      ${subjects.length > 0 ? `
        <div class="panel panel-paper" style="padding:10px 12px;">
          <div class="font-bangers" style="font-size:0.75rem;letter-spacing:0.12em;margin-bottom:8px;color:var(--ink-mid);">SUBJECT:</div>
          <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;">
            <button class="vault-subj-btn font-bangers" data-subject="all"
              style="
                flex-shrink:0;padding:6px 12px;
                border:3px solid var(--ink);border-radius:4px;
                background:${_vaultState.subject === 'all' ? 'var(--blue-mid)' : 'var(--white)'};
                color:${_vaultState.subject === 'all' ? 'var(--white)' : 'var(--ink)'};
                font-size:0.78rem;letter-spacing:0.05em;cursor:pointer;
                box-shadow:var(--shadow-sm);white-space:nowrap;transition:all 0.12s;
              ">📚 ALL SUBJECTS</button>
            ${subjects.map(s => `
              <button class="vault-subj-btn font-bangers" data-subject="${s.replace(/"/g, '&quot;')}"
                style="
                  flex-shrink:0;padding:6px 12px;
                  border:3px solid var(--ink);border-radius:4px;
                  background:${_vaultState.subject === s ? 'var(--blue-mid)' : 'var(--white)'};
                  color:${_vaultState.subject === s ? 'var(--white)' : 'var(--ink)'};
                  font-size:0.78rem;letter-spacing:0.05em;cursor:pointer;
                  box-shadow:var(--shadow-sm);white-space:nowrap;transition:all 0.12s;
                ">${s}</button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <!-- ── RESULTS COUNT ── -->
      <div style="display:flex;align-items:center;justify-content:space-between;padding:0 4px;">
        <div class="font-bangers" style="font-size:0.85rem;letter-spacing:0.08em;color:var(--white);">
          ${totalCount > 0 ? `📦 ${totalCount} RESOURCE${totalCount !== 1 ? 'S' : ''} FOUND` : ''}
        </div>
        ${_vaultState.batch ? `
          <div class="caption-box blue" style="font-size:0.58rem;letter-spacing:0.08em;">BATCH ${_vaultState.batch}</div>
        ` : ''}
      </div>

      <!-- ── RESOURCE CARDS / SPIDEY EMPTY STATE ── -->
      ${totalCount === 0 ? `
        <div class="panel panel-paper" style="padding:28px 18px;text-align:center;position:relative;">
          <div style="font-size:3.6rem;margin-bottom:8px;animation:pulse 1.4s ease-in-out infinite;">🕷️</div>
          <div style="
            display:inline-block;
            background:var(--red);
            color:var(--white);
            border:3px solid var(--ink);
            box-shadow:3px 3px 0 var(--ink);
            padding:5px 14px;
            font-family:'Bangers',cursive;
            font-size:1.25rem;
            letter-spacing:0.08em;
            transform:rotate(-2deg);
            margin-bottom:10px;
          ">
            ⚡ WEB-SHOOTERS RECHARGING!
          </div>
          <div class="font-bangers" style="font-size:1.35rem;letter-spacing:0.06em;color:var(--ink);margin-top:4px;line-height:1.2;">
            ${_vaultState.batch ? `BATCH ${_vaultState.batch} ARCHIVES INCOMING!` : 'NO MATCHING RESOURCES!'}
          </div>
          <div class="speech-bubble" style="margin:14px auto 14px;max-width:330px;font-family:'Comic Neue',cursive;font-size:0.86rem;font-weight:700;line-height:1.5;color:var(--ink);background:var(--white);">
            "Hang tight, hero! Peter Parker is out scouting campus collecting notes, books & PYQs for ${_vaultState.batch ? `Batch ${_vaultState.batch}` : 'this filter'}. They'll be web-slung here very soon!" 🕸️⚡
          </div>
          <div class="font-comic" style="font-size:0.75rem;color:var(--ink-mid);font-weight:700;">
            Got verified notes or books for Batch ${_vaultState.batch || 'your batch'}? Share them with us! 🚀
          </div>
        </div>
      ` : resources.map(r => renderResourceCard(r)).join('')}

      <!-- ── CONTRIBUTE BANNER (WHATSAPP LINK) ── -->
      <a href="https://wa.me/917985046769?text=Hey%20Sujal!%20I%20have%20some%20college%20notes%2Fresources%20to%20share%20for%20Spider-Vault%20📚"
         target="_blank" rel="noopener noreferrer"
         class="panel"
         style="
           background:var(--yellow);
           padding:14px 16px;
           display:flex;
           align-items:center;
           justify-content:space-between;
           gap:12px;
           text-decoration:none;
           color:var(--ink);
           cursor:pointer;
           box-shadow:var(--shadow-sm);
           transition:transform 0.1s, box-shadow 0.1s;
         ">
        <div style="display:flex;align-items:center;gap:12px;">
          <div style="font-size:2rem;flex-shrink:0;">📤</div>
          <div>
            <div class="font-bangers" style="font-size:1.05rem;letter-spacing:0.06em;color:var(--ink);">GOT NOTES TO SHARE?</div>
            <div class="font-comic" style="font-size:0.75rem;margin-top:2px;line-height:1.4;font-weight:700;color:var(--ink-mid);">
              Help your batch mates! Send your notes, lab files or PYQs via WhatsApp.
            </div>
          </div>
        </div>
        <div class="font-bangers" style="
          background:#25D366;
          color:#fff;
          border:2px solid var(--ink);
          box-shadow:2px 2px 0 var(--ink);
          padding:6px 10px;
          font-size:0.8rem;
          letter-spacing:0.08em;
          white-space:nowrap;
          flex-shrink:0;
          display:flex;
          align-items:center;
          gap:4px;
        ">
          💬 SEND WA
        </div>
      </a>

    </div>
  `;
}

function renderResourceCard(r) {
  const catConfig = CATEGORY_COLORS[r.category] || { bg: '#333', text: '#fff' };
  const catLabel = CATEGORIES.find(c => c.id === r.category);

  return `
    <div class="panel vault-card" style="background:var(--white);padding:0;overflow:hidden;">
      <!-- Color accent left bar -->
      <div style="display:flex;">
        <div style="width:6px;background:${catConfig.bg};flex-shrink:0;"></div>
        <div style="flex:1;padding:12px 14px;">

          <!-- Top row: category badge + size -->
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span style="
              background:${catConfig.bg};
              color:${catConfig.text};
              font-family:Bangers,cursive;
              font-size:0.62rem;
              letter-spacing:0.12em;
              padding:2px 8px;
              border:2px solid var(--ink);
            ">${catLabel ? catLabel.icon : ''} ${catLabel ? catLabel.label : r.category.toUpperCase()}</span>
            ${r.size ? `<span class="font-comic" style="font-size:0.65rem;color:var(--ink-mid);font-weight:700;">${r.size}</span>` : ''}
          </div>

          <!-- Subject label -->
          <div class="font-comic" style="font-size:0.68rem;color:var(--ink-mid);font-weight:700;margin-bottom:4px;text-transform:uppercase;letter-spacing:0.05em;">
            ${r.subject}
          </div>

          <!-- Title -->
          <div class="font-bangers" style="font-size:1rem;letter-spacing:0.04em;line-height:1.2;margin-bottom:12px;word-break:break-word;">
            ${r.title}
          </div>

          <!-- Batch + Semester badges + Download button -->
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;gap:4px;">
              <span style="font-family:Bangers,cursive;font-size:0.6rem;letter-spacing:0.08em;padding:2px 7px;border:2px solid var(--ink);background:var(--paper-dark);">
                ${r.batch}
              </span>
              <span style="font-family:Bangers,cursive;font-size:0.6rem;letter-spacing:0.08em;padding:2px 7px;border:2px solid var(--ink);background:var(--paper-dark);">
                SEM ${r.semester}
              </span>
            </div>
            ${r.url === '#'
              ? `<span class="font-bangers" style="
                  display:inline-flex;align-items:center;gap:6px;
                  background:var(--ink-mid);color:var(--paper);
                  border-radius:4px;
                  padding:7px 14px;
                  font-size:0.85rem;letter-spacing:0.08em;
                  opacity:0.55;
                ">⏳ COMING SOON</span>`
              : `<a href="${r.url}" target="_blank" rel="noopener noreferrer"
                  class="vault-open-btn font-bangers"
                  style="
                    display:inline-flex;align-items:center;gap:6px;
                    background:var(--ink);color:var(--yellow);
                    border:none;border-radius:4px;
                    padding:7px 14px;
                    font-size:0.85rem;letter-spacing:0.08em;
                    text-decoration:none;
                    box-shadow:3px 3px 0 var(--red);
                    transition:transform 0.1s,box-shadow 0.1s;
                    cursor:pointer;
                  ">
                  📂 OPEN
                </a>`
            }
          </div>

        </div>
      </div>
    </div>
  `;
}

/* ─────────────────────────────────────────────────────────────────────────────
   WIRE VAULT EVENTS (call after renderVaultTab HTML is injected into DOM)
───────────────────────────────────────────────────────────────────────────── */
export function wireVaultEvents(container, selectedSection, rerenderFn) {
  const root = container.querySelector('#vault-root');
  if (!root) return;

  // Search input
  const searchInput = root.querySelector('#vault-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      _vaultState.search = e.target.value;
      rerenderFn();
    });
  }
  const searchClear = root.querySelector('#vault-search-clear');
  if (searchClear) {
    searchClear.addEventListener('click', () => {
      _vaultState.search = '';
      rerenderFn();
    });
  }

  // Batch buttons
  root.querySelectorAll('.vault-batch-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _vaultState.batch   = btn.dataset.batch || null;
      _vaultState.subject = 'all'; // reset subject on batch change
      rerenderFn();
    });
  });

  // Category filter buttons
  root.querySelectorAll('.vault-cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _vaultState.category = btn.dataset.cat;
      rerenderFn();
    });
  });

  // Subject tab buttons
  root.querySelectorAll('.vault-subj-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _vaultState.subject = btn.dataset.subject;
      rerenderFn();
    });
  });

  // Hover micro-interaction on open buttons
  root.querySelectorAll('.vault-open-btn').forEach(btn => {
    btn.addEventListener('mouseenter', () => {
      btn.style.transform = 'translate(-2px,-2px)';
      btn.style.boxShadow = '5px 5px 0 var(--red)';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.transform = 'none';
      btn.style.boxShadow = '3px 3px 0 var(--red)';
    });
  });
}

/** Reset vault filter state (call when leaving the Vault tab) */
export function resetVaultState() {
  _vaultState = { batch: null, subject: 'all', category: 'all', search: '' };
}
