import { useEffect, useState, useCallback } from "react";
import { BarChart3 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { GroupAnnouncement } from "@/components/GroupAnnouncement";
import { GroupPoll } from "@/components/GroupPoll";
import { GroupPollComposer } from "@/components/GroupPollComposer";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  isRoomUnread,
  readLocalGroupReads,
  markGroupReadLocally,
  readGroupMessageCache,
  writeGroupMessageCache,
  type GroupMessage,
  type PollResult,
} from "@/lib/openChat";

// ─── グループ・オプチャ自動修復パッチ（サーバー側で特権修復） ───
export const autoRepairGroupMembership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z.object({
      groupId: z.string().uuid(),
    }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { groupId } = data;
    const userId = context.userId;

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      // 1. ルーム情報の取得
      const { data: grp } = await supabaseAdmin
        .from("groups")
        .select("id, owner_id, is_open, requires_approval, password_hash")
        .eq("id", groupId)
        .maybeSingle();

      if (!grp) return { success: false, reason: "group_not_found" };

      // 2. 現在のユーザーがすでにメンバーか確認
      const { data: existingMember } = await supabaseAdmin
        .from("group_members")
        .select("user_id")
        .eq("group_id", groupId)
        .eq("user_id", userId)
        .maybeSingle();

      const isOwner = grp.owner_id === userId;
      const isOpenFree = grp.is_open && !grp.requires_approval && !grp.password_hash;

      // オーナーまたは承認不要のオプチャで、メンバー行が抜けている場合は即時修復
      if (!existingMember && (isOwner || isOpenFree)) {
        await supabaseAdmin.from("group_members").upsert(
          { group_id: groupId, user_id: userId },
          { onConflict: "group_id,user_id", ignoreDuplicates: true }
        );
      }

      // 3. 【一括修復】このグループのオーナーがメンバーに抜けていれば自動補完
      if (grp.owner_id) {
        await supabaseAdmin.from("group_members").upsert(
          { group_id: grp.id, user_id: grp.owner_id },
          { onConflict: "group_id,user_id", ignoreDuplicates: true }
        );
      }

      return { success: true };
    } catch (e) {
      console.error("Auto repair error:", e);
      return { success: false };
    }
  });

// 1. 未読バッジ（open.tsx のルーム一覧用）
export function RoomUnreadBadge({
  groupId,
  updatedAt,
}: {
  groupId: string;
  updatedAt?: string | null;
}) {
  const [unread, setUnread] = useState(false);

  useEffect(() => {
    if (!updatedAt) return;
    const reads = readLocalGroupReads();
    setUnread(isRoomUnread(updatedAt, reads[groupId]));

    const onRead = () => {
      const updatedReads = readLocalGroupReads();
      setUnread(isRoomUnread(updatedAt, updatedReads[groupId]));
    };
    window.addEventListener("rine-group-read", onRead);
    return () => window.removeEventListener("rine-group-read", onRead);
  }, [groupId, updatedAt]);

  if (!unread) return null;

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
      <span className="size-1.5 rounded-full bg-emerald-500" />
      NEW
    </span>
  );
}

// 2. キャッシュ同期 ＆ 自動参加・修復フック（group.$groupId.tsx 用）
export function useOpenChatSync(
  groupId: string,
  messages: GroupMessage[],
  setMessages: React.Dispatch<React.SetStateAction<GroupMessage[]>>,
) {
  // マウント時に未読解除 ＆ キャッシュ復元 ＆ メンバーシップ自動修復
  useEffect(() => {
    if (!groupId) return;

    markGroupReadLocally(groupId);
    const cached = readGroupMessageCache(groupId);
    if (cached.length > 0) {
      setMessages((prev) => (prev.length === 0 ? cached : prev));
    }

    // 入室時に自動修復パッチを実行（オーナー欠落・未参加をサーバー側で即時解決）
    void autoRepairGroupMembership({ data: { groupId } });
  }, [groupId, setMessages]);

  // メッセージ更新時にキャッシュ保存
  useEffect(() => {
    if (messages.length > 0) {
      writeGroupMessageCache(groupId, messages);
    }
  }, [groupId, messages]);
}

