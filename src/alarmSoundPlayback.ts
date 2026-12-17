type AlarmPlayer = {
  loop: boolean;
  volume: number;
  play(): void;
  pause(): void;
  release(): void;
};

function releasePlayer(player: AlarmPlayer | null): void {
  try {
    player?.release();
  } catch {
    // Cleanup can fail after ownership has already been relinquished.
  }
}

export function createAlarmSoundPlayback(
  configureAudio: () => Promise<void>,
  createPlayer: () => AlarmPlayer,
) {
  let activePlayer: AlarmPlayer | null = null;
  let startPromise: Promise<void> | null = null;
  let lifecycleGeneration = 0;

  async function start(): Promise<void> {
    if (activePlayer) {
      return;
    }

    if (startPromise) {
      return startPromise;
    }

    const generation = ++lifecycleGeneration;
    const pendingStart = (async () => {
      const maxAttempts = 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        let player: AlarmPlayer | null = null;
        try {
          await configureAudio();
          if (generation !== lifecycleGeneration) {
            return;
          }

          player = createPlayer();
          player.loop = true;
          player.volume = 1;
          player.play();
          activePlayer = player;
          return;
        } catch (error) {
          releasePlayer(player);
          if (generation !== lifecycleGeneration) {
            return;
          }
          if (attempt === maxAttempts) {
            throw error;
          }
        }
      }
    })();

    startPromise = pendingStart;
    try {
      await pendingStart;
    } finally {
      if (startPromise === pendingStart) {
        startPromise = null;
      }
    }
  }

  function stop(): void {
    lifecycleGeneration += 1;
    startPromise = null;
    const player = activePlayer;
    activePlayer = null;
    if (!player) {
      return;
    }

    try {
      player.pause();
    } catch {
      // Still attempt to release the player if pause fails.
    } finally {
      releasePlayer(player);
    }
  }

  return { start, stop };
}
