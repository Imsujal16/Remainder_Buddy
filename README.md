# 🕷️ Spider-Sense — THWIP!

> *"With great timetables come great reminders."*

A **Spider-Man comic-book themed Progressive Web App (PWA)** that turns complex, multi-section university timetables into smart, automated 5-minute class alerts and daily hero schedules.

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-brightgreen?style=for-the-badge&logo=vercel)](https://remainder-buddy.vercel.app)
[![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?style=for-the-badge&logo=github)](https://github.com/Imsujal16/Remainder_Buddy)

---

## 📽️ Live Application Demo

![Spider-Sense Demo](./assets/demo.gif)

---

## 📸 Screen Highlights

| 🦸‍♂️ 01. Welcome Screen | 🎨 02. Elective Subject Customizer | 📋 03. Today's Missions Dashboard |
|:---:|:---:|:---:|
| ![Welcome Screen](./assets/welcome_screen.png) | ![Subject Customizer](./assets/subject_customization.png) | ![Live Dashboard](./assets/dashboard_today.png) |

---

## ✨ Key Features

- 🕷️ **Full Comic-Book Aesthetic** — Asymmetric panels, halftone dot patterns, speech bubbles, bold ink borders, and action bursts.
- 🦸‍♂️ **9 Dynamic Spider-Man Sprites** — Rotating high-res comic poses (`sp_action`, `sp_thinking`, `sp_leap`, `sp_crouch_web`, `sp_swing_classic`, `upside_down`, `swing1`, `swing2`, `crouch`).
- ⚡ **Instant Asset Preloading** — Preloads all sprite assets into browser RAM on startup for 0ms transition delays.
- 📑 **Client-Side `.xlsx` Parser** — Drag-and-drop parsing of multi-section binary Excel timetables directly in the browser via SheetJS.
- 🎯 **Elective Choice Grouping** — Intelligently detects and merges overlapping elective slots (e.g., AD&ST / BDA / SAD / CE&DHA) into clean single-choice selectors.
- 🔔 **Serverless Background Push Notifications** — 5-minute pre-class push alerts powered by Vercel Cron jobs & Firebase Cloud Messaging (FCM).
- 🌅 **Rise & Thwip! Greeting** — Dynamic morning motivation card for the first lecture of every day.
- 📱 **Offline-First PWA** — Custom Service Worker (`sw.js`) with a Cache-First strategy for instant offline loads on iOS & Android.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Vanilla HTML5, CSS3 (CSS Variables & Keyframes), JavaScript (ES Modules) |
| **Parsing Engine** | [SheetJS (xlsx)](https://cdn.sheetjs.com/) |
| **PWA & Offline** | Web App Manifest + Service Worker API |
| **Push Notifications** | Firebase Cloud Messaging (FCM) Compat SDK |
| **Backend & Cron** | Vercel Serverless Functions + Vercel Cron |
| **Typography** | Google Fonts (*Bangers* & *Comic Neue*) |

---

## 🚀 Getting Started

### Local Development

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Imsujal16/Remainder_Buddy.git
   cd Remainder_Buddy
   ```

2. **Serve locally:**
   You can open `index.html` directly in your browser, or serve it using Node / Python:
   ```bash
   npx serve .
   # or
   python -m http.server 8080
   ```

3. **Access the app:**
   Open `http://localhost:8080` in your web browser.

> 💡 **Tip:** Add `?reset=1` to the URL to reset local state and replay onboarding from step 0.

---

## 🏗️ Architecture & Notification Pipeline

```mermaid
graph TD
    A[Student Uploads .xlsx] --> B[SheetJS Browser Parser]
    B --> C[Elective Group Detector]
    C --> D[PWA LocalStorage & SW Cache]
    D --> E[Sync Timetable to Firebase Firestore]
    F[Vercel Cron Job - Every Minute] --> G[api/notify.js Serverless Function]
    G --> H[Query Firestore Schedules]
    H --> I[Firebase Cloud Messaging API]
    I --> J[Push Notification to Student's Device 5 Min Before Class]
```

---

## 🚀 Future Roadmap

- 📝 **Assignment Deadline Tracker** — Smart reminders for submission dates and lab reports.
- 📅 **Exam Countdown Panel** — Mid-term and end-term exam date countdowns with comic progress bars.
- ✅ **Comic To-Do List** — Built-in task manager with action bursts when completing tasks!

---

## ⚠️ Known Limitations & Transparencies

- **Internet Needed for Remote Push:** The PWA UI runs 100% offline, but remote background 5-minute push notifications require network connectivity to arrive from FCM.
- **iOS Backgrounding:** Android delivers FCM push notifications even if the app process is terminated. iOS requires the PWA to remain in background app refresh state due to Web Push restrictions.

---

## 📄 License & Credits

Distributed under the MIT License. Built with 🕸️ by [Sujal](https://github.com/Imsujal16).

> *"With great timetables come great reminders."*
