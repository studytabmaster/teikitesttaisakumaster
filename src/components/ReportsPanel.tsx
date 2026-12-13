import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  adminListReports,
  adminUpdateReport,
  adminSetMute,
  adminSetBan,
  adminDeleteUserMessages,
  adminDeleteMessage,
  type AdminReport,
} from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldAlert,
  Trash2,
} from "lucide-react";

const STATUS: Record<string, string> = { open: "未対応", reviewing: "確認中", resolved: "対応済み" };
const FILTERS = [
  ["open", "未対応"],
  ["reviewing", "確認中"],
  ["resolved", "対応済み"],
  ["all", "すべて"],
] as const;

type ParsedReportDetail = {
  comment: string;
  reportedMessage: {
    id: string | null;
    content: string;
  } | null;
  context: Array<{
    id?: string;
    senderName: string;
    content: string;
    createdAt: string;
    isTarget?: boolean;
  }>;
  submittedAt?: string;
};

function parseReportDetail(detail: string): ParsedReportDetail {
  if (!detail) {
    return { comment: "", reportedMessage: null, context: [] };
  }
  try {
    if (detail.trim().startsWith("{")) {
      const parsed = JSON.parse(detail);
      return {
        comment: parsed.comment || "",
        reportedMessage: parsed.reportedMessage || null,
        context: Array.isArray(parsed.context) ? parsed.context : [],
        submittedAt: parsed.submittedAt,
      };
    }
  } catch {
    // 既存のプレーンテキスト形式の場合
  }
  return { comment: detail, reportedMessage: null, context: [] };
}

function msg(e: unknown) {
  return e instanceof Error && e.message ? e.message : "うまくいきませんでした";
}

