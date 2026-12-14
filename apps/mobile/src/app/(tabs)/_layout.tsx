/**
 * Tabs layout — renders the SparkMind Wonderland primary experience.
 *
 * Preserves Expo Router's outer stack (`src/app/_layout.tsx`) so
 * `router.push('/game/' + id)` launches all real games seamlessly.
 */

import { SparkFXProvider } from '@/reboot/fx';
import { WonderShell } from '@/reboot/screens/WonderShell';
import { WonderThemeProvider } from '@/reboot/theme';

export default function TabsLayout() {
  return (
    <WonderThemeProvider>
      <SparkFXProvider>
        <WonderShell />
      </SparkFXProvider>
    </WonderThemeProvider>
  );
}
