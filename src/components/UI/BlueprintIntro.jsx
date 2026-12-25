import { useEffect, useState } from 'react';

const TARGETS = [
  { selector: 'nav[aria-label="Primary navigation"]', label: 'nav' },
  { selector: '#hero', label: 'aside.profile' },
  { selector: '#banner', label: 'section.banner' },
  { selector: '#about', label: 'section.about' },
  { selector: '#projects', label: 'section.projects' },
  { selector: '#skills', label: 'section.stack' },
  { selector: '#github', label: 'section.github' },
  { selector: '#socials', label: 'section.contact' },
];

const BUILD_STAGGER_MS = 180;
const BOX_IN_MS = 240;
const BOX_HOLD_MS = 180;
const REVEAL_MS = 320;
const FINAL_FADE_MS = 320;

function shouldSkipIntro() {
  if (typeof window === 'undefined') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function measureVisibleBoxes() {
  const boxes = [];

  for (const { selector, label } of TARGETS) {
    const nodes = document.querySelectorAll(selector);
    for (const el of nodes) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      if (rect.bottom < -40 || rect.top > window.innerHeight + 40) continue;

      const style = window.getComputedStyle(el);
      const radius = parseFloat(style.borderTopLeftRadius) || 16;

      boxes.push({
        id: `${label}-${boxes.length}`,
        label,
        top: Math.round(rect.top),
        left: Math.round(rect.left),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        radius: Math.min(radius, rect.width / 2, rect.height / 2),
      });
      break;
    }
  }

  return boxes;
}

export default function BlueprintIntro() {
  const [boxes, setBoxes] = useState([]);
  const [revealedCount, setRevealedCount] = useState(0);
  const [phase, setPhase] = useState(() => (shouldSkipIntro() ? 'done' : 'measuring'));

  useEffect(() => {
    if (shouldSkipIntro()) return;

    let rafId = null;
    const timers = [];
    let cancelled = false;

    const addTimer = (fn, ms) => {
      const id = setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
      return id;
    };

    const clearAllTimers = () => {
      while (timers.length) clearTimeout(timers.pop());
    };

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    const unlockScroll = () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };

    const dismissNow = () => {
      if (cancelled) return;
      clearAllTimers();
      unlockScroll();
      setPhase('exit');
      addTimer(() => setPhase('done'), FINAL_FADE_MS);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') dismissNow();
    };

    rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      const measured = measureVisibleBoxes();
      if (measured.length === 0) {
        unlockScroll();
        setPhase('done');
        return;
      }

      setBoxes(measured);
      setPhase('build');

      // Pipeline each container: as soon as its own wireframe finishes, reveal its design
      // without waiting for the remaining containers to finish building.
      measured.forEach((_, idx) => {
        const revealAt = idx * BUILD_STAGGER_MS + BOX_IN_MS + BOX_HOLD_MS;
        addTimer(() => {
          setRevealedCount(idx + 1);
        }, revealAt);
      });

      const lastIndex = measured.length - 1;
      const allRevealedAt = lastIndex * BUILD_STAGGER_MS + BOX_IN_MS + BOX_HOLD_MS + REVEAL_MS;

      addTimer(() => {
        unlockScroll();
        setPhase('exit');
      }, allRevealedAt);
      addTimer(() => setPhase('done'), allRevealedAt + FINAL_FADE_MS);
    });

    window.addEventListener('resize', dismissNow, { passive: true, once: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      clearAllTimers();
      unlockScroll();
      window.removeEventListener('resize', dismissNow);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  if (phase === 'done') {
    return null;
  }

  const isExiting = phase === 'exit';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[60] pointer-events-none overflow-hidden transition-opacity ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        opacity: isExiting ? 0 : 1,
        transitionDuration: `${FINAL_FADE_MS}ms`,
      }}
    >
      {/* Solid blank backdrop + faint diagonal hatch with 1-by-1 SVG mask cutouts */}
      <svg className="fixed inset-0 w-full h-full block" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id="blueprint-hatch"
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="10"
              stroke="var(--color-ink)"
              strokeOpacity="0.045"
              strokeWidth="1"
            />
          </pattern>

          <mask id="blueprint-cutout-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {boxes.map((box, index) => {
              const isRevealed = index < revealedCount;
              return (
                <rect
                  key={box.id}
                  x={box.left}
                  y={box.top}
                  width={box.width}
                  height={box.height}
                  rx={box.radius}
                  ry={box.radius}
                  fill="black"
                  style={{
                    opacity: isRevealed ? 1 : 0,
                    transition: `opacity ${REVEAL_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                  }}
                />
              );
            })}
          </mask>
        </defs>

        <g mask="url(#blueprint-cutout-mask)">
          <rect x="0" y="0" width="100%" height="100%" fill="var(--color-bg)" />
          <rect x="0" y="0" width="100%" height="100%" fill="url(#blueprint-hatch)" />
        </g>
      </svg>

      {/* Dashed wireframe frames + corner ticks + monospace W×H badges */}
      {boxes.map((box, index) => {
        const isRevealed = index < revealedCount;
        return (
          <div
            key={box.id}
            className="fixed rounded-2xl transition-opacity ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              top: box.top,
              left: box.left,
              width: box.width,
              height: box.height,
              borderRadius: box.radius,
              opacity: isRevealed ? 0 : 1,
              transitionDuration: `${REVEAL_MS}ms`,
            }}
          >
            <div
              className="absolute inset-0 border border-dashed"
              style={{
                borderRadius: box.radius,
                borderColor: 'color-mix(in srgb, var(--color-ink) 42%, transparent)',
                backgroundColor: 'color-mix(in srgb, var(--color-ink) 3%, transparent)',
                animation: `blueprint-in ${BOX_IN_MS}ms cubic-bezier(0.22, 1, 0.36, 1) both`,
                animationDelay: `${index * BUILD_STAGGER_MS}ms`,
              }}
            >
              {/* Corner registration ticks */}
              <span
                className="absolute -top-px -left-px w-2 h-2 border-t border-l"
                style={{ borderColor: 'var(--color-ink)' }}
              />
              <span
                className="absolute -top-px -right-px w-2 h-2 border-t border-r"
                style={{ borderColor: 'var(--color-ink)' }}
              />
              <span
                className="absolute -bottom-px -left-px w-2 h-2 border-b border-l"
                style={{ borderColor: 'var(--color-ink)' }}
              />
              <span
                className="absolute -bottom-px -right-px w-2 h-2 border-b border-r"
                style={{ borderColor: 'var(--color-ink)' }}
              />

              {/* Monospace inspector badge */}
              <span
                className="absolute top-0 left-3 -translate-y-1/2 px-1.5 py-0.5 rounded font-mono text-[10px] leading-none whitespace-nowrap border"
                style={{
                  backgroundColor: 'var(--color-bg)',
                  color: 'var(--color-ink)',
                  borderColor: 'color-mix(in srgb, var(--color-ink) 30%, transparent)',
                }}
              >
                {box.label} · {box.width}×{box.height}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
