import { useState } from "react";
import { BarChart3, Check, LockKeyhole, Users } from "lucide-react";
import { toast } from "sonner";
import type { GroupMessage, PollResult } from "@/lib/openChat";
import { getPollOptions, getPollPercent } from "@/lib/openChat";
import { cn } from "@/lib/utils";

export function GroupPoll({
  message,
  results,
  onVote,
}: {
  message: GroupMessage;
  results: PollResult[];
  onVote: (messageId: string, optionIndex: number) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const options = getPollOptions(message);
  const totalVotes = results.reduce((sum, result) => sum + result.vote_count, 0);
  const votedRow = results.find((result) => result.my_option >= 0);
  const myOption = votedRow?.my_option ?? -1;

  const vote = async (optionIndex: number) => {
    if (busy || myOption >= 0) return;
    setBusy(true);
    try {
      await onVote(message.id, optionIndex);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "投票できませんでした");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-64 max-w-full space-y-2.5 text-left">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold opacity-70">
        <span className="flex items-center gap-1">
          <BarChart3 className="size-3.5" />
          アンケート
        </span>
        <span className="flex items-center gap-1">
          {message.poll_anonymous ? <LockKeyhole className="size-3" /> : <Users className="size-3" />}
          {message.poll_anonymous ? "匿名" : "記名"}・{totalVotes}票
        </span>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm font-bold leading-relaxed">{message.content}</p>
      <div className="space-y-1.5">
        {options.map((option, index) => {
          const result = results.find((row) => row.option_index === index);
          const count = result?.vote_count ?? 0;
          const percent = getPollPercent(count, totalVotes);
          const selected = myOption === index;
          return (
            <div key={`${message.id}-${index}`} className="space-y-0.5">
              <button
                type="button"
                aria-label={`「${option}」に投票`}
                disabled={busy || myOption >= 0}
                onClick={() => void vote(index)}
                className={cn(
                  "relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-lg border border-black/10 bg-black/5 px-2.5 py-2 text-left text-xs transition-colors",
                  myOption < 0 && "hover:bg-black/10",
                  selected && "border-primary bg-primary/10 font-bold",
                  busy && "opacity-60",
                )}
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-primary/15 transition-all"
                  style={{ width: `${percent}%` }}
                />
                <span className="relative flex min-w-0 items-center gap-1.5">
                  {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                  <span className="break-words">{option}</span>
                </span>
                <span className="relative shrink-0 text-[10px] opacity-70">{count}票・{percent}%</span>
              </button>
              {!message.poll_anonymous && (result?.voter_names.length ?? 0) > 0 && (
                <p className="px-1 text-[10px] leading-relaxed opacity-65">
                  {result?.voter_names.join("、")}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[10px] opacity-60">
        {myOption >= 0 ? "投票済みです" : "1人1票・タップして投票"}
      </p>
    </div>
  );
}
