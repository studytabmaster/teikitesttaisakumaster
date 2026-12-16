import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Pin, Sparkles, Users, X, Plus, Check } from "lucide-react";
import { createServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useStaffRole } from "@/components/StaffBadge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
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

// サーバー関数: 固定オプチャ情報の取得（誰でも可）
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

    // 既存の固定を全削除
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
  const { user } = useAuth();
  const staffRole = useStaffRole(user?.id);
  const isAdmin = staffRole === "admin";

  const [pinned, setPinned] = useState<PinnedGroupInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectOpen, setSelectOpen] = useState(false);
  const [allRooms, setAllRooms] = useState<{ id: string; name: string }[]>([]);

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

  // ルーム一覧を開いて固定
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

  if (loading) return null;

  // 固定オプチャがある場合
  if (pinned) {
    const isJoined = myJoinedIds.includes(pinned.id);

    return (
      <div className="mx-4 mb-3 overflow-hidden rounded-2xl border-2 border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent p-4 shadow-sm dark:border-amber-400/20">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
            <Sparkles className="size-3" />
            公式おすすめ・注目
          </span>
          {isAdmin && (
            <button
              type="button"
              onClick={handleUnpin}
              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-destructive"
              title="管理者メニュー: 固定を解除"
            >
              <X className="size-3.5" />
              固定解除
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <Avatar className="size-13 border border-amber-500/30">
            <AvatarImage src={pinned.avatar_url ?? undefined} alt={pinned.name} />
            <AvatarFallback className="bg-amber-500 text-white font-bold">
              {initials(pinned.name)}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0 flex-1">
            <h3 className="truncate font-bold text-sm sm:text-base">{pinned.name}</h3>
            <p className="line-clamp-1 text-xs text-muted-foreground">
              {pinned.description || "公式おすすめのオープンチャットです"}
            </p>
            <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
              <Users className="size-3 text-amber-500" />
              <span className="font-semibold text-foreground">{pinned.member_count}人</span>
              {pinned.requires_approval ? "・承認制" : "・だれでも参加OK"}
            </p>
          </div>

          <Link
            to="/group/$groupId"
            params={{ groupId: pinned.id }}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold shadow transition-all ${
              isJoined
                ? "bg-[#85E248] text-black hover:bg-[#78cf3f]"
                : "bg-amber-500 text-white hover:bg-amber-600"
            }`}
          >
            {isJoined ? "トークを開く" : "参加する"}
          </Link>
        </div>
      </div>
    );
  }

  // 固定オプチャがなく、管理者が見ている時だけ「＋ 固定」ボタンを表示
  if (isAdmin) {
    return (
      <>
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

        <Dialog open={selectOpen} onOpenChange={setSelectOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>最上部に固定するオプチャを選択</DialogTitle>
            </DialogHeader>
            <div className="max-h-80 overflow-y-auto divide-y divide-border">
              {allRooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between p-3 hover:bg-muted/50">
                  <span className="truncate text-sm font-semibold">{r.name}</span>
                  <Button
                    size="sm"
                    className="h-8 gap-1 rounded-full text-xs"
                    onClick={() => handleSelectRoom(r.id)}
                  >
                    <Check className="size-3.5" />
                    固定する
                  </Button>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return null;
}
