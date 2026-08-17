# 🕷️ Spider-Sense — The Campus Superhero OS (v4.0)

> *"No matter how many hits you take, you always find a way to come back."* 💥
> 
> **Built by a student, for the students — completely independent and 10x more powerful! ⚡**

[![Live App](https://img.shields.io/badge/Live_App-Vercel-brightgreen?style=for-the-badge&logo=vercel)](https://remainder-buddy.vercel.app)
[![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?style=for-the-badge&logo=github)](https://github.com/Imsujal16/Remainder_Buddy)
[![PWA](https://img.shields.io/badge/PWA-Ready-orange?style=for-the-badge&logo=pwa)](https://remainder-buddy.vercel.app)
[![Tech](https://img.shields.io/badge/100%25-Vanilla_Stack-yellow?style=for-the-badge&logo=javascript)](https://remainder-buddy.vercel.app)
[![License](https://img.shields.io/badge/License-MIT-red?style=for-the-badge)](./LICENSE)

---

## 📽️ Live Application Demo (v4.0)

![Spider-Sense v4.0 Live Demo](./assets/demo.gif)

---

## ⚡ The Superhero Arsenal (v4.0 Features)

### ⏰ 1. Spider-Sense Class Alerts
- **Lockscreen Push Notifications:** Receive automatic background alerts 5–10 minutes before every lecture or lab.
- **Exact Room & Lab Coordinates:** Displays room numbers (e.g. *GA202B*, *NB315*) directly on your lockscreen so you never run up the wrong stairs.
- **Live Countdown Radars:** Hero header with real-time countdown to your upcoming class.

### 🕸️ 2. Spider-Web (Community Hub)
- **Safe & Anonymous Peer-to-Peer Feed:** Discuss campus life, share memes, and ask academic doubts.
- **Hero Aliases:** Posts and comments are protected behind random superhero aliases while authenticated via verified `@bmu.edu.in` accounts.
- **Upvoting & Real-Time Threads:** Community engagement without identity leaks.

### 📚 3. Spider-Vault (Academic Locker)
- **Centralized Exam Archive:** Instant 1-tap access to Previous Year Question Papers (PYQs), curated notes, and syllabus links.
- **Subject-Wise Organization:** Clean comic cards categorizing study materials by semester and course.

### 📋 4. Task-Slinger (Google Classroom Sync)
- **Assignment Tracker:** Direct OAuth sync with Google Classroom to pull upcoming homework, labs, and projects.
- **Smart AI Action Breakdown:** 1-tap AI analysis breaking complex assignment briefs into bite-sized, actionable milestones.
- **Deadline Reminders:** Never lose marks to an 11:59 PM submission deadline again.

### 📑 5. Universal Timetable Engine
- **In-Browser XLSX Parser:** Drag-and-drop university timetable Excel sheets. Uses [SheetJS](https://cdn.sheetjs.com/) for 100% client-side binary parsing.
- **Smart Elective Filter:** Automatically detects overlapping elective slots (e.g. *ADS / BDA / RTL / CS*) and lets students pick their exact subjects in 1 tap.

### 📱 6. Offline-First Comic PWA
- **Zero-Bloat Vanilla Architecture:** Blazing fast load times with custom Service Worker caching (`sw.js`).
- **Comic-Book UI:** Asymmetric comic panels, speech bubbles, halftone dot textures, interactive sound effects (*THWIP!*), and dynamic Spider-Man action poses.

---

## 🏗️ Technical Architecture

Spider-Sense is built entirely on a **100% Vanilla Web Stack** (HTML5, CSS3, ES Modules) paired with a serverless cloud backend.

```mermaid
graph TD
    subgraph Client ["📱 Student PWA (Vanilla JS + SW)"]
        A["Student Uploads Timetable .xlsx"] --> B["SheetJS Client Parser"]
        B --> C["Section & Elective Normalizer"]
        C --> D["Local Cache & IndexedDB"]
        D --> E["Sync Section Doc to Firestore"]
        M["Google Classroom OAuth"] --> N["Task-Slinger Dashboard"]
    end

    subgraph Backend ["⚡ Serverless Infrastructure"]
        F["Vercel Cron Daemon"] -->|Every Minute| G["api/notify.js"]
        G -->|"O(sections) Query"| H[("Firebase Firestore: sections/")]
        G -->|"HTTP v1 API"| I["Firebase Cloud Messaging (FCM)"]
        K["Google Refresh Token Proxy"] -->|"Silent Session Refresh"| L["api/refresh-token.js"]
    end

    I -->|"Lockscreen Push Alert"| J["🔔 Student Lockscreen: Room & Class"]
```

### 💡 High-Efficiency Scaling: `O(sections)` Firestore Design
Instead of creating a Firestore document per student (which requires millions of daily reads), Spider-Sense maps schedules per section:
- `sections/{sectionId}` stores `{ timetable, tokens: { [token]: { chosenSubjects, name } } }`
- **Result:** 20 sections = only 20 doc reads per cron tick (~13,200 reads/day).
- **Zero Server Costs:** Effortlessly serves hundreds of active students well within Firebase's free Spark tier (50,000 reads/day).

---

## 🛠️ Tech Stack & Dependencies

| Area | Technologies |
|---|---|
| **Frontend Core** | Vanilla HTML5, CSS3 (Custom Variables, Animations), ES6+ JavaScript Modules |
| **PWA & Offline** | Web App Manifest, Service Worker API, IndexedDB Cache |
| **Parsing Engine** | [SheetJS (xlsx)](https://cdn.sheetjs.com/) (Loaded via CDN) |
| **Database & Auth** | Firebase Firestore, Firebase Authentication (Google OAuth), Firebase Cloud Messaging (FCM) |
| **Serverless & Crons** | Vercel Edge Serverless Functions + Vercel Cron |
| **AI Integration** | Google Gemini API (via serverless proxy) |
| **Typography & Audio** | Google Fonts (*Bangers*, *Comic Neue*), Web Audio API |

---

## 🚀 Getting Started

### Prerequisites
- Node.js (v18+) or any static HTTP server (Python, Live Server, `npx serve`).

### Local Development

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Imsujal16/Remainder_Buddy.git
   cd Remainder_Buddy
   ```

2. **Run a local server:**
   ```bash
   # Using npx serve:
   npx serve .

   # Or using Python 3:
   python -m http.server 8080
   ```

3. **Open the application:**
   Visit `http://localhost:8080` in your web browser.

> 💡 **Dev Tip:** Append `?reset=1` to the URL to clear local storage and replay the interactive onboarding flow from step 1.

---

## 📂 Project Structure

```text
├── api/                       # Vercel Serverless Functions
│   ├── notify.js              # Cron background notification dispatcher
│   ├── assignment-reminders.js# Google Classroom deadline alert cron
│   ├── refresh-token.js       # Silent Google OAuth refresh handler
│   └── gemini-proxy.js        # AI step breakdown proxy
├── assets/                    # Tracked demo media & previews
│   └── demo.gif               # High-res v4.0 walkthrough demo
├── sound assets/              # Comic Web Audio sound effects
├── src/                       # Application source code
│   ├── app.js                 # App initialization, SW updates & router
│   ├── auth.js                # Firebase Google OAuth & session manager
│   ├── auth-ui.js             # Hero login & alias selection modal
│   ├── classroom.js           # Google Classroom OAuth & API fetcher
│   ├── classroom-ui.js        # Task-Slinger UI & AI action planner
│   ├── community.js           # Spider-Web feed, posts & upvotes logic
│   ├── community-ui.js        # Spider-Web feed comic interface
│   ├── dashboard.js           # Core comic dashboard & timetable views
│   ├── firebase-config.js     # Firestore & FCM modular SDK config
│   ├── notifications.js       # Web Push & FCM token manager
│   ├── onboarding.js          # Interactive setup & section picker
│   ├── sound.js               # Web Audio API comic sound player
│   ├── sprite.js              # Dynamic Spider-Man character poses
│   ├── style.css              # Comic-book design system & theme
│   ├── vault.js               # Spider-Vault PYQs & notes manager
│   └── xlsx-parser.js         # Client-side Excel parsing engine
├── index.html                 # Main PWA entrypoint
├── sw.js                      # Service Worker (Cache & Web Push)
├── manifest.json              # Web App Manifest
├── LICENSE                    # MIT License
└── vercel.json                # Vercel serverless & cron config
```

---

## 📄 License & Credits

Distributed under the **MIT License**. See [`LICENSE`](./LICENSE) for more information.

Built with ❤️ and 🕸️ by **[Sujal](https://github.com/Imsujal16)**.

> *"With great timetables come great reminders."* THWIP! 🕷️✨
