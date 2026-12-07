// Room invite links (DESIGN.md §44) and a room group's (§47.3): the part of the API (api.ts) only the access dialog, the
// invite pages and Room groups use, split out so it loads with them (a lazy chunk, `Api.invites()`), not on the app's
// critical path (§7.7).

import type { PbClient } from "./pb.ts";

/** A private room's invite link (GET /api/chat/rooms/{room}/invite). */
export interface Invite {
  /** The secret in the link: /invite/<token>. */
  token: string;
  created: string;
  /** When it stops working. */
  expires: string;
  /** How many people joined by it. */
  uses: number;
}

/** Where a link goes (GET /api/chat/invites/{token}). */
export interface InvitePreview {
  room: { id: string; name: string; members: number };
  /** Who made the link. */
  by: string;
  expires: string;
  /** Are you in the room already? */
  member: boolean;
}

/** A room group's link (GET /api/chat/groups/{group}/invite): /join/<token>, and the rooms it joins now. */
export interface GroupInvite {
  invite: Invite | null;
  /** The group's private rooms you may invite to: the ones the link joins. */
  rooms: string[];
  /** How many rooms the group has that you can see. */
  total: number;
}

/** Where a group's link goes (GET /api/chat/joins/{token}). */
export interface JoinPreview {
  group: { name: string };
  rooms: { id: string; name: string; members: number }[];
  by: string;
  expires: string;
  /** Are you in all of them already? */
  member: boolean;
}

/** What adding people to a group's rooms did (POST /api/chat/groups/{group}/members). */
export interface Added {
  rooms: string[];
  /** Person → the rooms they were added to (not those they were in). */
  added: Record<string, string[]>;
  /** Rooms that had no room left. */
  full: string[];
}

/** How long a new link works: the server's choices. */
export const INVITE_DAYS = [1, 7, 30] as const;
export type InviteDays = (typeof INVITE_DAYS)[number];

export interface InviteApi {
  /** The room's working link, or null (its creator or a moderator in it). */
  get(room: string, signal?: AbortSignal): Promise<Invite | null>;
  /** A new link, replacing the room's last one. */
  make(room: string, days: InviteDays): Promise<Invite>;
  /** The link stops working. */
  revoke(room: string): Promise<void>;
  /** Where a link goes; rejects with a 404 when it doesn't work. Guests too. */
  preview(token: string, signal?: AbortSignal): Promise<InvitePreview>;
  /** Join its room (signed in); resolves to the room's id. */
  join(token: string): Promise<string>;

  /** Your group's link (or null) and the rooms it joins. */
  group(group: string, signal?: AbortSignal): Promise<GroupInvite>;
  /** A new link for your group, replacing its last one. */
  makeGroup(group: string, days: InviteDays): Promise<GroupInvite>;
  /** Your group's link stops working. */
  revokeGroup(group: string): Promise<void>;
  /** Where a group's link goes; rejects with a 404 when it doesn't work. Guests too. */
  previewGroup(token: string, signal?: AbortSignal): Promise<JoinPreview>;
  /** Join every room a group's link joins (signed in); resolves to the rooms you are in now. */
  joinGroup(token: string): Promise<{ rooms: string[]; full: string[] }>;
  /** Add people to every private room of your group you may invite to. */
  addToGroup(group: string, users: readonly string[]): Promise<Added>;
}

/** Built by api.ts with its client (which tells onRejected listeners) and its error wrapping. */
export function createInviteApi(pb: PbClient, wrap: <T>(p: Promise<T>) => Promise<T>): InviteApi {
  const path = (room: string) => `/api/chat/rooms/${encodeURIComponent(room)}/invite`;
  const link = (token: string) => `/api/chat/invites/${encodeURIComponent(token)}`;
  const groupPath = (group: string) => `/api/chat/groups/${encodeURIComponent(group)}`;
  const joins = (token: string) => `/api/chat/joins/${encodeURIComponent(token)}`;
  return {
    get: async (room, signal) => (await wrap(pb.send<{ invite: Invite | null }>(path(room), { signal }))).invite,
    // A POST always answers the link it made.
    make: async (room, days) => (await wrap(pb.send<{ invite: Invite }>(path(room), { method: "POST", body: { days } }))).invite,
    async revoke(room) {
      await wrap(pb.send(path(room), { method: "DELETE" }));
    },
    preview: (token, signal) => wrap(pb.send<InvitePreview>(link(token), { signal })),
    join: async (token) => (await wrap(pb.send<{ room: string }>(link(token), { method: "POST" }))).room,

    group: (group, signal) => wrap(pb.send<GroupInvite>(`${groupPath(group)}/invite`, { signal })),
    makeGroup: (group, days) => wrap(pb.send<GroupInvite>(`${groupPath(group)}/invite`, { method: "POST", body: { days } })),
    async revokeGroup(group) {
      await wrap(pb.send(`${groupPath(group)}/invite`, { method: "DELETE" }));
    },
    previewGroup: (token, signal) => wrap(pb.send<JoinPreview>(joins(token), { signal })),
    joinGroup: (token) => wrap(pb.send<{ rooms: string[]; full: string[] }>(joins(token), { method: "POST" })),
    addToGroup: (group, users) => wrap(pb.send<Added>(`${groupPath(group)}/members`, { method: "POST", body: { users } })),
  };
}
