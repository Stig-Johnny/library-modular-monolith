using Microsoft.Data.Sqlite;

namespace Library.Commons;

// One module's SQLite database. The connection stays inside Library.Commons (P9-2 design review D5):
// a module's factory gets Exec for its own schema, Prepare for its adapters' statements,
// CreateOwnerSql for its owners' capabilities (whose text the capability checks, not Prepare), and the
// transaction controls. Which file may call Exec and Prepare is the repository gate's rule, as G4
// limits db.exec and db.prepare to database.ts in the Node port.
public sealed class SqliteDatabase : IDisposable
{
    private readonly SqliteConnection _connection;
    // Security review S21: SQL from another thread (a finalizer, a callback) would join or outlive the
    // open transaction, so the database answers only the thread that opened it.
    private readonly int _thread;
    private SqliteTransaction? _current;

    private SqliteDatabase(SqliteConnection connection)
    {
        _connection = connection;
        _thread = Environment.CurrentManagedThreadId;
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
        try
        {
            connection.Open();
        }
        catch
        {
            // Security review S13: a failed open does not leak the connection.
            IDisposable failed = connection;
            failed.Dispose();
            throw;
        }

        return new SqliteDatabase(connection);
    }

    // SQLite reports a constraint failure as SQLITE_CONSTRAINT (19) in the low byte of its result code.
    public static bool IsConstraintError(Exception error)
    {
        return error is SqliteException sqlite && (sqlite.SqliteErrorCode & 255) == 19;
    }

    // The factory's own schema, before any transaction (security review S3: Exec is not a way to end one).
    public void Exec(string sql)
    {
        CheckThread();
        if (_current is not null) throw new InvalidOperationException("Exec runs the schema, never inside a transaction");
        RefuseTransactionControl(sql);
        using SqliteCommand command = _connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    public Statement Prepare(string sql)
    {
        CheckThread();
        RefuseTransactionControl(sql);
        return new SqliteStatement(this, sql);
    }

    // The capability for one owner: the owner's tables, every table of the app, and this database. Its text
    // is checked by the capability, which reads string literals, so `--` inside an owner's string is data
    // (P9-2 security review S29); the factory text rules of Prepare do not apply to it.
    public OwnerSql CreateOwnerSql(string owner, IReadOnlyList<string> ownTables, IReadOnlyList<string> allTables)
    {
        CheckThread();
        return new OwnerSqlCapability(owner, ownTables, allTables, checkedSql => new SqliteStatement(this, checkedSql));
    }

    internal SqliteConnection Connection()
    {
        CheckThread();
        return _connection;
    }

    private void CheckThread()
    {
        if (Environment.CurrentManagedThreadId != _thread)
        {
            throw new InvalidOperationException("the database is used only on the thread that opened it");
        }
    }

    // Security review S3: the driver runs every statement in a command's text, and only the controls
    // begin and end a transaction. So a factory's text is one statement and never BEGIN, COMMIT, END,
    // ROLLBACK, SAVEPOINT or RELEASE.
    private static void RefuseTransactionControl(string sql)
    {
        if (sql.Contains(';')) throw new ArgumentException("one statement only: no semicolon", nameof(sql));
        // Security review S19: a comment or a control character before the first word (/**/COMMIT,
        // \fCOMMIT) would hide it from the check below.
        if (sql.Contains("--", StringComparison.Ordinal) || sql.Contains("/*", StringComparison.Ordinal))
        {
            throw new ArgumentException("no comment in a factory statement", nameof(sql));
        }

        foreach (char character in sql)
        {
            if (SqlCheck.IsControl(character))
            {
                throw new ArgumentException("no control character in a factory statement", nameof(sql));
            }
        }

        string first = FirstWord(sql);
        if (Array.IndexOf(TransactionWords, first) >= 0)
        {
            throw new ArgumentException($"only the transaction controls may run {first}", nameof(sql));
        }
    }

    private static readonly string[] TransactionWords =
        new string[] { "BEGIN", "COMMIT", "END", "ROLLBACK", "SAVEPOINT", "RELEASE" };

    // The first word in ASCII upper case.
    private static string FirstWord(string sql)
    {
        int index = 0;
        while (index < sql.Length && (sql[index] == ' ' || sql[index] == '\t' || sql[index] == '\n' || sql[index] == '\r'))
        {
            index += 1;
        }

        System.Text.StringBuilder word = new System.Text.StringBuilder();
        while (index < sql.Length && ((sql[index] >= 'A' && sql[index] <= 'Z') || (sql[index] >= 'a' && sql[index] <= 'z')))
        {
            char letter = sql[index];
            word.Append(letter >= 'a' ? (char)(letter - ('a' - 'A')) : letter);
            index += 1;
        }

        return word.ToString();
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
            SqliteConnection connection = _database.Connection();
            if (_database._current is not null) throw new NestedTransactionError();
            _database._current = connection.BeginTransaction(deferred: false);
        }

        public void Commit()
        {
            _database.CheckThread();
            SqliteTransaction current = Current();
            current.Commit();
            current.Dispose();
            _database._current = null;
        }

        // Disposing sends ROLLBACK, except after a rollback that SQL caused, when it sends nothing. The
        // transaction is forgotten even when that ROLLBACK fails (security review S8).
        public void Rollback()
        {
            _database.CheckThread();
            SqliteTransaction? current = _database._current;
            _database._current = null;
            current?.Dispose();
        }

        // The driver refuses a command once SQL has rolled the transaction back, and only then while
        // the connection is open (SqliteCommand.cs:301), so a refused probe means the transaction ended.
        public bool IsActive()
        {
            SqliteConnection connection = _database.Connection();
            if (_database._current is null) return false;
            using SqliteCommand probe = connection.CreateCommand();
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
    private readonly SqliteDatabase _database;
    private readonly string _sql;

    public SqliteStatement(SqliteDatabase database, string sql)
    {
        _database = database;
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

        SqliteCommand command = _database.Connection().CreateCommand();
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
