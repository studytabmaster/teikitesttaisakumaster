import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBlocks } from "@/hooks/useBlocks";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const REASONS = [
  "スパム・連投・宣伝",
  "暴言・嫌がらせ・脅迫",
  "不適切な画像・成人向け表現",
  "出会い目的・個人情報の開示",
  "なりすまし・詐欺の疑い",
  "その他",
];

// 通報スパム抑制：端末内クールダウン管理（30秒間）
const COOLDOWN_MS = 30 * 1000;
function isSpammingReports(targetId: string): boolean {
  try {
    const raw = localStorage.getItem(`last_report_${targetId}`);
    if (!raw) return false;
    const past = parseInt(raw, 10);
    return Date.now() - past < COOLDOWN_MS;
  } catch {
    return false;
  }
}

function recordReportTime(targetId: string) {
  try {
    localStorage.setItem(`last_report_${targetId}`, Date.now().toString());
  } catch {
    // noop
  }
}

export type ContextMessage = {
  id?: string;
  senderName: string;
  content: string;
  createdAt: string;
  isTarget?: boolean;
};

export function ReportDialog({
  targetId,
  targetName,
  targetCode,
  context = "direct",
  groupId,
  reportedMessageId,
  reportedContent,
  contextMessages,
  trigger,
}: {
  targetId: string;
  targetName: string;
  targetCode?: string | undefined;
  context?: "direct" | "group" | undefined;
  groupId?: string | undefined;
  reportedMessageId?: string | undefined;
  reportedContent?: string | undefined;
  contextMessages?: ContextMessage[] | undefined;
  trigger: ReactNode;
}) {
  const { user } = useAuth();
  const { block } = useBlocks();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REASONS[0]!);
  const [detail, setDetail] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!user) {
      toast.error("ログインが必要です");
      return;
    }

    if (user.id === targetId) {
      toast.error("自分自身を通報することはできません");
      return;
    }

    // 通報スパム抑制チェック
    if (isSpammingReports(targetId)) {
      toast.error("短時間に連続して通報することはできません。少し時間を置いてください。");
      return;
    }

    setBusy(true);
    try {
      // 既存テーブル構造を壊さず、該当メッセージ・前後文脈・ユーザー詳細をJSON文字列としてdetailに統合保存
      const payloadDetail = JSON.stringify({
        comment: detail.trim(),
        reportedMessage: reportedContent
          ? {
              id: reportedMessageId ?? null,
              content: reportedContent,
            }
          : null,
        context: contextMessages ?? [],
        submittedAt: new Date().toISOString(),
      });

      const { error } = await supabase.from("reports").insert({
        reporter_id: user.id,
        reported_id: targetId,
        reason,
        detail: payloadDetail,
        reported_code: targetCode ?? null,
        context,
        group_id: groupId ?? null,
      });

      if (error) {
        toast.error("通報を送信できませんでした: " + error.message);
        return;
      }

      recordReportTime(targetId);

      if (alsoBlock) {
        await block(targetId).catch(() => null);
      }

      setOpen(false);
      setDetail("");
      toast.success(alsoBlock ? "通報を受け付け、相手をブロックしました" : "通報を受け付けました");
    } catch {
      toast.error("通信エラーが発生しました");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="rounded-3xl max-w-md">
        <DialogHeader>
          <DialogTitle>{targetName} さんを通報</DialogTitle>
          <DialogDescription>
            内容は運営に送信されます。相手に通報したことは通知されません。
          </DialogDescription>
        </DialogHeader>

        {reportedContent && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs">
            <span className="font-semibold text-destructive block mb-1">通報対象のメッセージ：</span>
            <p className="whitespace-pre-wrap break-words text-foreground font-mono bg-background/80 p-2 rounded-lg border">
              {reportedContent}
            </p>
          </div>
        )}

        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-xs font-semibold">通報の理由</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS.map((r) => (
                  <SelectItem key={r} value={r} className="text-xs">
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="report-detail" className="text-xs font-semibold">
              補足の詳細（任意）
            </Label>
            <Textarea
              id="report-detail"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              maxLength={1000}
              placeholder="どのような状況だったか、前後のやり取りなどがあれば入力してください"
              className="text-xs leading-relaxed"
              rows={3}
            />
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
            <Checkbox
              checked={alsoBlock}
              onCheckedChange={(v) => setAlsoBlock(v === true)}
            />
            <span>同時にこの相手をブロックする（個別トーク・申請遮断）</span>
          </label>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy} className="text-xs">
            キャンセル
          </Button>
          <Button variant="destructive" size="sm" onClick={submit} disabled={busy} className="text-xs font-semibold">
            {busy ? "送信中…" : "通報を送信する"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
