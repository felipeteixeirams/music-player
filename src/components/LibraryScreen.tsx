import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BarChart3, ChevronDown, ChevronRight, ChevronUp, Clock, Disc3, Download, ListMusic, Mic2, MoreHorizontal, Music2, Play, Plus, Podcast, Shuffle, Sparkles, Trash2, Users } from 'lucide-react';
import type { Track } from '../types/music';
import { groupByAlbum, groupByArtist, tracksOf, type LibraryGroup, type LibraryView } from '../utils/library';
import { TrackList } from './TrackList';
import { usePlaylists } from '../context/PlaylistsContext';
import { useAudio } from '../context/AudioContext';
import { ConfirmDialog, NameDialog } from './Dialogs';
import { RemoteImage } from './RemoteImage';
import { usePodcastFollows } from '../hooks/usePodcastFollows';
import { ShowRow } from './PodcastsHome';
import type { PodcastShowSummary } from '../types/music';
import { StatsView } from './StatsView';
import { NotificationsScreen } from './NotificationsScreen';
import { InviteSheet } from './InviteSheet';
import { adderGroups, linkConfirmation, partnerLabel, type LinkAction, type SharedPlaylist } from '../utils/sharedPlaylists';
import { useNotifications } from '../context/NotificationsContext';
import { PlaylistSuggestions } from './PlaylistSuggestions';
import { ProfilePicture } from './ProfileSheet';
import { getSession } from '../utils/authClient';
import { readSupabaseConfig } from '../utils/supabaseConfig';
import { fetchProfile } from '../utils/profileRemote';

interface LibraryScreenProps {
  view: LibraryView | null;
  onNavigate: (view: LibraryView) => void;
  liked: Track[];
  /** What the user played lately, newest first. */
  recent: Track[];
  onClearHistory: () => void;
  onPlay: (track: Track, queue: Track[]) => void;
  /** A followed show was tapped: its page opens. */
  onOpenShow: (show: PodcastShowSummary) => void;
}

const EMPTY_MESSAGES: Record<string, string> = {
  songs: 'Nenhuma música favoritada ainda. Toque no ícone de coração em qualquer faixa para salvar!',
  artist: 'Nenhuma faixa deste artista nos favoritos.',
  album: 'Nenhuma faixa deste álbum nos favoritos.'
};

const Row: React.FC<{ icon?: React.ReactNode; cover?: string; placeholder?: React.ReactNode; round?: boolean; title: string; detail?: string; count: number; onClick: () => void }> = ({
  icon,
  cover,
  placeholder,
  round,
  title,
  detail,
  count,
  onClick
}) => (
  <button
    onClick={onClick}
    className="relative w-full min-h-[52px] flex items-center gap-3 py-1.5 text-left active:bg-fill-tertiary transition-colors after:absolute after:bottom-0 after:left-[3.75rem] after:right-0 after:h-[0.5px] after:bg-separator"
  >
    {icon ? (
      <span className="w-12 flex justify-center text-accent shrink-0">{icon}</span>
    ) : (
      <span className={`w-12 h-12 shrink-0 overflow-hidden bg-elevated-2 ${round ? 'rounded-full' : 'rounded-cover'}`}>
        {cover ? (
          <RemoteImage src={cover} alt="" referrerPolicy="no-referrer" loading="lazy" className="w-full h-full object-cover" />
        ) : (
          placeholder && <span className="w-full h-full flex items-center justify-center text-label-secondary">{placeholder}</span>
        )}
      </span>
    )}
    <span className="min-w-0 flex-1">
      <span className="block text-[17px] text-label truncate">{title}</span>
      {detail && <span className="block text-[13px] text-label-secondary truncate">{detail}</span>}
    </span>
    <span className="text-[15px] text-label-secondary tabular-nums">{count}</span>
    <ChevronRight className="w-5 h-5 text-label-tertiary shrink-0" aria-hidden="true" />
  </button>
);

