# Plankly

A local-first plank training PWA built with React, TypeScript, Vite, and MediaPipe Pose. Workout history, schedules, and settings are stored in the browser's local storage. Pose inference runs on-device after the pose model has loaded.

## Run locally

1. Install Node.js 20+.
2. Run `npm install`.
3. Run `npm run dev` and open the local URL printed by Vite.
4. Allow camera access when starting a workout. Allow notifications in Settings to receive reminders while the app is running.

Camera access requires `localhost` or HTTPS. The first camera session downloads the MediaPipe pose model and runtime; thereafter inference is performed on-device. No camera frames are sent to a server.

If camera startup fails in the Windows app, enable both **Camera access** and **Let desktop apps access your camera** in Windows **Settings → Privacy & security → Camera**. The workout screen now reports which startup step failed and includes a retry action.

## Features

- Weekday/time schedules with editable set duration, rest, set count, progressive suggestions, and reminders.
- Side-view pose tracking, a live body-frame guide with labeled shoulder/hip/knee markers, smoothed hip-angle guidance, valid-time tracking, optional voice cues, and set/rest transitions.
- Local session history with form score and current/longest streak; configurable weekly streak-freeze days.
- PWA install metadata and a service worker that can display incoming Web Push messages.

## Notification and background limits

The web notification API cannot register a reliable alarm for a future time when a browser or installed PWA is closed. This app checks schedules while it is open and can show reminders in that state; the service worker can display a push sent by a server, but this project does not include a push server or VAPID credentials. For reliable closed-app alarms, package the same experience as a native app and use the platform's local notification scheduler.

Hardcore reminders likewise repeat only while the app remains open. Browser camera access and real-time pose inference are suspended when the operating system stops the page; the app pauses active timing and resumes when visible again.

## Tech stack

- React + TypeScript + Vite
- `@mediapipe/tasks-vision` Pose Landmarker (client-side inference)
- Notifications API, Web Speech API, service worker, and `localStorage`

## Build

```sh
npm run build
npm run preview
```

## Windows desktop installer

The Electron wrapper opens the built app in a desktop window and requests camera/notification permissions through Windows. To create a Windows NSIS installer (`Plankly Setup.exe`) on Windows, run:

```sh
npm install
npm run dist:win
```

The installer is written to `release/`. Linux cross-builds need a working Wine 11 runtime; building on Windows is recommended. The installer is unsigned, so Windows may show a SmartScreen warning. The app still needs internet for the first MediaPipe model download. Keep it open for schedule reminders; closing the desktop app stops its in-app schedule checks.
