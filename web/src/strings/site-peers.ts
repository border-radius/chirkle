// The user-facing text of views/site-peers.ts (docs/REFACTOR.md item 56): one module per source file, so a lazy
// screen's text stays in its own chunk. Copy changes here; a translation would replace these.

export const PAIRED_SERVERS = "Paired servers";
export const PAIR_WITH_A_SERVER = "Pair with a server";
export const PAIR_HINT =
  "Its admin gets the request and accepts it there. Rooms are then shared one by one, in the server's admin UI (fed_shares).";
export const ADDRESS = "Address";
export const ADDRESS_EXAMPLE = "https://chat.example.com";
export const LABEL = "Label";
export const labelHint = (label: string) => `Its people show as “Ann (${label})”. 1 to 8 characters.`;
export const DIRECT_MESSAGES = "Direct messages between the two";
export const ASK_TO_PAIR = "Ask to pair";
export const ASKING = "Asking…";
export const ENTER_ITS_ADDRESS = "Enter the other server's address.";
export const ENTER_A_LABEL = "Enter a label of 1 to 8 characters, without spaces or brackets.";
export const ACCEPT = "Accept";
export const DECLINE = "Decline";
export const WITHDRAW = "Withdraw";
export const REMOVE = "Remove";
export const UNPAIR = "Unpair…";
export const UNPAIR_ACTION = "Unpair";
export const CANCEL = "Cancel";
export const unpairQuestion = (name: string) =>
  `Unpair ${name}? Rooms shared with it stop being shared: their copies are archived, and direct messages with its people become read-only.`;
export const PAIRED = "Paired";
export const PAUSED = "Paused";
export const WAITING = "Waiting for its admin to accept";
/** How the server's own note on such a request starts (pb_hooks/federation/peers.js UNREACHED): matched, not shown. */
export const UNREACHED_PREFIX = "Can't be reached yet";
export const NOT_DELIVERED = "Not asked yet: it can't be reached. Tried again every minute.";
export const ASKS_TO_PAIR = "Asks to pair with this server";
export const COULDNT_LOAD = "The paired servers couldn't be loaded.";
