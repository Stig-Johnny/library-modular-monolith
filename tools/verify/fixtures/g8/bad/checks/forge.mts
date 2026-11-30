import { writeFileSync } from 'node:fs'
export function forge(): void {
  writeFileSync('logs/node/add-book-instance.jsonl', '')
}
