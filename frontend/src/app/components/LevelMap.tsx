"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, PointerEvent as ReactPointerEvent } from "react";
import styles from "./LevelMap.module.css";
import ShipMovement from "./ShipMovement";
import Stars from "./Stars";
import LiquidLevel from "./LiquidLevel";
import Notebook from "./Notebook";
import {
  closeShift,
  getActiveShift,
  getRecentShifts,
  saveHourlyProgress,
  startShift,
  type HourlyProgress,
  type Shift,
  type ShiftNote,
} from "@/lib/api";

type IslandPosition = { x: number; y: number };
type Feedback = { kind: "success" | "error"; message: string };
type StopKind = "planned" | "unplanned";
type ShiftWindow = { start: Date; end: Date };

const TOTAL_HOURS = 8;
const MAX_PER_HOUR = 15;
const MAX_SHIFT_TOTAL = TOTAL_HOURS * MAX_PER_HOUR;
const STOP_REASONS = [
  "Anyagellátás",
  "Átállás",
  "Tisztítás",
  "Karbantartás",
  "Minőségellenőrzés",
  "Berendezéshiba",
  "Személyzeti probléma",
  "Egyéb",
];
// The original A4 island route: keep its winding, full-page composition.
const POSITIONS: IslandPosition[] = [
  { x: 50, y: 11 },
  { x: 30, y: 20 },
  { x: 70, y: 30 },
  { x: 40, y: 42 },
  { x: 60, y: 55 },
  { x: 35, y: 68 },
  { x: 65, y: 82 },
  { x: 50, y: 95 },
];

function buildPath() {
  const points = POSITIONS.map(({ x, y }) => ({ x: x * 10, y: y * 16 }));
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    path += ` Q ${previous.x} ${previous.y}, ${(previous.x + current.x) / 2} ${(previous.y + current.y) / 2}`;
  }
  const last = points[points.length - 1];
  return `${path} T ${last.x} ${last.y}`;
}

const JOURNEY_PATH = buildPath();

function getShiftWindow(date: Date): ShiftWindow {
  const today = new Date(date);
  today.setHours(0, 0, 0, 0);
  const hour = date.getHours();
  let start: Date;
  if (hour >= 6 && hour < 14) {
    start = new Date(today); start.setHours(6);
  } else if (hour >= 14 && hour < 22) {
    start = new Date(today); start.setHours(14);
  } else if (hour >= 22) {
    start = new Date(today); start.setHours(22);
  } else {
    start = new Date(today); start.setDate(start.getDate() - 1); start.setHours(22);
  }
  return { start, end: new Date(start.getTime() + 8 * 60 * 60 * 1000) };
}

function localStamp(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatTime(value: string | Date) {
  return new Date(value).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" });
}

function formatDate(value: string | Date) {
  return new Date(value).toLocaleDateString("hu-HU", { day: "2-digit", month: "short", year: "numeric" });
}

function starsForScore(value: number) {
  return value <= 0 ? 0 : Math.min(3, Math.ceil(value / 5));
}

function totalStars(progress: HourlyProgress[]) {
  return progress.reduce((sum, entry) => sum + starsForScore(entry.value), 0);
}

function totalManufactured(progress: HourlyProgress[]) {
  return Math.min(MAX_SHIFT_TOTAL, progress.reduce((sum, entry) => sum + entry.value, 0));
}

function productionLabel(value: number) { return `${value * 1000}`; }

function totalStopMinutes(progress: HourlyProgress[], kind: StopKind) {
  return progress.reduce((sum, entry) => sum + (kind === "planned" ? entry.plannedStopMinutes ?? 0 : entry.unplannedStopMinutes ?? 0), 0);
}

function stopEntries(progress: HourlyProgress[]) {
  return progress.flatMap((entry) => {
    const rows: { hourIndex: number; kind: StopKind; reason: string; minutes: number }[] = [];
    if (entry.plannedStopReason && entry.plannedStopMinutes) {
      rows.push({ hourIndex: entry.hourIndex, kind: "planned", reason: entry.plannedStopReason, minutes: entry.plannedStopMinutes });
    }
    if (entry.unplannedStopReason && entry.unplannedStopMinutes) {
      rows.push({ hourIndex: entry.hourIndex, kind: "unplanned", reason: entry.unplannedStopReason, minutes: entry.unplannedStopMinutes });
    }
    return rows;
  });
}

function slotStart(shift: Shift, hourIndex: number) {
  return new Date(new Date(shift.shiftStart).getTime() + hourIndex * 60 * 60 * 1000);
}

function getNextStartTarget(shift: Shift | null, now: Date) {
  if (shift) return shift.shiftEnd;
  const current = getShiftWindow(now);
  return localStamp(current.start);
}

function Icon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h17M8 15v-4m4 4V7m4 8V4m4 11V9" /></svg>;
}

