import service from './compute-service.js';
import { startServer } from './start.js';

// Keep the portable app and pool configuration identical to the Docker entry.
const inputs = service.input();
startServer(service.load().db.url, service.port(), {
  origin: 'https://app.energy-stark.com',
  clientId: inputs.clientId,
  clientSecret: inputs.clientSecret.expose(),
  sessionSecret: inputs.sessionSecret.expose(),
  bootstrapEmail: inputs.bootstrapEmail.expose(),
  sheetsServiceAccount: inputs.sheetsServiceAccount.expose(),
});
