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
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter((dep) => !dep.includes('workbench-deep'));
      },
    },
    rollupOptions: {
      output: {
        manualChunks(rawId) {
          const id = rawId.split('\\').join('/');
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (
            id.includes('/src/components/CoupledWorkbenchSection') ||
            id.includes('/src/components/SprintBoardGanttView') ||
            id.includes('/src/components/MonteCarloForecastView') ||
            id.includes('/src/components/FeatureFlagsExperimentLab') ||
            id.includes('/src/components/BillingUsageView') ||
            id.includes('/src/components/WebhookDlqConsole') ||
            id.includes('/src/components/ApiWebhooksView') ||
            id.includes('/src/components/RbacAuditView') ||
            id.includes('/src/components/ArchitectureProofView') ||
            id.includes('/src/components/IssueDetailDrawer') ||
            id.includes('/src/engines/billingMeterEngine') ||
            id.includes('/src/engines/featureFlagsEngine') ||
            id.includes('/src/engines/markdownParser')
          ) {
            return 'workbench-deep';
          }
          if (
            id.includes('/src/components/WarRoomLiveStage') ||
            id.includes('/src/components/warRoomLivingWorldRenderer') ||
            id.includes('/src/engines/warRoomLiveEngine') ||
            id.includes('/src/engines/warRoomLivingWorldEngine') ||
            id.includes('/src/engines/sprintGanttEngine') ||
            id.includes('/src/engines/monteCarloSprintEngine')
          ) {
            return 'warroom-stage';
          }
          return undefined;
        },
      },
    },
  },
});
