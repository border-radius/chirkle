// The user-facing text of views/room/voice.ts (docs/REFACTOR.md item 56): one module per source file, so a lazy
// screen's text stays in its own chunk. Copy changes here; a translation would replace these.

export const VOICE_MESSAGE = "Voice message";
export const CANCEL_VOICE_MESSAGE = "Cancel voice message";
export const CANCEL = "Cancel";
export const SEND = "Send";
export const SEND_VOICE_MESSAGE = "Send voice message";
export const START = "Start";
export const PAUSE = "Pause";
export const RESUME = "Resume";
export const START_RECORDING = "Start recording";
export const PAUSE_RECORDING = "Pause recording";
export const RESUME_RECORDING = "Resume recording";
export const READY_TO_RECORD = "Ready to record";
export const WAITING_FOR_THE_MICROPHONE = "Waiting for the microphone…";
export const RECORDING = "Recording";
export const PAUSED = "Paused";
export const NO_MICROPHONE = "No microphone";
export const MICROPHONE_STOPPED = "Microphone stopped";
export const limitReached = (minutes: string | number) => `${minutes}-minute limit reached`;
export const outOf = (max: string | number) => ` / ${max}`;
export const MICROPHONE_BLOCKED = "Chirkle can't use your microphone. Allow it for this site in the browser's settings, then try again.";
export const MICROPHONE_NOT_FOUND = "No microphone was found. Connect one, then try again.";
export const MICROPHONE_FAILED = "The microphone couldn't be started. Try again.";
export const COULDNT_SEND = "The voice message couldn't be sent. Try again.";
