import type { KeyValueStorage } from './scopedStorage';
import { loadPlaylists, type Playlist } from './playlists';
import { mergeCopies } from './sharedPlaylists';
import {
  diffSnapshots,
  isEmptyDiff,
  mergeSnapshots,
  readSnapshot,
  readSyncFlag,
  snapshotKey,
  writeSnapshot,
  writeSyncFlag,
  type UserDataSnapshot
} from './userData';
import { RemoteError, type Remote, type RemoteSnapshot } from './userDataRemote';

/** Track ids of each playlist as the account last confirmed them; kept in storage because a pending change survives closing the app. */
const SENT_KEY = 'aurastream_sent_playlists';
/** Playlists that left the account with tracks it never got: only those tracks, until they reach the shared list (INV-COLAB-08). */
const UNSENT_KEY = 'aurastream_unsent_tracks';

/** Tracks taken out on this device of playlists that left the account before the removal was sent, by playlist id. */
const DROPPED_KEY = 'aurastream_removed_tracks';

/**
 * The tracks of this playlist the account is known to have had. One on the device and not here was never sent; one
 * here and not on the device was taken out and that was not sent either. Without a record (an earlier version of the
 * app) a device with nothing pending has sent all it has, and one with something pending may have sent nothing.
 */
export function sentTracks(storage: Pick<KeyValueStorage, 'getItem'>, playlist: Playlist): Set<string> {
  try {
    const record = JSON.parse(storage.getItem(SENT_KEY) ?? 'null') as Record<string, string[]> | null;
    if (record) return new Set(record[playlist.id] ?? []);
  } catch {
    // unreadable: as without a record
  }
  return new Set(readSyncFlag(storage) ? [] : playlist.tracks.map((t) => t.id));
}

export const loadUnsent = (storage: Pick<KeyValueStorage, 'getItem'>): Playlist[] => loadPlaylists({ getItem: () => storage.getItem(UNSENT_KEY) });

export function saveUnsent(storage: Pick<KeyValueStorage, 'setItem'>, playlists: Playlist[]): void {
  try {
    storage.setItem(UNSENT_KEY, JSON.stringify(playlists));
  } catch {
    // full or private storage: nothing can be kept aside
  }
}

export function loadDropped(storage: Pick<KeyValueStorage, 'getItem'>): Record<string, string[]> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(DROPPED_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, ids]) => Array.isArray(ids))) as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function saveDropped(storage: Pick<KeyValueStorage, 'setItem'>, dropped: Record<string, string[]>): void {
  try {
    storage.setItem(DROPPED_KEY, JSON.stringify(dropped));
  } catch {
    // full or private storage: nothing can be kept aside
  }
}

const without = (snapshot: UserDataSnapshot, ids: string[]): UserDataSnapshot => ({
  ...snapshot,
  playlists: snapshot.playlists.filter((p) => !ids.includes(p.id))
});

/** `remote` with what `local` changed since `base`. A playlist of `base` that `remote` no longer has stays out. */
export function rebaseSnapshot(base: UserDataSnapshot, local: UserDataSnapshot, remote: UserDataSnapshot): UserDataSnapshot {
  const list = <T extends { id: string }>(from: T[], mine: T[], theirs: T[]): T[] => {
    const [before, now, there] = [from, mine, theirs].map((items) => new Set(items.map((x) => x.id)));
    return [...theirs.filter((x) => now.has(x.id) || !before.has(x.id)), ...mine.filter((x) => !before.has(x.id) && !there.has(x.id))];
  };
  const playlists = list(base.playlists, local.playlists, remote.playlists).map((playlist) => {
    const before = base.playlists.find((p) => p.id === playlist.id);
    const mine = local.playlists.find((p) => p.id === playlist.id);
    const theirs = remote.playlists.find((p) => p.id === playlist.id);
    if (!mine || !theirs) return playlist;
    // The order is the device's; what another device added goes to the end
    const kept = new Set(list(before?.tracks ?? [], mine.tracks, theirs.tracks).map((t) => t.id));
    const known = new Set(mine.tracks.map((t) => t.id));
    return {
      ...theirs,
      name: before && mine.name === before.name ? theirs.name : mine.name,
      tracks: [...mine.tracks.filter((t) => kept.has(t.id)), ...theirs.tracks.filter((t) => kept.has(t.id) && !known.has(t.id))]
    };
  });
  const choices = { ...remote.choices };
  for (const [id, video] of Object.entries(local.choices)) if (base.choices[id] !== video) choices[id] = video;
  for (const id of Object.keys(base.choices)) if (!(id in local.choices)) delete choices[id];
  return {
    favorites: list(base.favorites, local.favorites, remote.favorites),
    playlists,
    choices,
    podcasts: list(base.podcasts, local.podcasts, remote.podcasts)
  };
}

export interface SyncDeps {
  storage: KeyValueStorage;
  remote: Remote;
  /** Tells the contexts that the stored data was replaced, so they read it again. */
  onApplied: () => void;
  /** How long after a change the push waits, to send a burst of changes (adding 20 tracks) as one. */
  debounceMs?: number;
}

