import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

function subscribeFinePointer(callback) {
  if (typeof window === 'undefined') return () => {};
  const mediaQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  mediaQuery.addEventListener('change', callback);
  return () => mediaQuery.removeEventListener('change', callback);
}

function getFinePointerSnapshot() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function getFinePointerServerSnapshot() {
  return false;
}

const CLICKABLE_SELECTOR =
  'a, button, [role="button"], [tabindex="0"], [data-interactive="true"]';
const TEXT_SELECTOR =
  'input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]';

const GLYPH_MAP = {
  pointer: '+',
  active: '×',
  text: '|',
};

export default function CustomCursor() {
  const cursorRef = useRef(null);
  const arrowRef = useRef(null);
  const glyphRef = useRef(null);
  const modeRef = useRef('default');
  const pressedRef = useRef(false);
  const isVisibleRef = useRef(false);
  const lastTargetRef = useRef(null);
  const [mounted] = useState(() => typeof document !== 'undefined');
  const hasFinePointer = useSyncExternalStore(
    subscribeFinePointer,
    getFinePointerSnapshot,
    getFinePointerServerSnapshot
  );

  useEffect(() => {
    if (!hasFinePointer) return;

    const applyVisual = () => {
      const mode = pressedRef.current ? 'active' : modeRef.current;
      const isArrow = mode === 'default';

      if (arrowRef.current) {
        arrowRef.current.style.opacity = isArrow ? '1' : '0';
        arrowRef.current.style.transform = isArrow ? 'scale(1)' : 'scale(0.6)';
      }

      if (glyphRef.current) {
        if (!isArrow) {
          glyphRef.current.textContent = GLYPH_MAP[mode];
        }
        glyphRef.current.style.opacity = isArrow ? '0' : '1';
        glyphRef.current.style.transform =
          mode === 'active'
            ? 'translate(-50%, -50%) scale(0.86) rotate(0deg)'
            : mode === 'pointer'
            ? 'translate(-50%, -50%) scale(1) rotate(0deg)'
            : mode === 'text'
            ? 'translate(-50%, -50%) scale(1)'
            : 'translate(-50%, -50%) scale(0.5)';
      }
    };

    const handlePointerMove = (e) => {
      const node = cursorRef.current;
      if (!node) return;
      node.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;

      if (!isVisibleRef.current) {
        isVisibleRef.current = true;
        node.style.opacity = '1';
      }

      const target = e.target;
      if (target && target !== lastTargetRef.current) {
        lastTargetRef.current = target;
        const nextMode = target.closest?.(TEXT_SELECTOR)
          ? 'text'
          : target.closest?.(CLICKABLE_SELECTOR)
          ? 'pointer'
          : 'default';

        if (modeRef.current !== nextMode) {
          modeRef.current = nextMode;
          applyVisual();
        }
      }
    };

    const handlePointerDown = () => {
      pressedRef.current = true;
      applyVisual();
    };

    const handlePointerUp = () => {
      pressedRef.current = false;
      applyVisual();
    };

    const handleMouseLeave = () => {
      if (cursorRef.current) {
        isVisibleRef.current = false;
        cursorRef.current.style.opacity = '0';
      }
    };

    const handleMouseEnter = () => {
      if (cursorRef.current) {
        isVisibleRef.current = true;
        cursorRef.current.style.opacity = '1';
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave, { passive: true });
    document.addEventListener('mouseenter', handleMouseEnter, { passive: true });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('mouseleave', handleMouseLeave);
      document.removeEventListener('mouseenter', handleMouseEnter);
    };
  }, [hasFinePointer]);

  if (!mounted || !hasFinePointer) return null;

  const cursorNode = (
    <div
      ref={cursorRef}
      aria-hidden="true"
      className="fixed top-0 left-0 pointer-events-none z-[9999999] block will-change-transform"
      style={{
        transform: 'translate3d(-100px, -100px, 0)',
        opacity: 0,
      }}
    >
      <div
        ref={arrowRef}
        className="absolute -top-[3px] -left-[3px]"
        style={{
          opacity: 1,
          transform: 'scale(1)',
          transformOrigin: '3px 3px',
          transition:
            'opacity 0.12s ease, transform 0.14s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 22 22"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M3 2L19 11L11.5 13.5L8 20L3 2Z"
            style={{
              fill: 'var(--color-ink)',
              stroke: 'var(--color-bg)',
            }}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      <span
        ref={glyphRef}
        className="absolute top-0 left-0 font-mono text-[20px] font-bold leading-none select-none"
        style={{
          opacity: 0,
          transform: 'translate(-50%, -50%) scale(0.5)',
          color: 'var(--color-ink)',
          WebkitTextStroke: '3px var(--color-bg)',
          paintOrder: 'stroke fill',
          transition:
            'opacity 0.12s ease, transform 0.14s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        +
      </span>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(cursorNode, document.body)
    : null;
}
