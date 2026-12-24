# §48. Voice messages (2026-12-24)

Part of the design document: [index](../DESIGN.md).

A voice note could only be recorded somewhere else and uploaded as an audio file. Now the paperclip's menu records
one. Improvement 34 of the redesign replica. Web: `views/room/voice.ts` (a lazy chunk, the `voice` feature, with
`web/styles/voice.css`), the menu item in `views/room/composer.ts`, and the player's name in
`views/room/attachments.ts` (`isVoiceMessage`, `lib/files.ts`). Tests: `tests/unit/views/room/voice.test.ts`,
`tests/unit/views/room/voice-dialog.test.ts`, `tests/e2e/voice.spec.ts`. The server, the API and the console client
have nothing new: a voice message is an audio attachment (§17). The Android app records them too since 0.17.0, in a
sheet like the web's on a phone, as Ogg/Opus ("Voice message.ogg"; AAC ".m4a" before Android 10): docs/ANDROID.md §109.

## 48.1 The recorder

- **Record audio** ("Send a voice message", a microphone) is in the paperclip's menu, between Upload file and From
  collection, where the browser has `MediaRecorder` and `navigator.mediaDevices.getUserMedia` (a secure context). The
  paperclip is a menu when there is anything besides Upload file: collections (§31) or recording. With neither it
  opens the file chooser, as before.
- **A modal dialog**, "Voice message", like the access dialog: a card over a dimmed page, the focus kept inside and
  given back to the message box when it closes. On a phone (720px and less) it is a sheet from the bottom.
- **It opens ready, not recording.** The browser asks for the microphone on **Start**, so opening it by mistake asks
  nothing. The big button then **pauses** and **resumes** (`MediaRecorder.pause()` / `resume()`); the clock stops while
  paused. It has the focus, so Space or Enter work it.
- **What it shows**: the state with a dot ("Ready to record", "Waiting for the microphone…", "Recording" in red with
  the dot pulsing, "Paused", "10-minute limit reached", "Microphone stopped", "No microphone"), the time against
  "/ 10:00", and the sound level as bars, one per 100 ms (the RMS of an `AnalyserNode` on the same stream), the newest
  on the right; not yet recorded is a dotted line. No levels if Web Audio fails: the recording still works.
- **Limit**: 10 minutes. At 10:00 it pauses itself and says so; Send stays. At 32 kbit/s that is about 2.4 MB, far
  under the 20 MB per file (§17.1).
- **Send** (from 1 second) stops the recorder, lets go of the microphone (every track stopped) and sends at once, as
  its own message: a reply to the message being replied to, if one is (§19). The text typed and the files in the tray
  stay in the composer. If the send is refused, the recording stays in the dialog to send again.
- **Cancel**, ×, Escape and a click on the backdrop throw the recording away and let go of the microphone. No "are you
  sure": recording again is one tap. Leaving the room does the same.
- **No microphone**: refused ("Chirkle can't use your microphone. Allow it for this site in the browser's settings,
  then try again."), not found ("No microphone was found. Connect one, then try again."), or failed. Start and Send are
  disabled; Cancel has the focus. A microphone that stops while recording (unplugged, the permission taken back)
  leaves what was recorded, which can still be sent.

## 48.2 The file

- **Format**: the first the browser records of `audio/webm;codecs=opus`, `audio/ogg;codecs=opus` and `audio/mp4`
  (Safari), at `audioBitsPerSecond: 32000`. Named **"Voice message.weba"** (not `.webm`, which the app shows as a video,
  §17.5), ".ogg" or ".m4a", by the type the recorder actually made; sent with that type without its codecs.
- **The length up front**: a browser's WebM has no Duration (the header goes out while it is still recording), so a
  player would show "–:––" until it had played it all. `setWebmDuration` writes the length into Segment › Info before
  upload (replacing a Duration, or adding one and growing Info's size, and the Segment's if it has one); a file it
  doesn't understand goes as it is.

## 48.3 In the room

- A voice message plays in the room's audio player (§17.5), named **"Voice message"** with a small microphone in the
  accent, not by its file name: any audio file named as the recorder names it ("Voice message.weba", ".ogg", ".oga",
  ".opus", ".m4a"), or as PocketBase stores that ("voice_message_k3j2h1g0f9.weba"). Download keeps the file's name.
