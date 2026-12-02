using backend.Data;
using backend.DTOs;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class NotesController(A4DbContext db) : ControllerBase
{
    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<ActionResult<List<ShiftNoteResponseDto>>> GetRecent(
        [FromQuery] int limit = 100,
        CancellationToken cancellationToken = default)
    {
        limit = Math.Clamp(limit, 1, 500);
        var notes = await db.ShiftNotes
            .AsNoTracking()
            .Include(x => x.Shift)
            .OrderByDescending(x => x.CreatedAt)
            .Take(limit)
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
}
