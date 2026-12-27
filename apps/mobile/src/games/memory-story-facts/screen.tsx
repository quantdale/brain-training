/**
 * Chronicle Recall (`memory-story-facts`) — Blossom Lanterns episodic fact-binding screen.
 *
 * - Study phase: presents a structured Blossom Lantern parchment travel log with 1 or 2
 *   traveler cards (crisp bold attribute rows — no prose walls), a countdown bar, and a
 *   `Ready` button to skip remaining study time.
 * - Recall phase: closes the chronicle and asks a targeted binding question with a 2×2
 *   grid of sculpted choice buttons (`minHeight: Math.max(MIN_TOUCH_TARGET, 58)`).
 * - Feedback beat: highlights the correct binding (and identifies source-monitoring lures
 *   when the other traveler's attribute was chosen) before advancing automatically.
 * - Interactive 2-step `<TutorialFrame>`:
 *   - Step 0: 1-traveler card (Elena / Kyoto / Brass Compass) -> recall item.
 *   - Step 1: 2-traveler binding card (Kenji vs Nora) -> recall Kenji's city.
 */
import {
  ArrowRight,
  BookOpen,
  Check,
  Clock as ClockIcon,
  Compass,
  Flame,
  MapPin,
  Ship,
  Sparkles,
  Timer,
  User,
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
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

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
  ATTRIBUTE_LABELS,
  CHOICE_INDICES,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_STEPS,
  chronicleRecallReducer,
  computeSessionSummary,
  createInitialChronicleRecallState,
  meanOf,
  type ChoiceIndex,
  type ChronicleAttributeKey,
  type ChronicleChoice,
  type ChronicleEntry,
  type ChronicleRecallRound,
  type ChronicleRoundFeedback,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 560;
const MISS_FEEDBACK_MS = 960;
const CHOICE_BUTTON_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 58);
const READY_BUTTON_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 52);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface ChronicleRecallScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type ChoiceTone = 'idle' | 'correct' | 'wrong' | 'hint';

/** Small Blossom Lantern emblem for parchment chronicle headers. */
function LanternEmblem({ color, glow }: { readonly color: string; readonly glow: string }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ pointerEvents: 'none' }}>
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Line x1={12} y1={2} x2={12} y2={5} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
        <Rect x={8.5} y={5} width={7} height={2} rx={1} fill={color} />
        <Path
          d="M 7.5 7 C 5.5 10, 5.5 15, 7.5 18 L 16.5 18 C 18.5 15, 18.5 10, 16.5 7 Z"
          fill={glow}
          stroke={color}
          strokeWidth={1.6}
        />
        <Circle cx={12} cy={12.5} r={2.2} fill={color} opacity={0.85} />
        <Rect x={8.5} y={18} width={7} height={2} rx={1} fill={color} />
        <Line x1={12} y1={20} x2={12} y2={22.5} stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

function AttributeIcon({
  attribute,
  color,
}: {
  readonly attribute: ChronicleAttributeKey;
  readonly color: string;
}) {
  switch (attribute) {
    case 'city':
      return <MapPin size={14} color={color} strokeWidth={2.4} />;
    case 'item':
      return <Compass size={14} color={color} strokeWidth={2.4} />;
    case 'when':
      return <ClockIcon size={14} color={color} strokeWidth={2.4} />;
    case 'vessel':
      return <Ship size={14} color={color} strokeWidth={2.4} />;
  }
}

