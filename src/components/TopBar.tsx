import React, { useEffect, useState } from 'react';
import { Bell, ChevronLeft, Search, Loader2, Settings, Mic, X, Clock } from 'lucide-react';

interface SpeechRecognitionResultLike {
  transcript?: string;
}

interface SpeechRecognitionEventLike {
  results?: ArrayLike<ArrayLike<SpeechRecognitionResultLike>>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition;
}

interface TopBarProps {
  /** Large title of the screen. */
  title: string;
  /** Present when the screen is a level below another (a collection): shows the way back. */
  onBack?: () => void;
  backLabel?: string;
  showSearch: boolean;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  searchScope?: 'catalog' | 'online';
  onSearchScopeChange?: (scope: 'catalog' | 'online') => void;
  onSubmitOnlineSearch: (query?: string) => void;
  isSearchingOnline: boolean;
  onOpenSettings: () => void;
  recentSearches?: string[];
  onSelectRecentSearch?: (term: string) => void;
  onClearRecentSearches?: () => void;
  onRemoveRecentSearch?: (term: string) => void;
  hideSettingsButton?: boolean;
  /** Unread notices to show on the bell; without any (or without this) there is no bell. */
  unreadNotices?: number;
  onOpenNotices?: () => void;
}

/** The round buttons on the line of the title (bell and gear). */
const TITLE_BUTTON = 'w-10 h-10 shrink-0 rounded-full bg-fill-tertiary text-label flex items-center justify-center active:scale-90 transition-transform';

export const TopBar: React.FC<TopBarProps> = ({
  title,
  onBack,
  backLabel = 'Voltar',
  showSearch,
  searchQuery,
  onSearchChange,
  searchScope,
  onSubmitOnlineSearch,
  isSearchingOnline,
  onOpenSettings,
  recentSearches = [],
  onSelectRecentSearch,
  onClearRecentSearches,
  onRemoveRecentSearch,
  hideSettingsButton = false,
  unreadNotices = 0,
  onOpenNotices
}) => {
  const [isListening, setIsListening] = useState(false);
  const [hasSpeechSupport, setHasSpeechSupport] = useState(false);

  useEffect(() => {
    setHasSpeechSupport(Boolean(getSpeechRecognitionCtor()));
  }, []);

  const handleVoiceSearch = () => {
    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) return;
    try {
      const recognition = new SpeechRec();
      recognition.lang = 'pt-BR';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event) => {
        const text = event.results?.[0]?.[0]?.transcript?.trim();
        if (text) {
          onSubmitOnlineSearch(text);
        }
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchScope === 'online') onSubmitOnlineSearch();
    }
  };

  return (
    <>
      {/* Keeps the status bar legible while the page scrolls under it */}
      <div
        className="fixed top-0 left-0 right-0 z-30 h-[var(--safe-top)] material-regular status-strip"
        aria-hidden="true"
      />

      <header className="px-4 pb-2 pt-[calc(var(--safe-top)+0.75rem)]">
        {onBack && (
          <button
            onClick={onBack}
            className="-ml-1 mb-1 flex items-center gap-0.5 text-[17px] text-accent active:opacity-60"
          >
            <ChevronLeft className="w-6 h-6" aria-hidden="true" />
            <span>{backLabel}</span>
          </button>
        )}

        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 text-[34px] leading-tight font-bold tracking-tight text-label truncate">{title}</h1>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenNotices && unreadNotices > 0 && (
              <button
                type="button"
                onClick={onOpenNotices}
                aria-label={`Avisos, ${unreadNotices} ${unreadNotices === 1 ? 'novo' : 'novos'}`}
                className={`relative ${TITLE_BUTTON}`}
              >
                <Bell className="w-5 h-5" aria-hidden="true" />
                <span aria-hidden="true" className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold text-white">
                  {unreadNotices > 9 ? '9+' : unreadNotices}
                </span>
              </button>
            )}
            {!hideSettingsButton && (
              <button onClick={onOpenSettings} aria-label="Abrir ajustes" className={TITLE_BUTTON}>
                <Settings className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {showSearch && (
          <div className="mt-3 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-label-secondary" />
                <input
                  type="search"
                  inputMode="search"
                  enterKeyHint="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Artistas, Músicas, Letras e Mais"
                  aria-label="Buscar"
                  className="w-full h-11 pl-10 pr-16 rounded-xl bg-fill-tertiary text-label placeholder:text-label-secondary text-[17px] focus:outline-none focus:ring-2 focus:ring-accent/60 transition-all"
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 text-label-secondary">
                  {hasSpeechSupport && (
                    <button
                      type="button"
                      onClick={handleVoiceSearch}
                      aria-label="Buscar por voz"
                      aria-pressed={isListening}
                      className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
                        isListening ? 'text-accent bg-accent/20 ring-2 ring-accent/50' : 'hover:text-label'
                      }`}
                    >
                      <Mic className="w-4 h-4" />
                    </button>
                  )}
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      className="w-6 h-6 rounded-full bg-label-secondary/30 text-white flex items-center justify-center hover:bg-label-secondary/50"
                      aria-label="Limpar busca"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {searchScope === 'online' && searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => onSubmitOnlineSearch()}
                  disabled={isSearchingOnline}
                  className="h-11 px-4 rounded-xl bg-accent hover:bg-accent-pressed disabled:opacity-50 text-white text-[15px] font-semibold flex items-center gap-1.5 shrink-0 active:scale-95 transition-all"
                >
                  {isSearchingOnline ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Buscar</span>}
                </button>
              )}
            </div>

            {/* Quick discovery genre/compilation chips and recent searches */}
            {!searchQuery && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 pb-1" role="group" aria-label="Sugestões de busca">
                  {['Alternativo 2000', 'Verão 98', 'Flashback', 'Dance', 'Pop', 'Lo-Fi', 'Rock'].map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => onSubmitOnlineSearch(genre)}
                      className="px-3.5 py-2 rounded-full material-thin ring-[0.5px] ring-white/10 text-label text-xs font-medium whitespace-nowrap active:scale-95 transition-all hover:bg-white/15 shrink-0 shadow-sm"
                    >
                      {genre}
                    </button>
                  ))}
                </div>

                {recentSearches.length > 0 && (
                  <div className="pt-1" aria-label="Buscas recentes">
                    <div className="flex items-center justify-between px-1 pb-1">
                      <span className="text-xs font-semibold text-label-secondary uppercase tracking-wider flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        Buscas recentes
                      </span>
                      {onClearRecentSearches && (
                        <button
                          type="button"
                          onClick={onClearRecentSearches}
                          className="px-2 py-1 text-xs font-medium text-accent hover:underline active:opacity-60"
                        >
                          Limpar
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {recentSearches.map((term) => (
                        <div
                          key={term}
                          className="group flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-xl bg-fill-tertiary text-label text-[13px] font-medium hover:bg-white/15 transition-all"
                        >
                          <button
                            type="button"
                            onClick={() => (onSelectRecentSearch ? onSelectRecentSearch(term) : onSubmitOnlineSearch(term))}
                            className="py-1 text-left"
                          >
                            {term}
                          </button>
                          {onRemoveRecentSearch && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveRecentSearch(term);
                              }}
                              aria-label={`Remover ${term} do histórico`}
                              className="w-6 h-6 flex items-center justify-center rounded-full text-label-secondary hover:text-label"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </header>
    </>
  );
};
