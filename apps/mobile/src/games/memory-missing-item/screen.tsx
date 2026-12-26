/**
 * Vanished Relic (`memory-missing-item`) — Courtyard Visual Change-Detection screen.
 *
 * Kim's Game / visual working-memory recall:
 *  - Warm stoneware courtyard tray displaying 5–10 colorblind-safe sculpted SVG relics.
 *  - Countdown study bar + "Ready Now" skip control.
 *  - 450ms velvet curtain veil (via `useGameTimeout`) blocking raw motion/afterimage cues.
 *  - Reopened tray with `itemCount - 1` relics (shuffled on Normal/Hard/Expert/Adaptive 2+)
 *    above 4 tactile choice buttons (`minHeight: 54`) mixing off-tray and on-tray distractors.
 *  - Emerald/coral reveal badge before advancing, full pause safety, interactive tutorial,
 *    dev-only QA hooks, and atomic session persistence with live adaptive `challengeRating`.
 */
import {
  Check,
  Eye,
  EyeOff,
  Flame,
  Shuffle,
  Sparkles,
  Timer,
  X,
  Zap,
} from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Rect } from 'react-native-svg';

import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameSession,
  useGameTimeout,
  type GameHostView,
} from '@/components/game-host';
import {
  persistStudioGameSession,
  type StudioSessionPersistence,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { ThemedText } from '@/components/themed-text';
import { useSafeBack } from '@/components/ui';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  parseGameDefinitionJson,
  systemClock,
  testId,
  type Clock,
  type GameScreenProps,
} from '@/sdk';

import {
  CURTAIN_MS,
  FEEDBACK_BEAT_MS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialVanishedRelicState,
  getRelicMeta,
  vanishedRelicReducer,
  type RelicId,
  type RelicRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const PRIMARY_BUTTON_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 48);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface VanishedRelicScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * 12 distinct sculpted SVG relics inside a 36×36 viewBox.
 * Every silhouette is unmistakably distinct independent of color.
 */
