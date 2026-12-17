import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Pin,
  Sparkles,
  Users,
  X,
  Check,
  Flame,
  ChevronDown,
  ChevronUp,
  Search,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { createServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useStaffRole } from "@/components/StaffBadge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { initials } from "@/lib/rine";

export type PinnedGroupInfo = {
  id: string;
  name: string;
  description: string;
  avatar_url: string | null;
  requires_approval: boolean;
  member_count: number;
};

// サーバー関数: 固定オプチャ情報の取得（誰でも取得可能）
export const getPinnedGroupFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<PinnedGroupInfo | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: state } = await supabaseAdmin
      .from("app_state")
      .select("key")
      .like("key", "pinned_open_chat:%")
      .maybeSingle();

    if (!state) return null;
    const groupId = state.key.replace("pinned_open_chat:", "");

    const { data: group } = await supabaseAdmin
      .from("groups")
      .select("id, name, description, avatar_url, requires_approval")
      .eq("id", groupId)
      .maybeSingle();

    if (!group) return null;

    const { count } = await supabaseAdmin
      .from("group_members")
      .select("*", { count: "exact", head: true })
      .eq("group_id", groupId);

    return {
      ...group,
      member_count: count ?? 0,
    };
  },
);

// サーバー関数: 固定オプチャの登録／解除（管理者のみ）
export const setPinnedGroupFn = createServerFn({ method: "POST" })
  .inputValidator((input: { groupId: string | null; userId: string }) => input)
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: role } = await supabaseAdmin.rpc("has_role", {
      _user_id: data.userId,
      _role: "admin",
    });
    if (role !== true) throw new Error("管理者のみ操作できます");

    // 既存の固定レコードを全削除
    const { data: existing } = await supabaseAdmin
      .from("app_state")
      .select("key")
      .like("key", "pinned_open_chat:%");

    if (existing && existing.length > 0) {
      for (const row of existing) {
        await supabaseAdmin.from("app_state").delete().eq("key", row.key);
      }
    }

    // 新規固定
    if (data.groupId) {
      await supabaseAdmin.from("app_state").insert({
        key: `pinned_open_chat:${data.groupId}`,
        last_run_at: new Date().toISOString(),
      });
    }

    return { ok: true };
  });

