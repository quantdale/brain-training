/**
 * Test environment setup (jest-expo, Node environment).
 *
 * The production `initDatabase()` opens the canonical store through the Expo
 * SQLite backend (`@/db/adapters/expo`), whose native module (`NativeDatabase`)
 * is unavailable in the Node test environment — it throws
 * "_ExpoSQLite.default.NativeDatabase is not a constructor". The documented
 * design is that Node tests run against `adapters/node.ts`, so route the Expo
 * backend through the Node adapter here. This lets the real root layout
 * initialize a working in-memory database under jest (required to validate
 * task 8.4 storage-unavailable behavior without faking green), while production
 * keeps the real Expo backend untouched.
 *
 * The real audio/haptics engine (`@/sdk/audio-haptics-real`) imports
 * `expo-audio` / `expo-haptics`, which have no working native backend under
 * jest. Mock them so any test that renders the app (and thus the
 * `AudioHapticsProvider`) runs without touching native audio/haptics. The
 * engine's behavior is exercised directly by `audio-haptics.test.ts` against
 * these same mocks.
 */
jest.mock('@/db/adapters/expo', () => {
  const node = jest.requireActual('@/db/adapters/node');
  return {
    createExpoSqliteAdapter: () => node.createNodeSqliteAdapter(':memory:'),
    openExpoDatabase: () => ({}),
  };
});

jest.mock('expo-audio', () => {
  class MockAudioPlayer {
    played = false;
    currentTime = 0;
    duration = 0;
    playing = false;
    paused = false;
    muted = false;
    loop = false;
    volume = 1;
    playbackRate = 1;
    seekTo() {}
    play() {
      this.played = true;
      this.playing = true;
    }
    pause() {}
    replace() {}
    remove() {}
    setActiveForLockScreen() {}
    setPlaybackRate() {}
    updateLockScreenMetadata() {}
    clearLockScreenControls() {}
  }
  return {
    Audio: {
      setAudioModeAsync: jest.fn(() => Promise.resolve()),
      setIsAudioActiveAsync: jest.fn(() => Promise.resolve()),
      preload: jest.fn(() => Promise.resolve()),
      clearPreloadedSource: jest.fn(() => Promise.resolve()),
      clearAllPreloadedSources: jest.fn(() => Promise.resolve()),
      getPreloadedSources: jest.fn(() => Promise.resolve([])),
      createAudioPlaylist: jest.fn(),
      requestRecordingPermissionsAsync: jest.fn(() =>
        Promise.resolve({ granted: true, status: 'granted' }),
      ),
      requestNotificationPermissionsAsync: jest.fn(() =>
        Promise.resolve({ granted: true, status: 'granted' }),
      ),
      getRecordingPermissionsAsync: jest.fn(() =>
        Promise.resolve({ granted: true, status: 'granted' }),
      ),
    },
    createAudioPlayer: jest.fn((source) => new MockAudioPlayer()),
    useAudioPlayer: jest.fn((source) => new MockAudioPlayer()),
    useAudioRecorder: jest.fn(),
    useAudioRecorderState: jest.fn(),
    useAudioPlaylist: jest.fn(),
    useAudioPlaylistStatus: jest.fn(),
    useAudioSampleListener: jest.fn(),
    setAudioModeAsync: jest.fn(() => Promise.resolve()),
    setIsAudioActiveAsync: jest.fn(() => Promise.resolve()),
    preload: jest.fn(() => Promise.resolve()),
  };
});

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  performAndroidHapticsAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
    Rigid: 'rigid',
    Soft: 'soft',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  AndroidHaptics: {},
}));

// Deterministic Reanimated 4 mock for Node/Jest (ADR-0008): the real package
// initializes `react-native-worklets` native unpackers at import time, which
// do not exist in the Node test environment. Keep hooks/drivers minimal and
// spy-able so motion unit tests can assert exact spring/timing configs.
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual('react');
  const RN = jest.requireActual('react-native');
  const id = (v) => v;
  const Easing = {
    linear: id,
    quad: id,
    cubic: id,
    ease: id,
    in: (fn) => fn ?? id,
    out: (fn) => fn ?? id,
    inOut: (fn) => fn ?? id,
    bezier: () => id,
  };
  const withTiming = jest.fn((toValue, _config, callback) => {
    if (typeof callback === 'function') callback(true);
    return toValue;
  });
  const withSpring = jest.fn((toValue, _config, callback) => {
    if (typeof callback === 'function') callback(true);
    return toValue;
  });
  const cancelAnimation = jest.fn();
  const useSharedValue = (initialValue) => {
    const ref = React.useRef(null);
    if (ref.current === null) {
      const box = {
        value: initialValue,
        get() {
          return box.value;
        },
        set(next) {
          box.value = typeof next === 'function' ? next(box.value) : next;
        },
      };
      ref.current = box;
    }
    return ref.current;
  };
  const useAnimatedStyle = (updater) => updater();
  const Animated = {
    View: RN.View,
    Text: RN.Text,
    Image: RN.Image,
    ScrollView: RN.ScrollView,
    createAnimatedComponent: (Component) => Component,
  };
  return {
    __esModule: true,
    default: Animated,
    ...Animated,
    Easing,
    useSharedValue,
    useAnimatedStyle,
    withTiming,
    withSpring,
    withDelay: (_delay, animation) => animation,
    withSequence: (...animations) => animations[animations.length - 1],
    cancelAnimation,
  };
});

// ---- Console signal contract (Campaign 053, tasks 3.1–3.4) -----------------
// Known noise was repaired at the source, so unexpected console output on any
// guarded level (error/warn/log/info/debug) now fails the test that produced
// it. Deliberate output must be scoped with `expectConsoleNoise()` from
// `@/test-utils`.
const consoleSignal = jest.requireActual('@/test-utils/console-signal');
consoleSignal.installConsoleSignalGuard();
afterEach(() => {
  try {
    consoleSignal.assertNoUnexpectedConsoleOutput();
  } finally {
    consoleSignal.resetConsoleSignal();
  }
});
