using Microsoft.Data.Sqlite;

namespace Library.Tests;

/// <summary>The toolchain's own check: the build loads the reviewed native SQLite, not another one.</summary>
[TestClass]
public sealed class SqliteBuildTests
{
    [TestMethod]
    public void TheReviewedSqliteBuildIsTheOneLoaded()
    {
        using var connection = new SqliteConnection("Data Source=:memory:");
        connection.Open();
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "select sqlite_version()";

        object? version = command.ExecuteScalar();

        // SQLitePCLRaw.lib.e_sqlite3 2.1.14 (nuget-mstest-sqlite-review.md 6.2.1).
        Assert.AreEqual("3.54.0", version);
    }
}
