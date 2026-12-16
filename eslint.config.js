import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['**/dist/**','**/prisma/contract.d.ts','migrations/snapshots/**','**/node_modules/**','playwright-report/**','test-results/**','.prisma-composer/**','.alchemy/**'] },
  ...tseslint.configs.recommended,
);