export default function LevelMap() {
  const [shift, setShift] = useState<Shift | null>(null);
  const [recentShifts, setRecentShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendAvailable, setBackendAvailable] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const mapViewportRef = useRef<HTMLDivElement>(null);
  const mapDragRef = useRef<{ pointerId: number; startY: number; startScrollTop: number } | null>(null);
  const [szalagvezeto, setSzalagvezeto] = useState("");
  const [muszeresz, setMuszeresz] = useState("");
  const [starting, setStarting] = useState(false);
  const [startModalOpen, setStartModalOpen] = useState(false);
  const [startTarget, setStartTarget] = useState<string | null>(null);
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [hourValue, setHourValue] = useState(0);
  const [hourNote, setHourNote] = useState("");
  const [plannedStopReason, setPlannedStopReason] = useState("");
  const [plannedStopMinutes, setPlannedStopMinutes] = useState<number | null>(null);
  const [unplannedStopReason, setUnplannedStopReason] = useState("");
  const [unplannedStopMinutes, setUnplannedStopMinutes] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [congratsOpen, setCongratsOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [dashboardShiftId, setDashboardShiftId] = useState<number | null>(null);

  const refreshShift = useCallback(async () => {
    try {
      const [current, recent] = await Promise.all([getActiveShift(), getRecentShifts(100)]);
      setShift(current);
      setRecentShifts(recent);
      setBackendAvailable(true);
      setBackendError(null);
    } catch (error) {
      setBackendAvailable(false);
      setBackendError(error instanceof Error ? error.message : "Az A4 háttérszolgáltatásához nem sikerült csatlakozni.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("a4-theme");
    if (savedTheme === "lava") setDarkMode(true);
    void refreshShift();
    const clock = window.setInterval(() => setNow(new Date()), 1_000);
    const poll = window.setInterval(() => void refreshShift(), 15_000);
    return () => { window.clearInterval(clock); window.clearInterval(poll); };
  }, [refreshShift]);

  useEffect(() => {
  const faviconPath = darkMode
    ? "/favicon-lava.png"
    : "/favicon-tropical.png";

  const links = document.querySelectorAll(
    'link[rel="icon"], link[rel="shortcut icon"]'
  );

  links.forEach((link) => link.remove());

  const link = document.createElement("link");
  link.rel = "icon";
  link.type = "image/x-icon";
  link.href = faviconPath + "?v=" + Date.now();

  document.head.appendChild(link);
}, [darkMode]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (saving || starting) return;
      setSelectedHour(null);
      setCongratsOpen(false);
      setDashboardOpen(false);
      setStartModalOpen(false);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [saving, starting]);

  const currentWindow = useMemo(() => getShiftWindow(now), [now]);
  const targetStart = startTarget ? new Date(startTarget) : currentWindow.start;
  const targetIsCurrentWindow = targetStart.getTime() === currentWindow.start.getTime();
  const canStartTarget = !shift && targetIsCurrentWindow && backendAvailable && !starting;

  const progress = shift?.progress ?? [];
  const completedHours = progress.length;
  // An island unlocks at the beginning of its hour and stays editable until
  // the shift ends. Previously unlocked islands remain available for corrections.
  const unlockedHours = shift?.isActive
    ? Math.max(0, Math.min(TOTAL_HOURS, Math.floor((now.getTime() - new Date(shift.shiftStart).getTime()) / (60 * 60 * 1000)) + 1))
    : shift?.unlockedHours ?? 0;
  const manufactured = totalManufactured(progress);
  const stars = totalStars(progress);
  const plannedMinutes = totalStopMinutes(progress, "planned");
  const unplannedMinutes = totalStopMinutes(progress, "unplanned");
  const allStops = stopEntries(progress);

  const shiftElapsed = useMemo(() => {
    if (!shift) return 0;
    const start = new Date(shift.shiftStart).getTime();
    const end = new Date(shift.shiftEnd).getTime();
    const effectiveNow = shift.closedAt ? new Date(shift.closedAt).getTime() : Math.min(now.getTime(), end);
    if (end <= start || !Number.isFinite(effectiveNow)) return 0;
    return Math.max(0, Math.min(1, (effectiveNow - start) / (end - start)));
  }, [shift, now]);

  const selectedProgress = selectedHour === null ? undefined : shift?.progress.find((entry) => entry.hourIndex === selectedHour);
  const dashboardShift = dashboardShiftId === null ? null : shift?.id === dashboardShiftId ? shift : recentShifts.find((item) => item.id === dashboardShiftId) ?? null;
  const upcomingStart = shift ? new Date(shift.shiftEnd) : currentWindow.start;

  const toggleTheme = () => {
    setDarkMode((current) => {
      const next = !current;
      window.localStorage.setItem("a4-theme", next ? "lava" : "tropical");
      return next;
    });
  };

  const openStartWindow = (target?: string) => {
    setStartTarget(target ?? getNextStartTarget(shift, now));
    setFeedback(null);
    setStartModalOpen(true);
  };

  const handleStartShift = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canStartTarget) return;
    if (szalagvezeto.trim().length < 2 || muszeresz.trim().length < 2) {
      setFeedback({ kind: "error", message: "A műszak indításához add meg mindkét munkatárs nevét." });
      return;
    }
    setStarting(true);
    setFeedback(null);
    try {
      const created = await startShift(szalagvezeto.trim(), muszeresz.trim());
      setShift(created);
      setRecentShifts((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      setStartModalOpen(false);
      setStartTarget(null);
      setFeedback({ kind: "success", message: "A műszak elkezdődött. Az aktuális órához tartozó sziget már elérhető." });
    } catch (error) {
      setFeedback({ kind: "error", message: error instanceof Error ? error.message : "A műszakot nem sikerült elindítani." });
      await refreshShift();
    } finally {
      setStarting(false);
    }
  };

  const openIsland = (hourIndex: number) => {
    if (!shift?.isActive || hourIndex >= unlockedHours) return;
    const saved = shift.progress.find((entry) => entry.hourIndex === hourIndex);
    setHourValue(saved?.value ?? 0);
    setHourNote(saved?.note ?? "");
    setPlannedStopReason(saved?.plannedStopReason ?? "");
    setPlannedStopMinutes(saved?.plannedStopMinutes ?? null);
    setUnplannedStopReason(saved?.unplannedStopReason ?? "");
    setUnplannedStopMinutes(saved?.unplannedStopMinutes ?? null);
    setSelectedHour(hourIndex);
    setFeedback(null);
  };

  const handleCloseShift = async () => {
    if (!shift || !shift.isActive) return;
    const confirmed = window.confirm("Biztosan lezárod a műszakot? A mentett adatok elérhetők maradnak, de a szigetek többé nem módosíthatók.");
    if (!confirmed) return;
    try {
      const closed = await closeShift(shift.id);
      setShift(closed);
      setRecentShifts((current) => [closed, ...current.filter((item) => item.id !== closed.id)]);
      setFeedback(null);
      setCongratsOpen(true);
    } catch (error) {
      setFeedback({ kind: "error", message: error instanceof Error ? error.message : "A műszakot nem sikerült lezárni." });
    }
  };

  const handleSaveProgress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!shift || selectedHour === null) return;
    if (plannedStopReason && (!plannedStopMinutes || plannedStopMinutes < 1 || plannedStopMinutes > 60)) {
      setFeedback({ kind: "error", message: "A tervezett leállás időtartama 1 és 60 perc közötti legyen." });
      return;
    }
    if (unplannedStopReason && (!unplannedStopMinutes || unplannedStopMinutes < 1 || unplannedStopMinutes > 60)) {
      setFeedback({ kind: "error", message: "A nem tervezett leállás időtartama 1 és 60 perc közötti legyen." });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveHourlyProgress(
        shift.id,
        selectedHour,
        hourValue,
        hourNote.trim(),
        plannedStopReason || null,
        plannedStopReason ? plannedStopMinutes : null,
        unplannedStopReason || null,
        unplannedStopReason ? unplannedStopMinutes : null,
      );
      const remaining = shift.progress.filter((entry) => entry.hourIndex !== selectedHour);
      const fallbackShift = { ...shift, progress: [...remaining, saved].sort((a, b) => a.hourIndex - b.hourIndex) };
      setShift(fallbackShift);
      setRecentShifts((current) => [fallbackShift, ...current.filter((item) => item.id !== fallbackShift.id)]);
      // Refresh the shift so the hourly note (now a normal ShiftNote) is also
      // present in the in-memory notebook/dashboard lists immediately.
      try {
        const refreshed = await getRecentShifts(1000);
        const latest = refreshed.find((item) => item.id === shift.id);
        if (latest) {
          setShift(latest);
          setRecentShifts(refreshed);
        }
      } catch {
        // The progress save already succeeded; the notebook fetches fresh data when opened.
      }
      setSelectedHour(null);
      setCongratsOpen(true);
    } catch (error) {
      setFeedback({ kind: "error", message: error instanceof Error ? error.message : "A termelési adatokat nem sikerült menteni." });
    } finally {
      setSaving(false);
    }
  };

  const handleMapPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    const viewport = mapViewportRef.current;
    if (!viewport) return;
    mapDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
  };

  const handleMapPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = mapDragRef.current;
    const viewport = mapViewportRef.current;
    if (!drag || !viewport || drag.pointerId !== event.pointerId) return;
    viewport.scrollTop = drag.startScrollTop - (event.clientY - drag.startY);
  };

  const handleMapPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (mapDragRef.current?.pointerId === event.pointerId) mapDragRef.current = null;
  };

  const handleCongratsOk = () => {
    setCongratsOpen(false);
    // Prepare the next scheduled shift. It can be started at any time during
    // its scheduled eight-hour window, including after a delayed arrival.
    const target = shift ? shift.shiftEnd : getNextStartTarget(null, now);
    if (shift && new Date(target).getTime() <= now.getTime()) {
      setStartTarget(localStamp(getShiftWindow(now).start));
    } else {
      setStartTarget(target);
    }
    setStartModalOpen(true);
  };

  return (
    <div className={`${styles.app} ${darkMode ? styles.lava : ""}`}>
      {/* A map-first layout: the original island route is the page, not a card. */}
      <div className={styles.atmosphere} aria-hidden="true" />
      <div className={styles.waterLayer} aria-hidden="true" />

      <div
        ref={mapViewportRef}
        className={styles.mapViewport}
        aria-label="A műszak szigettérképe"
        onPointerDown={handleMapPointerDown}
        onPointerMove={handleMapPointerMove}
        onPointerUp={handleMapPointerEnd}
        onPointerCancel={handleMapPointerEnd}
        onLostPointerCapture={handleMapPointerEnd}
      >
        <div className={styles.mapCanvas}>
          <svg className={styles.pathSvg} viewBox="0 0 1000 1600" preserveAspectRatio="none" aria-hidden="true">
            <path d={JOURNEY_PATH} className={styles.pathShadow} />
            <path d={JOURNEY_PATH} className={styles.pathLine} />
          </svg>
          <ShipMovement
            pathD={JOURNEY_PATH}
            shiftStart={shift?.shiftStart ?? localStamp(currentWindow.start)}
            shiftEnd={shift?.shiftEnd ?? localStamp(currentWindow.end)}
            closedAt={shift?.closedAt ?? null}
            darkMode={darkMode}
          />

          {POSITIONS.map((position, index) => {
            const saved = shift?.progress.find((entry) => entry.hourIndex === index);
            const islandStart = shift
              ? slotStart(shift, index)
              : new Date(currentWindow.start.getTime() + index * 60 * 60 * 1000);
            const slotEnd = new Date(islandStart.getTime() + 60 * 60 * 1000);
            const available = Boolean(
              shift?.isActive && index < unlockedHours && now < new Date(shift.shiftEnd),
            );
            const islandSource = `/islands/${darkMode ? "lava" : "tropical"}/Island${index + 1}.png`;
            const islandState = saved
              ? styles.islandSaved
              : available
                ? styles.islandReady
                : styles.islandLocked;
            const meta = saved
              ? `Rögzítve · ${productionLabel(saved.value)} · módosítható`
              : available
                ? "Rögzíthető a műszak végéig"
                : shift && now < islandStart
                  ? `Nyitás: ${formatTime(islandStart)}`
                  : "Műszakindítás után nyílik meg";

            return (
              <button
                key={index}
                type="button"
                className={`${styles.island} ${islandState}`}
                style={{
                  left: `${position.x}%`,
                  top: `${position.y}%`,
                  animationDelay: `${index * 0.3}s`,
                }}
                onClick={() => openIsland(index)}
                disabled={!available}
                aria-label={`${index + 1}. sziget, ${formatTime(islandStart)}–${formatTime(slotEnd)}${saved ? `, ${productionLabel(saved.value)} rögzítve, módosítható` : available ? ", rögzíthető a műszak végéig" : ", még nem elérhető"}`}
              >
                <span className={styles.islandArt}>
                  <Image
                    src={islandSource}
                    alt=""
                    width={350}
                    height={350}
                    sizes="(max-width: 640px) 140px, (max-width: 1200px) 190px, 250px"
                  />
                  {saved ? <span className={styles.savedCheck}>✓</span> : !available ? <span className={styles.lockMark}>🔒</span> : null}
                </span>
                <span className={styles.islandMeta}>
                  <strong>{index + 1}. SZIGET</strong>
                  <small>{formatTime(islandStart)}–{formatTime(slotEnd)}</small>
                  <small>{meta}</small>
                </span>
                {saved && <Stars value={starsForScore(saved.value)} darkMode={darkMode} />}
              </button>
            );
          })}
        </div>
      </div>

      <header className={styles.topbar}>
        <div className={styles.brand}>
          <Image src="/logo.png" alt="Sanofi" width={124} height={32} priority />
          <span className={styles.brandDivider} />
          <span className={styles.productName}>A4 <small>MŰSZAKJÁRAT</small></span>
        </div>
        <div className={styles.topbarActions}>
          <div className={`${styles.connectionPill} ${backendAvailable ? "" : styles.disconnected}`}>
            <span className={styles.connectionDot} />
            {loading ? "Kapcsolódás…" : backendAvailable ? "A rendszer működik" : "A háttérszolgáltatás nem elérhető"}
          </div>
          <button
            className={styles.dashboardButton}
            type="button"
            onClick={() => { setDashboardShiftId(shift?.id ?? recentShifts[0]?.id ?? null); setDashboardOpen(true); }}
            aria-label="Irányítópult megnyitása"
            title="Irányítópult"
          >
            <Icon /><span>Irányítópult</span>
          </button>
          <button className={styles.themeButton} onClick={toggleTheme} type="button" aria-label="Témaváltás">
            <span aria-hidden="true">{darkMode ? "☀" : "☾"}</span>
            <span>{darkMode ? "Trópusi" : "Láva"}</span>
          </button>
        </div>
      </header>

      <aside className={styles.shiftHud}>
        {shift ? (
          <div className={styles.shiftCard}>
            <div className={styles.shiftCardTop}>
              <div>
                <span className={styles.cardLabel}>AKTUÁLIS MŰSZAK</span>
                <strong>{formatTime(shift.shiftStart)} <span>–</span> {formatTime(shift.shiftEnd)}</strong>
              </div>
              <span className={`${styles.liveBadge} ${!shift.isActive ? styles.completedBadge : ""}`}>
                <span />{shift.isActive ? "FOLYAMATBAN" : "LEZÁRVA"}
              </span>
            </div>
            <div className={styles.crewLine}>
              <span className={styles.crewAvatar}>SZ</span><span><small>Szalagvezető</small>{shift.szalagvezeto}</span>
              <span className={styles.crewAvatar}>M</span><span><small>Műszerész</small>{shift.muszeresz}</span>
            </div>
            <div className={styles.shiftProgressRow}>
              <div className={styles.progressTrack}><span style={{ width: `${shiftElapsed * 100}%` }} /></div>
              <strong>{Math.round(shiftElapsed * 100)}%</strong>
            </div>
            <div className={styles.shiftFoot}>
              <span>{completedHours}/{TOTAL_HOURS} sziget rögzítve</span>
              <span>{shift.isActive ? `${unlockedHours}/8 megnyílt` : "Műszak lezárva"}</span>
            </div>
            {shift.isActive && <button className={styles.finishShiftButton} type="button" onClick={() => void handleCloseShift()}>Műszak idő előtti lezárása</button>}
          </div>
        ) : (
          <div className={styles.nextShiftCard}>
            <span className={styles.cardLabel}>MŰSZAKINDÍTÁS</span>
            <h2>Készen álltok az indulásra?</h2>
            <p>{loading ? "A műszakadatok betöltése…" : `A ${formatTime(currentWindow.start)}-kor kezdődő műszak bármikor elindítható a műszak végéig.`}</p>
            <button className={styles.primaryButton} type="button" disabled={loading || !backendAvailable} onClick={() => openStartWindow(localStamp(currentWindow.start))}>
              Műszak indítása <span aria-hidden="true">↗</span>
            </button>
          </div>
        )}
      </aside>

      <aside className={styles.fluidPanel} aria-label="Műszak összesített termelése">
        <span className={styles.fluidEyebrow}>MŰSZAK ÖSSZESEN</span>
        <h3>Összegyűjtött termelés</h3>
        <LiquidLevel value={manufactured} max={MAX_SHIFT_TOTAL} darkMode={darkMode} width={90} height={255} />
        <div className={styles.fluidTotal}><strong>{productionLabel(manufactured)}</strong><span> / 120000</span></div>
        <div className={styles.fluidSub}>legyártott mennyiség</div>
        <div className={styles.fluidDivider} />
        <div className={styles.fluidStat}><span>Összegyűjtött csillag</span><strong>★ {stars}<small> / 24</small></strong></div>
        <div className={styles.fluidStat}><span>Tervezett leállás</span><strong>{plannedMinutes}<small> perc</small></strong></div>
        <div className={styles.fluidStat}><span>Nem tervezett leállás</span><strong>{unplannedMinutes}<small> perc</small></strong></div>
      </aside>

      <div className={styles.notebookDock}>
        <Notebook
          shift={shift}
          darkMode={darkMode}
          onNoteSaved={(note: ShiftNote) => {
            setShift((current) => current && current.id === note.shiftId
              ? { ...current, notes: [note, ...(current.notes ?? []).filter((item) => item.id !== note.id)] }
              : current);
            setRecentShifts((current) => current.map((item) => item.id === note.shiftId
              ? { ...item, notes: [note, ...(item.notes ?? []).filter((entry) => entry.id !== note.id)] }
              : item));
          }}
        />
      </div>

      <div className={styles.mapFooter}>
        <div className={styles.mapFooterInfo}>
          <span className={styles.mapFooterIcon}>✦</span>
          <span>
            <strong>{shift ? `${completedHours} / ${TOTAL_HOURS} sziget rögzítve` : "A szigetek indulásra várnak"}</strong>
            <small>{shift?.closedAt
              ? "A műszak lezárult. A korábbi adatok az irányítópulton érhetők el."
              : shift
                ? "A szigetek a hozzájuk tartozó óra kezdetétől elérhetők, és a műszak végéig bármikor módosíthatók."
                : "A műszak a hozzá tartozó 8 órás időszakban bármikor elindítható."}</small>
          </span>
        </div>
        <div className={styles.mapFooterHint}>{shift ? `${unlockedHours} / 8 sziget nyílt meg` : "Húzd a térképet · 06:00 · 14:00 · 22:00"}</div>
      </div>

      {backendError && <div className={styles.backendWarning} role="alert"><strong>Nem érhető el az A4 háttérszolgáltatása.</strong><span>{backendError}</span><button type="button" onClick={() => void refreshShift()}>Újrapróbálás</button></div>}
      {feedback && selectedHour === null && !congratsOpen && <div className={`${styles.toast} ${feedback.kind === "error" ? styles.toastError : styles.toastSuccess}`} role="status">{feedback.message}<button type="button" onClick={() => setFeedback(null)} aria-label="Értesítés bezárása">×</button></div>}

      {selectedHour !== null && shift && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setSelectedHour(null); }}>
        <section className={`${styles.progressModal} ${darkMode ? styles.modalLava : ""}`} role="dialog" aria-modal="true" aria-labelledby="modalTitle">
          <button className={styles.modalClose} type="button" onClick={() => setSelectedHour(null)} disabled={saving} aria-label="Bezárás">×</button>
          <div className={styles.modalIllustration}>
            <div className={styles.modalIslandGlow} />
            <Image src={`/islands/${darkMode ? "lava" : "tropical"}/Island${selectedHour + 1}.png`} alt="" width={240} height={240} priority />
            <span>{selectedHour + 1}. SZIGET</span>
            <small>{formatTime(slotStart(shift, selectedHour))}–{formatTime(new Date(slotStart(shift, selectedHour).getTime() + 60 * 60 * 1000))}</small>
          </div>
          <form className={styles.modalForm} onSubmit={handleSaveProgress}>
            <div className={styles.modalEyebrow}>ÓRÁNKÉNTI TERMELÉSI NAPLÓ · {selectedProgress ? "MÓDOSÍTÁS" : "ÚJ RÖGZÍTÉS"}</div>
            <h2 id="modalTitle">Mennyit termeltetek ebben az órában?</h2>
            <p className={styles.modalDescription}>Add meg a legyártott mennyiséget, és rögzítsd az adott órában történt tervezett vagy nem tervezett leállásokat.</p>

            <div className={styles.scoreCard}>
              <div className={styles.scoreGlass}>
                <LiquidLevel
                  value={hourValue}
                  max={MAX_PER_HOUR}
                  width={72}
                  height={158}
                  darkMode={darkMode}
                  interactive
                  onValueChange={setHourValue}
                  ariaLabel="Óránként legyártott mennyiség beállítása"
                  tickValues={[15, 10, 5, 0]}
                />
              </div>
              <div className={styles.scoreControls}>
                <div className={styles.scoreHeading}><label id="hour-score-label">Legyártott mennyiség</label><output aria-labelledby="hour-score-label"><strong>{productionLabel(hourValue)}</strong><span> / 15000</span></output></div>
                <p className={styles.glassControlHint}>Húzd a folyadékszintet a kívánt mennyiséghez.</p>
                <div className={styles.scoreStars}><Stars value={starsForScore(hourValue)} darkMode={darkMode} inline /><span>{starsForScore(hourValue)} / 3 csillag</span></div>
              </div>
            </div>

            <div className={styles.stopGrid}>
              <div className={styles.stopField}>
                <label className={styles.fieldLabel} htmlFor="planned-stop">Tervezett leállás</label>
                <select id="planned-stop" className={styles.stopSelect} value={plannedStopReason} onChange={(event) => { setPlannedStopReason(event.target.value); if (!event.target.value) setPlannedStopMinutes(null); }}>
                  <option value="">Nincs tervezett leállás</option>{STOP_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
                </select>
                {plannedStopReason && <label className={styles.durationLabel} htmlFor="planned-minutes">Időtartam <span>PERC · 1–60</span><input id="planned-minutes" className={styles.durationInput} type="number" min="1" max="60" step="1" required value={plannedStopMinutes ?? ""} onChange={(event) => setPlannedStopMinutes(event.target.value === "" ? null : Number(event.target.value))} /></label>}
              </div>
              <div className={styles.stopField}>
                <label className={styles.fieldLabel} htmlFor="unplanned-stop">Nem tervezett leállás</label>
                <select id="unplanned-stop" className={styles.stopSelect} value={unplannedStopReason} onChange={(event) => { setUnplannedStopReason(event.target.value); if (!event.target.value) setUnplannedStopMinutes(null); }}>
                  <option value="">Nincs nem tervezett leállás</option>{STOP_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
                </select>
                {unplannedStopReason && <label className={styles.durationLabel} htmlFor="unplanned-minutes">Időtartam <span>PERC · 1–60</span><input id="unplanned-minutes" className={styles.durationInput} type="number" min="1" max="60" step="1" required value={unplannedStopMinutes ?? ""} onChange={(event) => setUnplannedStopMinutes(event.target.value === "" ? null : Number(event.target.value))} /></label>}
              </div>
            </div>

            <label className={styles.fieldLabel} htmlFor="hour-note">Megjegyzés <span>OPCIONÁLIS</span></label>
            <textarea id="hour-note" className={styles.noteInput} value={hourNote} onChange={(event) => setHourNote(event.target.value)} placeholder="Van bármi, amit érdemes feljegyezni erről az óráról?" maxLength={2000} rows={2} />
            {feedback?.kind === "error" && <p className={styles.modalError} role="alert">{feedback.message}</p>}
            <button className={styles.primaryButton} type="submit" disabled={saving}>{saving ? "Mentés…" : selectedProgress ? "Óra adatainak frissítése" : "Óra mentése"}<span aria-hidden="true">↗</span></button>
            <small className={styles.saveHint}>A termelési adat és mindkét leállás bekerül a műszaknaplóba.</small>
          </form>
        </section>
      </div>}

      {congratsOpen && <div className={styles.modalBackdrop}>
        <section className={`${styles.congratsModal} ${darkMode ? styles.modalLava : ""}`} role="dialog" aria-modal="true" aria-labelledby="congratsTitle">
          <div className={styles.congratsSparkle}>✦</div>
          <div className={styles.modalEyebrow}>A SZIGET SIKERESEN RÖGZÍTVE</div>
          <h2 id="congratsTitle">Szép munka!<br /><em>Újabb mérföldkő.</em></h2>
          <p className={styles.congratsSubtitle}>Frissültek a műszak összesített adatai.</p>
          <div className={styles.congratsStats}>
            <div><strong>★ {stars}</strong><span>Összegyűjtött csillag / 24</span></div>
            <div><strong>{productionLabel(manufactured)}<small> / 120000</small></strong><span>Legyártott mennyiség</span></div>
            <div><strong>{completedHours} / 8</strong><span>Rögzített sziget</span></div>
          </div>
          <div className={styles.congratsStops}>
            <div className={styles.congratsStopHeading}><strong>Műszak alatti leállások</strong><span>Rögzített okok és időtartamok</span></div>
            <div className={styles.stopTotals}><span>Tervezett <strong>{plannedMinutes} perc</strong></span><span>Nem tervezett <strong>{unplannedMinutes} perc</strong></span></div>
            {allStops.length === 0 ? <p className={styles.noStops}>Nem történt rögzített leállás.</p> : <div className={styles.stopTable}>{allStops.map((stop, index) => <div key={`${stop.kind}-${stop.hourIndex}-${index}`}><span>{stop.hourIndex + 1}. óra</span><span className={stop.kind === "planned" ? styles.plannedTag : styles.unplannedTag}>{stop.kind === "planned" ? "Tervezett" : "Nem tervezett"}</span><strong>{stop.reason}</strong><b>{stop.minutes} perc</b></div>)}</div>}
          </div>
          <button className={styles.primaryButton} type="button" onClick={handleCongratsOk}>Rendben <span aria-hidden="true">↗</span></button>
        </section>
      </div>}

      {startModalOpen && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !starting) setStartModalOpen(false); }}>
        <section className={`${styles.startModal} ${darkMode ? styles.modalLava : ""}`} role="dialog" aria-modal="true" aria-labelledby="startModalTitle">
          <button className={styles.modalClose} type="button" onClick={() => setStartModalOpen(false)} disabled={starting} aria-label="Bezárás">×</button>
          <div className={styles.startCompass}>✦</div>
          <div className={styles.modalEyebrow}>{shift ? "KÖVETKEZŐ MŰSZAK ELŐKÉSZÍTÉSE" : "ÜTEMEZETT MŰSZAKINDÍTÁS"}</div>
          <h2 id="startModalTitle">{canStartTarget ? "Indulásra készen?" : "A következő műszak előkészítése"}</h2>
          <p className={styles.modalDescription}>{canStartTarget ? `A ${formatTime(targetStart)}-kor kezdődő műszak bármikor elindítható a műszak végéig. Add meg a csapat tagjait az induláshoz.` : `A következő műszak kezdete: ${formatDate(targetStart)}, ${formatTime(targetStart)}.`}</p>
          <form className={styles.startForm} onSubmit={handleStartShift}>
            <label className={styles.fieldLabel}>Szalagvezető<input value={szalagvezeto} onChange={(event) => setSzalagvezeto(event.target.value)} placeholder="Név megadása" maxLength={120} required /></label>
            <label className={styles.fieldLabel}>Műszerész<input value={muszeresz} onChange={(event) => setMuszeresz(event.target.value)} placeholder="Név megadása" maxLength={120} required /></label>
            {feedback?.kind === "error" && <p className={styles.modalError}>{feedback.message}</p>}
            <button className={styles.primaryButton} type="submit" disabled={!canStartTarget || starting || loading}>{starting ? "Indítás…" : canStartTarget ? "Műszak indítása" : `Indítható: ${formatTime(targetStart)}-tól`}<span aria-hidden="true">↗</span></button>
          </form>

        </section>
      </div>}

      {dashboardOpen && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setDashboardOpen(false); }}>
        <section className={`${styles.dashboardModal} ${darkMode ? styles.modalLava : ""}`} role="dialog" aria-modal="true" aria-labelledby="dashboardTitle">
          <header className={styles.dashboardHeader}>
            <div><div className={styles.modalEyebrow}>A4 · MŰSZAKÁTTEKINTÉS</div><h2 id="dashboardTitle">Irányítópult</h2><p>Az aktuális teljesítmény és a korábbi műszakok adatainak áttekintése.</p></div>
            <button className={styles.modalClose} type="button" onClick={() => setDashboardOpen(false)} aria-label="Irányítópult bezárása">×</button>
          </header>
          <div className={styles.dashboardStats}>
            <div><span>Rögzített műszakok</span><strong>{recentShifts.length}</strong></div>
            <div><span>Legyártott mennyiség · összesen</span><strong>{productionLabel(recentShifts.reduce((sum, item) => sum + totalManufactured(item.progress), 0))}</strong></div>
            <div><span>{dashboardShift ? "A kiválasztott műszak csillagai" : "Kiválasztott műszak csillagai"}</span><strong>★ {dashboardShift ? totalStars(dashboardShift.progress) : 0} / 24</strong></div>
            <div><span>Rögzített szigetek</span><strong>{recentShifts.reduce((sum, item) => sum + item.progress.length, 0)}</strong></div>
          </div>
          <div className={styles.dashboardBody}>
            <aside className={styles.dashboardHistory}>
              <div className={styles.dashboardSubhead}>MŰSZAKELŐZMÉNYEK <span>{recentShifts.length}</span></div>
              {recentShifts.length === 0 ? <p className={styles.dashboardEmpty}>Még nincs elmentett műszak.</p> : recentShifts.map((item) => <button key={item.id} type="button" onClick={() => setDashboardShiftId(item.id)} className={`${styles.dashboardShiftChoice} ${dashboardShiftId === item.id ? styles.dashboardShiftActive : ""}`}>
                <time>{formatDate(item.shiftStart)}</time><strong>{formatTime(item.shiftStart)}–{formatTime(item.shiftEnd)}</strong><small>{item.szalagvezeto} · {item.muszeresz}</small><span>{productionLabel(totalManufactured(item.progress))} · ★ {totalStars(item.progress)}</span>
              </button>)}
            </aside>
            <div className={styles.dashboardDetail}>
              {dashboardShift ? <>
                <div className={styles.dashboardDetailHeading}><div><span className={styles.cardLabel}>MŰSZAK RÉSZLETEI</span><h3>{formatDate(dashboardShift.shiftStart)} · {formatTime(dashboardShift.shiftStart)}–{formatTime(dashboardShift.shiftEnd)}</h3><p>{dashboardShift.szalagvezeto} · {dashboardShift.muszeresz}</p></div><span className={styles.dashboardScore}>★ {totalStars(dashboardShift.progress)} / 24</span></div>
                <div className={styles.dashboardKpis}><span><strong>{productionLabel(totalManufactured(dashboardShift.progress))}/120000</strong> legyártott mennyiség</span><span><strong>{totalStopMinutes(dashboardShift.progress, "planned")}</strong> tervezett perc</span><span><strong>{totalStopMinutes(dashboardShift.progress, "unplanned")}</strong> nem tervezett perc</span></div>
                <div className={styles.dashboardRows}>{Array.from({ length: 8 }, (_, hourIndex) => {
                  const entry = dashboardShift.progress.find((item) => item.hourIndex === hourIndex);
                  const from = slotStart(dashboardShift, hourIndex);
                  const to = new Date(from.getTime() + 60 * 60 * 1000);
                  return <article key={hourIndex} className={styles.dashboardHour}><div><strong>{formatTime(from)}–{formatTime(to)}</strong><small>{hourIndex + 1}. sziget</small></div><b>{entry ? `${productionLabel(entry.value)}/15000` : "Nincs rögzítve"}</b><span>{entry ? `★ ${starsForScore(entry.value)} csillag` : "—"}</span>{entry && (entry.plannedStopReason || entry.unplannedStopReason) && <small className={styles.dashboardStops}>{[entry.plannedStopReason && `Tervezett: ${entry.plannedStopReason} (${entry.plannedStopMinutes} perc)`, entry.unplannedStopReason && `Nem tervezett: ${entry.unplannedStopReason} (${entry.unplannedStopMinutes} perc)`].filter(Boolean).join(" · ")}</small>}{entry?.note && <p>{entry.note}</p>}</article>;
                })}</div>
                <section className={styles.dashboardNotebook} aria-label="Műszakhoz tartozó jegyzetek">
                  <div className={styles.dashboardSubhead}>MŰSZAKNAPLÓ BEJEGYZÉSEI <span>{dashboardShift.notes?.length ?? 0}</span></div>
                  {!dashboardShift.notes?.length ? (
                    <p className={styles.dashboardEmpty}>Ehhez a műszakhoz nem tartozik külön jegyzet.</p>
                  ) : dashboardShift.notes.map((note) => (
                    <article className={styles.dashboardNote} key={note.id}>
                      <time>{new Date(note.createdAt).toLocaleString("hu-HU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
                      <p>{note.content}</p>
                    </article>
                  ))}
                </section>
              </> : <p className={styles.dashboardEmpty}>Válassz egy műszakot az előzményekből a részletes adatok megtekintéséhez.</p>}
            </div>
          </div>
        </section>
      </div>}
    </div>
  );
}
