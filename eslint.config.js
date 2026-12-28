import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['**/dist/**','**/prisma/contract.d.ts','migrations/snapshots/**','**/node_modules/**','playwright-report/**','test-results/**','.prisma-composer/**','.alchemy/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['apps/server/src/**/*.{ts,tsx}'],
    ignores: ['apps/server/src/sheets-publisher.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{
        group: ['**/sheets-publisher-transport','**/sheets-publisher-transport.*'],
        message: 'Use the synthetic fixture or the audience-checked publisher entry point.'
      }] }],
    },
  },
  {
    files: ['apps/admin/src/**/*.{ts,tsx}'],
    ignores: ['apps/admin/src/admin-dialog.tsx'],
    rules: {
      'no-restricted-imports': ['error', { paths: [
        { name: '@radix-ui/themes', importNames: ['Dialog', 'AlertDialog'], message: 'Use the shared AdminDialog or AdminConfirmationDialog.' },
        { name: '@radix-ui/react-dialog', message: 'Use the shared AdminDialog.' },
        { name: '@radix-ui/react-alert-dialog', message: 'Use the shared AdminConfirmationDialog.' },
      ] }],
    },
  },
);
