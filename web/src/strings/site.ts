// The user-facing text of views/site.ts (docs/REFACTOR.md item 56): one module per source file, so a lazy
// screen's text stays in its own chunk. Copy changes here; a translation would replace these.

export const BACK_TO_ROOMS = "Back to rooms";
export const SITE_SETTINGS = "Site settings";
export const LOADING = "Loading…";
export const ONLY_ADMINS = "Only this site's admins can change its settings.";
export const SAVE = "Save";
export const SAVED = "Saved.";
export const NAME_AND_LOGO = "Name and logo";
export const LOGO = "Logo";
export const CHANGE_LOGO = "Change logo";
export const REMOVE = "Remove";
export const LOGO_HINT = "SVG, PNG, JPEG, WebP or GIF, up to 1 MB.";
export const CHOOSE_AN_IMAGE = "Choose an SVG, PNG, JPEG, WebP or GIF image.";
export const LOGO_TOO_LARGE = "That image is too large (max 1 MB).";
export const SITE_NAME = "Site name";
export const NAME_HINT = "Shown in the sidebar, on the login page and in the browser tab.";
export const NAME_EMPTY = "The site needs a name.";
export const nameTooLong = (max: string | number) => `Must be no more than ${max} characters.`;
export const SIGNUPS = "Signing up";
export const INVITE_ONLY = "Only with an invite code";
export const INVITE_CODE = "Invite code";
export const SIGNUPS_OPEN = "Anyone who can open the site can sign up.";
export const SIGNUPS_CODE = "Signing up needs this code. People who already have an account keep it.";
export const SIGNUPS_CLOSED = "Without a code, nobody can sign up.";
export const USAGE_STATISTICS = "Usage statistics";
export const STATS_HINT = "How many people are online and use the app, as counts. Only admins see them.";
export const RECORD_STATISTICS = "Record statistics";
export const OPEN_STATISTICS = "Open statistics";
export const LINKED_SERVERS = "Linked servers";
export const LINKED_HINT = "Share rooms and direct messages with other Chirkle servers, once their admins agree.";
export const ALLOW_LINKING = "Allow linking";
export const ANDROID_APP = "Android app";
export const OLDEST_VERSION = "Oldest version code allowed";
export const VERSION_HINT = "Older apps ask to be updated. 0 allows every version.";
export const WHOLE_NUMBER = "Enter a whole number, 0 or more.";
