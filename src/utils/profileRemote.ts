import { isAllowedPhoto, nameProblem, normalizeName, type Profile } from './profile';
import { createRestCaller, RemoteError, type RestConfig } from './supabaseRest';

export interface ProfileUser {
  id: string;
  token: string;
}

/** The only columns a signed-in person can read (INV-PROF-01). */
const COLUMNS = 'user_id,display_name,code,photo';

interface Row {
  user_id: string;
  display_name: string;
  code: string;
  photo: string | null;
}

const toProfile = (row: Row): Profile => ({ userId: row.user_id, name: row.display_name, code: row.code, photo: row.photo });

/** True when the table is not there yet (migration 0009 not applied). */
export const isProfileUnavailable = (error: unknown): boolean => error instanceof RemoteError && error.status === 404;

/** The person's own profile, or null when they have not saved one. */
export async function fetchProfile(config: RestConfig, user: ProfileUser, fetchImpl: typeof fetch = fetch): Promise<Profile | null> {
  const call = createRestCaller(config, async () => user, fetchImpl);
  const response = await call(`/profiles?select=${COLUMNS}&user_id=eq.${encodeURIComponent(user.id)}`);
  const [row] = (await response.json()) as Row[];
  return row ? toProfile(row) : null;
}

/**
 * Saves name and photo of the person's own profile; the code is the database's. Changes the row and, when there is
 * none yet, creates it (an upsert would need permission to rewrite the id).
 */
export async function saveProfile(
  config: RestConfig,
  user: ProfileUser,
  input: { name: string; photo: string | null },
  fetchImpl: typeof fetch = fetch
): Promise<Profile> {
  const problem = nameProblem(input.name);
  if (problem) throw new RemoteError(problem, 400);
  if (input.photo !== null && !isAllowedPhoto(input.photo)) throw new RemoteError('Foto inválida', 400);
  const fields = { display_name: normalizeName(input.name), photo: input.photo };
  const call = createRestCaller(config, async () => user, fetchImpl);
  const update = async () => {
    const response = await call(`/profiles?select=${COLUMNS}&user_id=eq.${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      body: JSON.stringify(fields),
      prefer: 'return=representation'
    });
    return ((await response.json()) as Row[])[0];
  };

  let row: Row | undefined = await update();
  if (!row) {
    try {
      const response = await call(`/profiles?select=${COLUMNS}`, {
        method: 'POST',
        body: JSON.stringify([{ user_id: user.id, ...fields }]),
        prefer: 'return=representation'
      });
      row = ((await response.json()) as Row[])[0];
    } catch (error) {
      // Created meanwhile on another device: change that one
      if (!(error instanceof RemoteError && error.status === 409)) throw error;
      row = await update();
    }
  }
  if (!row) throw new RemoteError('O perfil não foi gravado', 500);
  return toProfile(row);
}
