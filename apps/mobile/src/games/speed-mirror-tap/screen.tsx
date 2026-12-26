/**
 * Dual Key (`speed-mirror-tap`) — Speed + Flexibility 4-lane visual-motor
 * reflex & Double-Pearl combo sprint screen.
 *
 * Coral Currents visual craft:
 *  - Four sculpted vertical Coral Currents lanes (`0..3`), each paired with a
 *    distinct colorblind-safe SVG emblem + key number (`1: Wave`, `2: Shell`,
 *    `3: Star`, `4: Anchor`).
 *  - Single-Pearl beats illuminate one aqua column; Double-Pearl beats illuminate
 *    two golden-amber columns that can be struck in ANY order — locking emerald
 *    as each pearl is tapped!
 *  - Four tactile 3D lane keys (`minHeight: 72`, `onPressIn` with double-fire
 *    guard + Web `1/2/3/4` keyboard bindings) sit directly beneath their lanes.
 */
import { Check, Flame, Sparkles, Timer, X } from 'lucide-react-native';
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
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';

import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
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
  LANES,
  LANE_DESCRIPTORS,
  SCORING_VERSION,
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  computeSessionSummary,
  createInitialDualKeyState,
  dualKeyReducer,
  laneDescriptorFor,
  meanOf,
  type BeatFeedbackKind,
  type DualKeyBeat,
  type LaneEmblem,
  type LaneIndex,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 230;
const MISS_FEEDBACK_MS = 430;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const LANE_CENTERS: readonly number[] = [46, 122, 198, 274] as const;
const LANE_COL_WIDTH = 62;
const PEARL_Y = 116;

export interface DualKeyScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Distinct colorblind-safe Coral Currents SVG emblems rendered both inside
 * the reef columns and on the 4 tactile lane keys.
 * Normalized to a `24 x 24` coordinate system centered at `(0, 0)`.
 */
function LaneEmblemSvgNodes({
  emblem,
  color,
  strokeWidth = 2.1,
}: {
  emblem: LaneEmblem;
  color: string;
  strokeWidth?: number;
}) {
  switch (emblem) {
    case 'wave':
      return (
        <G>
          <Path
            d="M -9 -2 C -6 -7 -2 -7 0 -2 C 2 3 6 3 9 -2"
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <Path
            d="M -9 5 C -6 0 -2 0 0 5 C 2 10 6 10 9 5"
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </G>
      );
    case 'shell':
      return (
        <G>
          <Path
            d="M -8 5 C -9 -4 -5 -9 0 -9 C 5 -9 9 -4 8 5 L 4 8 L -4 8 Z"
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          <Line
            x1={0}
            y1={-8.5}
            x2={0}
            y2={7.5}
            stroke={color}
            strokeWidth={strokeWidth * 0.78}
            strokeLinecap="round"
          />
          <Line
            x1={-4.6}
            y1={-6.5}
            x2={-2.5}
            y2={7.2}
            stroke={color}
            strokeWidth={strokeWidth * 0.7}
            strokeLinecap="round"
          />
          <Line
            x1={4.6}
            y1={-6.5}
            x2={2.5}
            y2={7.2}
            stroke={color}
            strokeWidth={strokeWidth * 0.7}
            strokeLinecap="round"
          />
        </G>
      );
    case 'star':
      return (
        <Polygon
          points="0,-9.5 2.7,-3.1 9.5,-2.5 4.3,2 5.9,8.8 0,5.2 -5.9,8.8 -4.3,2 -9.5,-2.5 -2.7,-3.1"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'anchor':
      return (
        <G>
          <Circle
            cx={0}
            cy={-6.8}
            r={2.4}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth * 0.9}
          />
          <Line
            x1={0}
            y1={-4.4}
            x2={0}
            y2={8.2}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <Line
            x1={-5.5}
            y1={-1.2}
            x2={5.5}
            y2={-1.2}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <Path
            d="M -7.8 3.2 C -7.4 7.8 -3.6 9.2 0 9.2 C 3.6 9.2 7.4 7.8 7.8 3.2"
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </G>
      );
  }
}