export function PinnedOpenChat({ myJoinedIds = [] }: { myJoinedIds?: string[] }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const staffRole = useStaffRole(user?.id);
  const isAdmin = staffRole === "admin";

  const [pinned, setPinned] = useState<PinnedGroupInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [showDetail, setShowDetail] = useState(false);

  // 管理者用ダイアログ
  const [selectOpen, setSelectOpen] = useState(false);
  const [allRooms, setAllRooms] = useState<{ id: string; name: string; member_count?: number }[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  const fetchPinned = async () => {
    try {
      const data = await getPinnedGroupFn();
      setPinned(data);
    } catch {
      // 取得失敗時は何もしない
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchPinned();
  }, []);

  // 解除
  const handleUnpin = async () => {
    if (!user) return;
    try {
      await setPinnedGroupFn({ data: { groupId: null, userId: user.id } });
      setPinned(null);
      toast.success("固定を解除しました");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "解除できませんでした");
    }
  };

  // 管理者用: 固定ルーム選択モーダルを開く
  const openSelectModal = async () => {
    setSelectOpen(true);
    const { data } = await supabase
      .from("groups")
      .select("id, name")
      .eq("is_open", true)
      .order("created_at", { ascending: false });
    if (data) setAllRooms(data);
  };

  const handleSelectRoom = async (groupId: string) => {
    if (!user) return;
    try {
      await setPinnedGroupFn({ data: { groupId, userId: user.id } });
      toast.success("オープンチャットを最上部に固定しました！");
      setSelectOpen(false);
      await fetchPinned();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "固定に失敗しました");
    }
  };

  // 参加・トークを開く処理（参加バグの根本修正）
  const handleJoinOrOpen = async () => {
    if (!pinned) return;

    if (!user) {
      toast.error("ログインが必要です");
      return;
    }

    const isJoined = myJoinedIds.includes(pinned.id);

    // すでに参加済みの場合は直接遷移
    if (isJoined) {
      navigate({ to: "/group/$groupId", params: { groupId: pinned.id } });
      return;
    }

    // 未参加の場合
    setJoining(true);
    try {
      if (pinned.requires_approval) {
        // 承認制の場合: 参加申請を送信
        const { error } = await supabase
          .from("group_join_requests")
          .insert({ group_id: pinned.id, user_id: user.id, message: "" });

        if (error) {
          if (error.code === "23505") {
            toast.info("すでに参加申請済みです。管理者の承認をお待ちください");
          } else {
            toast.error("申請に失敗しました: " + error.message);
          }
          return;
        }
        toast.success("参加申請を送信しました！承認をお待ちください");
      } else {
        // だれでも参加OKの場合: RPCで正規に参加させてからトークへ
        const { error } = await supabase.rpc("join_open_group", { _group_id: pinned.id });
        if (error) {
          toast.error(error.message.replace(/^.*?:\s*/, ""));
          return;
        }
        toast.success("オープンチャットに参加しました！");
        navigate({ to: "/group/$groupId", params: { groupId: pinned.id } });
      }
    } catch {
      toast.error("参加処理中にエラーが発生しました");
    } finally {
      setJoining(false);
    }
  };

  if (loading) return null;

  // ハッシュタグの抽出（説明文中の #〇〇）
  const extractedTags = pinned?.description
    ? Array.from(pinned.description.matchAll(/#([^\s#　]+)/g)).map((m) => m[1]).slice(0, 4)
    : [];

  const filteredRooms = allRooms.filter((r) =>
    r.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <>
      {/* 固定オープンチャット枠 */}
      {pinned && (
        <div className="mx-4 mb-3 overflow-hidden rounded-2xl border-2 border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent p-4 shadow-sm transition-all dark:border-amber-400/20">
          {/* ヘッダーバッジ & 管理者ツール */}
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                <Sparkles className="size-3" />
                公式おすすめ・注目
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                <Flame className="size-2.5 text-orange-500" />
                注目オプチャ
              </span>
            </div>

            {isAdmin && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openSelectModal}
                  className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                  title="別のオプチャに変更"
                >
                  <RefreshCw className="size-3" />
                  変更
                </button>
                <button
                  type="button"
                  onClick={handleUnpin}
                  className="flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-destructive"
                  title="管理者メニュー: 固定を解除"
                >
                  <X className="size-3.5" />
                  解除
                </button>
              </div>
            )}
          </div>

          {/* メインカード情報 */}
          <div className="flex items-center gap-3">
            <Avatar className="size-13 shrink-0 border-2 border-amber-500/30 shadow-xs">
              <AvatarImage src={pinned.avatar_url ?? undefined} alt={pinned.name} />
              <AvatarFallback className="bg-amber-500 font-bold text-white text-base">
                {initials(pinned.name)}
              </AvatarFallback>
            </Avatar>

            <div className="min-w-0 flex-1">
              <h3 className="truncate font-bold text-sm sm:text-base text-foreground">
                {pinned.name}
              </h3>
              <p className="line-clamp-1 text-xs text-muted-foreground">
                {pinned.description || "公式注目のオープンチャットです"}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1 font-semibold text-foreground">
                  <Users className="size-3 text-amber-500" />
                  {pinned.member_count}人
                </span>
                <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                  {pinned.requires_approval ? (
                    <span className="rounded bg-muted px-1.5 py-0.2 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                      承認制
                    </span>
                  ) : (
                    <span className="flex items-center gap-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="size-3" />
                      だれでも参加OK
                    </span>
                  )}
                </span>
              </div>
            </div>

            {/* アクションボタン */}
            <Button
              type="button"
              onClick={handleJoinOrOpen}
              disabled={joining}
              size="sm"
              className={`shrink-0 rounded-full px-4 text-xs font-bold shadow-sm transition-all ${
                myJoinedIds.includes(pinned.id)
                  ? "bg-[#85E248] text-black hover:bg-[#78cf3f]"
                  : "bg-amber-500 text-white hover:bg-amber-600"
              }`}
            >
              {joining ? (
                "処理中..."
              ) : myJoinedIds.includes(pinned.id) ? (
                <span className="flex items-center gap-1">
                  トークを開く
                  <ArrowRight className="size-3" />
                </span>
              ) : pinned.requires_approval ? (
                "参加申請"
              ) : (
                "参加する"
              )}
            </Button>
          </div>

          {/* ハッシュタグ表示 */}
          {extractedTags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-amber-500/15 pt-2">
              {extractedTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 border border-amber-500/20"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}

          {/* 詳細トグル */}
          {pinned.description && pinned.description.length > 30 && (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => setShowDetail(!showDetail)}
                className="flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                {showDetail ? (
                  <>
                    説明を閉じる
                    <ChevronUp className="size-3" />
                  </>
                ) : (
                  <>
                    説明の続きを見る
                    <ChevronDown className="size-3" />
                  </>
                )}
              </button>
              {showDetail && (
                <p className="mt-1.5 whitespace-pre-wrap rounded-xl bg-background/60 p-2.5 text-xs text-muted-foreground border border-border/50">
                  {pinned.description}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* 固定オプチャがなく、管理者が見ている時の「＋ 固定」ボタン */}
      {!pinned && isAdmin && (
        <div className="mx-4 mb-3">
          <button
            type="button"
            onClick={openSelectModal}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/40 bg-primary/5 py-2.5 text-xs font-bold text-primary transition-colors hover:bg-primary/10"
          >
            <Pin className="size-3.5" />
            【管理者用】注目のオープンチャットを最上部に固定する
          </button>
        </div>
      )}

      {/* 管理者用: ルーム選択ダイアログ */}
      <Dialog open={selectOpen} onOpenChange={setSelectOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pin className="size-4 text-primary" />
              最上部に固定するオプチャを選択
            </DialogTitle>
          </DialogHeader>

          <div className="relative my-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="オプチャ名で検索..."
              className="rounded-full pl-9 text-xs"
            />
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border rounded-lg border">
            {filteredRooms.length === 0 ? (
              <p className="p-4 text-center text-xs text-muted-foreground">
                オープンチャットが見つかりません
              </p>
            ) : (
              filteredRooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between p-3 hover:bg-muted/50 transition-colors">
                  <span className="truncate text-sm font-semibold pr-2">{r.name}</span>
                  <Button
                    size="sm"
                    className="h-8 shrink-0 gap-1 rounded-full text-xs"
                    onClick={() => handleSelectRoom(r.id)}
                  >
                    <Check className="size-3.5" />
                    固定する
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
