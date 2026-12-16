import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { validatePollDraft } from "@/lib/openChat";

export function GroupPollComposer({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (question: string, options: string[], anonymous: boolean) => Promise<void>;
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [anonymous, setAnonymous] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuestion("");
    setOptions(["", ""]);
    setAnonymous(true);
  }, [open]);

  const submit = async () => {
    const error = validatePollDraft(question, options);
    if (error) {
      toast.error(error);
      return;
    }
    const cleanOptions = options.map((option) => option.trim()).filter(Boolean);
    setBusy(true);
    try {
      await onCreate(question.trim(), cleanOptions, anonymous);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "投票を作成できませんでした");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>アンケートを作成</DialogTitle>
          <DialogDescription>質問と2〜4個の選択肢を入力してください。投票は1人1回です。</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="poll-question">質問</Label>
          <Input id="poll-question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={200} placeholder="例: 次のルームイベントはどれがいい？" />
        </div>
        <div className="space-y-2">
          <Label>選択肢</Label>
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                aria-label={`選択肢${index + 1}`}
                value={option}
                onChange={(event) => setOptions((current) => current.map((value, optionIndex) => optionIndex === index ? event.target.value : value))}
                maxLength={80}
                placeholder={`選択肢 ${index + 1}`}
              />
              {options.length > 2 && (
                <Button type="button" variant="ghost" size="icon" aria-label={`選択肢${index + 1}を削除`} onClick={() => setOptions((current) => current.filter((_, optionIndex) => optionIndex !== index))}>
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          ))}
          {options.length < 4 && (
            <Button type="button" variant="outline" size="sm" onClick={() => setOptions((current) => [...current, ""])}>
              <Plus className="mr-1 size-4" />選択肢を追加
            </Button>
          )}
        </div>
        <div className="flex items-center justify-between rounded-xl bg-muted/60 px-3 py-2.5">
          <div>
            <p className="text-xs font-bold">匿名投票</p>
            <p className="text-[11px] text-muted-foreground">オフにすると選択肢ごとの投票者名を表示します</p>
          </div>
          <Switch checked={anonymous} onCheckedChange={setAnonymous} aria-label="匿名投票" />
        </div>
        <Button type="button" className="w-full" disabled={busy} onClick={() => void submit()}>
          {busy ? "作成中…" : "投票を投稿"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
