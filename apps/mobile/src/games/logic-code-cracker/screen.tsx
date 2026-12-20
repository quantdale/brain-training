/**
 * CodeCrackerScreen — the Code Cracker game (Mastermind-style deduction).
 *
 * GameHost-based slice: shared session lifecycle, auto-pause, tutorial/QA
 * gating, intro/pause/results chrome and the Android back-guard live in
 * `@/components/game-host`; this module keeps only what is Code-Cracker-
 * specific — the reducer wiring, the reveal/input/result phase views, the
 * scoring/persistence pipeline, and the guess flow. Solver validation and
 * generator logic are untouched.
 *
 * Pause semantics: pausing freezes the lifecycle timer; resuming continues
 * from the same position. The board is covered by the opaque shared
 * `PauseOverlay` and hidden from the accessibility tree while paused.
 */
import { AppIcon } from '@/components/ui/app-icon';
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { StatRow, usePrefersReducedMotion } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { COLOR_NAMES } from './components/color-picker';
import { GameButton } from './components/button';
import { PEG_SHAPE_NAMES, PegSymbol } from './components/peg-symbol';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import { useCodePegSize } from './components/use-code-peg-size';
import { codeCrackerParamsFromProfile, sessionChallengeRating } from './difficulty';
import { gameDefinition } from './game-definition';
import { createCodeCrackerQaForceStateHooks, createCodeCrackerTutorialLifecycle } from './hooks';
import { codeCrackerGameReducer } from './reducer';
import { normalizeCodeCrackerResult } from './scoring';
import {
  buildCodeCrackerRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistCodeCrackerSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialCodeCrackerState } from './types';
import type { GuessEntry, GuessFeedback } from './types';
import { SCORING_VERSION } from './versions';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Jewel-gouache Astrolabe Foundry token pigments paired 1-to-1 with
 * `COLOR_NAMES` and CVD-safe `PEG_SHAPE_NAMES` (Red, Blue, Green, Yellow,
 * Purple, Orange, Teal, Pink).
 */
const FOUNDRY_JEWEL_FACE = [
  '#D63F56', // Ruby Crimson
  '#2F66D4', // Sapphire Cobalt
  '#19946E', // Emerald Jade
  '#D99B1E', // Burnished Topaz
  '#7D52D6', // Amethyst Violet
  '#DF6B2C', // Sunfire Amber
  '#148E9E', // Astrolabe Teal
  '#CF4D83', // Rose Quartz
] as const;

/** Physical 3D shadow lip colors paired 1-to-1 with `FOUNDRY_JEWEL_FACE`. */
const FOUNDRY_JEWEL_LIP = [
  '#941F32',
  '#1D4394',
  '#0D6147',
  '#96660A',
  '#512F96',
  '#9C4214',
  '#0A5D68',
  '#8F2B55',
] as const;

/** Delicate top jewel rim tints for crisp specular edge definition. */
const FOUNDRY_JEWEL_RIM = [
  '#FF8FA0',
  '#82AEFF',
  '#63E8BF',
  '#FFE08A',
  '#C4A6FF',
  '#FFB385',
  '#73E5F2',
  '#FF9CC4',
] as const;

function foundrySurfacePalette(dark: boolean) {
  return dark
    ? {
        slabBg: '#111B36',
        slabBorder: 'rgba(218, 178, 96, 0.34)',
        slabLip: '#060B1A',
        wellBg: '#081024',
        wellBorder: 'rgba(156, 176, 224, 0.2)',
        wellTopShadow: '#03060F',
        brassAccent: '#E2B963',
        brassSoft: 'rgba(226, 185, 99, 0.16)',
        brassBorder: 'rgba(226, 185, 99, 0.4)',
        brassText: '#F5D892',
        rivet: 'rgba(226, 185, 99, 0.5)',
        shadow: '0 12px 28px rgba(4, 8, 22, 0.45)',
      }
    : {
        slabBg: '#FAF3E6',
        slabBorder: 'rgba(182, 134, 58, 0.42)',
        slabLip: '#CFC0A8',
        wellBg: '#E6DAC6',
        wellBorder: 'rgba(148, 118, 76, 0.36)',
        wellTopShadow: '#BCA98C',
        brassAccent: '#A6782B',
        brassSoft: 'rgba(214, 166, 78, 0.18)',
        brassBorder: 'rgba(176, 128, 48, 0.38)',
        brassText: '#7D5718',
        rivet: 'rgba(166, 120, 43, 0.46)',
        shadow: '0 10px 24px rgba(68, 48, 24, 0.12)',
      };
}

