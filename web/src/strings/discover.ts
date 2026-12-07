// The user-facing text of views/discover.ts (docs/REFACTOR.md item 56): one module per source file, so a lazy
// screen's text stays in its own chunk. Copy changes here; a translation would replace these.

export const DISCOVER = "Discover";
export const BACK_TO_ROOMS = "Back to the rooms";
export const SEARCH_PUBLIC_COLLECTIONS = "Search public collections";
export const LEAD = "Public collections from everyone here. Follow one to keep it in your sidebar.";
export const SORT = "Sort";
export const sortLabel = (sort: "popular" | "new" | "following") => (sort === "popular" ? "Popular" : sort === "new" ? "New" : "Following");
export const empty = (sort: "popular" | "new" | "following") =>
  sort === "following"
    ? "You don't follow any collections yet. Follow one to see it here and in your sidebar."
    : "No public collections yet.";
export const nothingMatches = (q: string) => `No public collection matches “${q}”.`;
export const LOADING = "Loading…";
export const SHOW_MORE = "Show more";
export const FOLLOW = "Follow";
export const FOLLOWING = "Following";
export const YOU = "You";
export const followLabel = (on: boolean, name: string) => `${on ? "Following" : "Follow"} ${name}`;
export const items = (n: number) => (n === 1 ? "1 item" : `${n} items`);
export const couldntFollow = (on: boolean, name: string, why: string) => `Couldn't ${on ? "follow" : "stop following"} “${name}”. ${why}`;
export const couldntLoad = (why: string) => `Couldn't load the collections. ${why}`;
