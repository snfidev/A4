namespace backend.Models;

public sealed class OutboxMessage
{
    public int Id { get; set; }
    public Guid EventId { get; set; } = Guid.NewGuid();
    public string EventType { get; set; } = string.Empty;
    public string Payload { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; }
    public DateTime NextAttemptAtUtc { get; set; }
    public DateTime? DispatchedAtUtc { get; set; }
    public int Attempts { get; set; }
    public string? LastError { get; set; }
}
