using System.Text.Json;
using BookId = Library.Catalogue.BookId;
using Library.Commons;
using BookPlacedOnHold = Library.Lending.Patron.BookPlacedOnHold;
using HoldRejection = Library.Lending.Patron.HoldRejection;
using PatronId = Library.Lending.Patron.PatronId;
using PlaceOnHoldInput = Library.Lending.Patron.PlaceOnHoldInput;
using PlaceOnHoldRejection = Library.Lending.Patron.PlaceOnHoldRejection;
using RejectedHoldInput = Library.Lending.Patron.RejectedHoldInput;

namespace Library.Lending.PatronProfile;

public sealed record HoldHttpResult(int Status, string? Reason = null);

internal static class PlaceHold
{
    internal static HoldHttpResult Handle(
        string patronIdText,
        string body,
        FlowRecorder recorder,
        Func<PlaceOnHoldInput, Result<BookPlacedOnHold, PlaceOnHoldRejection>> placeOnHold)
    {
        recorder.Record(new FlowMessage("actor", "patronprofile", "call", "POST /profiles/{patronId}/holds", null));
        Result<PatronId, ValidationError> patron = PatronId.Of(patronIdText);
        if (!patron.IsOk) return new HoldHttpResult(400, patron.Error.Message);
        Result<PlaceOnHoldInput, ValidationError> request = ReadRequest(patron.Value, body);
        if (!request.IsOk) return new HoldHttpResult(400, request.Error.Message);

        recorder.Record(new FlowMessage("patronprofile", "patron", "call", "PlaceOnHold", null));
        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = placeOnHold(request.Value);
        if (result.IsOk) return new HoldHttpResult(200);
        return result.Error switch
        {
            RejectedHoldInput invalid => new HoldHttpResult(400, invalid.Error.Message),
            HoldRejection missing when missing.Reason == "patron not found" => new HoldHttpResult(404, missing.Reason),
            HoldRejection rejected => new HoldHttpResult(422, rejected.Reason),
            _ => throw new InvalidOperationException("Unknown hold rejection"),
        };
    }

    private static Result<PlaceOnHoldInput, ValidationError> ReadRequest(PatronId patronId, string body)
    {
        try
        {
            using JsonDocument document = JsonDocument.Parse(body);
            JsonElement root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return Invalid("body", "body must be a JSON object");
            foreach (JsonProperty field in root.EnumerateObject())
            {
                if (field.Name != "bookId" && field.Name != "libraryBranchId" && field.Name != "numberOfDays")
                {
                    return Invalid("body", "unknown field: " + field.Name);
                }
            }

            if (!root.TryGetProperty("bookId", out JsonElement bookText) || bookText.ValueKind != JsonValueKind.String)
                return Invalid("bookId", "bookId must be a string");
            if (!root.TryGetProperty("libraryBranchId", out JsonElement branchText) || branchText.ValueKind != JsonValueKind.String)
                return Invalid("libraryBranchId", "libraryBranchId must be a string");
            double? days = null;
            if (root.TryGetProperty("numberOfDays", out JsonElement number) && number.ValueKind != JsonValueKind.Null)
            {
                if (number.ValueKind != JsonValueKind.Number) return Invalid("numberOfDays", "numberOfDays must be a number or null");
                days = number.GetDouble();
            }

            Result<BookId, ValidationError> bookId = BookId.Of(bookText.GetString()!);
            if (!bookId.IsOk) return Result<PlaceOnHoldInput, ValidationError>.Err(bookId.Error);
            // ADR 0003: validate the supplied branch; the use case obtains the copy's branch from lending.
            Result<LibraryBranchId, ValidationError> branch = LibraryBranchId.Of(branchText.GetString()!);
            if (!branch.IsOk) return Result<PlaceOnHoldInput, ValidationError>.Err(branch.Error);
            return Result<PlaceOnHoldInput, ValidationError>.Ok(new PlaceOnHoldInput(patronId, bookId.Value, days));
        }
        catch (JsonException)
        {
            return Invalid("body", "body must be a JSON object");
        }
        catch (InvalidOperationException)
        {
            // System.Text.Json can decode an invalid escaped surrogate only when a name or value is read.
            return Invalid("body", "body must be a JSON object");
        }
    }

    private static Result<PlaceOnHoldInput, ValidationError> Invalid(string field, string reason) =>
        Result<PlaceOnHoldInput, ValidationError>.Err(new ValidationError(field, reason));
}
