import {
  createTransaction,
  MemoryOutbox,
  MemoryReceiptStore,
} from '../support/memory.ts'
import {
  outboxContract,
  receiptContract,
  transactionContract,
} from '../support/port-contracts.ts'

outboxContract('MemoryOutbox', () => new MemoryOutbox())

receiptContract('MemoryReceiptStore', () => new MemoryReceiptStore())

transactionContract('memory transaction', () => {
  const outbox = new MemoryOutbox()
  const receipts = new MemoryReceiptStore()
  return {
    transaction: createTransaction(outbox, receipts),
    outbox,
    receipts,
  }
})
