/**
 * Relay Forge (`logic-circuit-switch`) — Visual Boolean Logic-Gate Circuit Evaluation screen.
 *
 * Astrolabe Foundry craft:
 *  - Sculpted 300x192 SVG circuit board flowing left-to-right from live input
 *    switches (A, B, C) through beveled AND / OR / XOR / NOT / NAND gate blocks
 *    to the Output Forge Lamp (?).
 *  - Live energized (gold/emerald) vs dim copper wire traces for inputs, with
 *    full intermediate wire values & forge lamp illumination revealed on feedback.
 *  - Two wide tactile 3D switches below (minHeight: 64, instant `onPressIn` with
 *    double-fire guard): `LAMP ON (1)` vs `LAMP OFF (0)`.
 *  - Interactive 2-step tutorial, dev-only QA controls, pause-safe countdown,
 *    and real 2-up/1-down adaptive staircase persistence.
 */
import { Check, Cpu, Flame, Power, Timer, X, Zap } from 'lucide-react-native';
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
  Rect,
  Stop,
  Text as SvgText,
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
  RELAY_ADAPTIVE_LEVELS,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialRelayForgeState,
  evaluateCircuitTrace,
  meanOf,
  relayForgeReducer,
  type CircuitDefinition,
  type CircuitGateNode,
  type CircuitRound,
  type GateType,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
export const CORRECT_FEEDBACK_MS = 480;
export const MISS_FEEDBACK_MS = 780;

const BOARD_VIEWBOX_W = 300;
const BOARD_VIEWBOX_H = 192;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface RelayForgeScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface InputBoxLayout {
  readonly id: string;
  readonly value: boolean;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly cy: number;
  readonly outX: number;
}

interface GateBoxLayout {
  readonly gate: CircuitGateNode;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly cy: number;
  readonly inPins: readonly { readonly x: number; readonly y: number }[];
  readonly outX: number;
  readonly hasBubble: boolean;
  readonly bubbleCx: number;
}

interface WireLayout {
  readonly key: string;
  readonly fromId: string;
  readonly path: string;
  readonly isInputWire: boolean;
  readonly isIntermediateGateWire: boolean;
  readonly badgeX: number;
  readonly badgeY: number;
}

interface BoardGeometry {
  readonly inputs: readonly InputBoxLayout[];
  readonly gates: readonly GateBoxLayout[];
  readonly wires: readonly WireLayout[];
  readonly junctions: readonly { readonly x: number; readonly y: number; readonly fromId: string }[];
  readonly outputWirePath: string;
  readonly outputFromId: string;
  readonly lampCx: number;
  readonly lampCy: number;
  readonly lampR: number;
}

function gateAccentColor(type: GateType, dark: boolean): string {
  switch (type) {
    case 'AND':
      return dark ? '#34D399' : '#059669';
    case 'OR':
      return dark ? '#FBBF24' : '#D97706';
    case 'XOR':
      return dark ? '#A78BFA' : '#7C3AED';
    case 'NOT':
      return dark ? '#FB7185' : '#E11D48';
    case 'NAND':
      return dark ? '#F59E0B' : '#B45309';
  }
}

/**
 * Computes clean, non-crossing orthogonal coordinates for any Relay Forge
 * circuit inside the 300x192 SVG viewBox.
 */
