let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => null);
  }
  return sharedAudioCtx;
}

/**
 * Plays a short two-tone WebAudio chime when a new prepaid order arrives.
 */
export function playOrderAlertTone(): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    const now = ctx.currentTime;
    const playNote = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.22, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + startOffset + duration,
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playNote(880, 0, 0.16);
    playNote(1174.66, 0.18, 0.22);
    return true;
  } catch {
    return false;
  }
}

export function showBrowserOrderNotification(
  title: string,
  body: string,
): boolean {
  try {
    if (
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    ) {
      return false;
    }
    new Notification(title, {
      body,
      tag: 'dezzlr-merchant-new-order',
    });
    return true;
  } catch {
    return false;
  }
}

export async function triggerOrderAlert(input: {
  title: string;
  body: string;
}): Promise<{ audioPlayed: boolean; notificationShown: boolean }> {
  const audioPlayed = playOrderAlertTone();
  const notificationShown = showBrowserOrderNotification(
    input.title,
    input.body,
  );
  return { audioPlayed, notificationShown };
}
