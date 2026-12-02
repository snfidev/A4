export interface HourlyProgress {
  hourIndex: number;
  value: number;
  note: string | null;
  plannedStopReason: string | null;
  plannedStopMinutes: number | null;
  unplannedStopReason: string | null;
  unplannedStopMinutes: number | null;
  updatedAt: string;
}

export interface Shift {
  id: number;
  externalId: string;
  szalagvezeto: string;
  muszeresz: string;
  shiftStart: string;
  shiftEnd: string;
  createdAt: string;
  closedAt: string | null;
  isActive: boolean;
  unlockedHours: number;
  progress: HourlyProgress[];
  notes: ShiftNote[];
}

export interface ShiftNote {
  id: number;
  shiftId: number;
  content: string;
  createdAt: string;
  shiftStart: string | null;
  szalagvezeto: string | null;
  muszeresz: string | null;
}

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:5010"
).replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
      cache: "no-store",
    });
  } catch {
    throw new Error("Az A4 háttérszolgáltatása nem érhető el. Indítsd el a backendet, majd próbáld újra.");
  }

  if (response.status === 204) return null as T;

  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message = typeof payload === "string"
      ? payload
      : payload?.message ?? payload?.title ?? "A kérést nem sikerült végrehajtani.";
    throw new Error(message);
  }

  return payload as T;
}

export function getActiveShift() {
  return request<Shift | null>("/api/shifts/active");
}

export function getRecentShifts(limit = 100) {
  return request<Shift[]>(`/api/shifts?limit=${Math.max(1, Math.min(1000, limit))}`);
}

export function getRecentNotes(limit = 100) {
  return request<ShiftNote[]>(`/api/notes?limit=${Math.max(1, Math.min(500, limit))}`);
}

export function getShiftNotes(shiftId: number) {
  return request<ShiftNote[]>(`/api/shifts/${shiftId}/notes`);
}

export function createShiftNote(shiftId: number, content: string) {
  return request<ShiftNote>(`/api/shifts/${shiftId}/notes`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}

export function startShift(szalagvezeto: string, muszeresz: string) {
  return request<Shift>("/api/shifts/start", {
    method: "POST",
    body: JSON.stringify({ szalagvezeto, muszeresz }),
  });
}

export function saveHourlyProgress(
  shiftId: number,
  hourIndex: number,
  value: number,
  note: string,
  plannedStopReason: string | null,
  plannedStopMinutes: number | null,
  unplannedStopReason: string | null,
  unplannedStopMinutes: number | null,
) {
  return request<HourlyProgress>(`/api/shifts/${shiftId}/progress/${hourIndex}`, {
    method: "PUT",
    body: JSON.stringify({
      hourIndex,
      value,
      note,
      plannedStopReason,
      plannedStopMinutes,
      unplannedStopReason,
      unplannedStopMinutes,
    }),
  });
}

export function closeShift(shiftId: number) {
  return request<Shift>(`/api/shifts/${shiftId}/close`, { method: "POST" });
}