function RelicSvg({
  relicId,
  color,
  size,
}: {
  relicId: RelicId;
  color: string;
  size: number;
}) {
  switch (relicId) {
    case 'crown':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Polygon
            points="5,26.5 7.5,12.5 14,18 18,9 22,18 28.5,12.5 31,26.5"
            fill={color}
          />
          <Rect x={6.2} y={27.6} width={23.6} height={3.6} rx={1.6} fill={color} />
          <Circle cx={18} cy={6.8} r={2.2} fill={color} />
          <Circle cx={7.2} cy={10.2} r={1.8} fill={color} />
          <Circle cx={28.8} cy={10.2} r={1.8} fill={color} />
          <Circle cx={18} cy={22} r={2} fill="#FFFFFF" opacity={0.62} />
        </Svg>
      );
    case 'key':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={12} cy={18} r={6.6} fill="none" stroke={color} strokeWidth={3.2} />
          <Circle cx={12} cy={18} r={2.2} fill={color} />
          <Rect x={18} y={16.3} width={13.5} height={3.4} rx={1.6} fill={color} />
          <Rect x={24} y={19.5} width={2.8} height={5.2} rx={1} fill={color} />
          <Rect x={28.2} y={19.5} width={2.8} height={3.8} rx={1} fill={color} />
        </Svg>
      );
    case 'lantern':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Path
            d="M 14 7.5 C 14 4.8 22 4.8 22 7.5"
            fill="none"
            stroke={color}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <Rect x={11.5} y={7.6} width={13} height={3} rx={1.5} fill={color} />
          <Rect x={9.5} y={11.2} width={17} height={14.8} rx={6.5} fill={color} />
          <Ellipse cx={18} cy={18.6} rx={3.6} ry={5} fill="#FFFFFF" opacity={0.55} />
          <Rect x={12.5} y={26.4} width={11} height={2.8} rx={1.4} fill={color} />
          <Line x1={18} y1={29.2} x2={18} y2={32.6} stroke={color} strokeWidth={2.4} strokeLinecap="round" />
        </Svg>
      );
    case 'shell':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Path
            d="M 6.2 21.8 C 5.6 12.6 11.2 6.8 18 6.8 C 24.8 6.8 30.4 12.6 29.8 21.8 L 24 27.6 L 12 27.6 Z"
            fill={color}
          />
          <Rect x={11.6} y={27.4} width={12.8} height={3.2} rx={1.6} fill={color} />
          <G stroke="#FFFFFF" strokeWidth={1.7} strokeLinecap="round" opacity={0.62}>
            <Line x1={18} y1={9.4} x2={18} y2={25.4} />
            <Line x1={12.4} y1={11.4} x2={15.2} y2={25.4} />
            <Line x1={23.6} y1={11.4} x2={20.8} y2={25.4} />
          </G>
        </Svg>
      );
    case 'leaf':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Path
            d="M 28.8 6.8 C 16.2 6.8 8.2 14.2 8.2 25.4 C 8.2 27.2 8.6 28.4 9.2 29.2 C 19.8 29.2 28.8 21.8 28.8 6.8 Z"
            fill={color}
          />
          <Path
            d="M 7.2 30.8 L 23.2 14.8"
            stroke="#FFFFFF"
            strokeWidth={2.2}
            strokeLinecap="round"
            opacity={0.72}
          />
          <Path
            d="M 14.8 23.2 L 14.8 17.5 M 18.6 19.4 L 23.8 19.4"
            stroke="#FFFFFF"
            strokeWidth={1.7}
            strokeLinecap="round"
            opacity={0.62}
          />
        </Svg>
      );
    case 'hourglass':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Rect x={9} y={5} width={18} height={3.2} rx={1.5} fill={color} />
          <Rect x={9} y={27.8} width={18} height={3.2} rx={1.5} fill={color} />
          <Path
            d="M 11.4 8.2 L 24.6 8.2 C 24.6 13.8 20.5 16.6 18 18 C 15.5 16.6 11.4 13.8 11.4 8.2 Z"
            fill={color}
            opacity={0.85}
          />
          <Path
            d="M 11.4 27.8 L 24.6 27.8 C 24.6 22.2 20.5 19.4 18 18 C 15.5 19.4 11.4 22.2 11.4 27.8 Z"
            fill={color}
          />
          <Polygon points="14.2,11.2 21.8,11.2 18,15.4" fill="#FFFFFF" opacity={0.48} />
          <Polygon points="13.8,26 22.2,26 18,22.2" fill="#FFFFFF" opacity={0.38} />
        </Svg>
      );
    case 'bell':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={18} cy={6.2} r={2.4} fill={color} />
          <Path
            d="M 18 8.4 C 11.8 8.4 9.6 13.2 9.6 19.2 L 7.2 24.4 C 6.8 25.3 7.4 26.2 8.4 26.2 L 27.6 26.2 C 28.6 26.2 29.2 25.3 28.8 24.4 L 26.4 19.2 C 26.4 13.2 24.2 8.4 18 8.4 Z"
            fill={color}
          />
          <Circle cx={18} cy={29.6} r={3.2} fill={color} />
          <Rect x={12} y={21.8} width={12} height={2} rx={1} fill="#FFFFFF" opacity={0.45} />
        </Svg>
      );
    case 'feather':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Path
            d="M 29.2 6.2 C 21.5 6.4 13.8 11.8 10.6 20.6 L 14 20.2 L 11.4 23.6 C 14.8 24.8 21.6 23.2 26.2 17.6 L 22.2 17.4 L 27.4 14 C 28.8 11.4 29.4 8.6 29.2 6.2 Z"
            fill={color}
          />
          <Path
            d="M 7.2 30.6 C 11.2 24.6 17.6 17.6 26.4 10.2"
            stroke={color}
            strokeWidth={2.4}
            strokeLinecap="round"
          />
          <Path
            d="M 12.6 24.8 L 25.4 11.4"
            stroke="#FFFFFF"
            strokeWidth={1.6}
            strokeLinecap="round"
            opacity={0.62}
          />
        </Svg>
      );
    case 'compass':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={18} cy={18} r={12.8} fill="none" stroke={color} strokeWidth={2.6} />
          <Polygon points="18,6.6 22.2,18 18,29.4 13.8,18" fill={color} />
          <Polygon points="6.6,18 18,14.5 29.4,18 18,21.5" fill={color} opacity={0.45} />
          <Circle cx={18} cy={18} r={2.6} fill="#FFFFFF" />
        </Svg>
      );
    case 'chalice':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Path
            d="M 9.6 6.8 L 26.4 6.8 L 25.2 15.2 C 24.6 19.6 21.8 22 18 22 C 14.2 22 11.4 19.6 10.8 15.2 Z"
            fill={color}
          />
          <Rect x={16.2} y={21.4} width={3.6} height={6.6} fill={color} />
          <Rect x={11.2} y={27.4} width={13.6} height={3.4} rx={1.6} fill={color} />
          <Rect x={12.4} y={9.6} width={11.2} height={2.2} rx={1.1} fill="#FFFFFF" opacity={0.48} />
        </Svg>
      );
    case 'gem':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Polygon points="11.5,6.4 24.5,6.4 31,14.4 18,30.6 5,14.4" fill={color} />
          <Polygon points="11.5,6.4 24.5,6.4 22.5,14.4 13.5,14.4" fill="#FFFFFF" opacity={0.34} />
          <Polygon points="13.5,14.4 22.5,14.4 18,30.6" fill="#FFFFFF" opacity={0.18} />
          <Line x1={5} y1={14.4} x2={31} y2={14.4} stroke="#FFFFFF" strokeWidth={1.5} opacity={0.58} />
        </Svg>
      );
    case 'scroll':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Rect x={9.2} y={8.8} width={17.6} height={18.4} rx={2.5} fill={color} />
          <Rect x={6.4} y={6.2} width={23.2} height={4.4} rx={2.2} fill={color} />
          <Rect x={6.4} y={25.4} width={23.2} height={4.4} rx={2.2} fill={color} />
          <G stroke="#FFFFFF" strokeWidth={1.9} strokeLinecap="round" opacity={0.68}>
            <Line x1={13} y1={14.4} x2={23} y2={14.4} />
            <Line x1={13} y1={18.2} x2={23} y2={18.2} />
            <Line x1={13} y1={22} x2={19.5} y2={22} />
          </G>
        </Svg>
      );
  }
}

