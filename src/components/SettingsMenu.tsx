import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Database,
  FlaskConical,
  Gauge,
  Hash,
  Info,
  LogOut,
  MessageSquareText,
  Palette,
  Play,
  ShieldCheck
} from 'lucide-react';
import { fetchDailyUsage, type DailyUsage } from '../utils/usageClient';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';
import { PlaybackDiagnostics } from './PlaybackDiagnostics';
import { THEME_LABELS, readAppearance, readTheme, saveAppearance, saveTheme, type Appearance, type Theme } from '../utils/appearance';
import { sessionId } from '../utils/trace';
import { fetchIsAdmin } from '../utils/adminClient';
import { AdminPanel } from './AdminPanel';
import { BackgroundLab } from './BackgroundLab';
import { ThemeChooser } from './ThemeChooser';
import { SettingsRow } from './SettingsRow';
import { FeedbackSheet } from './FeedbackSheet';
import { ProfilePicture, ProfileSheet, type ProfileState } from './ProfileSheet';
import { getSession } from '../utils/authClient';
import { readSupabaseConfig } from '../utils/supabaseConfig';
import { formatName } from '../utils/profile';
import { fetchProfile, isProfileUnavailable, saveProfile } from '../utils/profileRemote';
import { Tv, Infinity as InfinityIcon } from 'lucide-react';
import { useTvMode } from '../hooks/useTvMode';
import type { TvModePreference } from '../utils/tvMode';
import { useAudio } from '../context/AudioContext';

const TV_PREF_OPTIONS: { value: TvModePreference; label: string }[] = [
  { value: 'auto', label: 'Automático' },
  { value: 'on', label: 'Ativado' },
  { value: 'off', label: 'Desativado' }
];

const APPEARANCE_LABELS: Record<Appearance, string> = { auto: 'Automático', light: 'Claro', dark: 'Escuro' };

/** The categories of the first screen; each one is a page. */
type Page = 'appearance' | 'playback' | 'storage' | 'help' | 'admin';
const PAGE_TITLES: Record<Page, string> = {
  appearance: 'Aparência',
  playback: 'Reprodução',
  storage: 'Armazenamento',
  help: 'Ajuda e sobre',
  admin: 'Administração'
};

/** The signed-in person for the profile calls, or an error when there is no session. */
async function profileAccount() {
  const config = readSupabaseConfig();
  const session = await getSession();
  if (!config || !session) throw new Error('Sem sessão');
  return { config, user: { id: session.user.id, token: session.access_token } };
}

interface SettingsMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCacheSettings: () => void;
}

const Section: React.FC<{ title: string; hideTitle?: boolean; footer?: string; children: React.ReactNode }> = ({ title, hideTitle, footer, children }) => (
  <section aria-label={title} className="space-y-1.5">
    {!hideTitle && <h3 className="px-4 text-[13px] uppercase tracking-wide text-label-secondary">{title}</h3>}
    <div className="divide-y divide-separator overflow-hidden rounded-card bg-elevated">{children}</div>
    {footer && <p className="px-4 text-[12px] leading-snug text-label-secondary">{footer}</p>}
  </section>
);

