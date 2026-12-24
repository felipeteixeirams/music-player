import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Database, FlaskConical, Gauge, LogOut, MessageSquareText, ShieldCheck } from 'lucide-react';
import { fetchDailyUsage, type DailyUsage } from '../utils/usageClient';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';
import { PlaybackDiagnostics } from './PlaybackDiagnostics';
import { readAppearance, readTheme, saveAppearance, saveTheme, type Appearance, type Theme } from '../utils/appearance';
import { sessionId } from '../utils/trace';
import { fetchIsAdmin } from '../utils/adminClient';
import { AdminPanel } from './AdminPanel';
import { BackgroundLab } from './BackgroundLab';
import { ThemeChooser } from './ThemeChooser';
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

const Section: React.FC<{ title: string; footer?: string; children: React.ReactNode }> = ({ title, footer, children }) => (
  <section aria-label={title} className="space-y-1.5">
    <h3 className="px-4 text-[13px] uppercase tracking-wide text-label-secondary">{title}</h3>
    <div className="divide-y divide-separator overflow-hidden rounded-card bg-elevated">{children}</div>
    {footer && <p className="px-4 text-[12px] leading-snug text-label-secondary">{footer}</p>}
  </section>
);


/** Settings as a full screen of grouped lists, like the music apps: account, appearance, storage, help, about. */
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
  const { tvPerf, preference: tvPref, setPreference: setTvPref } = useTvMode();
  const { autoplayEnabled, toggleAutoplay } = useAudio();

  useEffect(() => {
    if (!isOpen || !enabled) return;
    const controller = new AbortController();
    void fetchDailyUsage(controller.signal).then((value) => {
      if (!controller.signal.aborted) setUsage(value);
    });
    return () => controller.abort();
  }, [isOpen, enabled]);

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
      role="dialog"
      aria-label="Ajustes"
      className="fixed inset-0 z-50 overflow-y-auto bg-canvas animate-in fade-in"
      style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="mx-auto max-w-xl space-y-6 px-4 pb-10 pt-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[34px] font-bold leading-10 text-label">Ajustes</h2>
          <button onClick={onClose} aria-label="Fechar ajustes" className="rounded-full bg-fill-tertiary px-4 py-1.5 text-[15px] font-semibold text-accent">
            OK
          </button>
        </div>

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

        <Section
          title="Reprodução"
          footer="Quando uma lista termina e a repetição está desativada, músicas parecidas continuam tocando."
        >
          <button
            type="button"
            role="switch"
            aria-checked={autoplayEnabled}
            onClick={toggleAutoplay}
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-label"
          >
            <InfinityIcon className="h-4 w-4 text-accent" aria-hidden="true" />
            <span className="flex-1">Reprodução automática</span>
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
          </button>
        </Section>

        <Section title="Armazenamento e dados">
          <button
            onClick={() => {
              onClose();
              onOpenCacheSettings();
            }}
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-label"
          >
            <Database className="h-4 w-4 text-accent" aria-hidden="true" />
            <span className="flex-1">Gerenciar cache local</span>
            <ChevronRight className="h-4 w-4 text-label-tertiary" aria-hidden="true" />
          </button>
          {usage && (
            <div className="flex items-center gap-3 px-4 py-3 text-[15px] text-label" data-testid="daily-usage">
              <Gauge className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>
                Faixas novas hoje: {usage.used} de {usage.limit}
              </span>
            </div>
          )}
        </Section>

        <Section title="Ajuda">
          <PlaybackDiagnostics />
          {enabled && (
            <button onClick={() => setFeedbackOpen(true)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-label">
              <MessageSquareText className="h-4 w-4 text-accent" aria-hidden="true" />
              <span className="flex-1">Enviar feedback</span>
              <ChevronRight className="h-4 w-4 text-label-tertiary" aria-hidden="true" />
            </button>
          )}
          <div className="flex justify-start px-4 py-3 empty:hidden">
            <PWAInstallButton />
          </div>
        </Section>

        {isAdmin && (
          <Section title="Administração">
            <button onClick={() => setAdminOpen(true)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-label">
              <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
              <span className="flex-1">Painel de administrador</span>
              <ChevronRight className="h-4 w-4 text-label-tertiary" aria-hidden="true" />
            </button>
            <button onClick={() => setLabOpen(true)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-label">
              <FlaskConical className="h-4 w-4 text-accent" aria-hidden="true" />
              <span className="flex-1">Laboratório de segundo plano</span>
              <ChevronRight className="h-4 w-4 text-label-tertiary" aria-hidden="true" />
            </button>
          </Section>
        )}

        {enabled && (
          <section aria-label="Sair" className="overflow-hidden rounded-card bg-elevated">
            <button
              onClick={() => {
                onClose();
                void signOut();
              }}
              className="flex w-full items-center justify-center gap-2 px-4 py-3 text-[15px] font-semibold text-accent"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sair</span>
            </button>
          </section>
        )}

        <Section title="Sobre">
          <div className="flex items-center justify-between px-4 py-3 text-[15px]">
            <span className="text-label">Versão</span>
            <span className="text-label-secondary" data-testid="app-version">{__APP_VERSION__}</span>
          </div>
          <div className="flex items-center justify-between px-4 py-3 text-[15px]">
            <span className="text-label">Sessão</span>
            <span className="text-label-secondary" data-testid="session-code">{sessionId}</span>
          </div>
        </Section>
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