function LaneEmblemIcon({
  emblem,
  size,
  color,
}: {
  emblem: LaneEmblem;
  size: number;
  color: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="-12 -12 24 24">
      <LaneEmblemSvgNodes emblem={emblem} color={color} strokeWidth={2.05} />
    </Svg>
  );
}

type LaneVisualState = 'idle' | 'active' | 'locked' | 'wrong' | 'missed';

function resolveLaneVisualState(
  lane: LaneIndex,
  targetLanes: readonly LaneIndex[],
  lockedLanes: readonly LaneIndex[],
  feedbackKind: BeatFeedbackKind | null,
  wrongLane: LaneIndex | null,
): LaneVisualState {
  if (feedbackKind === 'wrong' && wrongLane === lane) return 'wrong';
  if (lockedLanes.includes(lane)) return 'locked';
  const isTarget = targetLanes.includes(lane);
  if (isTarget) {
    if (feedbackKind === 'wrong' || feedbackKind === 'timeout') return 'missed';
    return 'active';
  }
  return 'idle';
}

/**
 * Sculpted 4-Lane Coral Currents SVG stage.
 * Renders four luminous vertical reef conduits with glowing Single-Pearl (aqua)
 * or Double-Pearl (golden-amber) orbs and instant emerald lock feedback.
 */
