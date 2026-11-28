// Every table in docs/architecture/data.md, the one list every database factory checks against.
export const ALL_TABLES = [
  'catalogue_book',
  'catalogue_book_instance',
  'catalogue_outbox',
  'patrons',
  'patron_holds',
  'patron_overdue_checkouts',
  'books',
  'dailysheet_holds',
  'dailysheet_checkouts',
  'lending_outbox',
  'lending_receipts',
  'lending_dead_letters',
] as const
