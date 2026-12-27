import { router } from 'expo-router';

import { RecoveryScreen } from '@/components/recovery-screen';
import type { FoundationalBootstrapStage } from '@/bootstrap/run-bootstrap';

export interface BootstrapRecoveryProps {
  stage?: Exclude<FoundationalBootstrapStage, 'database'>;
  error?: Error | null;
  onRetry?: () => void;
}

const STEPS = [
  'Tap Retry below — transient initialization failures often clear immediately.',
  'If retry keeps failing, close and reopen the app.',
  'Your saved data is stored safely on device; nothing is deleted by this error.',
];

const STAGE_COPY: Record<Exclude<FoundationalBootstrapStage, 'database'>, { title: string; message: string }> = {
  'catalog-registry': {
    title: 'Games Unavailable',
    message:
      'The game catalog could not be initialized, so training games cannot be started safely. Retry to finish setting up the catalog.',
  },
  progression: {
    title: 'Progress Unavailable',
    message:
      'Your training progress could not be initialized, so sessions cannot be recorded safely. Retry to reconnect to your progression data.',
  },
};

export default function BootstrapRecovery({
  stage = 'catalog-registry',
  error = null,
  onRetry,
}: BootstrapRecoveryProps) {
  const routeOnly = !onRetry;
  const copy = routeOnly
    ? { title: 'Ready to Train', message: 'No startup issue is active. Return to Home to continue training.' }
    : STAGE_COPY[stage] ?? STAGE_COPY['catalog-registry'];
  return (
    <RecoveryScreen
      testIDPrefix="bootstrap-recovery"
      title={copy.title}
      message={copy.message}
      steps={routeOnly ? [] : STEPS}
      detail={error ? error.message : null}
      retryLabel={routeOnly ? 'Go to Home' : 'Retry'}
      retryAccessibilityLabel={routeOnly ? 'Go to Home' : 'Retry app initialization'}
      retryHint={routeOnly ? 'Opens the training Home screen' : 'Re-attempts the initialization stage that failed'}
      onRetry={onRetry ?? (() => router.replace('/'))}
    />
  );
}
