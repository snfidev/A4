using System.ComponentModel.DataAnnotations;

namespace backend.DTOs;

public sealed class IslandProgressDto
{
    [Range(0, 7)]
    public int HourIndex { get; set; }

    [Range(0, 15)]
    public int Value { get; set; }

    [StringLength(2000)]
    public string? Note { get; set; }

    [StringLength(100)]
    public string? PlannedStopReason { get; set; }

    [Range(1, 60)]
    public int? PlannedStopMinutes { get; set; }

    [StringLength(100)]
    public string? UnplannedStopReason { get; set; }

    [Range(1, 60)]
    public int? UnplannedStopMinutes { get; set; }
}
