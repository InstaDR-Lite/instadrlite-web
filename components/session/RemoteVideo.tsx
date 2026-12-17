'use client';

import { useEffect, useRef, useState } from 'react';

type Fit = 'cover' | 'contain';

interface RemoteVideoProps {
  stream: MediaStream | null;
  /** Provider view: pass session.status */
  status?: string;
  /** Patient view: pass a custom waiting message */
  waitingText?: string;
  /**
   * How the remote video fills its tile.
   * - 'auto': decided from the shape of the video that arrives, not the device. Same orientation as the tile (web to web,
   *   both landscape) fills it edge to edge; a different one (a phone held upright in a wide tile) is shown whole, with a
   *   blurred copy of the same video behind it so the sides are not empty bars. Updates when the phone rotates or the
   *   window is resized.
   * - 'cover' or 'contain': always that.
   */
  fit?: Fit | 'auto';
}

/** Cover when the video and the tile are both landscape or both portrait; contain when they differ. */
export function chooseFit(videoWidth: number, videoHeight: number, boxWidth: number, boxHeight: number): Fit | null {
  if (!videoWidth || !videoHeight || !boxWidth || !boxHeight) return null; // nothing decoded or laid out yet
  return videoWidth / videoHeight > 1 === boxWidth / boxHeight > 1 ? 'cover' : 'contain';
}

export function RemoteVideo({ stream, status, waitingText, fit = 'cover' }: RemoteVideoProps) {
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const backdropRef = useRef<HTMLVideoElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // Until the first frame tells us its shape, show the whole picture: nothing gets cropped by mistake.
  const [autoFit, setAutoFit] = useState<Fit>('contain');
  const resolved: Fit = fit === 'auto' ? autoFit : fit;

  useEffect(() => {
    const videoElement = remoteVideoRef.current;
    if (!videoElement) return;

    if (stream) {
      videoElement.srcObject = stream;

      // Explicit play trigger — bypasses Safari/Firefox autoplay blocks
      videoElement.play().catch((error) => {
        console.warn('[RemoteVideo] Autoplay blocked, retrying muted:', error);
        videoElement.muted = true;
        videoElement.play().catch(err =>
          console.error('[RemoteVideo] Playback hard-blocked:', err)
        );
      });
    } else {
      videoElement.srcObject = null;
    }
  }, [stream]);

  // Watch the video's shape (first frame, phone rotation) and the tile's shape (window resize).
  useEffect(() => {
    if (fit !== 'auto') return;
    const video = remoteVideoRef.current;
    const box = boxRef.current;
    if (!video || !box) return;

    let logged = '';
    const update = () => {
      const next = chooseFit(video.videoWidth, video.videoHeight, box.clientWidth, box.clientHeight);
      if (!next) return;
      const dims = `${video.videoWidth}x${video.videoHeight}`;
      if (dims !== logged) {
        // Check on a real phone call: an upright phone should report a portrait size (for example 480x640).
        console.debug('[RemoteVideo] remote video', dims, '→', next);
        logged = dims;
      }
      setAutoFit(next);
    };

    video.addEventListener('loadedmetadata', update);
    video.addEventListener('resize', update); // fires when the incoming resolution or orientation changes
    const observer = new ResizeObserver(update);
    observer.observe(box);
    update();
    return () => {
      video.removeEventListener('loadedmetadata', update);
      video.removeEventListener('resize', update);
      observer.disconnect();
    };
  }, [fit, stream]);

  // The blurred backdrop shows the same stream. It is muted, so the sound plays once.
  const showBackdrop = fit === 'auto' && resolved === 'contain' && !!stream;
  useEffect(() => {
    const backdrop = backdropRef.current;
    if (!backdrop) return;
    backdrop.srcObject = showBackdrop ? stream : null;
    if (showBackdrop) backdrop.play().catch(() => { /* decorative; the main video carries the call */ });
  }, [showBackdrop, stream]);

  // Resolve overlay text
  const overlayText = (() => {
    if (stream) return null;                          // stream active — no overlay
    if (waitingText) return waitingText;              // patient view custom text
    if (status === 'local_only') return '// waiting for patient...';
    return '// initializing pipeline...';             // provider default
  })();

  return (
    <div ref={boxRef} className="flex-1 relative bg-[#080B08] min-h-0 overflow-hidden">
      {showBackdrop && (
        <video
          ref={backdropRef}
          aria-hidden="true"
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-50 pointer-events-none"
        />
      )}

      <video
        ref={remoteVideoRef}
        autoPlay
        playsInline
        className={`absolute inset-0 w-full h-full ${resolved === 'contain' ? 'object-contain' : 'object-cover'}`}
      />

      {overlayText && (
        <div className="flex-1 absolute inset-0 flex items-center justify-center">
          <span className="text-[11px] text-white tracking-widest uppercase">
            {overlayText}
          </span>
        </div>
      )}
    </div>
  );
}