/** Structured Blossom Lantern parchment card listing 1 or 2 travelers and crisp fact rows. */
function ChronicleStudyCard({
  entries,
  compact = false,
  cardTestID,
  entryTestIdPrefix,
  t,
}: {
  readonly entries: readonly ChronicleEntry[];
  readonly compact?: boolean;
  readonly cardTestID: string;
  readonly entryTestIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const parchmentBg = t.dark ? '#1B1A36' : '#FFFBF3';
  const cardBorder = t.dark ? 'rgba(244, 152, 178, 0.34)' : t.domains.memory.softBorder;
  const cardLip = t.dark ? '#0B0B1E' : '#D9B6BE';
  const rodColor = t.dark ? '#5A4A7C' : '#C9976B';
  const rodCapColor = t.dark ? '#8770B5' : '#96663B';
  const entryBg = t.dark ? 'rgba(255, 255, 255, 0.05)' : '#FFFFFF';
  const entryBorder = t.dark ? 'rgba(244, 152, 178, 0.24)' : '#EED5DC';
  const rowDivider = t.dark ? 'rgba(255, 255, 255, 0.08)' : '#F5E4E9';

  return (
    <View
      testID={cardTestID}
      style={[
        styles.parchmentCard,
        compact ? styles.parchmentCardCompact : null,
        {
          backgroundColor: parchmentBg,
          borderColor: cardBorder,
          borderBottomColor: cardLip,
        },
      ]}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.scrollRodRow, { pointerEvents: 'none' }]}>
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
        <View style={[styles.scrollRodBar, { backgroundColor: rodColor }]} />
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
      </View>

      <View style={styles.cardHeaderRow}>
        <LanternEmblem
          color={t.domains.memory.accent}
          glow={hexAlpha(t.domains.memory.accent, t.dark ? 0.28 : 0.16)}
        />
        <Text
          style={[
            styles.cardHeaderBadge,
            { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
          ]}>
          CHRONICLE · {entries.length === 2 ? '2 TRAVELERS' : '1 TRAVELER'}
        </Text>
      </View>

      <View style={styles.entriesColumn}>
        {entries.map((entry, entryIdx) => {
          const badgeTint = entryIdx === 0 ? t.domains.memory : t.domains.language;
          return (
            <View
              key={`${entry.traveler}-${entryIdx}`}
              testID={testId(GAME_ID, entryTestIdPrefix, String(entryIdx))}
              style={[
                styles.travelerCard,
                compact ? styles.travelerCardCompact : null,
                {
                  backgroundColor: entryBg,
                  borderColor: entryBorder,
                },
              ]}>
              <View style={styles.travelerHeader}>
                <View
                  style={[
                    styles.travelerBadge,
                    {
                      backgroundColor: badgeTint.soft,
                      borderColor: badgeTint.softBorder,
                    },
                  ]}>
                  <User size={13} color={badgeTint.softText} strokeWidth={2.6} />
                  <Text
                    testID={testId(GAME_ID, entryTestIdPrefix, 'name', String(entryIdx))}
                    style={[
                      styles.travelerName,
                      { color: badgeTint.softText, fontFamily: BrioFonts.display },
                    ]}>
                    {entry.traveler}
                  </Text>
                </View>
              </View>

              <View style={styles.factRows}>
                {entry.facts.map((fact, factIdx) => (
                  <View
                    key={fact.key}
                    style={[
                      styles.factRow,
                      factIdx > 0
                        ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: rowDivider }
                        : null,
                    ]}>
                    <View style={styles.factLabelWrap}>
                      <AttributeIcon attribute={fact.key} color={t.inkMuted} />
                      <Text
                        style={[
                          styles.factLabel,
                          { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                        ]}>
                        {fact.label.toUpperCase()}
                      </Text>
                    </View>
                    <Text
                      testID={testId(
                        GAME_ID,
                        entryTestIdPrefix,
                        String(entryIdx),
                        fact.key,
                      )}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[
                        styles.factValue,
                        compact ? styles.factValueCompact : null,
                        { color: t.ink, fontFamily: BrioFonts.semibold },
                      ]}>
                      {fact.value}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })}
      </View>

      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.scrollRodRow, { pointerEvents: 'none' }]}>
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
        <View style={[styles.scrollRodBar, { backgroundColor: rodColor }]} />
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
      </View>
    </View>
  );
}

/** Closed parchment recall prompt card asking the targeted binding question. */
function ChronicleQuestionCard({
  question,
  targetAttribute,
  travelerCount,
  feedback,
  compact = false,
  cardTestID,
  questionTestID,
  t,
}: {
  readonly question: string;
  readonly targetAttribute: ChronicleAttributeKey;
  readonly travelerCount: 1 | 2;
  readonly feedback: ChronicleRoundFeedback | null;
  readonly compact?: boolean;
  readonly cardTestID: string;
  readonly questionTestID: string;
  readonly t: BrioTheme;
}) {
  const parchmentBg = t.dark ? '#1B1A36' : '#FFFBF3';
  const cardBorder =
    feedback === null
      ? t.dark
        ? 'rgba(244, 152, 178, 0.36)'
        : t.domains.memory.softBorder
      : feedback.correct
        ? t.mint
        : t.coral;
  const cardLip =
    feedback === null
      ? t.dark
        ? '#0B0B1E'
        : '#D9B6BE'
      : feedback.correct
        ? t.mintLip
        : t.coralLip;
  const rodColor = t.dark ? '#5A4A7C' : '#C9976B';
  const rodCapColor = t.dark ? '#8770B5' : '#96663B';

  return (
    <View
      testID={cardTestID}
      style={[
        styles.parchmentCard,
        compact ? styles.parchmentCardCompact : null,
        {
          backgroundColor: parchmentBg,
          borderColor: cardBorder,
          borderBottomColor: cardLip,
          borderWidth: feedback !== null ? 2 : 1.5,
        },
      ]}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.scrollRodRow, { pointerEvents: 'none' }]}>
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
        <View style={[styles.scrollRodBar, { backgroundColor: rodColor }]} />
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
      </View>

      <View style={styles.questionHeaderRow}>
        <View
          style={[
            styles.attrChip,
            {
              backgroundColor: t.domains.memory.soft,
              borderColor: t.domains.memory.softBorder,
            },
          ]}>
          <AttributeIcon attribute={targetAttribute} color={t.domains.memory.softText} />
          <Text
            style={[
              styles.attrChipText,
              { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
            ]}>
            {ATTRIBUTE_LABELS[targetAttribute].toUpperCase()}
            {travelerCount === 2 ? ' · BINDING' : ''}
          </Text>
        </View>

        {feedback !== null ? (
          <View
            testID={testId(GAME_ID, 'round-feedback')}
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedback.correct ? t.mintSoft : t.coralSoft,
                borderColor: feedback.correct ? t.mint : t.coral,
              },
            ]}>
            {feedback.correct ? (
              <Check size={12} color={t.mintText} strokeWidth={3} />
            ) : (
              <X size={12} color={t.coralText} strokeWidth={3} />
            )}
            <Text
              numberOfLines={1}
              style={[
                styles.feedbackPillText,
                {
                  color: feedback.correct ? t.mintText : t.coralText,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {feedback.correct
                ? `+${feedback.pointsEarned}`
                : feedback.hitSourceLure && feedback.lureOwner
                  ? `${feedback.lureOwner}'s · ${feedback.correctValue}`
                  : feedback.correctValue}
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.closedSealPill,
              { backgroundColor: t.surfaceAlt, borderColor: t.border },
            ]}>
            <BookOpen size={12} color={t.inkMuted} strokeWidth={2.3} />
            <Text
              style={[
                styles.closedSealText,
                { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
              ]}>
              RECALL
            </Text>
          </View>
        )}
      </View>

      <Text
        testID={questionTestID}
        style={[
          styles.questionText,
          compact ? styles.questionTextCompact : null,
          { color: t.ink, fontFamily: BrioFonts.serif },
        ]}>
        {question}
      </Text>

      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.scrollRodRow, { pointerEvents: 'none' }]}>
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
        <View style={[styles.scrollRodBar, { backgroundColor: rodColor }]} />
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
      </View>
    </View>
  );
}