/** Split `n` relics into balanced rows capped at 4 columns for mobile clarity. */
function splitIntoTrayRows(items: readonly RelicId[]): readonly (readonly RelicId[])[] {
  const n = items.length;
  if (n <= 4) {
    return n === 4 ? [items.slice(0, 2), items.slice(2, 4)] : [items];
  }
  if (n === 5) return [items.slice(0, 3), items.slice(3, 5)];
  if (n === 6) return [items.slice(0, 3), items.slice(3, 6)];
  if (n === 7) return [items.slice(0, 4), items.slice(4, 7)];
  if (n === 8) return [items.slice(0, 4), items.slice(4, 8)];
  if (n === 9) return [items.slice(0, 3), items.slice(3, 6), items.slice(6, 9)];
  return [items.slice(0, 4), items.slice(4, 7), items.slice(7, 10)];
}

function RelicTrayTile({
  relicId,
  compact,
  t,
  tileTestID,
}: {
  relicId: RelicId;
  compact: boolean;
  t: BrioTheme;
  tileTestID: string;
}) {
  const meta = getRelicMeta(relicId);
  const symbolColor = t.dark ? meta.darkColor : meta.lightColor;
  const symbolTint = t.dark ? meta.darkBg : meta.lightBg;

  return (
    <View
      testID={tileTestID}
      accessible
      accessibilityLabel={meta.label}
      style={[
        styles.trayTile,
        compact ? styles.trayTileCompact : null,
        {
          backgroundColor: t.dark ? '#1C264F' : '#FFFDF9',
          borderColor: hexAlpha(symbolColor, t.dark ? 0.56 : 0.42),
          borderBottomColor: hexAlpha(symbolColor, t.dark ? 0.42 : 0.3),
        },
      ]}>
      <View
        style={[
          styles.trayMedallion,
          compact ? styles.trayMedallionCompact : null,
          { backgroundColor: symbolTint },
        ]}>
        <RelicSvg relicId={relicId} color={symbolColor} size={compact ? 26 : 32} />
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.trayLabel,
          compact ? styles.trayLabelCompact : null,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {meta.label}
      </Text>
    </View>
  );
}

type ChoiceVisualState = 'idle' | 'correct' | 'wrong' | 'dimmed';