export function ReportsPanel({ onChanged }: { onChanged?: () => void }) {
  const list = useServerFn(adminListReports);
  const update = useServerFn(adminUpdateReport);
  const mute = useServerFn(adminSetMute);
  const ban = useServerFn(adminSetBan);
  const wipe = useServerFn(adminDeleteUserMessages);
  const deleteSingleMsg = useServerFn(adminDeleteMessage);

  const [filter, setFilter] = useState<string>("open");
  const [items, setItems] = useState<AdminReport[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  // 処分モーダル用state
  const [actionUserId, setActionUserId] = useState<string | null>(null);
  const [customDays, setCustomDays] = useState<string>("14");
  const [banReason, setBanReason] = useState<string>("");

  // 文脈アコーディオン開閉state
  const [expandedContexts, setExpandedContexts] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      setItems(await list({ data: { status: filter } }));
      setSelected(new Set());
    } catch (e) {
      toast.error(msg(e));
    }
  }, [list, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const setStatus = (ids: string[], status: "open" | "reviewing" | "resolved") =>
    run(() => update({ data: { ids, status } }), `${STATUS[status]}にしました`);

  const closeAllFor = (userId: string) =>
    items.filter((r) => r.reported_id === userId && r.status !== "resolved").map((r) => r.id);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const toggleContext = (id: string) => {
    setExpandedContexts((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };

  // 単体メッセージ削除
  const handleDeleteTargetMessage = async (msgId: string, contextKind: string) => {
    if (!confirm("通報されたこのメッセージを削除しますか？")) return;
    await run(async () => {
      await deleteSingleMsg({
        data: {
          id: msgId,
          kind: contextKind === "group" ? "group" : "direct",
        },
      });
    }, "該当メッセージを削除しました");
  };

  return (
    <div className="space-y-3">
      {/* フィルターバー */}
      <div className="flex flex-wrap gap-1.5 items-center">
        {FILTERS.map(([v, l]) => (
          <Button
            key={v}
            size="sm"
            variant={filter === v ? "default" : "outline"}
            className="h-7 text-xs"
            onClick={() => setFilter(v)}
          >
            {l}
          </Button>
        ))}
        <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={() => void load()}>
          再読み込み
        </Button>
      </div>

      {/* 一括操作バー */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-muted/60 p-2 text-xs">
          <span className="font-semibold text-primary">{selected.size}件を選択中</span>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={busy}
            onClick={() => void setStatus([...selected], "reviewing")}
          >
            確認中にする
          </Button>
          <Button
            size="sm"
            className="h-7 text-xs"
            disabled={busy}
            onClick={() => void setStatus([...selected], "resolved")}
          >
            まとめて対応済みにする
          </Button>
        </div>
      )}

      {items.length === 0 && (
        <div className="py-12 text-center text-xs text-muted-foreground border rounded-2xl bg-card/50">
          この条件の通報はありません
        </div>
      )}

      {items.map((r) => {
        const parsed = parseReportDetail(r.detail);
        const hasContext = parsed.context.length > 0;
        const isContextOpen = expandedContexts.has(r.id);
        const isActionOpen = actionUserId === r.id;

        return (
          <div key={r.id} className="space-y-3 rounded-2xl border bg-card p-3.5 text-xs shadow-xs">
            {/* ヘッダー情報 */}
            <div className="flex flex-wrap items-center gap-1.5 border-b pb-2">
              <Checkbox
                checked={selected.has(r.id)}
                onCheckedChange={() => toggle(r.id)}
                aria-label="選択"
              />
              <Badge variant={r.status === "open" ? "destructive" : "secondary"}>
                {STATUS[r.status] ?? r.status}
              </Badge>
              <Badge variant="outline">
                {r.context === "group" ? "オープンチャット" : "個別トーク"}
              </Badge>
              {r.reported_report_count > 1 && (
                <Badge variant="destructive" className="font-bold">
                  通報累積 {r.reported_report_count}件
                </Badge>
              )}
              <span className="ml-auto text-[10px] text-muted-foreground">
                {new Date(r.created_at).toLocaleString("ja-JP")}
              </span>
            </div>

            {/* 対象者・通報者情報 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <p>
                <strong className="text-destructive font-semibold">通報対象:</strong>{" "}
                <span className="font-bold text-foreground">{r.reported_name}</span>
                {r.reported_friend_code && (
                  <span className="text-muted-foreground ml-1">（ID: {r.reported_friend_code}）</span>
                )}
              </p>
              <p className="text-muted-foreground">
                <strong>通報者:</strong> {r.reporter_name}
              </p>
            </div>

            <p className="text-xs">
              <strong>理由:</strong>{" "}
              <span className="font-medium text-foreground bg-muted/60 px-2 py-0.5 rounded-md">
                {r.reason}
              </span>
            </p>

            {/* ① 通報された発言（ハイライト枠） */}
            {parsed.reportedMessage && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-destructive text-[11px] flex items-center gap-1">
                    <AlertTriangle className="size-3.5" /> 通報された発言本文
                  </span>
                  {parsed.reportedMessage.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[11px] text-destructive hover:bg-destructive/10 px-2 gap-1"
                      onClick={() =>
                        handleDeleteTargetMessage(parsed.reportedMessage!.id!, r.context)
                      }
                      disabled={busy}
                    >
                      <Trash2 className="size-3" /> この発言のみ管理削除
                    </Button>
                  )}
                </div>
                <div className="rounded-lg bg-background/90 p-2.5 font-mono text-xs border border-border whitespace-pre-wrap break-words leading-relaxed text-foreground font-medium">
                  {parsed.reportedMessage.content}
                </div>
              </div>
            )}

            {/* ② 通報者のコメント・詳細 */}
            {parsed.comment && (
              <div className="rounded-xl bg-muted/50 p-2.5 text-xs text-muted-foreground whitespace-pre-wrap break-words">
                <span className="font-semibold text-foreground block mb-0.5">通報者コメント：</span>
                {parsed.comment}
              </div>
            )}

            {/* ③ 前後の会話文脈（展開アコーディオン） */}
            {hasContext && (
              <div className="border rounded-xl p-2 bg-muted/30">
                <button
                  type="button"
                  onClick={() => toggleContext(r.id)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-primary py-1 px-1"
                >
                  <span className="flex items-center gap-1.5">
                    <Clock className="size-3.5" /> 前後の会話ログ（{parsed.context.length}件）を確認
                  </span>
                  {isContextOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                </button>

                {isContextOpen && (
                  <div className="mt-2 space-y-2 border-t pt-2 max-h-60 overflow-y-auto pr-1">
                    {parsed.context.map((cm, idx) => (
                      <div
                        key={cm.id ?? idx}
                        className={`rounded-lg p-2 text-xs border ${
                          cm.isTarget
                            ? "bg-destructive/10 border-destructive/40 font-semibold"
                            : "bg-background border-border"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] text-muted-foreground mb-1">
                          <span className={cm.isTarget ? "text-destructive font-bold" : "font-medium"}>
                            {cm.senderName} {cm.isTarget && "（通報対象）"}
                          </span>
                          <span>{new Date(cm.createdAt).toLocaleTimeString("ja-JP")}</span>
                        </div>
                        <p className="whitespace-pre-wrap break-words">{cm.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 対応ボタングループ */}
            <div className="flex flex-wrap gap-1.5 pt-1 items-center">
              {r.status !== "reviewing" && r.status !== "resolved" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  disabled={busy}
                  onClick={() => void setStatus([r.id], "reviewing")}
                >
                  確認中にする
                </Button>
              )}
              {r.status !== "resolved" ? (
                <Button
                  size="sm"
                  className="h-7 text-[11px]"
                  disabled={busy}
                  onClick={() => void setStatus([r.id], "resolved")}
                >
                  対応済みにする
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-[11px]"
                  disabled={busy}
                  onClick={() => void setStatus([r.id], "open")}
                >
                  未対応に戻す
                </Button>
              )}

              <Button
                size="sm"
                variant={isActionOpen ? "default" : "secondary"}
                className="h-7 text-[11px] gap-1 ml-auto"
                onClick={() => {
                  setActionUserId(isActionOpen ? null : r.id);
                  setBanReason(r.reason);
                }}
              >
                <ShieldAlert className="size-3.5" />
                {isActionOpen ? "処分パネルを閉じる" : "相手を処分（BAN/ミュート）…"}
              </Button>
            </div>

            {/* ④ 処分（カスタム期間BAN & ミュート）パネル */}
            {isActionOpen && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 space-y-3 mt-2">
                <div className="flex items-center justify-between border-b border-destructive/20 pb-2">
                  <span className="font-bold text-destructive text-xs flex items-center gap-1.5">
                    <ShieldAlert className="size-4" /> {r.reported_name} さんへの処分設定
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    処分完了と同時にこの人への未対応通報は自動解決されます
                  </span>
                </div>

                {/* ミュートのプリセット */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-muted-foreground block">
                    一時ミュート（発言禁止）：
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      [60, "1時間ミュート"],
                      [60 * 24, "24時間ミュート"],
                    ].map(([m, l]) => (
                      <Button
                        key={m}
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await mute({
                              data: {
                                userId: r.reported_id,
                                minutes: m as number,
                                reason: `通報: ${banReason || r.reason}`,
                              },
                            });
                            await update({
                              data: { ids: closeAllFor(r.reported_id), status: "resolved" },
                            });
                          }, `${l}にして対応済みにしました`)
                        }
                      >
                        {l}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* BANのプリセット & カスタム期間 */}
                <div className="space-y-2 pt-1 border-t border-destructive/20">
                  <span className="text-[11px] font-semibold text-destructive block">
                    利用停止（BAN・アクセス遮断）：
                  </span>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { hours: 1, label: "1時間BAN" },
                      { days: 1, label: "24時間BAN" },
                      { days: 3, label: "3日間BAN" },
                      { days: 7, label: "7日間BAN" },
                      { days: 30, label: "30日間BAN" },
                      { days: 0, label: "無期限永久BAN" },
                    ].map((b, idx) => (
                      <Button
                        key={idx}
                        size="sm"
                        variant={b.days === 0 ? "destructive" : "outline"}
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() => {
                          if (!confirm(`${r.reported_name} さんを【${b.label}】にしますか？`)) return;
                          void run(async () => {
                            await ban({
                              data: {
                                userId: r.reported_id,
                                banned: true,
                                reason: banReason || r.reason,
                                days: b.days,
                                hours: b.hours,
                              },
                            });
                            await update({
                              data: { ids: closeAllFor(r.reported_id), status: "resolved" },
                            });
                          }, `${b.label}にして対応済みにしました`);
                        }}
                      >
                        {b.label}
                      </Button>
                    ))}
                  </div>

                  {/* カスタム日数BAN入力 */}
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs text-muted-foreground whitespace-nowrap">カスタム期間：</span>
                    <Input
                      type="number"
                      min={1}
                      max={365}
                      value={customDays}
                      onChange={(e) => setCustomDays(e.target.value)}
                      className="h-7 w-20 text-xs text-center"
                      placeholder="日数"
                    />
                    <span className="text-xs text-muted-foreground">日間</span>
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-7 text-[11px] font-semibold"
                      disabled={busy || !customDays || parseInt(customDays, 10) <= 0}
                      onClick={() => {
                        const d = parseInt(customDays, 10);
                        if (!confirm(`${r.reported_name} さんを【${d}日間BAN】にしますか？`)) return;
                        void run(async () => {
                          await ban({
                            data: {
                              userId: r.reported_id,
                              banned: true,
                              reason: banReason || r.reason,
                              days: d,
                            },
                          });
                          await update({
                            data: { ids: closeAllFor(r.reported_id), status: "resolved" },
                          });
                        }, `${d}日間BANにして対応済みにしました`);
                      }}
                    >
                      {customDays || 0}日間BANを実行
                    </Button>
                  </div>
                </div>

                {/* 荒らし投稿全削除 */}
                <div className="pt-2 border-t border-destructive/20 flex justify-end">
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-7 text-[11px] gap-1"
                    disabled={busy}
                    onClick={() => {
                      if (!confirm(`${r.reported_name} さんの過去のすべての投稿（DM・オプチャ）を削除しますか？\n元に戻せません。`))
                        return;
                      void run(
                        () => wipe({ data: { userId: r.reported_id } }),
                        "過去の全投稿を削除しました",
                      );
                    }}
                  >
                    <Trash2 className="size-3.5" /> この人の全投稿を一括削除
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
