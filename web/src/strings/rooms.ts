// The user-facing text of views/rooms.ts (docs/REFACTOR.md item 56): one module per source file, so a lazy
// screen's text stays in its own chunk. Copy changes here; a translation would replace these.

export const ROOMS = "Rooms";
export const PROFILE_AND_SETTINGS = "Your profile and settings";
export const profileAndSettings = (name: string) => `${name}, profile and settings`;
export const YOURE_READING_AS_A_GUEST_ONLY = "You're reading as a guest. Only Open Air rooms are listed.";
export const LOG_IN = "Log in";
export const SIGN_UP = "Sign up";
export const COULDNT_LOAD_ROOMS_CHECK_YOUR_CONNECTION = "Couldn't load rooms. Check your connection. ";
export const RETRY = "Retry";
export const couldntUnhide = (room: string, why: string) => `Couldn't unhide “${room}”. ${why}`;
export const couldntArchive = (archived: boolean, room: string, why: string) =>
  `Couldn't ${archived ? "archive" : "unarchive"} “${room}”. ${why}`;
export const COULDNT_OPEN_THE_PEOPLE_SEARCH_CHECK = "Couldn't open the people search. Check your connection.";
export const couldntOpenTheConversationWith = (name: string | number, why: string | number) =>
  `Couldn't open the conversation with “${name}”. ${why}`;
export const UNHIDE = "Unhide";
export const UNARCHIVE = "Unarchive";
export const HIDDEN_ARCHIVED = "Hidden & archived";
export const HIDDEN = "Hidden";
export const ARCHIVED = "Archived";
export const NEW_ROOM = "New room";
export const NEW_MESSAGE = "New message";
export const NEW_COLLECTION = "New collection";
export const DIRECT_MESSAGES = "Direct messages";
export const COLLECTIONS = "Collections";
export const MENTIONS_REPLIES = "Mentions & replies";
export const NO_OTHER_ROOMS_HIDDEN_AND_ARCHIVED = "No other rooms. Hidden and archived ones are listed below.";
export const NO_ROOMS_YET_CREATE_THE_FIRST = "No rooms yet. Create the first one.";
export const OPEN_AIR_ROOMS = "Open Air rooms";
export const NO_OPEN_AIR_ROOMS_YET_LOG = "No Open Air rooms yet. Log in to see the others.";
export const NEW = " new";
export const ITEM = " item";
export const ITEMS = " items";
export const mentionsYouOf = (at: number, unread: number | string) =>
  ` ${at === 1 ? "mention of you or reply" : "mentions of you or replies"}, ${unread} unread`;
export const BY = "by ";
/** "Maya", "Maya and Sam", "Maya, Sam and Leo". */
const names = (list: string[]) => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
export const fromPeople = (list: string[]) => `From ${names(list)}`;
export const newFrom = (n: number | string, list: string[]) => `, ${n} new, from ${names(list)}`;
/** A room row's faces, read out: ", 2 mentions of you or replies from Maya and Sam, 5 unread". */
export const mentionsYouFrom = (at: number | string, list: string[], unread: number | string) =>
  `, ${at} ${at === 1 ? "mention of you or reply" : "mentions of you or replies"} from ${names(list)}, ${unread} unread`;
export const UNREAD = " unread";
/** A room row's hover title (native tooltip): how many unread, and how many of them are addressed to you. */
export const unreadTitle = (n: number, at: number) => {
  const count = n > 99 ? "99+" : String(n);
  const main = `${count} unread ${n === 1 ? "message" : "messages"}`;
  if (!at) return main;
  return `${main}, ${at > 99 ? "99+" : at} ${at === 1 ? "mentions you or replies to you" : "mention you or reply to you"}`;
};
export const COULDNT_OPEN_THE_FORM_CHECK = "Couldn't open the form. Check your connection.";
export const DISCOVER_COLLECTIONS = "Discover collections";
export const DISCOVER_PUBLIC_COLLECTIONS = "Discover public collections";
export const GROUP_ROOMS = "Group rooms";
export const UNTITLED = "Untitled";
export const NO_ROOMS_HERE_RIGHT_NOW = "No rooms here right now. ";
export const CREATE_ONE = "Create one";
export const couldntSaveYourGroups = (why: string) => `Couldn't save your groups. ${why}`;