function computeBoardGeometry(circuit: CircuitDefinition): BoardGeometry {
  const inputX = 10;
  const inputW = 48;
  const inputH = 30;
  const inputOutX = inputX + inputW;

  const inputYs = circuit.inputs.length === 2 ? [56, 136] : [38, 96, 154];
  const inputs: InputBoxLayout[] = circuit.inputs.map((inp, idx) => {
    const cy = inputYs[idx] ?? 96;
    return {
      id: inp.id,
      value: inp.value,
      x: inputX,
      y: cy - inputH / 2,
      w: inputW,
      h: inputH,
      cy,
      outX: inputOutX,
    };
  });

  const hasLayer2 = circuit.gates.some((g) => g.layer === 2);
  const layer1Gates = circuit.gates.filter((g) => g.layer === 1);

  const gates: GateBoxLayout[] = circuit.gates.map((gate) => {
    let x: number;
    let w: number;
    let h: number;
    let cy: number;

    if (!hasLayer2) {
      x = 120;
      w = 60;
      h = 46;
      cy = 96;
    } else if (gate.layer === 1) {
      x = 88;
      w = 54;
      h = 38;
      if (layer1Gates.length === 1) {
        if (gate.inputs.length === 2 && circuit.inputs.length === 2) {
          cy = 96;
        } else if (gate.slot === 0) {
          cy = gate.inputs.length === 1 ? 56 : 58;
        } else {
          cy = gate.inputs.length === 1 ? 136 : 134;
        }
      } else {
        cy = gate.slot === 0 ? 56 : 136;
      }
    } else {
      x = 172;
      w = 54;
      h = 40;
      cy = 96;
    }

    const hasBubble = gate.type === 'NOT' || gate.type === 'NAND';
    const bubbleCx = x + w + 4;
    const outX = hasBubble ? x + w + 8 : x + w;
    const pinOffset = gate.inputs.length === 1 ? 0 : Math.round(h * 0.24);
    const inPins =
      gate.inputs.length === 1
        ? [{ x, y: cy }]
        : [
            { x, y: cy - pinOffset },
            { x, y: cy + pinOffset },
          ];

    return {
      gate,
      x,
      y: cy - h / 2,
      w,
      h,
      cy,
      inPins,
      outX,
      hasBubble,
      bubbleCx,
    };
  });

  const inputById = new Map(inputs.map((i) => [i.id, i]));
  const gateById = new Map(gates.map((g) => [g.gate.id, g]));

  const wires: WireLayout[] = [];
  const fanOutCount = new Map<string, number>();

  for (const gateLayout of gates) {
    gateLayout.gate.inputs.forEach((srcId, pinIdx) => {
      const targetPin = gateLayout.inPins[pinIdx] ?? gateLayout.inPins[0];
      const srcInput = inputById.get(srcId);
      const srcGate = gateById.get(srcId);
      fanOutCount.set(srcId, (fanOutCount.get(srcId) ?? 0) + 1);

      if (srcInput) {
        const startX = srcInput.outX;
        const startY = srcInput.cy;
        // Bypass wires heading directly to Layer 2 route cleanly past Layer 1 at x=156.
        const isBypass = gateLayout.gate.layer === 2;
        const midX = isBypass ? 156 : Math.round((startX + targetPin.x) / 2);
        const path =
          startY === targetPin.y
            ? `M ${startX} ${startY} L ${targetPin.x} ${targetPin.y}`
            : `M ${startX} ${startY} L ${midX} ${startY} L ${midX} ${targetPin.y} L ${targetPin.x} ${targetPin.y}`;
        wires.push({
          key: `${srcId}->${gateLayout.gate.id}#${pinIdx}`,
          fromId: srcId,
          path,
          isInputWire: true,
          isIntermediateGateWire: false,
          badgeX: midX,
          badgeY: startY,
        });
      } else if (srcGate) {
        const startX = srcGate.outX;
        const startY = srcGate.cy;
        const midX = 156;
        const path =
          startY === targetPin.y
            ? `M ${startX} ${startY} L ${targetPin.x} ${targetPin.y}`
            : `M ${startX} ${startY} L ${midX} ${startY} L ${midX} ${targetPin.y} L ${targetPin.x} ${targetPin.y}`;
        wires.push({
          key: `${srcId}->${gateLayout.gate.id}#${pinIdx}`,
          fromId: srcId,
          path,
          isInputWire: false,
          isIntermediateGateWire: true,
          badgeX: startX + 10,
          badgeY: startY,
        });
      }
    });
  }

  // Add brass junction solder dots wherever an input fans out to 2 gates (e.g. diamond center B).
  const junctions: { readonly x: number; readonly y: number; readonly fromId: string }[] = [];
  for (const inp of inputs) {
    if ((fanOutCount.get(inp.id) ?? 0) >= 2) {
      const targetLayer1X = hasLayer2 ? 88 : 120;
      junctions.push({
        x: Math.round((inp.outX + targetLayer1X) / 2),
        y: inp.cy,
        fromId: inp.id,
      });
    }
  }

  const lampCx = 270;
  const lampCy = 96;
  const lampR = 20;
  const outputGate = gateById.get(circuit.outputNodeId);
  const outputStartX = outputGate ? outputGate.outX : 226;
  const outputStartY = outputGate ? outputGate.cy : 96;
  const outputWirePath = `M ${outputStartX} ${outputStartY} L ${lampCx - lampR - 2} ${lampCy}`;

  return {
    inputs,
    gates,
    wires,
    junctions,
    outputWirePath,
    outputFromId: circuit.outputNodeId,
    lampCx,
    lampCy,
    lampR,
  };
}

