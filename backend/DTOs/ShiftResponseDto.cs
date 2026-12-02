namespace backend.DTOs;

public sealed class ShiftResponseDto
{
    public int Id { get; set; }
    public Guid ExternalId { get; set; }
    public string Szalagvezeto { get; set; } = string.Empty;
    public string Muszeresz { get; set; } = string.Empty;
    public DateTime ShiftStart { get; set; }
    public DateTime ShiftEnd { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public bool IsActive { get; set; }
    public int UnlockedHours { get; set; }
    public List<HourlyProgressResponseDto> Progress { get; set; } = [];
    public List<ShiftNoteResponseDto> Notes { get; set; } = [];
}

public sealed class HourlyProgressResponseDto
{
    public int HourIndex { get; set; }
    public int Value { get; set; }
    public string? Note { get; set; }
    public string? PlannedStopReason { get; set; }
    public int? PlannedStopMinutes { get; set; }
    public string? UnplannedStopReason { get; set; }
    public int? UnplannedStopMinutes { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class ShiftNoteResponseDto
{
    public int Id { get; set; }
    public int ShiftId { get; set; }
    public string Content { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime? ShiftStart { get; set; }
    public string? Szalagvezeto { get; set; }
    public string? Muszeresz { get; set; }
}

public sealed class CreateShiftNoteDto
{
    [System.ComponentModel.DataAnnotations.Required]
    [System.ComponentModel.DataAnnotations.StringLength(4000, MinimumLength = 1)]
    public string Content { get; set; } = string.Empty;
}
