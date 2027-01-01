/// <reference path="../../types/pocketbase.d.ts" />
// A message's reactions (DESIGN.md §20), for the hooks that read them (lib/inbox.js) or bring them from elsewhere
// (telegram/, federation/). POST /api/chat/reactions is in Go (server/reactions.go), which says the same of them.

/**
 * @typedef {{ emoji: string, users: string[] }} Reaction
 */

/**
 * Most different emoji on one message (QA BUG-258). One person may add as many of them as they like: their reactions
 * to a message are one row in its author's Mentions & replies (lib/inbox.js), however many there are.
 */
const MAX_EMOJI = 20;

/**
 * A message's reactions, in the order they were first added. Anything malformed is dropped.
 * @param {core.Record} rec
 * @returns {Reaction[]}
 */
function reactionsOf(rec) {
  /** @type {unknown} */
  let raw;
  try {
    raw = JSON.parse(rec.getString("reactions") || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r) => r && typeof r.emoji === "string" && Array.isArray(r.users))
    .map((r) => ({ emoji: r.emoji, users: r.users.filter((/** @type {unknown} */ u) => typeof u === "string") }))
    .filter((r) => r.users.length > 0);
}

/**
 * `list` with `user`'s `emoji` reaction added (`on`) or removed; null when that changes nothing. A new emoji goes
 * last, and an emoji nobody uses any more goes away.
 * @param {Reaction[]} list
 * @param {string} emoji
 * @param {string} user
 * @param {boolean} on
 * @returns {Reaction[] | null}
 */
function setReaction(list, emoji, user, on) {
  const r = list.find((x) => x.emoji === emoji);
  const has = !!r && r.users.includes(user);
  if (has === on) return null;
  if (on) return r ? list.map((x) => (x === r ? { emoji, users: [...x.users, user] } : x)) : [...list, { emoji, users: [user] }];
  return list.map((x) => (x === r ? { emoji, users: x.users.filter((u) => u !== user) } : x)).filter((x) => x.users.length > 0);
}

/**
 * Why `user`'s new `emoji` reaction can't be added to `list` (a message's), "" when it can: at most MAX_EMOJI
 * different emoji (QA BUG-258). Taking one back is always fine.
 * @param {Reaction[]} list
 * @param {string} emoji
 * @param {string} user
 */
function overLimit(list, emoji, user) {
  if (list.some((r) => r.emoji === emoji && r.users.includes(user))) return "";
  if (!list.some((r) => r.emoji === emoji) && list.length >= MAX_EMOJI)
    return `A message can have at most ${MAX_EMOJI} different reactions.`;
  return "";
}

module.exports = { overLimit, reactionsOf, setReaction };
