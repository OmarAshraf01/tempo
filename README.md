# Tempo

A small, colourful task app for Android. English only, local only: no account, no sync, no backend.

## What it does

- A white theme by default: white surfaces, near-black text, teal kept for accents. Dark is an option in Settings.
- Four tabs: Today, Upcoming, Browse, Search.
- Upcoming is an agenda with a month strip at the top. Tap a day to jump to it, tap "+ Add a task" under any day to add straight to that date.
- Browse holds Inbox, Unplanned (tasks with no date), Done, every list, and Settings.
- A calendar picker in the task sheet, so any date is two taps away.
- Quick add that understands plain English: "Dentist Friday at 4pm", "Water plants every day", "Pay rent 1 month", "Call mom at 5pm". The arrow next to the field opens the full sheet with the typed words already parsed.
- Steps inside a task, priorities, lists with colours, and labels: `@errand` in quick add, chips in the task sheet, one row per label in Browse, and a view per label.
- Stats: today, this week, a day streak and all time, a bar per day for the last two weeks, and finished-versus-open per list.
- Repeating tasks: daily, weekly, monthly. Completing one creates the next with its steps reset.
- Native reminders: an exact alarm per dated task, a notification at the due time, tap to open that task.
- A native Today widget: priority-coloured rows, tap the circle to complete, tap a row to open the task.
- Light and dark themes, following the system or set by hand.
- Search, sort by priority or time, "move overdue to today", "move today to tomorrow".

## How it is built

The UI is HTML, CSS and JavaScript in `assets/`, shown in a WebView. The native layer is small Java: storage mirror, alarms, notifications, the widget and the system-bar theming. There is no Gradle and no framework: `build.sh` calls `aapt2`, `javac`, `d8`, `zipalign` and `apksigner` directly.

    ./build.sh <versionCode> <versionName> <output.apk>

It needs an Android SDK (build-tools and a platform android.jar) and a JDK 17. Paths are read from `$HOME/sdk` and `$HOME/jdk`; adjust `build.sh` for your setup. Signing uses `tempo-release.jks`, which is not in this repository.

## Tests

Two suites run the real app in Chrome against the real `assets/`:

    node tools/test.js        # 86 checks: parsing, dates, repeats, filters, views, persistence, import
    node tools/tap-test.js    # 65 controls tapped at real touch coordinates, each with an expected result

Both need `puppeteer-core` and a Chrome binary; `tools/harness.js` serves `assets/` on port 8765 and seeds a store.

## Permissions

- `POST_NOTIFICATIONS`: to show task reminders. Asked when a task with a time is first saved, not at launch.
- `SCHEDULE_EXACT_ALARM`: so a reminder fires at the minute it was set for. Checked at runtime; the app routes to the system screen when it is off.
- `RECEIVE_BOOT_COMPLETED`: alarms do not survive a reboot, so they are rebuilt on boot and after an app update.
- `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`: optional. Some phones (Huawei and others) kill background apps, which drops reminders. The app offers the system prompt and falls back to the battery-optimisation list.
- `VIBRATE`: notification vibration.

## Data

Everything lives on the device: `localStorage` for the web layer, a small mirrored snapshot in `SharedPreferences` for the widget and the alarm scheduler. Nothing is sent anywhere.
