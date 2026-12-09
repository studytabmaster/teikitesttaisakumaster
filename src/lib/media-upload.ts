import { supabase } from '@/integrations/supabase/client';
import { uploadToCloudinary } from '@/lib/cloudinary';
import { compressImage, withTimeout } from '@/lib/compress';

/** One compressed upload, external first; no original-size retry. */
export async function uploadMedia(file: File, userId: string): Promise<string> {
  const video = file.type.startsWith('video/');
  if (!video && !file.type.startsWith('image/')) throw new Error('画像または動画を選んでください');
  const upload = video ? file : await compressImage(file);
  const limit = video ? 10 : 5;
  if (upload.size > limit * 1024 * 1024) throw new Error(`${video ? '動画' : '画像'}は${limit}MBまでです`);
  const external = await uploadToCloudinary(upload);
  if (external) return external;
  const extension = upload.name.split('.').pop() || (video ? 'mp4' : 'webp');
  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await withTimeout(Promise.resolve(supabase.storage.from('chat-images').upload(path, upload, {
    contentType: upload.type, cacheControl: '31536000', upsert: false,
  })), 15000);
  if (error) throw new Error('画像を保存できませんでした。接続を確認して再度お試しください');
  return path;
}

export async function uploadAvatar(file: File, userId: string): Promise<string> {
  const path = await uploadMedia(file, userId);
  if (path.startsWith('https://')) return path;
  // Avatar images need a durable URL: this bucket is public, unlike chat media.
  const { data, error } = await supabase.storage.from('chat-images').createSignedUrl(path, 31536000);
  if (error || !data) throw new Error('アイコンのURLを作成できませんでした');
  return data.signedUrl;
}
