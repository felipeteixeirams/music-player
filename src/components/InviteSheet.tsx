import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { usePlaylists } from '../context/PlaylistsContext';
import { getSession } from '../utils/authClient';
import { readSupabaseConfig } from '../utils/supabaseConfig';
import { formatName, isProfileComplete, type Profile } from '../utils/profile';
import { fetchProfile, saveProfile } from '../utils/profileRemote';
import { createSharedRemote } from '../utils/sharedPlaylistsRemote';
import {
  collaborativeCount,
  inviteProblem,
  LIMIT_MESSAGE,
  matchesPerson,
  MAX_COLLABORATIVE,
  OFFLINE_MESSAGE,
  partnerLabel
} from '../utils/sharedPlaylists';
import { ConfirmDialog } from './Dialogs';
import { ProfilePicture, ProfileSheet } from './ProfileSheet';

async function account() {
  const config = readSupabaseConfig();
  const session = await getSession().catch(() => null);
  if (!config || !session) throw new Error('Sem sessão');
  return { config, user: { id: session.user.id, token: session.access_token } };
}

type Mine = { status: 'loading' } | { status: 'ready'; profile: Profile | null } | { status: 'error' };

/** The person's own profile, read when the screen needs it (a name and a photo are needed to collaborate). */
function useOwnProfile() {
  const [mine, setMine] = useState<Mine>({ status: 'loading' });
  const read = useCallback(async () => {
    setMine({ status: 'loading' });
    try {
      const { config, user } = await account();
      setMine({ status: 'ready', profile: await fetchProfile(config, user) });
    } catch {
      setMine({ status: 'error' });
    }
  }, []);
  useEffect(() => {
    void read();
  }, [read]);
  const save = async (input: { name: string; photo: string | null }) => {
    const { config, user } = await account();
    setMine({ status: 'ready', profile: await saveProfile(config, user, input) });
  };
  return { mine, save };
}

const Explain: React.FC<{ onEdit: () => void }> = ({ onEdit }) => (
  <div className="space-y-3 py-4 text-center">
    <p className="text-[15px] text-label-secondary">
      Para colaborar você precisa ter nome e foto no perfil: é assim que a outra pessoa sabe quem é você.
    </p>
    <button type="button" onClick={onEdit} className="min-h-[44px] rounded-card bg-accent px-5 text-[15px] font-semibold text-white">
      Editar perfil
    </button>
  </div>
);

/** A bottom sheet in the app's style. */
const Sheet: React.FC<{ label: string; onClose: () => void; children: React.ReactNode }> = ({ label, onClose, children }) => (
  <div className="fixed inset-0 z-[60] bg-black/40 animate-in fade-in" onClick={onClose}>
    <div
      role="dialog"
      aria-label={label}
      className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100%-var(--safe-top)-1rem)] max-w-xl flex-col rounded-t-sheet text-left text-label animate-in slide-in-from-bottom duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="absolute inset-0 -z-10 rounded-t-sheet material-thick" aria-hidden="true" />
      <div className="min-h-0 overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+1rem)] pt-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-semibold">{label}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-full bg-fill-tertiary p-1.5 text-label-secondary">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  </div>
);

/**
 * Before accepting an invite (AC2): goes on at once when the profile is complete, otherwise explains and leads to
 * editing it.
 */
export const ProfileGate: React.FC<{ onComplete: () => void; onClose: () => void }> = ({ onComplete, onClose }) => {
  const { mine, save } = useOwnProfile();
  const [editing, setEditing] = useState(false);
  const complete = mine.status === 'ready' && isProfileComplete(mine.profile);

  useEffect(() => {
    if (complete && !editing) onComplete();
  }, [complete, editing]);

  if (mine.status === 'loading' || (complete && !editing)) return null;
  return (
    <>
      <Sheet label="Completar o perfil" onClose={onClose}>
        {mine.status === 'error' ? (
          <p role="alert" className="py-4 text-center text-[15px] text-label-secondary">
            Não foi possível ler o seu perfil agora. {navigator.onLine ? 'Tente de novo.' : OFFLINE_MESSAGE}
          </p>
        ) : (
          <Explain onEdit={() => setEditing(true)} />
        )}
      </Sheet>
      {editing && <ProfileSheet state={mine} onSave={save} onClose={() => setEditing(false)} />}
    </>
  );
};

interface InviteSheetProps {
  playlist: { id: string; name: string };
  onClose: () => void;
  onOpenPlaylist: (id: string) => void;
}

