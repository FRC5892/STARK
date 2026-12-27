import { appRoot } from '@prisma/composer';
import { variable } from '@prisma/composer-prisma-cloud';
import { postgres } from '@prisma/composer-prisma-cloud/orm';
import web, { studentContract } from './apps/server/src/compute-service.ts';

export default appRoot('majestic-lime-chipmunk', ({ provision }) => {
  const db = provision(postgres({
    name: 'database',
    contract: studentContract,
    config: './prisma.config.ts',
    targetRef: '@contract',
  }));
  const clientId = provision(variable({ name: 'GOOGLE_CLIENT_ID' }));
  const clientSecret = provision(variable.secret({ name: 'GOOGLE_CLIENT_SECRET' }));
  const sessionSecret = provision(variable.secret({ name: 'STARK_SESSION_SECRET' }));
  const bootstrapEmail = provision(variable.secret({ name: 'STARK_BOOTSTRAP_EMAIL' }));
  const sheetsServiceAccount = provision(variable.secret({ name: 'GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON' }));
  provision(web, { id: 'web', deps: { db }, input: { clientId, clientSecret, sessionSecret, bootstrapEmail, sheetsServiceAccount } });
});
