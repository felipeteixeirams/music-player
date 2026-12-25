import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { AudioEngineType, LiveStation, RadioStation, RepeatMode, Track } from '../types/music';
import {
  getNextTrackIndex,
  getPreviousTrackIndex,
  resolveAudioDetails,
  resolveFullTrack,
  reportBrokenVideo,
  searchOtherVersion,
  prefetchResolved,
  warmResolve,
  knownVideoIds
} from '../utils/audioEngine';
import { allowanceDay, KNOWN_LOOKAHEAD, MAX_QUEUE_SKIPS, nextKnownIndex, skipNotice } from '../utils/smartQueue';
import { fetchRadioBatch } from '../utils/catalogClient';
import { fetchAutoplayTracks, readAutoplay, saveAutoplay } from '../utils/autoplay';
import { needsRadioRefill, pickRadioRefill } from '../utils/radioQueue';
import { MAX_EMPTY_PAGES, needsMoreTracks, newTracks, type QueueSource } from '../utils/queueSource';
import { useAuth } from './AuthContext';
import { emitHistoryChanged, emitUserDataChanged, onUserDataApplied } from '../utils/userDataEvents';
import { PlayedCounter } from '../utils/playedCounter';
import { isUnlockClip, unlockAudioElement } from '../utils/audioUnlock';
import { classifyYouTubeError } from '../utils/youtubeErrors';
import { logPlayback } from '../utils/playbackDiagnostics';
import { plausiblePlayerLength } from '../utils/playerLength';
import { moveQueueItem, queueWithAppended, queueWithNext } from '../utils/queueOrder';
import { episodeRefOf, isPodcastTrack } from '../utils/podcastTrack';
import { readProgress, resumePosition, saveProgress } from '../utils/podcastProgress';
import { nextSpeed, readSpeed, saveSpeed } from '../utils/podcastSpeed';
import { youtubeEngine } from '../utils/youtubeEngine';
import { fetchFreshPreviewUrl } from '../utils/catalogClient';
import { isPreviewStale } from '../utils/previewUrl';
import { recordPlay } from '../utils/playHistory';
import { loadChoices, nextVersionIndex, orderVersions, rememberChoice } from '../utils/videoChoice';
import { isLiveTrack, liveStationToTrack } from '../utils/liveRadio';

/** A radio gives up after this many unplayable tracks in a row. */
const RADIO_MAX_CONSECUTIVE_SKIPS = 5;
import {
  LIKED_IDS_KEY,
  LIKED_TRACKS_KEY,
  hydrateLikedLibrary,
  likedIds,
  loadLikedLibrary,
  toggleLikedTrack,
  type LikedLibrary
} from '../utils/likedTracks';

export interface PlaybackStatus {
  instanceUsed?: string;
  quality?: string;
  /** The track cannot be played. */
  error?: string;
  /** The track plays, but not in the best way (for example only the 30s preview). */
  notice?: string;
}

interface AudioContextType {
  currentTrack: Track | null;
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  autoplayEnabled: boolean;
  toggleAutoplay: () => void;
  activeEngine: AudioEngineType;
  preferredEngine: AudioEngineType;
  isBuffering: boolean;
  isExpanded: boolean;
  playbackStatus: PlaybackStatus;
  audioStreamUrl: string;
  likedTrackIds: string[];
  likedTracks: Track[];
  userSeekRequest: number | null;
  
  // Actions
  /** `source` says where more of `customQueue` comes from, so playback goes past what is loaded. */
  playTrack: (track: Track, customQueue?: Track[], source?: QueueSource) => void;
  togglePlayPause: () => void;
  playNext: () => void;
  playPrevious: () => void;
  seekTo: (seconds: number) => void;
  updatePlaybackTime: (seconds: number) => void;
  setDuration: (seconds: number) => void;
  clearUserSeekRequest: () => void;
  /** The YouTube player refused the video (`code` is its error code; see `youtubeErrors.ts`). */
  handleFallbackError: (code?: number) => void;
  /** The hidden YouTube player reports sound coming out. */
  engineStarted: () => void;
  /** The hidden YouTube player reports that the video is loaded (with its length, when known). */
  engineReady: (durationSeconds?: number) => void;
  /** Changes every time a video is asked for, so the same video asked for again is loaded again. */
  engineLoadId: number;
  setVolume: (val: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  setPreferredEngine: (engine: AudioEngineType) => void;
  /** How many YouTube versions of the playing track are known; "Outra versão" is offered above one. */
  versionCount: number;
  /** Plays the next version of the playing track (wrapping around) and remembers the choice. */
  switchVersion: () => void;
  /** "Não é esta música": drops the video that plays (for everybody) and plays another one, searching again if there is none. */
  markWrongVersion: () => void;
  /** Moves a track of the queue (absolute positions, both after the playing one) to another place. */
  moveQueueTrack: (from: number, to: number) => void;
  removeFromQueue: (index: number) => void;
  sleepTimerMinutes: number | null;
  remainingSleepSeconds: number | null;
  setSleepTimer: (minutes: number | null) => void;
  /** Tocar a seguir: the track plays right after the one playing (or now, when nothing plays). INV-PLAY-28. */
  addNextToQueue: (track: Track) => void;
  /** Adicionar à fila: the track goes to the end of the queue (or plays now, when nothing plays). INV-PLAY-28. */
  addToQueue: (track: Track) => void;
  /** Podcast episodes only: the speed (1 = normal) and the button that goes to the next one. */
  playbackSpeed: number;
  cycleSpeed: () => void;
  /** Moves the position by this many seconds (negative goes back); a podcast's 15 back and 30 ahead. */
  skipBy: (seconds: number) => void;
  toggleExpanded: (open?: boolean) => void;
  /** The station playing as a radio: the queue renews itself and never runs out. Null for ordinary lists. */
  radioStation: RadioStation | null;
  /** Starts a station; false when it could not be loaded. */
  startRadio: (station: RadioStation) => Promise<boolean>;
  /** The current track is a live broadcast: no length, no seeking, no previous or next. */
  isLive: boolean;
  startLiveRadio: (station: LiveStation) => void;
  toggleLike: (track: Track) => void;
  hydrateLikedTracks: (tracks: Track[]) => void;
  isLiked: (trackId: string) => boolean;
  switchEngineManually: (engine: AudioEngineType) => Promise<void>;
}

const AudioContext = createContext<AudioContextType | null>(null);
const PlaybackTimeContext = createContext<{ currentTime: number; duration: number }>({ currentTime: 0, duration: 0 });


/**
 * How long a track that was told to play may stay silent before the screen admits it is not playing: long enough for
 * a slow network to load the YouTube player (the wait starts again, once, when the player says it is loaded), and
 * longer for a live station, whose stream may take several seconds to start (measured on the phone).
 */
const START_WATCH_MS = 6000;
const LIVE_WATCH_MS = 15000;
const TAP_NOTICE = 'O iPhone não deixou a música começar sozinha. Toque em ▶ para ouvir.';
const BACKGROUND_NOTICE = 'O iPhone pausou a faixa completa ao sair do app. Toque em ▶ para continuar.';
/** A full track the system paused starts again by itself when the app is back within this time (INV-PLAY-29). */
const RESUME_WINDOW_MS = 10 * 60 * 1000;
/** A video that went on for longer than this after the app was left was not stopped by leaving it (INV-PLAY-29). */
const EXIT_STOP_SECONDS = 3;

const QUOTA_NOTICE = 'Você chegou ao limite de faixas novas de hoje. Tocando a prévia de 30s; as faixas que já ouviu seguem completas.';

/** How long a one-off notice stays on screen. */
const NOTICE_FLASH_MS = 6000;

/** How often a podcast episode's position is written down while it plays. */
const PROGRESS_SAVE_MS = 5000;

export const AudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { storage } = useAuth();
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [radioStation, setRadioStation] = useState<RadioStation | null>(null);
  const queueRef = useRef<Track[]>([]);
  const queueSourceRef = useRef<QueueSource | null>(null);
  const queueMoreBusyRef = useRef(false);
  const radioRefillingRef = useRef(false);
  const radioStationRef = useRef<RadioStation | null>(null);
  const radioSkipsRef = useRef(0);
  /** Tracks passed over in the queue for having no video, told to the person once the next one starts. */
  const queueSkipsRef = useRef({ count: 0, quota: false });
  /** The day the allowance of new tracks was seen spent (São Paulo's day), so the queue prefers known tracks. */
  const quotaSpentDayRef = useRef<string | null>(null);
  const playNextRef = useRef<() => void>(() => {});
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  // Read by callbacks that must not change on every time update (that would re-render every consumer)
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  currentTimeRef.current = currentTime;
  const isPlayingRef = useRef(false);
  const activeEngineRef = useRef<AudioEngineType>('fallback');
  const mediaActionsRef = useRef<{ togglePlayPause: () => void; playNext: () => void; playPrevious: () => void; seekTo: (seconds: number) => void } | null>(null);
  const [volume, setVolumeState] = useState<number>(0.85);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [autoplayEnabled, setAutoplayEnabled] = useState<boolean>(() =>
    readAutoplay(typeof localStorage === 'undefined' ? null : localStorage)
  );
  const autoplayEnabledRef = useRef(autoplayEnabled);
  autoplayEnabledRef.current = autoplayEnabled;
  const autoplayBusyRef = useRef(false);

