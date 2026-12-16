import node from '@prisma/composer/node';
import { compute } from '@prisma/composer-prisma-cloud';
import { dataContract, postgres } from '@prisma/composer-prisma-cloud/orm';
import type { Contract } from './prisma/contract.js';
import contractJson from './prisma/contract.json' with { type: 'json' };

export const studentContract = dataContract<Contract>(contractJson);

export default compute({
  name: 'web',
  deps: { db: postgres(studentContract) },
  build: node({
    module: import.meta.url,
    dir: '../dist',
    entry: 'compute-entry.js',
    dependencies: 'external',
  }),
});
