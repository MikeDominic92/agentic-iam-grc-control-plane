import { useEffect, useRef, useState } from 'react';

const chapters = [
  {
    start: 0, time: '0:00', label: 'Blast-radius map',
    cue: 'AegisJIT replaces standing admin keys with one-hour access and live blast-radius maps.',
  },
  {
    start: 6.4, time: '0:06', label: 'Guardrail & Cedar deny',
    cue: 'When an AI agent asks for wildcard admin rights, the AegisJIT guardrail and Cedar block it.',
  },
  {
    start: 12.92, time: '0:13', label: '1-hour scoped grant',
    cue: 'One click scopes a one-hour read-only grant, cutting seven zones to three as a teammate approves.',
  },
  {
    start: 19.14, time: '0:19', label: 'Tamper-evident proof',
    cue: 'Every action seals into tamper-evident receipts, verified offline across sixty checks with zero wildcard leaks.',
  },
  {
    start: 26.69, time: '0:27', label: 'Live demo sandbox',
    cue: 'Try the live demo in your browser, with no login required.',
  },
];

export function ElevatorPitchPlayer() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [current, setCurrent] = useState(0);
  const [caption, setCaption] = useState('');

  useEffect(() => {
    const video = videoRef.current!;
    const track = video.textTracks[0];
    if (!track) return;

    // Hidden tracks still dispatch cues without painting them over the recording.
    function dock() {
      if (track.mode !== 'hidden') track.mode = 'hidden';
    }
    function syncCue() {
      const cue = track.activeCues?.[0] as VTTCue | undefined;
      setCaption(cue?.text ?? '');
    }
    dock();
    syncCue();
    track.addEventListener('cuechange', syncCue);
    video.textTracks.addEventListener('change', dock);
    return () => {
      track.removeEventListener('cuechange', syncCue);
      video.textTracks.removeEventListener('change', dock);
    };
  }, []);

  function seek(sec: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = sec;
    video.play().catch(() => {});
  }

  return (
    <section id="pitch" className="lp-band lp-pitch" aria-labelledby="pitch-heading">
      <div className="lp-container">
        <h2 id="pitch-heading">Watch AegisJIT block an admin wildcard in thirty seconds.</h2>
        <p>Narrated walkthrough of an AI agent admin request, automatic 1-hour scoping, teammate approval, and signed audit proof.</p>
        <div className="lp-video-frame">
          <video ref={videoRef} controls playsInline preload="metadata" poster="/media/aegisjit-elevator-30s-poster.webp"
            width={1920} height={1080} data-testid="lp-pitch-video" className="lp-pitch-video" aria-labelledby="pitch-heading"
            onTimeUpdate={({ currentTarget }) => setCurrent(chapters.findLastIndex(({ start }) => currentTarget.currentTime >= start))}>
            <source src="/media/aegisjit-elevator-30s.mp4" type="video/mp4" />
            <source src="/media/aegisjit-elevator-30s.webm" type="video/webm" />
            <track kind="captions" src="/media/aegisjit-elevator-30s.vtt" srcLang="en" label="English captions" />
          </video>
          <div className="lp-pitch-caption" aria-live="polite" aria-atomic="true">
            <span>{caption || chapters[current].cue}</span>
          </div>
        </div>
        <div className="lp-pitch-chapters" role="group" aria-label="Play from chapter">
          {chapters.map(({ start, time, label }, index) => (
            <button type="button" key={start} aria-current={index === current ? 'true' : undefined} onClick={() => seek(start)}>
              <code>{time}</code>{label}
            </button>
          ))}
        </div>
        <details className="lp-pitch-transcript">
          <summary className="lp-disclosure-btn">Read full 30-second transcript</summary>
          <p>{chapters.map(({ cue }) => cue).join(' ')}</p>
        </details>
      </div>
    </section>
  );
}