/**
 * Carved brass-and-stone cipher socket (`borderRadius: 16`) with a deep sunken
 * empty well or a physical 3D jewel-tinted token when filled.
 */
function FoundryCipherSocket({
  index,
  colorIndex,
  isActiveNext,
  pegSize,
}: {
  index: number;
  colorIndex: number | null;
  isActiveNext: boolean;
  pegSize: number;
}) {
  const bt = useBrioTheme();
  const foundry = foundrySurfacePalette(bt.dark);
  const reducedMotion = usePrefersReducedMotion();
  const [popAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (colorIndex === null || reducedMotion) {
      popAnim.setValue(1);
      return;
    }
    popAnim.setValue(0.8);
    const anim = Animated.spring(popAnim, {
      toValue: 1,
      stiffness: 360,
      damping: 18,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [colorIndex, reducedMotion, popAnim]);

  const logicAccent = bt.domains.logic;
  const isFilled = colorIndex !== null;

  return (
    <Animated.View
      testID={testId(GAME_ID, 'guess-peg', String(index))}
      accessibilityLabel={
        isFilled
          ? `Slot ${index + 1}: ${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`
          : `Slot ${index + 1}: empty`
      }
      style={[
        styles.cipherSocket,
        isFilled
          ? {
              width: pegSize,
              height: pegSize,
              backgroundColor: FOUNDRY_JEWEL_FACE[colorIndex],
              borderWidth: 1.5,
              borderColor: FOUNDRY_JEWEL_RIM[colorIndex],
              borderBottomWidth: 4,
              borderBottomColor: FOUNDRY_JEWEL_LIP[colorIndex],
              boxShadow: bt.dark
                ? `0 5px 12px ${hexAlpha(FOUNDRY_JEWEL_FACE[colorIndex], 0.36)}`
                : `0 4px 10px ${hexAlpha(FOUNDRY_JEWEL_LIP[colorIndex], 0.28)}`,
              transform: [{ scale: popAnim }],
            }
          : {
              width: pegSize,
              height: pegSize,
              backgroundColor: isActiveNext ? logicAccent.soft : foundry.wellBg,
              borderWidth: isActiveNext ? 2 : 1.5,
              borderTopWidth: isActiveNext ? 2 : 3,
              borderColor: isActiveNext ? logicAccent.accent : foundry.wellBorder,
              borderTopColor: isActiveNext ? logicAccent.accent : foundry.wellTopShadow,
              transform: [{ scale: popAnim }],
            },
      ]}>
      {isFilled ? (
        <>
          <View
            importantForAccessibility="no-hide-descendants"
            style={[styles.jewelGleam, { pointerEvents: 'none' }]}
          />
          <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.48)} />
        </>
      ) : (
        <View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.socketDetent,
            {
              pointerEvents: 'none',
              backgroundColor: isActiveNext ? logicAccent.accent : foundry.brassAccent,
              opacity: isActiveNext ? 0.9 : 0.3,
            },
          ]}
        />
      )}
    </Animated.View>
  );
}

