import { definePrismaConfig } from 'prisma/config';
import { defineConfig, postgres17, postgresDriver } from '@prisma/orm-postgres/config';

export default definePrismaConfig({
  orm: defineConfig({
    contract: {
      path: './apps/server/src/prisma/contract.prisma',
      requiredCapabilities: [...postgres17, ...postgresDriver],
    },
    db: { connection: process.env.DIRECT_URL ?? process.env.DATABASE_URL },
  }),
});
