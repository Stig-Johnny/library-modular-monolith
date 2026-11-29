using Library.Commons;

namespace Library.Lending.Patron;

// create-patron.ts: take the correlation id, then the patron id, store the empty patron, announce it.
internal static class CreatePatronUseCase
{
    public static PatronCreated Run(CreatePatronInput input, ApplicationPorts ports)
    {
        string correlationId = ports.Ids.Next();
        PatronId patronId = Results.ValueOrThrow(PatronId.Of(ports.Ids.Next()));
        LendingPatron patron = LendingPatron.NewPatron(patronId, input.PatronType);
        ports.Patrons.Insert(patron);
        PatronPublish.PatronCreated(ports, patron, correlationId);
        return new PatronCreated(patron.PatronId, patron.PatronType);
    }
}