function FoundryCipherRow({
  currentGuess,
  codeLength,
  onClear,
}: {
  currentGuess: readonly number[];
  codeLength: number;
  onClear: () => void;
}) {
  const bt = useBrioTheme();
  const foundry = foundrySurfacePalette(bt.dark);
  const { pegSize, onLayout } = useCodePegSize(codeLength);
  const logicAccent = bt.domains.logic;
  const isFull = currentGuess.length === codeLength;

  return (
    <View style={styles.foundryBlock} testID={testId(GAME_ID, 'current-guess')}>
      <View
        style={[
          styles.foundrySlab,
          {
            backgroundColor: foundry.slabBg,
            borderColor: isFull ? hexAlpha(bt.mint, 0.72) : foundry.slabBorder,
            borderBottomColor: isFull ? bt.mintLip : foundry.slabLip,
            boxShadow: foundry.shadow,
          },
        ]}>
        {/* Brass top inlay stripe */}
        <View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.brassInlayBar,
            {
              pointerEvents: 'none',
              backgroundColor: isFull ? bt.mint : foundry.brassAccent,
            },
          ]}
        />
        <View style={styles.slabMetaRow} importantForAccessibility="no-hide-descendants">
          <View style={styles.rivetCluster}>
            <View style={[styles.brassRivet, { backgroundColor: foundry.rivet }]} />
            <Text style={[styles.slabTag, { color: foundry.brassText }]}>CIPHER LOCK</Text>
          </View>
          <View
            style={[
              styles.countPill,
              {
                backgroundColor: isFull ? bt.mintSoft : foundry.brassSoft,
                borderColor: isFull ? hexAlpha(bt.mint, 0.44) : foundry.brassBorder,
              },
            ]}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isFull ? bt.mint : logicAccent.accent },
              ]}
            />
            <Text
              style={[
                styles.stripCount,
                { color: isFull ? bt.mintText : foundry.brassText },
              ]}>
              {currentGuess.length}/{codeLength}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.socketChannel,
            {
              backgroundColor: bt.dark ? 'rgba(6, 12, 28, 0.65)' : 'rgba(222, 208, 185, 0.5)',
              borderColor: foundry.wellBorder,
            },
          ]}>
          <View style={styles.pegsRow} onLayout={onLayout} testID={testId(GAME_ID, 'guess-pegs')}>
            {Array.from({ length: codeLength }, (_, i) => {
              const colorIndex = i < currentGuess.length ? currentGuess[i] : null;
              return (
                <FoundryCipherSocket
                  key={i}
                  index={i}
                  colorIndex={colorIndex}
                  isActiveNext={i === currentGuess.length}
                  pegSize={pegSize}
                />
              );
            })}
          </View>
        </View>
      </View>

      {currentGuess.length > 0 ? (
        <GameButton
          small
          variant="secondary"
          testID={testId(GAME_ID, 'clear-guess')}
          label="Clear"
          style={[
            styles.clearKeycap,
            {
              borderColor: foundry.slabBorder,
              borderBottomColor: foundry.slabLip,
            },
          ]}
          onPress={onClear}
        />
      ) : null}
    </View>
  );
}

/** Tactile 3D jewel game keycap (`borderBottomWidth: 4`) in the Astrolabe Foundry tray. */
const FoundryColorKeycap = memo(function FoundryColorKeycap({
  index,
  disabled,
  testID,
  onSelectColor,
}: {
  index: number;
  disabled: boolean;
  testID: string;
  onSelectColor: (colorIndex: number) => void;
}) {
  const bt = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [pressAnim] = useState(() => new Animated.Value(0));

  const animatePress = (toValue: number) => {
    if (reducedMotion) {
      pressAnim.setValue(0);
      return;
    }
    Animated.spring(pressAnim, {
      toValue,
      stiffness: toValue > 0 ? 480 : 360,
      damping: toValue > 0 ? 24 : 18,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const translateY = pressAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 2.5] });
  const scale = pressAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.95] });

  return (
    <View style={styles.keycapCell}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${COLOR_NAMES[index]} ${PEG_SHAPE_NAMES[index]}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPressIn={() => animatePress(1)}
        onPressOut={() => animatePress(0)}
        onPress={() => onSelectColor(index)}
        style={[styles.keycapTouch, disabled && styles.keycapDisabled]}>
        <Animated.View
          style={[
            styles.keycapBody,
            {
              backgroundColor: FOUNDRY_JEWEL_FACE[index],
              borderColor: FOUNDRY_JEWEL_RIM[index],
              borderBottomColor: FOUNDRY_JEWEL_LIP[index],
              boxShadow: bt.dark
                ? `0 4px 10px ${hexAlpha(FOUNDRY_JEWEL_FACE[index], 0.34)}`
                : `0 4px 8px ${hexAlpha(FOUNDRY_JEWEL_LIP[index], 0.26)}`,
              transform: [{ translateY }, { scale }],
            },
          ]}>
          <View
            importantForAccessibility="no-hide-descendants"
            style={[styles.keycapTopGleam, { pointerEvents: 'none' }]}
          />
          <PegSymbol
            colorIndex={index}
            size={20}
            testID={testId(GAME_ID, 'color-symbol', String(index))}
          />
        </Animated.View>
      </Pressable>
      <Text style={[styles.keycapLabel, { color: bt.inkSecondary }]}>
        {COLOR_NAMES[index]}
      </Text>
    </View>
  );
});

