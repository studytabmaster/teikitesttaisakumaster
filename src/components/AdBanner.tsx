import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";

export function AdBanner({
  id,
  width = 320,
  height = 50,
  slotKey = "default",
  className = "",
}: {
  id: string;
  width?: number;
  height?: number;
  slotKey?: string;
  className?: string;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // 外部サイトの親iframeに埋め込まれている時はIntersectionObserverの判定不発を防ぐため即座に表示
    const isEmbedded = typeof window !== "undefined" && window.self !== window.top;
    if (isEmbedded) {
      setVisible(true);
      return;
    }

    const element = ref.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "250px" }
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`my-1 flex max-w-full flex-col items-center justify-center ${className}`}
    >
      <span className="mb-0.5 text-[10px] text-muted-foreground">
        スポンサーリンク
      </span>
      <div
        style={{ width, height }}
        className="max-w-full overflow-hidden rounded border border-border/30 bg-muted/10"
      >
        {visible && (
          <iframe
            key={`${id}-${pathname}-${slotKey}`}
            src={`/ad.html?id=${id}&p=${encodeURIComponent(pathname)}&slot=${encodeURIComponent(slotKey)}`}
            width={width}
            height={height}
            title={`スポンサーリンク ${slotKey}`}
            scrolling="no"
            className="block border-0"
            referrerPolicy="unsafe-url"
            allow="fullscreen; autoplay; clipboard-write; encrypted-media"
          />
        )}
      </div>
    </div>
  );
}
