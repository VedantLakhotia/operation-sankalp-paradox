export type SortieRank = 'S' | 'A' | 'B' | 'C';

export interface LeaderboardEntry {
  id: string;
  callsign: string;
  score: number;
  timeSec: number;
  rank: SortieRank;
  isBenchmark?: boolean;
}

const STORAGE_KEY = 'operation_sankalp_top5_v1';
const CALLSIGN_KEY = 'operation_sankalp_callsign_v1';

export const BENCHMARK_ENTRIES: LeaderboardEntry[] = [
  { id: 'bench-1', callsign: 'INS CHENNAI', score: 3450, timeSec: 112, rank: 'S', isBenchmark: true },
  { id: 'bench-2', callsign: 'INS KOCHI', score: 2680, timeSec: 148, rank: 'A', isBenchmark: true },
  { id: 'bench-3', callsign: 'INS VISAKHA', score: 1950, timeSec: 176, rank: 'B', isBenchmark: true },
];

let memoryFallback: LeaderboardEntry[] = [...BENCHMARK_ENTRIES];

export function sanitizeCallsign(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9 _-]/g, '').trim();
  if (cleaned.length < 3) return 'COMMANDER';
  return cleaned.slice(0, 12);
}

export function getSavedCallsign(): string {
  try {
    const val = window.localStorage.getItem(CALLSIGN_KEY);
    return val ? sanitizeCallsign(val) : 'COMMANDER';
  } catch {
    return 'COMMANDER';
  }
}

export function setSavedCallsign(callsign: string): void {
  try {
    window.localStorage.setItem(CALLSIGN_KEY, sanitizeCallsign(callsign));
  } catch {
    // Ignore storage unavailability
  }
}

function sortAndTrimTop5(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries]
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.timeSec - b.timeSec))
    .slice(0, 5);
}

function persistEntries(entries: LeaderboardEntry[]): void {
  memoryFallback = entries;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage unavailability
  }
}

export function loadLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = sortAndTrimTop5(BENCHMARK_ENTRIES);
      persistEntries(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = sortAndTrimTop5(BENCHMARK_ENTRIES);
      persistEntries(seeded);
      return seeded;
    }
    const valid = parsed.filter(
      (e): e is LeaderboardEntry =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as LeaderboardEntry).id === 'string' &&
        typeof (e as LeaderboardEntry).callsign === 'string' &&
        typeof (e as LeaderboardEntry).score === 'number' &&
        typeof (e as LeaderboardEntry).timeSec === 'number' &&
        typeof (e as LeaderboardEntry).rank === 'string'
    );
    return valid.length > 0 ? sortAndTrimTop5(valid) : sortAndTrimTop5(BENCHMARK_ENTRIES);
  } catch {
    return sortAndTrimTop5(memoryFallback);
  }
}

export function recordSortieRun(
  callsign: string,
  score: number,
  timeSec: number,
  rank: SortieRank
): { entries: LeaderboardEntry[]; newEntryId: string } {
  const newEntryId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const entry: LeaderboardEntry = {
    id: newEntryId,
    callsign: sanitizeCallsign(callsign),
    score,
    timeSec: Math.max(1, Math.round(timeSec)),
    rank,
    isBenchmark: false,
  };
  const current = loadLeaderboard();
  const next = sortAndTrimTop5([...current, entry]);
  persistEntries(next);
  return { entries: next, newEntryId };
}

export function updateSortieCallsign(entryId: string, rawCallsign: string): LeaderboardEntry[] {
  const clean = sanitizeCallsign(rawCallsign);
  setSavedCallsign(clean);
  const current = loadLeaderboard();
  const next = current.map((e) => (e.id === entryId ? { ...e, callsign: clean } : e));
  persistEntries(next);
  return next;
}
