import React, { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { useNotifications } from '../context/NotificationsContext';
import { noticeBody, noticeTitle, visibleNotices } from '../utils/notifications';
import { usePlaylists } from '../context/PlaylistsContext';
import type { PendingInvite } from '../utils/sharedPlaylists';
import { ProfileGate } from './InviteSheet';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * The invites waiting for this person (COLAB-3), from `pending_invites()` read now. If they cannot be read there is none,
 * and the notice of the invite stays in the list.
 */
function useMyPendingInvites(): PendingInvite[] {
  const { invites, me, refreshShared } = usePlaylists();
  const [fresh, setFresh] = useState(false);

  useEffect(() => {
    void refreshShared().then(setFresh);
  }, [refreshShared]);

  return fresh ? invites.filter((invite) => invite.guestId === me) : [];
}

/**
 * One card per pending invite: the notice of an invite stays in the box after it is answered, so it never offers
 * "Aceitar" by itself. All names are other people's text, shown as text.
 */
const InviteCards: React.FC<{ mine: PendingInvite[]; onResult: (message: string) => void; result: string }> = ({ mine, onResult, result }) => {
  const { respondInvite } = usePlaylists();
  const [busy, setBusy] = useState(false);
  const [needsProfile, setNeedsProfile] = useState<string | null>(null);

  const answer = async (playlistId: string, accept: boolean) => {
    setBusy(true);
    onResult('');
    const problem = await respondInvite(playlistId, accept);
    setBusy(false);
    onResult(problem ?? (accept ? 'Convite aceito. A playlist está em Playlists.' : 'Convite recusado.'));
  };

  return (
    <div className="px-4 space-y-2">
      {mine.map((invite) => (
        <div key={invite.playlistId} className="rounded-card bg-fill-tertiary px-4 py-3">
          <p className="break-words text-[16px] font-semibold text-label">
            {invite.ownerName} convidou você para "{invite.name}" ({invite.trackCount} {invite.trackCount === 1 ? 'faixa' : 'faixas'}).
          </p>
          <div className="mt-2 flex gap-2">
            {/* Accepting needs a name and a photo (AC2); declining does not */}
            <button type="button" disabled={busy} onClick={() => setNeedsProfile(invite.playlistId)} className="flex-1 min-h-[44px] rounded-card bg-accent text-[15px] font-semibold text-white disabled:opacity-40">
              Aceitar
            </button>
            <button type="button" disabled={busy} onClick={() => void answer(invite.playlistId, false)} className="flex-1 min-h-[44px] rounded-card bg-elevated text-[15px] font-medium text-label disabled:opacity-40">
              Recusar
            </button>
          </div>
        </div>
      ))}
      {result && (
        <p role="status" className="text-center text-[13px] text-label-secondary">
          {result}
        </p>
      )}
      {needsProfile && (
        <ProfileGate
          onComplete={() => {
            const id = needsProfile;
            setNeedsProfile(null);
            void answer(id, true);
          }}
          onClose={() => setNeedsProfile(null)}
        />
      )}
    </div>
  );
};

/**
 * The notice box (INV-NOT-02): what came since the last visit is marked "Novo" while the screen is open, and everything
 * is marked as read as soon as the screen opens. Without the table in the database it says so, and the app goes on.
 */
export const NotificationsScreen: React.FC = () => {
  const [result, setResult] = useState('');
  const { notices, status, markAllRead } = useNotifications();
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [captured, setCaptured] = useState(false);
  const mine = useMyPendingInvites();

  useEffect(() => {
    if (status !== 'ready' || captured) return;
    setCaptured(true);
    setFresh(new Set(notices.filter((notice) => notice.readAt === null).map((notice) => notice.id)));
    void markAllRead();
  }, [status, notices, captured, markAllRead]);

  if (status === 'loading') {
    return <p className="px-4 py-10 text-center text-[15px] text-label-secondary">Carregando avisos…</p>;
  }

  if (status === 'unavailable') {
    return (
      <div className="px-4 py-10 text-center space-y-2">
        <p className="text-[17px] font-semibold text-label">Avisos indisponíveis</p>
        <p className="text-[14px] text-label-secondary">Não foi possível ler seus avisos agora. Tente de novo em instantes.</p>
      </div>
    );
  }

  const invites = <InviteCards mine={mine} result={result} onResult={setResult} />;
  const listed = visibleNotices(
    notices,
    mine.map((invite) => invite.playlistId)
  );

  if (notices.length === 0) {
    return (
      <div className="px-4 py-10 text-center space-y-2">
        {invites}
        <Bell className="mx-auto h-8 w-8 text-label-tertiary" aria-hidden="true" />
        <p className="text-[15px] text-label-secondary">Nenhum aviso por enquanto.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-2">
    {invites}
    {listed.length > 0 && (
    <ul className="px-4 pb-2 space-y-2" aria-label="Avisos">
      {listed.map((notice) => (
        <li key={notice.id} className="rounded-card bg-fill-tertiary px-4 py-3">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-semibold text-label">{noticeTitle(notice)}</p>
              {noticeBody(notice) && <p className="mt-0.5 text-[14px] text-label-secondary">{noticeBody(notice)}</p>}
              <p className="mt-1 text-[12px] text-label-tertiary">{dateFormat.format(new Date(notice.createdAt))}</p>
            </div>
            {fresh.has(notice.id) && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">Novo</span>}
          </div>
        </li>
      ))}
    </ul>
    )}
    </div>
  );
};
