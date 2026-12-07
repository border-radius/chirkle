// The user-facing text of views/groups.ts (docs/REFACTOR.md item 56): one module per source file, so a lazy
// screen's text stays in its own chunk. Copy changes here; a translation would replace these.

export const ROOM_GROUPS = "Room groups";
export const BACK_TO_ROOMS = "Back to the rooms";
export const NEW_GROUP = "New group";
export const LEAD =
  "Make groups for your rooms and drag rooms between them. A room is in one group at a time; rooms in none of yours stay in Rooms. Your groups sit above Rooms in the sidebar, and only you see them.";
export const ROOMS = "Rooms";
export const UNTITLED = "Untitled";
export const DEFAULT = "Default";
export const GROUP_NAME = "Group name";
export const DRAG_ROOMS_HERE = "Drag rooms here";
export const EVERY_ROOM_IS_IN_A_GROUP = "Every room is in a group of yours";
export const roomsIn = (name: string) => `Rooms in ${name}`;
export const moveTo = (room: string) => `Move ${room} to`;
export const rename = (name: string) => `Rename ${name}`;
export const RENAME = "Rename";
export const deleteGroup = (name: string) => `Delete ${name}`;
export const DELETE_TITLE = "Delete group (its rooms go back to Rooms)";
export const inviteTo = (name: string) => `Invite people to every room in ${name}`;
export const INVITE_TITLE = "Invite to every room in the group";
export const INVITE_LINK = "Invite link";
export const ADD_PEOPLE = "Add people";
export const LINK = "Invite link";
export const COPY = "Copy";
export const COPIED = "Copied";
export const CREATE_LINK = "Create a link";
export const LINK_EXPIRES = "Link expires";
export const expiresIn = (days: number) => (days === 1 ? "Expires in 1 day" : `Expires in ${days} days`);
export const LOADING = "Loading…";
export const SEARCH_PEOPLE = "Search people";
export const SEARCH_PEOPLE_TO_ADD = "Search people to add";
export const IN_EVERY_ROOM = "In every room";
export const NO_ONE_FOUND = "No one found.";
/** "#a, #b and #c". */
export const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));
export const joins = (rooms: string) => `Joins ${rooms}.`;
export const to = (rooms: string) => `To ${rooms}`;
export const youCanInviteTo = (n: number, of: number) => ` You can invite to ${n} of ${of} rooms: the private ones you manage.`;
export const NOTHING_TO_INVITE_TO = "None of these rooms is a private room you manage. Everyone here sees the public ones already.";
export const addTo = (who: string[], rooms: number) =>
  `Add ${who.length === 0 ? "" : who.length === 1 ? `${who[0]} ` : `${who.length} people `}to ${rooms === 1 ? "1 room" : `${rooms} rooms`}`;
export const added = (who: string[], rooms: string) => `Added ${list(who)} to ${rooms}.`;
export const roomsFull = (rooms: string) => ` ${rooms} had no room left.`;
export const couldntSave = (why: string) => `Couldn't save your groups. ${why}`;
export const couldntLoad = (why: string) => `Couldn't load the invite. ${why}`;
export const couldntAdd = (why: string) => `Couldn't add them. ${why}`;
export const couldntMakeLink = (why: string) => `Couldn't make the link. ${why}`;
