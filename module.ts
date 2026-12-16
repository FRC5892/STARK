import { appRoot } from '@prisma/composer';
import { postgres } from '@prisma/composer-prisma-cloud/orm';
import web, { studentContract } from './apps/server/src/compute-service.ts';

export default appRoot('stark', ({ provision }) => {
  const db = provision(postgres({
    name: 'database',
    contract: studentContract,
    config: './prisma.config.ts',
    targetRef: '@contract',
  }));
  provision(web, { id: 'web', deps: { db } });
});
