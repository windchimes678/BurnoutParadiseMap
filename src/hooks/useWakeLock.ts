import { useEffect, useRef } from 'react';

/**
 * Keeps mobile/Android screens awake while active (turn-by-turn navigation,
 * Drive View, or live telemetry). Uses the standard Screen Wake Lock API on
 * secure contexts and falls back to a tiny muted inline stream for local
 * LAN HTTP sessions (e.g., http://192.168.x.x:8765).
 */
export function useWakeLock(active: boolean) {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!active) {
      if (sentinelRef.current) {
        sentinelRef.current.release().catch(() => {});
        sentinelRef.current = null;
      }
      if (videoRef.current) {
        try {
          videoRef.current.pause();
          videoRef.current.srcObject = null;
          videoRef.current.remove();
        } catch {
          // Ignore cleanup errors
        }
        videoRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const startVideoFallback = () => {
      if (cancelled || videoRef.current) return;
      try {
        const c = document.createElement('canvas');
        c.width = 2;
        c.height = 2;
        const c2d = c.getContext('2d');
        if (c2d) {
          c2d.fillStyle = '#000';
          c2d.fillRect(0, 0, 2, 2);
        }
        const cap = (c as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream })
          .captureStream;
        if (typeof cap !== 'function') return;
        const stream = cap.call(c, 1);
        const v = document.createElement('video');
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
        v.setAttribute('playsinline', '');
        v.setAttribute('muted', '');
        v.setAttribute('aria-hidden', 'true');
        v.style.position = 'fixed';
        v.style.width = '1px';
        v.style.height = '1px';
        v.style.opacity = '0.001';
        v.style.pointerEvents = 'none';
        v.style.bottom = '0';
        v.style.left = '0';
        v.srcObject = stream;
        document.body.appendChild(v);
        streamRef.current = stream;
        videoRef.current = v;
        v.play().catch(() => {
          // Will retry on next user pointer interaction
        });
      } catch {
        // Ignore browsers blocking captureStream
      }
    };

    const requestLock = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      if (sentinelRef.current && !sentinelRef.current.released) return;

      if ('wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function') {
        try {
          const lock = await navigator.wakeLock.request('screen');
          if (cancelled) {
            lock.release().catch(() => {});
            return;
          }
          lock.addEventListener?.('release', () => {
            if (sentinelRef.current === lock) {
              sentinelRef.current = null;
            }
          });
          sentinelRef.current = lock;
          return;
        } catch {
          // Fall through to video keep-awake fallback on insecure HTTP or strict policies
        }
      }

      if (!videoRef.current) {
        startVideoFallback();
      } else if (videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    };

    void requestLock();

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void requestLock();
      }
    };

    const onUserGesture = () => {
      void requestLock();
      if (videoRef.current && videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('pointerdown', onUserGesture, { passive: true });

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('pointerdown', onUserGesture);
      if (sentinelRef.current) {
        sentinelRef.current.release().catch(() => {});
        sentinelRef.current = null;
      }
      if (videoRef.current) {
        try {
          videoRef.current.pause();
          videoRef.current.srcObject = null;
          videoRef.current.remove();
        } catch {
          // Ignore cleanup errors
        }
        videoRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [active]);
}
