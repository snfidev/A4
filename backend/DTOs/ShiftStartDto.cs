using System.ComponentModel.DataAnnotations;

namespace backend.DTOs;

public sealed class ShiftStartDto
{
    [Required, StringLength(120, MinimumLength = 2)]
    public string Szalagvezeto { get; set; } = string.Empty;

    [Required, StringLength(120, MinimumLength = 2)]
    public string Muszeresz { get; set; } = string.Empty;
}