/** The playlist's tracks with arrows to move each one up or down. */
const ReorderList: React.FC<{ tracks: Track[]; onMove: (from: number, to: number) => void }> = ({ tracks, onMove }) => (
  <div className="px-4 py-2 space-y-2">
    <p className="text-xs text-label-secondary">Toque nas setas para mover a faixa para cima ou para baixo:</p>
    <ul className="space-y-1.5" aria-label="Reordenar faixas da playlist">
      {tracks.map((track, idx) => (
        <li key={track.id} className="flex items-center justify-between gap-3 p-2 rounded-card bg-elevated">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs text-label-secondary font-mono w-5 text-center">{idx + 1}</span>
            <RemoteImage src={track.coverUrl} alt="" className="w-10 h-10 rounded object-cover" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-label truncate">{track.title}</p>
              <p className="text-xs text-label-secondary truncate">{track.artist}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => idx > 0 && onMove(idx, idx - 1)}
              disabled={idx === 0}
              aria-label={`Mover ${track.title} para cima`}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-fill-tertiary text-label disabled:opacity-30 active:scale-90"
            >
              <ChevronUp className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => idx < tracks.length - 1 && onMove(idx, idx + 1)}
              disabled={idx === tracks.length - 1}
              aria-label={`Mover ${track.title} para baixo`}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-fill-tertiary text-label disabled:opacity-30 active:scale-90"
            >
              <ChevronDown className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </li>
      ))}
    </ul>
  </div>
);

interface PlaylistOption {
  label: string;
  onClick: () => void;
  /** Takes something away (delete, remove, leave): shown in red. */
  danger?: boolean;
}

