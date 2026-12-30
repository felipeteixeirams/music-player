/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { AudioProvider, useAudio } from './context/AudioContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PlaylistsProvider, usePlaylists } from './context/PlaylistsContext';
import { NotificationsProvider, useNotifications } from './context/NotificationsContext';
import { AddToPlaylistSheet } from './components/AddToPlaylistSheet';
import { SmartPlaylistSheet } from './components/SmartPlaylistSheet';
import { SpotifyImportSheet } from './components/SpotifyImportSheet';
import { TopBar } from './components/TopBar';
import { RecentSearches, SearchSuggestions, SUGGEST_MIN_LENGTH, useSuggestions } from './components/SearchSuggestions';
import { addRecent, albumItem, createSearchCache, discardLegacyTerms, loadRecent, removeRecent, saveRecent, type RecentItem } from './utils/recentSearches';
import { CategoryTiles } from './components/CategoryTiles';
import { SettingsMenu } from './components/SettingsMenu';
import { TrackCarousel } from './components/TrackCarousel';
import { TrackList } from './components/TrackList';
import { MiniPlayer } from './components/MiniPlayer';
import { ExpandedPlayer } from './components/ExpandedPlayer';
import { HeadlessPlayerFallback } from './components/HeadlessPlayerFallback';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CacheSettingsModal } from './components/CacheSettingsModal';
import { BottomNavBar, type AppTab } from './components/BottomNavBar';
import { SideNavBar } from './components/SideNavBar';
import { RadioView } from './components/RadioView';
import { PlaybackNotice } from './components/PlaybackNotice';
import { LibraryScreen } from './components/LibraryScreen';
import { purgeLegacyDownloads } from './utils/legacyDownloads';
import { formatAge, loadSavedFeed, saveFeed } from './utils/feedCache';
import { libraryParent, libraryTitle, type LibraryView } from './utils/library';
import { UpdateBanner } from './components/UpdateBanner';
import { useScrollChrome } from './hooks/useScrollChrome';
import { usePlayHistory } from './hooks/usePlayHistory';
import type { QueueSource } from './utils/queueSource';
import { youtubeEngine } from './utils/youtubeEngine';
import { startStallWatch } from './utils/stallWatch';
import { CATEGORIES, getCategoryById } from './data/musicCatalog';
import { Globe, Loader2, AlertCircle, WifiOff } from 'lucide-react';
import { FeedResponse, Track } from './types/music';
import { usePagedTracks } from './hooks/usePagedTracks';
import { fetchArtistSearch, fetchCategoryPage, fetchFeed, fetchSearchPage } from './utils/catalogClient';
import { scrollToTop } from './utils/smoothScroll';
import { PersonalCards } from './components/PersonalCards';
import { MixScreen } from './components/MixScreen';
import { PlayShuffleButtons } from './components/PlayShuffleButtons';
import { usePersonalMixes } from './hooks/usePersonalMixes';
import type { MixKind } from './utils/personalMixes';
import { ArtistScreen } from './components/ArtistScreen';
import { AlbumScreen } from './components/AlbumScreen';
import type { AlbumSummary, ArtistSummary } from './types/music';
import { RemoteImage } from './components/RemoteImage';
import { PodcastsHome } from './components/PodcastsHome';
import { PodcastScreen } from './components/PodcastScreen';
import { fetchPodcastSearch } from './utils/podcastClient';
import type { PodcastShowSummary } from './types/music';
import { HistoricCdsRow } from './components/HistoricCdsRow';
import { useHistoricMatches } from './hooks/useHistoricMatches';
import { useTvMode } from './hooks/useTvMode';
import { focusCurrentMenuItem, installRemoteNavigation, isRemoteDevice, revealCursor } from './utils/tvRemote';

/** How many tracks of each collection go into the mixed list on the home screen. */
const MIX_TRACKS_PER_CATEGORY = 2;

/** Where playback goes on after the loaded part of a collection or of a search. */
const categorySource = (categoryId: string, nextIndex: number): QueueSource => ({
  nextIndex,
  load: (index) => fetchCategoryPage(categoryId, index)
});
const searchSource = (query: string, nextIndex: number): QueueSource => ({
  nextIndex,
  load: (index) => fetchSearchPage(query, index)
});

