import type { Database } from "@/integrations/supabase/types";
import type { Profile } from "@/lib/rine";

export type Group = Database["public"]["Tables"]["groups"]["Row"];
export type GroupMessage = Database["public"]["Tables"]["group_messages"]["Row"];
export type GroupReaction = Database["public"]["Tables"]["group_message_reactions"]["Row"];
export type PollResult = Database["public"]["Functions"]["get_group_poll_results"]["Returns"][number];
export type RoomRole = "member" | "subleader";
export type GroupMemberProfile = Profile & { room_role: RoomRole };

export const REACTION_EMOJIS = ["👍", "❤️", "😆", "🥺", "🔥"] as const;

const MESSAGE_CACHE_PREFIX = "rine_group_messages_v1:";
const MESSAGE_CACHE_INDEX = "rine_group_message_cache_index_v1";
const GROUP_READS_KEY = "rine_group_local_reads_v1";
const MAX_CACHED_MESSAGES = 30;
const MAX_CACHED_GROUPS = 8;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function readGroupMessageCache(groupId: string): GroupMessage[] {
  if (typeof window === "undefined") return [];
  const rows = readJson<unknown>(`${MESSAGE_CACHE_PREFIX}${groupId}`, []);
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row): row is GroupMessage => {
      if (!row || typeof row !== "object") return false;
      const candidate = row as Partial<GroupMessage>;
      return (
        typeof candidate.id === "string" &&
        candidate.group_id === groupId &&
        typeof candidate.content === "string" &&
        typeof candidate.created_at === "string"
      );
    })
    .slice(-MAX_CACHED_MESSAGES);
}

export function writeGroupMessageCache(groupId: string, messages: GroupMessage[]): void {
  if (typeof window === "undefined" || messages.length === 0) return;
  const latest = messages.slice(-MAX_CACHED_MESSAGES);
  if (!writeJson(`${MESSAGE_CACHE_PREFIX}${groupId}`, latest)) return;

  const currentIndex = readJson<unknown>(MESSAGE_CACHE_INDEX, []);
  const ids = Array.isArray(currentIndex)
    ? currentIndex.filter((id): id is string => typeof id === "string" && id !== groupId)
    : [];
  ids.unshift(groupId);
  const kept = ids.slice(0, MAX_CACHED_GROUPS);
  writeJson(MESSAGE_CACHE_INDEX, kept);
  for (const staleId of ids.slice(MAX_CACHED_GROUPS)) {
    try {
      window.localStorage.removeItem(`${MESSAGE_CACHE_PREFIX}${staleId}`);
    } catch {
      // Storage may be unavailable in private browsing; the in-memory view still works.
    }
  }
}

export function markGroupReadLocally(groupId: string, at = new Date().toISOString()): void {
  if (typeof window === "undefined") return;
  const reads = readJson<Record<string, string>>(GROUP_READS_KEY, {});
  writeJson(GROUP_READS_KEY, { ...reads, [groupId]: at });
  window.dispatchEvent(new CustomEvent("rine-group-read", { detail: { groupId, at } }));
}

export function readLocalGroupReads(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const reads = readJson<unknown>(GROUP_READS_KEY, {});
  if (!reads || typeof reads !== "object" || Array.isArray(reads)) return {};
  return Object.fromEntries(
    Object.entries(reads).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

export function isRoomUnread(lastActivityAt: string, lastReadAt?: string): boolean {
  if (!lastReadAt) return true;
  const activity = Date.parse(lastActivityAt);
  const read = Date.parse(lastReadAt);
  return Number.isFinite(activity) && Number.isFinite(read) && activity > read;
}

export function getPollOptions(message: Pick<GroupMessage, "poll_options">): string[] {
  return Array.isArray(message.poll_options)
    ? message.poll_options.filter((option): option is string => typeof option === "string")
    : [];
}

export function getPollPercent(voteCount: number, totalVotes: number): number {
  if (totalVotes <= 0 || voteCount <= 0) return 0;
  return Math.round((voteCount / totalVotes) * 100);
}

export function validatePollDraft(question: string, options: string[]): string | null {
  const cleanQuestion = question.trim();
  const cleanOptions = options.map((option) => option.trim()).filter(Boolean);
  if (!cleanQuestion || cleanQuestion.length > 200) return "質問は1〜200文字で入力してください";
  if (options.some((option) => option.trim().length > 80)) return "各選択肢は80文字以内で入力してください";
  if (cleanOptions.length < 2 || cleanOptions.length > 4) return "選択肢は2〜4個で入力してください";
  if (new Set(cleanOptions.map((option) => option.toLowerCase())).size !== cleanOptions.length) {
    return "同じ選択肢は使えません";
  }
  return null;
}

export function upsertMessage(messages: GroupMessage[], incoming: GroupMessage): GroupMessage[] {
  const index = messages.findIndex((message) => message.id === incoming.id);
  if (index < 0) {
    return [...messages, incoming].sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
    );
  }
  const next = [...messages];
  next[index] = { ...next[index], ...incoming };
  return next;
}
