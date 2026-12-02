"use client";

import { useEffect, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import styles from "./LiquidLevel.module.css";

interface Bubble {
  id: number;
  left: number;
  top: number;
  size: number;
  duration: number;
  delay: number;
}

interface LiquidLevelProps {
  value?: number;
  max?: number;
  width?: number;
  height?: number;
  darkMode?: boolean;
  interactive?: boolean;
  onValueChange?: (value: number) => void;
  ariaLabel?: string;
  tickValues?: number[];
}

export default function LiquidLevel({
  value = 0,
  max = 120,
  width = 86,
  height = 270,
  darkMode = false,
  interactive = false,
  onValueChange,
  ariaLabel = "Legyártott mennyiség",
  tickValues,
}: LiquidLevelProps) {
  const [bubbles, setBubbles] = useState<Bubble[]>([]);

  useEffect(() => {
    setBubbles(Array.from({ length: 15 }, (_, id) => ({
      id,
      left: 10 + Math.random() * 80,
      top: 15 + Math.random() * 80,
      size: 3 + Math.random() * 5,
      duration: 3 + Math.random() * 3,
      delay: Math.random() * 4,
    })));
  }, []);

  const safeMax = Math.max(0, max);
  const safeValue = Math.max(0, Math.min(safeMax, Math.round(value)));
  const fill = safeMax <= 0 ? 0 : (safeValue / safeMax) * 100;
  const defaultTicks = safeMax === 120
    ? [120, 90, 60, 30, 0]
    : [safeMax, Math.round(safeMax * 2 / 3), Math.round(safeMax / 3), 0];
  const marks = tickValues ?? defaultTicks;

  const setFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive || !onValueChange || safeMax <= 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.height <= 0) return;
    const ratio = Math.max(0, Math.min(1, (bounds.bottom - event.clientY) / bounds.height));
    onValueChange(Math.round(ratio * safeMax));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setFromPointer(event);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setFromPointer(event);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!interactive || !onValueChange) return;
    let next = safeValue;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowRight":
        next += 1;
        break;
      case "ArrowDown":
      case "ArrowLeft":
        next -= 1;
        break;
      case "PageUp":
        next += 5;
        break;
      case "PageDown":
        next -= 5;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = safeMax;
        break;
      default:
        return;
    }
    event.preventDefault();
    onValueChange(Math.max(0, Math.min(safeMax, next)));
  };

  return (
    <div
      className={`${styles.wrapper} ${interactive ? styles.interactiveWrapper : ""}`}
      style={{ width, height }}
      role={interactive ? "slider" : "img"}
      aria-label={interactive ? ariaLabel : `${safeValue * 1000} / ${safeMax * 1000} legyártott mennyiség`}
      aria-valuemin={interactive ? 0 : undefined}
      aria-valuemax={interactive ? safeMax : undefined}
      aria-valuenow={interactive ? safeValue : undefined}
      aria-valuetext={interactive ? `${safeValue * 1000} / ${safeMax * 1000} legyártott mennyiség` : undefined}
      aria-orientation={interactive ? "vertical" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onKeyDown={handleKeyDown}
    >
      <div className={`${styles.glass} ${darkMode ? styles.lavaGlass : ""} ${interactive ? styles.interactiveGlass : ""}`}>
        <div className={styles.liquid} style={{ height: `${fill}%` }}>
          {bubbles.map((bubble) => (
            <span
              key={bubble.id}
              className={styles.bubble}
              style={{
                left: `${bubble.left}%`,
                top: `${bubble.top}%`,
                width: bubble.size,
                height: bubble.size,
                animationDuration: `${bubble.duration}s`,
                animationDelay: `${bubble.delay}s`,
              }}
            />
          ))}
        </div>
        <div className={styles.glassTicks} aria-hidden="true">
          {marks.map((mark, index) => <span key={`${mark}-${index}`}>{mark * 1000}</span>)}
        </div>
        {interactive && <span className={styles.dragHint} aria-hidden="true">↕</span>}
      </div>
    </div>
  );
}
