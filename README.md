# Carry-on

A personal video library for iPad that works with no internet.
Videos are copied into the app's own storage on the iPad. Nothing is uploaded.

## Install on iPad
1. With internet on, open this site's GitHub Pages address in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open **Carry-on from the Home Screen icon** (not from Safari). The bottom of the
   screen should say "Ready to use offline".
4. Tap **Add videos** and choose your videos (and any .srt subtitle files).
5. Tap **Check before your flight** at the bottom, then try it in airplane mode.

## Notes
- Plays MP4, M4V and MOV. Convert MKV or AVI to MP4 first.
- Always open it from the Home Screen icon. Clearing Safari's website data erases the library.
- Needs iPadOS 17 or later for large libraries.

# Spin (`/spin/`)
A record player for the song playing in Spotify.

# Burrow (`/burrow/`)
Handwritten notes and typed notes in leather travel journals. Works offline.

- **iPad:** open `/burrow/` in Safari, Share, **Add to Home Screen**, then open it from the icon.
- **Computer:** open the same address in Chrome, Edge or Safari.
- **Safety:** every stroke is saved on the device as it is made. Earlier versions of each page, a trash,
  a Dropbox folder (Settings, Backup) and a one-file backup protect against losing notes.
- Nothing is sent anywhere unless Dropbox is connected.

`kit/` holds code shared by the apps. After changing a file there, raise `VERSION` in each app's `sw.js`.
