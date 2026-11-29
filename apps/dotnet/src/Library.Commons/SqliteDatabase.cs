using Microsoft.Data.Sqlite;

namespace Library.Commons;

// One module's SQLite database. The connection stays inside Library.Commons (P9-2 design review D5):
// a module's factory gets Exec for its own schema, Prepare for its adapters' statements and the
// capability's checked text, and the transaction controls. Which file may call Exec and Prepare is
// the repository gate's rule, as G4 limits db.exec and db.prepare to database.ts in the Node port.
public sealed class SqliteDatabase : IDisposable
{
    private readonly SqliteConnection _connection;
    private SqliteTransaction? _current;

    private SqliteDatabase(SqliteConnection connection)
    {
        _connection = connection;
        Controls = new Transactions(this);
    }

    public TransactionControls Controls { get; }

    public static SqliteDatabase Open(string path)
    {
        // Design review D11: a file: name is a URI whose query can change how SQLite opens the file.
        if (path.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("a database path may not be a file: URI", nameof(path));
        }

        SqliteConnectionStringBuilder builder = new SqliteConnectionStringBuilder
        {
            DataSource = path,
            Pooling = false,
            ForeignKeys = true,
        };
        SqliteConnection connection = new SqliteConnection(builder.ToString());
        connection.Open();
        return new SqliteDatabase(connection);
    }

    // node:sqlite reports a constraint failure as SQLITE_CONSTRAINT (19) in the low byte.
    public static bool IsConstraintError(Exception error)
    {
        return error is SqliteException sqlite && (sqlite.SqliteErrorCode & 255) == 19;
    }

    public void Exec(string sql)
    {
        using SqliteCommand command = _connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    public Statement Prepare(string sql)
    {
        return new SqliteStatement(_connection, sql);
    }

    public void Dispose()
    {
        _current?.Dispose();
        _current = null;
        // Through IDisposable: SqliteConnection.Dispose binds to Component in
        // System.ComponentModel.Primitives, an assembly the worker VM does not allow.
        IDisposable connection = _connection;
        connection.Dispose();
    }

    private sealed class Transactions : TransactionControls
    {
        private readonly SqliteDatabase _database;

        public Transactions(SqliteDatabase database)
        {
            _database = database;
        }

        // The driver's transaction sends BEGIN IMMEDIATE. Its rollback hook notes a rollback that SQL
        // caused; from then on every command and Commit throw, so nothing after it can autocommit
        // (Microsoft.Data.Sqlite 10.0.15, SqliteTransaction.cs and SqliteCommand.cs; P9-2 design).
        public void Begin()
        {
            if (_database._current is not null) throw new NestedTransactionError();
            _database._current = _database._connection.BeginTransaction(deferred: false);
        }

        public void Commit()
        {
            SqliteTransaction current = Current();
            current.Commit();
            current.Dispose();
            _database._current = null;
        }

        // Disposing sends ROLLBACK, except after a rollback that SQL caused, when it sends nothing.
        public void Rollback()
        {
            _database._current?.Dispose();
            _database._current = null;
        }

        // The driver refuses a command once SQL has rolled the transaction back, and only then while
        // the connection is open (SqliteCommand.cs:301), so a refused probe means the transaction ended.
        public bool IsActive()
        {
            if (_database._current is null) return false;
            using SqliteCommand probe = _database._connection.CreateCommand();
            probe.CommandText = "SELECT 1";
            try
            {
                probe.ExecuteScalar();
                return true;
            }
            catch (InvalidOperationException)
            {
                return false;
            }
        }

        private SqliteTransaction Current()
        {
            return _database._current ?? throw new InvalidOperationException("no transaction is open");
        }
    }
}

// Each call makes its own command, which joins the connection's current transaction
// (SqliteConnection.CreateCommand). Value n is bound to the parameter ?n.
internal sealed class SqliteStatement : Statement
{
    private readonly SqliteConnection _connection;
    private readonly string _sql;

    public SqliteStatement(SqliteConnection connection, string sql)
    {
        _connection = connection;
        _sql = sql;
    }

    public long Run(params object?[] values)
    {
        using SqliteCommand command = Command(values);
        return command.ExecuteNonQuery();
    }

    public IReadOnlyDictionary<string, object?>? Get(params object?[] values)
    {
        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows = All(values);
        return rows.Count > 0 ? rows[0] : null;
    }

    public IReadOnlyList<IReadOnlyDictionary<string, object?>> All(params object?[] values)
    {
        using SqliteCommand command = Command(values);
        using SqliteDataReader reader = command.ExecuteReader();
        List<IReadOnlyDictionary<string, object?>> rows = new List<IReadOnlyDictionary<string, object?>>();
        while (reader.Read())
        {
            Dictionary<string, object?> row = new Dictionary<string, object?>(StringComparer.Ordinal);
            for (int column = 0; column < reader.FieldCount; column += 1)
            {
                string name = reader.GetName(column);
                // Design review D13: two columns of one name would hide one of them.
                if (row.ContainsKey(name)) throw new InvalidOperationException($"duplicate column name: {name}");
                object value = reader.GetValue(column);
                row[name] = value is DBNull ? null : value;
            }

            rows.Add(row);
        }

        return rows;
    }

    private SqliteCommand Command(object?[] values)
    {
        for (int index = 0; index < values.Length; index += 1)
        {
            if (values[index] is not (null or string or long))
            {
                throw new ArgumentException($"value {index + 1} must be a string, a long or null", nameof(values));
            }
        }

        SqliteCommand command = _connection.CreateCommand();
        command.CommandText = _sql;
        for (int index = 0; index < values.Length; index += 1)
        {
            // The driver refuses a parameter whose Value is null; DBNull binds SQL NULL.
            command.Parameters.AddWithValue(
                "?" + (index + 1).ToString(System.Globalization.CultureInfo.InvariantCulture),
                values[index] ?? DBNull.Value);
        }

        return command;
    }
}
