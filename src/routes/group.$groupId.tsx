import { StaffBadge, useStaffRole } from "@/components/StaffBadge";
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
import {
  OpenChatAnnouncementBar,
  OpenChatPollButton,
  OpenChatMessagePoll,
  useOpenChatSync,
} from "@/components/OpenChatExtras";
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
} from "@/components/ui/dialog";
import { compressImage } from "@/lib/compress";
import { useGroupCall } from "@/components/GroupCallProvider";
import { cn } from "@/lib/utils";
import type { Database } from "@/integrations/supabase/types";

type Profile = import("@/lib/rine").Profile;
type Group = Database["public"]["Tables"]["groups"]["Row"];
type GroupMessage = Database["public"]["Tables"]["group_messages"]["Row"];
type GroupRead = Database["public"]["Tables"]["group_reads"]["Row"];
type JoinRequest = Database["public"]["Tables"]["group_join_requests"]["Row"];

export const Route = createFileRoute("/group/$groupId")({
  head: () => ({
    meta: [
      { title: "グループチャット | RINE" },
      { name: "description", content: "グループチャットで複数人と会話できます" },

      { property: "og:title", content: "グループチャット | RINE" },
      { property: "og:description", content: "RINEのグループでトークを楽しめます。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: GroupChatPage,
});

function initials(name: string) {
  return (name || "?").trim().slice(0, 2);
}

function formatTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDatePill(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const dayNames = ["日", "月", "火", "水", "木", "金", "土"];
  const dayName = dayNames[d.getDay()] ?? "";
  const yearStr = d.getFullYear() !== now.getFullYear() ? `${d.getFullYear()}年` : "";
  return `${yearStr}${d.getMonth() + 1}月${d.getDate()}日(${dayName})`;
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
  if (content.length < 80) return false;

  const charCounts = new Map<string, number>();
  for (const char of content) {
    if (/\s/.test(char)) continue;
    charCounts.set(char, (charCounts.get(char) ?? 0) + 1);
  }

  const sorted = [...charCounts.values()].sort((a, b) => b - a);
  const top1 = sorted[0] ?? 0;
  const top2 = (sorted[0] ?? 0) + (sorted[1] ?? 0);

  if (content.length >= 100 && top1 / content.length > 0.45) return true;
  if (content.length >= 120 && top2 / content.length > 0.65) return true;

  if (/(.)\1{14,}/u.test(content)) return true;

  const repeatedPattern = /(.{2,8}?)\1{6,}/u;
  if (repeatedPattern.test(content)) return true;

  return false;
}

const BURST_LIMIT = 5;
const BURST_WINDOW_MS = 4000;

function isBurstSend(history: number[], now: number): boolean {
  const recent = history.filter((t) => now - t < BURST_WINDOW_MS);
  return recent.length >= BURST_LIMIT;
}

function GroupChatPage() {
  const { groupId } = Route.useParams();
  const { user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const { isBlocked } = useBlocks();
  const [theme] = useRineTheme();
  const isLineTheme = theme === "line";
  const staffRole = useStaffRole(user?.id);
  const { joinCall } = useGroupCall();

  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Profile[]>([]);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  useOpenChatSync(groupId, messages, setMessages);
  const [reads, setReads] = useState<GroupRead[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [hasOlder, setHasOlder] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [actionMessageId, setActionMessageId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastSendAt = useRef<number>(0);
  const sendHistory = useRef<number[]>([]);
  const pendingMessages = useRef(new Map<string, GroupMessage>());
  const messageLongPressTimer = useRef<number | undefined>(undefined);
  const messageLongPressOrigin = useRef<{ x: number; y: number } | null>(null);

  const isOwner = Boolean(user && group && group.owner_id === user.id);

  const cancelMessageLongPress = useCallback(() => {
    window.clearTimeout(messageLongPressTimer.current);
    messageLongPressTimer.current = undefined;
    messageLongPressOrigin.current = null;
  }, []);

  const beginMessageLongPress = (
    event: React.PointerEvent<HTMLElement>,
    messageId: string,
  ) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    cancelMessageLongPress();
    messageLongPressOrigin.current = { x: event.clientX, y: event.clientY };
    messageLongPressTimer.current = window.setTimeout(() => {
      messageLongPressTimer.current = undefined;
      messageLongPressOrigin.current = null;
      setActionMessageId(messageId);
    }, 450);
  };

  const moveMessageLongPress = (event: React.PointerEvent<HTMLElement>) => {
    const origin = messageLongPressOrigin.current;
    if (!origin) return;
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) {
      cancelMessageLongPress();
    }
  };

  const openMessageActions = (messageId: string) => {
    cancelMessageLongPress();
    setActionMessageId(messageId);
  };

  useEffect(() => cancelMessageLongPress, [cancelMessageLongPress]);

  const loadGroup = useCallback(async () => {
    const { data } = await supabase
      .from("groups")
      .select("*")
      .eq("id", groupId)
      .maybeSingle();

    setGroup(data as Group | null);
  }, [groupId]);

  const loadMembers = useCallback(async () => {
    const { data } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", groupId);

    const ids = ((data ?? []) as { user_id: string }[]).map((m) => m.user_id);
    if (!ids.length) {
      setMembers([]);
      return;
    }
    const map = await fetchProfiles(ids);
    setMembers(Object.values(map));
  }, [groupId]);

  const loadMessages = useCallback(async () => {
    const { data } = await supabase
      .from("group_messages")
      .select("*")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(30);

    const loaded = ((data ?? []) as GroupMessage[]).reverse();
    const loadedIds = new Set(loaded.map((m) => m.id));
    for (const id of loadedIds) pendingMessages.current.delete(id);
    setMessages((prev) => {
      const pending = [...pendingMessages.current.values()].filter(
        (m) => !loadedIds.has(m.id) && prev.some((current) => current.id === m.id),
      );
      if (!pending.length) return loaded;
      return [...loaded, ...pending].sort(
        (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
      );
    });
    if (loaded.length < 30) setHasOlder(false);

    const senderIds = Array.from(
      new Set(loaded.map((m) => m.sender_id).filter(Boolean)),
    ) as string[];
    if (senderIds.length) {
      void fetchProfiles(senderIds);
    }
  }, [groupId]);

  const loadOlder = async () => {
    if (!messages.length || loadingOlder) return;
    setLoadingOlder(true);
    const oldest = messages[0]?.created_at;
    if (!oldest) {
      setLoadingOlder(false);
      return;
    }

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

  // ─── 負荷対策: 既読更新のデバウンス（連投されても5秒に1回だけ保存） ───
  const readTimerRef = useRef<number | undefined>(undefined);
  const lastReadAtRef = useRef<number>(0);

  const updateMyRead = useCallback(async () => {
    if (!user) return;
    const now = Date.now();
    if (now - lastReadAtRef.current < 5000) {
      window.clearTimeout(readTimerRef.current);
      readTimerRef.current = window.setTimeout(() => {
        void updateMyRead();
      }, 5000);
      return;
    }
    lastReadAtRef.current = now;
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

  // ─── 負荷対策: タブ放置時は2分でRealtimeを切断し、復帰時に再接続 ───
  const [roomActive, setRoomActive] = useState(true);

  useEffect(() => {
    let timer: number | undefined;
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden") {
        timer = window.setTimeout(() => setRoomActive(false), 2 * 60 * 1000);
      } else {
        setRoomActive(true);
        void loadMessages();
        void loadReads();
        void updateMyRead();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadMessages, loadReads, updateMyRead]);

  useEffect(() => {
    if (!user) return;
    void loadGroup();
    void loadMembers();
    void loadMessages();
    void loadReads();
    void updateMyRead();
  }, [user, loadGroup, loadMembers, loadMessages, loadReads, updateMyRead]);

  // ─── 負荷対策: 4本の別チャンネルを1本（group-room）に完全統合 ───
  useEffect(() => {
    if (!user || !roomActive) return;

    const channel = supabase
      .channel(`group-room:${groupId}`)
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
            pendingMessages.current.delete(deleted.id);
            setMessages((prev) => prev.filter((m) => m.id !== deleted.id));
          }
        },
      )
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
      window.clearTimeout(readTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [groupId, user, roomActive, navigate, loadMembers, updateMyRead]);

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
      toast.error("同一文字の過度な連打や異常な繰り返しは送信できません");
      return;
    }

    const now = Date.now();
    if (isBurstSend(sendHistory.current, now)) {
      toast.error("短時間に連続送信しすぎています。少し待ってください");
      return;
    }
    if (now - lastSendAt.current < 250) {
      return;
    }

    const rep = replyTo;
    const optimistic: GroupMessage = {
      id: crypto.randomUUID(),
      group_id: groupId,
      sender_id: user.id,
      content: trimmed,
      image_url: null,
      media_type: "text",
      reply_to_id: rep?.id ?? null,
      poll_options: null,
      poll_anonymous: false,
      created_at: new Date(now).toISOString(),
    };

    // 保存の完了を待たずに入力欄と画面へ反映し、Realtime受信時は同じIDで重複を防ぐ。
    setSending(true);
    setText("");
    setReplyTo(null);
    pendingMessages.current.set(optimistic.id, optimistic);
    setMessages((prev) => [...prev, optimistic]);

    const { error } = await supabase.from("group_messages").insert({
      id: optimistic.id,
      group_id: groupId,
      sender_id: user.id,
      content: trimmed,
      reply_to_id: rep?.id ?? null,
    });

    setSending(false);
    if (error) {
      pendingMessages.current.delete(optimistic.id);
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setText((current) => current || trimmed);
      setReplyTo((current) => current ?? rep);
      toast.error(error.message);
      return;
    }

    sendHistory.current.push(now);
    sendHistory.current = sendHistory.current.filter((t) => now - t < BURST_WINDOW_MS);
    lastSendAt.current = now;
    void updateMyRead();
  };

  const onSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    if (!isImage && !isVideo) {
      toast.error("画像または動画を選択してください");
      return;
    }

    setUploading(true);
    try {
      let fileToUpload = file;
      if (isImage) {
        fileToUpload = await compressImage(file);
      }
      const media = await uploadMedia(fileToUpload);
      if (!media) {
        toast.error("アップロードに失敗しました");
        return;
      }

      const { data, error } = await supabase.from("group_messages").insert({
        group_id: groupId,
        sender_id: user.id,
        content: isVideo ? "動画" : "画像",
        image_url: media,
        media_type: isVideo ? "video" : "image",
      }).select().single();
      if (error) throw new Error(error.message);
      if (data) setMessages(prev => prev.some(m => m.id === data.id) ? prev : [...prev, data]);
      void updateMyRead();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "送信に失敗しました");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const copyRoomLink = () => {
    const url = `${window.location.origin}/group/${groupId}`;
    void navigator.clipboard.writeText(url);
    toast.success("招待リンクをコピーしました");
  };

  const startGroupCall = async (isVideo: boolean) => {
    if (!user) return;
    await joinCall(groupId, group?.name ?? "グループ", isVideo);
    await supabase.from("group_messages").insert({
      group_id: groupId,
      sender_id: user.id,
      content: isVideo ? "video" : "audio",
      media_type: "call_start",
    });
  };

  const leaveRoom = async () => {
    if (!user) return;
    if (isOwner) {
      toast.error("オーナーは退出できません。グループ設定から削除してください");
      return;
    }
    if (!confirm("このルームから退出しますか？")) return;

    const myName = profile?.display_name || user.email?.split("@")[0] || "メンバー";

    await supabase
      .from("group_members")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", user.id);

    await supabase.from("group_messages").insert({
      group_id: groupId,
      sender_id: user.id,
      content: `${myName} さんが退出しました`,
      media_type: "system",
    });

    toast.success("退出しました");
    void navigate({ to: "/groups" });
  };

  const unsend = async (msg: GroupMessage) => {
    if (!user || msg.sender_id !== user.id) return;
    if (
      !confirm(
        "メッセージの送信を取り消しますか？\n全員の画面から削除されます。",
      )
    )
      return;

    const { error } = await supabase
      .from("group_messages")
      .delete()
      .eq("id", msg.id)
      .eq("sender_id", user.id);

    if (error) {
      toast.error("送信取消に失敗しました");
    } else {
      pendingMessages.current.delete(msg.id);
      if (msg.image_url) forgetMediaUrl(msg.image_url);
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      toast.success("送信を取り消しました");
    }
  };

  const adminDelete = async (msgId: string) => {
    if (!confirm("管理権限でこの投稿を削除しますか？")) return;
    try {
      await deleteGroupMessage({ data: { messageId: msgId } });
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      toast.success("投稿を削除しました");
    } catch {
      toast.error("削除に失敗しました");
    }
  };

  const scrollToMessage = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightId(id);
      window.setTimeout(() => setHighlightId(null), 2000);
    } else {
      toast("メッセージが古いか見つかりません");
    }
  };

  return (
    <div
      data-theme={theme}
      className={cn(
        "rine-chat mx-auto flex h-[100dvh] max-w-2xl flex-col shadow-xl",
        isLineTheme ? "bg-chat" : "bg-chat",
      )}
    >
      {/* ヘッダー */}
      <header
        className={cn(
          "sticky top-0 z-20 flex h-14 items-center justify-between border-b px-4 backdrop-blur-md",
          isLineTheme
            ? "border-black/5 bg-[#849EB2]/95 text-white"
            : "border-border/60 bg-background/95 text-foreground",
        )}
      >
        <div className="flex items-center gap-2 overflow-hidden">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void navigate({ to: "/groups" })}
            aria-label="戻る"
            className={cn(
              "size-9 shrink-0 rounded-full",
              isLineTheme ? "text-white hover:bg-white/10" : "hover:bg-muted",
            )}
          >
            <ArrowLeft className="size-5" />
          </Button>

          <Avatar className="size-9 shrink-0 ring-1 ring-black/10">
            <AvatarImage
              src={group?.avatar_url ?? undefined}
              alt={group?.name ?? ""}
            />
            <AvatarFallback
              className={cn(
                "text-xs font-bold",
                isLineTheme
                  ? "bg-white/20 text-white"
                  : "bg-muted text-foreground",
              )}
            >
              {initials(group?.name ?? "G")}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-sm font-bold">
                {group?.name ?? "読み込み中…"}
              </h1>
              {group?.is_open && (
                <span
                  className={cn(
                    "shrink-0 rounded px-1.5 py-0.2 text-[10px] font-medium",
                    isLineTheme
                      ? "bg-white/20 text-white"
                      : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                  )}
                >
                  オープン
                </span>
              )}
            </div>
            <p
              className={cn(
                "truncate text-[11px]",
                isLineTheme ? "text-white/75" : "text-muted-foreground",
              )}
            >
              {members.length}人のメンバー
            </p>
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void startGroupCall(false)}
            aria-label="音声通話"
            className={cn(
              "size-9 rounded-full",
              isLineTheme ? "text-white hover:bg-white/10" : "hover:bg-muted",
            )}
          >
            <Phone className="size-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => void startGroupCall(true)}
            aria-label="ビデオ通話"
            className={cn(
              "size-9 rounded-full",
              isLineTheme ? "text-white hover:bg-white/10" : "hover:bg-muted",
            )}
          >
            <Video className="size-4" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="メニュー"
                className={cn(
                  "size-9 rounded-full",
                  isLineTheme
                    ? "text-white hover:bg-white/10"
                    : "hover:bg-muted",
                )}
              >
                <Settings className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>ルームメニュー</DropdownMenuLabel>
              <DropdownMenuItem onClick={copyRoomLink}>
                <Link2 className="mr-2 size-4" />
                リンクをコピー
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <GroupSettingsDialog
                groupId={groupId}
                group={group}
                members={members}
                isOwner={isOwner}
                onChanged={(g) => {
                  if (g) setGroup(g);
                  void loadMembers();
                }}
                onLeave={leaveRoom}
                onDeleteGroup={() => void navigate({ to: "/groups" })}
              />
              {!isOwner && (
                <DropdownMenuItem
                  onClick={() => void leaveRoom()}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 size-4" />
                  ルームから退出
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
          </DropdownMenu>
        </div>
      </header>

      {/* 固定アナウンス */}
      <OpenChatAnnouncementBar
        groupId={groupId}
        pinnedMessageId={group?.pinned_message_id}
        canManage={isOwner || staffRole.isStaff}
      />

      {/* メッセージ一覧 */}

      {/* メッセージ一覧 */}
      <div className="rine-msgs flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {hasOlder && (
          <div className="text-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={loadOlder}
              disabled={loadingOlder}
              className={cn(
                "h-7 rounded-full text-xs",
                isLineTheme
                  ? "bg-black/15 text-white hover:bg-black/25"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {loadingOlder ? "読み込み中…" : "過去のメッセージを読み込む"}
            </Button>
          </div>
        )}

        {messages.map((m, idx) => {
          const mine = Boolean(user && m.sender_id === user.id);
          const sender = m.sender_id
            ? members.find((x) => x.id === m.sender_id)
            : null;
          const blocked = m.sender_id ? isBlocked(m.sender_id) : false;

          const prevMsg = idx > 0 ? messages[idx - 1] : undefined;
          const showDatePill =
            idx === 0 || !prevMsg || !isSameDay(prevMsg.created_at, m.created_at);

          const datePillNode = showDatePill ? (
            <div className="my-2 flex justify-center">
              <span
                className={cn(
                  "rounded-full px-3 py-0.5 text-[11px] font-medium shadow-2xs backdrop-blur-xs",
                  isLineTheme
                    ? "bg-black/25 text-white/95"
                    : "bg-muted/80 text-muted-foreground",
                )}
              >
                {formatDatePill(m.created_at)}
              </span>
            </div>
          ) : null;

          if (m.media_type === "system") {
            return (
              <div key={m.id} className="space-y-1">
                {datePillNode}
                <div className="my-1.5 flex justify-center">
                  <span
                    className={cn(
                      "rounded-full px-3 py-0.5 text-[11px]",
                      isLineTheme
                        ? "bg-black/20 text-white/90"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {m.content}
                  </span>
                </div>
              </div>
            );
          }

          if (blocked) {
            return (
              <div key={m.id} className="space-y-1">
                {datePillNode}
                <div className="my-1 text-center text-xs text-muted-foreground/60 italic">
                  ブロック中のユーザーの投稿
                </div>
              </div>
            );
          }

          const readCount = reads.filter(
            (r) =>
              r.user_id !== m.sender_id &&
              new Date(r.last_read_at) >= new Date(m.created_at),
          ).length;

          const repliedMsg = m.reply_to_id
            ? messages.find((x) => x.id === m.reply_to_id)
            : null;

          return (
            <div key={m.id} className="space-y-1">
              {datePillNode}

              <div
                id={`msg-${m.id}`}
                className={cn(
                  "group relative flex items-end gap-1.5 transition-colors",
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

                <div
                  className={cn(
                    "flex max-w-[76%] flex-col",
                    mine ? "items-end" : "items-start",
                  )}
                >
                  {!mine && sender && (
                    <div className="mb-1 flex items-center gap-1 px-1 text-[11px] font-semibold text-white/90 drop-shadow-xs">
                      <span>{sender.display_name}</span>
                      <StaffBadge userId={sender?.id} size={13} />
                    </div>
                  )}

                  {repliedMsg && (
                    <button
                      type="button"
                      onClick={() => scrollToMessage(repliedMsg.id)}
                      className={cn(
                        "mb-1 flex max-w-full items-center gap-1.5 rounded-xl px-2.5 py-1 text-left text-xs transition-opacity hover:opacity-85",
                        isLineTheme
                          ? "bg-black/20 text-white/85"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <Reply className="size-3 shrink-0 opacity-70" />
                      <span className="truncate">
                        {repliedMsg.image_url
                          ? "[画像/動画]"
                          : repliedMsg.content}
                      </span>
                    </button>
                  )}

                  <div
                    className={cn(
                      "flex items-end gap-1.5",
                      mine ? "flex-row-reverse" : "flex-row",
                    )}
                  >
                    <div
                      onPointerDown={(event) => beginMessageLongPress(event, m.id)}
                      onPointerMove={moveMessageLongPress}
                      onPointerUp={cancelMessageLongPress}
                      onPointerCancel={cancelMessageLongPress}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        openMessageActions(m.id);
                      }}
                      className={cn(
                        "relative touch-manipulation select-none break-words rounded-2xl px-3.5 py-2 text-sm shadow-xs",
                        mine
                          ? isLineTheme
                            ? "rounded-br-xs bg-[#85E248] text-black"
                            : "rine-out rounded-br-xs bubble-out"
                          : isLineTheme
                            ? "rounded-bl-xs bg-white text-black"
                            : "rine-in rounded-bl-xs bubble-in border border-border/50",
                      )}
                    >
                       {m.poll_options ? (
                        <OpenChatMessagePoll message={m} />
                      ) : m.image_url ? (
                        <ChatMedia
                          path={m.image_url}
                          mediaType={m.media_type}
                        />
                      ) : (
                        <p className="whitespace-pre-wrap leading-relaxed">
                          {m.content}
                        </p>
                      )}

                    </div>

                    <div
                      className={cn(
                        "flex flex-col text-[10px] leading-tight select-none",
                        mine ? "items-end text-white/80" : "items-start text-white/80",
                        !isLineTheme && "text-muted-foreground",
                      )}
                    >
                      {mine && readCount > 0 && (
                        <span className="font-bold text-[#85E248] drop-shadow-2xs">
                          既読 {readCount}
                        </span>
                      )}
                      <span>{formatTime(m.created_at)}</span>
                    </div>

                    <DropdownMenu
                      open={actionMessageId === m.id}
                      onOpenChange={(open) => setActionMessageId(open ? m.id : null)}
                    >
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="p-1 text-white/60 opacity-0 transition-opacity hover:text-white focus:opacity-100 group-hover:opacity-100"
                          aria-label="メッセージ操作"
                        >
                          <Reply className="size-3" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align={mine ? "end" : "start"}>
                        <DropdownMenuItem onClick={() => setReplyTo(m)}>
                          <Reply className="mr-2 size-3.5" />
                          返信
                        </DropdownMenuItem>
                        {mine && (
                          <DropdownMenuItem
                            onClick={() => void unsend(m)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Undo2 className="mr-2 size-3.5" />
                            送信取消
                          </DropdownMenuItem>
                        )}
                        {staffRole === "admin" && (
                          <DropdownMenuItem
                            onClick={() => void adminDelete(m.id)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="mr-2 size-3.5" />
                            管理削除
                          </DropdownMenuItem>
                        )}
                        {!mine && m.sender_id && (
                                                    <ReportDialog
                            targetId={m.sender_id}
                            targetName={sender?.display_name ?? "メンバー"}
                            context="group"
                            groupId={groupId}
                            reportedMessageId={m.id}
                            reportedContent={m.content}
                            contextMessages={messages
                              .slice(Math.max(0, idx - 3), idx + 2)
                              .map((cm) => ({
                                id: cm.id,
                                senderName: members.find((mb) => mb.id === cm.sender_id)?.display_name ?? (cm.sender_id === m.sender_id ? sender?.display_name ?? "通報相手" : "メンバー"),
                                content: cm.content,
                                createdAt: cm.created_at,
                                isTarget: cm.id === m.id,
                              }))}
                            trigger={

                              <button
                                type="button"
                                className="flex w-full items-center px-2 py-1.5 text-xs text-destructive hover:bg-destructive/10 rounded-sm"
                              >
                                <Flag className="mr-2 size-3.5" />
                                通報する
                              </button>
                            }
                          />
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* 返信バー */}
      {replyTo && (
        <div className="flex items-center justify-between border-t border-black/10 bg-black/20 px-4 py-1.5 text-xs text-white backdrop-blur-xs">
          <div className="flex items-center gap-2 truncate">
            <Reply className="size-3.5 shrink-0 opacity-75" />
            <span className="truncate opacity-90">
              {replyTo.image_url
                ? "[画像/動画]"
                : replyTo.content}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            className="p-1 opacity-75 hover:opacity-100"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* 下部入力バー */}
      <form
        onSubmit={(e) => void send(e)}
        className={cn(
          "sticky bottom-0 z-10 flex items-center gap-2 border-t px-3 py-2",
          isLineTheme
            ? "border-black/10 bg-[#849EB2]/95 backdrop-blur-md"
            : "border-border/60 bg-background/95",
        )}
      >
        <input
          type="file"
          ref={fileInputRef}
          onChange={(e) => void onSelectFile(e)}
          accept="image/*,video/*"
          className="hidden"
        />

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className={cn(
            "size-10 rounded-full",
            isLineTheme ? "text-white hover:bg-white/10" : "hover:bg-muted",
          )}
          aria-label="画像・動画を送信"
        >
          <ImagePlus className="size-5" />
        </Button>

        <OpenChatPollButton
          groupId={groupId}
          onPollCreated={(newMsg) => setMessages((prev) => [...prev, newMsg])}
        />

        <Input
          value={text}

          onChange={(e) => setText(e.target.value)}
          placeholder="メッセージを入力…"
          maxLength={2000}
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

  const loadRequests = useCallback(async () => {
    if (!open || !isOwner) return;
    setLoadingRequests(true);
    const { data } = await supabase
      .from("group_join_requests")
      .select("*")
      .eq("group_id", groupId)
      .eq("status", "pending")
      .order("created_at", { ascending: true });

    const reqs = (data ?? []) as JoinRequest[];
    setRequests(reqs);

    const uids = reqs.map((r) => r.user_id);
    if (uids.length) {
      const pMap = await fetchProfiles(uids);
      setRequestUsers(Object.fromEntries(pMap.map(p => [p.id, p])));
    }
    setLoadingRequests(false);
  }, [open, isOwner, groupId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const approveRequest = async (req: JoinRequest) => {
    if (!user) return;
    await supabase.from("group_members").insert({
      group_id: groupId,
      user_id: req.user_id,
    });
    await supabase
      .from("group_join_requests")
      .update({ status: "approved" })
      .eq("id", req.id);

    const applicant = requestUsers[req.user_id];
    const applicantName =
      applicant?.display_name || "新しいメンバー";
    await supabase.from("group_messages").insert({
      group_id: groupId,
      sender_id: user.id,
      content: `${applicantName} さんが参加しました`,
      media_type: "system",
    });

    toast.success("参加を承認しました");
    void loadRequests();
    onChanged();
  };

  const rejectRequest = async (reqId: string) => {
    await supabase
      .from("group_join_requests")
      .update({ status: "rejected" })
      .eq("id", reqId);

    toast("参加申請をお断りしました");
    void loadRequests();
  };

  const onSelectAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarUploading(true);
    try {
      const compressed = await compressImage(file);
      const res = await uploadAvatar(compressed);
      if (res) {
        setAvatarPreview(res);
        toast.success("アイコンを準備しました（保存を押して確定）");
      }
    } catch {
      toast.error("アイコンの選択に失敗しました");
    } finally {
      setAvatarUploading(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const loadFriends = async () => {
    if (!user) return;
    setLoadingFriends(true);
    const { data: fRows } = await supabase
      .from("friendships")
      .select("friend_id")
      .eq("user_id", user.id);

    const fIds = ((fRows ?? []) as { friend_id: string }[]).map(
      (r) => r.friend_id,
    );
    const memberIds = new Set(members.map((m) => m.id));
    const notInGroup = fIds.filter((id) => !memberIds.has(id));

    if (notInGroup.length) {
      const pMap = await fetchProfiles(notInGroup);
      setFriends(Object.values(pMap));
    } else {
      setFriends([]);
    }
    setLoadingFriends(false);
  };

  const saveSettings = async () => {
    if (!name.trim()) {
      toast.error("グループ名を入力してください");
      return;
    }
    setSaving(true);
    const { data, error } = await supabase
      .from("groups")
      .update({
        name: name.trim(),
        description: description.trim() || undefined,
        is_open: isOpenRoom,
        requires_approval: requiresApproval,
        is_adult: isAdult,
        avatar_url: avatarPreview,
      })
      .eq("id", groupId)
      .select()
      .maybeSingle();

    setSaving(false);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("設定を更新しました");
      onChanged(data as Group);
      setOpen(false);
    }
  };

  const inviteFriend = async (friendId: string) => {
    if (!user) return;
    const { error } = await supabase.from("group_members").insert({
      group_id: groupId,
      user_id: friendId,
    });
    if (error) {
      toast.error(error.message);
    } else {
      const target = friends.find((f) => f.id === friendId);
      const invitedName =
        target?.display_name || "新しいメンバー";
      await supabase.from("group_messages").insert({
        group_id: groupId,
        sender_id: user.id,
        content: `${invitedName} さんが参加しました`,
        media_type: "system",
      });

      toast.success("招待しました");
      setFriends((prev) => prev.filter((f) => f.id !== friendId));
      onChanged();
    }
  };

  const kickMember = async (memberId: string) => {
    if (!user) return;
    if (!confirm("このメンバーをグループから退会させますか？")) return;
    const target = members.find((m) => m.id === memberId);
    const targetName =
      target?.display_name || "メンバー";

    await supabase
      .from("group_members")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", memberId);

    await supabase.from("group_messages").insert({
      group_id: groupId,
      sender_id: user.id,
      content: `${targetName} さんが退会しました`,
      media_type: "system",
    });

    toast.success("退会させました");
    onChanged();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        className="w-full justify-start text-xs font-normal"
        onClick={() => {
          setOpen(true);
          void loadFriends();
        }}
      >
        <Settings className="mr-2 size-4" />
        {isOpenRoom ? "ルーム設定" : "グループ設定"}
      </Button>

      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isOpenRoom ? "ルーム設定" : "グループ設定"}
          </DialogTitle>
          <DialogDescription>
            メンバーの管理やルーム情報の変更ができます
          </DialogDescription>
        </DialogHeader>

        {!isOwner && (
          <div className="space-y-3 rounded-xl border border-border/60 bg-muted/30 p-4">
            <div className="flex items-center gap-3">
              <Avatar className="size-14 shrink-0 ring-1 ring-border">
                <AvatarImage src={group?.avatar_url ?? undefined} />
                <AvatarFallback className="font-bold">
                  {initials(group?.name ?? "G")}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">ルーム名</p>
                <p className="break-words text-sm font-bold">{group?.name ?? "読み込み中…"}</p>
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium">説明文</p>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                {group?.description?.trim() || "説明はまだありません"}
              </p>
            </div>
          </div>
        )}

        {isOwner && (
          <div className="space-y-4 rounded-xl border border-border/60 bg-muted/30 p-3">
            <div className="flex items-center gap-3">
              <Avatar className="size-14 ring-1 ring-border">
                <AvatarImage src={avatarPreview ?? undefined} />
                <AvatarFallback className="font-bold">
                  {initials(name || "G")}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-1">
                <input
                  type="file"
                  ref={avatarInputRef}
                  onChange={(e) => void onSelectAvatar(e)}
                  accept="image/*"
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarUploading}
                >
                  {avatarUploading ? "処理中…" : "アイコン変更"}
                </Button>
                {avatarPreview && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-xs text-muted-foreground"
                    onClick={() => setAvatarPreview(null)}
                  >
                    リセット
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium">ルーム名</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={50}
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium">説明文</label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={300}
                rows={2}
              />
            </div>

            <div className="space-y-2 pt-1 text-xs">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium">オープンチャットにする</p>
                  <p className="text-[11px] text-muted-foreground">
                    誰でも検索して見つけられるようになります
                  </p>
                </div>
                <Switch
                  checked={isOpenRoom}
                  onCheckedChange={setIsOpenRoom}
                />
              </div>

              {isOpenRoom && (
                <>
                  <div className="flex items-center justify-between pt-2">
                    <div>
                      <p className="font-medium">参加を承認制にする</p>
                      <p className="text-[11px] text-muted-foreground">
                        オーナーが許可するまで入れません
                      </p>
                    </div>
                    <Switch
                      checked={requiresApproval}
                      onCheckedChange={setRequiresApproval}
                    />
                  </div>

                  <div className="flex items-center justify-between pt-2">
                    <div>
                      <p className="font-medium">年齢確認・成人向けマーク</p>
                      <p className="text-[11px] text-muted-foreground">
                        成人向けコンテンツを含む場合にオン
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
              className="w-full"
              size="sm"
              onClick={() => void saveSettings()}
              disabled={saving}
            >
              {saving ? "保存中…" : "設定を保存"}
            </Button>
          </div>
        )}

        {/* 参加申請一覧（承認制オープンチャットのオーナーのみ） */}
        {isOwner && isOpenRoom && requiresApproval && (
          <div className="space-y-2 rounded-xl border border-border/60 bg-muted/20 p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold">参加申請（{requests.length}件）</p>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 text-[11px]"
                onClick={() => void loadRequests()}
                disabled={loadingRequests}
              >
                更新
              </Button>
            </div>

            {requests.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                未処理の申請はありません
              </p>
            ) : (
              <ul className="space-y-2">
                {requests.map((r) => {
                  const applicant = requestUsers[r.user_id];
                  return (
                    <li
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background p-2 text-xs"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <Avatar className="size-7 shrink-0">
                          <AvatarImage src={applicant?.avatar_url ?? undefined} />
                          <AvatarFallback>
                            {initials(applicant?.display_name ?? "?")}
                          </AvatarFallback>
                        </Avatar>
                        <div className="truncate">
                          <p className="font-bold truncate">
                            {applicant?.display_name ?? "ユーザー"}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            @{applicant?.display_name ?? ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="sm"
                          className="h-7 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          onClick={() => void approveRequest(r)}
                        >
                          <Check className="mr-1 size-3" />
                          承認
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10"
                          onClick={() => void rejectRequest(r.id)}
                        >
                          <X className="size-3" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* 招待リンク */}
        {isOpenRoom && (
          <div className="flex items-center justify-between rounded-xl border border-border/60 p-3">
            <div>
              <p className="text-xs font-bold">招待リンク</p>
              <p className="text-[11px] text-muted-foreground">
                リンクを共有して参加者を招待
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={copyInvite}>
              <Link2 className="mr-1 size-3.5" />
              コピー
            </Button>
          </div>
        )}

        {/* 友だちを招待 */}
        <div className="space-y-2">
          <p className="text-xs font-bold">友だちをグループに招待</p>
          {loadingFriends ? (
            <p className="text-xs text-muted-foreground">読み込み中…</p>
          ) : friends.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              招待できる友だちはいません（全員参加済み、または友だちがいません）
            </p>
          ) : (
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {friends.map((f) => (
                <li
                  key={f.id}
                  className="flex items-center justify-between rounded-lg border border-border/60 p-2"
                >
                  <div className="flex items-center gap-2">
                    <Avatar className="size-7">
                      <AvatarImage src={f.avatar_url ?? undefined} />
                      <AvatarFallback>
                        {initials(f.display_name)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="text-xs font-medium">
                      {f.display_name}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => void inviteFriend(f.id)}
                  >
                    <UserPlus className="mr-1 size-3" />
                    招待
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* メンバー一覧 */}
        <div className="space-y-2">
          <p className="text-xs font-bold">メンバー（{members.length}人）</p>
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between rounded-lg border border-border/60 p-2"
              >
                <div className="flex items-center gap-2">
                  <Avatar className="size-7">
                    <AvatarImage src={m.avatar_url ?? undefined} />
                    <AvatarFallback>
                      {initials(m.display_name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium">
                      {m.display_name}
                    </span>
                    <StaffBadge userId={m.id} />
                    {group && m.id === group.owner_id && (
                      <span className="rounded bg-primary/10 px-1 py-0.2 text-[9px] font-bold text-primary">
                        作成者
                      </span>
                    )}
                  </div>
                </div>

                {isOwner && m.id !== user?.id && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10"
                    onClick={() => void kickMember(m.id)}
                  >
                    <Ban className="mr-1 size-3" />
                    退会
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>

        {/* 削除・退出 */}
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
