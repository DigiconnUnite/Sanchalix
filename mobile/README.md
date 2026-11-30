# Sanchalix for Android

The app for parents, students and teachers ([ADR-031](../Docs/23-decision-log.md#adr-031-a-react-native-android-app-instead-of-the-pwa)). React Native CLI, TypeScript, React Native Paper. Screens are described in [10-screen-specs.md](../Docs/10-screen-specs.md#android-app-adr-031-added-on-2026-11-27) and the API in [15-api-spec.md](../Docs/15-api-spec.md#android-app-adr-031-built-2026-11-27).

## Set up
1. Node 22.11 or later, **JDK 17**, and the Android SDK (`ANDROID_HOME` set, platform 36 and build tools installed through Android Studio's SDK Manager).
2. `npm install` in this folder.
3. Start the website on your machine (`npm run dev` in the repository root). The emulator reaches it at `http://10.0.2.2:3000` ([src/config.ts](src/config.ts)); a real phone on your Wi-Fi needs your machine's LAN address there instead.

## Run
- `npm start`, then `npm run android` with an emulator running or a phone connected over USB.
- Sign in with a parent, student or teacher account from the seed data. Office roles are sent to the website.

## Push notifications
1. Create a Firebase project, add an Android app with the package name `app.sanchalix.mobile`, and download `google-services.json` into `android/app/`. Without it the app builds and works, just without push.
2. In Firebase, create a service-account key (Project settings → Service accounts) and set its JSON as `FCM_SERVICE_ACCOUNT` on the server (or base64 of it). Keep it secret; don't commit it.
3. Sign in on a phone; it registers itself. Notifications from the school then arrive as pushes, apart from non-urgent ones in quiet hours, which follow when they end.

## Offline attendance
Teachers can take attendance without a connection: sheets are kept on the phone and sent when it is back online, at most once each (idempotency key). Sheets still waiting are lost if the teacher signs out, and the sign-out dialog says so.

## Check
- `npm run typecheck`, `npm run lint`, `npm test`.
- `npm run icons` after adding a key to `APP_KEYS` in [scripts/icons.mjs](scripts/icons.mjs). Icons come from the website's map, so a key must exist in `src/components/icons.tsx` first.

## Rules
- UI from React Native Paper only; icons only through [src/Icon.tsx](src/Icon.tsx) (`icon="homework"` on Paper components).
- Every string goes in [src/strings.ts](src/strings.ts), using the website's words.
- Every screen has loading, error (with "Try again") and empty states, and status shows an icon and words.
- The session token stays in the Android Keystore ([src/auth.tsx](src/auth.tsx)); files are downloaded with it and opened in the phone's viewer.