function RelicChoiceButton({
  relicId,
  visualState,
  disabled,
  reducedMotion,
  onPress,
  choiceTestID,
  t,
}: {
  relicId: RelicId;
  visualState: ChoiceVisualState;
  disabled: boolean;
  reducedMotion: boolean;
  onPress: () => void;
  choiceTestID: string;
  t: BrioTheme;
}) {
  const meta = getRelicMeta(relicId);
  const symbolColor = t.dark ? meta.darkColor : meta.lightColor;
  const symbolTint = t.dark ? meta.darkBg : meta.lightBg;
  const [scaleAnim] = useState(() => new Animated.Value(1));

  const palette = useMemo(() => {
    if (visualState === 'correct') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        text: t.mintText,
        opacity: 1,
      };
    }
    if (visualState === 'wrong') {
      return {
        bg: t.coralSoft,
        border: t.coral,
        lip: t.coralLip,
        text: t.coralText,
        opacity: 1,
      };
    }
    if (visualState === 'dimmed') {
      return {
        bg: t.surfaceAlt,
        border: t.border,
        lip: t.border,
        text: t.inkMuted,
        opacity: 0.55,
      };
    }
    return {
      bg: t.dark ? '#1B2550' : '#FFFDF9',
      border: hexAlpha(symbolColor, t.dark ? 0.55 : 0.42),
      lip: t.dark ? '#0B122C' : '#C9B192',
      text: t.ink,
      opacity: 1,
    };
  }, [symbolColor, t, visualState]);

  return (
    <Pressable
      testID={choiceTestID}
      accessibilityRole="button"
      accessibilityLabel={`Choose ${meta.label} as the vanished relic`}
      accessibilityState={{
        disabled,
        selected: visualState === 'correct' || visualState === 'wrong',
      }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 0.96,
          stiffness: 500,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 1,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={onPress}
      style={styles.choicePressable}>
      <Animated.View
        style={[
          styles.choiceSurface,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            opacity: palette.opacity,
            transform: [{ scale: scaleAnim }],
          },
        ]}>
        <View
          style={[
            styles.choiceMedallion,
            {
              backgroundColor:
                visualState === 'correct'
                  ? hexAlpha(t.mint, 0.16)
                  : visualState === 'wrong'
                    ? hexAlpha(t.coral, 0.16)
                    : symbolTint,
            },
          ]}>
          <RelicSvg relicId={relicId} color={symbolColor} size={26} />
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.choiceLabel,
            { color: palette.text, fontFamily: BrioFonts.display },
          ]}>
          {meta.label}
        </Text>
        {visualState === 'correct' ? (
          <View
            style={[
              styles.choiceStatusBadge,
              { backgroundColor: t.mint, pointerEvents: 'none' },
            ]}>
            <Check size={12} color="#FFFFFF" strokeWidth={3} />
          </View>
        ) : visualState === 'wrong' ? (
          <View
            style={[
              styles.choiceStatusBadge,
              { backgroundColor: t.coral, pointerEvents: 'none' },
            ]}>
            <X size={12} color="#FFFFFF" strokeWidth={3} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

const TUTORIAL_STUDY_ITEMS: readonly RelicId[] = Object.freeze([
  'crown',
  'lantern',
  'leaf',
  'chalice',
]);
const TUTORIAL_VANISHED: RelicId = 'lantern';
const TUTORIAL_RECALL_ITEMS: readonly RelicId[] = Object.freeze([
  'leaf',
  'crown',
  'chalice',
]);
const TUTORIAL_CHOICES: readonly RelicId[] = Object.freeze([
  'lantern',
  'key',
  'crown',
  'gem',
]);

/**
 * Interactive guided tutorial inside `<TutorialFrame>`:
 * 4 sculpted relics on a tray -> drop curtain so 1 vanishes -> pick vanished relic.
 */
function VanishedRelicTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  reducedMotion: boolean;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<'study' | 'recall' | 'done'>('study');
  const [wrongPick, setWrongPick] = useState<RelicId | null>(null);

  const handleDropCurtain = useCallback(() => {
    setStep('recall');
    setWrongPick(null);
    liveAudioHaptics.feedback('tap');
  }, []);

  const handleTutorialChoice = useCallback(
    (relicId: RelicId) => {
      if (step !== 'recall') return;
      if (relicId === TUTORIAL_VANISHED) {
        setWrongPick(null);
        setStep('done');
        liveAudioHaptics.feedback('success');
      } else {
        setWrongPick(relicId);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [step],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (step === 'done') {
      return {
        status: 'correct',
        message: 'Lantern vanished! In real rounds a brief velvet curtain drops and remaining relics may shuffle.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (wrongPick !== null) {
      const pickedLabel = getRelicMeta(wrongPick).label;
      return {
        status: 'wrong',
        message: `${pickedLabel} did not vanish — spot the relic that was on the first tray and is now gone.`,
      };
    }
    return null;
  }, [onComplete, step, wrongPick]);

  const visibleTrayItems = step === 'study' ? TUTORIAL_STUDY_ITEMS : TUTORIAL_RECALL_ITEMS;
  const trayRows = splitIntoTrayRows(visibleTrayItems);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {step === 'study'
          ? 'Study these 4 courtyard relics, then drop the curtain.'
          : 'One relic vanished after the curtain lifted. Pick which one!'}
      </Text>

      <View
        testID={testId(GAME_ID, 'tutorial-tray')}
        style={[
          styles.tutorialTray,
          {
            backgroundColor: t.dark ? 'rgba(14, 21, 52, 0.78)' : '#EFE1CE',
            borderColor: t.border,
          },
        ]}>
        {trayRows.map((row, rowIdx) => (
          <View key={`tut-row-${rowIdx}`} style={styles.trayRow}>
            {row.map((relicId) => (
              <RelicTrayTile
                key={relicId}
                relicId={relicId}
                compact={false}
                t={t}
                tileTestID={testId(GAME_ID, 'tutorial-item', relicId)}
              />
            ))}
          </View>
        ))}
      </View>

      {step === 'study' ? (
        <Pressable
          testID={testId(GAME_ID, 'tutorial-drop-curtain')}
          accessibilityRole="button"
          accessibilityLabel="Drop Curtain to hide one relic"
          onPress={handleDropCurtain}
          style={({ pressed }) => [
            styles.readyButton,
            {
              backgroundColor: pressed ? t.amberLip : t.amber,
              borderBottomColor: t.amberLip,
            },
          ]}>
          <EyeOff size={16} color={t.amberOn} strokeWidth={2.5} />
          <Text
            style={[
              styles.readyButtonText,
              { color: t.amberOn, fontFamily: BrioFonts.display },
            ]}>
            Drop Curtain
          </Text>
        </Pressable>
      ) : (
        <View testID={testId(GAME_ID, 'tutorial-choices')} style={styles.choicesGrid}>
          {[0, 2].map((startIdx) => (
            <View key={`tut-choice-row-${startIdx}`} style={styles.choicesRow}>
              {TUTORIAL_CHOICES.slice(startIdx, startIdx + 2).map((relicId) => {
                const visualState: ChoiceVisualState =
                  step === 'done'
                    ? relicId === TUTORIAL_VANISHED
                      ? 'correct'
                      : 'dimmed'
                    : wrongPick === relicId
                      ? 'wrong'
                      : 'idle';
                return (
                  <RelicChoiceButton
                    key={relicId}
                    relicId={relicId}
                    visualState={visualState}
                    disabled={step === 'done'}
                    reducedMotion={reducedMotion}
                    onPress={() => handleTutorialChoice(relicId)}
                    choiceTestID={testId(GAME_ID, 'tutorial-choice', relicId)}
                    t={t}
                  />
                );
              })}
            </View>
          ))}
        </View>
      )}
    </TutorialFrame>
  );
}

function formatSeconds(ms: number): string {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  return `${secs}s`;
}

export default function VanishedRelicScreen(props: VanishedRelicScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    vanishedRelicReducer,
    undefined,
    createInitialVanishedRelicState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof vanishedRelicReducer>[1]) => {
    const current = stateRef.current;
    const next = vanishedRelicReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const inSession =
    state.phase === 'study' ||
    state.phase === 'curtain' ||
    state.phase === 'recall' ||
    state.phase === 'feedback';

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      const activePhase =
        current.phase === 'study' ||
        current.phase === 'curtain' ||
        current.phase === 'recall' ||
        current.phase === 'feedback';
      return activePhase && !current.paused;
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [shakeX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (
      state.phase !== 'feedback' ||
      state.lastOutcome === null ||
      state.lastOutcome.correct ||
      reducedMotion
    ) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -6,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 6,
        duration: 55,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -3,
        duration: 45,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, shakeX, state.lastOutcome, state.phase]);

  // First play opens the interactive tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe study countdown timer.
  useGameInterval(
    state.phase === 'study' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'study' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.studyDeadlineMs) {
        const next = applyAction({ type: 'end-study', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('tap');
        }
      } else {
        applyAction({ type: 'tick-study', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief 450ms velvet curtain veil (prevents motion/afterimage cues).
  useGameTimeout(
    state.phase === 'curtain' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'curtain' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'end-curtain', nowMs: clock.now() });
    },
    CURTAIN_MS,
    `curtain-r${state.roundIndex}`,
  );

  // Pause-safe recall countdown timer.
  useGameInterval(
    state.phase === 'recall' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'recall' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.recallDeadlineMs) {
        const next = applyAction({ type: 'recall-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick-recall', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief feedback beat revealing the vanished relic before advancing.
  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-round', nowMs: clock.now() });
    },
    FEEDBACK_BEAT_MS,
    `feedback-r${state.roundIndex}`,
  );

  const summary = useMemo(
    () =>
      computeSessionSummary(
        state.stats,
        state.forcedNormalized,
        state.config.recallTimeLimitMs,
      ),
    [state.config.recallTimeLimitMs, state.forcedNormalized, state.stats],
  );

  // Persist completed session atomically via shared studio-persist helper.
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      state.sessionId === null ||
      state.startedAtMs === null ||
      !session.claimFinalize()
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const sessionId = state.sessionId;
    const finalSummary = computeSessionSummary(
      state.stats,
      state.forcedNormalized,
      state.config.recallTimeLimitMs,
    );

    dispatch({ type: 'persist-started' });

    void persistStudioGameSession(
      {
        sessionId,
        gameId: GAME_ID,
        gameVersion: GAME_VERSION,
        generatorVersion: GENERATOR_VERSION,
        scoringVersion: SCORING_VERSION,
        difficulty: state.difficulty,
        challengeRating: state.config.challengeRating,
        difficultyParams: {
          rounds: state.config.rounds,
          itemCount: state.config.itemCount,
          studyMs: state.config.studyMs,
          shuffleOnRecall: state.config.shuffleOnRecall,
          recallTimeLimitMs: state.config.recallTimeLimitMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          correctRounds: state.stats.correctRounds,
          wrongRounds: state.stats.wrongRounds,
          timeouts: state.stats.timeouts,
          accuracy: finalSummary.accuracy,
          bestStreak: state.stats.bestStreak,
          meanRecallTimeMs: finalSummary.meanRecallTimeMs,
          maxItemCountCleared: state.stats.maxItemCountCleared,
          adaptiveFinalLevel: state.difficulty === 'adaptive' ? state.staircase.level : null,
          forced: state.forced,
        },
        startedAtMs,
        completedAtMs,
        activeDurationMs,
        pausedDurationMs,
      },
      props.persistSession,
    ).then((outcome) => {
      if (!session.isCurrentSession(sessionId)) return;
      if (outcome.ok) {
        dispatch({
          type: 'persist-succeeded',
          xp: outcome.xp,
          coins: outcome.coins,
        });
      } else {
        dispatch({
          type: 'persist-failed',
          xp: outcome.xp,
          error: outcome.error ?? 'Unable to save session',
        });
      }
    });
  }, [
    props.persistSession,
    session,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.staircase.level,
    state.startedAtMs,
    state.stats,
  ]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    if (current.phase === 'results') {
      session.completeIfActive();
    }
    const seed = resolveSessionSeed(sessionSeed);
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
      });
    });
  }, [applyAction, clock, session, sessionSeed]);

  const handleReadyNow = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'study' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'end-study', nowMs: clock.now() });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, clock, session]);

  const handleSelectChoice = useCallback(
    (relicId: RelicId) => {
      const current = stateRef.current;
      if (current.phase !== 'recall' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'select-choice', relicId, nowMs: clock.now() });
      if (next === null || next.lastOutcome === null) return;
      if (next.lastOutcome.correct) {
        liveAudioHaptics.feedback(
          next.roundIndex + 1 >= next.config.rounds ? 'success' : 'correct',
        );
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      applyAction({ type: 'resume', nowMs: clock.now() });
    }
  }, [applyAction, clock, session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [goBack, session]);

  const handleOpenTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial]);

  const handleCompleteTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleSkipTutorial = useCallback(() => {
    if (isDevBuild()) {
      tutorial.skipForQa(GAME_ID);
    } else {
      tutorial.complete(GAME_ID);
    }
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleForceComplete = useCallback(
    (outcome: 'win' | 'lose') => {
      assertDevOnly();
      const current = stateRef.current;
      if (current.phase === 'intro') {
        const seed = resolveSessionSeed(sessionSeed);
        session.beginIfIdle((identity) => {
          applyAction({
            type: 'start-session',
            sessionId: identity.sessionId,
            startedAtMs: identity.startedAtMs,
            nowMs: clock.now(),
            seed,
          });
        });
      }
      applyAction({ type: 'force-complete', outcome });
    },
    [applyAction, clock, session, sessionSeed],
  );

  const currentRound: RelicRound | null = state.rounds[state.roundIndex] ?? null;
  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const isStudy = state.phase === 'study';
  const isCurtain = state.phase === 'curtain';
  const isRecall = state.phase === 'recall';
  const isFeedback = state.phase === 'feedback';

  const timerProgress = useMemo(() => {
    if (!currentRound) return 0;
    if (isStudy) {
      return currentRound.studyMs > 0
        ? Math.max(0, Math.min(1, state.studyRemainingMs / currentRound.studyMs))
        : 0;
    }
    if (isCurtain) return 0;
    return currentRound.recallTimeLimitMs > 0
      ? Math.max(0, Math.min(1, state.recallRemainingMs / currentRound.recallTimeLimitMs))
      : 0;
  }, [currentRound, isCurtain, isStudy, state.recallRemainingMs, state.studyRemainingMs]);

  const timerUrgent = isRecall && timerProgress <= 0.25;

  const visibleTrayItems = useMemo(() => {
    if (!currentRound) return [] as readonly RelicId[];
    if (isStudy) return currentRound.studyItems;
    return currentRound.recallItems;
  }, [currentRound, isStudy]);

  const trayRows = useMemo(() => splitIntoTrayRows(visibleTrayItems), [visibleTrayItems]);
  const compactTiles = currentRound !== null && currentRound.itemCount >= 7;

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={GAME_DEF.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={handleOpenTutorial}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      interceptBack={inSession}
      header={
        <ThemedText
          type="subtitle"
          themeColor="stageInk"
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}>
          Round {Math.min(state.roundIndex + 1, state.config.rounds)}/{state.config.rounds}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{
        value: Math.min(state.roundIndex + 1, state.config.rounds),
        total: state.config.rounds,
      }}
      qaPanel={
        isDevBuild() ? (
          <QaPanelShell
            gameId={GAME_ID}
            onForceWin={() => handleForceComplete('win')}
            onForceLose={() => handleForceComplete('lose')}
          />
        ) : undefined
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <VanishedRelicTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Courtyard phase & telemetry strip */}
          <View style={styles.telemetryRow}>
            {isStudy ? (
              <View
                testID={testId(GAME_ID, 'study-badge')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.55),
                  },
                ]}>
                <Eye size={14} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.amberText, fontFamily: BrioFonts.display },
                  ]}>
                  STUDY · {currentRound.itemCount}
                </Text>
              </View>
            ) : isCurtain ? (
              <View
                testID={testId(GAME_ID, 'curtain-badge')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.memory.soft,
                    borderColor: t.domains.memory.softBorder,
                  },
                ]}>
                <EyeOff size={14} color={t.domains.memory.accent} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.memory.softText, fontFamily: BrioFonts.display },
                  ]}>
                  CURTAIN
                </Text>
              </View>
            ) : (
              <View
                testID={testId(GAME_ID, 'recall-badge')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.memory.soft,
                    borderColor: t.domains.memory.softBorder,
                  },
                ]}>
                <Sparkles size={14} color={t.domains.memory.accent} strokeWidth={2.3} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.memory.softText, fontFamily: BrioFonts.display },
                  ]}>
                  WHICH VANISHED?
                </Text>
              </View>
            )}

            <View style={styles.telemetryRightGroup}>
              {(isRecall || isFeedback) && currentRound.shuffleOnRecall ? (
                <View
                  testID={testId(GAME_ID, 'shuffled-badge')}
                  style={[
                    styles.telemetryPill,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}>
                  <Shuffle size={12} color={t.inkMuted} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.telemetryValue,
                      { color: t.inkSecondary, fontFamily: BrioFonts.display },
                    ]}>
                    Shuffled
                  </Text>
                </View>
              ) : null}

              {state.stats.streak >= 2 ? (
                <View
                  testID={testId(GAME_ID, 'streak-badge')}
                  style={[
                    styles.telemetryPill,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, 0.55),
                    },
                  ]}>
                  <Flame size={14} color={t.amber} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.telemetryValue,
                      { color: t.amberText, fontFamily: BrioFonts.monoBold },
                    ]}>
                    ×{state.stats.streak}
                  </Text>
                </View>
              ) : null}

              <View
                testID={testId(GAME_ID, 'phase-timer')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: timerUrgent ? t.coralSoft : t.surfaceAlt,
                    borderColor: timerUrgent ? hexAlpha(t.coral, 0.55) : t.border,
                  },
                ]}>
                <Timer
                  size={14}
                  color={timerUrgent ? t.coral : t.inkMuted}
                  strokeWidth={2.3}
                />
                <Text
                  style={[
                    styles.telemetryValue,
                    {
                      color: timerUrgent ? t.coralText : t.inkSecondary,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  {isCurtain
                    ? '···'
                    : formatSeconds(isStudy ? state.studyRemainingMs : state.recallRemainingMs)}
                </Text>
              </View>
            </View>
          </View>

          {/* Study / Recall countdown bar */}
          <View
            testID={testId(GAME_ID, isStudy ? 'study-bar' : 'recall-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: isStudy
                    ? t.amber
                    : timerUrgent
                      ? t.coral
                      : t.domains.memory.accent,
                },
              ]}
            />
          </View>

          {/* Sculpted Courtyard Relic Tray */}
          <Animated.View
            testID={testId(GAME_ID, 'relic-tray')}
            style={[
              styles.trayFrame,
              {
                backgroundColor: t.dark ? 'rgba(13, 20, 48, 0.84)' : '#EFE1CE',
                borderColor:
                  isFeedback && state.lastOutcome !== null
                    ? state.lastOutcome.correct
                      ? t.mint
                      : t.coral
                    : isStudy
                      ? hexAlpha(t.amber, 0.65)
                      : t.border,
                borderBottomColor: t.dark ? '#070C1F' : '#CCB394',
                transform: [{ translateX: shakeX }],
              },
            ]}>
            {isCurtain ? (
              <View
                testID={testId(GAME_ID, 'curtain-veil')}
                style={[
                  styles.curtainVeil,
                  {
                    backgroundColor: t.dark ? '#231942' : '#4A2557',
                    borderColor: t.dark ? '#5E548E' : '#7C4D8C',
                  },
                ]}>
                <EyeOff size={28} color="#FDE68A" strokeWidth={2.2} />
                <Text
                  style={[
                    styles.curtainText,
                    { fontFamily: BrioFonts.display },
                  ]}>
                  Curtain Drawn
                </Text>
              </View>
            ) : (
              <View style={styles.trayRowsContainer}>
                {trayRows.map((row, rowIdx) => (
                  <View key={`tray-row-${rowIdx}`} style={styles.trayRow}>
                    {row.map((relicId) => (
                      <RelicTrayTile
                        key={relicId}
                        relicId={relicId}
                        compact={compactTiles}
                        t={t}
                        tileTestID={testId(
                          GAME_ID,
                          isStudy ? 'study-item' : 'recall-item',
                          relicId,
                        )}
                      />
                    ))}
                  </View>
                ))}
              </View>
            )}

            {/* Emerald / Coral feedback badge revealing the vanished relic */}
            {isFeedback && state.lastOutcome !== null ? (
              <View
                testID={testId(GAME_ID, 'round-feedback')}
                style={[styles.feedbackOverlay, { pointerEvents: 'none' }]}>
                <View
                  style={[
                    styles.feedbackBanner,
                    {
                      backgroundColor: state.lastOutcome.correct ? t.mint : t.coral,
                      borderColor: 'rgba(255, 255, 255, 0.78)',
                    },
                  ]}>
                  {state.lastOutcome.correct ? (
                    <Check size={16} color="#FFFFFF" strokeWidth={3} />
                  ) : (
                    <X size={16} color="#FFFFFF" strokeWidth={3} />
                  )}
                  <Text style={[styles.feedbackBannerText, { fontFamily: BrioFonts.display }]}>
                    {state.lastOutcome.correct
                      ? `Found · ${getRelicMeta(state.lastOutcome.vanishedRelic).label}`
                      : state.lastOutcome.timedOut
                        ? `Time's Up · ${getRelicMeta(state.lastOutcome.vanishedRelic).label}`
                        : `Vanished · ${getRelicMeta(state.lastOutcome.vanishedRelic).label}`}
                  </Text>
                </View>
              </View>
            ) : null}
          </Animated.View>

          {/* Study "Ready Now" skip button OR Recall 4 choice buttons */}
          {isStudy ? (
            <Pressable
              testID={testId(GAME_ID, 'ready-now')}
              accessibilityRole="button"
              accessibilityLabel="Ready Now, drop the curtain immediately"
              disabled={state.paused}
              onPress={handleReadyNow}
              style={({ pressed }) => [
                styles.readyButton,
                {
                  backgroundColor: pressed ? t.amberLip : t.amber,
                  borderBottomColor: t.amberLip,
                },
              ]}>
              <Zap size={16} color={t.amberOn} strokeWidth={2.6} />
              <Text
                style={[
                  styles.readyButtonText,
                  { color: t.amberOn, fontFamily: BrioFonts.display },
                ]}>
                Ready Now
              </Text>
            </Pressable>
          ) : isRecall || isFeedback ? (
            <View testID={testId(GAME_ID, 'choices-grid')} style={styles.choicesGrid}>
              {[0, 2].map((startIdx) => (
                <View key={`choice-row-${startIdx}`} style={styles.choicesRow}>
                  {currentRound.choices.slice(startIdx, startIdx + 2).map((relicId) => {
                    let visualState: ChoiceVisualState = 'idle';
                    if (isFeedback && state.lastOutcome !== null) {
                      if (relicId === state.lastOutcome.vanishedRelic) {
                        visualState = 'correct';
                      } else if (relicId === state.lastOutcome.selectedRelic) {
                        visualState = 'wrong';
                      } else {
                        visualState = 'dimmed';
                      }
                    }

                    return (
                      <RelicChoiceButton
                        key={relicId}
                        relicId={relicId}
                        visualState={visualState}
                        disabled={state.paused || !isRecall}
                        reducedMotion={reducedMotion}
                        onPress={() => handleSelectChoice(relicId)}
                        choiceTestID={testId(GAME_ID, 'choice', relicId)}
                        t={t}
                      />
                    );
                  })}
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={summary.normalizedResult}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          reward={{
            xp: state.persistedXp,
            coins: state.persistedCoins,
          }}
          onRestart={handleStart}
          onQuit={handleQuit}>
          <StatRow
            label="Score"
            value={String(Math.round(state.stats.score))}
            testID={testId(GAME_ID, 'result-score')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}%`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Relics spotted"
            value={`${state.stats.correctRounds}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-spotted')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'result-best-streak')}
          />
          {summary.meanRecallTimeMs !== null ? (
            <StatRow
              label="Avg recall time"
              value={`${(summary.meanRecallTimeMs / 1000).toFixed(1)}s`}
              testID={testId(GAME_ID, 'result-recall-time')}
            />
          ) : null}
          <StatRow
            label="XP"
            value={String(state.persistedXp)}
            testID={testId(GAME_ID, 'result-xp')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  sessionBody: {
    gap: 10,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  telemetryRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryValue: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  timerTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  trayFrame: {
    width: '100%',
    minHeight: 176,
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    padding: 10,
    justifyContent: 'center',
    position: 'relative',
  },
  trayRowsContainer: {
    gap: 8,
  },
  trayRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: 8,
  },
  trayTile: {
    flex: 1,
    minHeight: 74,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  trayTileCompact: {
    minHeight: 62,
    paddingVertical: 4,
    gap: 2,
  },
  trayMedallion: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trayMedallionCompact: {
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  trayLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  trayLabelCompact: {
    fontSize: 10.5,
  },
  curtainVeil: {
    minHeight: 152,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
  },
  curtainText: {
    color: '#FEF3C7',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  feedbackOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  feedbackBannerText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  choicesGrid: {
    gap: 8,
  },
  choicesRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  choicePressable: {
    flex: 1,
    minHeight: 54,
  },
  choiceSurface: {
    flex: 1,
    minHeight: 54,
    borderRadius: 15,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    position: 'relative',
  },
  choiceMedallion: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
  },
  choiceStatusBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyButton: {
    minHeight: PRIMARY_BUTTON_MIN_HEIGHT,
    borderRadius: 14,
    borderBottomWidth: 3,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'center',
  },
  readyButtonText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  tutorialTray: {
    width: '100%',
    maxWidth: 296,
    alignSelf: 'center',
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 10,
    gap: 8,
  },
});
