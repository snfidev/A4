using System.Text.Json;
using backend.Data;
using backend.Models;

namespace backend.Services;

public sealed class OutboxPublisher(IConfiguration configuration)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public void Queue(A4DbContext db, string eventType, object data)
    {
        // The webhook is optional. The application remains fully usable without Power Automate configured.
        if (string.IsNullOrWhiteSpace(configuration["PowerAutomate:WebhookUrl"]))
            return;

        var now = DateTime.UtcNow;
        var eventId = Guid.NewGuid();
        var payload = new
        {
            eventId,
            eventType,
            occurredAtUtc = now,
            data
        };

        db.OutboxMessages.Add(new OutboxMessage
        {
            EventId = eventId,
            EventType = eventType,
            Payload = JsonSerializer.Serialize(payload, JsonOptions),
            CreatedAtUtc = now,
            NextAttemptAtUtc = now
        });
    }
}
