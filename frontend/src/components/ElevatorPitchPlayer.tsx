import { useEffect, useRef, useState } from 'react';

const chapters = [
  {
    start: 0, time: '0:00', label: 'What Aegis is',
    cue: 'Aegis replaces permanent admin accounts with temporary, time-boxed access that requires blast-radius review and expires automatically, one hour by default.',
  },
  {
    start: 9.95, time: '0:10', label: 'Problem & IAM skills',
    cue: 'Many breaches start with broad admin keys. Built with AWS IAM, Cedar, and Okta policy gating, live blast-radius analysis, and approval-chain engineering.',
  },
  {
    start: 17.02, time: '0:17', label: 'Live policy gate',
    cue: 'Watch it block a wildcard bot and cut seven exposed zones to three.',
  },
  {
    start: 24.75, time: '0:25', label: 'Signed audit proof',
    cue: 'And seal signed audit proof. Try Aegis live now. No login.',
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
        <h2 id="pitch-heading">Watch Aegis block an admin wildcard in thirty seconds.</h2>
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
