import { useEffect, useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { MessageCircle, Ban } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ReportDialog } from '@/components/ReportDialog';
import { StaffBadge } from '@/components/StaffBadge';
import { useBlocks } from '@/hooks/useBlocks';
import { fetchProfile } from '@/lib/profileCache';
import { initials, type Profile } from '@/lib/rine';

export const Route = createFileRoute('/friend/$friendId')({
  head: () => ({ meta: [
    { title: '友だちプロフィール｜RINE' },
    { name: 'description', content: 'RINEの友だちのプロフィールとトーク。' },
    { property: 'og:title', content: '友だちプロフィール｜RINE' },
    { property: 'og:description', content: '友だちのプロフィールとトーク。' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: FriendProfile,
});
function FriendProfile() {
  const { friendId } = Route.useParams();
  const [friend, setFriend] = useState<Profile | null>(null);
  const { isBlocked, block, unblock } = useBlocks();
  const blocked = isBlocked(friendId);
  useEffect(() => {
    let cancelled = false;
    void fetchProfile(friendId).then((p) => { if (!cancelled) setFriend(p); });
    return () => { cancelled = true; };
  }, [friendId]);
  return <AppShell title="友だちプロフィール">
    <div className="px-6 py-10 text-center">
      <Avatar className="mx-auto size-24"><AvatarImage src={friend?.avatar_url ?? undefined} /><AvatarFallback className="text-2xl">{initials(friend?.display_name ?? '?')}</AvatarFallback></Avatar>
      <h2 className="mt-5 text-xl font-bold">{friend?.display_name ?? '読み込み中…'}<StaffBadge userId={friendId} /></h2>
      <p className="mt-2 text-sm text-muted-foreground">{friend?.status_message}</p>
      <p className="mt-3 font-mono text-xs text-muted-foreground">ID: {friend?.friend_code ?? '…'}</p>
      <div className="mt-8 flex flex-col gap-3">
        <Button asChild><Link to="/chat/$friendId" params={{ friendId }}><MessageCircle className="mr-2 size-4" />トーク</Link></Button>
        <Button variant="outline" onClick={async () => { const ok = blocked ? await unblock(friendId) : await block(friendId); if (ok) toast.success(blocked ? 'ブロックを解除しました' : 'ブロックしました'); }}><Ban className="mr-2 size-4" />{blocked ? 'ブロック解除' : 'ブロック'}</Button>
        <ReportDialog targetId={friendId} targetName={friend?.display_name ?? 'ユーザー'} trigger={<Button variant="ghost">通報する</Button>} />
      </div>
    </div>
  </AppShell>;
}
