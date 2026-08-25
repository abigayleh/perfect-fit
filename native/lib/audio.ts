import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { Settings } from './settings';

// App-wide audio: a looping music track and a one-shot click SFX.
// Players are created once; `applyAudioSettings` keeps them in sync with the toggles.
// The click SFX uses a small round-robin pool so rapid taps never land on a
// player that is still finishing (or still rewinding) from the previous tap.
const CLICK_VOICES = 4;
let music: AudioPlayer | null = null;
let clicks: AudioPlayer[] = [];
let clickVoice = 0;
let soundOn = true;
let musicOn = false;

export async function initAudio() {
  if (music) return;
  try {
    await setAudioModeAsync({ playsInSilentMode: true });
    music = createAudioPlayer(require('../assets/audio/bgm.mp3'));
    music.loop = true;
    music.volume = 0.4;
    clicks = Array.from({ length: CLICK_VOICES }, () => {
      const player = createAudioPlayer(require('../assets/audio/click.mp3'));
      player.volume = 0.6;
      return player;
    });
  } catch {}
}

// Sync players with current settings — call on load and after every toggle.
export function applyAudioSettings(s: Settings) {
  soundOn = s.sound;
  musicOn = s.music;
  if (musicOn) music?.play();
  else music?.pause();
}

export function playClick() {
  if (!soundOn || clicks.length === 0) return;
  const player = clicks[clickVoice];
  clickVoice = (clickVoice + 1) % clicks.length;
  // seekTo is async — playing before it resolves silently no-ops on a finished player.
  player.seekTo(0).then(() => player.play()).catch(() => {});
}

// Background/foreground lifecycle — resuming respects the music toggle.
export function pauseMusic() { music?.pause(); }
export function resumeMusic() { if (musicOn) music?.play(); }
