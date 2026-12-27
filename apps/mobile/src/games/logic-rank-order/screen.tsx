/**
 * Order Clues (`logic-rank-order`) — transitive linear ordering deduction screen.
 *
 * Presents a Crystal Foundry clue parchment with numbered relational clues verified
 * by an exhaustive N! permutation solver, a glowing target rank prompt, sculpted
 * item choice keycaps, and a post-answer full ordered rank reveal strip.
 */
import {
  Check,
  ChevronRight,
  Flame,
  ListOrdered,
  Sparkles,
  Timer,
  X,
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
import Svg, { Circle, G, Line, Path, Polygon } from 'react-native-svg';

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
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  buildTutorialRound,
  computeSessionSummary,
  createInitialOrderCluesState,
  orderCluesReducer,
  type OrderChoiceOption,
  type OrderCluesRound,
  type OrderDomainId,
  type OrderItemSpec,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 100;
const KEYCAP_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 56);
export const CORRECT_FEEDBACK_MS = 1100;
export const MISS_FEEDBACK_MS = 1650;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface OrderCluesScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function DomainEmblemSvg({ domainId, stroke }: { domainId: OrderDomainId; stroke: string }) {
  switch (domainId) {
    case 'towers':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <G stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none">
            <Polygon points="12,3 16,8 16,20 8,20 8,8" />
            <Line x1={5} y1={20} x2={19} y2={20} />
            <Line x1={12} y1={11} x2={12} y2={16} />
          </G>
        </Svg>
      );
    case 'runners':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <G stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none">
            <Circle cx={15} cy={5.5} r={2} />
            <Path d="M 8 19 L 11.5 13.5 L 14.5 15 L 17 19" />
            <Path d="M 7.5 11.5 L 12 9.5 L 15.5 11.5 L 19 9.5" />
          </G>
        </Svg>
      );
    case 'ships':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <G stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none">
            <Polygon points="12,3 19,14 12,12 5,14" />
            <Path d="M 5 18 Q 12 21 19 18" />
          </G>
        </Svg>
      );
    case 'peaks':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <G stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none">
            <Polygon points="3,19 10,6 15,14 18,10 21,19" />
          </G>
        </Svg>
      );
  }
}

/**
 * Renders a clue line with each item name tinted in its sculpted crystal color
 * so players can visually link transitive references across clues.
 */
function HighlightedClueText({
  text,
  itemSpecs,
  compact = false,
  t,
}: {
  text: string;
  itemSpecs: readonly OrderItemSpec[];
  compact?: boolean;
  t: BrioTheme;
}) {
  const segments = useMemo(() => {
    const specByName = new Map<string, OrderItemSpec>();
    const names: string[] = [];
    for (const spec of itemSpecs) {
      specByName.set(spec.name, spec);
      names.push(spec.name);
    }
    if (names.length === 0) {
      return [{ text, spec: null as OrderItemSpec | null }];
    }
    const regex = new RegExp(`\\b(${names.join('|')})\\b`, 'g');
    const out: { text: string; spec: OrderItemSpec | null }[] = [];
    let lastIndex = 0;
    let match = regex.exec(text);
    while (match !== null) {
      if (match.index > lastIndex) {
        out.push({ text: text.slice(lastIndex, match.index), spec: null });
      }
      out.push({ text: match[0], spec: specByName.get(match[0]) ?? null });
      lastIndex = match.index + match[0].length;
      match = regex.exec(text);
    }
    if (lastIndex < text.length) {
      out.push({ text: text.slice(lastIndex), spec: null });
    }
    return out;
  }, [itemSpecs, text]);

  return (
    <Text
      style={[
        styles.clueText,
        compact ? styles.clueTextCompact : null,
        { color: t.ink, fontFamily: BrioFonts.semibold },
      ]}>
      {segments.map((seg, idx) =>
        seg.spec ? (
          <Text
            key={`${idx}-${seg.text}`}
            style={{
              color: t.dark ? seg.spec.tint : seg.spec.rim,
              fontFamily: BrioFonts.display,
            }}>
            {seg.text}
          </Text>
        ) : (
          <Text key={`${idx}-plain`}>{seg.text}</Text>
        ),
      )}
    </Text>
  );
}

/**
 * Crystal Foundry clue parchment listing numbered relational clues.
 */