const MusicAppContent: React.FC = () => {
  const {
    playTrack,
    likedTracks,
    hydrateLikedTracks,
    currentTrack,
    isExpanded,
    toggleExpanded,
    togglePlayPause,
    playNext,
    playPrevious
  } = useAudio();
  const { compact, expand } = useScrollChrome();
  const { isWidescreen } = useTvMode();
  const { playlists, shared } = usePlaylists();
  const { unread: unreadNotices, status: noticesStatus } = useNotifications();
  const { recent: recentTracks, entries: historyEntries, clear: clearHistory } = usePlayHistory();
  const { storage } = useAuth();

  // The home opens with the last feed saved on this device while the fresh one is fetched, and keeps it
  // (with a notice) if the fresh one cannot be had: no network, or the catalog is down
  const [savedFeed] = useState(() => loadSavedFeed(localStorage));
  const [feed, setFeed] = useState<FeedResponse | null>(savedFeed?.feed ?? null);
  const [feedSavedAt, setFeedSavedAt] = useState<number | null>(savedFeed?.savedAt ?? null);
  const [isFeedStale, setIsFeedStale] = useState<boolean>(false);
  const feedRef = useRef<FeedResponse | null>(feed);
  feedRef.current = feed;
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedAttempt, setFeedAttempt] = useState<number>(0);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedMixId, setSelectedMixId] = useState<MixKind | null>(null);
  const personalMixes = usePersonalMixes({ entries: historyEntries, liked: likedTracks, feed: feed?.categories, storage });
  const activeMix = selectedMixId ? personalMixes.find((mix) => mix.id === selectedMixId) ?? null : null;
  const [searchQuery, setSearchQuery] = useState<string>('');
  // True from the focus of the search box until "Cancelar" (INV-SEARCH-01)
  const [searchActive, setSearchActive] = useState(false);
  // One request per text, shared by the list shown while typing and by the results of Enter (INV-SEARCH-03)
  const [searchCache] = useState(() => createSearchCache({
    page: (query, signal) => fetchSearchPage(query, 0, signal),
    artists: fetchArtistSearch,
    podcasts: fetchPodcastSearch
  }));
  // Each submit starts a new search, even for the same words
  const [submittedSearch, setSubmittedSearch] = useState<{ query: string; id: number } | null>(null);
  const [isCacheSettingsOpen, setIsCacheSettingsOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  // Where the user is inside the Library tab (null: its menu of sections)
  const [libraryView, setLibraryView] = useState<LibraryView | null>(null);
  // The notice box was opened by the bell of the home screen, so its way back leads home
  const [noticesFromHome, setNoticesFromHome] = useState(false);
  // Podcasts open from the Search tab: their search, or a show (reached from there or from the search results)
  const [podcastView, setPodcastView] = useState<{ kind: 'home' } | { kind: 'show'; show: PodcastShowSummary; from: 'home' | 'search' | 'library' } | null>(null);

  // Register service worker on mount
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => console.log('AuraStream Service Worker registered:', reg.scope))
        .catch((err) => console.warn('Service Worker registration note:', err));
    }
  }, []);

  // The old "download the preview" feature is gone: take what it left on the device away, once
  useEffect(() => {
    void purgeLegacyDownloads();
  }, []);

  // Have the hidden YouTube player ready before the first tap: a tap is only accepted by the iPhone for a call made
  // right away, and a player still loading at the tap answers too late. It starts as the app opens (a report from a
  // device showed a tap one second after launch finding the player not yet made: the script and the frame take about a
  // second to be ready)
  useEffect(() => {
    startStallWatch();
    youtubeEngine.preload();
    youtubeEngine.prime('abertura');
  }, []);

  // First page of every collection, from the backend, on boot (and on retry)
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingFeed(true);
    setFeedError(null);

    fetchFeed(controller.signal)
      .then((data) => {
        setFeed(data);
        saveFeed(localStorage, data);
        setFeedSavedAt(Date.now());
        setIsFeedStale(false);
        setIsLoadingFeed(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        console.warn('Erro ao carregar as coleções:', err);
        if (feedRef.current) setIsFeedStale(true);
        else setFeedError(err?.message || 'Não foi possível carregar as coleções agora.');
        setIsLoadingFeed(false);
      });

    return () => controller.abort();
  }, [feedAttempt]);

  const handleSelectTab = (tab: AppTab) => {
    // Tapping the tab already open, at its first screen: the page rolls back to the top (nothing is reloaded)
    const atTabRoot = tab === activeTab && !selectedCategoryId && !activeMix && artistStack.length === 0 && !selectedAlbum && !libraryView && !podcastView;
    if (atTabRoot) scrollToTop();
    setActiveTab(tab);
    // Each tab opens at its own first screen, not inside a collection left open elsewhere
    setSelectedCategoryId(null);
    setSelectedMixId(null);
    setArtistStack([]);
    setSelectedAlbum(null);
    setPodcastView(null);
    // Tapping Library again goes back to its menu
    setLibraryView(null);
    setNoticesFromHome(false);
    // The search ends with its screen
    if (tab !== 'search') endSearch();
  };

  // Collection open on screen, if any
  const activeCategoryId = selectedCategoryId && getCategoryById(selectedCategoryId) ? selectedCategoryId : null;
  const activeCategory = activeCategoryId ? getCategoryById(activeCategoryId) : undefined;

  // The collection being viewed, loaded page by page; it starts from the page the home feed already brought
  const categoryList = usePagedTracks(
    activeCategoryId ? `category:${activeCategoryId}` : null,
    (index, signal) => fetchCategoryPage(activeCategoryId as string, index, signal),
    activeCategoryId ? feed?.categories[activeCategoryId] : undefined
  );

  // Online search results, loaded page by page
  const onlineSearch = usePagedTracks(
    submittedSearch ? `search:${submittedSearch.id}:${submittedSearch.query}` : null,
    (index, signal) => (index === 0 ? searchCache.get(submittedSearch!.query).page : fetchSearchPage(submittedSearch!.query, index, signal))
  );

  // Artists matching the submitted search, and the artist page open on top of it
  const [searchArtists, setSearchArtists] = useState<ArtistSummary[]>([]);
  // Artists opened one from another (related artists): going back pops one
  const [artistStack, setArtistStack] = useState<ArtistSummary[]>([]);
  const selectedArtist = artistStack[artistStack.length - 1] ?? null;
  const [selectedAlbum, setSelectedAlbum] = useState<AlbumSummary | null>(null);
  const [searchPodcasts, setSearchPodcasts] = useState<PodcastShowSummary[]>([]);
  const [recentItems, setRecentItems] = useState<RecentItem[]>(() => loadRecent(storage));
  useEffect(() => setRecentItems(loadRecent(storage)), [storage]);
  useEffect(() => discardLegacyTerms(localStorage), []);

  // What is opened or played from the search (INV-SEARCH-06)
  const changeRecent = (change: (list: RecentItem[]) => RecentItem[]) => {
    const next = change(loadRecent(storage));
    saveRecent(storage, next);
    setRecentItems(next);
  };
  const remember = (item: RecentItem) => changeRecent((list) => addRecent(list, item));

  useEffect(() => {
    setSearchArtists([]);
    setSearchPodcasts([]);
    if (!submittedSearch) return;
    let current = true;
    const request = searchCache.get(submittedSearch.query);
    request.artists.then((artists) => current && setSearchArtists(artists), () => undefined);
    request.podcasts.then((shows) => current && setSearchPodcasts(shows), () => undefined);
    return () => {
      current = false;
    };
  }, [submittedSearch, searchCache]);

  const performOnlineSearch = useCallback((overrideQuery?: string) => {
    const query = (typeof overrideQuery === 'string' ? overrideQuery : searchQuery).trim();
    if (!query) return;
    if (typeof overrideQuery === 'string') setSearchQuery(query);
    setSearchActive(true);
    searchCache.get(query);
    searchCache.pin(query);
    setSubmittedSearch((prev) => ({ query, id: (prev?.id ?? 0) + 1 }));
  }, [searchQuery, searchCache]);

  const endSearch = () => {
    setSearchActive(false);
    setSearchQuery('');
    setSubmittedSearch(null);
  };

  const historicMatches = useHistoricMatches(submittedSearch?.query || searchQuery);

  const handleOpenArtistByName = useCallback((artistName: string) => {
    fetchArtistSearch(artistName).then((artists) => {
      if (artists[0]) {
        setSelectedAlbum(null);
        setPodcastView(null);
        setSelectedMixId(null);
        setSelectedCategoryId(null);
        setArtistStack([artists[0]]);
      }
    });
  }, []);

  const handleOpenAlbum = useCallback((albumTitle: string, artistName: string, coverUrl?: string) => {
    fetchSearchPage(`${artistName} ${albumTitle}`, 0).then((res) => {
      const q = albumTitle.toLowerCase().trim();
      const matched = res.albums?.find(
        (a) => a.title.toLowerCase().trim() === q ||
               a.title.toLowerCase().includes(q) ||
               q.includes(a.title.toLowerCase().trim())
      ) || res.albums?.[0];

      if (matched) {
        setSelectedAlbum(matched);
        setPodcastView(null);
        setSelectedMixId(null);
        setSelectedCategoryId(null);
      } else if (coverUrl) {
        setSelectedAlbum({
          id: `custom-${Date.now()}`,
          title: albumTitle,
          artist: artistName,
          coverUrl,
          year: 0
        });
        setPodcastView(null);
        setSelectedMixId(null);
        setSelectedCategoryId(null);
      }
    }).catch(() => {
      if (coverUrl) {
        setSelectedAlbum({
          id: `custom-${Date.now()}`,
          title: albumTitle,
          artist: artistName,
          coverUrl,
          year: 0
        });
        setPodcastView(null);
        setSelectedMixId(null);
        setSelectedCategoryId(null);
      }
    });
  }, []);

  // Everything the home feed brought, without repeats
  const allLiveTracks = useMemo(() => {
    const map = new Map<string, Track>();
    Object.values(feed?.categories ?? {}).forEach((page) => {
      page.tracks.forEach((t) => map.set(t.id, t));
    });
    return Array.from(map.values());
  }, [feed]);

  // Favorites saved before their metadata was stored regain it when the track shows up again
  useEffect(() => {
    hydrateLikedTracks([...allLiveTracks, ...onlineSearch.tracks, ...categoryList.tracks]);
  }, [allLiveTracks, onlineSearch.tracks, categoryList.tracks, hydrateLikedTracks]);

  // A few tracks of each collection, in the order of the collections
  const mixTracks = useMemo(() => {
    const map = new Map<string, Track>();
    CATEGORIES.forEach((category) => {
      feed?.categories[category.id]?.tracks.slice(0, MIX_TRACKS_PER_CATEGORY).forEach((t) => map.set(t.id, t));
    });
    return Array.from(map.values());
  }, [feed]);

  const inDetail = Boolean(activeCategory || selectedArtist || activeMix || podcastView || selectedAlbum);
  const isSearchTab = activeTab === 'search' && !inDetail;
  const isRadioTab = activeTab === 'radio' && !inDetail;
  const isLibraryTab = activeTab === 'library' && !inDetail;
  const typedQuery = searchQuery.trim();
  const suggestQuery = isSearchTab && !submittedSearch && typedQuery.length >= SUGGEST_MIN_LENGTH ? typedQuery : null;
  const suggestions = useSuggestions(suggestQuery, searchCache);

  const openAlbumFromSearch = (album: AlbumSummary) => {
    remember(albumItem(album));
    setArtistStack([]);
    setSelectedAlbum(album);
  };
  const openArtistFromSearch = (artist: ArtistSummary) => {
    remember({ type: 'artist', data: artist });
    setSelectedAlbum(null);
    setArtistStack([artist]);
  };
  const openShowFromSearch = (show: PodcastShowSummary) => {
    remember({ type: 'podcast', data: show });
    setPodcastView({ kind: 'show', show, from: 'search' });
  };
  /** A tap on the row of the current song in the full results (the rows are in the order of the tracks). */
  const rememberCurrentRow = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (target.closest('button')) return;
    const row = target.closest('[role="button"]');
    const track = row ? onlineSearch.tracks[Array.from(event.currentTarget.querySelectorAll('[role="button"]')).indexOf(row)] : undefined;
    if (track && track.id === currentTrack?.id) remember({ type: 'track', data: track });
  };
  /** A row of the suggestions or of the recent searches: a song plays, anything else opens. */
  const openSearchItem = (item: RecentItem) => {
    if (item.type === 'artist') openArtistFromSearch(item.data);
    else if (item.type === 'podcast') openShowFromSearch(item.data);
    else if (item.type !== 'track') openAlbumFromSearch(item.data);
    else if (currentTrack?.id === item.data.id) {
      remember(item);
      togglePlayPause();
    } else {
      remember(item);
      const found = suggestions.results;
      const fromList = found?.tracks.some((track) => track.id === item.data.id);
      playTrack(
        item.data,
        fromList ? found!.tracks : [item.data],
        fromList && found!.nextIndex !== null ? searchSource(typedQuery, found!.nextIndex) : undefined
      );
    }
  };
  // The bell is only on the first screen of the home, and only with something new in a box that could be read (INV-NOT-01)
  const showsBell = activeTab === 'home' && !inDetail && noticesStatus === 'ready';
  const openNoticesFromHome = () => {
    handleSelectTab('library');
    setLibraryView({ kind: 'notifications' });
    setNoticesFromHome(true);
  };
  const backToHome = noticesFromHome && libraryView?.kind === 'notifications';
  const leaveLibraryView = () => {
    if (backToHome) handleSelectTab('home');
    else if (libraryView) setLibraryView(libraryParent(libraryView));
  };
  const screenTitle = activeMix
    ? activeMix.title
    : podcastView
    ? podcastView.kind === 'show'
      ? podcastView.show.title
      : 'Podcasts'
    : selectedAlbum
    ? selectedAlbum.title
    : selectedArtist
    ? selectedArtist.name
    : activeCategory
    ? activeCategory.name
    : isLibraryTab
    ? libraryTitle(libraryView, [...playlists, ...shared])
    : { home: 'Início', radio: 'Rádio', library: 'Biblioteca', search: 'Buscar' }[activeTab];

  // The pages open over the tab, outermost first: the TV remote takes the focus into a new one and back (tvRemote.ts)
  const libraryLevels: string[] = [];
  // A page opened from the Library or from the search stays above it: what is under is still a level
  for (let view = activeTab === 'library' ? libraryView : null; view; view = libraryParent(view)) libraryLevels.unshift(JSON.stringify(view));
  const pageLevels = [
    ...libraryLevels,
    ...(activeTab === 'search' && (searchActive || submittedSearch) ? ['search'] : []),
    ...(activeCategory ? [`category:${activeCategory.id}`] : []),
    ...artistStack.map((artist) => `artist:${artist.id}`),
    ...(selectedAlbum ? [`album:${selectedAlbum.id}`] : []),
    ...(podcastView ? ['podcasts', ...(podcastView.kind === 'show' ? [`show:${podcastView.show.id}`] : [])] : []),
    ...(activeMix ? [`mix:${activeMix.id}`] : [])
  ];

  const cursorFollowsBack = useRef(false);
  const remoteBackRef = useRef<() => boolean>(() => false);
  remoteBackRef.current = () => {
    if (isSettingsOpen) {
      setIsSettingsOpen(false);
      return true;
    }
    if (isCacheSettingsOpen) {
      setIsCacheSettingsOpen(false);
      return true;
    }
    if (isExpanded) {
      toggleExpanded(false);
      return true;
    }
    if (activeMix) {
      setSelectedMixId(null);
      return true;
    }
    if (podcastView) {
      setPodcastView(podcastView.kind === 'show' && podcastView.from === 'home' ? { kind: 'home' } : null);
      return true;
    }
    if (selectedAlbum) {
      setSelectedAlbum(null);
      return true;
    }
    if (selectedArtist) {
      setArtistStack((stack) => stack.slice(0, -1));
      return true;
    }
    if (activeCategory) {
      setSelectedCategoryId(null);
      return true;
    }
    if (isLibraryTab && libraryView) {
      leaveLibraryView();
      return true;
    }
    // On a TV the search in progress is a level too: without this, "back" over its results would leave the app
    if (isRemoteDevice() && isSearchTab && (searchActive || submittedSearch)) {
      endSearch();
      return true;
    }
    // On a TV only the home leaves the app: at the first screen of another tab, "back" goes there
    if (isRemoteDevice() && activeTab !== 'home') {
      cursorFollowsBack.current = true;
      handleSelectTab('home');
      return true;
    }
    return false;
  };

  // When "back" changes the screen, the cursor of the side menu goes along (INV-TV-09)
  useLayoutEffect(() => {
    if (!cursorFollowsBack.current) return;
    cursorFollowsBack.current = false;
    focusCurrentMenuItem();
  }, [activeTab]);

  // The mini player coming up must not cover the item with the cursor (INV-TV-08)
  const hasMiniPlayer = Boolean(currentTrack);
  useEffect(() => {
    if (hasMiniPlayer) revealCursor();
  }, [hasMiniPlayer]);

  const mediaControlRef = useRef({ togglePlayPause, playNext, playPrevious });
  mediaControlRef.current = { togglePlayPause, playNext, playPrevious };

  useEffect(() => {
    return installRemoteNavigation({
      onBack: () => remoteBackRef.current(),
      onTogglePlayPause: () => mediaControlRef.current.togglePlayPause(),
      onNext: () => mediaControlRef.current.playNext(),
      onPrevious: () => mediaControlRef.current.playPrevious()
    });
  }, []);

  return (
    <div className={`min-h-screen bg-canvas text-label flex ${isWidescreen ? 'flex-row' : 'flex-col'} font-sans selection:bg-accent selection:text-white`}>
      {/* Offline Status Banner */}
      <OfflineIndicator />
      <UpdateBanner />

      {isWidescreen && (
        <SideNavBar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
      )}

      {/* Main Content Wrapper */}
      <div
        className={`w-full mx-auto flex flex-col flex-1 min-w-0 ${
          isWidescreen
            ? 'max-w-6xl px-2 lg:px-6 pb-28'
            : 'max-w-xl md:max-w-2xl pb-[calc(10rem+var(--safe-bottom))]'
        }`}
      >
        {/* Large title of the screen, with search on the Search tab */}
        <TopBar
          title={screenTitle}
          hideSettingsButton={isWidescreen}
          onBack={
            activeMix
              ? () => setSelectedMixId(null)
              : podcastView
              ? () => setPodcastView(podcastView.kind === 'show' && podcastView.from === 'home' ? { kind: 'home' } : null)
              : selectedAlbum
              ? () => setSelectedAlbum(null)
              : selectedArtist
              ? () => setArtistStack((stack) => stack.slice(0, -1))
              : activeCategory
              ? () => setSelectedCategoryId(null)
              : isLibraryTab && libraryView
              ? leaveLibraryView
              : undefined
          }
          backLabel={
            podcastView
              ? podcastView.kind === 'show' && podcastView.from === 'home'
                ? 'Podcasts'
                : podcastView.kind === 'show' && podcastView.from === 'library'
                ? 'Podcasts'
                : 'Buscar'
              : selectedAlbum
              ? selectedArtist?.name ?? (activeTab === 'search' ? 'Buscar' : 'Voltar')
              : selectedArtist
              ? artistStack.length > 1
                ? artistStack[artistStack.length - 2].name
                : 'Buscar'
              : isLibraryTab && libraryView
              ? backToHome
                ? 'Início'
                : libraryTitle(libraryParent(libraryView), [...playlists, ...shared])
              : { home: 'Início', radio: 'Rádio', library: 'Biblioteca', search: 'Buscar' }[activeTab]
          }
          showSearch={isSearchTab}
          searchQuery={searchQuery}
          onSearchChange={(q) => {
            setSearchQuery(q);
            // Another text leaves the full results for the list that follows the typing
            if (q.trim() !== submittedSearch?.query) setSubmittedSearch(null);
          }}
          searchActive={searchActive}
          onSearchFocus={() => setSearchActive(true)}
          onSearchCancel={endSearch}
          onSubmitSearch={performOnlineSearch}
          onOpenSettings={() => setIsSettingsOpen(true)}
          unreadNotices={showsBell ? unreadNotices : 0}
          onOpenNotices={openNoticesFromHome}
        />

        <SettingsMenu
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          onOpenCacheSettings={() => setIsCacheSettingsOpen(true)}
        />

        {/* Cache Storage Settings Modal */}
        <CacheSettingsModal
          isOpen={isCacheSettingsOpen}
          onClose={() => setIsCacheSettingsOpen(false)}
        />

        <main className="flex-1 space-y-4 page-enter" data-tv-levels={JSON.stringify(pageLevels)}>
          {activeMix ? (
            <MixScreen mix={activeMix} />
          ) : podcastView ? (
            <>
              {/* On a TV the podcasts home stays mounted under a show opened from it: going back finds its category or search */}
              {(podcastView.kind === 'home' || (podcastView.from === 'home' && isRemoteDevice())) && (
                <div hidden={podcastView.kind === 'show'}>
                  <PodcastsHome onOpenShow={(show) => setPodcastView({ kind: 'show', show, from: 'home' })} />
                </div>
              )}
              {podcastView.kind === 'show' && <PodcastScreen key={podcastView.show.id} show={podcastView.show} />}
            </>
          ) : selectedArtist ? (
            <>
              {/* The artist stays mounted under the album, so going back shows it at once */}
              <div hidden={Boolean(selectedAlbum)}>
                <ArtistScreen
                  artistId={selectedArtist.id}
                  onOpenAlbum={setSelectedAlbum}
                  onOpenArtist={(artist) => setArtistStack((stack) => [...stack, artist])}
                />
              </div>
              {selectedAlbum && (
                <AlbumScreen
                  album={selectedAlbum}
                  onOpenArtist={handleOpenArtistByName}
                />
              )}
            </>
          ) : selectedAlbum ? (
            <AlbumScreen
              album={selectedAlbum}
              onOpenArtist={handleOpenArtistByName}
            />
          ) : activeCategory ? (
            /* One collection, loaded page by page */
            <div className="pt-1 space-y-3">
              <p className="px-4 text-[13px] text-label-secondary">
                {activeCategory.description}
                {categoryList.total ? ` · ${categoryList.total} faixas` : ''}
              </p>
              {categoryList.tracks.length > 0 && (
                <PlayShuffleButtons
                  tracks={categoryList.tracks}
                  source={activeCategoryId && categoryList.nextIndex !== null ? categorySource(activeCategoryId, categoryList.nextIndex) : undefined}
                />
              )}
              {categoryList.isLoading ? (
                <div className="py-12 text-center text-label-secondary space-y-3">
                  <Loader2 className="w-7 h-7 text-accent animate-spin mx-auto" />
                  <p className="text-xs">Carregando {activeCategory.name}...</p>
                </div>
              ) : categoryList.error && categoryList.tracks.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-rose-500 space-y-2" role="alert">
                  <AlertCircle className="w-6 h-6 mx-auto" />
                  <p>{categoryList.error}</p>
                  <button
                    onClick={categoryList.retry}
                    className="px-3.5 py-1.5 rounded-full bg-fill-tertiary hover:bg-fill-secondary text-label font-medium active:scale-95"
                  >
                    Tentar de novo
                  </button>
                </div>
              ) : (
                <TrackList
                  tracks={categoryList.tracks}
                  emptyMessage="Esta coleção está vazia no momento."
                  onTrackSelect={(track) => playTrack(track, categoryList.tracks, activeCategoryId && categoryList.nextIndex !== null ? categorySource(activeCategoryId, categoryList.nextIndex) : undefined)}
                  hasMore={categoryList.hasMore}
                  isLoadingMore={categoryList.isLoadingMore}
                  error={categoryList.error}
                  onLoadMore={categoryList.loadMore}
                  onRetry={categoryList.retry}
                />
              )}
            </div>
          ) : isRadioTab ? (
            <RadioView />
          ) : isLibraryTab ? (
            <LibraryScreen
              view={libraryView}
              onNavigate={setLibraryView}
              liked={likedTracks}
              recent={recentTracks}
              onClearHistory={clearHistory}
              onPlay={(track, queue) => playTrack(track, queue)}
              onOpenShow={(show) => setPodcastView({ kind: 'show', show, from: 'library' })}
            />
          ) : isSearchTab ? (
            submittedSearch ? (
              onlineSearch.isLoading ? (
                <div className="px-4 py-12 text-center text-label-secondary space-y-3">
                  <Loader2 className="w-7 h-7 text-accent animate-spin mx-auto" />
                  <p className="text-xs">Buscando faixas online...</p>
                </div>
              ) : onlineSearch.tracks.length > 0 ? (
                <>
                <HistoricCdsRow entries={historicMatches} onOpen={openAlbumFromSearch} />
                {searchArtists.length > 0 && (
                  <section aria-label="Artistas" className="px-4 pb-2">
                    <h2 className="text-[22px] font-bold text-label tracking-tight mb-2">Artistas</h2>
                    <div className="flex gap-4 overflow-x-auto">
                      {searchArtists.map((artist) => (
                        <button key={artist.id} onClick={() => openArtistFromSearch(artist)} className="flex w-24 shrink-0 flex-col items-center gap-1.5 active:opacity-60">
                          <RemoteImage src={artist.pictureUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-24 w-24 rounded-full object-cover bg-fill-tertiary" />
                          <span className="w-full truncate text-center text-[13px] text-label">{artist.name}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {searchPodcasts.length > 0 && (
                  <section aria-label="Podcasts" className="px-4 pb-2">
                    <h2 className="text-[22px] font-bold text-label tracking-tight mb-2">Podcasts</h2>
                    <div className="flex gap-3 overflow-x-auto">
                      {searchPodcasts.map((show) => (
                        <button key={show.id} onClick={() => openShowFromSearch(show)} className="flex w-28 shrink-0 flex-col gap-1.5 text-left active:opacity-60">
                          <RemoteImage src={show.coverUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-28 w-28 rounded-cover object-cover bg-fill-tertiary" />
                          <span className="w-full truncate text-[13px] text-label">{show.title}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {([
                  ['Álbuns', (onlineSearch.albums ?? []).filter((entry) => entry.kind !== 'playlist')],
                  ['Playlists', (onlineSearch.albums ?? []).filter((entry) => entry.kind === 'playlist')]
                ] as const).map(([label, entries]) =>
                  entries.length > 0 && (
                    <section key={label} aria-label={label} className="px-4 pb-2">
                      <h2 className="text-[22px] font-bold text-label tracking-tight mb-2">{label}</h2>
                      <div className="flex gap-4 overflow-x-auto">
                        {entries.map((album) => (
                          <button
                            key={album.id}
                            onClick={() => openAlbumFromSearch(album)}
                            className="flex w-32 shrink-0 flex-col gap-1.5 text-left active:opacity-60"
                          >
                            <RemoteImage src={album.coverUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-32 w-32 rounded-cover object-cover bg-fill-tertiary shadow-md" />
                            <span className="w-full truncate text-[13px] font-medium text-label">{album.title}</span>
                            <span className="w-full truncate text-[11px] text-label-secondary">
                              {album.kind === 'playlist' && album.trackCount ? `${album.artist} · ${album.trackCount} faixas` : album.artist}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )
                )}
                {/* The row of the song already loaded only pauses or resumes (no onTrackSelect): it is a recent too */}
                <div onClickCapture={rememberCurrentRow}>
                  <TrackList
                    tracks={onlineSearch.tracks}
                    title="Músicas Encontradas"
                    onTrackSelect={(track) => {
                      remember({ type: 'track', data: track });
                      playTrack(track, onlineSearch.tracks, onlineSearch.nextIndex !== null ? searchSource(submittedSearch.query, onlineSearch.nextIndex) : undefined);
                    }}
                    hasMore={onlineSearch.hasMore}
                    isLoadingMore={onlineSearch.isLoadingMore}
                    error={onlineSearch.error}
                    onLoadMore={onlineSearch.loadMore}
                    onRetry={onlineSearch.retry}
                  />
                </div>
                </>
              ) : historicMatches.length > 0 ? (
                <div className="pt-2">
                  <HistoricCdsRow entries={historicMatches} onOpen={openAlbumFromSearch} />
                </div>
              ) : historicMatches.length > 0 ? (
                <div className="pt-2">
                  <HistoricCdsRow entries={historicMatches} onOpen={openAlbumFromSearch} />
                </div>
              ) : (
                <div className="px-4 py-10 text-center text-label-secondary text-xs space-y-2">
                  <div className="w-12 h-12 rounded-card bg-fill-tertiary flex items-center justify-center mx-auto text-accent">
                    <Globe className="w-6 h-6" />
                  </div>
                  <p role={onlineSearch.error ? 'alert' : undefined}>
                    {onlineSearch.error || `Nenhuma faixa encontrada para "${submittedSearch.query}".`}
                  </p>
                  {onlineSearch.error && (
                    <button
                      onClick={onlineSearch.retry}
                      className="px-3.5 py-1.5 rounded-full bg-fill-tertiary hover:bg-fill-secondary text-label font-medium active:scale-95"
                    >
                      Tentar de novo
                    </button>
                  )}
                </div>
              )
            ) : suggestQuery ? (
              <div className="pt-1">
                <HistoricCdsRow entries={historicMatches} onOpen={openAlbumFromSearch} />
                <SearchSuggestions query={suggestQuery} {...suggestions} onOpen={openSearchItem} hasOtherResults={historicMatches.length > 0} />
              </div>
            ) : searchActive && recentItems.length > 0 ? (
              <RecentSearches
                items={recentItems}
                onOpen={openSearchItem}
                onRemove={(item) => changeRecent((list) => removeRecent(list, item))}
                onClear={() => changeRecent(() => [])}
              />
            ) : (
              <CategoryTiles
                pages={feed?.categories}
                onSelectCategory={(id) => setSelectedCategoryId(id)}
                onSelectRadio={() => handleSelectTab('radio')}
                onSelectPodcasts={() => setPodcastView({ kind: 'home' })}
              />
            )
          ) : (
            /* Home */
            <>
              {isFeedStale && feedSavedAt !== null && (
                <div role="status" className="mx-4 mt-3 flex items-center gap-2.5 rounded-card bg-fill-tertiary px-3 py-2 text-[13px] text-label-secondary">
                  <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1">Não foi possível atualizar agora: mostrando a lista salva {formatAge(feedSavedAt)}.</span>
                  <button
                    onClick={() => setFeedAttempt((attempt) => attempt + 1)}
                    disabled={isLoadingFeed}
                    className="font-semibold text-accent disabled:opacity-50 active:scale-95"
                  >
                    {isLoadingFeed ? 'Tentando...' : 'Tentar de novo'}
                  </button>
                </div>
              )}

              <PersonalCards mixes={personalMixes} onOpen={(mix) => setSelectedMixId(mix.id)} />

              {/* What this person played lately, so the home is never the same twice */}
              {recentTracks.length > 0 && (
                <TrackCarousel
                  title="Tocadas recentemente"
                  tracks={recentTracks.slice(0, 20)}
                  onTrackSelect={(track) => playTrack(track, recentTracks)}
                />
              )}

              {/* One carousel per collection: first page; "Ver tudo" opens the whole playlist */}
              {CATEGORIES.map((category) => {
                const page = feed?.categories[category.id];
                if (!page || page.tracks.length === 0) return null;
                return (
                  <TrackCarousel
                    key={category.id}
                    title={category.name}
                    subtitle={category.description}
                    tracks={page.tracks}
                    onSeeAll={() => setSelectedCategoryId(category.id)}
                    onTrackSelect={(track) => playTrack(track, page.tracks, page.nextIndex !== null ? categorySource(category.id, page.nextIndex) : undefined)}
                  />
                );
              })}

              {/* A few tracks of each collection */}
              {mixTracks.length > 0 && (
                <TrackList
                  title="Mix das coleções"
                  tracks={mixTracks}
                  onTrackSelect={(track) => playTrack(track, mixTracks)}
                />
              )}

              {isLoadingFeed && allLiveTracks.length === 0 && (
                <div className="py-20 text-center space-y-3">
                  <Loader2 className="w-8 h-8 text-accent animate-spin mx-auto" />
                  <p className="text-xs text-label-secondary">Carregando as coleções...</p>
                </div>
              )}

              {feedError && !isLoadingFeed && allLiveTracks.length === 0 && (
                <div className="px-4 py-16 text-center text-xs text-rose-500 space-y-2" role="alert">
                  <AlertCircle className="w-7 h-7 mx-auto" />
                  <p>{feedError}</p>
                  <button
                    onClick={() => setFeedAttempt((attempt) => attempt + 1)}
                    className="px-3.5 py-1.5 rounded-full bg-fill-tertiary hover:bg-fill-secondary text-label font-medium active:scale-95"
                  >
                    Tentar de novo
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Fullscreen Expanded Player (Modal / Bottom Sheet) */}
      <ExpandedPlayer
        onNavigateToArtist={handleOpenArtistByName}
        onNavigateToAlbum={handleOpenAlbum}
      />
      <AddToPlaylistSheet />
      {/* "Criar com IA": after saving, the new playlist opens in the library */}
      <SmartPlaylistSheet
        onOpenPlaylist={(id) => {
          setActiveTab('library');
          setLibraryView({ kind: 'playlist', id });
        }}
      />
      <SpotifyImportSheet
        onOpenPlaylist={(id) => {
          setActiveTab('library');
          setLibraryView({ kind: 'playlist', id });
        }}
      />

      {/* Navigation: Sidebar + docked mini player on widescreen/TV, floating capsule on mobile/portrait */}
      {isWidescreen ? (
        currentTrack && (
          <div data-tv-bar className="fixed bottom-4 left-60 xl:left-68 right-0 z-40 px-6 pointer-events-none">
            <div className="mx-auto max-w-3xl flex flex-col gap-2 pointer-events-auto">
              <PlaybackNotice />
              <MiniPlayer />
            </div>
          </div>
        )
      ) : (
        <BottomNavBar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          compact={compact}
          onExpand={expand}
          miniPlayer={currentTrack ? <MiniPlayer /> : null}
          notice={currentTrack ? <PlaybackNotice /> : null}
        />
      )}

      {/* Headless Player Redundant Fallback Engine */}
      <HeadlessPlayerFallback />
    </div>
  );
};

/** "Desfazer" after taking a track out of a shared list, and why a change of one was thrown away (COLAB-4). */
const SharedTrackNotices: React.FC = () => {
  const { undoable, undoRemove, trackNotice, dismissTrackNotice } = usePlaylists();
  if (!undoable && !trackNotice) return null;
  const box = 'pointer-events-auto flex items-center gap-3 rounded-card bg-elevated px-4 py-2 shadow-lg ring-[0.5px] ring-separator';
  const button = 'min-h-[44px] shrink-0 px-2 text-[15px] font-semibold text-accent';
  // Above the "Adicionar à playlist" sheet, which also takes tracks out
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+0.5rem)] z-[65] mx-auto flex max-w-md flex-col gap-2 px-4">
      {trackNotice && (
        <div role="alert" className={box}>
          <p className="min-w-0 flex-1 break-words text-[14px] text-label">{trackNotice}</p>
          <button type="button" onClick={dismissTrackNotice} className={button}>
            OK
          </button>
        </div>
      )}
      {undoable && (
        <div role="status" className={box}>
          <p className="min-w-0 flex-1 text-[14px] text-label">Faixa removida da playlist.</p>
          <button type="button" onClick={() => undoRemove(undoable.opId)} className={button}>
            Desfazer
          </button>
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <AudioProvider>
        <PlaylistsProvider>
          <NotificationsProvider>
            <MusicAppContent />
            <SharedTrackNotices />
          </NotificationsProvider>
        </PlaylistsProvider>
      </AudioProvider>
    </AuthProvider>
  );
};

export default App;
