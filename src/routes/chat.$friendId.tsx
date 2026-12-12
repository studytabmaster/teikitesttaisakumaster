import { StaffBadge } from "@/components/StaffBadge";
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  Flag,
  ImagePlus,
  MoreVertical,
  Phone,
  PhoneMissed,
  Reply,
  Send,
  Smile,
  Undo2,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchProfile } from "@/lib/profileCache";
import { forgetMediaUrl } from "@/lib/mediaUrl";
import { useAuth } from "@/hooks/useAuth";
import { useCall } from "@/components/CallProvider";
import { useBlocks } from "@/hooks/useBlocks";
import { ReportDialog } from "@/components/ReportDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ChatMedia } from "@/components/ChatMedia";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatTime, initials, type Message, type Profile } from "@/lib/rine";
import { maskProfanity } from "@/lib/profanity";
import { enqueueMessage, getOutboxFor, onOutboxChange, type PendingMessage } from "@/lib/outbox";
import { pairChannelName } from "@/lib/realtime";
import { makeAvatarDataUrl } from "@/lib/compress";
import { checkProfileAvatarSafety } from "./moderation.functions";
import { uploadMedia } from "@/lib/media-upload";
import { useRineTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { isLateNightJST } from "@/lib/cloudinary";

export const Route = createFileRoute("/chat/$friendId")({
  head: () => ({
    meta: [
      { title: "トークルーム｜RINE" },
      {
        name: "description",
        content: "RINE のトークルーム。リアルタイムでメッセージを送り、そのまま音声・ビデオ通話も。",
      },
      { property: "og:title", content: "トークルーム｜RINE" },
      { property: "og:description", content: "リアルタイムのトークとワンタップ通話。" },

      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChatPage,
});

// LINE風リアクション一覧
const REACTIONS = ["👍", "❤️", "😆", "😮", "😢", "🥺"] as const;

// LINE風クイックスタンプ
const QUICK_STAMPS = [
  "了解です！ 👍",
  "ありがとう！ ✨",
  "おつかれさま！ ☕",
  "www 🤣",
  "！？ ⚡",
  "よろしく！ 🤝",
  "今向かってます 🏃",
  "電話できる？ 📞",
];

// メッセージ拡張型（リアクション・送信取消対応）
type ExtendedMessage = Message & {
  unsent?: boolean;
  reactions?: Record<string, string>; // { userId: emoji }
};

function ChatPage() {
  const { friendId } = Route.useParams();
  const { user, loading } = useAuth();
  const { startCall } = useCall();
  const { isBlocked, block, unblock } = useBlocks();
  const blocked = isBlocked(friendId);
  const [theme] = useRineTheme();
  const [friend, setFriend] = useState<Profile | null>(null);
  const [messages, setMessages] = useState<ExtendedMessage[]>([]);
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [replyTo, setReplyTo] = useState<ExtendedMessage | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [stampOpen, setStampOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const liveRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastSendTimeRef = useRef<number>(0);

  // 送った内容を相手の画面へ即座に届ける（DB 反映を待たない）
  const broadcastMessage = (m: ExtendedMessage) => {
    void liveRef.current?.send({ type: "broadcast", event: "msg", payload: m });
  };

  // オフラインで送信待ちになったメッセージ
  useEffect(() => {
    const sync = () => setPending(getOutboxFor("direct", friendId));
    sync();
    return onOutboxChange(sync);
  }, [friendId]);

  // 初期メッセージ読み込み ＆ リアルタイム同期
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const load = async () => {
      const [{ data: p }, { data: msgs }] = await Promise.all([
        fetchProfile(friendId).then((data) => ({ data })),
        supabase
          .from("messages")
          .select("*")
          .or(
            `and(sender_id.eq.${user.id},receiver_id.eq.${friendId}),and(sender_id.eq.${friendId},receiver_id.eq.${user.id})`,
          )
          .order("created_at", { ascending: false })
          // 負荷対策: 初期表示は最新30件に厳選
          .limit(30),
      ]);
      if (cancelled) return;
      setFriend((p as Profile) ?? null);
      setMessages((((msgs ?? []) as Message[]).slice().reverse()) as ExtendedMessage[]);
    };

    void load();

    const upsert = (m: ExtendedMessage) =>
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));

    const channel = supabase
      .channel(pairChannelName("dm", user.id, friendId), {
        config: { broadcast: { self: false } },
      })
      // メッセージ即時受信
      .on("broadcast", { event: "msg" }, ({ payload }) => {
        upsert({ ...(payload as ExtendedMessage), created_at: new Date().toISOString() });
      })
      // 送信取消（LINE風）
      .on("broadcast", { event: "unsend" }, ({ payload }) => {
        const id = (payload as { id?: string })?.id;
        if (!id) return;
        setMessages((prev) =>
          prev.map((x) => (x.id === id ? { ...x, unsent: true, content: "" } : x)),
        );
      })
      // 削除（完全削除）
      .on("broadcast", { event: "del" }, ({ payload }) => {
        const id = (payload as { id?: string })?.id;
        if (!id) return;
        setMessages((prev) => prev.filter((x) => x.id !== id));
      })
      // リアクション受信
      .on("broadcast", { event: "reaction" }, ({ payload }) => {
        const p = payload as { messageId?: string; userId?: string; emoji?: string };
        if (!p?.messageId || !p?.userId) return;
        setMessages((prev) =>
          prev.map((x) => {
            if (x.id !== p.messageId) return x;
            const updated = { ...(x.reactions ?? {}) };
            if (p.emoji) {
              updated[p.userId as string] = p.emoji;
            } else {
              delete updated[p.userId as string];
            }
            return { ...x, reactions: updated };
          }),
        );
      })
      // DB更新保険
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `receiver_id=eq.${user.id}`,
        },
        (payload) => {
          const m = payload.new as ExtendedMessage;
          if (m.sender_id !== friendId) return;
          upsert(m);
        },
      )
      // 既読の更新
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `sender_id=eq.${user.id}`,
        },
        (payload) => {
          const m = payload.new as ExtendedMessage;
          setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
        },
      )
      .subscribe();
    liveRef.current = channel;

    return () => {
      cancelled = true;
      liveRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [user, friendId]);

  // 負荷対策: タブが裏に回ったとき（非アクティブ時）の自動省エネ
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && user) {
        // タブに戻ってきたときに最新の未読と差分をサッと同期
        void supabase
          .from("messages")
          .select("*")
          .or(
            `and(sender_id.eq.${user.id},receiver_id.eq.${friendId}),and(sender_id.eq.${friendId},receiver_id.eq.${user.id})`,
          )
          .order("created_at", { ascending: false })
          .limit(30)
          .then(({ data }) => {
            if (data && data.length > 0) {
              const fresh = (data as Message[]).slice().reverse();
              setMessages((prev) => {
                const map = new Map(prev.map((m) => [m.id, m]));
                for (const m of fresh) {
                  if (!map.has(m.id)) map.set(m.id, m as ExtendedMessage);
                }
                return Array.from(map.values()).sort(
                  (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
                );
              });
            }
          });
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [user, friendId]);

  // 受信したメッセージの既読化（一括まとめ更新）
  useEffect(() => {
    if (!user) return;
    const unread = messages.filter((m) => m.receiver_id === user.id && !m.read_at && !m.unsent);
    if (unread.length === 0) return;
    const readAt = new Date().toISOString();
    const ids = unread.map((m) => m.id);
    void supabase
      .from("messages")
      .update({ read_at: readAt })
      .in("id", ids)
      .then(({ error }) => {
        if (!error) {
          setMessages((prev) =>
            prev.map((m) => (ids.includes(m.id) && !m.read_at ? { ...m, read_at: readAt } : m)),
          );
        }
      });
  }, [messages, user]);

  // 過去メッセージの読み込み
  const [hasOlder, setHasOlder] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const skipScrollRef = useRef(false);

  const loadOlder = async () => {
    const oldest = messages[0];
    if (!user || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    const { data } = await supabase
      .from("messages")
      .select("*")
      .or(
        `and(sender_id.eq.${user.id},receiver_id.eq.${friendId}),and(sender_id.eq.${friendId},receiver_id.eq.${user.id})`,
      )
      .lt("created_at", oldest.created_at)
      .order("created_at", { ascending: false })
      .limit(30);
    const older = ((data ?? []) as Message[]).slice().reverse();
    if (older.length < 30) setHasOlder(false);
    skipScrollRef.current = true;
    setMessages((prev) => [
      ...older.filter((o) => !prev.some((p) => p.id === o.id)).map((x) => x as ExtendedMessage),
      ...prev,
    ]);
    setLoadingOlder(false);
  };

  useEffect(() => {
    if (skipScrollRef.current) {
      skipScrollRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // 引用をタップしたら元のメッセージまで移動して光らせる
  const jumpTo = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(id);
    setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1600);
  };

  // メッセージ送信
  const sendContent = async (rawContent: string) => {
    const content = rawContent.trim();
    if (!content || !user) return;
    if (blocked) {
      toast.error("ブロック中の相手には送信できません");
      return;
    }

    if (isLateNightJST()) {
      const now = Date.now();
      if (now - lastSendTimeRef.current < 3000) {
        toast.error("深夜帯（1:00〜6:00）はサーバー負荷軽減のため3秒間隔で送信してください");
        return;
      }
      lastSendTimeRef.current = now;
    }

    const clean = maskProfanity(content);
    const parentId = replyTo?.id ?? null;
    setReplyTo(null);
    if (clean !== content) toast("不適切な言葉は伏字になります");

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueMessage({ kind: "direct", senderId: user.id, targetId: friendId, content: clean });
      toast("オフラインのため、つながったら送信します");
      return;
    }

    const optimistic: ExtendedMessage = {
      id: crypto.randomUUID(),
      sender_id: user.id,
      receiver_id: friendId,
      content: clean,
      image_url: null,
      media_type: null,
      read_at: null,
      created_at: new Date().toISOString(),
      reply_to_id: parentId,
    };

    setMessages((prev) => [...prev, optimistic]);
    broadcastMessage(optimistic);

    const { error } = await supabase.from("messages").insert({
      id: optimistic.id,
      sender_id: user.id,
      receiver_id: friendId,
      content: clean,
      reply_to_id: parentId,
    });

    if (error) {
      setMessages((prev) => prev.filter((x) => x.id !== optimistic.id));
      enqueueMessage({ kind: "direct", senderId: user.id, targetId: friendId, content: clean });
      toast("送信待ちに入れました");
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const msg = text;
    setText("");
    await sendContent(msg);
  };

  // メディア（画像・動画）送信: Litterbox / 外部ストレージ直通
  const pickMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user || uploading) return;
    if (blocked) {
      toast.error("ブロック中の相手には送信できません");
      return;
    }
    const isVideo = file.type.startsWith("video/");
    if (!file.type.startsWith("image/") && !isVideo) {
      toast.error("画像または動画を選んでください");
      return;
    }
    setUploading(true);

    if (!isVideo) {
      try {
        const thumb = await makeAvatarDataUrl(file);
        const modResult = await checkProfileAvatarSafety({
          data: { imageBase64: thumb },
        });
        if (!modResult.safe) {
          setUploading(false);
          toast.error(
            modResult.reason
              ? `不適切な画像が検出されました: ${modResult.reason}`
              : "利用規約に反する画像が検出されたため、送信できません",
            { duration: 6000 },
          );
          return;
        }
      } catch (err) {
        console.warn("AIモデレーションスキップ:", err);
      }
    }

    let path: string;
    try {
      path = await uploadMedia(file, user.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "アップロードできませんでした");
      setUploading(false);
      return;
    }

    const parentId = replyTo?.id ?? null;
    setReplyTo(null);
    const optimistic: ExtendedMessage = {
      id: crypto.randomUUID(),
      sender_id: user.id,
      receiver_id: friendId,
      content: "",
      image_url: path,
      media_type: isVideo ? "video" : "image",
      read_at: null,
      created_at: new Date().toISOString(),
      reply_to_id: parentId,
    };
    setUploading(false);
    setMessages((prev) => [...prev, optimistic]);
    broadcastMessage(optimistic);

    void supabase
      .from("messages")
      .insert({
        id: optimistic.id,
        sender_id: user.id,
        receiver_id: friendId,
        content: "",
        image_url: path,
        media_type: isVideo ? "video" : "image",
        reply_to_id: parentId,
      })
      .then(({ error }) => {
        if (error) {
          setMessages((prev) => prev.filter((x) => x.id !== optimistic.id));
          toast.error("送信できませんでした");
        }
      });
  };

  // LINE風「送信取消」（Unsend）
  const handleUnsend = async (m: ExtendedMessage) => {
    if (!window.confirm("送信を取り消しますか？相手の画面からもメッセージが削除されます。")) return;

    // 相手へ取消をブロードキャスト
    void liveRef.current?.send({ type: "broadcast", event: "unsend", payload: { id: m.id } });

    // 画面上で「送信を取り消しました」に更新
    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, unsent: true, content: "" } : x)),
    );

    // DB上から物理削除
    if (m.image_url) {
      if (!m.image_url.startsWith("http://") && !m.image_url.startsWith("https://")) {
        void supabase.storage.from("chat-images").remove([m.image_url]);
      }
      forgetMediaUrl(m.image_url);
    }
    await supabase.from("messages").delete().eq("id", m.id);
    toast.success("送信を取り消しました");
  };

  // LINE風リアクションをトグル
  const toggleReaction = (m: ExtendedMessage, emoji: string) => {
    if (!user) return;
    const current = m.reactions?.[user.id];
    const newEmoji = current === emoji ? undefined : emoji;

    setMessages((prev) =>
      prev.map((x) => {
        if (x.id !== m.id) return x;
        const updated = { ...(x.reactions ?? {}) };
        if (newEmoji) {
          updated[user.id] = newEmoji;
        } else {
          delete updated[user.id];
        }
        return { ...x, reactions: updated };
      }),
    );

    void liveRef.current?.send({
      type: "broadcast",
      event: "reaction",
      payload: { messageId: m.id, userId: user.id, emoji: newEmoji },
    });
    setActiveReactionMsgId(null);
  };

  if (loading) return null;

  return (
    <div
      data-theme={theme}
      className={cn(
        "rine-chat mx-auto flex h-dvh w-full max-w-lg flex-col",
        // LINE風背景: 伝統的なスレートブルーグレー (#849EB2 / #7A98AF)
        "bg-[#849EB2] dark:bg-[#1A2530]",
      )}
    >
      {/* LINE風 ヘッダー */}
      <header className="flex items-center gap-2 border-b border-black/10 bg-[#849EB2]/95 px-2.5 py-2.5 text-white shadow-xs backdrop-blur-md dark:bg-[#1A2530]/95">
        <Button asChild variant="ghost" size="icon" aria-label="戻る" className="text-white hover:bg-white/15">
          <Link to="/">
            <ArrowLeft className="size-5" />
          </Link>
        </Button>

        <Link
          to="/friend/$friendId"
          params={{ friendId }}
          className="flex min-w-0 flex-1 items-center gap-2.5"
        >
          <Avatar className="size-9 ring-1 ring-white/20">
            <AvatarImage src={friend?.avatar_url ?? undefined} alt={friend?.display_name ?? ""} />
            <AvatarFallback className="bg-white/20 text-xs font-bold text-white">
              {initials(friend?.display_name ?? "?")}
            </AvatarFallback>
          </Avatar>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-bold leading-tight text-white drop-shadow-xs">
              {friend?.display_name ?? "..."}
              <StaffBadge userId={friend?.id} />
            </span>
            <span className="block font-mono text-[11px] leading-tight text-white/75">
              ID: {friend?.friend_code ?? "········"}
            </span>
          </span>
        </Link>

        {/* LINE風 通話ボタン群 */}
        <Button
          variant="ghost"
          size="icon"
          aria-label="音声通話"
          className="text-white hover:bg-white/15"
          disabled={!friend || blocked}
          onClick={() => friend && startCall(friend, false)}
        >
          <Phone className="size-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="ビデオ通話"
          className="text-white hover:bg-white/15"
          disabled={!friend || blocked}
          onClick={() => friend && startCall(friend, true)}
        >
          <Video className="size-5" />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="メニュー" className="text-white hover:bg-white/15">
              <MoreVertical className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem
              onSelect={async () => {
                if (blocked) {
                  if (await unblock(friendId)) toast.success("ブロックを解除しました");
                } else if (await block(friendId)) {
                  toast.success("ブロックしました");
                }
              }}
            >
              <Ban className="mr-2 size-4" />
              {blocked ? "ブロックを解除" : "ブロックする"}
            </DropdownMenuItem>
            {friend && (
              <ReportDialog
                targetId={friend.id}
                targetName={friend.display_name}
                trigger={
                  <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                    <Flag className="mr-2 size-4 text-destructive" />
                    通報する
                  </DropdownMenuItem>
                }
              />
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {/* メッセージ表示エリア */}
      <div className="rine-msgs min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-4">
        {messages.length === 0 && (
          <div className="py-16 text-center">
            <span className="rounded-full bg-black/20 px-4 py-1.5 text-xs text-white backdrop-blur-xs">
              メッセージを送ってトークを始めましょう
            </span>
          </div>
        )}

        {hasOlder && messages.length >= 30 && (
          <div className="flex justify-center pb-2">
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
          const previous = messages[index - 1];
          const dateLabel = new Date(m.created_at).toLocaleDateString("ja-JP", {
            timeZone: "Asia/Tokyo",
            month: "long",
            day: "numeric",
            weekday: "short",
          });
          const showDate =
            !previous ||
            new Date(previous.created_at).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" }) !==
              new Date(m.created_at).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" });

          // LINE風 送信取消システム表示
          if (m.unsent) {
            return (
              <div key={m.id} className="my-2 flex justify-center">
                <span className="rounded-full bg-black/25 px-3.5 py-1 text-[11px] text-white/90 backdrop-blur-xs">
                  {mine ? "メッセージの送信を取り消しました" : "相手がメッセージの送信を取り消しました"}
                </span>
              </div>
            );
          }

          // 不在着信
          if (m.media_type === "missed_call") {
            const isVideoCall = m.content === "video";
            return (
              <div key={m.id} className="flex justify-center py-1">
                <span className="flex items-center gap-1.5 rounded-full bg-black/30 px-3.5 py-1 text-[11px] text-white backdrop-blur-xs">
                  <PhoneMissed className="size-3.5 text-rose-300" />
                  {formatTime(m.created_at)} {isVideoCall ? "ビデオ通話" : "音声通話"}の
                  {mine ? "不在着信（応答なし）" : "不在着信"}
                </span>
              </div>
            );
          }

          const parent = m.reply_to_id ? messages.find((x) => x.id === m.reply_to_id) : null;
          const reactionsList = Object.entries(m.reactions ?? {});

          return (
            <div key={m.id} className="group relative">
              {/* LINE風 中央日付ピル */}
              {showDate && (
                <div className="my-4 flex justify-center">
                  <span className="rounded-full bg-black/25 px-3.5 py-1 text-[11px] font-medium text-white shadow-xs backdrop-blur-xs">
                    {dateLabel}
                  </span>
                </div>
              )}

              {/* メッセージ行 */}
              <div
                id={`msg-${m.id}`}
                className={cn(
                  "relative flex items-end gap-1.5 transition-colors",
                  mine ? "flex-row-reverse" : "flex-row",
                  highlightId === m.id && "rounded-2xl bg-white/20 p-1",
                )}
              >
                {/* 相手アイコン */}
                {!mine && (
                  <Avatar className="mb-0.5 size-9 shrink-0 ring-1 ring-black/5">
                    <AvatarImage src={friend?.avatar_url ?? undefined} />
                    <AvatarFallback className="bg-white/30 text-xs font-bold text-white">
                      {initials(friend?.display_name ?? "?")}
                    </AvatarFallback>
                  </Avatar>
                )}

                {/* 吹き出し本体 */}
                <div className="relative max-w-[72%]">
                  {/* LINE風 引用返信プレビュー */}
                  {parent && !parent.unsent && (
                    <button
                      type="button"
                      onClick={() => jumpTo(parent.id)}
                      className={cn(
                        "mb-1 block w-full truncate rounded-xl px-2.5 py-1.5 text-left text-xs transition-opacity hover:opacity-85",
                        mine
                          ? "border-r-3 border-emerald-600 bg-white/90 text-slate-800"
                          : "border-l-3 border-emerald-500 bg-white/90 text-slate-800",
                      )}
                    >
                      <span className="block truncate text-[10px] font-bold text-emerald-700">
                        {parent.sender_id === user?.id ? "自分" : friend?.display_name ?? "相手"} への返信
                      </span>
                      <span className="block truncate text-[11px] text-slate-600">
                        {parent.image_url ? (parent.media_type === "video" ? "動画" : "写真") : parent.content}
                      </span>
                    </button>
                  )}

                  {/* 吹き出しコンテナ */}
                  <div
                    onClick={() => setActiveReactionMsgId((cur) => (cur === m.id ? null : m.id))}
                    className={cn(
                      "cursor-pointer select-text transition-transform active:scale-[0.99]",
                      m.image_url
                        ? "overflow-hidden rounded-2xl shadow-md"
                        : cn(
                            "rounded-2xl px-3.5 py-2 text-[14.5px] leading-relaxed shadow-xs",
                            // 自分の吹き出し: LINE公式グリーン (#85E248 / #84E466)
                            mine
                              ? "rine-out rounded-tr-xs bg-[#85E248] text-[#111111]"
                              : // 相手の吹き出し: ホワイト
                                "rine-in rounded-tl-xs bg-white text-[#111111] dark:bg-card dark:text-foreground",
                          ),
                    )}
                  >
                    {m.image_url ? (
                      <ChatMedia path={m.image_url} mediaType={m.media_type} />
                    ) : (
                      <p className="whitespace-pre-wrap break-words">{m.content}</p>
                    )}
                  </div>

                  {/* リアクションバッジ（吹き出し右下にちょこんと表示） */}
                  {reactionsList.length > 0 && (
                    <div
                      className={cn(
                        "absolute -bottom-2.5 flex items-center gap-0.5 rounded-full border border-black/10 bg-white px-1.5 py-0.5 text-xs shadow-sm dark:bg-slate-800",
                        mine ? "right-2" : "left-2",
                      )}
                    >
                      {Array.from(new Set(reactionsList.map(([, e]) => e))).map((emoji) => (
                        <span key={emoji}>{emoji}</span>
                      ))}
                      <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        {reactionsList.length}
                      </span>
                    </div>
                  )}

                  {/* LINE風 ポップアップ リアクションバー（ホバー/タップで表示） */}
                  {activeReactionMsgId === m.id && (
                    <div
                      className={cn(
                        "absolute z-30 -top-11 flex items-center gap-1 rounded-full border border-black/10 bg-white/95 px-2 py-1 shadow-lg backdrop-blur-md dark:bg-slate-900/95",
                        mine ? "right-0" : "left-0",
                      )}
                    >
                      {REACTIONS.map((emoji) => {
                        const hasReacted = m.reactions?.[user?.id ?? ""] === emoji;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleReaction(m, emoji);
                            }}
                            className={cn(
                              "rounded-full p-1 text-base transition-transform hover:scale-125",
                              hasReacted && "bg-emerald-100 ring-2 ring-emerald-400 dark:bg-emerald-950",
                            )}
                          >
                            {emoji}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* LINE風 時刻 ＆ 既読 表示（吹き出しの横に縦並び） */}
                <div
                  className={cn(
                    "flex flex-col pb-0.5 text-[10.5px] leading-tight text-white/90 drop-shadow-xs",
                    mine ? "items-end text-right" : "items-start text-left",
                  )}
                >
                  {mine && m.read_at && (
                    <span className="font-semibold text-white/95">既読</span>
                  )}
                  <span className="font-mono text-white/80">{formatTime(m.created_at)}</span>
                </div>

                {/* 操作アイコン（返信・送信取消） */}
                <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                  <button
                    type="button"
                    aria-label="返信"
                    onClick={() => setReplyTo(m)}
                    className="rounded-full p-1 text-white/60 hover:bg-white/20 hover:text-white"
                  >
                    <Reply className="size-3.5" />
                  </button>
                  {mine && (
                    <button
                      type="button"
                      aria-label="送信取消"
                      onClick={() => void handleUnsend(m)}
                      title="送信を取り消す"
                      className="rounded-full p-1 text-white/60 hover:bg-white/20 hover:text-rose-300"
                    >
                      <Undo2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* 送信待ち（オフライン時） */}
        {pending.map((p) => (
          <div key={p.id} className="flex flex-row-reverse items-end gap-1.5 opacity-70">
            <div className="max-w-[72%] rounded-2xl rounded-tr-xs bg-[#85E248]/80 px-3.5 py-2 text-[14.5px] text-[#111111] shadow-xs">
              <p className="whitespace-pre-wrap break-words">{p.content}</p>
            </div>
            <span className="pb-0.5 text-[10px] text-white/70">送信待ち</span>
          </div>
        ))}

        <div ref={bottomRef} />
      </div>

      {/* フッター（入力・送信エリア） */}
      {blocked ? (
        <div className="border-t border-border bg-background px-5 py-4 text-center text-sm text-muted-foreground">
          この相手をブロック中です。メッセージの送受信はできません。
          <button
            type="button"
            className="ml-1 font-semibold text-primary hover:underline"
            onClick={async () => {
              if (await unblock(friendId)) toast.success("ブロックを解除しました");
            }}
          >
            解除する
          </button>
        </div>
      ) : (
        <div className="border-t border-black/10 bg-white/95 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur-md dark:bg-slate-900/95">
          {/* 引用プレビューバー */}
          {replyTo && (
            <div className="flex items-center gap-2 bg-emerald-50/90 px-3 py-1.5 text-xs dark:bg-emerald-950/50">
              <Reply className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              <div className="min-w-0 flex-1">
                <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                  {replyTo.sender_id === user?.id ? "自分" : `${friend?.display_name ?? "相手"} さん`} に返信中
                </span>
                <span className="ml-2 truncate text-slate-600 dark:text-slate-400">
                  {replyTo.image_url ? "画像" : replyTo.content}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 text-slate-500 hover:text-slate-800"
                onClick={() => setReplyTo(null)}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          )}

          {/* 入力フォーム */}
          <form onSubmit={send} className="flex items-center gap-1.5 px-2.5 py-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={pickMedia}
            />

            {/* 画像送信（Litterbox外部保存・クレジット0） */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 rounded-full text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="画像・動画を送る"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus className="size-5" />
            </Button>

            {/* LINE風 クイックスタンプボタン */}
            <Popover open={stampOpen} onOpenChange={setStampOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9 rounded-full text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  aria-label="クイックスタンプ"
                >
                  <Smile className="size-5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent side="top" align="start" className="w-64 p-2.5 shadow-xl">
                <p className="mb-2 text-[11px] font-bold text-muted-foreground">よく使うLINE風スタンプ</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {QUICK_STAMPS.map((stamp) => (
                    <button
                      key={stamp}
                      type="button"
                      onClick={async () => {
                        setStampOpen(false);
                        await sendContent(stamp);
                      }}
                      className="rounded-lg border border-border/60 bg-muted/40 px-2 py-1.5 text-left text-xs font-medium transition-colors hover:bg-emerald-500 hover:text-white"
                    >
                      {stamp}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>

            {/* メッセージ入力欄 */}
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="メッセージを入力"
              className="h-10 rounded-full border-slate-200 bg-slate-100/90 text-sm focus-visible:ring-1 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />

            {/* LINE風 送信ボタン */}
            <Button
              type="submit"
              size="icon"
              disabled={!text.trim()}
              className="size-9 rounded-full bg-emerald-500 text-white shadow-xs hover:bg-emerald-600 disabled:opacity-40"
              aria-label="送信"
            >
              <Send className="size-4" />
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