  const toggleAutoplay = useCallback(() => {
    setAutoplayEnabled((prev) => {
      const next = !prev;
      saveAutoplay(typeof localStorage === 'undefined' ? null : localStorage, next);
      return next;
    });
  }, []);
  
  const [activeEngine, setActiveEngine] = useState<AudioEngineType>('fallback');
  // The YouTube player's length is believed only when it is close to the catalog's (INV-PLAY-21); the preview's own (30 s) always is
  const catalogSeconds = currentTrack?.duration ?? 0;
  const shownDuration = activeEngine === 'fallback' && duration > 0 && !plausiblePlayerLength(catalogSeconds, duration) ? catalogSeconds : duration;
  durationRef.current = shownDuration;
  const [preferredEngine, setPreferredEngineState] = useState<AudioEngineType>('fallback');
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>({
    quality: 'Áudio Original',
    instanceUsed: 'YouTube'
  });
  const [audioStreamUrl, setAudioStreamUrl] = useState<string>('');
  const [engineLoadId, setEngineLoadId] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(() => readSpeed(typeof localStorage === 'undefined' ? null : localStorage));
  const playbackSpeedRef = useRef(playbackSpeed);
  playbackSpeedRef.current = playbackSpeed;
  const storageRef = useRef(storage);
  storageRef.current = storage;
  const lastProgressSaveRef = useRef(0);
  const [userSeekRequest, setUserSeekRequest] = useState<number | null>(null);


  const [likedLibrary, setLikedLibrary] = useState<LikedLibrary>(() => {
    try {
      return loadLikedLibrary(storage);
    } catch {
      return { tracks: [], pendingIds: [] };
    }
  });
  // Memoized: a new array on every render would make `isLiked` and the whole context value change on each clock tick
  const likedTrackIds = useMemo(() => likedIds(likedLibrary), [likedLibrary]);


  // Native HTML5 Audio ref
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentTrackRef = useRef<Track | null>(null);
  // A track counts as played after enough listening (see playedCounter.ts): it goes to the play history
  const playedCounterRef = useRef<PlayedCounter | null>(null);
  if (!playedCounterRef.current) {
    playedCounterRef.current = new PlayedCounter((track) => {
      recordPlay(storage, track, Date.now());
      emitHistoryChanged();
    });
  }
  const loadTokenRef = useRef(0);
  // Remaining YouTube videos to try for the current track when the embed of one of them fails
  // The YouTube videos found for the track playing, best first, and which one is on: "Outra versão" moves along them
  const versionsRef = useRef<{ trackId: string; ids: string[]; index: number }>({ trackId: '', ids: [], index: 0 });
  const [versionCount, setVersionCount] = useState(0);

  const isLive = isLiveTrack(currentTrack);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  // The next tracks of the queue: their videos are asked for now (from the shared cache only), so when the current one
  // ends, even with the screen locked, the next starts without waiting on the network
  useEffect(() => {
    if (queue.length > 0) {
      // With the allowance spent the queue looks further ahead for tracks whose video is known (free lookups, no search)
      const ahead = quotaSpentDayRef.current === allowanceDay() ? KNOWN_LOOKAHEAD : 3;
      prefetchResolved(queue.slice(currentIndex + 1, currentIndex + 1 + ahead));
      // The next two are the likeliest taps (or the next start): their videos are looked up now, in idle time
      warmResolve(queue.slice(currentIndex + 1, currentIndex + 3), true);
    }
  }, [queue, currentIndex]);

  useEffect(() => {
    radioStationRef.current = radioStation;
  }, [radioStation]);

  // A track told to play that stays silent (the browser refused to start it without a tap) must not look like it is
  // playing: after START_WATCH_MS the screen says so and the next tap on play, which the browser allows, starts it.
  const startWatchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapAtRef = useRef(0);

  const clearStartWatch = useCallback(() => {
    if (startWatchRef.current) clearTimeout(startWatchRef.current);
    startWatchRef.current = null;
  }, []);

  const watchReasonRef = useRef('o toque');
  /** What the screen says if the watch gives up: a tap is needed, or the system paused the track. */
  const watchNoticeRef = useRef(TAP_NOTICE);

  // What is still open after coming back to the app (INV-PLAY-29): the look at the clock, then the resume attempt
  const returnCheckRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /** Drops both: the person acted, the player failed or the app was left again. */
  const settleReturn = useCallback(() => {
    if (returnCheckRef.current) clearTimeout(returnCheckRef.current);
    returnCheckRef.current = null;
    if (!resumeRef.current) return;
    clearInterval(resumeRef.current);
    resumeRef.current = null;
    setIsBuffering(false);
  }, []);

  const expectPlayback = useCallback((why: string, waitMs = START_WATCH_MS, restartClock = true, notice = TAP_NOTICE) => {
    clearStartWatch();
    if (restartClock) tapAtRef.current = performance.now();
    watchReasonRef.current = why;
    watchNoticeRef.current = notice;
    // Waiting for sound: the play button shows it (until `playbackStarted` or the watch gives up)
    setIsBuffering(true);
    startWatchRef.current = setTimeout(() => {
      startWatchRef.current = null;
      logPlayback(`sem som ${Math.round((performance.now() - tapAtRef.current) / 1000)} s depois de ${why}: o navegador bloqueou o início automático`);
      setIsPlaying(false);
      setIsBuffering(false);
      setPlaybackStatus((prev) => ({ ...prev, notice }));
    }, waitMs);
  }, [clearStartWatch]);

  /** The YouTube player has loaded the video: if it does not play now, it is not going to without a tap. */
  const engineReady = useCallback((_durationSeconds?: number) => {
    if (startWatchRef.current) {
      logPlayback(`player do YouTube carregado ${Math.round(performance.now() - tapAtRef.current)} ms depois do toque`);
      expectPlayback(watchReasonRef.current, START_WATCH_MS, false, watchNoticeRef.current);
    }
  }, [expectPlayback]);

