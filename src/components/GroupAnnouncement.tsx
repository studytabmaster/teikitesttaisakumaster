import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Megaphone, PinOff, X } from "lucide-react";
import type { GroupMessage } from "@/lib/openChat";
import { Button } from "@/components/ui/button";

const DISMISSED_KEY = "rine_group_dismissed_announcements_v1";

function dismissedIds(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DISMISSED_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function GroupAnnouncement({
  message,
  senderName,
  canManage,
  onUnpin,
}: {
  message: GroupMessage;
  senderName: string;
  canManage: boolean;
  onUnpin: () => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setExpanded(false);
    setDismissed(dismissedIds().includes(message.id));
  }, [message.id]);

  if (dismissed) return null;

  const dismiss = () => {
    const ids = [...new Set([...dismissedIds(), message.id])].slice(-30);
    try {
      window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids));
    } catch {
      // The current view can still be dismissed when storage is unavailable.
    }
    setDismissed(true);
  };

  return (
    <section aria-label="ルームアナウンス" className="border-b border-primary/20 bg-card/95 px-3 py-2 text-card-foreground shadow-sm">
      <div className="flex items-start gap-2">
        <Megaphone className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-primary">固定アナウンス</p>
            <p className="truncate text-[10px] text-muted-foreground">{senderName}</p>
          </div>
          <p className={expanded ? "mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed" : "mt-1 truncate text-xs"}>
            {message.image_url ? "[画像・動画]" : message.content}
          </p>
          {message.content.length > 45 && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-semibold text-primary"
            >
              {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
              {expanded ? "折りたたむ" : "全文を読む"}
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          {canManage && (
            <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="アナウンスを解除" onClick={() => void onUnpin()}>
              <PinOff className="size-3.5" />
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="このアナウンスを自分だけ非表示" onClick={dismiss}>
            <X className="size-3.5" />
          </Button>
        </div>
      </div>
    </section>
  );
}