/**
 * Keeps the device and the account in step. The device always works on its own copy (instant, offline too);
 * this sends what changed and brings in what changed elsewhere.
 *
 * Who wins when they differ: the account, unless the device has changes it could not send yet (a flag kept in
 * storage, so it survives closing the app), in which case the device's state is sent. The first sign-in with
 * data from before accounts merges both. All work runs one step at a time.
 */
export class UserDataSync {
  /** What the account is believed to hold; null until the first successful exchange. */
  private synced: UserDataSnapshot | null = null;
  private chain: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  /** The device's data when the sync started: until the account is reached, a difference from it is a change. */
  private startKey: string | null = null;

  constructor(private readonly deps: SyncDeps) {}

  start(): void {
    this.startKey = snapshotKey(this.read());
    this.enqueue(() => this.fullSync());
  }

  /** A context saved something. */
  notifyChanged(): void {
    if (this.disposed) return;
    // Marked at once, not after the wait: closing the app within it must not lose the change to the account's older copy
    const baseline = this.synced ? snapshotKey(this.synced) : this.startKey;
    if (baseline !== null && snapshotKey(this.read()) !== baseline && readSyncFlag(this.deps.storage) !== 'merge') {
      writeSyncFlag(this.deps.storage, 'local');
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.enqueue(() => this.pushChanges());
    }, this.deps.debounceMs ?? 800);
  }

  /** The app came back to the foreground or the network returned: retry what is pending, or pick up news. */
  refresh(): void {
    this.enqueue(() => (this.synced && !readSyncFlag(this.deps.storage) ? this.pull() : this.fullSync()));
  }

  /** Resolves when everything queued so far has run (tests, and tidy shutdown). */
  idle(): Promise<void> {
    return this.chain;
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private enqueue(job: () => Promise<void>): void {
    this.chain = this.chain.then(() => (this.disposed ? undefined : job())).catch((error) => {
      console.warn('[Sync]', error instanceof Error ? error.message : error);
    });
  }

  private read(): UserDataSnapshot {
    return readSnapshot(this.deps.storage);
  }

  /** An account without the podcast tables says nothing about the podcasts: the device's list stands in, so it is neither wiped nor re-sent. */
  private normalize(remoteData: RemoteSnapshot): UserDataSnapshot {
    if (!remoteData.podcastsMissing) return remoteData;
    const { podcastsMissing: _missing, ...rest } = remoteData;
    return { ...rest, podcasts: this.read().podcasts };
  }

  private apply(snapshot: UserDataSnapshot): void {
    writeSnapshot(this.deps.storage, snapshot);
    this.deps.onApplied();
  }

  /** The account holds exactly this: what the device has beyond it was not sent. */
  private confirm(snapshot: UserDataSnapshot): void {
    this.synced = snapshot;
    try {
      this.deps.storage.setItem(SENT_KEY, JSON.stringify(Object.fromEntries(snapshot.playlists.map((p) => [p.id, p.tracks.map((t) => t.id)]))));
    } catch {
      // full or private storage: the older record stays, and more counts as not sent
    }
  }

  /**
   * Before these playlists leave the device: what the account never got of them is kept aside, tracks put in and
   * tracks taken out (INV-COLAB-08).
   */
  private keepUnsent(playlists: Playlist[]): void {
    const { storage } = this.deps;
    const dropped = loadDropped(storage);
    for (const p of playlists) {
      const now = new Set(p.tracks.map((t) => t.id));
      const removed = [...sentTracks(storage, p)].filter((id) => !now.has(id));
      if (removed.length > 0) saveDropped(storage, Object.assign(dropped, { [p.id]: [...new Set([...(dropped[p.id] ?? []), ...removed])] }));
    }
    const unsent = playlists.flatMap((p) => {
      const sent = sentTracks(storage, p);
      const tracks = p.tracks.filter((t) => !sent.has(t.id));
      return tracks.length > 0 ? [{ ...p, tracks }] : [];
    });
    if (unsent.length > 0) saveUnsent(storage, mergeCopies(loadUnsent(storage), unsent));
  }

  private async fullSync(): Promise<void> {
    const { storage, remote } = this.deps;
    const flag = readSyncFlag(storage);
    const before = snapshotKey(this.read());

    let remoteData: UserDataSnapshot;
    try {
      remoteData = this.normalize(await remote.fetchAll());
    } catch (error) {
      if (error instanceof RemoteError) return; // offline or refused: stay as is, try again later
      throw error;
    }

    const local = this.read();
    // The user changed something while the account was being read: that change must not be overwritten
    const changedMeanwhile = snapshotKey(local) !== before;

    if (flag === 'merge') {
      const merged = mergeSnapshots(local, remoteData);
      this.apply(merged);
      await this.send(remoteData, merged);
    } else if (flag === 'local' || changedMeanwhile) {
      await this.send(remoteData, local);
    } else {
      if (snapshotKey(remoteData) !== snapshotKey(local)) this.apply(remoteData);
      this.confirm(remoteData);
    }
  }

  /** Brings the account to `target`. On failure the account's state stays the baseline and the flag stays set. */
  private async send(remoteData: UserDataSnapshot, target: UserDataSnapshot, retried = false): Promise<void> {
    const { storage, remote } = this.deps;
    this.synced = remoteData;
    const diff = diffSnapshots(remoteData, target);
    if (isEmptyDiff(diff)) {
      writeSyncFlag(storage, null);
      this.confirm(target);
      return;
    }
    writeSyncFlag(storage, 'local');
    try {
      // Writing the row of a playlist that was moved by an invite would bring the personal one back, and a track taken
      // out of it would "go" in silence and stay in the shared list. Writing again a track the account already had is
      // checked too: the emptied row may still be there, and would take back one that was removed from the shared list
      // meanwhile. A track never sent needs no check: the account takes it, for the adoption, or refuses it once the row
      // is gone, and `refused` reads the account again (INV-COLAB-08)
      const sentBefore = new Map(target.playlists.map((p) => [p.id, sentTracks(storage, p)]));
      const touched = [
        ...new Set([
          ...diff.playlistUpserts.map((p) => p.id),
          ...diff.playlistTrackUpserts.filter((t) => sentBefore.get(t.playlistId)?.has(t.track.id)).map((t) => t.playlistId),
          ...diff.playlistTrackRemovals.map((r) => r.playlistId)
        ])
      ];
      const moved = touched.length > 0 ? ((await remote.moved?.(touched)) ?? []) : [];
      if (moved.length > 0) {
        const local = this.read();
        const leaving = local.playlists.filter((p) => moved.includes(p.id));
        this.keepUnsent(leaving);
        // A row already emptied by the invite is still in the account: noted, so that the adoption deletes it
        const emptied = leaving.filter((p) => remoteData.playlists.some((r) => r.id === p.id && r.tracks.length === 0));
        if (emptied.length > 0) saveUnsent(storage, mergeCopies(loadUnsent(storage), emptied.map((p) => ({ ...p, tracks: [] }))));
        this.apply(without(local, moved));
        return await this.send(without(remoteData, moved), this.read(), retried);
      }
      this.confirm(remoteData);
      await remote.push(diff);
    } catch (error) {
      if (error instanceof RemoteError && !error.retryable) await this.refused(error, remoteData, retried);
      else if (!(error instanceof RemoteError)) throw error;
      return;
    }
    this.confirm(target);
    // Changes made while sending are still pending
    if (snapshotKey(this.read()) === snapshotKey(target)) writeSyncFlag(storage, null);
    else this.notifyChanged();
  }

  private async pushChanges(): Promise<void> {
    if (!this.synced) return this.fullSync();
    const local = this.read();
    const diff = diffSnapshots(this.synced, local);
    if (isEmptyDiff(diff)) {
      writeSyncFlag(this.deps.storage, null);
      return;
    }
    await this.send(this.synced, local);
  }

  /** News from other devices, when this one has nothing pending. */
  private async pull(): Promise<void> {
    if (!this.synced) return this.fullSync();
    let remoteData: UserDataSnapshot;
    try {
      remoteData = this.normalize(await this.deps.remote.fetchAll());
    } catch (error) {
      if (error instanceof RemoteError) return;
      throw error;
    }
    const untouched = snapshotKey(this.read()) === snapshotKey(this.synced) && !readSyncFlag(this.deps.storage);
    if (!untouched) return;
    if (snapshotKey(remoteData) !== snapshotKey(this.synced)) this.apply(remoteData);
    this.confirm(remoteData);
  }

  /**
   * The account refused these changes for good. When the cause can be a playlist it no longer has (moved or deleted
   * by another device), only that one leaves the device, and the other changes go again over what the account has
   * now. Otherwise (a limit, a malformed row) its state wins, and the device takes it.
   */
  private async refused(error: RemoteError, base: UserDataSnapshot, retried: boolean): Promise<void> {
    let remoteData: UserDataSnapshot;
    try {
      remoteData = this.normalize(await this.deps.remote.fetchAll());
    } catch (failure) {
      if (failure instanceof RemoteError) return; // the change stays pending
      throw failure;
    }
    const local = this.read();
    const known = new Set(base.playlists.map((p) => p.id));
    const there = new Set(remoteData.playlists.map((p) => p.id));
    const gone = local.playlists.filter((p) => known.has(p.id) && !there.has(p.id));
    this.keepUnsent(gone);
    if (gone.length > 0 && !retried) {
      const rebased = rebaseSnapshot(base, local, remoteData);
      this.apply(rebased);
      return this.send(remoteData, rebased, true);
    }
    console.warn(`[Sync] A conta recusou as alterações (${error.message}); mantendo o que ela tem.`);
    writeSyncFlag(this.deps.storage, null);
    this.synced = null;
    await this.fullSync();
  }
}
