"use client";

import { useEffect, useMemo, useState } from "react";
import { createShiftNote, getRecentShifts, type Shift, type ShiftNote } from "@/lib/api";
import styles from "./Notebook.module.css";

type Props = {
  shift: Shift | null;
  darkMode: boolean;
  onNoteSaved?: (note: ShiftNote) => void;
};

function formatStamp(value: string) {
  return new Date(value).toLocaleString("hu-HU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function BookmarkIcon({ mode }: { mode: "write" | "browse" }) {
  return mode === "write" ? (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.2" />
      <path d="m15.4 15.4 5 5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m4 17.5 10.9-10.9 3.5 3.5L7.5 21H4z" />
      <path d="m13.6 7.9 3.5 3.5M4 21h6" />
    </svg>
  );
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 5 5" /></svg>;
}

export default function Notebook({ shift, darkMode, onNoteSaved }: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"write" | "browse">("write");
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const availableShifts = useMemo(() => {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 6);
    return shifts
      .filter((item) => new Date(item.shiftStart) >= cutoff)
      .sort((a, b) => new Date(b.shiftStart).getTime() - new Date(a.shiftStart).getTime());
  }, [shifts]);

  const selectedShift = useMemo(
    () => availableShifts.find((item) => item.id === selectedShiftId) ?? null,
    [availableShifts, selectedShiftId],
  );

  const shiftNotes = selectedShift?.notes ?? [];
  const filteredNotes = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("hu-HU");
    if (!query) return shiftNotes;
    return shiftNotes.filter((note) => [note.content, formatStamp(note.createdAt)]
      .join(" ").toLocaleLowerCase("hu-HU").includes(query));
  }, [shiftNotes, searchQuery]);

  const selectedNote = useMemo(
    () => filteredNotes.find((note) => note.id === selectedId) ?? null,
    [filteredNotes, selectedId],
  );

  useEffect(() => {
    if (!open || mode !== "browse") return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    getRecentShifts(1000)
      .then((items) => {
        if (cancelled) return;
        const cutoff = new Date();
        cutoff.setMonth(cutoff.getMonth() - 6);
        const recent = items.filter((item) => new Date(item.shiftStart) >= cutoff);
        setShifts(recent);
        setSelectedShiftId((current) => current && recent.some((item) => item.id === current)
          ? current : recent[0]?.id ?? null);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "A korábbi műszakokat nem sikerült betölteni.");
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, mode]);

  useEffect(() => {
    if (filteredNotes.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (selectedId === null || !filteredNotes.some((note) => note.id === selectedId)) {
      setSelectedId(filteredNotes[0].id);
    }
  }, [filteredNotes, selectedId]);

  const save = async () => {
    if (!shift?.isActive || !draft.trim()) return;
    setSaving(true);
    setError(null);
    setSavedMessage(null);
    try {
      const saved = await createShiftNote(shift.id, draft.trim());
      setShifts((current) => current.map((item) => item.id === saved.shiftId
        ? { ...item, notes: [saved, ...(item.notes ?? []).filter((note) => note.id !== saved.id)] }
        : item));
      setSelectedId(saved.id);
      onNoteSaved?.(saved);
      setDraft("");
      setSavedMessage("A jegyzet bekerült a műszaknaplóba.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "A jegyzetet nem sikerült elmenteni.");
    } finally {
      setSaving(false);
    }
  };

  const toggleMode = () => {
    setMode((current) => current === "write" ? "browse" : "write");
    setError(null);
    setSavedMessage(null);
  };

  const close = () => setOpen(false);

  return (
    <>
      <button className={`${styles.launcher} ${darkMode ? styles.lava : ""}`} type="button" onClick={() => setOpen(true)} aria-label="Műszaknapló megnyitása" title="Műszaknapló megnyitása">
        <span className={styles.launcherIcon} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 4.5A2.5 2.5 0 0 1 8.5 2H20v18H8.5A2.5 2.5 0 0 1 6 17.5zM6 4.5v13M10 7h6M10 11h6M10 15h5" /></svg></span>
        <span>Jegyzetfüzet</span>
      </button>

      {open && (
        <div className={`${styles.backdrop} ${darkMode ? styles.lava : ""}`} onMouseDown={(event) => {
          if (event.target === event.currentTarget) close();
        }}>
          {mode === "write" ? (
            <section className={styles.book} role="dialog" aria-modal="true" aria-labelledby="notebookTitle">
              <div className={styles.bookCover}>
                <div className={styles.spine} />
                <div className={styles.pageEdge} />
                <header className={styles.bookHeader}>
                  <div>
                    <span className={styles.kicker}>A4</span>
                    <h2 id="notebookTitle">Műszaknapló</h2>
                  </div>
                  <button className={styles.close} type="button" onClick={close} aria-label="Jegyzetfüzet bezárása">×</button>
                </header>
                <button
                  className={styles.bookmark}
                  type="button"
                  onClick={toggleMode}
                  aria-label="Korábbi jegyzetek böngészése"
                  title="Korábbi jegyzetek böngészése"
                >
                  <BookmarkIcon mode="write" />
                </button>

                <div className={styles.paper}>
                  <div className={styles.paperMargin} />
                  <div className={styles.writePage}>
                    <div className={styles.pageMeta}>
                      <span>MŰSZAKJEGYZETEK</span>
                      <time>{new Date().toLocaleDateString("hu-HU", { day: "2-digit", month: "long", year: "numeric" })}</time>
                    </div>
                    <textarea
                      className={styles.handwriting}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder={shift?.isActive ? "Írj le egy észrevételt, emlékeztetőt vagy bármit, amit a következő csapatnak tudnia kell…" : "Új jegyzet írásához indíts el egy műszakot. A könyvjelzővel a korábbi jegyzeteket továbbra is böngészheted."}
                      maxLength={4000}
                      disabled={!shift?.isActive || saving}
                    />
                    <div className={styles.pageFooter}>
                      <span>{draft.length}/4000</span>
                      <button type="button" className={styles.saveNote} disabled={!shift?.isActive || !draft.trim() || saving} onClick={() => void save()}>
                        {saving ? "Mentés…" : "Jegyzet mentése"} <span aria-hidden="true">↗</span>
                      </button>
                    </div>
                  </div>
                </div>
                <div className={styles.bookBottom}><span>EGY CSAPAT · EGY KÖZÖS ÚT</span><span>✦</span></div>
                {error && <p className={styles.error} role="alert">{error}</p>}
                {savedMessage && <p className={styles.success} role="status">{savedMessage}</p>}
              </div>
            </section>
          ) : (
            <section className={`${styles.book} ${styles.archiveBook}`} role="dialog" aria-modal="true" aria-labelledby="browserTitle">
              <div className={styles.bookCover}>
                <div className={styles.spine} />
                <div className={styles.pageEdge} />
                <header className={styles.bookHeader}>
                  <div><span className={styles.kicker}>A4</span><h2 id="browserTitle">Korábbi jegyzetek</h2></div>
                  <button className={styles.close} type="button" onClick={close} aria-label="Jegyzetfüzet bezárása">×</button>
                </header>
                <button className={styles.bookmark} type="button" onClick={toggleMode} aria-label="Vissza a jegyzetíráshoz" title="Vissza a jegyzetíráshoz"><BookmarkIcon mode="browse" /></button>
                <div className={`${styles.paper} ${styles.archivePaper}`}>
                  <div className={styles.paperMargin} />
                  <div className={styles.archivePage}>
                    <div className={styles.archiveTopline}><span>MŰSZAKJEGYZETEK · ARCHÍVUM</span><span>{loading ? "BETÖLTÉS…" : `${availableShifts.length} MŰSZAK`}</span></div>
                    <div className={styles.archiveHeadingRow}>
                      <div><h3>Visszalapozás</h3><p>Válassz műszakot, majd nyisd meg a hozzá tartozó bejegyzéseket.</p></div>
                      <label className={styles.searchBox}><SearchIcon /><input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Keresés a jegyzetekben…" aria-label="Keresés a jegyzetekben" />{searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Keresés törlése">×</button>}</label>
                    </div>
                    <div className={styles.archiveRule}><span>{loading ? "Műszakok betöltése…" : `${filteredNotes.length} bejegyzés`}</span><span>{selectedShift ? `${formatStamp(selectedShift.shiftStart).split(",")[0]} · ${new Date(selectedShift.shiftStart).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" })}–${new Date(selectedShift.shiftEnd).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" })}` : "Válassz műszakot"}</span></div>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                    {loading ? <div className={styles.archiveEmpty}>A jegyzetek betöltése…</div> : availableShifts.length === 0 ? <div className={styles.archiveEmpty}><strong>Még nincsenek korábbi műszakok</strong><p>Az elmúlt hat hónap műszakjai itt jelennek majd meg.</p></div> : (
                      <div className={styles.noteBrowser}>
                        <aside className={styles.shiftArchive} aria-label="Korábbi műszakok">
                          <div className={styles.archiveListHeading}>MŰSZAKOK · 6 HÓNAP</div>
                          {availableShifts.map((item) => <button key={item.id} className={`${styles.shiftChoice} ${selectedShiftId === item.id ? styles.shiftChoiceActive : ""}`} type="button" onClick={() => { setSelectedShiftId(item.id); setSelectedId(null); setSearchQuery(""); }}><strong>{new Date(item.shiftStart).toLocaleDateString("hu-HU", { year: "numeric", month: "short", day: "numeric" })}</strong><span>{new Date(item.shiftStart).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" })}–{new Date(item.shiftEnd).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" })}</span></button>)}
                        </aside>
                        <div className={styles.shiftNotesPane}>
                          <div className={styles.shiftNotesHeading}><strong>{selectedShift ? `${new Date(selectedShift.shiftStart).toLocaleDateString("hu-HU", { year: "numeric", month: "long", day: "numeric" })} · ${new Date(selectedShift.shiftStart).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" })}–${new Date(selectedShift.shiftEnd).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" })}` : "Műszak jegyzetei"}</strong><span>{filteredNotes.length} bejegyzés</span></div>
                          {filteredNotes.length === 0 ? <div className={styles.archiveEmpty}><strong>{searchQuery ? "Nincs találat" : "Ehhez a műszakhoz nincs jegyzet"}</strong><p>{searchQuery ? "Próbálj másik keresőkifejezést." : "Válassz másik műszakot, vagy írj új jegyzetet."}</p></div> : (
                            <div className={styles.shiftNotesLayout}>
                              <div className={styles.noteList} aria-label="A kiválasztott műszak jegyzetei">
                                {filteredNotes.map((note) => <button key={note.id} className={`${styles.noteChoice} ${selectedId === note.id ? styles.noteChoiceActive : ""}`} type="button" onClick={() => setSelectedId(note.id)}><time>{formatStamp(note.createdAt)}</time><strong>{(note.content.split("\n")[0] || "Névtelen jegyzet").slice(0, 54)}</strong><small>{note.content.replace(/\s+/g, " ").slice(0, 90)}</small></button>)}
                              </div>
                              <article className={styles.noteDetail}>{selectedNote ? <><time>{formatStamp(selectedNote.createdAt)}</time><p>{selectedNote.content}</p><small>{selectedShift?.szalagvezeto} · {selectedShift?.muszeresz}</small></> : <p className={styles.empty}>Válassz ki egy jegyzetet az elolvasásához.</p>}</article>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className={styles.bookBottom}><span>EGY CSAPAT · EGY KÖZÖS ÚT</span><span>✦</span></div>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
