"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import styles from "./ShipMovement.module.css";

type Props = {
  pathD: string;
  shiftStart: string;
  shiftEnd: string;
  closedAt: string | null;
  darkMode: boolean;
};

type ShipPosition = { x: number; y: number; direction: number };

export default function ShipMovement({ pathD, shiftStart, shiftEnd, closedAt, darkMode }: Props) {
  const pathRef = useRef<SVGPathElement>(null);
  const [ship, setShip] = useState<ShipPosition>({ x: 0, y: 0, direction: 1 });

  useEffect(() => {
    const updateShip = () => {
      const path = pathRef.current;
      if (!path) return;

      const start = new Date(shiftStart).getTime();
      const end = new Date(shiftEnd).getTime();
      const effectiveNow = closedAt ? new Date(closedAt).getTime() : Date.now();
      const progress = Number.isFinite(start) && Number.isFinite(effectiveNow) && end > start
        ? Math.max(0, Math.min(1, (effectiveNow - start) / (end - start)))
        : 0;

      const length = path.getTotalLength();
      const point = path.getPointAtLength(progress * length);
      const nextPoint = path.getPointAtLength(Math.min(progress * length + 2, length));
      const direction = nextPoint.x >= point.x ? 1 : -1;

      setShip({ x: point.x, y: point.y, direction });
    };

    updateShip();
    const interval = window.setInterval(updateShip, 30_000);
    return () => window.clearInterval(interval);
  }, [pathD, shiftStart, shiftEnd, closedAt]);

  return (
    <>
      <svg className={styles.hiddenPath} viewBox="0 0 1000 1600" aria-hidden="true">
        <path ref={pathRef} d={pathD} />
      </svg>
      <div
        className={styles.ship}
        style={{ left: `${(ship.x / 1000) * 100}%`, top: `${(ship.y / 1600) * 100}%` }}
        aria-hidden="true"
      >
        <div
          className={styles.shipInner}
          style={{ transform: `translate(-50%, -50%) scaleX(${ship.direction})` }}
        >
          <Image
            src={darkMode ? "/sprites/lava-ship.png" : "/sprites/tropical-ship.png"}
            alt=""
            width={1024}
            height={1024}
            draggable={false}
          />
        </div>
      </div>
    </>
  );
}