/** The "⋯" of a playlist: everything this person can do with it, in a bottom sheet (LAYOUT-3). */
const OptionsSheet: React.FC<{ options: PlaylistOption[]; onClose: () => void }> = ({ options, onClose }) => (
  <div className="fixed inset-0 z-[60] bg-black/40 animate-in fade-in" onClick={onClose}>
    <div
      role="dialog"
      aria-label="Opções da playlist"
      className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100%-var(--safe-top)-1rem)] max-w-xl flex-col rounded-t-sheet px-4 pt-3 pb-[calc(var(--safe-bottom)+1rem)] animate-in slide-in-from-bottom duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="absolute inset-0 -z-10 rounded-t-sheet material-thick" aria-hidden="true" />
      <div className="min-h-0 overflow-y-auto">
        {options.map((option) => (
          <button
            key={option.label}
            type="button"
            onClick={() => {
              onClose();
              option.onClick();
            }}
            className={`block min-h-[52px] w-full break-words text-left text-[17px] active:bg-fill-tertiary ${option.danger ? 'text-rose-500' : 'text-label'}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <button type="button" onClick={onClose} className="mt-2 min-h-[44px] w-full shrink-0 rounded-card bg-fill-tertiary text-[15px] font-medium text-label">
        Cancelar
      </button>
    </div>
  </div>
);

/** The signed-in person's own photo; null (the icon) without one, without a session or when it cannot be read. */
function useOwnPhoto(): string | null {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      const config = readSupabaseConfig();
      const session = await getSession();
      if (!config || !session) return;
      const profile = await fetchProfile(config, { id: session.user.id, token: session.access_token });
      if (active) setPhoto(profile?.photo ?? null);
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return photo;
}

/**
 * The top of a playlist, personal or shared (LAYOUT-3): the person's photo and ➕ to collaborate, then "⋯" on the left
 * and shuffle and play on the right. "Concluir" shows while the tracks are being reordered.
 */
const PlaylistHeader: React.FC<{
  tracks: Track[];
  onPlay: LibraryScreenProps['onPlay'];
  /** Present only when this person can collaborate on this playlist. */
  onInvite?: () => void;
  options: PlaylistOption[];
  busy?: boolean;
  reordering: boolean;
  onDone: () => void;
  /** Who the playlist is shared with. */
  children?: React.ReactNode;
}> = ({ tracks, onPlay, onInvite, options, busy, reordering, onDone, children }) => {
  const { isShuffle, toggleShuffle } = useAudio();
  const [open, setOpen] = useState(false);
  const photo = useOwnPhoto();
  const empty = tracks.length === 0;
  const round = 'w-11 h-11 rounded-full flex items-center justify-center disabled:opacity-40 active:scale-90 transition-transform';
  return (
    <div className="px-4 pt-1 pb-2 space-y-2">
      <div className="flex items-center gap-2">
        <ProfilePicture photo={photo} className="h-9 w-9" />
        {onInvite && (
          <button type="button" onClick={onInvite} aria-label="Colaborar" className={`${round} bg-fill-tertiary text-label`}>
            <Plus className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {children}
      <div role="group" aria-label="Ações da playlist" className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setOpen(true)} disabled={busy} aria-label="Opções da playlist" className={`${round} -ml-2.5 text-label`}>
          <MoreHorizontal className="w-6 h-6" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (!isShuffle) toggleShuffle();
              onPlay(tracks[Math.floor(Math.random() * tracks.length)], tracks);
            }}
            disabled={empty}
            aria-label="Aleatório"
            className={`${round} text-accent`}
          >
            <Shuffle className="w-6 h-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => tracks[0] && onPlay(tracks[0], tracks)}
            disabled={empty}
            aria-label="Tocar"
            className={`${round} !w-14 !h-14 bg-accent text-white`}
          >
            <Play className="w-6 h-6 fill-current" aria-hidden="true" />
          </button>
        </div>
      </div>
      {reordering && (
        <div className="flex justify-end">
          <button type="button" onClick={onDone} className="min-h-[44px] px-4 rounded-full bg-accent text-white text-[15px] font-semibold">
            Concluir
          </button>
        </div>
      )}
      {open && <OptionsSheet options={options} onClose={() => setOpen(false)} />}
    </div>
  );
};

/**
 * A playlist that lives in the shared tables: the owner's alone, waiting for an answer, or of the two (COLAB-3). Who
 * can see it can add, remove and move its tracks, and each stretch says who added it (COLAB-4). The owner renames,
 * removes the guest and deletes; the guest leaves (COLAB-5).
 */
const SharedPlaylistView: React.FC<{ list: SharedPlaylist; onPlay: LibraryScreenProps['onPlay']; onInvite: () => void; onGone: () => void }> = ({
  list,
  onPlay,
  onInvite,
  onGone
}) => {
  const { me, invites, cancelInvite, removeTrack, moveTrack, refreshShared, rename, removeGuest, deleteShared, leaveShared } = usePlaylists();
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState<LinkAction | null>(null);
  const [reordering, setReordering] = useState(false);
  // Opening the playlist reads what the other person changed (COLAB-4)
  useEffect(() => {
    void refreshShared();
  }, [list.id, refreshShared]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const owner = list.ownerId === me;
  const guestName = invites.find((i) => i.playlistId === list.id)?.guestName ?? list.otherName ?? 'Alguém';

  const cancel = async () => {
    setBusy(true);
    setProblem((await cancelInvite(list.id)) ?? '');
    setBusy(false);
  };

  // The other person: the guest for the owner, the owner for the guest
  const otherName = owner ? guestName : list.otherName ?? 'Alguém';
  const run = async (action: LinkAction) => {
    setConfirming(null);
    setBusy(true);
    setProblem('');
    const refused = await { delete: deleteShared, remove: removeGuest, leave: leaveShared }[action](list.id);
    setBusy(false);
    if (refused) setProblem(refused);
    else if (action !== 'remove') onGone();
  };
  const sorting = reordering && list.tracks.length > 1;
  const options: PlaylistOption[] = [
    ...(list.tracks.length > 1 && !reordering ? [{ label: 'Reordenar', onClick: () => setReordering(true) }] : []),
    ...(owner ? [{ label: 'Renomear playlist', onClick: () => setRenaming(true) }] : []),
    ...(owner && list.status === 'solo' ? [{ label: 'Colaborar', onClick: onInvite }] : []),
    ...(owner && list.status === 'pending' ? [{ label: 'Cancelar convite', onClick: () => void cancel() }] : []),
    ...(owner && list.status === 'active' ? [{ label: `Remover ${otherName}`, onClick: () => setConfirming('remove'), danger: true }] : []),
    ...(owner
      ? [{ label: 'Excluir playlist', onClick: () => setConfirming('delete'), danger: true }]
      : list.status === 'active'
        ? [{ label: 'Sair da playlist', onClick: () => setConfirming('leave'), danger: true }]
        : [])
  ];

  return (
    <div>
      <PlaylistHeader
        tracks={list.tracks}
        onPlay={onPlay}
        onInvite={owner && list.status === 'solo' ? onInvite : undefined}
        options={options}
        busy={busy}
        reordering={sorting}
        onDone={() => setReordering(false)}
      >
        {list.status !== 'solo' && (
          <p className="flex items-center gap-1.5 text-[13px] text-label-secondary">
            <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {list.status === 'pending' ? `Convite enviado a ${guestName} · aguardando` : `com ${list.otherName ?? 'Alguém'}`}
            </span>
          </p>
        )}
      </PlaylistHeader>
      {confirming && (
        <ConfirmDialog {...linkConfirmation(confirming, list, otherName)} onClose={() => setConfirming(null)} onConfirm={() => void run(confirming)} />
      )}
      {renaming && (
        <NameDialog
          title="Renomear playlist"
          initial={list.name}
          confirmLabel="Salvar"
          onClose={() => setRenaming(false)}
          onSubmit={(name) => {
            rename(list.id, name);
            setRenaming(false);
          }}
        />
      )}
      {problem && <p role="alert" className="px-4 pb-2 text-[13px] text-rose-500">{problem}</p>}
      {sorting ? (
        <ReorderList tracks={list.tracks} onMove={(from, to) => moveTrack(list.id, from, to)} />
      ) : list.tracks.length === 0 ? (
        <TrackList
          tracks={list.tracks}
          emptyMessage="Esta playlist está vazia. Toque no botão de lista em uma música para adicioná-la."
          onTrackSelect={(track) => onPlay(track, list.tracks)}
        />
      ) : (
        adderGroups(list, me ?? '').map((group) => (
          <div key={group.tracks[0].id}>
            <p className="px-4 pt-2 -mb-2 text-[13px] text-label-secondary">{group.label}</p>
            <TrackList
              tracks={group.tracks}
              onTrackSelect={(track) => onPlay(track, list.tracks)}
              onRemove={(track) => removeTrack(list.id, track.id)}
            />
          </div>
        ))
      )}
    </div>
  );
};

/** The Library tab: a menu of sections, as in Apple Music, and the screen of each one. */
export const LibraryScreen: React.FC<LibraryScreenProps> = ({ view, onNavigate, liked, recent, onClearHistory, onPlay, onOpenShow }) => {
  const { playlists, createNew, rename, remove, addTrack, removeTrack, moveTrack, sortTracks, openSmartPlaylist, openSpotifyImport, shared, sharing } = usePlaylists();
  const follows = usePodcastFollows();
  const { unread } = useNotifications();
  const [dialog, setDialog] = useState<'create' | 'rename' | 'delete' | 'clear' | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  // The playlist the invite sheet is open for: it stays open while the personal one turns into the shared one
  const [inviting, setInviting] = useState<{ id: string; name: string } | null>(null);

  const activePlaylistId = view?.kind === 'playlist' ? view.id : null;
  useEffect(() => {
    setIsReordering(false);
    setInviting(null);
  }, [activePlaylistId]);

  const fallbackSeedTracks = useMemo(() => {
    const seen = new Set<string>();
    const combined: Track[] = [];
    for (const track of [...recent, ...liked]) {
      if (!track?.id || seen.has(track.id)) continue;
      seen.add(track.id);
      combined.push(track);
      if (combined.length >= 24) break;
    }
    return combined;
  }, [recent, liked]);

  if (view?.kind === 'notifications') {
    return <NotificationsScreen />;
  }

  if (view === null) {
    return (
      <nav className="px-4 py-2" aria-label="Seções da biblioteca">
        <Row icon={<Bell className="w-6 h-6" />} title="Avisos" count={unread} onClick={() => onNavigate({ kind: 'notifications' })} />
        <Row icon={<ListMusic className="w-6 h-6" />} title="Playlists" count={playlists.length + shared.length} onClick={() => onNavigate({ kind: 'playlists' })} />
        <Row icon={<Clock className="w-6 h-6" />} title="Reproduzidas recentemente" count={recent.length} onClick={() => onNavigate({ kind: 'recent' })} />
        <Row icon={<BarChart3 className="w-6 h-6" />} title="Estatísticas & Mais tocadas" count={recent.length} onClick={() => onNavigate({ kind: 'stats' })} />
        <Row icon={<Music2 className="w-6 h-6" />} title="Músicas favoritas" count={liked.length} onClick={() => onNavigate({ kind: 'songs' })} />
        <Row icon={<Mic2 className="w-6 h-6" />} title="Artistas" count={groupByArtist(liked).length} onClick={() => onNavigate({ kind: 'artists' })} />
        <Row icon={<Disc3 className="w-6 h-6" />} title="Álbuns" count={groupByAlbum(liked).length} onClick={() => onNavigate({ kind: 'albums' })} />
        <Row icon={<Podcast className="w-6 h-6" />} title="Podcasts" count={follows.shows.length} onClick={() => onNavigate({ kind: 'podcasts' })} />
      </nav>
    );
  }

  if (view.kind === 'playlists') {
    return (
      <div className="px-4 py-2">
        <button
          onClick={() => setDialog('create')}
          className="relative w-full min-h-[52px] flex items-center gap-3 py-1.5 text-left active:bg-fill-tertiary transition-colors after:absolute after:bottom-[0.5px] after:left-[3.75rem] after:right-0 after:h-[0.5px] after:bg-separator"
        >
          <span className="w-12 h-12 shrink-0 rounded-cover bg-fill-tertiary text-accent flex items-center justify-center">
            <Plus className="w-6 h-6" />
          </span>
          <span className="text-[17px] text-accent">Nova playlist</span>
        </button>

        <button
          type="button"
          onClick={openSmartPlaylist}
          className="ai-aurora group relative my-2 w-full overflow-hidden rounded-[20px] p-4 text-left text-white shadow-lg shadow-accent/20 transition-transform active:scale-[0.98]"
        >
          <span className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <Sparkles className="ai-spark h-6 w-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold">Criar com IA</span>
              <span className="block text-[13px] text-white/80">Descreva o que quer ouvir e monte a playlist em segundos</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-white/70" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          onClick={openSpotifyImport}
          className="group relative my-2 w-full overflow-hidden rounded-[20px] bg-elevated border border-emerald-500/30 p-4 text-left shadow-lg shadow-emerald-950/10 transition-transform active:scale-[0.98]"
        >
          <span className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-500">
              <Download className="h-6 w-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold text-label">Importar do Spotify</span>
              <span className="block text-[13px] text-label/70">Cole o link de uma playlist pública para sincronizar</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-label-tertiary" aria-hidden="true" />
          </span>
        </button>

        {playlists.map((playlist) => (
          <Row
            key={playlist.id}
            cover={playlist.tracks[0]?.coverUrl}
            placeholder={<ListMusic className="w-5 h-5" />}
            title={playlist.name}
            count={playlist.tracks.length}
            onClick={() => onNavigate({ kind: 'playlist', id: playlist.id })}
          />
        ))}

        {shared.map((list) => (
          <Row
            key={list.id}
            cover={list.tracks[0]?.coverUrl}
            placeholder={<ListMusic className="w-5 h-5" />}
            title={list.name}
            detail={partnerLabel(list)}
            count={list.tracks.length}
            onClick={() => onNavigate({ kind: 'playlist', id: list.id })}
          />
        ))}

        {playlists.length + shared.length === 0 && (
          <p className="py-8 text-center text-[13px] text-label-secondary">
            Crie uma playlist e adicione faixas pelo botão de lista em qualquer música.
          </p>
        )}

        {dialog === 'create' && (
          <NameDialog
            title="Nova playlist"
            placeholder="Nome da playlist"
            confirmLabel="Criar"
            onClose={() => setDialog(null)}
            onSubmit={(name) => {
              const id = createNew(name);
              setDialog(null);
              if (id) onNavigate({ kind: 'playlist', id });
            }}
          />
        )}

      </div>
    );
  }

  if (view.kind === 'playlist') {
    const playlist = playlists.find((p) => p.id === view.id);
    const sharedList = shared.find((l) => l.id === view.id);
    const inviteSheet = inviting && <InviteSheet playlist={inviting} onClose={() => setInviting(null)} onOpenPlaylist={(id) => onNavigate({ kind: 'playlist', id })} />;
    if (!playlist && sharedList) {
      return (
        <>
          <div>
            <SharedPlaylistView
              key={sharedList.id}
              list={sharedList}
              onPlay={onPlay}
              onInvite={() => setInviting(sharedList)}
              onGone={() => onNavigate({ kind: 'playlists' })}
            />
          </div>
          {inviteSheet}
        </>
      );
    }
    if (!playlist) {
      return <p className="px-4 py-12 text-center text-[13px] text-label-secondary">Esta playlist não existe mais.</p>;
    }

    const sorting = isReordering && playlist.tracks.length > 1;
    const canCollaborate = sharing !== 'off' && sharing !== 'unavailable';
    const invite = () => setInviting({ id: playlist.id, name: playlist.name });
    const options: PlaylistOption[] = [
      ...(playlist.tracks.length > 1
        ? [
            ...(isReordering ? [] : [{ label: 'Reordenar', onClick: () => setIsReordering(true) }]),
            { label: 'Ordenar por título', onClick: () => sortTracks(playlist.id, 'title') },
            { label: 'Ordenar por artista', onClick: () => sortTracks(playlist.id, 'artist') }
          ]
        : []),
      { label: 'Renomear playlist', onClick: () => setDialog('rename') },
      ...(canCollaborate ? [{ label: 'Colaborar', onClick: invite }] : []),
      { label: 'Apagar playlist', onClick: () => setDialog('delete'), danger: true }
    ];

    // Both kinds return the sheet in the same place, so it is not remounted when the playlist moves
    return (
      <>
      <div>
        <PlaylistHeader
          key={playlist.id}
          tracks={playlist.tracks}
          onPlay={onPlay}
          onInvite={canCollaborate ? invite : undefined}
          options={options}
          reordering={sorting}
          onDone={() => setIsReordering(false)}
        />

        {sorting ? (
          <ReorderList tracks={playlist.tracks} onMove={(from, to) => moveTrack(playlist.id, from, to)} />
        ) : (
          <TrackList
            tracks={playlist.tracks}
            emptyMessage="Esta playlist está vazia. Toque no botão de lista em uma música para adicioná-la."
            onTrackSelect={(track) => onPlay(track, playlist.tracks)}
            onRemove={(track) => removeTrack(playlist.id, track.id)}
          />
        )}

        <PlaylistSuggestions
          key={playlist.id}
          playlistId={playlist.id}
          playlistTracks={playlist.tracks}
          fallbackSeedTracks={fallbackSeedTracks}
          onAddTrack={(track) => addTrack(playlist.id, track)}
        />

        {dialog === 'rename' && (
          <NameDialog
            title="Renomear playlist"
            initial={playlist.name}
            confirmLabel="Salvar"
            onClose={() => setDialog(null)}
            onSubmit={(name) => {
              rename(playlist.id, name);
              setDialog(null);
            }}
          />
        )}
        {dialog === 'delete' && (
          <ConfirmDialog
            title="Apagar playlist?"
            message={`"${playlist.name}" será apagada da sua conta. As músicas continuam no app.`}
            confirmLabel="Apagar"
            onClose={() => setDialog(null)}
            onConfirm={() => {
              remove(playlist.id);
              setDialog(null);
              onNavigate({ kind: 'playlists' });
            }}
          />
        )}
      </div>
      {inviteSheet}
      </>
    );
  }

  if (view.kind === 'podcasts') {
    if (follows.shows.length === 0) {
      return (
        <p className="px-4 py-12 text-center text-[13px] text-label-secondary">
          Os programas que você segue aparecem aqui. Abra Buscar, toque em Podcasts e use Seguir na página de um programa.
        </p>
      );
    }
    return (
      <ul className="px-4 py-2" aria-label="Podcasts seguidos">
        {follows.shows.map((show) => (
          <li key={show.id}>
            <ShowRow show={show} onOpen={onOpenShow} />
          </li>
        ))}
      </ul>
    );
  }

  if (view.kind === 'artists' || view.kind === 'albums') {
    const groups: LibraryGroup[] = view.kind === 'artists' ? groupByArtist(liked) : groupByAlbum(liked);
    if (groups.length === 0) {
      return (
        <p className="px-4 py-12 text-center text-[13px] text-label-secondary">
          {view.kind === 'artists' ? 'Os artistas aparecem aqui quando você favorita faixas.' : 'Os álbuns aparecem aqui quando você favorita faixas.'}
        </p>
      );
    }
    return (
      <div className="px-4 py-2">
        {groups.map((g) => (
          <Row
            key={`${g.name}\u0000${g.detail ?? ''}`}
            cover={g.coverUrl}
            round={view.kind === 'artists'}
            title={g.name}
            detail={g.detail}
            count={g.tracks.length}
            onClick={() =>
              onNavigate(view.kind === 'artists' ? { kind: 'artist', name: g.name } : { kind: 'album', name: g.name, artist: g.detail ?? '' })
            }
          />
        ))}
      </div>
    );
  }

  if (view.kind === 'recent') {
    return (
      <div>
        <div className="px-4 pt-1 pb-2 flex items-center gap-2">
          <button
            onClick={() => recent[0] && onPlay(recent[0], recent)}
            disabled={recent.length === 0}
            className="flex items-center gap-1.5 px-5 py-2 rounded-full bg-accent text-white text-[15px] font-semibold disabled:opacity-40 active:scale-95 transition-transform"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            Tocar
          </button>
          <button
            onClick={() => setDialog('clear')}
            disabled={recent.length === 0}
            aria-label="Limpar histórico"
            className="w-10 h-10 rounded-full bg-fill-tertiary text-label flex items-center justify-center disabled:opacity-40 active:scale-90 transition-transform"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
        <TrackList
          tracks={recent}
          emptyMessage="O que você ouvir aparece aqui, em todos os seus aparelhos."
          onTrackSelect={(track) => onPlay(track, recent)}
        />
        {dialog === 'clear' && (
          <ConfirmDialog
            title="Limpar histórico?"
            message="As faixas reproduzidas recentemente serão apagadas da sua conta. Favoritos e playlists não mudam."
            confirmLabel="Limpar"
            onClose={() => setDialog(null)}
            onConfirm={() => {
              onClearHistory();
              setDialog(null);
            }}
          />
        )}
      </div>
    );
  }

  if (view.kind === 'stats') {
    return <StatsView onPlay={onPlay} />;
  }

  const tracks = tracksOf(view, liked);
  return (
    <TrackList
      tracks={tracks}
      emptyMessage={EMPTY_MESSAGES[view.kind]}
      onTrackSelect={(track) => onPlay(track, tracks)}
    />
  );
};
