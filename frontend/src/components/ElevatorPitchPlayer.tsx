import { useRef, useState } from 'react';

const chapters = [
  { start: 0, time: '0:00', label: 'What Aegis is' },
  { start: 5.1, time: '0:05', label: 'The access problem' },
  { start: 13.0, time: '0:13', label: 'How Aegis solves it' },
  { start: 24.3, time: '0:24', label: 'Signed audit proof' },
];

export function ElevatorPitchPlayer() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [current, setCurrent] = useState(0);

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
            <source src="/media/aegisjit-elevator-30s.webm" type="video/webm" />
            <source src="/media/aegisjit-elevator-30s.mp4" type="video/mp4" />
            <track kind="captions" src="/media/aegisjit-elevator-30s.vtt" srcLang="en" label="English captions" default />
          </video>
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
          <p>This is Aegis, a security gatekeeper for employees and AI agents. Many breaches start with broad admin keys. An AI bot requests full access, or old permissions stay open for weeks. Aegis blocks risky requests automatically, narrows access to one task, requires teammate approval, and expires automatically, one hour by default. Every decision seals a signed audit record. Try Aegis live now. No login.</p>
        </details>
      </div>
    </section>
  );
}
