# Nighty

Expo React Native app powered by TypeScript.

## Start the app

```bash
npm start
```

Then scan the QR code with Expo Go for Expo Go-compatible features, or press `w` for web, `a` for Android, or `i` for iOS. Native modules such as audio trimming require a development build.

## Import a shared song

On Android, run the download service on the same phone at `http://127.0.0.1:53781`. Save its API key in **Settings → Download Engine**; the app stores it in SecureStore and sends it only to the local `/mp3` endpoint.

When a YouTube URL is shared, choose either server-side download (the existing `PUT /libraries/:libraryId/songs` route) or phone-local download. The local option checks `GET /health` first and asks you to start the local service if it is unavailable. For local downloads, the app requests signed upload details from NightWrapUp, downloads the MP3 from the phone-local service, uploads it directly to Cloudinary, and calls NightWrapUp's completion endpoint. If the song is already saved, the app skips the local download and upload. The authenticated NightWrapUp token is never sent to Cloudinary.

An import modal can be dismissed so another shared URL can be started; each import is tracked independently.

After a local MP3 is downloaded, its Cloudinary upload is saved in a persistent on-device queue. Uploads start immediately and retry when the app is opened or returns to the foreground; failed items can be retried in Settings. This does not keep uploads running while Android has stopped the app. The MP3 is removed after successful completion.

Use this flow only for videos you own or are authorized to download.

## Cut a downloaded song

On iOS or Android, download a song, open it in **Offline**, and long-press the song to open the waveform editor. Save a selected section to replace that song's Cloudinary audio and local download.

Audio cutting uses native code and is not available in Expo Go or web. The app requests a signed Cloudinary upload from `POST /api/mobile/songs/:songId/audio-upload`, uploads the M4A clip directly to Cloudinary, then calls the authenticated `PUT /api/mobile/songs/:songId/audio` endpoint to replace the audio fields for that existing song ID. Cloudinary secrets remain on the server. Deploy the server changes, then build and install a native app:

```bash
npx eas build --profile preview --platform android
```

For iOS, use an EAS iOS build or build locally on macOS.

## Available scripts

- `npm start` - start the Expo development server
- `npm run android` - start the app on Android
- `npm run ios` - start the app on iOS (macOS required)
- `npm run web` - start the web build
