namespace backend.Models;

public sealed class ShiftNote
{
    public int Id { get; set; }
    public int ShiftId { get; set; }
    public string Content { get; set; } = string.Empty;
    public int? SourceHourIndex { get; set; }
    public DateTime CreatedAt { get; set; }
    public Shift? Shift { get; set; }
}
