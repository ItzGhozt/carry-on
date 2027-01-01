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

- **Widget:** web apps cannot make Home Screen widgets, so `spin/widget.js` runs in the free Scriptable app.
  In Spin open Settings, *Home Screen widget*, and follow the steps there. *Copy widget* fills in your Spotify client ID.

# Burrow (`/burrow/`)
Handwritten notes and typed notes in leather travel journals. Works offline.

- **iPad:** open `/burrow/` in Safari, Share, **Add to Home Screen**, then open it from the icon.
- **Computer:** open the same address in Chrome, Edge or Safari.
- **Safety:** every stroke is saved on the device as it is made. Earlier versions of each page, a trash,
  a Dropbox folder (Settings, Backup) and a one-file backup protect against losing notes.
- Nothing is sent anywhere unless Dropbox is connected.

# Smudge (`/smudge/`)
Drawing, painting and frame-by-frame animation. Works offline.

- **iPad:** open `/smudge/` in Safari, Share, **Add to Home Screen**, then open it from the icon.
- **Drawing:** pressure and tilt brushes, layers with blend modes, selections, transform, adjustments, shapes, text and guides.
- **Animation:** the timeline has onion skin, per-frame timing and playback. *Bring to life* turns one drawing into a moving one.
- **Brushes:** imports `.brush`, `.brushset`, `.abr` and pictures. Tip, texture and main settings carry over; the feel will differ a little.
- **Files:** opens pictures and PSD; saves PNG, JPEG, PSD, GIF, MP4, animated PNG and project files.
- **Safety:** each change is saved on the device within about a second. Keep a backup file as well (gallery menu, *Back up everything*),
  because deleting the Home Screen icon deletes the artworks on the device.

`kit/` holds code shared by the apps. After changing a file there, raise `VERSION` in each app's `sw.js`.
