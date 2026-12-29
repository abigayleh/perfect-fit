import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import { expo } from '../app.json';

const KEY = 'perfect-fit-review-v1';
const MIN_LEVEL = 3;

export type ReviewState = { days: string[]; askedVersion?: string };

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

// 3-star finish from level 3 on, app opened on 2+ calendar days, not yet asked this version.
export function shouldAsk(s: ReviewState, level: number, stars: number, version: string): boolean {
  return stars === 3 && level >= MIN_LEVEL && s.days.length >= 2 && s.askedVersion !== version;
}

async function read(): Promise<ReviewState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ReviewState) : { days: [] };
  } catch {
    return { days: [] };
  }
}

const write = (s: ReviewState) => AsyncStorage.setItem(KEY, JSON.stringify(s));

// Only "2+ distinct days" matters, so keep just the last two.
export async function recordOpenDay(): Promise<void> {
  const s = await read();
  const today = dayKey();
  if (!s.days.includes(today)) await write({ ...s, days: [...s.days, today].slice(-2) });
}

// Apple may show nothing; the version is recorded once requested either way.
export async function maybeRequestReview(level: number, stars: number): Promise<void> {
  const s = await read();
  if (!shouldAsk(s, level, stars, expo.version) || !(await StoreReview.isAvailableAsync())) return;
  await write({ ...s, askedVersion: expo.version });
  await StoreReview.requestReview();
}
