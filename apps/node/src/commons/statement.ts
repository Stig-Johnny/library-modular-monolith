export type SqlValue = string | number | bigint | null

export type Row = Readonly<Record<string, SqlValue>>

export type Statement = {
  run(...params: SqlValue[]): { changes: number | bigint }
  get(...params: SqlValue[]): Row | undefined
  all(...params: SqlValue[]): Row[]
}

export type TransactionControls = {
  begin(): void
  commit(): void
  rollback(): void
  /** Whether the database still has a transaction open (node:sqlite: db.isTransaction). */
  isActive(): boolean
}

export type SqliteHandle = {
  exec(text: string): void
  prepare(text: string): Statement
  isTransaction: boolean
  close(): void
}
