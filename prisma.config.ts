import "dotenv/config";
import {
  defineConfig,
  postgres17,
  postgresDriver,
} from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";

const databaseUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

export default definePrismaConfig({
  // pnpm links the version-matched skill into .agents/skills.
  skills: { check: false },
  orm: defineConfig({
    contract: {
      path: "prisma/contract.prisma",
      requiredCapabilities: [...postgres17, ...postgresDriver],
    },
    output: "prisma",
    db: { connection: databaseUrl },
  }),
});
