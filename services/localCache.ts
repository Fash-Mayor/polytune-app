import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  LearnerLevel,
  LyricExplanation,
  SongLesson,
} from "../types/learning";
import type { LyricLine, LyricsSource } from "../types/lyrics";

export const DEFAULT_LOCAL_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

type CacheIndexEntry = {
  id: string;
  key: string;
  savedAt: number;
  lastAccessedAt: number;
};

type CacheStoredPayload<T> = {
  value: T;
  savedAt: number;
};

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys?: () => Promise<readonly string[]>;
  multiRemove?: (keys: readonly string[]) => Promise<void>;
}

const INDEX_PREFIX = "@polytune:lru_index:";
const ENTRY_PREFIX = "@polytune:lru_entry:";

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function makeEntryId(key: string): string {
  return `${fnv1aHash(key)}_${key.length}`;
}

export class PersistedLruCache<T> {
  private readonly namespace: string;
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly storage: KeyValueStorage;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: {
    namespace: string;
    maxEntries: number;
    ttlMs?: number;
    storage?: KeyValueStorage;
  }) {
    this.namespace = options.namespace;
    this.maxEntries = Math.max(1, options.maxEntries);
    this.ttlMs = options.ttlMs ?? DEFAULT_LOCAL_CACHE_TTL_MS;
    this.storage = options.storage ?? AsyncStorage;
  }

  private get indexKey(): string {
    return `${INDEX_PREFIX}${this.namespace}`;
  }

  private entryStorageKey(id: string): string {
    return `${ENTRY_PREFIX}${this.namespace}:${id}`;
  }

  private enqueue<R>(fn: () => Promise<R>): Promise<R> {
    const next = this.writeQueue.then(fn, fn);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async readIndex(): Promise<CacheIndexEntry[]> {
    try {
      const raw = await this.storage.getItem(this.indexKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is CacheIndexEntry =>
          item &&
          typeof item.id === "string" &&
          typeof item.key === "string" &&
          typeof item.savedAt === "number" &&
          typeof item.lastAccessedAt === "number",
      );
    } catch {
      return [];
    }
  }

  private async writeIndex(entries: CacheIndexEntry[]): Promise<void> {
    await this.storage.setItem(this.indexKey, JSON.stringify(entries));
  }

  async get(
    key: string,
  ): Promise<{ value: T; savedAt: number } | null> {
    return this.enqueue(async () => {
      const id = makeEntryId(key);
      const rawEntry = await this.storage.getItem(this.entryStorageKey(id));
      if (!rawEntry) return null;

      let parsed: CacheStoredPayload<T> | null = null;
      try {
        parsed = JSON.parse(rawEntry) as CacheStoredPayload<T>;
      } catch {
        parsed = null;
      }

      const now = Date.now();
      if (
        !parsed ||
        parsed.value === undefined ||
        typeof parsed.savedAt !== "number" ||
        now - parsed.savedAt > this.ttlMs
      ) {
        // Expired or corrupted entry: prune cleanly.
        await this.storage.removeItem(this.entryStorageKey(id)).catch(() => {});
        const index = await this.readIndex();
        const filtered = index.filter((item) => item.id !== id);
        if (filtered.length !== index.length) {
          await this.writeIndex(filtered).catch(() => {});
        }
        return null;
      }

      const index = await this.readIndex();
      const idx = index.findIndex((item) => item.id === id);
      if (idx >= 0) {
        const [entry] = index.splice(idx, 1);
        index.push({ ...entry!, lastAccessedAt: now });
        await this.writeIndex(index).catch(() => {});
      }

      return { value: parsed.value, savedAt: parsed.savedAt };
    });
  }

  async set(key: string, value: T, savedAt = Date.now()): Promise<void> {
    return this.enqueue(async () => {
      const id = makeEntryId(key);
      const now = Date.now();

      const payload: CacheStoredPayload<T> = { value, savedAt };
      await this.storage.setItem(
        this.entryStorageKey(id),
        JSON.stringify(payload),
      );

      let index = await this.readIndex();
      const valid: CacheIndexEntry[] = [];
      const expiredEntries: CacheIndexEntry[] = [];
      for (const item of index) {
        if (item.id === id) continue;
        if (now - item.savedAt > this.ttlMs) {
          expiredEntries.push(item);
        } else {
          valid.push(item);
        }
      }
      index = valid;
      index.push({
        id,
        key,
        savedAt,
        lastAccessedAt: now,
      });

      const evicted = [...expiredEntries];
      if (index.length > this.maxEntries) {
        const overflow = index.length - this.maxEntries;
        evicted.push(...index.slice(0, overflow));
        index = index.slice(overflow);
      }

      if (evicted.length > 0) {
        await Promise.all(
          evicted.map((entry) =>
            this.storage
              .removeItem(this.entryStorageKey(entry.id))
              .catch(() => {}),
          ),
        );
      }

      await this.writeIndex(index);
    });
  }

  async remove(key: string): Promise<void> {
    return this.enqueue(async () => {
      const id = makeEntryId(key);
      await this.storage.removeItem(this.entryStorageKey(id)).catch(() => {});
      const index = await this.readIndex();
      const next = index.filter((item) => item.id !== id);
      if (next.length !== index.length) {
        await this.writeIndex(next);
      }
    });
  }

  async clear(): Promise<void> {
    return this.enqueue(async () => {
      const index = await this.readIndex();
      const keysToRemove = [
        this.indexKey,
        ...index.map((entry) => this.entryStorageKey(entry.id)),
      ];
      if (typeof this.storage.multiRemove === "function") {
        await this.storage.multiRemove(keysToRemove).catch(() => {});
      } else {
        await Promise.all(
          keysToRemove.map((k) =>
            this.storage.removeItem(k).catch(() => {}),
          ),
        );
      }
    });
  }
}

export type CachedLyricsPayload = {
  lyricsData: LyricLine[];
  isSynced: boolean;
  lyricsSource: LyricsSource;
};

export type CachedSongLessonPayload = {
  lesson: SongLesson;
  learnerLevel: LearnerLevel;
};

export const LYRICS_LRU_MAX_ENTRIES = 40;
export const SONG_LESSON_LRU_MAX_ENTRIES = 20;
export const DEEP_DIVE_LRU_MAX_ENTRIES = 60;

export const lyricsLruCache = new PersistedLruCache<CachedLyricsPayload>({
  namespace: "lyrics_v1",
  maxEntries: LYRICS_LRU_MAX_ENTRIES,
  ttlMs: DEFAULT_LOCAL_CACHE_TTL_MS,
});

export const songLessonLruCache = new PersistedLruCache<SongLesson>({
  namespace: "song_lessons_v1",
  maxEntries: SONG_LESSON_LRU_MAX_ENTRIES,
  ttlMs: DEFAULT_LOCAL_CACHE_TTL_MS,
});

export const deepDiveLruCache = new PersistedLruCache<LyricExplanation>({
  namespace: "deep_dives_v1",
  maxEntries: DEEP_DIVE_LRU_MAX_ENTRIES,
  ttlMs: DEFAULT_LOCAL_CACHE_TTL_MS,
});

export async function clearAllLocalCaches(): Promise<void> {
  await Promise.all([
    lyricsLruCache.clear(),
    songLessonLruCache.clear(),
    deepDiveLruCache.clear(),
  ]);
}
