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
        return deps.filter(
          (dep) =>
            !dep.includes('ProjectDocsDrawer') &&
            !dep.includes('workbench-deep') &&
            !dep.includes('warroom-stage') &&
            !dep.includes('CommandPalette')
        );
      },
    },
    rollupOptions: {
      output: {
        manualChunks(rawId) {
          const id = rawId.split('\\').join('/');
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('vite/preload-helper')
          ) {
            return 'react-vendor';
          }
          if (
            id.includes('/src/components/Icons') ||
            id.includes('/src/data/seedData') ||
            id.includes('/src/i18n/translations') ||
            id.includes('/src/engines/rbacEngine') ||
            id.includes('/src/engines/studioMotion') ||
            id.includes('/src/engines/auditLedgerEngine') ||
            id.includes('/src/engines/cryptoUtil') ||
            id.includes('/src/engines/multiTabSyncEngine') ||
            id.includes('/src/engines/undoStackEngine') ||
            id.includes('/src/engines/webhookDlqEngine') ||
            id.includes('/src/engines/webhookCryptoEngine')
          ) {
            return 'app-core';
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
            id.includes('/src/components/PermissionGuard') ||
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
            id.includes('/src/engines/warroomAudioFoley') ||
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
