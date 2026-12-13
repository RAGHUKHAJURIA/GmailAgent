import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;
export class TransactionRepository {
  constructor(private db: Db) {}
  run<T>(fn: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(fn, { timeout: 10000 });
  }
  async ready() {
    await this.db.$queryRaw`SELECT 1`;
  }
}
// All workflow mutations lock user, then conversation, in this order.
export async function lockUser(tx: Tx, userId: string) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
}
export async function lockConversation(tx: Tx, id: string, userId: string) {
  await lockUser(tx, userId);
  await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id=${id}::uuid AND "userId"=${userId}::uuid FOR UPDATE`;
}