const FoundryKeycapPicker = memo(function FoundryKeycapPicker({
  colorCount,
  onSelectColor,
  disabled = false,
}: {
  colorCount: number;
  onSelectColor: (colorIndex: number) => void;
  disabled?: boolean;
}) {
  const bt = useBrioTheme();
  const foundry = foundrySurfacePalette(bt.dark);

  return (
    <View
      style={[
        styles.keycapTray,
        {
          backgroundColor: foundry.slabBg,
          borderColor: foundry.slabBorder,
          borderBottomColor: foundry.slabLip,
          boxShadow: foundry.shadow,
        },
      ]}
      testID={testId(GAME_ID, 'color-picker')}>
      <View style={styles.keycapGrid}>
        {Array.from({ length: colorCount }, (_, i) => (
          <FoundryColorKeycap
            key={i}
            index={i}
            disabled={disabled}
            testID={testId(GAME_ID, 'color', String(i))}
            onSelectColor={onSelectColor}
          />
        ))}
      </View>
    </View>
  );
});

/** Crisp exact (emerald jewel) & misplaced (gold ring) feedback pins in a recessed brass cluster. */
function FoundryFeedbackPins({
  feedback,
  testID,
}: {
  feedback: GuessFeedback;
  testID?: string;
}) {
  const bt = useBrioTheme();
  const foundry = foundrySurfacePalette(bt.dark);
  const total = feedback.exact + feedback.colorOnly;

  return (
    <View
      style={[
        styles.feedbackWell,
        {
          backgroundColor: foundry.wellBg,
          borderColor: foundry.wellBorder,
        },
      ]}
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${feedback.exact} exact, ${feedback.colorOnly} color only`}>
      {total > 0 ? (
        <View style={styles.pinCluster}>
          {Array.from({ length: total }, (_, i) => {
            const isExact = i < feedback.exact;
            return (
              <View
                key={`pin-${i}`}
                testID={isExact ? testId(testID ?? '', 'exact') : testId(testID ?? '', 'color-only')}
                style={[
                  styles.feedbackPin,
                  isExact
                    ? {
                        backgroundColor: bt.mint,
                        borderColor: bt.mintLip,
                        borderWidth: 1,
                        borderBottomWidth: 2.5,
                      }
                    : {
                        backgroundColor: bt.amberSoft,
                        borderColor: bt.amber,
                        borderWidth: 2,
                      },
                ]}>
                {isExact ? (
                  <View
                    importantForAccessibility="no-hide-descendants"
                    style={[styles.pinGlint, { pointerEvents: 'none' }]}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      <Text style={[styles.feedbackCaption, { color: bt.inkSecondary }]}>
        {feedback.exact} exact · {feedback.colorOnly} color only
      </Text>
    </View>
  );
}

function FoundryGuessHistory({
  guesses,
  guessesUsed,
  guessBudget,
}: {
  guesses: readonly GuessEntry[];
  guessesUsed: number;
  guessBudget: number;
}) {
  const bt = useBrioTheme();
  const foundry = foundrySurfacePalette(bt.dark);

  return (
    <View style={styles.historyContainer} testID={testId(GAME_ID, 'guess-history')}>
      <View style={styles.historyHeaderRow}>
        <View
          style={[
            styles.budgetPill,
            {
              backgroundColor: foundry.brassSoft,
              borderColor: foundry.brassBorder,
            },
          ]}>
          <Text style={[styles.budgetLabel, { color: foundry.brassText }]}>
            Guess {guessesUsed}/{guessBudget}
          </Text>
        </View>
      </View>

      {guesses.length > 0 ? (
        <View
          style={[
            styles.historyLedger,
            {
              backgroundColor: foundry.slabBg,
              borderColor: foundry.slabBorder,
              borderBottomColor: foundry.slabLip,
              boxShadow: foundry.shadow,
            },
          ]}>
          {guesses.map((entry, index) => (
            <View
              key={index}
              style={[
                styles.historyRow,
                index % 2 === 1 && {
                  backgroundColor: hexAlpha(foundry.wellBg, bt.dark ? 0.45 : 0.4),
                },
                index > 0 && {
                  borderTopWidth: 1,
                  borderTopColor: foundry.wellBorder,
                },
              ]}
              testID={testId(GAME_ID, 'history-row', String(index))}>
              <View style={styles.historyTopLine}>
                <View
                  style={[
                    styles.historyIndexBadge,
                    {
                      backgroundColor: foundry.brassSoft,
                      borderColor: foundry.brassBorder,
                    },
                  ]}
                  importantForAccessibility="no-hide-descendants">
                  <Text style={[styles.historyIndexText, { color: foundry.brassText }]}>
                    {String(index + 1).padStart(2, '0')}
                  </Text>
                </View>

                <View
                  style={styles.historyPegs}
                  accessibilityLabel={entry.guess
                    .map((colorIndex) => `${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`)
                    .join(', ')}>
                  {entry.guess.map((colorIndex, pegIndex) => (
                    <View
                      key={pegIndex}
                      testID={testId(GAME_ID, 'history-peg', `${index}-${pegIndex}`)}
                      style={[
                        styles.historyToken,
                        {
                          backgroundColor: FOUNDRY_JEWEL_FACE[colorIndex],
                          borderColor: FOUNDRY_JEWEL_RIM[colorIndex],
                          borderBottomColor: FOUNDRY_JEWEL_LIP[colorIndex],
                        },
                      ]}>
                      <PegSymbol
                        colorIndex={colorIndex}
                        size={14}
                        testID={testId(GAME_ID, 'history-symbol', `${index}-${pegIndex}`)}
                      />
                    </View>
                  ))}
                </View>
              </View>

              <FoundryFeedbackPins
                feedback={entry.feedback}
                testID={testId(GAME_ID, 'history-feedback', String(index))}
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function FoundrySecretVault({ secretCode }: { secretCode: readonly number[] }) {
  const bt = useBrioTheme();
  const foundry = foundrySurfacePalette(bt.dark);
  const { pegSize, onLayout } = useCodePegSize(secretCode.length);

  return (
    <View
      style={[
        styles.secretVault,
        {
          backgroundColor: foundry.slabBg,
          borderColor: foundry.brassBorder,
          borderBottomColor: foundry.slabLip,
        },
      ]}
      testID={testId(GAME_ID, 'secret-reveal')}>
      <View
        style={[
          styles.secretHeaderPill,
          {
            backgroundColor: foundry.brassSoft,
            borderColor: foundry.brassBorder,
          },
        ]}>
        <View
          importantForAccessibility="no-hide-descendants"
          style={[styles.statusDot, { backgroundColor: foundry.brassAccent }]}
        />
        <Text style={[styles.secretHeaderText, { color: foundry.brassText }]}>
          The code was
        </Text>
      </View>

      <View
        style={[
          styles.socketChannel,
          {
            backgroundColor: foundry.wellBg,
            borderColor: foundry.wellBorder,
          },
        ]}>
        <View style={styles.pegsRow} onLayout={onLayout} testID={testId(GAME_ID, 'secret-pegs')}>
          {secretCode.map((colorIndex, i) => (
            <View
              key={i}
              testID={testId(GAME_ID, 'secret-peg', String(i))}
              accessibilityLabel={`${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`}
              style={[
                styles.cipherSocket,
                {
                  width: pegSize,
                  height: pegSize,
                  backgroundColor: FOUNDRY_JEWEL_FACE[colorIndex],
                  borderWidth: 1.5,
                  borderColor: FOUNDRY_JEWEL_RIM[colorIndex],
                  borderBottomWidth: 4,
                  borderBottomColor: FOUNDRY_JEWEL_LIP[colorIndex],
                },
              ]}>
              <View
                importantForAccessibility="no-hide-descendants"
                style={[styles.jewelGleam, { pointerEvents: 'none' }]}
              />
              <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.48)} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export interface CodeCrackerScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the pipeline-backed hook. */
  xpHook?: XpRatingHook;
}

export default function CodeCrackerScreen(props: CodeCrackerScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const theme = useTheme();
  const bt = useBrioTheme();
  const [state, dispatch] = useReducer(codeCrackerGameReducer, undefined, createInitialCodeCrackerState);

  const stateRef = useRef(state);

  // Keep a ref of the latest state for event handlers.
  useEffect(() => {
    stateRef.current = state;
  });

  // Every in-session phase is pausable (input / round result).
  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'input' || current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => dispatch({ type: 'pause' }),
  });

  const tutorial = useMemo(() => createCodeCrackerTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createCodeCrackerQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? codeCrackerParamsFromProfile(state.profile) : null;
  const codeLength = params?.codeLength ?? 4;
  const colorCount = params?.colorCount ?? 6;
  const guessBudget = params?.guessBudget ?? 10;
  const rounds = params?.rounds ?? 4;
  const inSession = state.phase === 'input' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;
  // Verdict derives from the reducer's resolved round outcome — never from the
  // tap handler's optimistic guess — so a post-deadline input cannot present
  // success while scoring a miss.
  const roundSolved = state.roundOutcome === 'solved';

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline (raw → normalized → XP hook), and persist atomically.
  // `claimFinalize()` guards against double submission (once per session).
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      !session.claimFinalize() ||
      state.profile === null ||
      state.sessionId === null ||
      state.startedAtMs === null
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const difficulty = state.difficulty ?? 'normal';
    const resolvedParams = codeCrackerParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.stats.roundsSolved,
      state.stats.totalGuessesUsed,
      state.stats.totalGuessesBudget,
    );

    const raw = buildCodeCrackerRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
      guessHistory: state.guessHistory,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeCodeCrackerResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    // Phase-2 seam: rating deltas are computed but unused while the shared
    // hook is a no-op.
    xpHook.computeRatingDeltas(normalized, context);

    dispatch({
      type: 'session-finalized',
      xp,
      normalized: normalized.value,
      activeDurationMs,
      pausedDurationMs,
      completedAtMs,
    });

    const record = buildSessionRecord({
      sessionId: state.sessionId,
      rawResult: raw,
      // The record's structured difficulty is authoritative for the shared
      // rating pipeline, so it must carry the final computed challenge rating
      // (SDK difficulty contract: adaptive starts at 0.5 and the game adjusts
      // it during play). The raw result keeps the same value for provenance.
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: 'persistence-started' });
    void persistCodeCrackerSession(record, persistSession).then((outcome) => {
      if (!session.isCurrentSession(record.id)) return;
      if (outcome.ok) {
        dispatch({ type: 'persistence-succeeded' });
        const co = outcome.result.completionOutcome;
        if (co) {
          dispatch({
            type: 'completion-outcome-received',
            xp: co.xp,
            currency: co.currency,
            deltas: co.deltas,
          });
        }
      } else {
        dispatch({ type: 'persistence-failed', message: String(outcome.error) });
      }
    });
  }, [
    state.phase,
    state.profile,
    state.sessionId,
    state.startedAtMs,
    state.seed,
    state.stats,
    state.forced,
    state.difficulty,
    state.guessHistory,
    session,
    xpHook,
    persistSession,
  ]);

  // ---- Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatch({ type: 'resume' });
    }
  }, [session, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleSelectColor = useCallback(
    (colorIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'input' || current.paused) {
        return;
      }
      liveAudioHaptics.playSfx('memory-tile-correct');
      liveAudioHaptics.haptic('light');
      dispatch({ type: 'select-color', colorIndex });
    },
    [dispatch],
  );

  const handleClearGuess = useCallback(() => {
    dispatch({ type: 'clear-current-guess' });
  }, [dispatch]);

  const handleSubmitGuess = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'input' || current.paused) {
      return;
    }
    liveAudioHaptics.playSfx('memory-tile-correct');
    dispatch({ type: 'submit-guess' });
  }, [dispatch]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, dispatch]);

  const handleRestart = handleStart;

  // ---- Tutorial controls.
  const openTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID); // dev-only (assertDevOnly inside)
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      header={
        <ThemedText type="subtitle" testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={inSession ? String(state.stats.score) : undefined}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {state.phase === 'input' ? (
        <View style={styles.section} testID={testId(GAME_ID, 'input')}>
          <FoundryCipherRow
            currentGuess={state.currentGuess}
            codeLength={codeLength}
            onClear={handleClearGuess}
          />

          <FoundryKeycapPicker
            colorCount={colorCount}
            onSelectColor={handleSelectColor}
          />

          <GameButton
            testID={testId(GAME_ID, 'submit-guess')}
            label="Submit guess"
            disabled={state.currentGuess.length !== codeLength}
            style={styles.foundryActionKeycap}
            onPress={handleSubmitGuess}
          />

          {state.roundGuesses.length > 0 ? (
            <FoundryGuessHistory
              guesses={state.roundGuesses}
              guessesUsed={state.guessesUsed}
              guessBudget={guessBudget}
            />
          ) : null}
        </View>
      ) : null}
      {state.phase === 'roundResult' ? (
        <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
          <View
            style={[
              styles.verdict,
              {
                backgroundColor: roundSolved ? theme.successSoft : theme.dangerSoft,
                borderColor: roundSolved ? theme.success : theme.danger,
                borderBottomColor: roundSolved ? bt.mintLip : bt.coralLip,
                boxShadow: bt.dark
                  ? '0 12px 28px rgba(4, 8, 22, 0.44)'
                  : '0 10px 24px rgba(56, 40, 24, 0.12)',
              },
            ]}
            testID={testId(GAME_ID, 'round-verdict')}>
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: roundSolved ? theme.success : theme.danger,
                  borderBottomColor: roundSolved ? bt.mintLip : bt.coralLip,
                },
              ]}
              testID={testId(GAME_ID, 'round-verdict-glyph')}
              importantForAccessibility="no-hide-descendants">
              <AppIcon name={roundSolved ? 'check' : 'close'} color={roundSolved ? theme.successOn : theme.dangerOn} size={20} />
            </View>
            <ThemedText
              type="headline"
              themeColor={roundSolved ? 'successText' : 'dangerText'}
              testID={testId(GAME_ID, roundSolved ? 'round-solved' : 'round-failed')}>
              {roundSolved ? 'Code cracked!' : 'Budget exhausted'}
            </ThemedText>
            <FoundrySecretVault secretCode={state.secretCode} />
          </View>

          {state.roundGuesses.length > 0 ? (
            <FoundryGuessHistory
              guesses={state.roundGuesses}
              guessesUsed={state.guessesUsed}
              guessBudget={guessBudget}
            />
          ) : null}

          <GameButton
            testID={testId(GAME_ID, 'next-round')}
            label={isLastRound ? 'See results' : 'Next round'}
            style={styles.foundryActionKeycap}
            onPress={() => dispatch({ type: 'next-round' })}
          />
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          reward={{
            xp: state.authoritativeXp ?? state.xp,
            coins: state.authoritativeCurrency ?? 0,
          }}
          gameId={GAME_ID}
          normalizedResult={state.normalized ?? undefined}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          onRestart={handleRestart}
          onQuit={quitToLibrary}>
          <View style={styles.finalScore}>
            <ThemedText type="small" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              themeColor="text"
              testID={testId(GAME_ID, 'score-final')}
            />
          </View>
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.roundsPlayed > 0 ? state.stats.roundsSolved / state.stats.roundsPlayed : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Rounds solved"
            value={`${state.stats.roundsSolved}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-solved')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Total guesses"
            value={`${state.stats.totalGuessesUsed}/${state.stats.totalGuessesBudget}`}
            testID={testId(GAME_ID, 'total-guesses')}
          />
          <StatRow label="XP" value={String(state.authoritativeXp ?? state.xp)} testID={testId(GAME_ID, 'xp')} />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
  },
  foundryBlock: {
    alignItems: 'center',
    gap: Spacing.two,
    width: '100%',
  },
  foundrySlab: {
    position: 'relative',
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 12,
    overflow: 'hidden',
  },
  brassInlayBar: {
    position: 'absolute',
    top: 0,
    left: 26,
    right: 26,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  slabMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rivetCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  brassRivet: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  slabTag: {
    fontFamily: BrioFonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stripCount: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  socketChannel: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: Spacing.two,
  },
  pegsRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    width: '100%',
    justifyContent: 'center',
  },
  cipherSocket: {
    flexShrink: 0,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  jewelGleam: {
    position: 'absolute',
    top: 3,
    left: 6,
    right: 6,
    height: 5,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  socketDetent: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  clearKeycap: {
    borderRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 3,
  },
  keycapTray: {
    alignSelf: 'stretch',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingVertical: 16,
    paddingHorizontal: Spacing.two,
    overflow: 'hidden',
  },
  keycapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  keycapCell: {
    alignItems: 'center',
    gap: 5,
  },
  keycapTouch: {
    // Exact 48x48 dp interaction area (verified by verdict-language test).
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycapBody: {
    width: 48,
    height: 48,
    borderRadius: 15,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keycapTopGleam: {
    position: 'absolute',
    top: 3,
    left: 7,
    right: 7,
    height: 5,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  keycapDisabled: {
    opacity: 0.44,
  },
  keycapLabel: {
    fontFamily: BrioFonts.sans,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.15,
    textAlign: 'center',
  },
  foundryActionKeycap: {
    alignSelf: 'stretch',
    borderRadius: 18,
    borderBottomWidth: 4,
  },
  historyContainer: {
    gap: 8,
    width: '100%',
  },
  historyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.one,
  },
  budgetPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  budgetLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  historyLedger: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  historyRow: {
    alignItems: 'flex-start',
    gap: 9,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  historyTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  historyIndexBadge: {
    minWidth: 28,
    height: 24,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  historyIndexText: {
    fontFamily: BrioFonts.mono,
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  historyPegs: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  historyToken: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  feedbackWell: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  pinCluster: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
    alignItems: 'center',
  },
  feedbackPin: {
    position: 'relative',
    width: 13,
    height: 13,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pinGlint: {
    position: 'absolute',
    top: 2,
    left: 3,
    width: 4,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
  },
  feedbackCaption: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  secretVault: {
    width: '100%',
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingVertical: 14,
    paddingHorizontal: Spacing.three,
    gap: 10,
  },
  secretHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  secretHeaderText: {
    fontFamily: BrioFonts.display,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  // Round verdict: soft verdict fill + verdict border + opaque glyph badge,
  // so the outcome reads on light and dark boards without leaning on hue.
  verdict: {
    gap: Spacing.three,
    alignItems: 'center',
    borderRadius: 24,
    borderWidth: 2,
    borderBottomWidth: 5,
    padding: Spacing.four,
  },
  // Opaque verdict badge: the icon/shape half of the verdict channel.
  badge: {
    borderRadius: Radii.pill,
    borderBottomWidth: 3,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
