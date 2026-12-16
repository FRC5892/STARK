import service from './compute-service.js';
import { startServer } from './start.js';

// Keep the portable app and pool configuration identical to the Docker entry.
startServer(service.load().db.url, service.port());