/** "Convidar para colaborar" (AC1 to AC4): the limit first, then the search and the people with a complete profile. */
export const InviteSheet: React.FC<InviteSheetProps> = ({ playlist, onClose, onOpenPlaylist }) => {
  const { shared, me, refreshShared, invitePerson } = usePlaylists();
  const { mine, save } = useOwnProfile();
  const [editing, setEditing] = useState(false);
  const [read, setRead] = useState<boolean | null>(null);
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<Profile | null>(null);
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);

  const complete = mine.status === 'ready' && isProfileComplete(mine.profile);
  const count = collaborativeCount(shared, me ?? '');
  const full = count >= MAX_COLLABORATIVE;

  useEffect(() => {
    void refreshShared().then(setRead);
  }, [refreshShared]);

  useEffect(() => {
    if (!complete || full) return;
    let active = true;
    void account()
      .then(({ config, user }) => createSharedRemote(config, async () => user).listPeople())
      .then(
        (list) => active && setPeople(list),
        (error) => active && setProblem(inviteProblem(error))
      );
    return () => {
      active = false;
    };
  }, [complete, full]);

  const send = async (person: Profile) => {
    setChosen(null);
    setProblem('');
    setSending(true);
    const refused = await invitePerson(playlist.id, person.userId);
    setSending(false);
    if (refused) setProblem(refused);
    else onClose();
  };

  const found = people?.filter((person) => matchesPerson(person, query)) ?? [];
  const loading = mine.status === 'loading' || read === null;

  return (
    <>
      <Sheet label="Convidar para colaborar" onClose={onClose}>
        {read && <p className="pb-3 text-[13px] text-label-secondary">{`${count} de ${MAX_COLLABORATIVE} playlists colaborativas`}</p>}
        {problem && <p role="alert" className="pb-2 text-[13px] text-rose-500">{problem}</p>}
        {loading || sending ? (
          <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-label-secondary" aria-label={sending ? 'Enviando convite' : 'Carregando'} />
        ) : mine.status === 'error' || !read ? (
          <p role="alert" className="py-4 text-center text-[15px] text-label-secondary">
            {navigator.onLine ? 'Não foi possível carregar agora. Feche e tente de novo.' : OFFLINE_MESSAGE}
          </p>
        ) : !complete ? (
          <Explain onEdit={() => setEditing(true)} />
        ) : full ? (
          <div className="space-y-3">
            <p className="text-[15px] text-label">{LIMIT_MESSAGE}</p>
            <ul aria-label="Playlists colaborativas">
              {shared.filter((list) => list.status !== 'solo').map((list) => (
                <li key={list.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPlaylist(list.id);
                    }}
                    className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left"
                  >
                    <span className="min-w-0 truncate text-[15px]">{list.name}</span>
                    <span className="shrink-0 text-[13px] text-label-secondary">{partnerLabel(list)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <label className="flex h-10 items-center gap-2 rounded-card bg-fill-tertiary px-3">
              <Search className="h-4 w-4 shrink-0 text-label-secondary" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar pessoa"
                aria-label="Buscar pessoa"
                className="min-w-0 flex-1 bg-transparent text-[17px] text-label placeholder:text-label-secondary focus:outline-none"
              />
            </label>
            <ul aria-label="Pessoas" className="divide-y divide-separator">
              {found.map((person) => (
                <li key={person.userId}>
                  <button type="button" onClick={() => setChosen(person)} className="flex min-h-[56px] w-full items-center gap-3 py-2 text-left active:bg-fill-tertiary">
                    <ProfilePicture photo={person.photo} className="h-10 w-10" />
                    <span className="min-w-0 truncate text-[17px]">{formatName(person.name, person.code)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {people && found.length === 0 && <p className="py-4 text-center text-[13px] text-label-secondary">Nenhuma pessoa encontrada.</p>}
            <p className="pt-3 text-[13px] text-label-secondary">Uma pessoa por playlist. Ela precisa aceitar o convite.</p>
          </>
        )}
      </Sheet>
      {chosen && (
        <ConfirmDialog
          title="Enviar convite?"
          message={`Convidar ${chosen.name} para "${playlist.name}"? Essa pessoa precisa aceitar. A playlist continua sua; em caso de recusa, as faixas ficam com você.`}
          confirmLabel="Enviar convite"
          onClose={() => setChosen(null)}
          onConfirm={() => void send(chosen)}
        />
      )}
      {editing && mine.status === 'ready' && <ProfileSheet state={mine} onSave={save} onClose={() => setEditing(false)} />}
    </>
  );
};
