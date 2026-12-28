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
  {
    files: ['apps/admin/src/**/*.{ts,tsx}'],
    ignores: ['apps/admin/src/admin-controls.tsx'],
    rules: {
      'no-restricted-syntax': ['error',{
        selector: "JSXOpeningElement[name.type='JSXMemberExpression'][name.object.name='Table'][name.property.name='Root']",
        message: 'Use AdminDataTable for shared table size, surface and accessible caption.',
      },{
        selector: "JSXOpeningElement[name.type='JSXMemberExpression'][name.object.name=/^(TextField|Select)$/][name.property.name='Root']",
        message: 'Use shared AdminTextField, AdminSelectField or a shared student field.',
      }],
    },
  },
  {
    files: ['apps/enrollment/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error',{
        selector: "JSXOpeningElement[name.type='JSXMemberExpression'][name.object.name=/^(TextField|Select)$/][name.property.name='Root']",
        message: 'Use the shared Radix form or student field components.',
      }],
    },
  },
);
