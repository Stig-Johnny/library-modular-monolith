namespace Library.Commons;

public sealed record LibraryBranchId
{
    private LibraryBranchId(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static Result<LibraryBranchId, ValidationError> Of(string input)
    {
        Result<string, ValidationError> trimmed = Results.TrimmedNonEmpty("libraryBranchId", input);
        if (!trimmed.IsOk)
        {
            return Result<LibraryBranchId, ValidationError>.Err(trimmed.Error);
        }

        // The value is branded only after the input has been validated.
        return Result<LibraryBranchId, ValidationError>.Ok(new LibraryBranchId(trimmed.Value));
    }

    public override string ToString() => Value;
}
