import { useEffect, useState } from "react";
import { Download, ExternalLink, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { downloadMedia, getMediaUrl, forgetMediaUrl } from "@/lib/mediaUrl";

export function ChatMedia({ path, mediaType }: { path: string; mediaType?: string | null | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const isVideo = mediaType === "video" || /\.(mp4|webm|mov|m4v)(?:[?#]|$)/i.test(path);

  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    setFailed(false);

    void (async () => {
      const signed = await getMediaUrl(path).catch(() => null);
      if (cancelled) return;
      if (signed) setUrl(signed);
      else setFailed(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [path, retry]);

  const save = async () => {
    setSaving(true);
    try {
      const ok = await downloadMedia(path);
      if (!ok) toast.error("ダウンロードできませんでした");
    } catch { toast.error("ダウンロードできませんでした"); }
    finally { setSaving(false); }
  };

  if (failed) {
    return <div className="flex min-h-24 w-56 max-w-full flex-col items-center justify-center gap-2 rounded-lg bg-muted p-3 text-center text-xs text-muted-foreground">
      <p>メディアを読み込めませんでした。保存期限や接続を確認してください。</p>
      <Button variant="outline" size="sm" onClick={() => { forgetMediaUrl(path); setRetry(n => n + 1); }}><RotateCcw className="size-3" />再読み込み</Button>
      {url && <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-primary"><ExternalLink className="size-3" />直接開く</a>}
    </div>;
  }

  if (!url) {
    return <div className="h-40 w-40 animate-pulse rounded-xl bg-foreground/10" />;
  }

  return (
    <div className="group relative">
      {isVideo ? (
        <video
          src={url}
          controls
          playsInline
          preload="metadata"
          onError={() => setFailed(true)}
          className="max-h-72 w-56 max-w-full rounded-lg bg-foreground object-contain"
        />
      ) : (
        <a href={url} target="_blank" rel="noreferrer">
          <img
            src={url}
            alt="送信されたメディア"
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="max-h-64 w-auto max-w-full rounded-xl object-cover"
          />
        </a>
      )}
      <Button variant="outline" size="icon"
        type="button"
        aria-label="ダウンロード"
        disabled={saving}
        onClick={() => void save()}
        className="absolute right-2 top-2 rounded-full bg-background/80 p-2 text-foreground shadow-soft backdrop-blur transition-opacity hover:bg-background disabled:opacity-50"
      >
        <Download className="size-4" />
      </Button>
    </div>
  );
}
