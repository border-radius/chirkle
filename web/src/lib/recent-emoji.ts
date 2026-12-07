// The emoji I used recently (§20.4), per browser: the picker's "Recent" row and a message toolbar's one-tap reactions.
// Apart from the emoji list (lib/emoji.ts, in the picker's lazy chunk) so the toolbar doesn't load the whole list:
// what is stored is checked only to look like an emoji. Everything stored came from the list (the picker, the ":name"
// suggestions, a reaction the server took, which are only the list's), and the picker checks against the list itself.

/** How many recently used emoji are remembered. */
export const RECENT_MAX = 24;
const RECENT_KEY = "chat.recentEmoji";

/** Starts with a pictograph and is short: not a word, markup or another value someone put in storage. */
const emojiLike = (e: unknown): e is string => typeof e === "string" && e.length <= 16 && /^\p{Extended_Pictographic}/u.test(e);

/** Recently picked emoji, newest first. Empty when storage is unavailable (private mode, blocked). */
export function recentEmoji(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter(emojiLike).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** The one-tap reactions a message's toolbar offers until enough emoji have been used. */
export const QUICK_DEFAULT = ["👍", "❤️", "😂"] as const;

/** A message toolbar's one-tap reactions: my `n` most recently used emoji, newest first, topped up from QUICK_DEFAULT. */
export function quickEmoji(n: number = QUICK_DEFAULT.length): string[] {
  const recent = recentEmoji();
  return [...recent, ...QUICK_DEFAULT.filter((e) => !recent.includes(e))].slice(0, n);
}

/** Remember `emoji` (one of the picker's) as the most recently used. */
export function rememberEmoji(emoji: string): void {
  if (!emojiLike(emoji)) return;
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([emoji, ...recentEmoji().filter((e) => e !== emoji)].slice(0, RECENT_MAX)));
  } catch {
    // storage unavailable: the picker just has no "Recent" row
  }
}
