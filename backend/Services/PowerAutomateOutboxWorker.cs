using System.Net.Http.Json;
using System.Text.Json;
using backend.Data;
using Microsoft.EntityFrameworkCore;

namespace backend.Services;

public sealed class PowerAutomateOutboxWorker(
    IServiceScopeFactory scopeFactory,
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration,
    ILogger<PowerAutomateOutboxWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var webhookUrl = configuration["PowerAutomate:WebhookUrl"];
            if (!string.IsNullOrWhiteSpace(webhookUrl))
            {
                try
                {
                    await DispatchPendingAsync(webhookUrl, stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception)
                {
                    // Never log the exception: HTTP exceptions may include the
                    // signed Power Automate trigger URL.
                    logger.LogError("Power Automate outbox dispatch failed. The event remains queued.");
                }
            }

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(12), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
        }
    }

    private async Task DispatchPendingAsync(string webhookUrl, CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<A4DbContext>();
        var messages = await db.OutboxMessages
            .Where(x => x.DispatchedAtUtc == null && x.NextAttemptAtUtc <= DateTime.UtcNow)
            .OrderBy(x => x.Id)
            .Take(20)
            .ToListAsync(cancellationToken);

        if (messages.Count == 0)
            return;

        var client = httpClientFactory.CreateClient("PowerAutomate");

        foreach (var message in messages)
        {
            try
            {
                var payload = JsonSerializer.Deserialize<JsonElement>(message.Payload);
                using var response = await client.PostAsJsonAsync(webhookUrl, payload, cancellationToken);
                if (!response.IsSuccessStatusCode)
                {
                    throw new HttpRequestException(
                        $"Power Automate returned HTTP {(int)response.StatusCode}.", null, response.StatusCode);
                }

                message.DispatchedAtUtc = DateTime.UtcNow;
                message.LastError = null;
            }
            catch (Exception exception) when (
                exception is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
            {
                message.Attempts++;
                var delayMinutes = Math.Min(Math.Pow(2, Math.Min(message.Attempts, 6)), 60);
                message.NextAttemptAtUtc = DateTime.UtcNow.AddMinutes(delayMinutes);
                message.LastError = exception is HttpRequestException { StatusCode: { } statusCode }
                    ? $"Power Automate returned HTTP {(int)statusCode}."
                    : exception is OperationCanceledException
                        ? "Power Automate request timed out."
                        : $"Delivery failed ({exception.GetType().Name}).";

                // Do not pass exception objects to the logger: they may contain
                // the webhook URL, including its signed trigger token.
                logger.LogWarning(
                    "Could not dispatch Power Automate event {EventId}. Attempt {Attempt}. {Reason}",
                    message.EventId, message.Attempts, message.LastError);
            }

            await db.SaveChangesAsync(cancellationToken);
        }
    }
}
