import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import { expo } from '../../app.json';
import { dayKey, maybeRequestReview, recordOpenDay, shouldAsk } from '../review-prompt';

jest.mock('expo-store-review', () => ({ isAvailableAsync: jest.fn(), requestReview: jest.fn() }));
const available = StoreReview.isAvailableAsync as jest.Mock;
const request = StoreReview.requestReview as jest.Mock;

const twoDays = { days: ['2026-12-1', '2026-12-2'] };

describe('shouldAsk', () => {
  test('3 stars on level 3+ after two days, not yet asked this version', () => {
    expect(shouldAsk(twoDays, 3, 3, '1.3.1')).toBe(true);
  });
  test.each([
    ['fewer than 3 stars', twoDays, 5, 2],
    ['before level 3', twoDays, 2, 3],
    ['only one open day', { days: ['2026-12-1'] }, 5, 3],
    ['already asked this version', { ...twoDays, askedVersion: '1.3.1' }, 5, 3],
  ])('no when %s', (_, s, level, stars) => {
    expect(shouldAsk(s, level, stars, '1.3.1')).toBe(false);
  });
  test('asks again after a version change', () => {
    expect(shouldAsk({ ...twoDays, askedVersion: '1.3.0' }, 5, 3, '1.3.1')).toBe(true);
  });
});

describe('storage flow', () => {
  beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });

  test('the same day only counts once', async () => {
    await recordOpenDay();
    await recordOpenDay();
    expect(JSON.parse((await AsyncStorage.getItem('perfect-fit-review-v1'))!).days).toEqual([dayKey()]);
  });

  test('requests once per version, recording it', async () => {
    available.mockResolvedValue(true);
    await AsyncStorage.setItem('perfect-fit-review-v1', JSON.stringify(twoDays));
    await maybeRequestReview(4, 3);
    await maybeRequestReview(5, 3);
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse((await AsyncStorage.getItem('perfect-fit-review-v1'))!).askedVersion).toBe(expo.version);
  });

  test('unavailable: no request and the version stays unrecorded', async () => {
    available.mockResolvedValue(false);
    await AsyncStorage.setItem('perfect-fit-review-v1', JSON.stringify(twoDays));
    await maybeRequestReview(4, 3);
    expect(request).not.toHaveBeenCalled();
    expect(JSON.parse((await AsyncStorage.getItem('perfect-fit-review-v1'))!).askedVersion).toBeUndefined();
  });
});
