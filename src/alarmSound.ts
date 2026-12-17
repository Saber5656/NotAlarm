import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { createAlarmSoundPlayback } from './alarmSoundPlayback';
import { createAlarmToneBytes } from './alarmTone';

const ALARM_TONE_FILENAME = 'already-up-alarm-v1.wav';

function ensureAlarmToneUri(): string {
  const file = new File(Paths.cache, ALARM_TONE_FILENAME);
  if (!file.exists) {
    file.create();
    file.write(createAlarmToneBytes());
  }
  return file.uri;
}

const playback = createAlarmSoundPlayback(
  () => setAudioModeAsync({
    interruptionMode: 'doNotMix',
    playsInSilentMode: true,
    shouldPlayInBackground: true,
  }),
  () => createAudioPlayer(ensureAlarmToneUri()),
);

export async function startForegroundAlarmSound(): Promise<void> {
  if (Platform.OS !== 'web') {
    return playback.start();
  }
}

export function stopForegroundAlarmSound(): void {
  playback.stop();
}
