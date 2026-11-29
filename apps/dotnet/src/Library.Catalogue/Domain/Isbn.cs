using Library.Commons;

namespace Library.Catalogue;

// The brand from the Node port's isbn.ts: an ISBN-like string that only Of can make, after validation.
public sealed record Isbn
{
    private Isbn(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static Result<Isbn, ValidationError> Of(string input)
    {
        if (!IsValid(input))
        {
            return Result<Isbn, ValidationError>.Err(
                new ValidationError("isbn", "ISBN must be nine digits followed by a digit or X"));
        }

        // The value is branded only after the input has been validated.
        return Result<Isbn, ValidationError>.Ok(new Isbn(input));
    }

    public override string ToString() => Value;

    private static bool IsValid(string isbn)
    {
        if (isbn.Length != 10) return false;
        for (int index = 0; index < 9; index += 1)
        {
            if (!IsDigit(isbn[index])) return false;
        }

        char last = isbn[9];
        return IsDigit(last) || last == 'X';
    }

    private static bool IsDigit(char character) => character >= '0' && character <= '9';
}
