using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Data;

public sealed class A4DbContext(DbContextOptions<A4DbContext> options) : DbContext(options)
{
    public DbSet<Shift> Shifts => Set<Shift>();
    public DbSet<HourlyProgress> HourlyProgress => Set<HourlyProgress>();
    public DbSet<ShiftNote> ShiftNotes => Set<ShiftNote>();
    public DbSet<OutboxMessage> OutboxMessages => Set<OutboxMessage>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Shift>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.ExternalId).IsUnique();
            entity.HasIndex(x => x.ShiftStart).IsUnique();
            entity.Property(x => x.Szalagvezeto).HasMaxLength(120).IsRequired();
            entity.Property(x => x.Muszeresz).HasMaxLength(120).IsRequired();
            entity.HasMany(x => x.Progress)
                .WithOne(x => x.Shift)
                .HasForeignKey(x => x.ShiftId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasMany(x => x.Notes)
                .WithOne(x => x.Shift)
                .HasForeignKey(x => x.ShiftId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<HourlyProgress>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.ShiftId, x.HourIndex }).IsUnique();
            entity.Property(x => x.Note).HasMaxLength(2000);
            entity.Property(x => x.PlannedStopReason).HasMaxLength(100);
            entity.Property(x => x.UnplannedStopReason).HasMaxLength(100);
        });

        modelBuilder.Entity<ShiftNote>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.ShiftId, x.CreatedAt });
            entity.HasIndex(x => new { x.ShiftId, x.SourceHourIndex }).IsUnique();
            entity.Property(x => x.Content).HasMaxLength(4000).IsRequired();
        });

        modelBuilder.Entity<OutboxMessage>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.DispatchedAtUtc, x.NextAttemptAtUtc });
            entity.Property(x => x.EventType).HasMaxLength(80).IsRequired();
        });
    }
}
