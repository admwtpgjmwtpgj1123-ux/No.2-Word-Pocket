import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core';
export const documents = sqliteTable('sync_documents', {
  userId: text('user_id').primaryKey(),
  revision: integer('revision').notNull().default(0),
  state: text('state').notNull(),
  transaction: text('last_transaction').notNull().default(''),
});
export const receipts = sqliteTable('sync_receipts', {
  userId: text('user_id').notNull(),
  operationId: text('operation_id').notNull(),
  outcome: text('outcome').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.operationId] })]);
