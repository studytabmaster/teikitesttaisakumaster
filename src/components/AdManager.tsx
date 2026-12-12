// src/components/AdManager.tsx
import { AdBanner } from "@/components/AdBanner";

/**
 * AdMax 広告ID一括管理
 * 広告タグを新しく差し替えたい時は、ここのIDを書き換えるだけで完了します。
 */
export const AD_IDS = {
  // PC専用 728x90 (ページ下部)
  PC_LEADERBOARD: "e2b1607a037bebf937089747f8cdc556",
  // PC専用 300x250 (画面下部固定バー)
  PC_FIXED_BOTTOM: "59ebaa170972d0d9d751cb5a7e2d95dd",
  // PC専用 160x600 (左右タワー広告)
  PC_SIDE_TOWER: "3bc6c17323e59276f441b70dfbd9bb9a",
  // スマホ用 320x50 (画面下部固定バー)
  SP_FIXED_BOTTOM: "a4204fd7c61d30fa3797c15aeff9ba54",
  // 共通 300x250 (レクタングル)
  COMMON_RECTANGLE: "863ae8bae277643304339f0ebd16da1d",
} as const;

/**
 * ① ページ最下部の広告枠
 * - PC: 728x90 ビッグバナー ＋ 300x250
 * - スマホ: 300x250 のみ
 */
export function MainBottomAd() {
  return (
    <div className="mt-8 mb-4 flex flex-col items-center gap-3">
      {/* PC表示時のみ 728x90 */}
      <div className="hidden md:flex justify-center w-full overflow-hidden">
        <AdBanner
          id={AD_IDS.PC_LEADERBOARD}
          width={728}
          height={90}
          slotKey="pc-main-bottom-728x90"
        />
      </div>
      {/* 全端末共通 300x250 */}
      <AdBanner
        id={AD_IDS.COMMON_RECTANGLE}
        width={300}
        height={250}
        slotKey="main-bottom-rect"
      />
    </div>
  );
}

/**
 * ② 画面一番下の固定バー広告
 * - PC: 300x250 をすっきり中央配置
 * - スマホ: 画面を邪魔しない 320x50
 */
export function FixedBottomAd() {
  return (
    <div className="fixed bottom-[calc(64px+env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-lg -translate-x-1/2 flex justify-center border-t border-border/40 bg-background/95 backdrop-blur py-1">
      {/* スマホ用 */}
      <div className="flex md:hidden justify-center w-full">
        <AdBanner
          id={AD_IDS.SP_FIXED_BOTTOM}
          width={320}
          height={50}
          slotKey="sp-bottom-fixed"
        />
      </div>
      {/* PC用 */}
      <div className="hidden md:flex justify-center w-full">
        <AdBanner
          id={AD_IDS.PC_FIXED_BOTTOM}
          width={300}
          height={250}
          slotKey="pc-bottom-fixed"
        />
      </div>
    </div>
  );
}

/**
 * ③ PC左右の 160x600 タワー広告
 * ノートPC（幅1280px以上）で自動的に左右の余白に出現します。
 */
export function SideTowerAds() {
  return (
    <div className="hidden min-[1280px]:block pointer-events-none">
      {/* 左タワー */}
      <aside aria-label="左側スポンサーリンク" className="fixed left-4 top-14 z-50 pointer-events-auto">
        <div className="flex flex-col items-center">
          <span className="mb-1 text-[10px] text-muted-foreground">スポンサーリンク</span>
          <AdBanner
            id={AD_IDS.PC_SIDE_TOWER}
            width={160}
            height={600}
            slotKey="pc-side-left"
          />
        </div>
      </aside>

      {/* 右タワー */}
      <aside aria-label="右側スポンサーリンク" className="fixed right-4 top-14 z-50 pointer-events-auto">
        <div className="flex flex-col items-center">
          <span className="mb-1 text-[10px] text-muted-foreground">スポンサーリンク</span>
          <AdBanner
            id={AD_IDS.PC_SIDE_TOWER}
            width={160}
            height={600}
            slotKey="pc-side-right"
          />
        </div>
      </aside>
    </div>
  );
}
