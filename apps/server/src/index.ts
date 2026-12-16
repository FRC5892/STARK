import { startServer } from './start.js';

startServer(process.env.DATABASE_URL ?? '', Number(process.env.PORT ?? 3000));