/** Settings as a full screen: a short list of categories, each one opening its own page. */
export const SettingsMenu: React.FC<SettingsMenuProps> = ({ isOpen, onClose, onOpenCacheSettings }) => {
  const { enabled, email, signOut } = useAuth();
  const [usage, setUsage] = useState<DailyUsage | null>(null);
  const [appearance, setAppearance] = useState<Appearance>(readAppearance);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [isAdmin, setIsAdmin] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileState, setProfileState] = useState<ProfileState>({ status: 'loading' });
  const profile = profileState.status === 'ready' ? profileState.profile : null;
  const [profileAttempt, setProfileAttempt] = useState(0);
  // Goes up when a save starts and when it ends: a read that crossed a save is out of date
  const profileSaves = useRef(0);
  const { tvPerf, preference: tvPref, setPreference: setTvPref, isOffered: tvOffered } = useTvMode();
  const [page, setPage] = useState<Page | null>(null);
  const screen = useRef<HTMLDivElement>(null);
  const { autoplayEnabled, toggleAutoplay } = useAudio();

  useEffect(() => {
    if (!isOpen || !enabled) return;
    const controller = new AbortController();
    void fetchDailyUsage(controller.signal).then((value) => {
      if (!controller.signal.aborted) setUsage(value);
    });
    return () => controller.abort();
  }, [isOpen, enabled]);

  // Closed by any path (OK, the remote's back key): the next opening starts at the categories
  useEffect(() => {
    if (!isOpen) setPage(null);
  }, [isOpen]);

  // A page starts at its top
  useLayoutEffect(() => {
    if (screen.current) screen.current.scrollTop = 0;
  }, [page]);

  // The server decides who is an administrator; this only shows the entry
  useEffect(() => {
    if (!isOpen || !enabled) return;
    const controller = new AbortController();
    void fetchIsAdmin(controller.signal).then((value) => {
      if (!controller.signal.aborted) setIsAdmin(value);
    });
    return () => controller.abort();
  }, [isOpen, enabled]);

  useEffect(() => {
    if (!isOpen || !enabled) return;
    let active = true;
    const saves = profileSaves.current;
    const current = () => active && saves === profileSaves.current;
    void profileAccount()
      .then(({ config, user }) => fetchProfile(config, user))
      .then(
        (value) => current() && setProfileState({ status: 'ready', profile: value }),
        (error) => {
          if (!current()) return;
          // A profile already on screen stays; only the first read can leave the sheet without one
          setProfileState((previous) =>
            previous.status === 'ready' ? previous : { status: isProfileUnavailable(error) ? 'unavailable' : 'error' }
          );
        }
      );
    return () => {
      active = false;
    };
  }, [isOpen, enabled, profileAttempt]);

  const openProfile = () => {
    // Opening the sheet again is the way to retry a read that failed
    if (profileState.status === 'error') {
      setProfileState({ status: 'loading' });
      setProfileAttempt((attempt) => attempt + 1);
    }
    setProfileOpen(true);
  };

  if (!isOpen) return null;

  return (
    <div
      ref={screen}
      role="dialog"
      aria-label="Ajustes"
      data-tv-levels={JSON.stringify(page ? [`settings:${page}`] : [])}
      className="fixed inset-0 z-50 overflow-y-auto bg-canvas animate-in fade-in"
      style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="mx-auto max-w-xl space-y-6 px-4 pb-10 pt-3">
        <div className="space-y-1">
          {page && (
            <button onClick={() => setPage(null)} data-tv-back aria-label="Voltar para Ajustes" className="-ml-1 flex items-center text-[15px] font-semibold text-accent">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              Ajustes
            </button>
          )}
          <div className="flex items-center justify-between gap-3">
            <h2 className={`${page ? 'text-[28px]' : 'text-[34px]'} font-bold leading-10 text-label`}>{page ? PAGE_TITLES[page] : 'Ajustes'}</h2>
            <button onClick={onClose} aria-label="Fechar ajustes" className="rounded-full bg-fill-tertiary px-4 py-1.5 text-[15px] font-semibold text-accent">
              OK
            </button>
          </div>
        </div>

        {page === null && (
          <>
            {enabled && (
              <section aria-label="Conta" className="overflow-hidden rounded-card bg-elevated">
                <button onClick={openProfile} className="flex w-full items-center gap-3.5 px-4 py-4 text-left">
                  <ProfilePicture photo={profile?.photo ?? null} className="h-12 w-12" />
                  <span className="min-w-0 flex-1">
                    {profile && <span className="block truncate text-[17px] font-semibold text-label">{formatName(profile.name, profile.code)}</span>}
                    <span className={`block truncate text-label ${profile ? 'text-[13px]' : 'text-[17px] font-semibold'}`} data-testid="account-email">
                      {email}
                    </span>
                    <span className="block text-[13px] text-accent">Editar perfil</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-label-tertiary" aria-hidden="true" />
                </button>
              </section>
            )}

            <div className="divide-y divide-separator overflow-hidden rounded-card bg-elevated">
              <SettingsRow
                icon={Palette}
                label={PAGE_TITLES.appearance}
                value={theme === 'padrao' ? APPEARANCE_LABELS[appearance] : THEME_LABELS[theme]}
                opens
                onClick={() => setPage('appearance')}
              />
              <SettingsRow icon={Play} label={PAGE_TITLES.playback} opens onClick={() => setPage('playback')} />
              <SettingsRow
                icon={Database}
                label={PAGE_TITLES.storage}
                value={usage ? `${usage.used} de ${usage.limit} hoje` : undefined}
                opens
                onClick={() => setPage('storage')}
              />
              <SettingsRow icon={CircleHelp} label={PAGE_TITLES.help} opens onClick={() => setPage('help')} />
              {isAdmin && <SettingsRow icon={ShieldCheck} label={PAGE_TITLES.admin} opens onClick={() => setPage('admin')} />}
            </div>

            {enabled && (
              <section aria-label="Sair" className="overflow-hidden rounded-card bg-elevated">
                <SettingsRow
                  icon={LogOut}
                  label="Sair"
                  onClick={() => {
                    onClose();
                    void signOut();
                  }}
                />
              </section>
            )}
          </>
        )}

        {page === 'appearance' && (
          <>
            <section aria-label="Tema" className="space-y-1.5">
              <h3 className="px-4 text-[13px] uppercase tracking-wide text-label-secondary">Tema</h3>
              <div className="rounded-card bg-elevated p-4">
                <ThemeChooser
                  theme={theme}
                  appearance={appearance}
                  onTheme={(value) => {
                    setTheme(value);
                    saveTheme(value);
                  }}
                  onAppearance={(value) => {
                    setAppearance(value);
                    saveAppearance(value);
                  }}
                />
              </div>
            </section>

            {tvOffered && (
              <Section
                title="TV e Desempenho"
                footer={
                  tvPerf
                    ? 'Desfoque e animações pesadas desativados para manter a fluidez em Smart TVs.'
                    : 'No modo automático, TVs detectadas desativam efeitos pesados de vidro e animações.'
                }
              >
                <div className="space-y-2.5 px-4 py-3">
                  <div className="flex items-center gap-2.5 text-[15px] text-label">
                    <Tv className="h-4 w-4 text-accent" aria-hidden="true" />
                    <span>Modo TV / Desempenho leve</span>
                  </div>
                  <div role="radiogroup" aria-label="Modo TV e desempenho" className="flex rounded-lg bg-fill-tertiary p-0.5">
                    {TV_PREF_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        role="radio"
                        aria-checked={tvPref === opt.value}
                        onClick={() => setTvPref(opt.value)}
                        className={`flex-1 rounded-md py-1 text-[13px] transition-colors ${
                          tvPref === opt.value ? 'bg-segment font-semibold text-label shadow-sm' : 'text-label-secondary'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </Section>
            )}
          </>
        )}

        {page === 'playback' && (
          <Section
            title="Reprodução"
            hideTitle
            footer="Quando uma lista termina e a repetição está desativada, músicas parecidas continuam tocando."
          >
            <SettingsRow icon={InfinityIcon} label="Reprodução automática" role="switch" aria-checked={autoplayEnabled} onClick={toggleAutoplay}>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  autoplayEnabled ? 'bg-accent' : 'bg-fill-tertiary'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    autoplayEnabled ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </SettingsRow>
          </Section>
        )}

        {page === 'storage' && (
          <Section title="Armazenamento e dados" hideTitle>
            <SettingsRow
              icon={Database}
              label="Gerenciar cache local"
              opens
              onClick={() => {
                onClose();
                onOpenCacheSettings();
              }}
            />
            {usage && <SettingsRow icon={Gauge} label={`Faixas novas hoje: ${usage.used} de ${usage.limit}`} testId="daily-usage" />}
          </Section>
        )}

        {page === 'help' && (
          <>
            <Section title="Ajuda">
              <PlaybackDiagnostics />
              {enabled && <SettingsRow icon={MessageSquareText} label="Enviar feedback" opens onClick={() => setFeedbackOpen(true)} />}
              {/* No wrapper: installed as an app it renders nothing, and a wrapper would keep a divider */}
              <PWAInstallButton />
            </Section>
            <Section title="Sobre">
              <SettingsRow icon={Info} label="Versão" value={<span data-testid="app-version">{__APP_VERSION__}</span>} />
              <SettingsRow icon={Hash} label="Sessão" value={<span data-testid="session-code">{sessionId}</span>} />
            </Section>
          </>
        )}

        {page === 'admin' && isAdmin && (
          <Section title="Administração" hideTitle>
            <SettingsRow icon={ShieldCheck} label="Painel de administrador" opens onClick={() => setAdminOpen(true)} />
            <SettingsRow icon={FlaskConical} label="Laboratório de segundo plano" opens onClick={() => setLabOpen(true)} />
          </Section>
        )}
      </div>
      {adminOpen && <AdminPanel onClose={() => setAdminOpen(false)} />}
      {labOpen && <BackgroundLab onClose={() => setLabOpen(false)} />}
      {feedbackOpen && <FeedbackSheet onClose={() => setFeedbackOpen(false)} />}
      {profileOpen && (
        <ProfileSheet
          state={profileState}
          onClose={() => setProfileOpen(false)}
          onSave={async (input) => {
            profileSaves.current += 1;
            try {
              const { config, user } = await profileAccount();
              setProfileState({ status: 'ready', profile: await saveProfile(config, user, input) });
            } finally {
              profileSaves.current += 1;
            }
          }}
        />
      )}
    </div>
  );
};
