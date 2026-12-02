namespace backend.Services;

public sealed class ShiftWindowService
{
    public (DateTime Start, DateTime End) GetCurrentWindow(DateTime now)
    {
        var today = now.Date;
        DateTime start;

        if (now.Hour >= 6 && now.Hour < 14)
            start = today.AddHours(6);
        else if (now.Hour >= 14 && now.Hour < 22)
            start = today.AddHours(14);
        else if (now.Hour >= 22)
            start = today.AddHours(22);
        else
            start = today.AddDays(-1).AddHours(22);

        return (start, start.AddHours(8));
    }

    public int GetUnlockedHours(DateTime shiftStart, DateTime now)
    {
        // Each island becomes available at the beginning of its hour. Once
        // opened, it remains editable until the shift ends.
        if (now < shiftStart)
            return 0;

        var elapsedHours = (int)Math.Floor((now - shiftStart).TotalHours) + 1;
        return Math.Clamp(elapsedHours, 0, 8);
    }

}