function CoralReefLanesStage({
  targetLanes,
  isDouble,
  lockedLanes,
  wavePhase,
  feedbackKind,
  wrongLane,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  targetLanes: readonly LaneIndex[];
  isDouble: boolean;
  lockedLanes: readonly LaneIndex[];
  wavePhase: number;
  feedbackKind: BeatFeedbackKind | null;
  wrongLane: LaneIndex | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const seaGradId = `${gradientPrefix}-sea`;
  const singleBeamId = `${gradientPrefix}-single-beam`;
  const doubleBeamId = `${gradientPrefix}-double-beam`;
  const lockBeamId = `${gradientPrefix}-lock-beam`;

  const seaTop = t.dark ? '#082034' : '#CCF3F1';
  const seaMid = t.dark ? '#0D334A' : '#85DBE1';
  const seaLow = t.dark ? '#0F465C' : '#35B0BF';
  const reefBack = t.dark ? '#08273A' : '#1E8A9C';
  const reefFront = t.dark ? '#061A2B' : '#126A7B';
  const filamentColor = t.dark
    ? 'rgba(140, 238, 248, 0.2)'
    : 'rgba(255, 255, 255, 0.5)';

  const laneIdleFill = t.dark ? 'rgba(9, 34, 52, 0.62)' : 'rgba(240, 253, 255, 0.56)';
  const laneIdleStroke = t.dark
    ? 'rgba(120, 220, 235, 0.22)'
    : 'rgba(10, 114, 130, 0.22)';
  const idleEmblemColor = t.dark
    ? 'rgba(154, 224, 236, 0.36)'
    : 'rgba(10, 102, 118, 0.34)';

  const activeAccent = isDouble ? '#F59E0B' : '#0891B2';
  const activePearlFill = isDouble
    ? t.dark
      ? '#4A2C0A'
      : '#FFF9E6'
    : t.dark
      ? '#0A3B4E'
      : '#ECFEFF';
  const activePearlStroke = isDouble
    ? t.dark
      ? '#FCD34D'
      : '#B45309'
    : t.dark
      ? '#38E0D8'
      : '#0E7490';
  const activeEmblemColor = isDouble
    ? t.dark
      ? '#FEF3C7'
      : '#92400E'
    : t.dark
      ? '#CFFAFE'
      : '#0A5E70';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : isDouble
          ? t.amber
          : t.dark
            ? 'rgba(100, 224, 238, 0.38)'
            : '#4BB4C4';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : isDouble
          ? t.amberLip
          : t.dark
            ? '#051524'
            : '#1A7B8C';

  const waveShift = (wavePhase % 4) * 5 - 7.5;
  const lockedCount = lockedLanes.length;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'reef-stage')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: isDouble || feedbackKind !== null ? 2 : 1.5,
          backgroundColor: seaMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={seaGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={seaTop} />
            <Stop offset="60%" stopColor={seaMid} />
            <Stop offset="100%" stopColor={seaLow} />
          </LinearGradient>
          <LinearGradient id={singleBeamId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#67E8F9" stopOpacity={t.dark ? '0.45' : '0.68'} />
            <Stop offset="100%" stopColor="#0891B2" stopOpacity={t.dark ? '0.18' : '0.28'} />
          </LinearGradient>
          <LinearGradient id={doubleBeamId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#FDE68A" stopOpacity={t.dark ? '0.46' : '0.72'} />
            <Stop offset="100%" stopColor="#D97706" stopOpacity={t.dark ? '0.18' : '0.28'} />
          </LinearGradient>
          <LinearGradient id={lockBeamId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#6EE7B7" stopOpacity={t.dark ? '0.52' : '0.72'} />
            <Stop offset="100%" stopColor="#10B981" stopOpacity={t.dark ? '0.2' : '0.3'} />
          </LinearGradient>
        </Defs>

        {/* Ocean gradient backdrop */}
        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${seaGradId})`}
        />

        {/* Subtle golden current sheen on Double-Pearl beats */}
        {isDouble ? (
          <Rect
            x={0}
            y={0}
            width={STAGE_VIEWBOX_WIDTH}
            height={STAGE_VIEWBOX_HEIGHT}
            fill={t.amber}
            opacity={t.dark ? 0.16 : 0.11}
          />
        ) : null}

        {/* Flowing horizontal current ribbons behind the four lanes */}
        <Path
          d={`M 0 ${78 + waveShift * 0.4} Q 80 ${68 + waveShift * 0.4} 160 ${78 + waveShift * 0.4} T 320 ${78 + waveShift * 0.4}`}
          fill="none"
          stroke={filamentColor}
          strokeWidth={1.4}
        />
        <Path
          d={`M 0 ${154 - waveShift * 0.4} Q 80 ${164 - waveShift * 0.4} 160 ${154 - waveShift * 0.4} T 320 ${154 - waveShift * 0.4}`}
          fill="none"
          stroke={filamentColor}
          strokeWidth={1.2}
        />

        {/* Reef floor silhouettes */}
        <Path
          d="M 0 186 Q 40 172 80 184 T 160 182 T 240 184 Q 280 172 320 186 L 320 204 L 0 204 Z"
          fill={reefBack}
          opacity={t.dark ? 0.5 : 0.24}
        />
        <Path
          d="M 0 194 Q 50 184 100 193 T 210 192 T 320 194 L 320 204 L 0 204 Z"
          fill={reefFront}
          opacity={t.dark ? 0.65 : 0.34}
        />

        {/* Four sculpted Coral Currents vertical lane columns */}
        {LANES.map((lane) => {
          const cx = LANE_CENTERS[lane];
          const colX = cx - LANE_COL_WIDTH / 2;
          const desc = laneDescriptorFor(lane);
          const vState = resolveLaneVisualState(
            lane,
            targetLanes,
            lockedLanes,
            feedbackKind,
            wrongLane,
          );

          const colFill =
            vState === 'locked'
              ? `url(#${lockBeamId})`
              : vState === 'wrong'
                ? hexAlpha(t.coral, 0.38)
                : vState === 'active'
                  ? isDouble
                    ? `url(#${doubleBeamId})`
                    : `url(#${singleBeamId})`
                  : vState === 'missed'
                    ? hexAlpha(t.mint, 0.24)
                    : laneIdleFill;

          const colStroke =
            vState === 'locked'
              ? t.mint
              : vState === 'wrong'
                ? t.coral
                : vState === 'active'
                  ? activePearlStroke
                  : vState === 'missed'
                    ? t.mint
                    : laneIdleStroke;

          const colStrokeWidth = vState === 'idle' ? 1.2 : 2.3;

          return (
            <G key={lane}>
              {/* Vertical translucent reef conduit */}
              <Rect
                x={colX}
                y={40}
                width={LANE_COL_WIDTH}
                height={150}
                rx={16}
                fill={colFill}
                stroke={colStroke}
                strokeWidth={colStrokeWidth}
                strokeDasharray={vState === 'missed' ? '5 4' : undefined}
              />

              {/* Subtle center current guide line inside each lane */}
              <Line
                x1={cx}
                y1={50}
                x2={cx}
                y2={178}
                stroke={vState === 'idle' ? laneIdleStroke : colStroke}
                strokeWidth={1.2}
                opacity={vState === 'idle' ? 0.45 : 0.35}
                strokeDasharray="4 4"
              />

              {/* Lane orb / pearl node */}
              {vState === 'active' ? (
                <G>
                  {/* Outer luminous pearl aura */}
                  <Circle
                    cx={cx}
                    cy={PEARL_Y}
                    r={25}
                    fill={activeAccent}
                    opacity={t.dark ? 0.3 : 0.22}
                  />
                  {/* Double-Pearl extra dashed halo for shape+pattern distinction */}
                  {isDouble ? (
                    <Circle
                      cx={cx}
                      cy={PEARL_Y}
                      r={23}
                      fill="none"
                      stroke={activePearlStroke}
                      strokeWidth={1.8}
                      strokeDasharray="5 3"
                    />
                  ) : null}
                  {/* Core sculpted pearl */}
                  <Circle
                    cx={cx}
                    cy={PEARL_Y}
                    r={18.5}
                    fill={activePearlFill}
                    stroke={activePearlStroke}
                    strokeWidth={2.6}
                  />
                  {/* Specular highlight arc */}
                  <Path
                    d={`M ${cx - 10} ${PEARL_Y - 9} A 13 13 0 0 1 ${cx + 5} ${PEARL_Y - 12}`}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    strokeLinecap="round"
                    opacity={0.78}
                  />
                  {/* High-contrast unique lane SVG emblem */}
                  <G transform={`translate(${cx}, ${PEARL_Y}) scale(0.95)`}>
                    <LaneEmblemSvgNodes
                      emblem={desc.emblem}
                      color={activeEmblemColor}
                      strokeWidth={2.2}
                    />
                  </G>
                </G>
              ) : vState === 'locked' ? (
                <G>
                  <Circle
                    cx={cx}
                    cy={PEARL_Y}
                    r={23}
                    fill={t.mint}
                    opacity={0.32}
                  />
                  <Circle
                    cx={cx}
                    cy={PEARL_Y}
                    r={18.5}
                    fill={t.mint}
                    stroke="#FFFFFF"
                    strokeWidth={2.4}
                  />
                  <Path
                    d={`M ${cx - 7} ${PEARL_Y + 0.5} L ${cx - 2} ${PEARL_Y + 5.5} L ${cx + 8} ${PEARL_Y - 5.5}`}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </G>
              ) : vState === 'wrong' ? (
                <G>
                  <Circle
                    cx={cx}
                    cy={PEARL_Y}
                    r={18.5}
                    fill={t.coral}
                    stroke="#FFFFFF"
                    strokeWidth={2.4}
                  />
                  <Line
                    x1={cx - 6}
                    y1={PEARL_Y - 6}
                    x2={cx + 6}
                    y2={PEARL_Y + 6}
                    stroke="#FFFFFF"
                    strokeWidth={2.8}
                    strokeLinecap="round"
                  />
                  <Line
                    x1={cx + 6}
                    y1={PEARL_Y - 6}
                    x2={cx - 6}
                    y2={PEARL_Y + 6}
                    stroke="#FFFFFF"
                    strokeWidth={2.8}
                    strokeLinecap="round"
                  />
                </G>
              ) : vState === 'missed' ? (
                <G>
                  <Circle
                    cx={cx}
                    cy={PEARL_Y}
                    r={18}
                    fill={t.mintSoft}
                    stroke={t.mint}
                    strokeWidth={2.2}
                    strokeDasharray="4 3"
                  />
                  <G transform={`translate(${cx}, ${PEARL_Y}) scale(0.9)`}>
                    <LaneEmblemSvgNodes
                      emblem={desc.emblem}
                      color={t.mintText}
                      strokeWidth={2.1}
                    />
                  </G>
                </G>
              ) : (
                <G opacity={0.6}>
                  <Circle
                    cx={cx}
                    cy={PEARL_Y}
                    r={15}
                    fill="none"
                    stroke={laneIdleStroke}
                    strokeWidth={1.3}
                  />
                  <G transform={`translate(${cx}, ${PEARL_Y}) scale(0.75)`}>
                    <LaneEmblemSvgNodes
                      emblem={desc.emblem}
                      color={idleEmblemColor}
                      strokeWidth={1.8}
                    />
                  </G>
                </G>
              )}

              {/* Bottom channel connector pip aligning visually with key below */}
              <Rect
                x={cx - 10}
                y={178}
                width={20}
                height={5}
                rx={2.5}
                fill={
                  vState === 'locked'
                    ? t.mint
                    : vState === 'active'
                      ? activePearlStroke
                      : vState === 'wrong'
                        ? t.coral
                        : laneIdleStroke
                }
              />
            </G>
          );
        })}
      </Svg>

      {/* Beat Mode Badge — always visible, count + color + icon + text coded */}
      <View
        style={[styles.modeBannerWrap, { pointerEvents: 'none' }]}
        testID={testId(GAME_ID, compact ? 'tutorial-mode-badge' : 'mode-badge')}>
        <View
          style={[
            styles.modeBadge,
            {
              backgroundColor: isDouble ? t.amber : t.domains.speed.accent,
              borderColor: isDouble ? '#FEF3C7' : '#CFFAFE',
            },
          ]}>
          {isDouble ? (
            <Sparkles size={13} color="#FFFFFF" strokeWidth={2.6} />
          ) : (
            <View style={styles.singlePip} />
          )}
          <Text style={[styles.modeBadgeText, { fontFamily: BrioFonts.display }]}>
            {isDouble
              ? lockedCount > 0 && feedbackKind === null
                ? `DOUBLE PEARL · ${lockedCount}/2`
                : 'DOUBLE PEARL · 2 TAPS'
              : 'SINGLE PEARL'}
          </Text>
        </View>
      </View>

      {/* Instant emerald/coral feedback pill */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'beat-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.72)',
              },
            ]}>
            {feedbackKind === 'correct' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0}`
                : feedbackKind === 'timeout'
                  ? "TIME'S UP"
                  : 'MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type KeyTone = 'idle' | 'locked' | 'wrong' | 'hint';

/**
 * Physical 3D Coral Lane Key (`minHeight: 72`, `borderBottomWidth: 4`).
 * Fires immediately on `onPressIn` with a double-fire guard for trailing `onPress`.
 */
function LaneKeycap({
  lane,
  onTap,
  disabled,
  tone = 'idle',
  testID: buttonTestID,
  t,
}: {
  lane: LaneIndex;
  onTap: (lane: LaneIndex) => void;
  disabled: boolean;
  tone?: KeyTone;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);
  const desc = laneDescriptorFor(lane);

  const palette = useMemo(() => {
    if (tone === 'locked') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.4),
        lip: t.mintLip,
        ink: t.mintOn,
        pipBg: 'rgba(255, 255, 255, 0.24)',
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.4),
        lip: t.coralLip,
        ink: t.coralOn,
        pipBg: 'rgba(255, 255, 255, 0.24)',
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        ink: t.mintText,
        pipBg: hexAlpha(t.mint, 0.16),
      };
    }
    return {
      bg: t.dark ? '#132A42' : '#F8FEFF',
      border: t.dark ? 'rgba(132, 238, 247, 0.28)' : '#B8DFE6',
      lip: t.dark ? '#071728' : '#85B9C4',
      ink: t.ink,
      pipBg: t.dark ? 'rgba(132, 238, 247, 0.14)' : 'rgba(8, 145, 178, 0.10)',
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Lane ${desc.keyNumber} ${desc.label}`}
      accessibilityState={{ disabled, selected: tone === 'locked' }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
        onTap(lane);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onTap(lane);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.keyTouchWrap}>
      <Animated.View
        style={[
          styles.keyFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View style={[styles.keyNumberBadge, { backgroundColor: palette.pipBg }]}>
          <Text
            style={[
              styles.keyNumberText,
              { color: palette.ink, fontFamily: BrioFonts.monoBold },
            ]}>
            {desc.keyNumber}
          </Text>
        </View>
        {tone === 'locked' ? (
          <Check size={22} color={palette.ink} strokeWidth={3} />
        ) : (
          <LaneEmblemIcon emblem={desc.emblem} size={23} color={palette.ink} />
        )}
        <Text
          numberOfLines={1}
          style={[
            styles.keyLabel,
            { color: palette.ink, fontFamily: BrioFonts.display },
          ]}>
          {desc.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** Row of 4 aligned 3D Coral Lane Keys (`1: Wave`, `2: Shell`, `3: Star`, `4: Anchor`). */
function LaneKeyRow({
  onTapLane,
  disabled,
  targetLanes,
  lockedLanes,
  wrongLane,
  feedbackKind,
  testIdPrefix,
  t,
}: {
  onTapLane: (lane: LaneIndex) => void;
  disabled: boolean;
  targetLanes: readonly LaneIndex[];
  lockedLanes: readonly LaneIndex[];
  wrongLane: LaneIndex | null;
  feedbackKind: BeatFeedbackKind | null;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (lane: LaneIndex): KeyTone => {
    if (feedbackKind === 'wrong' && wrongLane === lane) return 'wrong';
    if (lockedLanes.includes(lane)) return 'locked';
    if (
      (feedbackKind === 'wrong' || feedbackKind === 'timeout') &&
      targetLanes.includes(lane)
    ) {
      return 'hint';
    }
    return 'idle';
  };

  return (
    <View style={styles.keyRow} testID={testId(GAME_ID, testIdPrefix)}>
      {LANE_DESCRIPTORS.map((desc) => (
        <LaneKeycap
          key={desc.index}
          lane={desc.index}
          onTap={onTapLane}
          disabled={disabled}
          tone={toneFor(desc.index)}
          testID={testId(GAME_ID, testIdPrefix, String(desc.index))}
          t={t}
        />
      ))}
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: Single pearl in lane 1 (`Shell`, key 2) -> tap lane 1.
 * - Step 1: Double pearls in lanes 0 & 3 (`Wave` & `Anchor`) -> tap both in ANY order!
 */
function DualKeyTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [lockedLanes, setLockedLanes] = useState<readonly LaneIndex[]>([]);
  const [wrongLane, setWrongLane] = useState<LaneIndex | null>(null);
  const [stepCleared, setStepCleared] = useState(false);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        targetLanes: [1] as readonly LaneIndex[],
        isDouble: false,
        prompt: 'Single Pearl: tap the glowing Shell lane (key 2).',
      };
    }
    return {
      targetLanes: [0, 3] as readonly LaneIndex[],
      isDouble: true,
      prompt: 'Double Pearl: tap both glowing lanes — Wave (1) and Anchor (4) — in any order!',
    };
  }, [step]);

  const handleTap = useCallback(
    (lane: LaneIndex) => {
      if (stepCleared) return;
      if (lockedLanes.includes(lane)) return;

      if (!demo.targetLanes.includes(lane)) {
        liveAudioHaptics.feedback('wrong');
        setWrongLane(lane);
        return;
      }

      const nextLocked: readonly LaneIndex[] = [...lockedLanes, lane];
      const cleared = demo.targetLanes.every((target) => nextLocked.includes(target));
      setWrongLane(null);
      setLockedLanes(nextLocked);

      if (cleared) {
        liveAudioHaptics.feedback('correct');
        setStepCleared(true);
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [demo.targetLanes, lockedLanes, stepCleared],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (step === 0) {
      if (stepCleared) {
        return {
          status: 'correct',
          message: 'Locked emerald! Now try a Double-Pearl beat.',
          actionLabel: 'Try Double Pearl',
          onAction: () => {
            setStep(1);
            setLockedLanes([]);
            setWrongLane(null);
            setStepCleared(false);
          },
        };
      }
      if (wrongLane !== null) {
        return {
          status: 'wrong',
          message: 'Tap the glowing Shell column — lane 2.',
        };
      }
      return null;
    }

    if (stepCleared) {
      return {
        status: 'correct',
        message: 'Crisp double strike! Double-Pearl beats accept both active lanes in any order.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (wrongLane !== null) {
      return {
        status: 'wrong',
        message: 'Strike only the glowing golden lanes — Wave (1) and Anchor (4).',
      };
    }
    return null;
  }, [onComplete, step, stepCleared, wrongLane]);

  const stageFeedbackKind: BeatFeedbackKind | null = stepCleared
    ? 'correct'
    : wrongLane !== null
      ? 'wrong'
      : null;

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <CoralReefLanesStage
        targetLanes={demo.targetLanes}
        isDouble={demo.isDouble}
        lockedLanes={lockedLanes}
        wavePhase={step}
        feedbackKind={stageFeedbackKind}
        wrongLane={wrongLane}
        pointsEarned={demo.isDouble ? 195 : 150}
        gradientPrefix={`tutorial-dual-key-${step}`}
        compact
        t={t}
      />

      <LaneKeyRow
        onTapLane={handleTap}
        disabled={stepCleared}
        targetLanes={demo.targetLanes}
        lockedLanes={lockedLanes}
        wrongLane={wrongLane}
        feedbackKind={stageFeedbackKind}
        testIdPrefix="tutorial-keys"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function DualKeyScreen(props: DualKeyScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    dualKeyReducer,
    undefined,
    createInitialDualKeyState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof dualKeyReducer>[1]) => {
    const current = stateRef.current;
    const next = dualKeyReducer(current, action);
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

  // Subtle stage pulse on beat arrival & shake on miss (native driver disabled on web).
  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentBeat: DualKeyBeat | null = state.beats[state.beatIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 460,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, stageScale, state.beatIndex, state.phase]);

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
        toValue: -7,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 60,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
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

  // Pause-safe per-beat countdown timer.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.beatDeadlineMs) {
        const next = applyAction({ type: 'beat-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat before bringing in the next reef beat.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : MISS_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'advance-beat', nowMs: clock.now() });
      if (next?.phase === 'results') {
        liveAudioHaptics.feedback('success');
      }
    },
    feedbackDurationMs,
    `beat-${state.beatIndex}`,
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
          beats: state.config.beats,
          beatTimeMs: state.config.beatTimeMs,
          doubleRate: state.config.doubleRate,
          adaptiveLevel: state.adaptiveLevel,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          beatsPlayed: state.stats.beatsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          timeoutCount: state.stats.timeoutCount,
          accuracy: finalSummary.accuracy,
          singleCorrect: state.stats.singleCorrect,
          singleTotal: state.stats.singleTotal,
          singleAccuracy: finalSummary.singleAccuracy,
          doubleCorrect: state.stats.doubleCorrect,
          doubleTotal: state.stats.doubleTotal,
          doubleAccuracy: finalSummary.doubleAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          doubleCostMs: finalSummary.doubleCostMs,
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
    session,
    state.adaptiveLevel,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.startedAtMs,
    state.stats,
    props.persistSession,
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

  const handleTapLane = useCallback(
    (lane: LaneIndex) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'tap-lane', lane, nowMs: clock.now() });
      if (next === null) return;
      if (next.phase === 'playing') {
        liveAudioHaptics.feedback('tap');
      } else if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard 1/2/3/4 lane shortcut support.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let lane: LaneIndex | null = null;
      if (event.key === '1') lane = 0;
      else if (event.key === '2') lane = 1;
      else if (event.key === '3') lane = 2;
      else if (event.key === '4') lane = 3;
      if (lane !== null) {
        event.preventDefault();
        handleTapLane(lane);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTapLane, state.paused, state.phase]);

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
  const timerProgress =
    currentBeat && currentBeat.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.beatRemainingMs / currentBeat.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.3;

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
          testID={testId(GAME_ID, 'beat', String(state.beatIndex + 1))}>
          Beat {Math.min(state.beatIndex + 1, state.config.beats)}/{state.config.beats}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{
        value: Math.min(state.beatIndex + 1, state.config.beats),
        total: state.config.beats,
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
        <DualKeyTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentBeat !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean RT */}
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

          {/* Per-beat countdown bar */}
          <View
            testID={testId(GAME_ID, 'beat-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent
                    ? t.coral
                    : currentBeat.isDouble
                      ? t.amber
                      : t.domains.speed.accent,
                },
              ]}
            />
          </View>

          {/* 4-Lane Coral Currents Reef Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <CoralReefLanesStage
              targetLanes={currentBeat.targetLanes}
              isDouble={currentBeat.isDouble}
              lockedLanes={state.lockedLanes}
              wavePhase={currentBeat.wavePhase}
              feedbackKind={state.lastFeedback?.kind ?? null}
              wrongLane={state.lastFeedback?.wrongLane ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-dual-key"
              t={t}
            />
          </Animated.View>

          {/* 4 Tactile 3D Lane Keys directly beneath their columns */}
          <LaneKeyRow
            onTapLane={handleTapLane}
            disabled={state.phase !== 'playing' || state.paused}
            targetLanes={currentBeat.targetLanes}
            lockedLanes={state.lockedLanes}
            wrongLane={state.lastFeedback?.wrongLane ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="lane-keys"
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.beatsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.singleAccuracy !== null ? (
            <StatRow
              label="Single-pearl accuracy"
              value={`${Math.round(summary.singleAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-single-accuracy')}
            />
          ) : null}
          {summary.doubleAccuracy !== null ? (
            <StatRow
              label="Double-pearl accuracy"
              value={`${Math.round(summary.doubleAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-double-accuracy')}
            />
          ) : null}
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
  stageFrame: {
    width: '100%',
    aspectRatio: STAGE_VIEWBOX_WIDTH / STAGE_VIEWBOX_HEIGHT,
    maxHeight: 224,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 176,
    borderRadius: 18,
  },
  modeBannerWrap: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  singlePip: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#CFFAFE',
  },
  modeBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.65,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 8,
    right: 10,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  keyTouchWrap: {
    flex: 1,
    minHeight: 72,
  },
  keyFace: {
    flex: 1,
    minHeight: 72,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 4,
    position: 'relative',
  },
  keyNumberBadge: {
    position: 'absolute',
    top: 5,
    left: 6,
    minWidth: 17,
    height: 17,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  keyNumberText: {
    fontSize: 10,
    fontWeight: '800',
  },
  keyLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  tutorialStepPrompt: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 20,
  },
});
