import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, UserRound, X } from 'lucide-react';
import {
  AVATARS,
  FORMAT_PROBLEM,
  OUTPUT_SIDE,
  compressPhoto,
  cropSquare,
  formatName,
  imageKind,
  imageProblem,
  isProfileComplete,
  maxZoom,
  nameProblem,
  type Profile
} from '../utils/profile';

/** The round picture of a person; without a photo, a generic image that says so. */
export const ProfilePicture: React.FC<{ photo: string | null; className: string }> = ({ photo, className }) =>
  photo ? (
    <img src={photo} alt="Sua foto" className={`shrink-0 rounded-full bg-fill-tertiary object-cover ${className}`} />
  ) : (
    <span role="img" aria-label="Sem foto" className={`flex shrink-0 items-center justify-center rounded-full bg-fill-tertiary text-label-secondary ${className}`}>
      <UserRound className="h-1/2 w-1/2" aria-hidden="true" />
    </span>
  );

export type ProfileState = { status: 'loading' } | { status: 'ready'; profile: Profile | null } | { status: 'unavailable' } | { status: 'error' };

interface ProfileSheetProps {
  state: ProfileState;
  /** Saves and answers with the saved profile; rejects when it did not go. */
  onSave: (input: { name: string; photo: string | null }) => Promise<void>;
  onClose: () => void;
}

const PREVIEW_SIDE = 256;
const SAVED_FEEDBACK_MS = 3000;

/** The 1:1 crop of a picture the person sent: drag to choose the part, a slider to zoom. */
const CropDialog: React.FC<{ image: HTMLImageElement; onCancel: () => void; onDone: (photo: string | null) => void }> = ({ image, onCancel, onDone }) => {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const size = { width: image.naturalWidth, height: image.naturalHeight };

  const draw = (target: HTMLCanvasElement) => {
    const context = target.getContext('2d')!;
    const { x, y, side } = cropSquare(size, zoom, offset.x, offset.y);
    // Transparent parts of a PNG or WebP turn white: the saved JPEG has no transparency
    context.fillStyle = '#fff';
    context.fillRect(0, 0, target.width, target.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, x, y, side, side, 0, 0, target.width, target.height);
  };

  useEffect(() => {
    if (canvas.current) draw(canvas.current);
  });

  const move = (event: React.PointerEvent) => {
    if (!drag.current) return;
    const { side } = cropSquare(size, zoom, offset.x, offset.y);
    const scale = side / event.currentTarget.getBoundingClientRect().width;
    const step = (value: number, delta: number, room: number) => (room > 0 ? Math.min(1, Math.max(-1, value - (delta * scale * 2) / room)) : 0);
    const dx = event.clientX - drag.current.x;
    const dy = event.clientY - drag.current.y;
    drag.current = { x: event.clientX, y: event.clientY };
    setOffset((current) => ({ x: step(current.x, dx, size.width - side), y: step(current.y, dy, size.height - side) }));
  };

  const use = () => {
    const output = document.createElement('canvas');
    output.width = OUTPUT_SIDE;
    output.height = OUTPUT_SIDE;
    draw(output);
    onDone(compressPhoto((quality) => output.toDataURL('image/jpeg', quality)));
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" onClick={(e) => e.stopPropagation()}>
      <div
        role="dialog"
        aria-label="Cortar foto"
        className="relative max-h-full w-full max-w-xs space-y-4 overflow-y-auto rounded-sheet p-5 text-label"
      >
        <div className="absolute inset-0 -z-10 rounded-sheet material-thick" aria-hidden="true" />
        <h2 className="text-[17px] font-semibold">Cortar foto</h2>
        <canvas
          ref={canvas}
          width={PREVIEW_SIDE * 2}
          height={PREVIEW_SIDE * 2}
          aria-label="Prévia do corte: arraste para escolher a parte"
          className="mx-auto aspect-square w-full touch-none cursor-move rounded-card"
          style={{ maxWidth: PREVIEW_SIDE }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={move}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        />
        <label className="flex items-center gap-3 text-[13px] text-label-secondary">
          <span>Aproximar</span>
          <input
            type="range"
            min={1}
            max={maxZoom(size.width, size.height)}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="flex-1"
          />
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="flex-1 rounded-card bg-fill-tertiary py-2.5 text-[15px] font-medium">
            Cancelar
          </button>
          <button type="button" onClick={use} className="flex-1 rounded-card bg-accent py-2.5 text-[15px] font-semibold text-white">
            Usar foto
          </button>
        </div>
      </div>
    </div>
  );
};

const decodeImage = async (file: File): Promise<HTMLImageElement> => {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    // Decoded pixels stay with the element; the address is no longer needed
    URL.revokeObjectURL(url);
  }
};