/** Sculpted 3D recall choice button (`minHeight: Math.max(MIN_TOUCH_TARGET, 58)`). */
function ChoiceButton({
  choice,
  onSelect,
  disabled,
  tone,
  reducedMotion,
  buttonTestID,
  t,
}: {
  readonly choice: ChronicleChoice;
  readonly onSelect: (index: ChoiceIndex) => void;
  readonly disabled: boolean;
  readonly tone: ChoiceTone;
  readonly reducedMotion: boolean;
  readonly buttonTestID: string;
  readonly t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const visual = useMemo(() => {
    if (tone === 'correct' || tone === 'hint') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.42),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.42),
        lip: t.coralLip,
        fg: t.coralOn,
      };
    }
    if (disabled) {
      return {
        bg: t.disabledFill,
        border: t.disabledBorder,
        lip: t.disabledBorder,
        fg: t.disabledInk,
      };
    }
    if (t.dark) {
      return {
        bg: '#232046',
        border: 'rgba(244, 152, 178, 0.34)',
        lip: '#110F27',
        fg: '#FFF7FA',
      };
    }
    return {
      bg: '#FFFFFF',
      border: '#E5C6CF',
      lip: '#C89EA9',
      fg: '#2B1F2E',
    };
  }, [disabled, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={choice.label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) {
          pressY.setValue(0);
          return;
        }
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onSelect(choice.index);
      }}
      style={styles.choicePressable}>
      <Animated.View
        style={[
          styles.choiceFace,
          {
            backgroundColor: visual.bg,
            borderColor: visual.border,
            borderBottomColor: visual.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          numberOfLines={2}
          adjustsFontSizeToFit
          style={[
            styles.choiceLabel,
            { color: visual.fg, fontFamily: BrioFonts.display },
          ]}>
          {choice.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** 2×2 grid of sculpted answer choices. */
function ChoiceGrid({
  choices,
  onSelectIndex,
  disabled,
  chosenIndex,
  correctIndex,
  revealFeedback,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  readonly choices: readonly ChronicleChoice[];
  readonly onSelectIndex: (index: ChoiceIndex) => void;
  readonly disabled: boolean;
  readonly chosenIndex: ChoiceIndex | null;
  readonly correctIndex: ChoiceIndex;
  readonly revealFeedback: boolean;
  readonly reducedMotion: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const toneFor = (index: ChoiceIndex): ChoiceTone => {
    if (!revealFeedback) return 'idle';
    if (index === correctIndex) {
      return chosenIndex === correctIndex ? 'correct' : 'hint';
    }
    if (index === chosenIndex) return 'wrong';
    return 'idle';
  };

  return (
    <View style={styles.choiceGrid} testID={testId(GAME_ID, testIdPrefix, 'choices')}>
      <View style={styles.choiceRow}>
        {choices.slice(0, 2).map((choice) => (
          <ChoiceButton
            key={choice.index}
            choice={choice}
            onSelect={onSelectIndex}
            disabled={disabled}
            tone={toneFor(choice.index)}
            reducedMotion={reducedMotion}
            buttonTestID={testId(GAME_ID, testIdPrefix, 'choice', String(choice.index))}
            t={t}
          />
        ))}
      </View>
      <View style={styles.choiceRow}>
        {choices.slice(2, 4).map((choice) => (
          <ChoiceButton
            key={choice.index}
            choice={choice}
            onSelect={onSelectIndex}
            disabled={disabled}
            tone={toneFor(choice.index)}
            reducedMotion={reducedMotion}
            buttonTestID={testId(GAME_ID, testIdPrefix, 'choice', String(choice.index))}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`:
 * - Step 0: 1-traveler card (Elena / Kyoto / Brass Compass) -> recall item.
 * - Step 1: 2-traveler binding card (Kenji vs Nora) -> recall Kenji's city.
 */
function ChronicleRecallTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  readonly onComplete: () => void;
  readonly onSkip?: () => void;
  readonly reducedMotion: boolean;
  readonly t: BrioTheme;
}) {
  const [stepIdx, setStepIdx] = useState<0 | 1>(0);
  const [subPhase, setSubPhase] = useState<'study' | 'recall'>('study');
  const [attempt, setAttempt] = useState<{
    readonly choiceIndex: ChoiceIndex;
    readonly correct: boolean;
    readonly isSourceLure: boolean;
    readonly lureOwner?: string;
  } | null>(null);

  const spec = TUTORIAL_STEPS[stepIdx];

  const tutorialEntries: readonly ChronicleEntry[] = useMemo(
    () =>
      spec.entries.map((entry) => ({
        traveler: entry.traveler,
        city: entry.city,
        item: entry.item,
        when: entry.when,
        facts: [
          { key: 'city', label: ATTRIBUTE_LABELS.city, value: entry.city },
          { key: 'item', label: ATTRIBUTE_LABELS.item, value: entry.item },
          { key: 'when', label: ATTRIBUTE_LABELS.when, value: entry.when },
        ],
      })),
    [spec],
  );

  const tutorialChoices: readonly ChronicleChoice[] = useMemo(
    () =>
      spec.choices.map((choice, idx) => ({
        index: CHOICE_INDICES[idx],
        label: choice.label,
        isCorrect: choice.isCorrect,
        isSourceLure: choice.isSourceLure,
        ...(choice.lureOwner !== undefined ? { lureOwner: choice.lureOwner } : {}),
      })),
    [spec],
  );

  const correctIndex: ChoiceIndex =
    tutorialChoices.find((choice) => choice.isCorrect)?.index ?? 0;

  const handleReady = useCallback(() => {
    liveAudioHaptics.feedback('tap');
    setSubPhase('recall');
    setAttempt(null);
  }, []);

  const handlePick = useCallback(
    (choiceIndex: ChoiceIndex) => {
      if (attempt?.correct) return;
      const picked = tutorialChoices[choiceIndex];
      if (!picked) return;
      liveAudioHaptics.feedback(picked.isCorrect ? 'correct' : 'wrong');
      setAttempt({
        choiceIndex,
        correct: picked.isCorrect,
        isSourceLure: picked.isSourceLure,
        ...(picked.lureOwner !== undefined ? { lureOwner: picked.lureOwner } : {}),
      });
    },
    [attempt?.correct, tutorialChoices],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (subPhase !== 'recall' || !attempt) return null;
    if (stepIdx === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Elena carried the Brass Compass.',
          actionLabel: 'Next Step',
          onAction: () => {
            setStepIdx(1);
            setSubPhase('study');
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Check Elena’s relic — tap Brass Compass.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Kenji visited Oslo, while Nora visited Lisbon.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: attempt.isSourceLure && attempt.lureOwner
        ? `${attempt.lureOwner} visited Lisbon — pick Kenji’s city (Oslo).`
        : 'Match the right traveler — Kenji visited Oslo.',
    };
  }, [attempt, onComplete, stepIdx, subPhase]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      {subPhase === 'study' ? (
        <View style={styles.tutorialColumn}>
          <ChronicleStudyCard
            entries={tutorialEntries}
            compact
            cardTestID={testId(GAME_ID, 'tutorial-card')}
            entryTestIdPrefix="tutorial-entry"
            t={t}
          />
          <Pressable
            testID={testId(GAME_ID, 'tutorial-ready')}
            accessibilityRole="button"
            accessibilityLabel="Ready"
            onPress={handleReady}
            style={[
              styles.readyButton,
              {
                backgroundColor: t.domains.memory.accent,
                borderColor: hexAlpha('#FFFFFF', 0.26),
                borderBottomColor: t.domains.memory.lip,
              },
            ]}>
            <Text
              style={[
                styles.readyButtonText,
                { color: t.domains.memory.onAccent, fontFamily: BrioFonts.display },
              ]}>
              Ready
            </Text>
            <ArrowRight size={18} color={t.domains.memory.onAccent} strokeWidth={2.8} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.tutorialColumn}>
          <ChronicleQuestionCard
            question={spec.question}
            targetAttribute={spec.targetAttribute}
            travelerCount={spec.entries.length === 2 ? 2 : 1}
            feedback={null}
            compact
            cardTestID={testId(GAME_ID, 'tutorial-question-card')}
            questionTestID={testId(GAME_ID, 'tutorial-question')}
            t={t}
          />
          <ChoiceGrid
            choices={tutorialChoices}
            onSelectIndex={handlePick}
            disabled={Boolean(attempt?.correct)}
            chosenIndex={attempt?.choiceIndex ?? null}
            correctIndex={correctIndex}
            revealFeedback={Boolean(attempt)}
            reducedMotion={reducedMotion}
            testIdPrefix="tutorial"
            t={t}
          />
        </View>
      )}
    </TutorialFrame>
  );
}

export default function ChronicleRecallScreen(props: ChronicleRecallScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed, persistSession } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    chronicleRecallReducer,
    undefined,
    createInitialChronicleRecallState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof chronicleRecallReducer>[1]) => {
    const current = stateRef.current;
    const next = chronicleRecallReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'study' ||
          current.phase === 'recall' ||
          current.phase === 'feedback') &&
        !current.paused
      );
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: ChronicleRecallRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession =
    state.phase === 'study' || state.phase === 'recall' || state.phase === 'feedback';

  // Crisp entry spring when a chronicle card or recall prompt appears.
  useEffect(() => {
    if ((state.phase !== 'study' && state.phase !== 'recall') || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.96);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 440,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [cardScale, reducedMotion, state.phase, state.roundIndex]);

  // Subtle horizontal shake on a recall miss.
  useEffect(() => {
    if (!state.lastFeedback || state.lastFeedback.correct || reducedMotion) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -6,
        duration: 40,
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
        toValue: 0,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, shakeX, state.lastFeedback]);

  // Open the interactive tutorial on first play.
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
        applyAction({ type: 'study-complete', nowMs });
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat before advancing to the next chronicle or results.
  const feedbackDurationMs = state.lastFeedback?.correct
    ? CORRECT_FEEDBACK_MS
    : MISS_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-round', nowMs: clock.now() });
    },
    feedbackDurationMs,
    `feedback-${state.roundIndex}`,
  );

  const summary = useMemo(
    () => computeSessionSummary(state.stats, state.forcedNormalized),
    [state.forcedNormalized, state.stats],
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
    const finalSummary = computeSessionSummary(state.stats, state.forcedNormalized);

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
          travelerCount: state.config.travelerCount,
          attributesPerTraveler: state.config.attributesPerTraveler,
          studyMs: state.config.studyMs,
          contentVersion: CONTENT_VERSION,
          adaptiveLevel: state.staircase.level,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          sourceLureErrors: state.stats.sourceLureErrors,
          sourceBindingRounds: state.stats.sourceBindingRounds,
          perfectBindings: state.stats.perfectBindings,
          accuracy: finalSummary.accuracy,
          bindingAccuracy: finalSummary.bindingAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          adaptiveLevel: state.staircase.level,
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
    persistSession,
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

  const handleReadyNow = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'study' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'study-complete', nowMs: clock.now() });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, clock, session]);

  const handleSelectChoice = useCallback(
    (choiceIndex: ChoiceIndex) => {
      const current = stateRef.current;
      if (current.phase !== 'recall' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({
        type: 'select-choice',
        choiceIndex,
        nowMs: clock.now(),
      });
      if (next === null) return;
      liveAudioHaptics.feedback(next.lastFeedback?.correct ? 'correct' : 'wrong');
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts: Enter/Space to skip study; 1-4 to pick recall choices.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.paused) return;
    if (state.phase !== 'study' && state.phase !== 'recall') return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (state.phase === 'study') {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleReadyNow();
        }
        return;
      }
      if (event.key === '1') {
        event.preventDefault();
        handleSelectChoice(0);
      } else if (event.key === '2') {
        event.preventDefault();
        handleSelectChoice(1);
      } else if (event.key === '3') {
        event.preventDefault();
        handleSelectChoice(2);
      } else if (event.key === '4') {
        event.preventDefault();
        handleSelectChoice(3);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleReadyNow, handleSelectChoice, state.paused, state.phase]);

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

  const liveMeanRt = meanOf(state.stats.reactionTimesMs);
  const studyProgress =
    currentRound && currentRound.studyMs > 0
      ? Math.max(0, Math.min(1, state.studyRemainingMs / currentRound.studyMs))
      : 0;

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
        <ChronicleRecallTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame, Adaptive tier, Mean RT */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: state.stats.streak >= 3 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 3 ? hexAlpha(t.amber, 0.55) : t.border,
                },
              ]}>
              <Flame
                size={15}
                color={state.stats.streak >= 3 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: state.stats.streak >= 3 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            {state.difficulty === 'adaptive' ? (
              <View
                testID={testId(GAME_ID, 'adaptive-tier')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.memory.soft,
                    borderColor: t.domains.memory.softBorder,
                  },
                ]}>
                <Sparkles size={13} color={t.domains.memory.softText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  L{state.staircase.level + 1}
                </Text>
              </View>
            ) : null}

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
                {liveMeanRt !== null ? `${liveMeanRt} ms` : '— ms'}
              </Text>
            </View>
          </View>

          {state.phase === 'study' ? (
            <View style={styles.phaseStack}>
              <View
                testID={testId(GAME_ID, 'study-timer-bar')}
                style={[styles.timerTrack, { backgroundColor: t.track }]}>
                <View
                  style={[
                    styles.timerFill,
                    {
                      width: `${Math.round(studyProgress * 100)}%`,
                      backgroundColor:
                        studyProgress <= 0.25 ? t.coral : t.domains.memory.accent,
                    },
                  ]}
                />
              </View>

              <Animated.View style={{ transform: [{ scale: cardScale }] }}>
                <ChronicleStudyCard
                  entries={currentRound.entries}
                  cardTestID={testId(GAME_ID, 'study-card')}
                  entryTestIdPrefix="study-entry"
                  t={t}
                />
              </Animated.View>

              <Pressable
                testID={testId(GAME_ID, 'ready-now')}
                accessibilityRole="button"
                accessibilityLabel="Ready"
                disabled={state.paused}
                onPress={handleReadyNow}
                style={[
                  styles.readyButton,
                  {
                    backgroundColor: t.domains.memory.accent,
                    borderColor: hexAlpha('#FFFFFF', 0.25),
                    borderBottomColor: t.domains.memory.lip,
                  },
                ]}>
                <Text
                  style={[
                    styles.readyButtonText,
                    { color: t.domains.memory.onAccent, fontFamily: BrioFonts.display },
                  ]}>
                  Ready
                </Text>
                <ArrowRight size={18} color={t.domains.memory.onAccent} strokeWidth={2.8} />
              </Pressable>
            </View>
          ) : null}

          {state.phase === 'recall' || state.phase === 'feedback' ? (
            <View style={styles.phaseStack}>
              <Animated.View
                style={{
                  transform: [{ scale: cardScale }, { translateX: shakeX }],
                }}>
                <ChronicleQuestionCard
                  question={currentRound.question}
                  targetAttribute={currentRound.targetAttribute}
                  travelerCount={currentRound.travelerCount}
                  feedback={state.phase === 'feedback' ? state.lastFeedback : null}
                  cardTestID={testId(GAME_ID, 'question-card')}
                  questionTestID={testId(GAME_ID, 'question-text')}
                  t={t}
                />
              </Animated.View>

              <ChoiceGrid
                choices={currentRound.choices}
                onSelectIndex={handleSelectChoice}
                disabled={state.paused || state.phase === 'feedback'}
                chosenIndex={
                  state.phase === 'feedback' ? (state.lastFeedback?.chosenIndex ?? null) : null
                }
                correctIndex={currentRound.correctIndex}
                revealFeedback={state.phase === 'feedback'}
                reducedMotion={reducedMotion}
                testIdPrefix="play"
                t={t}
              />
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.roundsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          {state.stats.sourceBindingRounds > 0 ? (
            <StatRow
              label="Source bindings"
              value={`${state.stats.perfectBindings}/${state.stats.sourceBindingRounds}`}
              testID={testId(GAME_ID, 'result-bindings')}
            />
          ) : null}
          {state.stats.sourceLureErrors > 0 ? (
            <StatRow
              label="Source lure slips"
              value={String(state.stats.sourceLureErrors)}
              testID={testId(GAME_ID, 'result-source-lures')}
            />
          ) : null}
          <StatRow
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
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
    gap: 12,
  },
  phaseStack: {
    gap: 12,
  },
  tutorialColumn: {
    width: '100%',
    gap: 12,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryValue: {
    fontSize: 13,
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
  parchmentCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 11,
  },
  parchmentCardCompact: {
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 8,
  },
  scrollRodRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  scrollRodCap: {
    width: 10,
    height: 6,
    borderRadius: 3,
  },
  scrollRodBar: {
    flex: 1,
    height: 3,
    borderRadius: 999,
    opacity: 0.72,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  cardHeaderBadge: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  entriesColumn: {
    width: '100%',
    gap: 10,
  },
  travelerCard: {
    width: '100%',
    borderRadius: 15,
    borderWidth: 1.25,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 8,
  },
  travelerCardCompact: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    gap: 6,
  },
  travelerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  travelerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  travelerName: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  factRows: {
    width: '100%',
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 6,
  },
  factLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  factLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  factValue: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'right',
    flexShrink: 1,
  },
  factValueCompact: {
    fontSize: 14.5,
  },
  questionHeaderRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  attrChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  attrChipText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  closedSealPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  closedSealText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '58%',
  },
  feedbackPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  questionText: {
    fontSize: 24,
    lineHeight: 30,
    textAlign: 'center',
    paddingVertical: 10,
  },
  questionTextCompact: {
    fontSize: 20,
    lineHeight: 26,
    paddingVertical: 6,
  },
  choiceGrid: {
    width: '100%',
    gap: 10,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 10,
  },
  choicePressable: {
    flex: 1,
    minHeight: CHOICE_BUTTON_MIN_HEIGHT,
  },
  choiceFace: {
    flex: 1,
    minHeight: CHOICE_BUTTON_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceLabel: {
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  readyButton: {
    width: '100%',
    minHeight: READY_BUTTON_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  readyButtonText: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
});
