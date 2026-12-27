import node from '@prisma/composer/node';
import { field, secretString } from '@prisma/composer/zod';
import { z } from 'zod';
import { compute } from '@prisma/composer-prisma-cloud';
import { dataContract, postgres } from '@prisma/composer-prisma-cloud/orm';
import type { Contract } from './prisma/contract.js';
import contractJson from './prisma/contract.json' with { type: 'json' };

export const studentContract = dataContract<Contract>(contractJson);

export default compute({
  name: 'web',
  deps: { db: postgres(studentContract) },
  input: z.object({
    clientId: field(z.string().min(1)),
    clientSecret: secretString(),
    sessionSecret: secretString(),
    bootstrapEmail: secretString(),
    sheetsServiceAccount: secretString(),
  }),
  build: node({
    module: import.meta.url,
    dir: '../dist',
    entry: 'compute-entry.js',
    dependencies: 'external',
  }),
});
