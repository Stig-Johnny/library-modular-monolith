using Library.Commons;

namespace Library.Lending.Patron;

// create-patron.ts: mint the id, store the empty patron, announce it.
internal static class CreatePatronUseCase
{
    public static PatronCreated Run(CreatePatronInput input, ApplicationPorts ports)
    {
        PatronId patronId = Results.ValueOrThrow(PatronId.Of(ports.Ids.Next()));
        LendingPatron patron = LendingPatron.Create(patronId, input.PatronType);
        ports.Patrons.Insert(patron);
        ports.Publish(PatronPublish.PatronCreated(ports, patron));
        return new PatronCreated(patron.PatronId, patron.PatronType);
    }
}