// 3. 固定アナウンスバー（group.$groupId.tsx 用）
export function OpenChatAnnouncementBar({
  groupId,
  pinnedMessageId,
  canManage,
  onUnpinned,
}: {
  groupId: string;
  pinnedMessageId?: string | null;
  canManage: boolean;
  onUnpinned?: () => void;
}) {
  const [pinnedMessage, setPinnedMessage] = useState<GroupMessage | null>(null);
  const [senderName, setSenderName] = useState("管理者");

  useEffect(() => {
    if (!pinnedMessageId) {
      setPinnedMessage(null);
      return;
    }

    let active = true;
    void (async () => {
      const { data, error } = await supabase
        .from("group_messages")
        .select("*")
        .eq("id", pinnedMessageId)
        .maybeSingle();

      if (!active || error || !data) return;
      setPinnedMessage(data as GroupMessage);

      const { data: prof } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("id", data.sender_id)
        .maybeSingle();
      if (active && prof?.display_name) {
        setSenderName(prof.display_name);
      }
    })();

    return () => {
      active = false;
    };
  }, [pinnedMessageId]);

  const handleUnpin = async () => {
    try {
      const { error } = await supabase
        .from("groups")
        .update({ pinned_message_id: null })
        .eq("id", groupId);
      if (error) throw error;
      setPinnedMessage(null);
      toast.success("アナウンスを解除しました");
      onUnpinned?.();
    } catch {
      toast.error("アナウンス解除に失敗しました");
    }
  };

  if (!pinnedMessage) return null;

  return (
    <GroupAnnouncement
      message={pinnedMessage}
      senderName={senderName}
      canManage={canManage}
      onUnpin={handleUnpin}
    />
  );
}

// 4. アンケート作成ボタン（group.$groupId.tsx 入力欄用）
export function OpenChatPollButton({
  groupId,
  onPollCreated,
}: {
  groupId: string;
  onPollCreated?: (newMsg: GroupMessage) => void;
}) {
  const [open, setOpen] = useState(false);

  const handleCreate = async (question: string, options: string[], anonymous: boolean) => {
    const { data, error } = await supabase.rpc("create_group_poll", {
      _group_id: groupId,
      _question: question,
      _options: options,
      _anonymous: anonymous,
    });
    if (error) throw new Error(error.message);
    toast.success("アンケートを投稿しました");
    if (data) {
      onPollCreated?.(data as unknown as GroupMessage);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-10 shrink-0 rounded-full hover:bg-muted"
        title="アンケートを作成"
        aria-label="アンケートを作成"
        onClick={() => setOpen(true)}
      >
        <BarChart3 className="size-5" />
      </Button>
      <GroupPollComposer open={open} onOpenChange={setOpen} onCreate={handleCreate} />
    </>
  );
}

// 5. 吹き出し内アンケート表示（group.$groupId.tsx メッセージ用）
export function OpenChatMessagePoll({
  message,
}: {
  message: GroupMessage;
}) {
  const [results, setResults] = useState<PollResult[]>([]);

  const fetchResults = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_group_poll_results", {
      _message_ids: [message.id],
    });
    if (!error && data) {
      setResults(data as PollResult[]);
    }
  }, [message.id]);

  useEffect(() => {
    void fetchResults();
  }, [fetchResults]);

  const handleVote = async (_msgId: string, optionIndex: number) => {
    const { error } = await supabase.rpc("vote_group_poll", {
      _message_id: message.id,
      _option_index: optionIndex,
    });
    if (error) throw new Error(error.message);
    toast.success("投票しました");
    await fetchResults();
  };

  return <GroupPoll message={message} results={results} onVote={handleVote} />;
}
