import { compressImage } from "@/lib/compress";

const LITTERBOX_API_URL = "https://litterbox.catbox.moe/resources/internals/api.php";

/**
 * Litterbox（catbox.moe）へ直接アップロード
 * - 完全無料・APIキー/登録不要
 * - ブラウザ直接アップロード（CORS対応）
 * - Lovable Cloudのクレジット消費ゼロ
 * - 保存期間: 72時間（3日間）
 */
async function uploadToLitterbox(file: File | Blob, time: "1h" | "12h" | "24h" | "72h" = "72h"): Promise<string> {
  const formData = new FormData();
  formData.append("reqtype", "fileupload");
  formData.append("time", time);
  formData.append("fileToUpload", file);

  const res = await fetch(LITTERBOX_API_URL, {
    method: "POST",
    body: formData,
    signal: AbortSignal.timeout(15000), // 15秒でタイムアウト
  });

  if (!res.ok) {
    throw new Error(`画像サーバーでエラーが発生しました (HTTP ${res.status})`);
  }

  const url = (await res.text()).trim();
  if (!url.startsWith("http")) {
    throw new Error("アップロードに失敗しました。もう一度お試しください");
  }

  return url;
}

/** 外部ストレージ専用アップローダー（Lovable Storageへのフォールバックは行いません） */
export async function uploadMedia(file: File, _userId?: string): Promise<string> {
  const isVideo = file.type.startsWith("video/");
  if (!isVideo && !file.type.startsWith("image/")) {
    throw new Error("画像または動画を選んでください");
  }

  // 画像はWebPに自動圧縮してサイズと通信量を大幅節約
  const upload = isVideo ? file : await compressImage(file);
  const limit = isVideo ? 20 : 10;
  if (upload.size > limit * 1024 * 1024) {
    throw new Error(`${isVideo ? "動画" : "画像"}は${limit}MBまでです`);
  }

  return await uploadToLitterbox(upload, "72h");
}

export const uploadAvatar = uploadMedia;
