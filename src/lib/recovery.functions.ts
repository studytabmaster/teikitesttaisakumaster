import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomCode(len: number) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}
const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

// 復旧コードを発行（ログイン中の本人のみ。以前のコードは無効になる）
export const createRecoveryCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const raw = randomCode(12);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("recovery_codes").upsert({
      user_id: context.userId, code_hash: await sha256(raw), failed_attempts: 0, locked_until: null, created_at: new Date().toISOString(),
    });
    if (error) throw new Error("発行できませんでした");
    return { code: raw.match(/.{4}/g)!.join("-") };
  });

export const hasRecoveryCode = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.from("recovery_codes").select("created_at").eq("user_id", context.userId).maybeSingle();
    return { createdAt: data?.created_at ?? null };
  });

// 名前＋復旧コードでパスワードを再設定（ログイン不要）
export const resetPasswordWithCode = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ email: z.string().max(200), code: z.string().max(40), password: z.string().min(6).max(200) }).parse(d))
  .handler(async ({ data }) => {
    const fail = { ok: false as const, error: "名前か復旧コードが違います" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const local = data.email.split("@")[0];
    // 内部アドレスから利用者を探す
    const { data: uid } = await supabaseAdmin.rpc("find_user_id_by_email" as never, { _email: data.email } as never);
    if (!uid || !local) return fail;
    const userId = uid as unknown as string;
    const { data: rc } = await supabaseAdmin.from("recovery_codes").select("*").eq("user_id", userId).maybeSingle();
    if (!rc) return { ok: false as const, error: "このアカウントには復旧コードが発行されていません" };
    if (rc.locked_until && new Date(rc.locked_until) > new Date())
      return { ok: false as const, error: "間違いが続いたため15分間ロック中です" };
    if ((await sha256(normCode(data.code))) !== rc.code_hash) {
      const n = rc.failed_attempts + 1;
      await supabaseAdmin.from("recovery_codes").update({
        failed_attempts: n >= 5 ? 0 : n,
        locked_until: n >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null,
      }).eq("user_id", userId);
      return fail;
    }
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password: data.password });
    if (error) return { ok: false as const, error: "再設定できませんでした" };
    await supabaseAdmin.from("recovery_codes").delete().eq("user_id", userId); // 使い捨て
    return { ok: true as const };
  });

// 運営による仮パスワード発行（本人確認は運営が問い合わせで行う）
export const adminIssueTempPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid(), internalPassword: z.string().min(6).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (isAdmin !== true) throw new Error("管理者のみ操作できます");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { password: data.internalPassword });
    if (error) throw new Error("発行できませんでした");
    return { ok: true };
  });
