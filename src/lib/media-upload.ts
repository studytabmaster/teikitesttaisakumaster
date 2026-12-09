import { uploadToCloudinary } from '@/lib/cloudinary';
import { compressImage } from '@/lib/compress';

/** External-only storage. Never retry through Lovable Cloud Storage. */
export async function uploadMedia(file: File, _userId: string): Promise<string> {
  const video = file.type.startsWith('video/');
  if (!video && !file.type.startsWith('image/')) throw new Error('画像または動画を選んでください');
  const upload = video ? file : await compressImage(file);
  const limit = video ? 10 : 5;
  if (upload.size > limit * 1024 * 1024) throw new Error(`${video ? '動画' : '画像'}は${limit}MBまでです`);
  const external = await uploadToCloudinary(upload);
  if (!external) throw new Error('外部の画像保存先が未設定、または応答していません。運営にお問い合わせください');
  return external;
}

export const uploadAvatar = uploadMedia;
