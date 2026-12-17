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
   * With 'auto' (the provider's view) the video also gets a frame: a landscape video sits in a rounded card inset from the
   * edges, and a portrait video from a phone keeps the phone's shape, centered with rounded corners.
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
  // The incoming video's size, for the phone frame's shape.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const resolved: Fit = fit === 'auto' ? autoFit : fit;
  const framed = fit === 'auto';
  const phone = framed && !!stream && resolved === 'contain' && !!size && size.h > size.w;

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
      setSize((s) => (s && s.w === video.videoWidth && s.h === video.videoHeight ? s : { w: video.videoWidth, h: video.videoHeight }));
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

  // One video element in one place for every shape. Swapping wrappers would make React replace the element and drop the
  // stream (the frame came up empty while the blurred backdrop played), so only the wrappers' classes change.
  const frameClass = phone
    ? 'relative h-full max-w-full overflow-hidden rounded-[32px] bg-black'
    : framed
      ? 'relative h-full w-full overflow-hidden rounded-2xl border border-[rgba(221,234,229,0.12)] bg-[#0C100C] shadow-2xl shadow-black/40'
      : 'absolute inset-0';

  return (
    <div ref={boxRef} className={`flex-1 relative bg-[#080B08] min-h-0 overflow-hidden ${phone ? 'px-7 py-6' : framed ? 'p-7' : ''}`}>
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

      {/* Web: a rounded card inset from the edges. Phone held upright: the phone's shape, centered. */}
      <div className={framed ? 'relative h-full w-full flex items-center justify-center' : 'absolute inset-0'}>
        <div className={frameClass} style={phone && size ? { aspectRatio: `${size.w} / ${size.h}` } : undefined}>
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className={`absolute inset-0 w-full h-full ${phone || resolved === 'cover' ? 'object-cover' : 'object-contain'}`}
          />
        </div>
      </div>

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
