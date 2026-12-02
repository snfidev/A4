using backend.Data;
using backend.Services;
using Microsoft.EntityFrameworkCore;

var currentDirectory = Directory.GetCurrentDirectory();
var backendProjectDirectory = Path.Combine(currentDirectory, "backend");
var contentRoot = File.Exists(Path.Combine(currentDirectory, "backend.csproj"))
    ? currentDirectory
    : File.Exists(Path.Combine(backendProjectDirectory, "backend.csproj"))
        ? backendProjectDirectory
        : AppContext.BaseDirectory;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = contentRoot
});

var dataDirectory = Path.Combine(builder.Environment.ContentRootPath, "App_Data");
Directory.CreateDirectory(dataDirectory);
var defaultConnection = $"Data Source={Path.Combine(dataDirectory, "a4.db")}";
var configuredConnection = builder.Configuration.GetConnectionString("A4Database");
var connectionString = string.IsNullOrWhiteSpace(configuredConnection) ? defaultConnection : configuredConnection;

builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddDbContext<A4DbContext>(options =>
    options.UseSqlite(connectionString));

builder.Services.AddHttpClient("PowerAutomate", client =>
{
    client.Timeout = TimeSpan.FromSeconds(90);
});
builder.Services.AddSingleton<ShiftWindowService>();
builder.Services.AddSingleton<OutboxPublisher>();
builder.Services.AddHostedService<PowerAutomateOutboxWorker>();

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
    ?? ["http://localhost:3000"];
builder.Services.AddCors(options =>
{
    options.AddPolicy("Frontend", policy => policy
        .WithOrigins(allowedOrigins)
        .AllowAnyHeader()
        .AllowAnyMethod());
});

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}
else
{
    app.UseHttpsRedirection();
}

app.UseCors("Frontend");
app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "elérhető", service = "A4 háttérszolgáltatás" }));

await using (var scope = app.Services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<A4DbContext>();
    await db.Database.EnsureCreatedAsync();

    // Lightweight additive upgrades for installations created by earlier A4 bundles.
    // Keep the existing SQLite shift history and add the new stop/notebook fields in place.
    await db.Database.OpenConnectionAsync();
    try
    {
        var connection = db.Database.GetDbConnection();
        var existingColumns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using (var inspect = connection.CreateCommand())
        {
            inspect.CommandText = "PRAGMA table_info('HourlyProgress');";
            await using var reader = await inspect.ExecuteReaderAsync();
            while (await reader.ReadAsync())
                existingColumns.Add(reader.GetString(1));
        }

        var additions = new Dictionary<string, string>
        {
            ["PlannedStopReason"] = "TEXT NULL",
            ["PlannedStopMinutes"] = "INTEGER NULL",
            ["UnplannedStopReason"] = "TEXT NULL",
            ["UnplannedStopMinutes"] = "INTEGER NULL"
        };

        foreach (var (column, sqlType) in additions)
        {
            if (existingColumns.Contains(column)) continue;
            await using var alter = connection.CreateCommand();
            alter.CommandText = $"ALTER TABLE \"HourlyProgress\" ADD COLUMN \"{column}\" {sqlType};";
            await alter.ExecuteNonQueryAsync();
        }

        var noteColumns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using (var inspectNotes = connection.CreateCommand())
        {
            inspectNotes.CommandText = "PRAGMA table_info('ShiftNotes');";
            await using var noteReader = await inspectNotes.ExecuteReaderAsync();
            while (await noteReader.ReadAsync()) noteColumns.Add(noteReader.GetString(1));
        }
        if (noteColumns.Count > 0 && !noteColumns.Contains("SourceHourIndex"))
        {
            await using var alterNotes = connection.CreateCommand();
            alterNotes.CommandText = "ALTER TABLE \"ShiftNotes\" ADD COLUMN \"SourceHourIndex\" INTEGER NULL;";
            await alterNotes.ExecuteNonQueryAsync();
        }

        await using (var createNewTables = connection.CreateCommand())
        {
            createNewTables.CommandText = """
                CREATE TABLE IF NOT EXISTS "ShiftNotes" (
                    "Id" INTEGER NOT NULL CONSTRAINT "PK_ShiftNotes" PRIMARY KEY AUTOINCREMENT,
                    "ShiftId" INTEGER NOT NULL,
                    "Content" TEXT NOT NULL,
                    "CreatedAt" TEXT NOT NULL,
                    "SourceHourIndex" INTEGER NULL,
                    CONSTRAINT "FK_ShiftNotes_Shifts_ShiftId" FOREIGN KEY ("ShiftId") REFERENCES "Shifts" ("Id") ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS "IX_ShiftNotes_ShiftId_CreatedAt" ON "ShiftNotes" ("ShiftId", "CreatedAt");
                CREATE UNIQUE INDEX IF NOT EXISTS "IX_ShiftNotes_ShiftId_SourceHourIndex" ON "ShiftNotes" ("ShiftId", "SourceHourIndex");

                CREATE TABLE IF NOT EXISTS "OutboxMessages" (
                    "Id" INTEGER NOT NULL CONSTRAINT "PK_OutboxMessages" PRIMARY KEY AUTOINCREMENT,
                    "EventId" TEXT NOT NULL,
                    "EventType" TEXT NOT NULL,
                    "Payload" TEXT NOT NULL,
                    "CreatedAtUtc" TEXT NOT NULL,
                    "NextAttemptAtUtc" TEXT NOT NULL,
                    "DispatchedAtUtc" TEXT NULL,
                    "Attempts" INTEGER NOT NULL,
                    "LastError" TEXT NULL
                );
                CREATE INDEX IF NOT EXISTS "IX_OutboxMessages_DispatchedAtUtc_NextAttemptAtUtc"
                    ON "OutboxMessages" ("DispatchedAtUtc", "NextAttemptAtUtc");
                """;
            await createNewTables.ExecuteNonQueryAsync();
        }

        // Backfill older hourly comments into the shared notebook archive once.
        await using (var migrateHourlyNotes = connection.CreateCommand())
        {
            migrateHourlyNotes.CommandText = """
                INSERT INTO "ShiftNotes" ("ShiftId", "Content", "CreatedAt", "SourceHourIndex")
                SELECT hp."ShiftId", hp."Note", hp."UpdatedAt", hp."HourIndex"
                FROM "HourlyProgress" hp
                WHERE hp."Note" IS NOT NULL AND TRIM(hp."Note") <> ''
                  AND NOT EXISTS (
                    SELECT 1 FROM "ShiftNotes" sn
                    WHERE sn."ShiftId" = hp."ShiftId" AND sn."SourceHourIndex" = hp."HourIndex"
                  );
                """;
            await migrateHourlyNotes.ExecuteNonQueryAsync();
        }
    }
    finally
    {
        await db.Database.CloseConnectionAsync();
    }
}

app.Run();
