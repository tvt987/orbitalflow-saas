import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    sourcemap: false,
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor';
          }
          if (id.includes('/src/components/WarRoomLiveStage')) {
            return 'module-warroom';
          }
          if (id.includes('/src/components/SprintBoardGanttView')) {
            return 'module-sprint';
          }
          if (id.includes('/src/components/MonteCarloForecastView')) {
            return 'module-forecast';
          }
          if (id.includes('/src/engines/featureFlagsEngine') || id.includes('/src/components/FeatureFlagsExperimentLab')) {
            return 'module-flags-ab';
          }
          if (id.includes('/src/components/WebhookDlqConsole')) {
            return 'module-webhook-dlq';
          }
          if (id.includes('/src/engines/warRoomLiveEngine')) {
            return 'module-warroom-engine';
          }
          if (id.includes('/src/engines/')) {
            return 'engines';
          }
          if (id.includes('/src/components/BillingUsageView')) {
            return 'module-billing';
          }
          if (id.includes('/src/components/ApiWebhooksView')) {
            return 'module-webhooks';
          }
          if (id.includes('/src/components/RbacAuditView')) {
            return 'module-audit';
          }
          if (id.includes('/src/components/ArchitectureProofView')) {
            return 'module-architecture';
          }
          if (id.includes('/src/components/IssueDetailDrawer')) {
            return 'module-issue-drawer';
          }
          return undefined;
        },
      },
    },
  },
});