function ClueParchmentCard({
  round,
  compact = false,
  cardTestID,
  clueTestIdPrefix,
  t,
}: {
  round: OrderCluesRound;
  compact?: boolean;
  cardTestID: string;
  clueTestIdPrefix: string;
  t: BrioTheme;
}) {
  return (
    <View
      testID={cardTestID}
      style={[
        styles.parchmentCard,
        compact ? styles.parchmentCardCompact : null,
        {
          backgroundColor: t.dark ? '#172144' : '#FFFDF7',
          borderColor: t.dark ? hexAlpha(t.domains.logic.accent, 0.45) : t.border,
          borderBottomColor: t.dark ? '#0B1128' : t.cardLip,
        },
      ]}>
      <View style={styles.parchmentHeader}>
        <View style={styles.domainTitleGroup}>
          <View
            style={[
              styles.domainIconBadge,
              {
                backgroundColor: t.domains.logic.soft,
                borderColor: t.domains.logic.softBorder,
              },
            ]}>
            <DomainEmblemSvg domainId={round.domain.id} stroke={t.domains.logic.accent} />
          </View>
          <Text
            style={[
              styles.domainTitle,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {round.domain.title}
          </Text>
        </View>

        <View
          style={[
            styles.scaleTag,
            {
              backgroundColor: t.surfaceAlt,
              borderColor: t.border,
            },
          ]}>
          <ListOrdered size={12} color={t.domains.logic.accent} strokeWidth={2.4} />
          <Text
            style={[
              styles.scaleTagText,
              { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
            ]}>
            #1 {round.domain.highLabel} → #{round.items.length} {round.domain.lowLabel}
          </Text>
        </View>
      </View>

      <View style={[styles.clueList, compact ? styles.clueListCompact : null]}>
        {round.clues.map((clue, idx) => (
          <View
            key={clue.id}
            testID={testId(GAME_ID, clueTestIdPrefix, String(idx + 1))}
            style={[
              styles.clueRow,
              compact ? styles.clueRowCompact : null,
              {
                backgroundColor: t.dark ? 'rgba(255, 255, 255, 0.04)' : '#F8F4EA',
                borderColor: t.dark ? 'rgba(180, 206, 255, 0.14)' : hexAlpha(t.border, 0.75),
              },
            ]}>
            <View
              style={[
                styles.clueBullet,
                {
                  backgroundColor: t.domains.logic.soft,
                  borderColor: t.domains.logic.softBorder,
                },
              ]}>
              <Text
                style={[
                  styles.clueBulletText,
                  { color: t.domains.logic.softText, fontFamily: BrioFonts.monoBold },
                ]}>
                {idx + 1}
              </Text>
            </View>
            <View style={styles.clueTextWrap}>
              <HighlightedClueText
                text={clue.text}
                itemSpecs={round.itemSpecs}
                compact={compact}
                t={t}
              />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Post-answer full ordered rank reveal strip:
 * `1. Jade > 2. Cobalt > 3. Amber > 4. Onyx`
 */
function RankRevealStrip({
  round,
  revealTestID,
  t,
}: {
  round: OrderCluesRound;
  revealTestID: string;
  t: BrioTheme;
}) {
  const fullChainAccessibility = round.secretOrder
    .map((item, idx) => `${idx + 1}. ${item}`)
    .join(' > ');

  return (
    <View
      testID={revealTestID}
      accessibilityLabel={`Verified order: ${fullChainAccessibility}`}
      style={[
        styles.revealStrip,
        {
          backgroundColor: t.dark ? hexAlpha(t.mint, 0.14) : t.mintSoft,
          borderColor: hexAlpha(t.mint, 0.55),
        },
      ]}>
      <View style={styles.revealChainRow}>
        {round.secretOrder.map((item, idx) => {
          const isTarget = idx === round.targetRankIndex;
          return (
            <View key={item} style={styles.revealNodeGroup}>
              <View
                style={[
                  styles.revealChip,
                  {
                    backgroundColor: isTarget
                      ? t.mint
                      : t.dark
                        ? '#1C284D'
                        : '#FFFFFF',
                    borderColor: isTarget ? t.mintLip : t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.revealChipText,
                    {
                      color: isTarget ? t.mintOn : t.ink,
                      fontFamily: isTarget ? BrioFonts.display : BrioFonts.semibold,
                    },
                  ]}>
                  {idx + 1}. {item}
                </Text>
              </View>
              {idx < round.secretOrder.length - 1 ? (
                <ChevronRight size={13} color={t.mintText} strokeWidth={2.6} />
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

type ChoiceTone = 'idle' | 'correct' | 'wrong' | 'hint';

function ChoiceKeycap({
  choice,
  onSelect,
  disabled,
  tone,
  buttonTestID,
  t,
}: {
  choice: OrderChoiceOption;
  onSelect: (itemName: string) => void;
  disabled: boolean;
  tone: ChoiceTone;
  buttonTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        text: t.mintOn,
        dot: '#FFFFFF',
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        text: t.coralOn,
        dot: '#FFFFFF',
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        text: t.mintText,
        dot: t.mint,
      };
    }
    return {
      bg: t.dark ? '#1B254A' : '#FFFDF8',
      border: t.dark ? 'rgba(180, 206, 255, 0.28)' : t.border,
      lip: t.dark ? '#0B1128' : t.cardLip,
      text: t.ink,
      dot: choice.accent,
    };
  }, [choice.accent, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={choice.name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        Animated.spring(pressY, {
          toValue: 2.5,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onSelect(choice.name);
      }}
      style={styles.choiceTouchWrap}>
      <Animated.View
        style={[
          styles.choiceKeycap,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View style={[styles.choiceDot, { backgroundColor: palette.dot }]} />
        <Text
          numberOfLines={1}
          style={[
            styles.choiceLabel,
            { color: palette.text, fontFamily: BrioFonts.display },
          ]}>
          {choice.name}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function ChoiceKeycapGrid({
  choices,
  onSelect,
  disabled,
  chosenItem,
  correctItem,
  feedbackKind,
  testIdPrefix,
  t,
}: {
  choices: readonly OrderChoiceOption[];
  onSelect: (itemName: string) => void;
  disabled: boolean;
  chosenItem: string | null;
  correctItem: string | null;
  feedbackKind: RoundFeedbackKind | null;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (itemName: string): ChoiceTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return itemName === chosenItem ? 'correct' : 'idle';
    }
    if (itemName === chosenItem) return 'wrong';
    if (itemName === correctItem) return 'hint';
    return 'idle';
  };

  if (choices.length <= 3) {
    return (
      <View style={styles.choicesGrid} testID={testId(GAME_ID, `${testIdPrefix}-grid`)}>
        <View style={styles.choicesRow}>
          {choices.map((choice) => (
            <ChoiceKeycap
              key={choice.id}
              choice={choice}
              onSelect={onSelect}
              disabled={disabled}
              tone={toneFor(choice.name)}
              buttonTestID={testId(GAME_ID, testIdPrefix, choice.id)}
              t={t}
            />
          ))}
        </View>
      </View>
    );
  }

  const topRow = choices.slice(0, 2);
  const bottomRow = choices.slice(2, 4);

  return (
    <View style={styles.choicesGrid} testID={testId(GAME_ID, `${testIdPrefix}-grid`)}>
      <View style={styles.choicesRow}>
        {topRow.map((choice) => (
          <ChoiceKeycap
            key={choice.id}
            choice={choice}
            onSelect={onSelect}
            disabled={disabled}
            tone={toneFor(choice.name)}
            buttonTestID={testId(GAME_ID, testIdPrefix, choice.id)}
            t={t}
          />
        ))}
      </View>
      <View style={styles.choicesRow}>
        {bottomRow.map((choice) => (
          <ChoiceKeycap
            key={choice.id}
            choice={choice}
            onSelect={onSelect}
            disabled={disabled}
            tone={toneFor(choice.name)}
            buttonTestID={testId(GAME_ID, testIdPrefix, choice.id)}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided tutorial mounted inside `<TutorialFrame>`.
 * - Step 0: 3-item chain (`Jade > Cobalt`, `Cobalt > Amber`) -> ask #1 Tallest (`Jade`).
 * - Step 1: 4-item clue chain with `"not shortest"` -> ask #3 (`Amber`).
 */
function OrderCluesTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{
    item: string;
    correct: boolean;
  } | null>(null);

  const demoRound = useMemo(() => buildTutorialRound(step), [step]);

  const handleSelect = useCallback(
    (item: string) => {
      if (attempt?.correct) return;
      const correct = item === demoRound.correctItem;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ item, correct });
    },
    [attempt?.correct, demoRound.correctItem],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact chain: 1. Jade > 2. Cobalt > 3. Amber. Jade is #1 tallest.',
          actionLabel: 'Next Puzzle',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Link the two clues: Jade > Cobalt > Amber. Tap Jade for #1 tallest.',
      };
    }

    if (attempt.correct) {
      return {
        status: 'correct',
        message:
          'Locked in! Jade > Cobalt sit above Amber, and Amber is not shortest — so Amber is #3.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'Jade and Cobalt are both above Amber, and Amber is not shortest — so Onyx must be #4 and Amber is #3.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <ClueParchmentCard
        round={demoRound}
        compact
        cardTestID={testId(GAME_ID, 'tutorial-parchment')}
        clueTestIdPrefix="tutorial-clue"
        t={t}
      />

      {attempt?.correct ? (
        <RankRevealStrip
          round={demoRound}
          revealTestID={testId(GAME_ID, 'tutorial-rank-reveal')}
          t={t}
        />
      ) : null}

      <View
        style={[
          styles.targetPromptBox,
          {
            backgroundColor: t.domains.logic.soft,
            borderColor: t.domains.logic.softBorder,
          },
        ]}>
        <View
          style={[
            styles.targetBadge,
            { backgroundColor: t.domains.logic.accent },
          ]}>
          <Text style={[styles.targetBadgeText, { fontFamily: BrioFonts.monoBold }]}>
            {demoRound.targetBadgeLabel}
          </Text>
        </View>
        <Text
          style={[
            styles.questionText,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {demoRound.questionText}
        </Text>
      </View>

      <ChoiceKeycapGrid
        choices={demoRound.choices}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenItem={attempt?.item ?? null}
        correctItem={attempt ? demoRound.correctItem : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function OrderCluesScreen(props: OrderCluesScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    orderCluesReducer,
    undefined,
    createInitialOrderCluesState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof orderCluesReducer>[1]) => {
    const current = stateRef.current;
    const next = orderCluesReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'playing' || current.phase === 'feedback') && !current.paused;
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [stageOpacity] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: OrderCluesRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageOpacity.setValue(1);
      return;
    }
    stageOpacity.setValue(0.84);
    const anim = Animated.timing(stageOpacity, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, stageOpacity, state.phase, state.roundIndex]);

  useEffect(() => {
    if (
      state.phase !== 'feedback' ||
      !state.lastFeedback ||
      state.lastFeedback.kind === 'correct' ||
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
        duration: 60,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -3,
        duration: 50,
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
  }, [reducedMotion, shakeX, state.lastFeedback, state.phase]);

  // First play opens the interactive tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe per-round countdown timer.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.roundDeadlineMs) {
        const next = applyAction({ type: 'round-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : MISS_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-round', nowMs: clock.now() });
    },
    feedbackDurationMs,
    `round-${state.roundIndex}`,
  );

  const summary = useMemo(
    () => computeSessionSummary(state.stats, state.config, state.forcedNormalized),
    [state.config, state.forcedNormalized, state.stats],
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
      state.config,
      state.forcedNormalized,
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
          roundLimitMs: state.config.roundLimitMs,
          minTier: state.config.minTier,
          maxTier: state.config.maxTier,
          settledAdaptiveLevel: state.staircase.level,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          timeoutCount: state.stats.timeoutCount,
          accuracy: finalSummary.accuracy,
          maxStreak: state.stats.maxStreak,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
          settledAdaptiveLevel: state.staircase.level,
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

  const handleSelectChoice = useCallback(
    (item: string) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', item, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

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

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const timerProgress =
    currentRound && currentRound.roundLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.roundLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.25;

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
        <OrderCluesTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: state.stats.streak >= 2 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 2 ? hexAlpha(t.amber, 0.55) : t.border,
                },
              ]}>
              <Flame
                size={15}
                color={state.stats.streak >= 2 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: state.stats.streak >= 2 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            {state.lastFeedback ? (
              <View
                testID={testId(GAME_ID, 'round-feedback')}
                style={[
                  styles.feedbackPill,
                  {
                    backgroundColor:
                      state.lastFeedback.kind === 'correct' ? t.mint : t.coral,
                  },
                ]}>
                {state.lastFeedback.kind === 'correct' ? (
                  <Check size={13} color="#FFFFFF" strokeWidth={3} />
                ) : (
                  <X size={13} color="#FFFFFF" strokeWidth={3} />
                )}
                <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
                  {state.lastFeedback.kind === 'correct'
                    ? `+${state.lastFeedback.pointsEarned}`
                    : state.lastFeedback.kind === 'timeout'
                      ? "TIME'S UP"
                      : 'MISS'}
                </Text>
              </View>
            ) : (
              <View
                testID={testId(GAME_ID, 'item-count-pill')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.logic.soft,
                    borderColor: t.domains.logic.softBorder,
                  },
                ]}>
                <Sparkles size={13} color={t.domains.logic.accent} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.logic.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {currentRound.items.length} {currentRound.domain.title}
                </Text>
              </View>
            )}

            <View
              testID={testId(GAME_ID, 'mean-rt')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Timer size={14} color={t.inkMuted} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {state.stats.meanCorrectRtMs !== null
                  ? `${(state.stats.meanCorrectRtMs / 1000).toFixed(1)}s`
                  : '—'}
              </Text>
            </View>
          </View>

          {/* Per-round countdown bar */}
          <View
            testID={testId(GAME_ID, 'round-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent ? t.coral : t.domains.logic.accent,
                },
              ]}
            />
          </View>

          {/* Clue parchment + target rank prompt */}
          <Animated.View
            style={[
              styles.stageWrap,
              {
                opacity: stageOpacity,
                transform: [{ translateX: shakeX }],
              },
            ]}>
            <ClueParchmentCard
              round={currentRound}
              cardTestID={testId(GAME_ID, 'clue-parchment')}
              clueTestIdPrefix="clue"
              t={t}
            />

            {state.phase === 'feedback' ? (
              <RankRevealStrip
                round={currentRound}
                revealTestID={testId(GAME_ID, 'rank-reveal')}
                t={t}
              />
            ) : null}

            <View
              testID={testId(GAME_ID, 'target-prompt')}
              style={[
                styles.targetPromptBox,
                {
                  backgroundColor: t.domains.logic.soft,
                  borderColor: t.domains.logic.softBorder,
                },
              ]}>
              <View
                style={[
                  styles.targetBadge,
                  { backgroundColor: t.domains.logic.accent },
                ]}>
                <Text style={[styles.targetBadgeText, { fontFamily: BrioFonts.monoBold }]}>
                  {currentRound.targetBadgeLabel}
                </Text>
              </View>
              <Text
                testID={testId(GAME_ID, 'question-text')}
                style={[
                  styles.questionText,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                {currentRound.questionText}
              </Text>
            </View>
          </Animated.View>

          {/* Sculpted item choice keycaps */}
          <ChoiceKeycapGrid
            choices={currentRound.choices}
            onSelect={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenItem={state.lastFeedback?.chosenItem ?? null}
            correctItem={state.lastFeedback?.correctItem ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="choice"
            t={t}
          />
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.roundsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Mean deduction time"
            value={
              summary.meanCorrectRtMs !== null
                ? `${(summary.meanCorrectRtMs / 1000).toFixed(1)} s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.maxStreak)}
            testID={testId(GAME_ID, 'result-best-streak')}
          />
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
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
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
  stageWrap: {
    gap: 9,
  },
  parchmentCard: {
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 9,
  },
  parchmentCardCompact: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 7,
  },
  parchmentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  domainTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  domainIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  domainTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  scaleTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  scaleTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  clueList: {
    gap: 7,
  },
  clueListCompact: {
    gap: 6,
  },
  clueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  clueRowCompact: {
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  clueBullet: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  clueBulletText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  clueTextWrap: {
    flex: 1,
  },
  clueText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
  clueTextCompact: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  revealStrip: {
    borderRadius: 13,
    borderWidth: 1.5,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  revealChainRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  revealNodeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  revealChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9,
    borderWidth: 1,
  },
  revealChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  targetPromptBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  targetBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  targetBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  questionText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    flexShrink: 1,
  },
  choicesGrid: {
    gap: 8,
  },
  choicesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  choiceTouchWrap: {
    flex: 1,
    minHeight: KEYCAP_MIN_HEIGHT,
  },
  choiceKeycap: {
    flex: 1,
    minHeight: KEYCAP_MIN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 15,
    borderWidth: 1.5,
    borderBottomWidth: 4,
  },
  choiceDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  choiceLabel: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
});
