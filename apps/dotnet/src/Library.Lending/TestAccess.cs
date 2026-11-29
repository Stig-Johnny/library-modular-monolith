using System.Runtime.CompilerServices;

// D38: the ported lending tests reach component internals, as the Node tests do; no other project does.
[assembly: InternalsVisibleTo("Library.Tests")]
