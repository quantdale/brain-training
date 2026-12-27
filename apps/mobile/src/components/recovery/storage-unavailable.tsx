import { router } from 'expo-router';

import { RecoveryScreen } from '@/components/recovery-screen';

export interface StorageUnavailableProps {
  error?: Error | null;
  onRetry?: () => void;
}

const STEPS = [
  'Tap Retry below — transient open failures often clear immediately.',
  'If retry keeps failing, close and reopen the app.',
  'Your data is stored safely on device; nothing is deleted by this error.',
];

export default function StorageUnavailable({ error = null, onRetry }: StorageUnavailableProps = {}) {
  const routeOnly = !onRetry;
  return (
    <RecoveryScreen
      testIDPrefix="storage-unavailable"
      title={routeOnly ? 'Ready to Train' : 'Storage Unavailable'}
      message={routeOnly
        ? 'No startup issue is active. Return to Home to continue training.'
        : 'Your local data store could not be opened. Until this is resolved, progress cannot be saved. Your data is not lost — retry to reconnect to the local store.'}
      steps={routeOnly ? [] : STEPS}
      detail={error ? error.message : null}
      retryLabel={routeOnly ? 'Go to Home' : 'Retry'}
      retryAccessibilityLabel={routeOnly ? 'Go to Home' : 'Retry opening the local data store'}
      retryHint={routeOnly ? 'Opens the training Home screen' : 'Re-attempts the storage initialization that failed'}
      onRetry={onRetry ?? (() => router.replace('/'))}
    />
  );
}