  // A notice that only reports something that happened ("playing another version", "skipped 3 tracks") goes away by itself;
  // the ones that describe a lasting state (preview only, tap to play) stay until the state changes
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashNotice = useCallback((text: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setPlaybackStatus((prev) => ({ ...prev, notice: text }));
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setPlaybackStatus((prev) => (prev.notice === text ? { ...prev, notice: undefined } : prev));
    }, NOTICE_FLASH_MS);
  }, []);

  /** Sound is really coming out: the wait is over, and a slow start that was already given up on is taken back. */
  const playbackStarted = useCallback((source: string) => {
    const waiting = startWatchRef.current !== null;
    clearStartWatch();
    if (waiting) logPlayback(`começou a tocar (${source}) ${Math.round(performance.now() - tapAtRef.current)} ms depois do toque`);
    setIsPlaying(true);
    setIsBuffering(false);
    setPlaybackStatus((prev) => (prev.notice === TAP_NOTICE || prev.notice === BACKGROUND_NOTICE ? { ...prev, notice: undefined } : prev));
    // Tracks the queue passed over for having no video: said once, when the next one is really playing
    const skipped = queueSkipsRef.current;
    if (skipped.count > 0) {
      const notice = skipNotice(skipped.count, skipped.quota);
      queueSkipsRef.current = { count: 0, quota: false };
      if (notice) flashNotice(notice);
    }
  }, [clearStartWatch, flashNotice]);

  const triggerFallbackEngine = useCallback((track: Track, shouldPlay = true) => {
    setEngineLoadId((id) => id + 1);
    setActiveEngine('fallback');
    const fallbackUrl = `https://www.youtube.com/watch?v=${track.sources.youtubeId}`;
    setAudioStreamUrl(fallbackUrl);
    setPlaybackStatus({
      quality: 'Áudio Original',
      instanceUsed: 'YouTube Engine (Fallback)'
    });
    // The button shows "loading" until the sound really starts (`playbackStarted`) or the watch gives up
    setIsBuffering(shouldPlay);
    if (audioRef.current) {
      pauseAudio();
      audioRef.current.src = '';
    }
    if (shouldPlay) {
      setIsPlaying(true);
    }
  }, []);

  /**
   * A radio is listened to without touching the screen, so a track that cannot be played (no video, no preview)
   * is passed over instead of stopping the music. After a few in a row it gives up, so a dead network does
   * not make it skip forever. Returns true when it moved on.
   */
  const skipUnplayableTrack = useCallback((): boolean => {
    if (!radioStationRef.current) return false;
    if (radioSkipsRef.current >= RADIO_MAX_CONSECUTIVE_SKIPS) {
      radioSkipsRef.current = 0;
      return false;
    }
    radioSkipsRef.current += 1;
    playNextRef.current();
    return true;
  }, []);

  /**
   * A queue track that has no video (nobody played it and the allowance is spent, or none was found) is passed over
   * instead of playing as a 30 s preview in the middle of the list. Returns true when it moved on; after
   * MAX_QUEUE_SKIPS in a row it stops skipping, so a queue with no playable track does not spin.
   */
  const skipQueueTrackWithoutVideo = useCallback((quotaSpent: boolean): boolean => {
    const skipped = queueSkipsRef.current;
    if (skipped.count >= MAX_QUEUE_SKIPS) {
      queueSkipsRef.current = { count: 0, quota: false };
      return false;
    }
    queueSkipsRef.current = { count: skipped.count + 1, quota: skipped.quota || quotaSpent };
    logPlayback(`faixa sem vídeo na fila${quotaSpent ? ' (limite de faixas novas do dia)' : ''}: passei para a próxima (${skipped.count + 1})`);
    playNextRef.current();
    return true;
  }, []);

  // Plays the 30s catalog preview; returns false when the track has none.
  /** When the app itself last paused the audio element: a pause just after that is not the system stopping the sound. */
  const ownPauseAtRef = useRef(0);
  const pauseAudio = useCallback(() => {
    ownPauseAtRef.current = performance.now();
    audioRef.current?.pause();
  }, []);

  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  const [remainingSleepSeconds, setRemainingSleepSeconds] = useState<number | null>(null);

  const setSleepTimer = useCallback((minutes: number | null) => {
    setSleepTimerMinutes(minutes);
    setRemainingSleepSeconds(minutes ? minutes * 60 : null);
    if (minutes) {
      flashNotice(`Temporizador de sono definido para ${minutes} minutos.`);
    } else {
      flashNotice('Temporizador de sono desativado.');
    }
  }, [flashNotice]);

  useEffect(() => {
    if (!sleepTimerMinutes || remainingSleepSeconds === null || !isPlaying) return;
    const interval = setInterval(() => {
      setRemainingSleepSeconds((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(interval);
          if (isPlayingRef.current) {
            pauseAudio();
            flashNotice('Temporizador de sono: reprodução pausada.');
          }
          setSleepTimerMinutes(null);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [sleepTimerMinutes, remainingSleepSeconds, isPlaying, pauseAudio, flashNotice]);
  /** Which call of `playPreview` is the latest: one that lost its turn (another track was tapped) must not touch the audio. */
  const previewCallRef = useRef(0);
  const playPreview = useCallback(async (track: Track, shouldPlay: boolean, notice?: string | null): Promise<boolean> => {
    const previewUrl = track.sources.previewUrl;
    if (!previewUrl || !audioRef.current) return false;
    const call = ++previewCallRef.current;
    const superseded = () => call !== previewCallRef.current;

    setActiveEngine('native');
    setAudioStreamUrl(previewUrl);
    setPlaybackStatus({
      quality: 'Prévia de 30s',
      instanceUsed: 'Catálogo',
      notice: notice === null ? undefined : notice ?? 'Faixa completa indisponível, tocando a prévia de 30s.'
    });
    // The address signed by the catalog expires in ~15 minutes, and lists live for hours: a new one when it is old
    let url = previewUrl;
    if (isPreviewStale(url)) {
      const fresh = await fetchFreshPreviewUrl(track.id);
      logPlayback(fresh ? 'o link da prévia tinha vencido: pedi um novo' : 'o link da prévia tinha vencido e não consegui um novo');
      if (fresh) url = fresh;
      if (superseded()) return true;
      setAudioStreamUrl(url);
    }
    if (!audioRef.current) return false;
    audioRef.current.src = url;
    if (shouldPlay) {
      let refusal: unknown = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          await audioRef.current.play();
          if (!superseded()) setIsPlaying(true);
          refusal = null;
          break;
        } catch (err) {
          // Interrupted by a newer load (another track was tapped): not the browser refusing this one
          if ((err as Error)?.name === 'AbortError' || superseded()) {
            refusal = null;
            break;
          }
          refusal = err;
          // "Not supported" is the browser failing to load the address (an expired signature answers 403): one new address
          if (attempt === 0 && (err as Error)?.name === 'NotSupportedError' && track.id.startsWith('deezer-')) {
            const fresh = await fetchFreshPreviewUrl(track.id);
            if (fresh && fresh !== url && audioRef.current && !superseded()) {
              logPlayback('a prévia não carregou: pedi um link novo e tento de novo');
              url = fresh;
              setAudioStreamUrl(url);
              audioRef.current.src = url;
              continue;
            }
          }
          break;
        }
      }
      if (refusal && !superseded()) {
        // Said in the report: a refused start is otherwise silent (the screen only notices 6 s later)
        logPlayback(`a prévia foi recusada pelo navegador (${(refusal as Error)?.name ?? 'erro'})`);
        console.warn('Preview playback notice:', refusal);
      }
    }
    setIsBuffering(false);
    return true;
  }, []);

  // Initialize Audio element once
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = 0.85;
    audioRef.current = audio;

    const onTimeUpdate = () => {
      if (isUnlockClip(audio)) return;
      if (audio.currentTime !== undefined) {
        setCurrentTime(audio.currentTime);
        playedCounterRef.current?.tick(currentTrackRef.current, audio.currentTime);
        // A podcast episode remembers where it stands (every few seconds; a pause or the end saves too)
        const episode = currentTrackRef.current;
        if (episode && isPodcastTrack(episode) && performance.now() - lastProgressSaveRef.current > PROGRESS_SAVE_MS) {
          lastProgressSaveRef.current = performance.now();
          saveProgress(storageRef.current, episode.id, audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : episode.duration, Date.now(), episodeRefOf(episode));
        }
      }
    };

    const onDurationChange = () => {
      if (isUnlockClip(audio)) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };

    const onWaiting = () => {
      if (!isUnlockClip(audio)) setIsBuffering(true);
    };
    const onPlaying = () => {
      if (isUnlockClip(audio)) return;
      radioSkipsRef.current = 0;
      playbackStarted('áudio do navegador');
    };
    const onPause = () => {
      if (isUnlockClip(audio) || activeEngineRef.current === 'fallback') return;
      // Said with the page's visibility: a pause that arrives with the app hidden is the system stopping the sound
      if (performance.now() - ownPauseAtRef.current > 1000) {
        logPlayback(`áudio do navegador pausou (app ${document.visibilityState === 'hidden' ? 'em segundo plano' : 'visível'}, em ${Math.round(audio.currentTime)} s)`);
      }
      const episode = currentTrackRef.current;
      if (episode && isPodcastTrack(episode) && !audio.ended && audio.currentTime > 0) {
        saveProgress(storageRef.current, episode.id, audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : episode.duration, Date.now(), episodeRefOf(episode));
      }
      setIsPlaying(false);
    };
    const onError = () => {
      // Clearing the source (switching to the YouTube engine) also raises an error event
      if (!audio.getAttribute('src') || isUnlockClip(audio)) return;
      console.warn('Native AudioElement playback error, failing over to YouTube fallback engine');
      setIsBuffering(false);
      if (currentTrackRef.current && currentTrackRef.current.sources.youtubeId) {
        triggerFallbackEngine(currentTrackRef.current, true);
      } else if (!skipUnplayableTrack()) {
        setIsPlaying(false);
        setPlaybackStatus({ error: 'Não foi possível reproduzir o áudio desta faixa.' });
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
    };
  }, [triggerFallbackEngine, playbackStarted]);

  isPlayingRef.current = isPlaying;
  activeEngineRef.current = activeEngine;
  useEffect(() => clearStartWatch, [clearStartWatch]);
  // Signed out (or the provider is gone): the hidden player outlives it, so it is told to drop everything (INV-PLAY-29)
  useEffect(() => () => youtubeEngine.stop(), []);

  // Leaving the app: the iPhone stops the hidden YouTube player. Say so, instead of leaving a screen that "plays".
  useEffect(() => {
    let hiddenAt = 0;
    let timeAtHide = 0;
    let wasPlaying = false;
    // The full track was sounding when the app was left, and since when it has been away (INV-PLAY-29)
    let resumable = false;
    let absentSince = 0;
    // Which track and video those were: only they may be resumed
    let leftTrackId = '';
    let leftVideoId = '';
    const probes: ReturnType<typeof setTimeout>[] = [];

    // The state of the audio session as the page sees it (a missing value is also evidence)
    const sessionState = () => {
      const audioSession = (navigator as unknown as { audioSession?: { type?: string; state?: string } }).audioSession;
      const media = 'mediaSession' in navigator ? navigator.mediaSession.playbackState : 'sem mediaSession';
      return `audioSession ${audioSession ? `${audioSession.type ?? '?'}/${audioSession.state ?? '?'}` : 'indisponível'}; mediaSession ${media}`;
    };

    // The system paused the full track: ask it to go on, and believe only a clock that moves
    const resumeAfterReturn = (awayMs: number, from: number) => {
      logPlayback(`retomada automática: tentando (fora ${Math.round(awayMs / 1000)} s, do ponto ${Math.round(from)} s)`);
      clearStartWatch();
      setIsBuffering(true);
      const askedAt = performance.now();
      let firstPlayingAt: number | null = null;
      resumeRef.current = setInterval(() => {
        const progress = youtubeEngine.progress();
        if (!progress?.playing) firstPlayingAt = null;
        else if (firstPlayingAt === null) firstPlayingAt = progress.seconds;
        else if (progress.seconds > firstPlayingAt + 0.5) {
          settleReturn();
          logPlayback(`retomada automática: deu certo (${Math.round(performance.now() - askedAt)} ms)`);
          playbackStarted('retomada automática');
          return;
        }
        if (performance.now() - askedAt < START_WATCH_MS) return;
        settleReturn();
        logPlayback(`retomada automática: sem som em ${START_WATCH_MS / 1000} s; mostrando ▶`);
        setIsPlaying(false);
        setPlaybackStatus((prev) => ({ ...prev, notice: BACKGROUND_NOTICE }));
      }, 250);
      // After the attempt is on record: a "playing" the player reports right away must not count by itself
      youtubeEngine.resume(from);
    };

    const onChange = () => {
      probes.splice(0).forEach(clearTimeout);
      if (document.visibilityState === 'hidden') {
        logPlayback(`ao sair do app — ${sessionState()}`);
        // If the page keeps running while away these lines appear; a gap means the system froze it
        [1500, 4000].forEach((ms) => probes.push(setTimeout(() => logPlayback(`${ms / 1000} s fora — ${sessionState()}`), ms)));
        // Left again before the last return was settled: the absence that stopped the track is still the one counted
        const unsettled = returnCheckRef.current !== null || resumeRef.current !== null;
        // Out again in the middle of an attempt: the player must not keep insisting while away
        if (resumeRef.current) youtubeEngine.abandonStart();
        settleReturn();
        wasPlaying = isPlayingRef.current;
        resumable = wasPlaying && activeEngineRef.current === 'fallback' && startWatchRef.current === null;
        if (!unsettled) absentSince = Date.now();
        leftTrackId = currentTrackRef.current?.id ?? '';
        leftVideoId = youtubeEngine.loadedVideoId();
        timeAtHide = currentTimeRef.current;
        hiddenAt = Date.now();
        logPlayback(`app em segundo plano (${wasPlaying ? 'tocando' : 'parado'}, motor ${activeEngineRef.current === 'fallback' ? 'YouTube' : 'áudio do navegador'})`);
        return;
      }
      if (!hiddenAt) return;
      const away = Math.round((Date.now() - hiddenAt) / 1000);
      const awayMs = Date.now() - absentSince;
      const timeAtShow = currentTimeRef.current;
      hiddenAt = 0;
      if (!wasPlaying) return;
      logPlayback(`ao voltar — ${sessionState()}`);
      logPlayback(`voltou ao app depois de ${away} s; a faixa avançou ${Math.round(timeAtShow - timeAtHide)} s enquanto estava fora`);
      // The player may take a moment to wake up: if the clock is still where it was, it was stopped
      settleReturn();
      returnCheckRef.current = setTimeout(() => {
        returnCheckRef.current = null;
        // A track still on its way to starting has its own watch: it decides, and nothing old is resumed over it
        if (startWatchRef.current !== null) return;
        if (isPlayingRef.current && Math.abs(currentTimeRef.current - timeAtShow) < 0.5) {
          logPlayback('a faixa parou enquanto o app estava fora: o sistema pausou o áudio');
          const sameAsLeft = currentTrackRef.current?.id === leftTrackId && youtubeEngine.loadedVideoId() === leftVideoId;
          // The end of the list being fetched is also a start on its way
          if (resumable && sameAsLeft && !autoplayBusyRef.current && activeEngineRef.current === 'fallback') {
            // The player's own position counts too: the page may have slept while the video went on
            const playedAway = Math.max(timeAtShow, youtubeEngine.progress()?.seconds ?? 0) - timeAtHide;
            if (awayMs > RESUME_WINDOW_MS) {
              logPlayback(`retomada automática: não tentada (fora ${Math.round(awayMs / 1000)} s, mais de 10 minutos)`);
            } else if (playedAway > EXIT_STOP_SECONDS) {
              logPlayback(`retomada automática: não tentada (a faixa seguiu tocando ${Math.round(playedAway)} s depois de sair)`);
            } else {
              resumeAfterReturn(awayMs, timeAtShow);
              return;
            }
          }
          setIsPlaying(false);
          setPlaybackStatus((prev) => ({ ...prev, notice: BACKGROUND_NOTICE }));
        }
      }, 1500);
    };

    // What the system does to the page while it is away shows in the report
    const onFreeze = () => logPlayback('o sistema congelou a página (freeze)');
    const onResume = () => logPlayback('a página voltou do congelamento (resume)');
    const onPageHide = () => logPlayback('pagehide');
    const onPageShow = () => logPlayback('pageshow');
    document.addEventListener('visibilitychange', onChange);
    document.addEventListener('freeze', onFreeze);
    document.addEventListener('resume', onResume);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onChange);
      document.removeEventListener('freeze', onFreeze);
      document.removeEventListener('resume', onResume);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      settleReturn();
      probes.splice(0).forEach(clearTimeout);
    };
  }, [clearStartWatch, playbackStarted, settleReturn]);

  // Save liked tracks (with metadata) to localStorage
  useEffect(() => {
    try {
      storage.setItem(LIKED_TRACKS_KEY, JSON.stringify(likedLibrary.tracks));
      storage.setItem(LIKED_IDS_KEY, JSON.stringify(likedLibrary.pendingIds));
    } catch {
      // quota or private mode fallback
    }
    emitUserDataChanged();
  }, [likedLibrary, storage]);

  // The account's favorites arrived (or changed on another device)
  useEffect(() => onUserDataApplied(() => setLikedLibrary(loadLikedLibrary(storage))), [storage]);

  // Handle track source resolution (Hybrid Engine logic - with Offline Cache priority)
  /**
   * `origin` 'tap': the person chose this track (it plays, even as a preview). 'queue': the queue moved on to it (next,
   * end of the previous one): a track with no video is passed over.
   */
  const loadAndPlayTrack = useCallback(async (track: Track, engineChoice: AudioEngineType, shouldPlay = true, origin: 'tap' | 'queue' = 'tap') => {
    const token = ++loadTokenRef.current;
    settleReturn();
    if (origin === 'tap') queueSkipsRef.current = { count: 0, quota: false };
    if (shouldPlay) {
      // The track playing until now stops with the tap, not after the search for the next video
      youtubeEngine.pause();
      logPlayback(`toque em "${track.title}" (catálogo: ${Math.round(track.duration)} s)`);
      expectPlayback('o toque', isLiveTrack(track) ? LIVE_WATCH_MS : START_WATCH_MS);
    }
    setPlaybackStatus((prev) => (prev.error || prev.notice ? { ...prev, error: undefined, notice: undefined } : prev));
    setIsBuffering(true);
    setVersionCount(0);
    setCurrentTrack(track);
    setDuration(track.duration);
    setCurrentTime(0);

    // 1. Full recording of a catalog track: find its YouTube video and play it in the headless engine
    let quotaExceeded = false;
    if (!track.sources.youtubeId && !track.sources.localUrl) {
      // No preview as a bridge: the button shows "loading" while the video is searched and the player starts it.
      // The preview is only for when there is no full track to play (no video found, daily quota used up)
      pauseAudio();
      const resolveStart = performance.now();
      const resolution = await resolveFullTrack(track);
      const found = resolution.videoIds;
      logPlayback(`vídeo resolvido em ${Math.round(performance.now() - resolveStart)} ms (${found.length} versão(ões)${resolution.quotaExceeded ? ', cota do dia acabada' : ''})`);
      quotaExceeded = resolution.quotaExceeded;
      if (quotaExceeded) quotaSpentDayRef.current = allowanceDay();
      if (loadTokenRef.current !== token) return;
      // The version the user picked before comes first, even when the search no longer returns it
      const ids = orderVersions(found, loadChoices(storage)[track.id]);
      if (ids.length > 0) {
        versionsRef.current = { trackId: track.id, ids, index: 0 };
        setVersionCount(ids.length);
        triggerFallbackEngine({ ...track, sources: { ...track.sources, youtubeId: ids[0] } }, shouldPlay);
        return;
      }
      // No video for a track the queue moved on to: pass over it (the person did not choose this one)
      if (origin === 'queue' && shouldPlay && skipQueueTrackWithoutVideo(quotaExceeded)) return;
    }

    // 2. Catalog preview (Deezer): direct audio URL, used when the full recording is unavailable
    if (await playPreview(track, shouldPlay, quotaExceeded ? QUOTA_NOTICE : undefined)) return;

    // 3. A track that already carries its YouTube video goes straight to the headless player
    if (track.sources.youtubeId) {
      if (audioRef.current) {
        pauseAudio();
        audioRef.current.src = '';
      }
      triggerFallbackEngine(track, shouldPlay);
      return;
    }

    // Direct localUrl fallback if explicitly configured
    if (track.sources.localUrl) {
      setActiveEngine('native');
      const streamUrl = track.sources.localUrl;
      setAudioStreamUrl(streamUrl);

      if (audioRef.current) {
        audioRef.current.src = streamUrl;
        // A podcast episode resumes where the person stopped, at their speed (the position is applied once the file
        // says how long it is: the iPhone ignores a seek before that)
        const audio = audioRef.current;
        const podcast = isPodcastTrack(track);
        audio.defaultPlaybackRate = podcast ? playbackSpeedRef.current : 1;
        audio.playbackRate = podcast ? playbackSpeedRef.current : 1;
        if (podcast) {
          setPlaybackStatus({ quality: 'Podcast', instanceUsed: track.podcast?.showTitle ?? 'Podcast' });
          const resumeAt = resumePosition(readProgress(storageRef.current)[track.id]);
          if (resumeAt > 0) {
            setCurrentTime(resumeAt);
            const seekToSaved = () => {
              if (audio.getAttribute('src') === streamUrl) audio.currentTime = resumeAt;
            };
            if (audio.readyState >= 1) seekToSaved();
            else audio.addEventListener('loadedmetadata', seekToSaved, { once: true });
            logPlayback(`episódio retomado em ${Math.round(resumeAt)} s`);
          }
        }
        if (shouldPlay) {
          audioRef.current.play().catch((err) => {
            console.warn('Native stream autoplay notice:', err);
          });
        }
      }
      setIsBuffering(false);
      return;
    }

    if (skipUnplayableTrack()) return;
    setPlaybackStatus({ error: 'Esta faixa não tem prévia disponível.' });
    setIsPlaying(false);
    setIsBuffering(false);
  }, [triggerFallbackEngine, playPreview, skipUnplayableTrack, skipQueueTrackWithoutVideo, storage, expectPlayback, settleReturn]);

  // When track finishes (Native audio listener)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onEnded = () => {
      // The silent clip that unlocks the element on a tap (every resume with the YouTube player active plays it) is not a track ending
      if (isUnlockClip(audio)) return;
      if (isLiveTrack(currentTrackRef.current)) {
        setIsPlaying(false);
        setPlaybackStatus({ error: 'A transmissão foi interrompida. Toque em reproduzir para sintonizar de novo.' });
        return;
      }
      const episode = currentTrackRef.current;
      if (episode && isPodcastTrack(episode)) {
        // Listened to the end: shown as played, and the next episode of the list follows
        saveProgress(storageRef.current, episode.id, episode.duration || audio.duration || 0, episode.duration || audio.duration || 0, Date.now(), episodeRefOf(episode));
        playNext();
        return;
      }
      if (repeatMode === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }
      playNextRef.current();
    };

    audio.addEventListener('ended', onEnded);
    return () => audio.removeEventListener('ended', onEnded);
  }, [repeatMode]);

  // Predictive Pre-Buffering & Cache Priming for Next Track in Queue
  useEffect(() => {
    if (!isPlaying || !queue.length) return;

    const nextIdx = getNextTrackIndex(currentIndex, queue.length, isShuffle, repeatMode);
    if (nextIdx >= 0 && nextIdx < queue.length && nextIdx !== currentIndex) {
      const nextTrack = queue[nextIdx];
      // Warm up browser audio stream cache if native
      if (nextTrack.sources.localUrl && !isPodcastTrack(nextTrack)) {
        const preloader = new Audio();
        preloader.preload = 'metadata';
        preloader.src = nextTrack.sources.localUrl;
      }
    }
  }, [currentIndex, queue, isShuffle, repeatMode, isPlaying]);

  // Hardware / Lock Screen: Media Session API Integration
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    try {
      const rawCover = currentTrack.coverUrl;
      let cover = '';
      if (rawCover) {
        try {
          cover = new URL(rawCover, window.location.href).href;
        } catch {
          cover = rawCover;
        }
      }

      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: cover
          ? [
              { src: cover, sizes: '192x192', type: 'image/jpeg' },
              { src: cover, sizes: '512x512', type: 'image/jpeg' }
            ]
          : []
      });

      navigator.mediaSession.setActionHandler('play', () => {
        mediaActionsRef.current?.togglePlayPause();
      });

      navigator.mediaSession.setActionHandler('pause', () => {
        mediaActionsRef.current?.togglePlayPause();
      });

      const live = isLiveTrack(currentTrack);

      navigator.mediaSession.setActionHandler('previoustrack', live ? null : () => {
        mediaActionsRef.current?.playPrevious();
      });

      navigator.mediaSession.setActionHandler('nexttrack', live ? null : () => {
        mediaActionsRef.current?.playNext();
      });

      navigator.mediaSession.setActionHandler('seekto', live ? null : (details) => {
        if (details.seekTime !== undefined && details.seekTime !== null) {
          mediaActionsRef.current?.seekTo(details.seekTime);
        }
      });

      const podcast = isPodcastTrack(currentTrack);
      navigator.mediaSession.setActionHandler('seekbackward', live ? null : (details) => {
        const offset = details.seekOffset || (podcast ? 15 : 10);
        mediaActionsRef.current?.seekTo(Math.max(0, currentTimeRef.current - offset));
      });

      navigator.mediaSession.setActionHandler('seekforward', live ? null : (details) => {
        const offset = details.seekOffset || (podcast ? 30 : 10);
        mediaActionsRef.current?.seekTo(Math.min(durationRef.current, currentTimeRef.current + offset));
      });
    } catch (e) {
      console.warn('MediaSession handler registration notice:', e);
    }
  }, [currentTrack]);

  // Synchronize Media Session Playback State (playing / paused) for Lock Screen / Control Center
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {}
  }, [isPlaying]);

  // Update Media Session Position State
  useEffect(() => {
    if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession) || !currentTrack) return;

    try {
      if (shownDuration > 0 && currentTime >= 0) {
        navigator.mediaSession.setPositionState({
          duration: shownDuration,
          playbackRate: isPlaying ? (playbackSpeedRef.current || 1.0) : 0.0,
          position: Math.min(currentTime, shownDuration)
        });
      }
    } catch {}
  }, [currentTime, shownDuration, isPlaying, currentTrack]);

  // What the player answered when its length was not believed (one line per track), for the report
  const loggedLengthRef = useRef('');
  useEffect(() => {
    if (shownDuration === duration || !currentTrack || loggedLengthRef.current === currentTrack.id) return;
    loggedLengthRef.current = currentTrack.id;
    logPlayback(`barra com a duração do catálogo (${Math.round(catalogSeconds)} s): o player respondeu ${Math.round(duration)} s`);
  }, [shownDuration, duration, catalogSeconds, currentTrack]);

  /**
   * What every tap that starts music must do before waiting for anything: let the audio element play (a silent clip),
   * so a track that arrives later may start on its own, and create the hidden YouTube player in the same tap (the
   * videos are loaded into it afterwards, with no new frame).
   */
  const primeInTap = useCallback((track?: Track | null) => {
    unlockAudioElement(audioRef.current);
    youtubeEngine.prime();
    // A track whose video is not known yet is found only after the tap: the frame is released now, while the tap counts
    // (`null`: a live station, which does not use the YouTube player; a known video loads inside the tap anyway)
    if (track === null) return;
    if (track && (track.sources.youtubeId || track.sources.localUrl || knownVideoIds(track.id)?.length)) return;
    youtubeEngine.unlockPlayback();
  }, []);

  // Main playback controls
  const playTrack = useCallback((track: Track, customQueue?: Track[], source?: QueueSource) => {
    primeInTap(track);

    if (customQueue) {
      setRadioStation(null);
      queueSourceRef.current = source ?? null;
      setQueue(customQueue);
      const foundIdx = customQueue.findIndex((t) => t.id === track.id);
      setCurrentIndex(foundIdx >= 0 ? foundIdx : 0);
    } else {
      const foundIdx = queue.findIndex((t) => t.id === track.id);
      if (foundIdx >= 0) {
        setCurrentIndex(foundIdx);
      }
    }
    loadAndPlayTrack(track, preferredEngine, true);
  }, [queue, preferredEngine, loadAndPlayTrack, primeInTap]);

  const togglePlayPause = useCallback(() => {
    settleReturn();
    // `null`: resuming (or starting the first queued track, which `playTrack` primes itself) must not release the frame with the
    // reserve video: the loaded video is the one to resume, and a muted reserve start left it silent and never "started"
    if (!currentTrack || !isPlaying) primeInTap(null);
    if (!currentTrack) {
      if (queue.length > 0) {
        playTrack(queue[0]);
      }
      return;
    }

    if (activeEngine === 'fallback' || (currentTrack && currentTrack.sources.youtubeId && !audioStreamUrl.startsWith('http') && !audioStreamUrl.startsWith('blob'))) {
      // This tap is what lets the hidden YouTube player start: the notice that asked for it goes away
      if (isPlaying) clearStartWatch();
      else {
        setPlaybackStatus((prev) => (prev.notice === TAP_NOTICE || prev.notice === BACKGROUND_NOTICE ? { ...prev, notice: undefined } : prev));
        logPlayback('toque em ▶ (retomar)');
        expectPlayback('retomar');
      }
      setIsPlaying((prev) => !prev);
      return;
    }

    if (audioRef.current) {
      if (isPlaying) {
        clearStartWatch();
        pauseAudio();
        setIsPlaying(false);
      } else {
        logPlayback('toque em ▶ (retomar)');
        expectPlayback('retomar');
        // Live: whatever was buffered while paused is old, so tune in again
        if (currentTrack.sources.localUrl && (isLiveTrack(currentTrack) || !audioRef.current.src)) {
          audioRef.current.src = currentTrack.sources.localUrl;
        }
        audioRef.current.play().then(() => {
          setIsPlaying(true);
        }).catch((err) => {
          console.warn('Autoplay handled, activating playback state:', err);
          setIsPlaying(true);
        });
      }
    }
  }, [currentTrack, activeEngine, audioStreamUrl, isPlaying, queue, playTrack, clearStartWatch, expectPlayback, primeInTap, settleReturn]);

  // Asks the station for another shuffle and adds what was not heard recently; resolves with what was added
  const refillRadio = useCallback(async (): Promise<Track[]> => {
    if (!radioStation || radioRefillingRef.current) return [];
    radioRefillingRef.current = true;
    try {
      const incoming = await fetchRadioBatch(radioStation);
      const added = pickRadioRefill(queueRef.current, incoming);
      if (added.length > 0) {
        queueRef.current = [...queueRef.current, ...added];
        setQueue(queueRef.current);
      }
      return added;
    } catch (err) {
      console.warn('Radio refill notice:', err);
      return [];
    } finally {
      radioRefillingRef.current = false;
    }
  }, [radioStation]);

  // Keeps the radio ahead of the listener
  useEffect(() => {
    if (radioStation && needsRadioRefill(queue.length, currentIndex)) void refillRadio();
  }, [radioStation, queue.length, currentIndex, refillRadio]);

  // Fetches the next page of the list the queue came from; resolves with the tracks that were added
  const loadMoreQueue = useCallback(async (): Promise<Track[]> => {
    if (queueMoreBusyRef.current) return [];
    queueMoreBusyRef.current = true;
    const source = queueSourceRef.current;
    try {
      for (let attempt = 0; source && source.nextIndex !== null && attempt < MAX_EMPTY_PAGES; attempt++) {
        const page = await source.load(source.nextIndex);
        // The user may have started something else meanwhile
        if (queueSourceRef.current !== source) return [];
        source.nextIndex = page.nextIndex;
        const added = newTracks(queueRef.current, page.tracks);
        if (added.length > 0) {
          queueRef.current = [...queueRef.current, ...added];
          setQueue(queueRef.current);
          return added;
        }
      }
      return [];
    } catch (err) {
      console.warn('Queue extension notice:', err);
      return [];
    } finally {
      queueMoreBusyRef.current = false;
    }
  }, []);

  // Keeps an ordinary list ahead of the listener, so playback does not stop at the end of what was loaded
  useEffect(() => {
    if (!radioStation && needsMoreTracks(queue.length, currentIndex, queueSourceRef.current?.nextIndex ?? null)) {
      void loadMoreQueue();
    }
  }, [radioStation, queue.length, currentIndex, loadMoreQueue]);

  const startLiveRadio = useCallback((station: LiveStation) => {
    primeInTap(null);
    const track = liveStationToTrack(station);
    // A live broadcast is not a queue: no radio mode, no list around it
    setRadioStation(null);
    queueRef.current = [track];
    setQueue([track]);
    setCurrentIndex(0);
    loadAndPlayTrack(track, preferredEngine, true);
  }, [preferredEngine, loadAndPlayTrack, primeInTap]);

  const startRadio = useCallback(async (station: RadioStation): Promise<boolean> => {
    // Inside the tap, before the network wait for the station's tracks
    primeInTap();

    try {
      const batch = await fetchRadioBatch(station);
      if (batch.length === 0) return false;
      radioRefillingRef.current = false;
      queueRef.current = batch;
      setRadioStation(station);
      setQueue(batch);
      setCurrentIndex(0);
      loadAndPlayTrack(batch[0], preferredEngine, true);
      return true;
    } catch (err) {
      console.warn('Radio start notice:', err);
      return false;
    }
  }, [preferredEngine, loadAndPlayTrack, primeInTap]);

  const playNext = useCallback(() => {
    if (isLiveTrack(currentTrackRef.current)) return;
    if (isPodcastTrack(currentTrackRef.current)) {
      // Episodes follow the list in the order the person chose: no shuffle, no repeat, no wrapping around at the end
      const nextIdx = currentIndex + 1;
      if (nextIdx < queue.length) {
        setCurrentIndex(nextIdx);
        loadAndPlayTrack(queue[nextIdx], preferredEngine, true, 'tap');
      } else {
        setIsPlaying(false);
        setIsBuffering(false);
      }
      return;
    }
    if (radioStation) {
      // A radio has no shuffle or end: it moves on, asking for more when the queue runs dry
      const nextIdx = repeatMode === 'one' ? currentIndex : currentIndex + 1;
      if (nextIdx < queue.length) {
        setCurrentIndex(nextIdx);
        loadAndPlayTrack(queue[nextIdx], preferredEngine, true, 'queue');
      } else {
        void refillRadio().then((added) => {
          if (added.length === 0) {
            setIsPlaying(false);
            return;
          }
          setCurrentIndex(nextIdx);
          loadAndPlayTrack(added[0], preferredEngine, true, 'queue');
        });
      }
      return;
    }

    const advance = () => {
      const atFiniteEnd = repeatMode === 'off' && currentIndex >= queue.length - 1 && (!isShuffle || queue.length <= 1);
      let nextIdx = atFiniteEnd ? -1 : getNextTrackIndex(currentIndex, queue.length, isShuffle, repeatMode);
      // With the allowance of new tracks spent, the next one is the next whose video is already known (when the order is the list's own)
      if (quotaSpentDayRef.current === allowanceDay() && !isShuffle && repeatMode !== 'one' && nextIdx >= 0) {
        const known = nextKnownIndex(queue, currentIndex, (track) => Boolean(track.sources.youtubeId || track.sources.localUrl || knownVideoIds(track.id)?.length));
        if (known >= 0) {
          if (known > nextIdx) queueSkipsRef.current = { count: queueSkipsRef.current.count + (known - nextIdx), quota: true };
          nextIdx = known;
        }
      }
      if (nextIdx >= 0 && nextIdx < queue.length) {
        setCurrentIndex(nextIdx);
        loadAndPlayTrack(queue[nextIdx], preferredEngine, true, 'queue');
        return;
      }

      const seedTrack = currentTrackRef.current;
      if (atFiniteEnd && autoplayEnabledRef.current && seedTrack && queueSkipsRef.current.count === 0 && !autoplayBusyRef.current) {
        autoplayBusyRef.current = true;
        const tokenSnapshot = loadTokenRef.current;
        const startQueue = queueRef.current;
        const startTrackId = seedTrack.id;
        setIsBuffering(true);
        void fetchAutoplayTracks(seedTrack, startQueue)
          .then((added) => {
            if (
              loadTokenRef.current !== tokenSnapshot ||
              radioStationRef.current ||
              queueRef.current !== startQueue ||
              currentTrackRef.current?.id !== startTrackId
            ) {
              return;
            }
            if (added.length === 0) {
              setIsPlaying(false);
              setIsBuffering(false);
              return;
            }
            const nextQueue = [...startQueue, ...added];
            queueRef.current = nextQueue;
            setQueue(nextQueue);
            setCurrentIndex(startQueue.length);
            loadAndPlayTrack(added[0], preferredEngine, true, 'queue');
            flashNotice('Continuando com músicas parecidas.');
          })
          .catch(() => {
            if (loadTokenRef.current === tokenSnapshot) {
              setIsPlaying(false);
              setIsBuffering(false);
            }
          })
          .finally(() => {
            autoplayBusyRef.current = false;
          });
        return;
      }

      setIsPlaying(false);
      setIsBuffering(false);
      // The rest of the list was passed over for having no video: say so instead of stopping in silence
      if (queueSkipsRef.current.count > 0) {
        const notice = skipNotice(queueSkipsRef.current.count, queueSkipsRef.current.quota);
        queueSkipsRef.current = { count: 0, quota: false };
        if (notice) flashNotice(notice);
      }
    };

    // At the end of what is loaded, but the list has more: fetch it instead of stopping or looping back
    const atLoadedEnd = currentIndex >= queue.length - 1 && !isShuffle && repeatMode !== 'one';
    if (atLoadedEnd && queueSourceRef.current?.nextIndex != null) {
      void loadMoreQueue().then((added) => {
        if (added.length === 0) {
          advance();
          return;
        }
        setCurrentIndex(currentIndex + 1);
        loadAndPlayTrack(added[0], preferredEngine, true, 'queue');
      });
      return;
    }
    advance();
  }, [radioStation, refillRadio, loadMoreQueue, currentIndex, queue, isShuffle, repeatMode, preferredEngine, loadAndPlayTrack, flashNotice]);

  playNextRef.current = playNext;

  const playPrevious = useCallback(() => {
    if (isLiveTrack(currentTrackRef.current)) return;
    if (currentTimeRef.current > 4) {
      // Through the ref: this callback does not change with `activeEngine`, whose latest value seekTo needs
      mediaActionsRef.current?.seekTo(0);
      return;
    }
    if (isPodcastTrack(currentTrackRef.current)) {
      // The episode before in the list; at the first one there is nothing before, so it starts over
      if (currentIndex > 0) {
        setCurrentIndex(currentIndex - 1);
        loadAndPlayTrack(queue[currentIndex - 1], preferredEngine, true, 'tap');
      } else {
        mediaActionsRef.current?.seekTo(0);
      }
      return;
    }
    const prevIdx = getPreviousTrackIndex(currentIndex, queue.length);
    if (prevIdx >= 0 && prevIdx < queue.length) {
      setCurrentIndex(prevIdx);
      loadAndPlayTrack(queue[prevIdx], preferredEngine, true, 'queue');
    }
  }, [currentIndex, queue, preferredEngine, loadAndPlayTrack]);

  const seekTo = useCallback((seconds: number) => {
    if (isLiveTrack(currentTrackRef.current)) return;
    const target = Math.max(0, Math.min(seconds, durationRef.current));
    setCurrentTime(target);
    if (audioRef.current && activeEngine !== 'fallback') {
      audioRef.current.currentTime = target;
    }
    if (activeEngine === 'fallback') {
      setUserSeekRequest(target);
    }
  }, [activeEngine]);

  const skipBy = useCallback((seconds: number) => {
    mediaActionsRef.current?.seekTo(currentTimeRef.current + seconds);
  }, []);

  const cycleSpeed = useCallback(() => {
    const speed = nextSpeed(playbackSpeedRef.current);
    setPlaybackSpeed(speed);
    saveSpeed(typeof localStorage === 'undefined' ? null : localStorage, speed);
    if (audioRef.current && isPodcastTrack(currentTrackRef.current)) {
      audioRef.current.defaultPlaybackRate = speed;
      audioRef.current.playbackRate = speed;
    }
  }, []);

  mediaActionsRef.current = { togglePlayPause, playNext, playPrevious, seekTo };

  const updatePlaybackTime = useCallback((seconds: number) => {
    if (seconds > 0.5) radioSkipsRef.current = 0;
    setCurrentTime(seconds);
    playedCounterRef.current?.tick(currentTrackRef.current, seconds);
    // The YouTube player's clock moving is the proof that it plays
    if (seconds > 0.3 && startWatchRef.current) playbackStarted('player do YouTube');
  }, [playbackStarted]);

  // The headless YouTube player failed (embedding blocked, unavailable video): use the preview if any
  /** The track and video that already got their one second chance after a passing player error (code 5). */
  const sameVideoRetryRef = useRef('');
  const handleFallbackError = useCallback((code?: number) => {
    // Coming back to the app and not settled yet: whatever is tried next still has to end in sound or in ▶ (INV-PLAY-29)
    const returning = returnCheckRef.current !== null || resumeRef.current !== null;
    settleReturn();
    const awaitOutcome = () => {
      if (returning) expectPlayback('a retomada', START_WATCH_MS, true, BACKGROUND_NOTICE);
    };
    const track = currentTrackRef.current;
    const versions = versionsRef.current;
    const failure = classifyYouTubeError(code);
    const knownVersions = Boolean(track && versions.trackId === track.id);
    const videoId = knownVersions ? versions.ids[versions.index] : undefined;
    logPlayback(`o YouTube recusou o vídeo${videoId ? ` ${videoId}` : ''}: erro ${code ?? '?'} — ${failure.description}`);

    // A hiccup of the player: the same video once more, and the video keeps its place in the shared cache
    if (failure.retrySame && track && videoId && sameVideoRetryRef.current !== `${track.id}:${videoId}`) {
      sameVideoRetryRef.current = `${track.id}:${videoId}`;
      logPlayback('tentando o mesmo vídeo mais uma vez');
      triggerFallbackEngine({ ...track, sources: { ...track.sources, youtubeId: videoId } }, true);
      awaitOutcome();
      return;
    }
    if (failure.tryOtherVersions && track && knownVersions && versions.index + 1 < versions.ids.length) {
      // This video would not play (embedding blocked, removed): the next candidate, until they run out
      if (failure.denounce) reportBrokenVideo(track, versions.ids[versions.index]);
      const index = versions.index + 1;
      versionsRef.current = { ...versions, index };
      logPlayback(`próxima versão (${index + 1} de ${versions.ids.length})`);
      triggerFallbackEngine({ ...track, sources: { ...track.sources, youtubeId: versions.ids[index] } }, true);
      awaitOutcome();
      return;
    }
    if (failure.denounce && track && videoId) reportBrokenVideo(track, videoId);
    if (track?.sources.previewUrl) {
      awaitOutcome();
      // A refused preview ends like a loaded one: while the outcome is awaited the button must not say "playing"
      void playPreview(track, true).then(() => {
        if (startWatchRef.current && watchNoticeRef.current === BACKGROUND_NOTICE) setIsBuffering(true);
      });
      return;
    }
    if (skipUnplayableTrack()) return;
    setIsPlaying(false);
    setIsBuffering(false);
    setPlaybackStatus({ error: failure.kind === 'not-loaded' ? 'O player do YouTube não carregou. Confira a conexão e toque em reproduzir.' : 'Não foi possível reproduzir esta faixa.' });
  }, [playPreview, triggerFallbackEngine, skipUnplayableTrack, settleReturn, expectPlayback]);

  // "Outra versão": the next video found for this track (wrapping around), remembered as the user's choice
  const switchVersion = useCallback(() => {
    const track = currentTrackRef.current;
    const versions = versionsRef.current;
    if (!track || versions.trackId !== track.id || versions.ids.length < 2) return;

    const index = nextVersionIndex(versions.index, versions.ids.length);
    versionsRef.current = { ...versions, index };
    triggerFallbackEngine({ ...track, sources: { ...track.sources, youtubeId: versions.ids[index] } }, true);
    rememberChoice(storage, track.id, versions.ids[index]);
    emitUserDataChanged();
    flashNotice(`Tocando outra versão (${index + 1} de ${versions.ids.length}).`);
  }, [triggerFallbackEngine, storage, flashNotice]);

  const moveQueueTrack = useCallback((from: number, to: number) => {
    const next = moveQueueItem(queueRef.current, from, to, currentIndex + 1);
    if (next === queueRef.current) return;
    // The ref first: a radio refill reads it before the next render
    queueRef.current = [...next];
    setQueue(queueRef.current);
  }, [currentIndex]);

  const removeFromQueue = useCallback((index: number) => {
    const next = [...queueRef.current];
    if (index < 0 || index >= next.length) return;
    next.splice(index, 1);
    queueRef.current = next;
    setQueue(next);
    if (index < currentIndex) {
      setCurrentIndex((c) => Math.max(0, c - 1));
    }
  }, [currentIndex]);

  const addNextToQueue = useCallback((track: Track) => {
    if (!currentTrackRef.current) {
      playTrack(track);
      return;
    }
    const next = queueWithNext(queueRef.current, currentIndex, track);
    queueRef.current = next;
    setQueue(next);
  }, [currentIndex, playTrack]);

  const addToQueue = useCallback((track: Track) => {
    if (!currentTrackRef.current) {
      playTrack(track);
      return;
    }
    const next = queueWithAppended(queueRef.current, track);
    queueRef.current = next;
    setQueue(next);
  }, [playTrack]);

  const markWrongVersion = useCallback(async () => {
    const track = currentTrackRef.current;
    const versions = versionsRef.current;
    if (!track || isLiveTrack(track) || versions.trackId !== track.id) return;
    const wrong = versions.ids[versions.index];
    if (!wrong) return;
    logPlayback(`"não é esta música" em "${track.title}" (vídeo ${wrong})`);
    // Out of the shared cache and this device's, so neither plays it again
    reportBrokenVideo(track, wrong);
    let others = versions.ids.filter((id) => id !== wrong);
    if (others.length === 0) {
      setIsBuffering(true);
      others = await searchOtherVersion(track, wrong);
      if (currentTrackRef.current?.id !== track.id) return;
    }
    if (others.length === 0) {
      setIsBuffering(false);
      flashNotice('Não encontrei outra versão desta faixa.');
      logPlayback('nenhuma outra versão encontrada');
      return;
    }
    versionsRef.current = { trackId: track.id, ids: others, index: 0 };
    setVersionCount(others.length);
    triggerFallbackEngine({ ...track, sources: { ...track.sources, youtubeId: others[0] } }, true);
    rememberChoice(storage, track.id, others[0]);
    emitUserDataChanged();
  }, [triggerFallbackEngine, storage, flashNotice]);

  const clearUserSeekRequest = useCallback(() => {
    setUserSeekRequest(null);
  }, []);

  const setVolume = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
    if (clamped === 0) {
      setIsMuted(true);
    } else {
      setIsMuted(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    if (isMuted) {
      setIsMuted(false);
      if (audioRef.current) audioRef.current.volume = volume || 0.85;
    } else {
      setIsMuted(true);
      if (audioRef.current) audioRef.current.volume = 0;
    }
  }, [isMuted, volume]);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => !prev);
  }, []);

  const toggleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  const setPreferredEngine = useCallback((engine: AudioEngineType) => {
    setPreferredEngineState(engine);
    if (currentTrack) {
      loadAndPlayTrack(currentTrack, engine, isPlaying);
    }
  }, [currentTrack, isPlaying, loadAndPlayTrack]);

  const switchEngineManually = useCallback(async (engine: AudioEngineType) => {
    setPreferredEngineState(engine);
    if (currentTrack) {
      await loadAndPlayTrack(currentTrack, engine, isPlaying);
    }
  }, [currentTrack, isPlaying, loadAndPlayTrack]);

  const toggleExpanded = useCallback((open?: boolean) => {
    setIsExpanded((prev) => (open !== undefined ? open : !prev));
  }, []);

  const toggleLike = useCallback((track: Track) => {
    setLikedLibrary((prev) => toggleLikedTrack(prev, track));
  }, []);

  const hydrateLikedTracks = useCallback((tracks: Track[]) => {
    setLikedLibrary((prev) => hydrateLikedLibrary(prev, tracks));
  }, []);

  const isLiked = useCallback((trackId: string) => {
    return likedTrackIds.includes(trackId);
  }, [likedTrackIds]);

  // The playback clock ticks several times a second: it lives in its own context so that only the components
  // showing it (the full-screen player) render on every tick, and not every list that reads `useAudio()`.
  const playbackTime = useMemo(() => ({ currentTime, duration: shownDuration }), [currentTime, shownDuration]);

  const engineStarted = useCallback(() => {
    // While resuming, "playing" is not proof: the player may be paused again at once. The clock decides (INV-PLAY-29)
    if (resumeRef.current) return;
    playbackStarted('player do YouTube');
  }, [playbackStarted]);

  const audioValue = useMemo(
    () => ({
      currentTrack,
      queue,
      currentIndex,
      isPlaying,
      volume,
      isMuted,
      isShuffle,
      repeatMode,
      autoplayEnabled,
      toggleAutoplay,
      activeEngine,
      preferredEngine,
      isBuffering,
      isExpanded,
      playbackStatus,
      audioStreamUrl,
      likedTrackIds,
      likedTracks: likedLibrary.tracks,
      userSeekRequest,
      playTrack,
      togglePlayPause,
      playNext,
      playPrevious,
      seekTo,
      updatePlaybackTime,
      setDuration,
      clearUserSeekRequest,
      handleFallbackError,
      engineStarted,
      engineReady,
      engineLoadId,
      setVolume,
      toggleMute,
      toggleShuffle,
      toggleRepeat,
      setPreferredEngine,
      versionCount,
      switchVersion,
      markWrongVersion,
      moveQueueTrack,
      removeFromQueue,
      sleepTimerMinutes,
      remainingSleepSeconds,
      setSleepTimer,
      addNextToQueue,
      addToQueue,
      playbackSpeed,
      cycleSpeed,
      skipBy,
      toggleExpanded,
      radioStation,
      startRadio,
      isLive,
      startLiveRadio,
      toggleLike,
      hydrateLikedTracks,
      isLiked,
      switchEngineManually,
    }),
    [
      currentTrack,
      queue,
      currentIndex,
      isPlaying,
      volume,
      isMuted,
      isShuffle,
      repeatMode,
      autoplayEnabled,
      toggleAutoplay,
      activeEngine,
      preferredEngine,
      isBuffering,
      isExpanded,
      playbackStatus,
      audioStreamUrl,
      likedTrackIds,
      likedLibrary.tracks,
      userSeekRequest,
      playTrack,
      togglePlayPause,
      playNext,
      playPrevious,
      seekTo,
      updatePlaybackTime,
      setDuration,
      clearUserSeekRequest,
      handleFallbackError,
      engineStarted,
      engineReady,
      engineLoadId,
      setVolume,
      toggleMute,
      toggleShuffle,
      toggleRepeat,
      setPreferredEngine,
      versionCount,
      switchVersion,
      markWrongVersion,
      moveQueueTrack,
      removeFromQueue,
      sleepTimerMinutes,
      remainingSleepSeconds,
      setSleepTimer,
      addNextToQueue,
      addToQueue,
      playbackSpeed,
      cycleSpeed,
      skipBy,
      toggleExpanded,
      radioStation,
      startRadio,
      isLive,
      startLiveRadio,
      toggleLike,
      hydrateLikedTracks,
      isLiked,
      switchEngineManually
    ]
  );

  return (
    <PlaybackTimeContext.Provider value={playbackTime}>
      <AudioContext.Provider value={audioValue}>{children}</AudioContext.Provider>
    </PlaybackTimeContext.Provider>
  );
};

export const useAudio = () => {
  const context = useContext(AudioContext);
  if (!context) {
    throw new Error('useAudio must be used within an AudioProvider');
  }
  return context;
};

/** The playback clock (position and length, in seconds). Changes several times a second: use it only where it is shown. */
export const usePlaybackTime = () => useContext(PlaybackTimeContext);