/**
 * Sculpted 300x192 SVG Astrolabe Foundry Boolean Circuit Board.
 */
function AstrolabeCircuitBoard({
  circuit,
  trace,
  revealTrace,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  boardTestID,
  t,
}: {
  circuit: CircuitDefinition;
  trace: Readonly<Record<string, boolean>>;
  revealTrace: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  boardTestID: string;
  t: BrioTheme;
}) {
  const geom = useMemo(() => computeBoardGeometry(circuit), [circuit]);
  const outputValue = trace[circuit.outputNodeId] ?? false;

  const boardBgTop = t.dark ? '#141D3D' : '#FBF4E4';
  const boardBgBot = t.dark ? '#0D142E' : '#F2E5C7';
  const boardBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(229, 182, 92, 0.38)'
          : '#CFA764';
  const boardLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#070B1C'
          : '#A87D3A';

  const onWireGlow = t.dark ? 'rgba(251, 191, 36, 0.34)' : 'rgba(217, 119, 6, 0.22)';
  const onWireCore = t.dark ? '#FCD34D' : '#D97706';
  const offWireColor = t.dark ? '#4B5A7A' : '#A69982';
  const unknownWireColor = t.dark ? '#7C8DB5' : '#967A50';

  const gateFill = t.dark ? '#1E2A56' : '#FFFDF8';
  const gateShadow = t.dark ? '#0A1026' : '#C9B183';
  const gateStroke = t.dark ? 'rgba(235, 192, 108, 0.45)' : '#C19650';
  const gateTextInk = t.dark ? '#FFF8E3' : '#2E1E06';

  const bgGradId = `${gradientPrefix}-bg`;
  const lampGlowId = `${gradientPrefix}-lamp-glow`;

  const lampFill = !revealTrace
    ? t.dark
      ? '#253263'
      : '#E8D9B8'
    : outputValue
      ? '#10B981'
      : t.dark
        ? '#334155'
        : '#64748B';

  const lampRing = !revealTrace
    ? t.dark
      ? '#D99B2B'
      : '#B68029'
    : outputValue
      ? '#6EE7B7'
      : t.dark
        ? '#64748B'
        : '#475569';

  const wireStrokeProps = (isKnown: boolean, isHigh: boolean) => {
    if (!isKnown) {
      return {
        stroke: unknownWireColor,
        strokeWidth: 2.3,
        strokeDasharray: '4 3',
        glow: false,
      };
    }
    if (isHigh) {
      return {
        stroke: onWireCore,
        strokeWidth: 3,
        strokeDasharray: undefined,
        glow: true,
      };
    }
    return {
      stroke: offWireColor,
      strokeWidth: 2,
      strokeDasharray: '3 3',
      glow: false,
    };
  };

  return (
    <View
      testID={boardTestID}
      style={[
        styles.boardFrame,
        {
          borderColor: boardBorder,
          borderBottomColor: boardLip,
          backgroundColor: boardBgTop,
        },
      ]}>
      <View style={styles.boardSvgAspect}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${BOARD_VIEWBOX_W} ${BOARD_VIEWBOX_H}`}
          preserveAspectRatio="xMidYMid meet">
          <Defs>
            <LinearGradient id={bgGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={boardBgTop} />
              <Stop offset="100%" stopColor={boardBgBot} />
            </LinearGradient>
            <LinearGradient id={lampGlowId} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor="#6EE7B7" stopOpacity="0.95" />
              <Stop offset="100%" stopColor="#059669" stopOpacity="0.95" />
            </LinearGradient>
          </Defs>

          {/* Foundry PCB plate background */}
          <Rect x={0} y={0} width={BOARD_VIEWBOX_W} height={BOARD_VIEWBOX_H} fill={`url(#${bgGradId})`} />

          {/* Subtle etched astrolabe blueprint rails */}
          <Line
            x1={10}
            y1={16}
            x2={290}
            y2={16}
            stroke={t.dark ? 'rgba(229, 182, 92, 0.12)' : 'rgba(168, 125, 58, 0.16)'}
            strokeWidth={1}
          />
          <Line
            x1={10}
            y1={176}
            x2={290}
            y2={176}
            stroke={t.dark ? 'rgba(229, 182, 92, 0.12)' : 'rgba(168, 125, 58, 0.16)'}
            strokeWidth={1}
          />

          {/* Corner brass rivets */}
          {[
            [11, 11],
            [289, 11],
            [11, 181],
            [289, 181],
          ].map(([rx, ry], idx) => (
            <Circle
              key={idx}
              cx={rx}
              cy={ry}
              r={2.4}
              fill={t.dark ? 'rgba(229, 182, 92, 0.45)' : '#C2954D'}
            />
          ))}

          {/* Signal wire traces (inputs always live; gate outputs revealed on feedback) */}
          {geom.wires.map((wire) => {
            const isKnown = wire.isInputWire || revealTrace;
            const isHigh = Boolean(trace[wire.fromId]);
            const props = wireStrokeProps(isKnown, isHigh);
            return (
              <G key={wire.key}>
                {props.glow ? (
                  <Path
                    d={wire.path}
                    fill="none"
                    stroke={onWireGlow}
                    strokeWidth={7}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}
                <Path
                  d={wire.path}
                  fill="none"
                  stroke={props.stroke}
                  strokeWidth={props.strokeWidth}
                  strokeDasharray={props.strokeDasharray}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </G>
            );
          })}

          {/* Fan-out solder junction dots */}
          {geom.junctions.map((j, idx) => {
            const isHigh = Boolean(trace[j.fromId]);
            return (
              <Circle
                key={idx}
                cx={j.x}
                cy={j.y}
                r={3.5}
                fill={isHigh ? onWireCore : offWireColor}
                stroke={boardBgTop}
                strokeWidth={1}
              />
            );
          })}

          {/* Final wire from output gate into Forge Lamp */}
          {(() => {
            const props = wireStrokeProps(revealTrace, outputValue);
            return (
              <G>
                {props.glow ? (
                  <Path
                    d={geom.outputWirePath}
                    fill="none"
                    stroke={onWireGlow}
                    strokeWidth={7}
                    strokeLinecap="round"
                  />
                ) : null}
                <Path
                  d={geom.outputWirePath}
                  fill="none"
                  stroke={props.stroke}
                  strokeWidth={props.strokeWidth}
                  strokeDasharray={props.strokeDasharray}
                  strokeLinecap="round"
                />
              </G>
            );
          })()}

          {/* Left column: Input Switches (A, B, C) */}
          {geom.inputs.map((inp) => {
            const badgeBg = inp.value
              ? t.dark
                ? '#10B981'
                : '#059669'
              : t.dark
                ? '#334155'
                : '#64748B';
            const bodyFill = inp.value
              ? t.dark
                ? '#1A2D4A'
                : '#FFFBF0'
              : t.dark
                ? '#18213D'
                : '#EFE7D6';
            const bodyStroke = inp.value
              ? t.dark
                ? '#FBBF24'
                : '#D97706'
              : t.dark
                ? '#475569'
                : '#B7A78B';

            return (
              <G key={inp.id}>
                <Rect
                  x={inp.x}
                  y={inp.y + 2}
                  width={inp.w}
                  height={inp.h}
                  rx={8}
                  fill={t.dark ? '#070B1A' : '#BFA87B'}
                />
                <Rect
                  x={inp.x}
                  y={inp.y}
                  width={inp.w}
                  height={inp.h}
                  rx={8}
                  fill={bodyFill}
                  stroke={bodyStroke}
                  strokeWidth={1.6}
                />
                <SvgText
                  x={inp.x + 13}
                  y={inp.cy + 4.5}
                  textAnchor="middle"
                  fontSize={12.5}
                  fontWeight="800"
                  fill={t.dark ? '#F8FAFC' : '#332208'}>
                  {inp.id}
                </SvgText>
                <Rect
                  x={inp.x + 24}
                  y={inp.y + 5}
                  width={19}
                  height={20}
                  rx={5}
                  fill={badgeBg}
                />
                <SvgText
                  x={inp.x + 33.5}
                  y={inp.cy + 4.5}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight="800"
                  fill="#FFFFFF">
                  {inp.value ? '1' : '0'}
                </SvgText>
                {/* Output terminal pin */}
                <Circle
                  cx={inp.outX}
                  cy={inp.cy}
                  r={3}
                  fill={inp.value ? onWireCore : offWireColor}
                />
              </G>
            );
          })}

          {/* Middle layer(s): Beveled SVG Gate Blocks */}
          {geom.gates.map((gl) => {
            const accent = gateAccentColor(gl.gate.type, t.dark);
            return (
              <G key={gl.gate.id}>
                {/* 3D bevel lip */}
                <Rect
                  x={gl.x}
                  y={gl.y + 3}
                  width={gl.w}
                  height={gl.h}
                  rx={9}
                  fill={gateShadow}
                />
                {/* Main gate body */}
                <Rect
                  x={gl.x}
                  y={gl.y}
                  width={gl.w}
                  height={gl.h}
                  rx={9}
                  fill={gateFill}
                  stroke={gateStroke}
                  strokeWidth={1.6}
                />
                {/* Top gate-type color accent bar */}
                <Rect
                  x={gl.x + 8}
                  y={gl.y + 3.5}
                  width={gl.w - 16}
                  height={3}
                  rx={1.5}
                  fill={accent}
                />
                {/* Input solder pins */}
                {gl.inPins.map((pin, idx) => (
                  <Circle
                    key={idx}
                    cx={pin.x}
                    cy={pin.y}
                    r={2.8}
                    fill={t.dark ? '#E5B454' : '#B47B2B'}
                  />
                ))}
                {/* Output solder pin or classic logic inversion bubble for NOT / NAND */}
                {gl.hasBubble ? (
                  <Circle
                    cx={gl.bubbleCx}
                    cy={gl.cy}
                    r={4}
                    fill={boardBgTop}
                    stroke={accent}
                    strokeWidth={2}
                  />
                ) : (
                  <Circle
                    cx={gl.outX}
                    cy={gl.cy}
                    r={2.8}
                    fill={t.dark ? '#E5B454' : '#B47B2B'}
                  />
                )}
                {/* Crisp gate operator label */}
                <SvgText
                  x={gl.x + gl.w / 2}
                  y={gl.cy + 5.5}
                  textAnchor="middle"
                  fontSize={gl.gate.type === 'NAND' ? 12.5 : 13.5}
                  fontWeight="800"
                  letterSpacing={0.5}
                  fill={gateTextInk}>
                  {gl.gate.type}
                </SvgText>
              </G>
            );
          })}

          {/* Revealed intermediate wire value pills during feedback */}
          {revealTrace
            ? geom.wires
                .filter((w) => w.isIntermediateGateWire)
                .map((w) => {
                  const val = Boolean(trace[w.fromId]);
                  return (
                    <G key={`pill-${w.key}`}>
                      <Circle
                        cx={w.badgeX}
                        cy={w.badgeY}
                        r={8.5}
                        fill={val ? '#10B981' : '#475569'}
                        stroke="#FFFFFF"
                        strokeWidth={1.3}
                      />
                      <SvgText
                        x={w.badgeX}
                        y={w.badgeY + 4}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight="800"
                        fill="#FFFFFF">
                        {val ? '1' : '0'}
                      </SvgText>
                    </G>
                  );
                })
            : null}

          {/* Right endpoint: Output Forge Lamp (?) */}
          <G>
            {revealTrace && outputValue ? (
              <Circle
                cx={geom.lampCx}
                cy={geom.lampCy}
                r={geom.lampR + 7}
                fill="rgba(16, 185, 129, 0.28)"
              />
            ) : null}
            {/* Outer brass bezel */}
            <Circle
              cx={geom.lampCx}
              cy={geom.lampCy}
              r={geom.lampR + 2}
              fill={t.dark ? '#0B112B' : '#B48844'}
            />
            <Circle
              cx={geom.lampCx}
              cy={geom.lampCy}
              r={geom.lampR}
              fill={revealTrace && outputValue ? `url(#${lampGlowId})` : lampFill}
              stroke={lampRing}
              strokeWidth={2.5}
            />
            {/* Glass specular glint */}
            <Circle
              cx={geom.lampCx - 6}
              cy={geom.lampCy - 7}
              r={4.5}
              fill="#FFFFFF"
              opacity={revealTrace && outputValue ? 0.42 : 0.18}
            />
            <SvgText
              x={geom.lampCx}
              y={geom.lampCy + 7}
              textAnchor="middle"
              fontSize={19}
              fontWeight="800"
              fill={revealTrace ? '#FFFFFF' : t.dark ? '#FDE6A8' : '#5E3D0B'}>
              {revealTrace ? (outputValue ? '1' : '0') : '?'}
            </SvgText>
            <SvgText
              x={geom.lampCx}
              y={geom.lampCy + geom.lampR + 15}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight="800"
              letterSpacing={0.6}
              fill={
                !revealTrace
                  ? t.dark
                    ? '#CBD5E1'
                    : '#6B4E23'
                  : outputValue
                    ? t.dark
                      ? '#6EE7B7'
                      : '#047857'
                    : t.dark
                      ? '#94A3B8'
                      : '#475569'
              }>
              {revealTrace ? (outputValue ? 'ON' : 'OFF') : 'LAMP'}
            </SvgText>
          </G>
        </Svg>
      </View>

      {/* Instant feedback badge overlaid at top-center without shifting layout */}
      {feedbackKind !== null ? (
        <View
          testID={testId(GAME_ID, 'round-feedback')}
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
              },
            ]}>
            {feedbackKind === 'correct' ? (
              <Check size={13} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={13} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0} · ${outputValue ? 'ON (1)' : 'OFF (0)'}`
                : feedbackKind === 'timeout'
                  ? `TIME'S UP · ${outputValue ? 'ON (1)' : 'OFF (0)'}`
                  : `LAMP ${outputValue ? 'ON (1)' : 'OFF (0)'}`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type SwitchTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Wide tactile 3D relay switch (`LAMP ON (1)` or `LAMP OFF (0)`) with
 * `minHeight: 64` and instant `onPressIn` protected by a double-fire guard.
 */
function RelaySwitchButton({
  value,
  onSelect,
  disabled,
  tone = 'idle',
  reducedMotion,
  buttonTestID,
  t,
}: {
  value: boolean;
  onSelect: (choice: boolean) => void;
  disabled: boolean;
  tone?: SwitchTone;
  reducedMotion: boolean;
  buttonTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  useEffect(() => {
    if (disabled) {
      handledPressInRef.current = false;
    }
  }, [disabled]);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        fg: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        fg: t.mintText,
      };
    }
    if (value) {
      return {
        bg: t.dark ? '#059669' : '#0D9468',
        border: hexAlpha('#A7F3D0', 0.45),
        lip: t.dark ? '#064E3B' : '#065F46',
        fg: '#FFFFFF',
      };
    }
    return {
      bg: t.dark ? '#283556' : '#334155',
      border: hexAlpha('#CBD5E1', 0.3),
      lip: t.dark ? '#0F172A' : '#1E293B',
      fg: '#F8FAFC',
    };
  }, [t, tone, value]);

  const label = value ? 'LAMP ON (1)' : 'LAMP OFF (0)';

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        if (!reducedMotion) {
          Animated.spring(pressY, {
            toValue: 4,
            stiffness: 600,
            damping: 26,
            useNativeDriver: USE_NATIVE_DRIVER,
          }).start();
        }
        onSelect(value);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onSelect(value);
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 440,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.switchTouchWrap}>
      <Animated.View
        style={[
          styles.switchFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {value ? (
          <Zap size={19} color={palette.fg} strokeWidth={2.6} />
        ) : (
          <Power size={19} color={palette.fg} strokeWidth={2.6} />
        )}
        <Text
          style={[
            styles.switchLabel,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function RelaySwitchPair({
  onSelect,
  disabled,
  chosenAnswer,
  expectedAnswer,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  onSelect: (choice: boolean) => void;
  disabled: boolean;
  chosenAnswer: boolean | null;
  expectedAnswer: boolean | null;
  feedbackKind: RoundFeedbackKind | null;
  reducedMotion: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: boolean): SwitchTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosenAnswer ? 'correct' : 'idle';
    }
    if (choice === chosenAnswer) return 'wrong';
    if (choice === expectedAnswer) return 'hint';
    return 'idle';
  };

  return (
    <View testID={testId(GAME_ID, testIdPrefix)} style={styles.switchRow}>
      <RelaySwitchButton
        value={true}
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor(true)}
        reducedMotion={reducedMotion}
        buttonTestID={testId(GAME_ID, testIdPrefix, 'on')}
        t={t}
      />
      <RelaySwitchButton
        value={false}
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor(false)}
        reducedMotion={reducedMotion}
        buttonTestID={testId(GAME_ID, testIdPrefix, 'off')}
        t={t}
      />
    </View>
  );
}

interface TutorialStepSpec {
  readonly prompt: string;
  readonly circuit: CircuitDefinition;
  readonly expected: boolean;
  readonly correctMessage: string;
  readonly wrongMessage: string;
  readonly actionLabel: string;
}

const TUTORIAL_STEPS: readonly TutorialStepSpec[] = [
  {
    prompt: 'Step 1: Trace 1 AND 0 to predict the forge lamp.',
    circuit: {
      inputs: [
        { id: 'A', value: true },
        { id: 'B', value: false },
      ],
      gates: [{ id: 'G1', type: 'AND', layer: 1, slot: 0, inputs: ['A', 'B'] }],
      outputNodeId: 'G1',
    },
    expected: false,
    correctMessage: 'Signal traced! AND needs both inputs ON, so 1 AND 0 outputs OFF (0).',
    wrongMessage: 'AND only outputs 1 when both inputs are 1. With A = 1 and B = 0, the lamp stays OFF.',
    actionLabel: 'Next Circuit',
  },
  {
    prompt: 'Step 2: Trace two layers: (1 OR 0) AND 1.',
    circuit: {
      inputs: [
        { id: 'A', value: true },
        { id: 'B', value: false },
        { id: 'C', value: true },
      ],
      gates: [
        { id: 'G1', type: 'OR', layer: 1, slot: 0, inputs: ['A', 'B'] },
        { id: 'G2', type: 'AND', layer: 2, slot: 0, inputs: ['G1', 'C'] },
      ],
      outputNodeId: 'G2',
    },
    expected: true,
    correctMessage: 'Forge ignited! 1 OR 0 outputs 1, then 1 AND 1 lights the lamp ON (1).',
    wrongMessage: 'Work left to right: 1 OR 0 = 1, and then 1 AND 1 lights the lamp ON.',
    actionLabel: 'Start Playing',
  },
];

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 */
function RelayForgeTutorial({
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
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{ choice: boolean; correct: boolean } | null>(null);

  const demo = TUTORIAL_STEPS[step];
  const trace = useMemo(() => evaluateCircuitTrace(demo.circuit), [demo.circuit]);

  const handleSelect = useCallback(
    (choice: boolean) => {
      if (attempt?.correct) return;
      const correct = choice === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (attempt.correct) {
      return {
        status: 'correct',
        message: demo.correctMessage,
        actionLabel: demo.actionLabel,
        onAction: () => {
          if (step === 0) {
            setStep(1);
            setAttempt(null);
          } else {
            onComplete();
          }
        },
      };
    }
    return {
      status: 'wrong',
      message: demo.wrongMessage,
    };
  }, [attempt, demo.actionLabel, demo.correctMessage, demo.wrongMessage, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <AstrolabeCircuitBoard
        circuit={demo.circuit}
        trace={trace}
        revealTrace={attempt !== null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        gradientPrefix={`tut-${step}`}
        boardTestID={testId(GAME_ID, 'tutorial-board')}
        t={t}
      />

      <RelaySwitchPair
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenAnswer={attempt?.choice ?? null}
        expectedAnswer={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial-switch"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function RelayForgeScreen(props: RelayForgeScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    relayForgeReducer,
    undefined,
    createInitialRelayForgeState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof relayForgeReducer>[1]) => {
    const current = stateRef.current;
    const next = relayForgeReducer(current, action);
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

  const [boardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: CircuitRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      boardScale.setValue(1);
      return;
    }
    boardScale.setValue(0.95);
    const anim = Animated.spring(boardScale, {
      toValue: 1,
      stiffness: 380,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [boardScale, reducedMotion, state.phase, state.roundIndex]);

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

  // Auto-open interactive tutorial on first launch.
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
          roundTimeMs: state.config.roundTimeMs,
          settledTier: state.staircase.level,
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
          multiLayerCorrect: state.stats.multiLayerCorrect,
          multiLayerTotal: state.stats.multiLayerTotal,
          multiLayerAccuracy: finalSummary.multiLayerAccuracy,
          bestStreak: state.stats.bestStreak,
          meanSolveMs: finalSummary.meanSolveMs,
          settledTier: state.staircase.level,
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
    (choice: boolean) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', choice, nowMs: clock.now() });
      if (next === null) return;
      liveAudioHaptics.feedback(
        next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong',
      );
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts: 1 / ArrowLeft -> LAMP ON (1), 0 / 2 / ArrowRight -> LAMP OFF (0).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused || !currentRound) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === '1' || event.key === 'ArrowLeft') {
        event.preventDefault();
        handleSelectChoice(true);
      } else if (event.key === '0' || event.key === '2' || event.key === 'ArrowRight') {
        event.preventDefault();
        handleSelectChoice(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleSelectChoice, state.paused, state.phase]);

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

  const liveMeanSolve = meanOf(state.stats.solveTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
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
        <RelayForgeTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Tier badge + Mean solve time */}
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
                size={14}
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
              testID={testId(GAME_ID, 'tier-badge')}
              style={[
                styles.telemetryPill,
                { backgroundColor: t.surfaceAlt, borderColor: t.border },
              ]}>
              <Cpu size={14} color={t.domains.logic.accent} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                T{currentRound.tierLevel + 1}/{RELAY_ADAPTIVE_LEVELS.length}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'mean-solve-time')}
              style={[
                styles.telemetryPill,
                { backgroundColor: t.surfaceAlt, borderColor: t.border },
              ]}>
              <Timer size={14} color={t.inkMuted} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {liveMeanSolve !== null ? `${(liveMeanSolve / 1000).toFixed(1)}s` : '—'}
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

          {/* Sculpted SVG Astrolabe Foundry Circuit Board */}
          <Animated.View
            style={[
              styles.boardWrap,
              { transform: [{ scale: boardScale }, { translateX: shakeX }] },
            ]}>
            <AstrolabeCircuitBoard
              circuit={currentRound.circuit}
              trace={currentRound.trace}
              revealTrace={state.phase === 'feedback'}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix={`r-${state.roundIndex}`}
              boardTestID={testId(GAME_ID, 'circuit-board')}
              t={t}
            />
          </Animated.View>

          {/* Wide Tactile 3D Switches: LAMP ON (1) vs LAMP OFF (0) */}
          <RelaySwitchPair
            onSelect={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenAnswer={state.lastFeedback?.chosenAnswer ?? null}
            expectedAnswer={state.lastFeedback?.expectedAnswer ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            reducedMotion={reducedMotion}
            testIdPrefix="switch"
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
            label="Mean solve"
            value={
              summary.meanSolveMs !== null
                ? `${(summary.meanSolveMs / 1000).toFixed(2)}s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-solve')}
          />
          {summary.multiLayerAccuracy !== null ? (
            <StatRow
              label="2-layer circuits"
              value={`${Math.round(summary.multiLayerAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-multilayer-accuracy')}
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
  boardWrap: {
    width: '100%',
  },
  boardFrame: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  boardSvgAspect: {
    width: '100%',
    aspectRatio: BOARD_VIEWBOX_W / BOARD_VIEWBOX_H,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
    paddingTop: 4,
  },
  switchTouchWrap: {
    flex: 1,
    minHeight: 64,
  },
  switchFace: {
    width: '100%',
    minHeight: 64,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  switchLabel: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
