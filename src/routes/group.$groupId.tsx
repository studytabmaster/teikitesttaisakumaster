import { StaffBadge } from "@/components/StaffBadge";
import { useCallback, useEffect, useRef, useState } from "react";
import { uploadMedia, uploadAvatar } from "@/lib/media-upload";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  Check,
  Link2,
  Flag,
  ImagePlus,
  LogOut,
  Phone,
  Reply,
  Send,
  Settings,
  Trash2,
  Undo2,
  UserPlus,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchProfile, fetchProfiles } from "@/lib/profileCache";
import { forgetMediaUrl } from "@/lib/mediaUrl";
import { deleteGroupMessage } from "./group.functions";
import { useAuth } from "@/hooks/useAuth";
import { ChatMedia } from "@/components/ChatMedia";
import { ReportDialog } from "@/components/ReportDialog";
import { useBlocks } from "@/hooks/useBlocks";
import { useRineTheme } from "@/lib/theme";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  formatTime,
  initials,
  type Group,
  type GroupMessage,
  type GroupRead,
  type JoinRequest,
  type Profile,
} from "@/lib/rine";
import { maskProfanity } from "@/lib/profanity";
import { enqueueMessage } from "@/lib/outbox";
import { compressImage, makeAvatarDataUrl } from "@/lib/compress";
import { checkProfileAvatarSafety } from "./moderation.functions";
import { useGroupCall } from "@/components/GroupCallProvider";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/group/$groupId")({
  head: () => ({
    meta: [
      { title: "グループトークルーム｜RINE" },
      {
        name: "description",
        content: "RINE のグループトーク。リアルタイムチャット・画像動画共有・音声通話・ビデオ通話。",
      },
      { property: "og:title", content: "グループトークルーム｜RINE" },
      { property: "og:description", content: "RINE のグループトーク・通話。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GroupChatPage,
});

function formatDatePill(iso: string): string {
  const d = new Date(iso);
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const date = d.getDate();
  const day = weekdays[d.getDay()];
  return `${year}年${month}月${date}日(${day})`;
}

function isSameDay(aIso: string, bIso: string): boolean {
  const a = new Date(aIso);
  const b = new Date(bIso);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function hasAbnormalCharacterFlood(content: string): boolean {
  if (!content) return false;

  const invisibleMatches = content.match(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g,
  );
  if (invisibleMatches && invisibleMatches.length >= 8) return true;

  const combiningMarks = content.match(/[\u0300-\u036F\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]/g);
  if (combiningMarks && combiningMarks.length >= 24) return true;

  const singleCharRepeat = /(.)\1{39,}/u;
  if (singleCharRepeat.test(content)) return true;

  const tokenRepeat = /([^\s]{1,12})\1{19,}/u;
  if (tokenRepeat.test(content)) return true;

  const lineBreaks = (content.match(/\r?\n/g) || []).length;
  if (lineBreaks >= 45) return true;

  const codePoints = Array.from(content);
  if (codePoints.length >= 300) {
    const counts = new Map<string, number>();
    for (const ch of codePoints) {
      counts.set(ch, (counts.get(ch) || 0) + 1);
    }
    const maxFreq = Math.max(...counts.values());
    if (maxFreq / codePoints.length >= 0.72) return true;
  }

  return false;
}

function isBurstSend(history: number[], now: number): boolean {
  const recent = history.filter((ts) => now - ts <= 3000);
  return recent.length >= 4;
}

function GroupChatPage() {
  const { groupId } = Route.useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [theme] = useRineTheme();

  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Profile[]>([]);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reads, setReads] = useState<GroupRead[]>([]);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);

  const { isBlocked, block } = useBlocks(user?.id);
  const { currentCall, joinCall } = useGroupCall();

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sendTimestampsRef = useRef<number[]>([]);

  const isOwner = group?.owner_id === user?.id;
  const inThisCall = currentCall?.groupId === groupId;

  const loadMembers = useCallback(async () => {
    const { data: rows } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", groupId);

    const ids = (rows ?? []).map((r) => r.user_id);
    if (ids.length === 0) {
      setMembers([]);
      return;
    }
    const list = await fetchProfiles(ids);
    setMembers(list);
  }, [groupId]);

  const loadGroup = useCallback(async () => {
    const { data } = await supabase
      .from("groups")
      .select("*")
      .eq("id", groupId)
      .maybeSingle();

    if (!data) {
      toast.error("ルームが見つかりません");
      void navigate({ to: "/groups" });
      return;
    }
    setGroup(data as Group);
  }, [groupId, navigate]);

  const loadMessages = useCallback(async () => {
    const { data } = await supabase
      .from("group_messages")
      .select("*")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(30);

    const rows = ((data ?? []) as GroupMessage[]).reverse();
    setMessages(rows);
    setHasOlder(rows.length >= 30);
  }, [groupId]);

  const loadOlder = async () => {
    if (!messages.length || loadingOlder || !hasOlder) return;
    setLoadingOlder(true);
    const oldest = messages[0].created_at;

    const { data } = await supabase
      .from("group_messages")
      .select("*")
      .eq("group_id", groupId)
      .lt("created_at", oldest)
      .order("created_at", { ascending: false })
      .limit(30);

    const older = ((data ?? []) as GroupMessage[]).reverse();
    if (older.length < 30) setHasOlder(false);
    setMessages((prev) => [...older, ...prev]);
    setLoadingOlder(false);
  };

  const loadReads = useCallback(async () => {
    const { data } = await supabase
      .from("group_reads")
      .select("*")
      .eq("group_id", groupId);

    setReads((data ?? []) as GroupRead[]);
  }, [groupId]);

  const updateMyRead = useCallback(async () => {
    if (!user) return;
    await supabase.from("group_reads").upsert({
      group_id: groupId,
      user_id: user.id,
      last_read_at: new Date().toISOString(),
    });
  }, [groupId, user]);

  useEffect(() => {
    if (!user && !loading) {
      void navigate({ to: "/auth" });
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    if (!user) return;
    void loadGroup();
    void loadMembers();
    void loadMessages();
    void loadReads();
    void updateMyRead();
  }, [user, loadGroup, loadMembers, loadMessages, loadReads, updateMyRead]);

  // Realtime updates
  useEffect(() => {
    if (!user) return;

    const msgChannel = supabase
      .channel(`group-msgs:${groupId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "group_messages",
          filter: `group_id=eq.${groupId}`,
        },
        async (payload) => {
          const newMsg = payload.new as GroupMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });

          if (newMsg.sender_id) {
            void fetchProfile(newMsg.sender_id).then((p) => {
              if (p) {
                setMembers((prev) =>
                  prev.some((x) => x.id === p.id) ? prev : [...prev, p],
                );
              }
            });
          }

          if (document.visibilityState === "visible") {
            void updateMyRead();
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "group_messages",
          filter: `group_id=eq.${groupId}`,
        },
        (payload) => {
          const deleted = payload.old as { id?: string };
          if (deleted?.id) {
            setMessages((prev) => prev.filter((m) => m.id !== deleted.id));
          }
        },
      )
      .subscribe();

    const readChannel = supabase
      .channel(`group-reads:${groupId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "group_reads",
          filter: `group_id=eq.${groupId}`,
        },
        (payload) => {
          const r = payload.new as GroupRead;
          if (r?.user_id) {
            setReads((prev) => {
              const rest = prev.filter((x) => x.user_id !== r.user_id);
              return [...rest, r];
            });
          }
        },
      )
      .subscribe();

    const groupChannel = supabase
      .channel(`group-info:${groupId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "groups",
          filter: `id=eq.${groupId}`,
        },
        (payload) => {
          setGroup(payload.new as Group);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "groups",
          filter: `id=eq.${groupId}`,
        },
        () => {
          toast.error("このルームは削除されました");
          void navigate({ to: "/groups" });
        },
      )
      .subscribe();

    const memberChannel = supabase
      .channel(`group-members:${groupId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "group_members",
          filter: `group_id=eq.${groupId}`,
        },
        () => {
          void loadMembers();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(msgChannel);
      void supabase.removeChannel(readChannel);
      void supabase.removeChannel(groupChannel);
      void supabase.removeChannel(memberChannel);
    };
  }, [groupId, user, navigate, loadMembers, updateMyRead]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !user || sending) return;

    const trimmed = text.trim();
    if (trimmed.length > 2000) {
      toast.error("メッセージは2000文字以内で入力してください");
      return;
    }

    if (hasAbnormalCharacterFlood(trimmed)) {
      toast.error("過度な文字の連続や不可視文字が含まれるため送信できません");
      return;
    }

    const now = Date.now();
    if (isBurstSend(sendTimestampsRef.current, now)) {
      toast.error("送信間隔が早すぎます。少し待ってから送信してください");
      return;
    }
    sendTimestampsRef.current = [...sendTimestampsRef.current.slice(-10), now];

    const masked = maskProfanity(trimmed);
    const replyId = replyTo?.id ?? null;

    setSending(true);
    setText("");
    setReplyTo(null);

    const tempId = `temp-${Date.now()}`;
    const optimistic: GroupMessage = {
      id: tempId,
      group_id: groupId,
      sender_id: user.id,
      content: masked,
      image_url: null,
      media_type: "text",
      reply_to_id: replyId,
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimistic]);

    const { data, error } = await supabase
      .from("group_messages")
      .insert({
        group_id: groupId,
        sender_id: user.id,
        content: masked,
        image_url: null,
        media_type: "text",
        reply_to_id: replyId,
      })
      .select()
      .single();

    setSending(false);

    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      enqueueMessage({
        kind: "group",
        groupId,
        senderId: user.id,
        content: masked,
        replyToId: replyId,
      });
      toast.error("送信に失敗しました（オフライン送信トレイに保存しました）");
      return;
    }

    setMessages((prev) =>
      prev.map((m) => (m.id === tempId ? (data as GroupMessage) : m)),
    );
    void updateMyRead();
  };

  const pickMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    const isVideo = file.type.startsWith("video/");
    const isImage = file.type.startsWith("image/");
    if (!isVideo && !isImage) {
      toast.error("写真または動画ファイルを選択してください");
      return;
    }

    const maxSize = isVideo ? 20 * 1024 * 1024 : 10 * 1024 * 1024;
    if (file.size > maxSize) {
      toast.error(
        isVideo
          ? "動画は20MB以下にしてください"
          : "画像は10MB以下にしてください",
      );
      return;
    }

    setUploading(true);
    try {
      let fileToUpload = file;
      if (isImage) {
        fileToUpload = await compressImage(file);
      }

      const mediaPath = await uploadMedia(
        fileToUpload,
        groupId,
        isVideo ? "video" : "image",
      );
      if (!mediaPath) {
        toast.error("アップロードに失敗しました");
        return;
      }

      const { data, error } = await supabase
        .from("group_messages")
        .insert({
          group_id: groupId,
          sender_id: user.id,
          content: isVideo ? "動画を送信しました" : "写真を送信しました",
          image_url: mediaPath,
          media_type: isVideo ? "video" : "image",
          reply_to_id: replyTo?.id ?? null,
        })
        .select()
        .single();

      if (error) {
        toast.error("送信できませんでした");
        return;
      }

      setReplyTo(null);
      setMessages((prev) => [...prev, data as GroupMessage]);
      void updateMyRead();
    } catch {
      toast.error("メディアの処理中にエラーが発生しました");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleDelete = async (msg: GroupMessage) => {
    const mine = msg.sender_id === user?.id;
    if (!mine && !isOwner) return;

    if (!confirm(mine ? "このメッセージを取り消しますか？" : "管理者としてこのメッセージを削除しますか？")) return;

    try {
      await deleteGroupMessage({ data: { messageId: msg.id } });
      if (msg.image_url) forgetMediaUrl(msg.image_url);
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      toast.success("メッセージを削除しました");
    } catch (e: any) {
      toast.error(e?.message || "削除できませんでした");
    }
  };

  const leave = async () => {
    if (!user) return;
    if (!confirm("本当にこのグループを退出しますか？")) return;

    await supabase.from("group_messages").insert({
      group_id: groupId,
      sender_id: user.id,
      content: `${user.user_metadata?.display_name || "メンバー"} さんが退出しました`,
      media_type: "system_leave",
    });

    const { error } = await supabase
      .from("group_members")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", user.id);

    if (error) {
      toast.error("退出できませんでした");
      return;
    }

    toast.success("退出しました");
    void navigate({ to: group?.is_open ? "/open" : "/groups" });
  };

  const deleteGroup = async () => {
    if (!isOwner) return;
    if (!confirm("グループを削除すると、メッセージとメンバーはすべて消去されます。本当によろしいですか？")) return;

    const { error } = await supabase.from("groups").delete().eq("id", groupId);
    if (error) {
      toast.error("削除できませんでした");
      return;
    }
    toast.success("グループを削除しました");
    void navigate({ to: group?.is_open ? "/open" : "/groups" });
  };

  const jumpTo = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightId(id);
      setTimeout(() => setHighlightId(null), 1800);
    }
  };

  if (loading) return null;

  return (
    <div
      data-theme={theme}
      className={cn(
        "rine-chat mx-auto flex h-dvh w-full max-w-lg flex-col",
        // LINE風背景: 伝統的なスレートブルー (#849EB2 / #7A98AF)
        "bg-[#849EB2] dark:bg-[#1A2530]",
      )}
    >
      {/* LINE風 ヘッダー */}
      <header className="flex items-center gap-2 border-b border-black/10 bg-[#849EB2]/95 px-2.5 py-2.5 text-white shadow-xs backdrop-blur-md dark:bg-[#1A2530]/95">
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label="戻る"
          className="text-white hover:bg-white/15"
        >
          <Link to={group?.is_open ? "/open" : "/groups"}>
            <ArrowLeft className="size-5" />
          </Link>
        </Button>

        <Avatar className="size-9 shrink-0 ring-1 ring-white/20">
          <AvatarImage src={group?.avatar_url ?? undefined} alt={group?.name} />
          <AvatarFallback className="bg-white/20 text-xs font-bold text-white">
            {initials(group?.name ?? "?")}
          </AvatarFallback>
        </Avatar>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold leading-tight text-white drop-shadow-xs">
            {group?.name ?? "..."}
          </span>
          <span className="block text-[11px] leading-tight text-white/75">
            {members.length}人のメンバー
          </span>
        </span>

        {inThisCall ? (
          <span className="flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300">
            <span className="size-2 animate-pulse rounded-full bg-emerald-400" />
            通話中
          </span>
        ) : (
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              aria-label="音声通話を開始"
              title="音声通話を開始"
              className="text-white hover:bg-white/15"
              onClick={() =>
                void joinCall(groupId, group?.name ?? "ルーム", false)
              }
            >
              <Phone className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="ビデオ通話を開始"
              title="ビデオ通話を開始"
              className="text-white hover:bg-white/15"
              onClick={() =>
                void joinCall(groupId, group?.name ?? "ルーム", true)
              }
            >
              <Video className="size-4" />
            </Button>
          </div>
        )}

        <GroupSettingsDialog
          groupId={groupId}
          group={group}
          members={members}
          isOwner={isOwner}
          onChanged={(g) => {
            if (g) setGroup(g);
            void loadMembers();
          }}
          onLeave={leave}
          onDeleteGroup={deleteGroup}
        />
      </header>

      {/* メッセージ表示エリア */}
      <div className="rine-msgs min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-4">
        {messages.length === 0 && (
          <div className="py-16 text-center">
            <span className="rounded-full bg-black/20 px-4 py-1.5 text-xs text-white backdrop-blur-xs">
              最初のメッセージを送ってみましょう
            </span>
          </div>
        )}

        {hasOlder && messages.length >= 30 && (
          <div className="text-center pb-2">
            <Button
              variant="outline"
              size="sm"
              disabled={loadingOlder}
              onClick={loadOlder}
              className="border-white/20 bg-white/15 text-xs text-white hover:bg-white/25"
            >
              {loadingOlder ? "読み込み中…" : "過去のメッセージを見る"}
            </Button>
          </div>
        )}

        {messages.map((m, index) => {
          const mine = m.sender_id === user?.id;
          const sender = members.find((p) => p.id === m.sender_id);
          const prev = index > 0 ? messages[index - 1] : null;
          const showDatePill = !prev || !isSameDay(prev.created_at, m.created_at);

          const datePillNode = showDatePill ? (
            <div className="my-3 flex justify-center">
              <span className="rounded-full bg-black/25 px-3.5 py-1 text-[11px] font-medium text-white shadow-xs backdrop-blur-xs">
                {formatDatePill(m.created_at)}
              </span>
            </div>
          ) : null;

          if (
            m.media_type === "system" ||
            m.media_type === "system_join" ||
            m.media_type === "system_leave"
          ) {
            return (
              <div key={m.id} className="space-y-1">
                {datePillNode}
                <div className="my-2 flex justify-center">
                  <span className="rounded-full bg-black/25 px-3.5 py-1 text-[11px] text-white/90 backdrop-blur-xs">
                    {m.content}
                  </span>
                </div>
              </div>
            );
          }

          if (m.media_type === "call_start") {
            return (
              <div key={m.id} className="space-y-1">
                {datePillNode}
                <div className="my-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      void joinCall(
                        groupId,
                        group?.name ?? "ルーム",
                        m.content === "video",
                      )
                    }
                    className="flex items-center gap-2 rounded-full bg-black/30 px-4 py-1.5 text-xs font-semibold text-white shadow-xs backdrop-blur-xs hover:bg-black/40 transition-colors"
                  >
                    {m.content === "video" ? (
                      <Video className="size-4" />
                    ) : (
                      <Phone className="size-4" />
                    )}
                    {sender?.display_name ?? "メンバー"} さんが
                    {m.content === "video" ? "ビデオ" : "音声"}通話を開始・
                    <span className="text-[#85E248] font-bold">参加する</span>
                    <span className="font-normal text-white/60 text-[10px]">
                      {formatTime(m.created_at)}
                    </span>
                  </button>
                </div>
              </div>
            );
          }

          const readCount = reads.filter(
            (r) =>
              r.user_id !== m.sender_id &&
              new Date(r.last_read_at) >= new Date(m.created_at),
          ).length;

          const parent = m.reply_to_id
            ? messages.find((x) => x.id === m.reply_to_id)
            : null;

          const parentSender = parent
            ? members.find((p) => p.id === parent.sender_id)
            : null;

          const replyCount = messages.filter(
            (x) => x.reply_to_id === m.id,
          ).length;

          return (
            <div key={m.id} className="space-y-1">
              {datePillNode}

              <div
                id={`msg-${m.id}`}
                className={cn(
                  "relative flex items-end gap-1.5 transition-colors",
                  mine ? "flex-row-reverse" : "flex-row",
                  highlightId === m.id && "rounded-2xl bg-white/20 p-1",
                )}
              >
                {!mine && (
                  <Link
                    to="/friend/$friendId"
                    params={{ friendId: sender?.id ?? "" }}
                    className="transition-opacity hover:opacity-75"
                  >
                    <Avatar className="mb-0.5 size-8 shrink-0 ring-1 ring-black/5">
                      <AvatarImage
                        src={sender?.avatar_url ?? undefined}
                        alt={sender?.display_name ?? ""}
                      />
                      <AvatarFallback className="bg-white/30 text-[11px] font-bold text-white">
                        {initials(sender?.display_name ?? "?")}
                      </AvatarFallback>
                    </Avatar>
                  </Link>
                )}

                <div className={cn("max-w-[72%]", mine ? "items-end" : "items-start")}>
                  {!mine && sender && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="mb-0.5 flex items-center gap-1 text-left text-[11px] font-bold text-white drop-shadow-xs transition-opacity hover:opacity-80"
                        >
                          <span>{sender.display_name}</span>
                          <StaffBadge userId={sender.id} size={13} />
                          <span className="font-mono text-[9px] text-white/70">
                            ID:{sender.friend_code}
                          </span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuLabel className="font-mono text-[11px]">
                          ID: {sender.friend_code}
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={async () => {
                            if (isBlocked(sender.id)) return;
                            if (await block(sender.id)) {
                              toast.success("ブロックしました");
                            }
                          }}
                        >
                          <Ban className="mr-2 size-4" />
                          {isBlocked(sender.id)
                            ? "ブロック中"
                            : "この人をブロック"}
                        </DropdownMenuItem>
                        <ReportDialog
                          targetId={sender.id}
                          targetName={sender.display_name}
                          targetCode={sender.friend_code}
                          context="group"
                          groupId={groupId}
                          trigger={
                            <DropdownMenuItem
                              onSelect={(e) => e.preventDefault()}
                            >
                              <Flag className="mr-2 size-4" />
                              この人を通報
                            </DropdownMenuItem>
                          }
                        />
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {!mine && !sender && (
                    <p className="mb-0.5 text-[11px] font-bold text-white/80">
                      メンバー
                    </p>
                  )}

                  {parent && (
                    <button
                      type="button"
                      onClick={() => jumpTo(parent.id)}
                      className={cn(
                        "mb-1 block w-full max-w-full rounded-xl border-l-2 border-white/60 bg-black/20 px-2.5 py-1.5 text-left text-white backdrop-blur-xs",
                        mine && "border-l-0 border-r-2",
                      )}
                    >
                      <span className="block truncate text-[10px] font-semibold text-white/90">
                        {parentSender?.display_name ?? "メンバー"} への返信
                      </span>
                      <span className="block truncate text-[11px] text-white/70">
                        {parent.image_url
                          ? parent.media_type === "video"
                            ? "動画"
                            : "写真"
                          : parent.content}
                      </span>
                    </button>
                  )}

                  <div
                    className={cn(
                      m.image_url
                        ? "overflow-hidden rounded-2xl shadow-xs"
                        : cn(
                            "rounded-2xl px-3.5 py-2 text-[14.5px] leading-relaxed shadow-xs",
                            mine
                              ? "rine-out rounded-tr-xs bg-[#85E248] text-[#111111]"
                              : "rine-in rounded-tl-xs bg-white text-[#111111] dark:bg-card dark:text-foreground",
                          ),
                    )}
                  >
                    {m.image_url ? (
                      <ChatMedia path={m.image_url} mediaType={m.media_type} />
                    ) : (
                      <p className="whitespace-pre-wrap break-words">
                        {m.content}
                      </p>
                    )}
                  </div>

                  {replyCount > 0 && (
                    <p
                      className={cn(
                        "mt-0.5 text-[10px] font-medium text-white/90 drop-shadow-xs",
                        mine ? "text-right" : "",
                      )}
                    >
                      返信 {replyCount} 件
                    </p>
                  )}
                </div>

                {/* 時刻・既読表示 */}
                <span
                  className={cn(
                    "mb-0.5 flex flex-col text-[10px] text-white/80 drop-shadow-xs",
                    mine ? "items-end" : "items-start",
                  )}
                >
                  {readCount > 0 && (
                    <span className="font-medium text-white/90">
                      既読 {readCount}
                    </span>
                  )}
                  <span>{formatTime(m.created_at)}</span>
                </span>

                <button
                  type="button"
                  aria-label="このメッセージに返信"
                  onClick={() => setReplyTo(m)}
                  className="mb-0.5 rounded-full p-1 text-white/60 hover:bg-white/20 hover:text-white transition-colors"
                >
                  <Reply className="size-3.5" />
                </button>

                {(mine || isOwner) && (
                  <button
                    type="button"
                    aria-label={mine ? "送信を取り消す" : "メッセージを削除"}
                    title={mine ? "送信を取り消す" : "管理者として削除"}
                    onClick={() => void handleDelete(m)}
                    className="mb-0.5 rounded-full p-1 text-white/60 hover:bg-white/20 hover:text-red-300 transition-colors"
                  >
                    {mine ? (
                      <Undo2 className="size-3.5" />
                    ) : (
                      <Trash2 className="size-3.5 text-red-300 hover:text-red-400" />
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        <div ref={bottomRef} />
      </div>

      {replyTo && (
        <div className="flex items-center gap-2 border-t border-black/10 bg-black/25 px-3 py-2 text-white backdrop-blur-md">
          <Reply className="size-4 shrink-0 text-[#85E248]" />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-[#85E248]">
              {members.find((p) => p.id === replyTo.sender_id)?.display_name ??
                "メンバー"}{" "}
              さんに返信
            </p>
            <p className="truncate text-xs text-white/80">
              {replyTo.image_url
                ? replyTo.media_type === "video"
                  ? "動画"
                  : "画像"
                : replyTo.content}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="返信をやめる"
            className="text-white hover:bg-white/15"
            onClick={() => setReplyTo(null)}
          >
            <X className="size-4" />
          </Button>
        </div>
      )}

      {/* LINE風 下部送信バー */}
      <form
        onSubmit={send}
        className="flex items-center gap-2 border-t border-black/10 bg-[#849EB2]/95 p-2 backdrop-blur-md dark:bg-[#1A2530]/95"
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          hidden
          onChange={pickMedia}
        />

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="画像・動画を送信"
          disabled={uploading}
          className="text-white hover:bg-white/15"
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus className="size-5" />
        </Button>

        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="メッセージを入力"
          className="h-10 flex-1 rounded-full border-none bg-white px-4 text-xs text-black shadow-xs focus-visible:ring-1 focus-visible:ring-black/20"
        />

        <Button
          type="submit"
          size="icon"
          className="size-10 rounded-full bg-[#85E248] text-black hover:bg-[#78cf3f]"
          aria-label="送信"
          disabled={uploading || !text.trim()}
        >
          <Send className="size-4" />
        </Button>
      </form>
    </div>
  );
}

function GroupSettingsDialog({
  groupId,
  group,
  members,
  isOwner,
  onChanged,
  onLeave,
  onDeleteGroup,
}: {
  groupId: string;
  group: Group | null;
  members: Profile[];
  isOwner: boolean;
  onChanged: (g?: Group) => void;
  onLeave: () => void;
  onDeleteGroup: () => void;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isOpenRoom, setIsOpenRoom] = useState(false);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [isAdult, setIsAdult] = useState(false);
  const [saving, setSaving] = useState(false);

  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [friends, setFriends] = useState<Profile[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);

  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [requestUsers, setRequestUsers] = useState<Record<string, Profile>>({});
  const [loadingRequests, setLoadingRequests] = useState(false);

  const copyInvite = () => {
    const url = `${window.location.origin}/open?join=${groupId}`;
    void navigator.clipboard.writeText(url);
    toast.success("招待リンクをコピーしました");
  };

  useEffect(() => {
    if (open && group) {
      setName(group.name);
      setDescription(group.description ?? "");
      setIsOpenRoom(group.is_open ?? false);
      setRequiresApproval(group.requires_approval ?? false);
      setIsAdult(group.is_adult ?? false);
      setAvatarPreview(group.avatar_url ?? null);
    }
  }, [open, group]);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;

    const loadFriends = async () => {
      setLoadingFriends(true);
      const { data: rows } = await supabase
        .from("friendships")
        .select("friend_id")
        .eq("user_id", user.id);

      const ids = (rows ?? [])
        .map((r) => r.friend_id)
        .filter((id) => !members.some((m) => m.id === id));

      if (ids.length === 0) {
        if (!cancelled) {
          setFriends([]);
          setLoadingFriends(false);
        }
        return;
      }

      const { data } = { data: await fetchProfiles(ids) };
      if (!cancelled) {
        setFriends((data ?? []) as Profile[]);
        setLoadingFriends(false);
      }
    };

    void loadFriends();

    const loadRequests = async () => {
      if (!isOwner) return;
      setLoadingRequests(true);
      const { data } = await supabase
        .from("group_join_requests")
        .select("*")
        .eq("group_id", groupId)
        .order("created_at", { ascending: false });

      if (cancelled) return;
      const reqList = (data ?? []) as JoinRequest[];
      setRequests(reqList);

      const ids = Array.from(new Set(reqList.map((r) => r.user_id)));
      if (ids.length === 0) {
        setRequestUsers({});
        setLoadingRequests(false);
        return;
      }

      const { data: profs } = { data: await fetchProfiles(ids) };
      if (cancelled) return;

      const map: Record<string, Profile> = {};
      for (const p of profs ?? []) {
        map[p.id] = p;
      }
      setRequestUsers(map);
      setLoadingRequests(false);
    };

    void loadRequests();

    return () => {
      cancelled = true;
    };
  }, [open, user, members, isOwner, groupId]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !name.trim()) return;

    setSaving(true);
    const { data, error } = await supabase
      .from("groups")
      .update({
        name: name.trim(),
        description: description.trim(),
        is_open: isOpenRoom,
        requires_approval: requiresApproval,
        is_adult: isAdult,
      })
      .eq("id", groupId)
      .select()
      .single();

    setSaving(false);
    if (error) {
      toast.error("保存できませんでした");
      return;
    }

    toast.success("設定を更新しました");
    onChanged(data as Group);
  };

  const onPickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isOwner) return;

    setAvatarUploading(true);

    try {
      const avatarData = await makeAvatarDataUrl(file);
      const blob = await (await fetch(avatarData)).blob();
      const compressed = new File([blob], "avatar.webp", { type: blob.type });

      const safetyDataUrl = await makeAvatarDataUrl(compressed);
      const check = await checkProfileAvatarSafety({
        data: { imageBase64: safetyDataUrl },
      });

      if (!check.safe) {
        toast.error(check.reason ?? "不適切な画像と判定されたため設定できません");
        setAvatarUploading(false);
        if (avatarInputRef.current) avatarInputRef.current.value = "";
        return;
      }

      const secureUrl = await uploadAvatar(compressed, user?.id ?? "");
      if (!secureUrl) {
        toast.error("アップロードに失敗しました");
        setAvatarUploading(false);
        if (avatarInputRef.current) avatarInputRef.current.value = "";
        return;
      }

      const { data, error } = await supabase
        .from("groups")
        .update({ avatar_url: secureUrl })
        .eq("id", groupId)
        .select()
        .single();

      if (error) {
        toast.error("アイコンを更新できませんでした");
      } else {
        setAvatarPreview(secureUrl);
        toast.success("アイコンを更新しました");
        onChanged(data as Group);
      }
    } catch {
      toast.error("画像の処理中にエラーが発生しました");
    } finally {
      setAvatarUploading(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const review = async (request: JoinRequest, approve: boolean) => {
    const { error } = await supabase.rpc("approve_join_request", {
      _request_id: request.id,
      _approve: approve,
    });

    if (error) {
      toast.error("処理できませんでした");
      return;
    }

    toast.success(approve ? "参加を承認しました" : "申請を却下しました");
    setRequests((prev) => prev.filter((r) => r.id !== request.id));
    if (approve) {
      onChanged();
    }
  };

  const addMember = async (id: string) => {
    const { error } = await supabase.from("group_members").insert({
      group_id: groupId,
      user_id: id,
    });

    if (error) {
      toast.error("追加できませんでした");
      return;
    }

    toast.success("招待しました");
    setFriends((prev) => prev.filter((f) => f.id !== id));
    onChanged();
  };

  const removeMember = async (id: string) => {
    if (!isOwner || id === group?.owner_id) return;

    const { error } = await supabase
      .from("group_members")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", id);

    if (error) {
      toast.error("退出させられませんでした");
      return;
    }

    toast.success("メンバーを外しました");
    onChanged();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="グループ設定" className="text-white hover:bg-white/15">
          <Settings className="size-5" />
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isOpenRoom ? "ルーム設定" : "グループ設定"}
          </DialogTitle>
          <DialogDescription>
            {isOwner
              ? "アイコンや名前の変更、メンバー管理ができます。"
              : "メンバーの一覧を確認できます。"}
          </DialogDescription>
        </DialogHeader>

        {isOwner && (
          <form onSubmit={save} className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar className="size-16">
                <AvatarImage src={avatarPreview ?? undefined} alt={name} />
                <AvatarFallback className="bg-brand-gradient text-lg text-primary-foreground">
                  {initials(name || "?")}
                </AvatarFallback>
              </Avatar>

              <div>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={onPickAvatar}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={avatarUploading}
                  onClick={() => avatarInputRef.current?.click()}
                >
                  {avatarUploading ? "確認中..." : "アイコンを変更"}
                </Button>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                {isOpenRoom ? "ルーム名" : "グループ名"}
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={40}
                className="mt-1"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                説明（任意）
              </label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={200}
                rows={2}
                className="mt-1 resize-none"
              />
            </div>

            <div className="space-y-3 rounded-xl border border-border/60 bg-muted/30 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">オープンチャットにする</p>
                  <p className="text-xs text-muted-foreground">
                    だれでも検索から見つけられるようになります
                  </p>
                </div>
                <Switch
                  checked={isOpenRoom}
                  onCheckedChange={setIsOpenRoom}
                />
              </div>

              {isOpenRoom && (
                <>
                  <div className="flex items-center justify-between border-t border-border/40 pt-3">
                    <div>
                      <p className="text-sm font-semibold">参加を承認制にする</p>
                      <p className="text-xs text-muted-foreground">
                        管理者が承認するまでメッセージは見られません
                      </p>
                    </div>
                    <Switch
                      checked={requiresApproval}
                      onCheckedChange={setRequiresApproval}
                    />
                  </div>

                  <div className="flex items-center justify-between border-t border-border/40 pt-3">
                    <div>
                      <p className="text-sm font-semibold">🔞 年齢制限ルーム</p>
                      <p className="text-xs text-muted-foreground">
                        検索結果に注意ラベルが付きます
                      </p>
                    </div>
                    <Switch
                      checked={isAdult}
                      onCheckedChange={setIsAdult}
                    />
                  </div>
                </>
              )}
            </div>

            <Button
              type="submit"
              variant="brand"
              className="w-full"
              disabled={saving}
            >
              {saving ? "保存中..." : "変更を保存"}
            </Button>
          </form>
        )}

        {isOpenRoom && (
          <div className="rounded-xl border border-border/60 p-3">
            <p className="text-xs font-semibold text-muted-foreground">
              招待リンク
            </p>
            <div className="mt-1 flex items-center gap-2">
              <Input
                readOnly
                value={`${window.location.origin}/open?join=${groupId}`}
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={copyInvite}
                aria-label="招待リンクをコピー"
              >
                <Link2 className="size-4" />
              </Button>
            </div>
          </div>
        )}

        {isOwner && requiresApproval && (
          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-xs font-semibold text-muted-foreground">
              参加リクエスト ({requests.length})
            </p>

            {loadingRequests ? (
              <p className="py-2 text-center text-xs text-muted-foreground">
                読み込み中...
              </p>
            ) : requests.length === 0 ? (
              <p className="py-2 text-center text-xs text-muted-foreground">
                リクエストはありません
              </p>
            ) : (
              <ul className="space-y-2">
                {requests.map((r) => {
                  const p = requestUsers[r.user_id];
                  return (
                    <li
                      key={r.id}
                      className="flex items-center gap-2 rounded-lg border border-border/60 p-2"
                    >
                      <Avatar className="size-8">
                        <AvatarImage src={p?.avatar_url ?? undefined} />
                        <AvatarFallback>
                          {initials(p?.display_name ?? "?")}
                        </AvatarFallback>
                      </Avatar>

                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">
                          {p?.display_name ?? "ユーザー"}
                        </span>
                        <span className="block font-mono text-[10px] text-muted-foreground">
                          ID: {p?.friend_code ?? "..."}
                        </span>
                      </span>

                      <Button
                        size="sm"
                        variant="brand"
                        onClick={() => void review(r, true)}
                      >
                        <Check className="mr-1 size-3" />
                        承認
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void review(r, false)}
                      >
                        <X className="mr-1 size-3" />
                        却下
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <div className="space-y-2 border-t border-border pt-4">
          <p className="text-xs font-semibold text-muted-foreground">
            メンバー ({members.length})
          </p>

          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/40"
              >
                <Avatar className="size-8">
                  <AvatarImage src={m.avatar_url ?? undefined} />
                  <AvatarFallback>{initials(m.display_name)}</AvatarFallback>
                </Avatar>

                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {m.display_name}
                    <StaffBadge userId={m.id} />
                  </span>
                  <span className="block font-mono text-[10px] text-muted-foreground">
                    ID: {m.friend_code}
                    {m.id === group?.owner_id && " ・ 作成者"}
                  </span>
                </span>

                {isOwner && m.id !== group?.owner_id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs text-destructive"
                    onClick={() => void removeMember(m.id)}
                  >
                    外す
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>

        {friends.length > 0 && (
          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-xs font-semibold text-muted-foreground">
              友だちを招待
            </p>

            {loadingFriends ? (
              <p className="py-2 text-center text-xs text-muted-foreground">
                読み込み中...
              </p>
            ) : (
              <ul className="max-h-40 space-y-1 overflow-y-auto">
                {friends.map((f) => (
                  <li
                    key={f.id}
                    className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-muted/40"
                  >
                    <Avatar className="size-7">
                      <AvatarImage src={f.avatar_url ?? undefined} />
                      <AvatarFallback>{initials(f.display_name)}</AvatarFallback>
                    </Avatar>

                    <span className="min-w-0 flex-1 truncate text-sm">
                      {f.display_name}
                    </span>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void addMember(f.id)}
                    >
                      <UserPlus className="mr-1 size-3" />
                      追加
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {isOwner ? (
          <Button
            variant="ghost"
            className="w-full text-destructive"
            onClick={onDeleteGroup}
          >
            <Trash2 className="mr-1 size-4" />
            {isOpenRoom
              ? "ルームを削除（作成者のみ）"
              : "グループを削除（作成者のみ）"}
          </Button>
        ) : (
          <Button
            variant="ghost"
            className="w-full text-destructive"
            onClick={onLeave}
          >
            <LogOut className="mr-1 size-4" />
            {isOpenRoom ? "ルームを退出" : "グループを退出"}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
