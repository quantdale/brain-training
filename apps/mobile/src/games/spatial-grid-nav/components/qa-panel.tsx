import { GameButton, QaPanelShell } from '@/components/game-ui';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';

export interface QaPanelProps {
  onForceWin: () => void;
  onForceLose: () => void;
  onForceTimeout?: () => void;
}

export function QaPanel({ onForceWin, onForceLose, onForceTimeout }: QaPanelProps) {
  return (
    <QaPanelShell
      gameId={GAME_ID}
      onForceWin={onForceWin}
      onForceLose={onForceLose}
      extraActions={
        onForceTimeout !== undefined ? (
          <GameButton
            small
            variant="secondary"
            testID={testId(GAME_ID, 'qa-force-timeout')}
            label="Force timeout"
            onPress={onForceTimeout}
          />
        ) : null
      }
    />
  );
}