/** The person edits their display name and picture (COLAB-2): an avatar of the app or a picture of their own. */
export const ProfileSheet: React.FC<ProfileSheetProps> = ({ state, onSave, onClose }) => {
  const profile = state.status === 'ready' ? state.profile : null;
  const [name, setName] = useState(profile?.name ?? '');
  const [photo, setPhoto] = useState<string | null>(profile?.photo ?? null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [cropping, setCropping] = useState<HTMLImageElement | null>(null);

  // Counts the changes of name and photo, so a save that answers after one of them does not turn the button green
  const edits = useRef(0);
  const changed = () => {
    edits.current += 1;
    setSaved(false);
  };

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), SAVED_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [saved]);

  // The profile may arrive after the sheet is open
  useEffect(() => {
    if (!profile) return;
    setName(profile.name);
    setPhoto(profile.photo);
  }, [profile?.userId]);

  const pick = async (file: File) => {
    setProblem('');
    setSaved(false);
    const kind = imageKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
    if (!kind) return setProblem(FORMAT_PROBLEM);
    const image = await decodeImage(file).catch(() => null);
    if (!image) return setProblem('Não foi possível abrir essa imagem.');
    const refused = imageProblem(kind, image.naturalWidth, image.naturalHeight);
    if (refused) return setProblem(refused);
    setCropping(image);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const refused = nameProblem(name);
    setSaved(false);
    setProblem(refused ?? '');
    if (refused) return;
    setSaving(true);
    const sent = edits.current;
    try {
      await onSave({ name, photo });
      setSaved(edits.current === sent);
    } catch {
      setProblem('Não foi possível salvar agora. Confira a conexão e tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 animate-in fade-in" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Perfil"
        className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100%-var(--safe-top)-1rem)] max-w-xl flex-col rounded-t-sheet text-left text-label animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute inset-0 -z-10 rounded-t-sheet material-thick" aria-hidden="true" />
        {/* The background above belongs to the panel, so it stays put while only this scrolls */}
        <div className="min-h-0 overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+1rem)] pt-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold">Perfil</h2>
            <button onClick={onClose} aria-label="Fechar perfil" className="rounded-full bg-fill-tertiary p-1.5 text-label-secondary">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {state.status === 'loading' && <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-label-secondary" aria-label="Carregando perfil" />}
          {state.status === 'unavailable' && (
            <p className="py-6 text-center text-[15px] text-label-secondary">Perfil indisponível no momento.</p>
          )}
          {state.status === 'error' && (
            <p className="py-6 text-center text-[15px] text-label-secondary">Não foi possível carregar o perfil. Feche e tente de novo.</p>
          )}

          {state.status === 'ready' && (
            <form onSubmit={save} className="space-y-4">
              <div className="flex flex-col items-center gap-2 text-center">
                <ProfilePicture photo={photo} className="h-24 w-24" />
                {profile && (
                  <p className="max-w-full break-words text-[17px] font-semibold" data-testid="profile-handle">
                    {formatName(profile.name, profile.code)}
                  </p>
                )}
                {!isProfileComplete(profile && { ...profile, photo }) && (
                  <p className="text-[13px] text-label-secondary">
                    {photo ? 'Salve o seu nome para completar o perfil.' : 'Perfil incompleto: escolha um avatar ou envie uma foto.'}
                  </p>
                )}
              </div>

              <label className="block space-y-1.5">
                <span className="text-[13px] text-label-secondary">Nome de exibição</span>
                <input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    changed();
                  }}
                  placeholder="Como as outras pessoas vão te ver"
                  autoComplete="nickname"
                  className="h-10 w-full rounded-card bg-fill-tertiary px-3.5 text-[17px] text-label placeholder:text-label-tertiary focus:outline-none focus:ring-2 focus:ring-accent/60"
                />
              </label>

              <div role="radiogroup" aria-label="Avatar" className="grid grid-cols-6 gap-2">
                {AVATARS.map((path, index) => (
                  <button
                    key={path}
                    type="button"
                    role="radio"
                    aria-checked={photo === path}
                    aria-label={`Avatar ${index + 1}`}
                    onClick={() => {
                      setPhoto(path);
                      changed();
                      setProblem('');
                    }}
                    className={`aspect-square overflow-hidden rounded-full ${photo === path ? 'ring-2 ring-accent' : ''}`}
                  >
                    <img src={path} alt="" loading="lazy" className="h-full w-full" />
                  </button>
                ))}
              </div>

              <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-card bg-fill-tertiary py-2.5 text-[15px] font-semibold text-accent">
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Enviar foto</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    // The same file can be chosen again after a cancel
                    e.target.value = '';
                    if (file) void pick(file);
                  }}
                />
              </label>

              {problem && <p role="alert" className="text-[13px] text-rose-500">{problem}</p>}

              <div className="relative">
                {/* Always in the page, so screen readers announce the text when it appears */}
                <p role="status" className="sr-only">
                  {saved ? 'Perfil salvo.' : ''}
                </p>
                <button
                  type="submit"
                  disabled={saving}
                  className={`flex w-full items-center justify-center gap-2 rounded-card py-2.5 text-[15px] font-semibold text-white disabled:opacity-40 ${saved ? 'bg-green-700' : 'bg-accent'}`}
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>{saving ? 'Salvando' : saved ? '✓ Salvo' : 'Salvar'}</span>
                </button>
              </div>
              <p className="text-center text-[12px] text-label-secondary">
                Outras pessoas do app veem o nome, o código e a foto, nunca o seu e-mail.
              </p>
            </form>
          )}
        </div>
      </div>
      {cropping && (
        <CropDialog
          image={cropping}
          onCancel={() => setCropping(null)}
          onDone={(result) => {
            setCropping(null);
            if (result) {
              setPhoto(result);
              changed();
            } else setProblem('Não foi possível reduzir essa imagem o bastante. Escolha outra.');
          }}
        />
      )}
    </div>
  );
};
