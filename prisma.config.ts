import { defineConfig as defineDeployConfig } from '@prisma/composer/config';
import { nodeBuild } from '@prisma/composer/node/control';
import { prismaCloud, prismaState } from '@prisma/composer-prisma-cloud/control';
import { definePrismaConfig } from 'prisma/config';
import { defineConfig, postgres17, postgresDriver } from '@prisma/orm-postgres/config';

export default definePrismaConfig({
  deploy: defineDeployConfig({
    entry: './module.ts',
    extensions: [nodeBuild(), prismaCloud()],
    state: prismaState(),
  }),
  orm: defineConfig({
    contract: {
      path: './apps/server/src/prisma/contract.prisma',
      requiredCapabilities: [...postgres17, ...postgresDriver],
    },
    db: { connection: process.env.DIRECT_URL ?? process.env.DATABASE_URL },
  }),
});
