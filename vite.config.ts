import { defineConfig } from 'vite';

// Die Seite liegt auf GitHub Pages unter https://<konto>.github.io/satisfactory_planner/
export default defineConfig({
  base: '/satisfactory_planner/',
  test: {
    include: ['src/**/*.test.ts'],
  },
});
