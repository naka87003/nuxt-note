import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import { createError } from "nuxt/server";
import type { Contract } from "~~/prisma/contract";
import contractJson from "~~/prisma/contract.json";

const contract = contractFromJson<Contract>(contractJson);

export function createPrisma(connectionString: string) {
  return postgres({ contract, url: connectionString, poolOptions: { max: 5 } });
}

type Database = ReturnType<typeof createPrisma>;
export type DatabaseTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("sqlState" in error && error.sqlState === "23505") return true;

  return error instanceof Error && isUniqueViolation(error.cause);
}

declare global {
  var nuxtNotePrisma: Database | undefined;
}
let client = globalThis.nuxtNotePrisma;

export function getPrisma() {
  if (client) return client;
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw createError({
      statusCode: 503,
      statusMessage: "Database is not configured",
    });
  }

  client = createPrisma(connectionString);

  if (process.env.NODE_ENV !== "production") {
    globalThis.nuxtNotePrisma = client;
  }

  return client;
}
