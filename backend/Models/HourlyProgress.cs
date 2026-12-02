namespace backend.Models;

public sealed class HourlyProgress
{
    public int Id { get; set; }
    public int ShiftId { get; set; }
    public int HourIndex { get; set; }
    // Stored compactly as 0–15; each point represents 1,000 manufactured units.
    public int Value { get; set; }
    public string? Note { get; set; }
    public string? PlannedStopReason { get; set; }
    public int? PlannedStopMinutes { get; set; }
    public string? UnplannedStopReason { get; set; }
    public int? UnplannedStopMinutes { get; set; }
    public DateTime UpdatedAt { get; set; }
    public Shift? Shift { get; set; }
}
