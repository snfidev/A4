namespace backend.Models;

public sealed class Shift
{
    public int Id { get; set; }
    public Guid ExternalId { get; set; } = Guid.NewGuid();
    public string Szalagvezeto { get; set; } = string.Empty;
    public string Muszeresz { get; set; } = string.Empty;
    public DateTime ShiftStart { get; set; }
    public DateTime ShiftEnd { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public ICollection<HourlyProgress> Progress { get; set; } = new List<HourlyProgress>();
    public ICollection<ShiftNote> Notes { get; set; } = new List<ShiftNote>();
}
