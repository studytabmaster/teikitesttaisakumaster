import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdBanner } from "@/components/AdBanner";

export function ScrollAd() {
  const pathname = useRouterState({ select: s => s.location.pathname });
  const [scrolled, setScrolled] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    setScrolled(false);
    setClosed(false);
    const onScroll = () => { if (window.scrollY > 300) setScrolled(true); };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);
  if (!scrolled || closed || !["/open", "/youtube"].includes(pathname)) return null;
  return <aside aria-label="スクロール広告" className="fixed inset-x-0 bottom-[calc(128px+env(safe-area-inset-bottom))] z-30 mx-auto w-fit max-w-full border border-border bg-background px-1 md:hidden">
    <Button variant="outline" size="icon" aria-label="広告を閉じる" className="absolute -top-9 right-0 size-8" onClick={() => setClosed(true)}><X className="size-4" /></Button>
    <AdBanner id="46c2cf61f924b26327b0ec109f565e8a" width={320} height={100} slotKey="scroll-overlay" />
  </aside>;
}
