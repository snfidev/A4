using backend.Data;
using backend.DTOs;
using backend.Models;
using backend.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class ShiftsController(
    A4DbContext db,
    ShiftWindowService shiftWindow,
    OutboxPublisher outbox) : ControllerBase
{
    [HttpGet("active")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> GetActive(CancellationToken cancellationToken)
    {
        var now = DateTime.Now;
        var (currentStart, _) = shiftWindow.GetCurrentWindow(now);
        var shift = await db.Shifts
            .AsNoTracking()
            .Include(x => x.Progress)
            .Include(x => x.Notes)
            .AsSplitQuery()
            .FirstOrDefaultAsync(x => x.ShiftStart == currentStart, cancellationToken);

        return shift is null ? NoContent() : Ok(ToResponse(shift, now));
    }

    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<ActionResult<List<ShiftResponseDto>>> GetRecent(
        [FromQuery] int limit = 20,
        CancellationToken cancellationToken = default)
    {
        limit = Math.Clamp(limit, 1, 1000);
        var now = DateTime.Now;
        var shifts = await db.Shifts
            .AsNoTracking()
            .Include(x => x.Progress)
            .Include(x => x.Notes)
            .AsSplitQuery()
            .OrderByDescending(x => x.ShiftStart)
            .Take(limit)
            .ToListAsync(cancellationToken);

        return Ok(shifts.Select(x => ToResponse(x, now)).ToList());
    }

    [HttpGet("{shiftId:int}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetById(int shiftId, CancellationToken cancellationToken)
    {
        var shift = await db.Shifts
            .AsNoTracking()
            .Include(x => x.Progress)
            .Include(x => x.Notes)
            .AsSplitQuery()
            .FirstOrDefaultAsync(x => x.Id == shiftId, cancellationToken);

        return shift is null ? NotFound() : Ok(ToResponse(shift, DateTime.Now));
    }

    [HttpPost("start")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> StartShift(
        [FromBody] ShiftStartDto request,
        CancellationToken cancellationToken)
    {
        var szalagvezeto = request.Szalagvezeto?.Trim();
        var muszeresz = request.Muszeresz?.Trim();
        if (string.IsNullOrWhiteSpace(szalagvezeto) || szalagvezeto.Length < 2
            || string.IsNullOrWhiteSpace(muszeresz) || muszeresz.Length < 2)
        {
            return BadRequest(new { message = "Mindkét munkatárs nevének legalább két nem szóköz karaktert kell tartalmaznia." });
        }

        var now = DateTime.Now;
        var (start, end) = shiftWindow.GetCurrentWindow(now);
        var existing = await db.Shifts
            .Include(x => x.Progress)
            .Include(x => x.Notes)
            .AsSplitQuery()
            .FirstOrDefaultAsync(x => x.ShiftStart == start, cancellationToken);

        if (existing is not null)
        {
            if (existing.ClosedAt is not null)
                return Conflict(new { message = "Ezt a műszakot már lezárták." });

            var sameCrew = string.Equals(existing.Szalagvezeto, szalagvezeto, StringComparison.OrdinalIgnoreCase)
                && string.Equals(existing.Muszeresz, muszeresz, StringComparison.OrdinalIgnoreCase);

            return sameCrew
                ? Ok(ToResponse(existing, now))
                : Conflict(new { message = "Erre az időablakra egy másik csapat már elindította a műszakot." });
        }

        var shift = new Shift
        {
            Szalagvezeto = szalagvezeto,
            Muszeresz = muszeresz,
            ShiftStart = start,
            ShiftEnd = end,
            CreatedAt = now
        };

        db.Shifts.Add(shift);
        outbox.Queue(db, "shift.started", new
        {
            shift.ExternalId,
            shift.Szalagvezeto,
            shift.Muszeresz,
            shift.ShiftStart,
            shift.ShiftEnd,
            shift.CreatedAt
        });

        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            var concurrent = await db.Shifts
                .AsNoTracking()
                .Include(x => x.Progress)
                .Include(x => x.Notes)
                .AsSplitQuery()
                .FirstOrDefaultAsync(x => x.ShiftStart == start, cancellationToken);

            if (concurrent is null)
                throw;

            if (concurrent.ClosedAt is not null)
                return Conflict(new { message = "Ezt a műszakot már lezárták." });

            var sameCrew = string.Equals(concurrent.Szalagvezeto, szalagvezeto, StringComparison.OrdinalIgnoreCase)
                && string.Equals(concurrent.Muszeresz, muszeresz, StringComparison.OrdinalIgnoreCase);

            return sameCrew
                ? Ok(ToResponse(concurrent, now))
                : Conflict(new { message = "Erre az időablakra egy másik csapat már elindította a műszakot." });
        }

        return CreatedAtAction(nameof(GetById), new { shiftId = shift.Id }, ToResponse(shift, now));
    }

    [HttpPut("{shiftId:int}/progress/{hourIndex:int}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SaveProgress(
        int shiftId,
        int hourIndex,
        [FromBody] IslandProgressDto request,
        CancellationToken cancellationToken)
    {
        if (hourIndex is < 0 or > 7)
            return BadRequest(new { message = "Az órasorszámnak 0 és 7 közé kell esnie." });

        if (request.HourIndex != hourIndex)
            return BadRequest(new { message = "Az útvonalban és a kérésben megadott órasorszámnak egyeznie kell." });

        var plannedReason = CleanReason(request.PlannedStopReason);
        var unplannedReason = CleanReason(request.UnplannedStopReason);
        if (!HasValidStopPair(plannedReason, request.PlannedStopMinutes)
            || !HasValidStopPair(unplannedReason, request.UnplannedStopMinutes))
        {
            return BadRequest(new { message = "Válassz leállási okot és adj meg időtartamot (1–60 perc), vagy hagyd mindkét mezőt üresen." });
        }

        var now = DateTime.Now;
        var shift = await db.Shifts
            .Include(x => x.Progress)
            .Include(x => x.Notes)
            .AsSplitQuery()
            .FirstOrDefaultAsync(x => x.Id == shiftId, cancellationToken);

        if (shift is null)
            return NotFound(new { message = "A műszak nem található." });

        if (shift.ClosedAt is not null || now >= shift.ShiftEnd)
            return Conflict(new { message = "A műszak lezárult. A termelési adatok már nem módosíthatók." });

        var islandStart = shift.ShiftStart.AddHours(hourIndex);
        if (now < islandStart)
        {
            return BadRequest(new
            {
                message = $"A sziget {islandStart:HH:mm}-kor, a hozzá tartozó óra kezdetén válik elérhetővé."
            });
        }

        // Existing hourly records are deliberately updated in place. This lets
        // the team correct any earlier hour for the remainder of the shift.
        var entry = shift.Progress.FirstOrDefault(x => x.HourIndex == hourIndex);
        if (entry is null)
        {
            entry = new HourlyProgress { ShiftId = shift.Id, HourIndex = hourIndex };
            db.HourlyProgress.Add(entry);
        }

        entry.Value = request.Value;
        entry.Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
        entry.PlannedStopReason = plannedReason;
        entry.PlannedStopMinutes = plannedReason is null ? null : request.PlannedStopMinutes;
        entry.UnplannedStopReason = unplannedReason;
        entry.UnplannedStopMinutes = unplannedReason is null ? null : request.UnplannedStopMinutes;
        entry.UpdatedAt = now;

        // Hourly comments are normal shift-notebook entries, linked to their island.
        var hourlyNote = shift.Notes.FirstOrDefault(x => x.SourceHourIndex == hourIndex);
        var hourlyNoteContent = string.IsNullOrWhiteSpace(entry.Note) ? null : entry.Note.Trim();
        if (hourlyNoteContent is null)
        {
            if (hourlyNote is not null) db.ShiftNotes.Remove(hourlyNote);
        }
        else if (hourlyNote is null)
        {
            hourlyNote = new ShiftNote { ShiftId = shift.Id, SourceHourIndex = hourIndex, Content = hourlyNoteContent, CreatedAt = now };
            db.ShiftNotes.Add(hourlyNote);
            shift.Notes.Add(hourlyNote);
        }
        else
        {
            hourlyNote.Content = hourlyNoteContent;
            hourlyNote.CreatedAt = now;
        }
        if (hourlyNoteContent is not null)
        {
            outbox.Queue(db, "note.saved", new
            {
                shiftExternalId = shift.ExternalId,
                shiftId = shift.Id,
                hourIndex,
                content = hourlyNoteContent,
                createdAt = now
            });
        }

        outbox.Queue(db, "progress.saved", new
        {
            shiftExternalId = shift.ExternalId,
            shiftId = shift.Id,
            hourIndex,
            hourNumber = hourIndex + 1,
            progressKey = $"{shift.ExternalId}:{hourIndex}",
            value = entry.Value * 1000,
            manufacturedAmount = entry.Value * 1000,
            entry.Note,
            entry.PlannedStopReason,
            entry.PlannedStopMinutes,
            entry.UnplannedStopReason,
            entry.UnplannedStopMinutes,
            entry.UpdatedAt
        });

        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            return Conflict(new { message = "A sziget mentése közben ütközés történt. Frissítsd a műszak adatait, majd próbáld újra a módosítást." });
        }

        return Ok(ToProgressResponse(entry));
    }

    [HttpGet("{shiftId:int}/notes")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetNotes(int shiftId, CancellationToken cancellationToken)
    {
        var exists = await db.Shifts.AnyAsync(x => x.Id == shiftId, cancellationToken);
        if (!exists) return NotFound(new { message = "A műszak nem található." });

        var notes = await db.ShiftNotes
            .AsNoTracking()
            .Where(x => x.ShiftId == shiftId)
            .OrderByDescending(x => x.CreatedAt)
            .Select(x => new ShiftNoteResponseDto
            {
                Id = x.Id,
                ShiftId = x.ShiftId,
                Content = x.Content,
                CreatedAt = x.CreatedAt,
                ShiftStart = x.Shift == null ? null : x.Shift.ShiftStart,
                Szalagvezeto = x.Shift == null ? null : x.Shift.Szalagvezeto,
                Muszeresz = x.Shift == null ? null : x.Shift.Muszeresz
            })
            .ToListAsync(cancellationToken);

        return Ok(notes);
    }

    [HttpPost("{shiftId:int}/notes")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateNote(
        int shiftId,
        [FromBody] CreateShiftNoteDto request,
        CancellationToken cancellationToken)
    {
        var shift = await db.Shifts.FirstOrDefaultAsync(x => x.Id == shiftId, cancellationToken);
        if (shift is null) return NotFound(new { message = "A műszak nem található." });
        if (shift.ClosedAt is not null || DateTime.Now >= shift.ShiftEnd)
            return Conflict(new { message = "A műszak lezárult, ezért új jegyzet már nem adható hozzá." });

        var content = request.Content.Trim();
        if (content.Length == 0)
            return BadRequest(new { message = "A mentés előtt írj be egy jegyzetet." });

        var note = new ShiftNote
        {
            ShiftId = shiftId,
            Content = content,
            CreatedAt = DateTime.Now
        };
        db.ShiftNotes.Add(note);
        outbox.Queue(db, "note.saved", new
        {
            shiftExternalId = shift.ExternalId,
            shiftId,
            note.Content,
            note.CreatedAt
        });
        await db.SaveChangesAsync(cancellationToken);

        return Ok(new ShiftNoteResponseDto
        {
            Id = note.Id,
            ShiftId = note.ShiftId,
            Content = note.Content,
            CreatedAt = note.CreatedAt,
            ShiftStart = shift.ShiftStart,
            Szalagvezeto = shift.Szalagvezeto,
            Muszeresz = shift.Muszeresz
        });
    }

    [HttpPost("{shiftId:int}/close")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> CloseShift(int shiftId, CancellationToken cancellationToken)
    {
        var shift = await db.Shifts
            .Include(x => x.Progress)
            .FirstOrDefaultAsync(x => x.Id == shiftId, cancellationToken);

        if (shift is null)
            return NotFound(new { message = "A műszak nem található." });

        if (shift.ClosedAt is null)
        {
            shift.ClosedAt = DateTime.Now;
            var totalManufactured = shift.Progress.Sum(x => x.Value) * 1000;
            var totalStars = shift.Progress.Sum(x => StarsFor(x.Value));
            outbox.Queue(db, "shift.closed", new
            {
                shift.ExternalId,
                shift.ClosedAt,
                shift.ShiftStart,
                shift.ShiftEnd,
                totalManufactured,
                totalStars,
                plannedStopMinutes = shift.Progress.Sum(x => x.PlannedStopMinutes ?? 0),
                unplannedStopMinutes = shift.Progress.Sum(x => x.UnplannedStopMinutes ?? 0)
            });
            await db.SaveChangesAsync(cancellationToken);
        }

        return Ok(ToResponse(shift, DateTime.Now));
    }

    private ShiftResponseDto ToResponse(Shift shift, DateTime now)
    {
        var isActive = shift.ClosedAt is null && shift.ShiftStart <= now && shift.ShiftEnd > now;
        return new ShiftResponseDto
        {
            Id = shift.Id,
            ExternalId = shift.ExternalId,
            Szalagvezeto = shift.Szalagvezeto,
            Muszeresz = shift.Muszeresz,
            ShiftStart = shift.ShiftStart,
            ShiftEnd = shift.ShiftEnd,
            CreatedAt = shift.CreatedAt,
            ClosedAt = shift.ClosedAt,
            IsActive = isActive,
            UnlockedHours = isActive ? shiftWindow.GetUnlockedHours(shift.ShiftStart, now) : 0,
            Progress = shift.Progress
                .OrderBy(x => x.HourIndex)
                .Select(ToProgressResponse)
                .ToList(),
            Notes = shift.Notes
                .OrderByDescending(x => x.CreatedAt)
                .Select(x => new ShiftNoteResponseDto
                {
                    Id = x.Id,
                    ShiftId = x.ShiftId,
                    Content = x.Content,
                    CreatedAt = x.CreatedAt,
                    ShiftStart = shift.ShiftStart,
                    Szalagvezeto = shift.Szalagvezeto,
                    Muszeresz = shift.Muszeresz
                })
                .ToList()
        };
    }

    private static HourlyProgressResponseDto ToProgressResponse(HourlyProgress entry) => new()
    {
        HourIndex = entry.HourIndex,
        Value = entry.Value,
        Note = entry.Note,
        PlannedStopReason = entry.PlannedStopReason,
        PlannedStopMinutes = entry.PlannedStopMinutes,
        UnplannedStopReason = entry.UnplannedStopReason,
        UnplannedStopMinutes = entry.UnplannedStopMinutes,
        UpdatedAt = entry.UpdatedAt
    };

    private static string? CleanReason(string? reason) =>
        string.IsNullOrWhiteSpace(reason) ? null : reason.Trim();

    private static bool HasValidStopPair(string? reason, int? minutes) =>
        (reason is null && minutes is null) ||
        (reason is not null && minutes is >= 1 and <= 60);

    private static int StarsFor(int value) => value <= 0 ? 0 : Math.Min(3, (int)Math.Ceiling(value / 5.0));
}
