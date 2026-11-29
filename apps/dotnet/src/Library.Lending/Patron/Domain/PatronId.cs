using Library.Commons;

namespace Library.Lending.Patron;

// patron-id.ts: the branded id only Of can make, after the shared trim-and-reject check.
public sealed record PatronId
{
    private PatronId(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static Result<PatronId, ValidationError> Of(string input)
    {
        Result<string, ValidationError> trimmed = Results.TrimmedNonEmpty("patronId", input);
        if (!trimmed.IsOk)
        {
            return Result<PatronId, ValidationError>.Err(trimmed.Error);
        }

        // The value is branded only after the input has been validated.
        return Result<PatronId, ValidationError>.Ok(new PatronId(trimmed.Value));
    }

    public override string ToString() => Value;
}
