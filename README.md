# 🕷️ Web Slinger Reminders — THWIP!

A **Spider-Man themed Progressive Web App** that turns your 5th Semester timetable into smart comic-book style reminders.

## ✨ Features

- **Comic-book UI** — asymmetric panels, bold ink borders, action bursts, speech bubbles
- **4 Spider-Man sprites** — `upside_down`, `swing1`, `swing2`, `crouch` as your guide
- **5-step onboarding** — Welcome → How It Works → Pick Your Class → Install → Notifications
- **XLSX timetable parser** — reads the 2024 Batch 5th Sem timetable format
- **5-minute reminders** — browser notifications fire before every class
- **Fully offline** — Service Worker caches the entire app
- **PWA installable** — "Add to Home Screen" on iOS & Android

## 🚀 How to Run

1. Open `index.html` in **Chrome** or use **VS Code Live Server**
2. Or serve locally:
   ```bash
   npx serve .
   ```
3. Open `http://localhost:3000`

> Add `?reset=1` to the URL to replay onboarding from scratch.

## 📁 Project Structure

```
alpha/
├── index.html          ← PWA shell
├── manifest.json       ← PWA manifest (name: Web Slinger Reminders)
├── sw.js               ← Service Worker (cache-first, offline support)
├── src/
│   ├── app.js          ← Main orchestrator
│   ├── onboarding.js   ← 5-step OnboardingGuide component
│   ├── dashboard.js    ← ComicDashboard (Today / Week / Upload tabs)
│   ├── sprite.js       ← SpriteRenderer (SVG → PNG fallback)
│   ├── notifications.js← Reminder engine (5 min before class)
│   ├── xlsx-parser.js  ← Timetable XLSX parser
│   └── style.css       ← Full comic design system
├── crouch.svg / .png
├── upside_down.svg / .png
├── swing 1.svg / .png
└── swing2.svg / .png
```

## 🗂️ Timetable Format

The parser is tuned for the **"2024 Batch — V Sem"** format:
- Row 1: Section name + time slots (9:00 AM → 5:00 PM)
- Rows 2–6: MON–FRI with `Subject Room` in each cell
- Supports all sections: CSE I–VIII, ME, ECoM

## 🛠️ Tech Stack

| Layer | Tech |
|---|---|
| Core | Vanilla HTML + CSS + JS (ES Modules) |
| Fonts | Bangers + Comic Neue (Google Fonts) |
| XLSX | SheetJS (CDN) |
| PWA | Web App Manifest + Service Worker |
| Notifications | Browser Notification API |

---

Made with 🕸️ by Web Slinger. *"With great timetables come great reminders."*
