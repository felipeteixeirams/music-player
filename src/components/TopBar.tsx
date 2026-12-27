import React, { useEffect, useRef, useState } from 'react';
import { Bell, ChevronLeft, Search, Settings, Mic, X } from 'lucide-react';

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
  /** The person is searching (the box was focused and not cancelled): shows "Cancelar". */
  searchActive: boolean;
  onSearchFocus: () => void;
  onSearchCancel: () => void;
  onSubmitSearch: (query?: string) => void;
  onOpenSettings: () => void;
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
  searchActive,
  onSearchFocus,
  onSearchCancel,
  onSubmitSearch,
  onOpenSettings,
  hideSettingsButton = false,
  unreadNotices = 0,
  onOpenNotices
}) => {
  const [isListening, setIsListening] = useState(false);
  const [hasSpeechSupport, setHasSpeechSupport] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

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
          onSubmitSearch(text);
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
      onSubmitSearch();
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
                  ref={inputRef}
                  onFocus={onSearchFocus}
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

              {searchActive && (
                <button
                  type="button"
                  onClick={() => {
                    inputRef.current?.blur();
                    onSearchCancel();
                  }}
                  className="h-11 shrink-0 text-[17px] text-accent active:opacity-60"
                >
                  Cancelar
                </button>
              )}
            </div>
          </div>
        )}
      </header>
    </>
  );
};
