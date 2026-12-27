const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const guardrailsPlugin = require("./plugins/eslint-guardrails");

const OFFLINE_NETWORK_PACKAGES = [
  {
    name: "axios",
    message:
      "Offline-first boundary (Constitution §5): network clients are banned in core app/game/SDK code. Keep gameplay and persistence local to SQLite and bundled assets.",
  },
  {
    name: "expo/fetch",
    message:
      "Offline-first boundary (Constitution §5): `expo/fetch` is banned in core app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "expo-network",
    message:
      "Offline-first boundary (Constitution §5): `expo-network` is banned in core app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "node-fetch",
    message:
      "Offline-first boundary (Constitution §5): `node-fetch` is banned in core app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "cross-fetch",
    message:
      "Offline-first boundary (Constitution §5): `cross-fetch` is banned in core app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "undici",
    message:
      "Offline-first boundary (Constitution §5): `undici` is banned in core app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "got",
    message:
      "Offline-first boundary (Constitution §5): `got` is banned in core app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "superagent",
    message:
      "Offline-first boundary (Constitution §5): `superagent` is banned in core app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
];

const ADR_0008_BANNED_IMPORTS = [
  {
    name: "@shopify/react-native-skia",
    message:
      "ADR-0008 prohibits `@shopify/react-native-skia` without profiling proof and a new ADR. Use `react-native-svg`, `react-native-reanimated`, and `react-native-gesture-handler` (or `usePressFeedback`) instead.",
  },
];

const SQLITE_ADAPTER_BOUNDARY_IMPORT = {
  name: "expo-sqlite",
  message:
    "Canonical SQLite boundary (Constitution §3, ADR-0007): never import `expo-sqlite` outside `src/db/adapters/`. Access persistence through `getDb()` and repositories in `@/db`.",
};

const OFFLINE_NETWORK_GLOBALS = [
  {
    name: "fetch",
    message:
      "Offline-first boundary (Constitution §5): do not call `fetch` in app/game/SDK code. Keep gameplay, scoring, and persistence local to SQLite and bundled assets.",
  },
  {
    name: "XMLHttpRequest",
    message:
      "Offline-first boundary (Constitution §5): do not use `XMLHttpRequest` in app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "WebSocket",
    message:
      "Offline-first boundary (Constitution §5): do not open `WebSocket` connections in app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
  {
    name: "EventSource",
    message:
      "Offline-first boundary (Constitution §5): do not use `EventSource` in app/game/SDK code. Keep gameplay and persistence offline-first.",
  },
];

const BLOCKING_BROWSER_DIALOGS = [
  {
    name: "alert",
    message:
      "Do not use browser `alert()`. Render an in-app modal/banner or use React Native `Alert.alert`.",
  },
  {
    name: "confirm",
    message:
      "Do not use browser `confirm()`. Render an explicit in-app confirmation control.",
  },
  {
    name: "prompt",
    message:
      "Do not use browser `prompt()`. Render an explicit in-app input dialog.",
  },
];

const OFFLINE_NETWORK_SYNTAX = [
  {
    selector:
      "MemberExpression[object.name=/^(?:globalThis|global|window)$/][property.name=/^(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)$/]",
    message:
      "Offline-first boundary (Constitution §5): do not access network APIs through global objects in app/game/SDK code.",
  },
  {
    selector:
      "MemberExpression[object.name='navigator'][property.name='sendBeacon']",
    message:
      "Offline-first boundary (Constitution §5): do not call `navigator.sendBeacon` in app/game/SDK code.",
  },
];

const DETERMINISTIC_RNG_SYNTAX = [
  {
    selector: "MemberExpression[object.name='Math'][property.name='random']",
    message:
      "Deterministic RNG boundary (Constitution §10, §14): never use `Math.random()` inside games, SDK, or core domain engines. Import `createRng` from `@/sdk` and derive randomness from an explicit seed.",
  },
];

const PURE_GAME_CLOCK_SYNTAX = [
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message:
      "Monotonic clock boundary (Constitution §10, §20; ADR-0008): never call `Date.now()` in pure game logic (`engine/generator/difficulty/scoring/reducer.ts`). Pass timestamps or inject an SDK `Clock`.",
  },
  {
    selector: "NewExpression[callee.name='Date']",
    message:
      "Deterministic pure-logic boundary (Constitution §10, §20; ADR-0008): never call `new Date()` in pure game logic (`engine/generator/difficulty/scoring/reducer.ts`). Pass explicit timestamps or inject an SDK `Clock`.",
  },
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", ".expo/*"],
  },
  {
    plugins: {
      guardrails: guardrailsPlugin,
    },
    rules: {
      "guardrails/no-slop-comments": "error",
      "guardrails/module-boundaries": "error",
      "guardrails/no-raw-timers": "error",
      "guardrails/no-raw-use-effect": "error",
      "no-debugger": "error",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }],
      "no-restricted-globals": [
        "error",
        ...OFFLINE_NETWORK_GLOBALS,
        ...BLOCKING_BROWSER_DIALOGS,
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...OFFLINE_NETWORK_PACKAGES,
            ...ADR_0008_BANNED_IMPORTS,
            SQLITE_ADAPTER_BOUNDARY_IMPORT,
          ],
          patterns: [
            {
              group: ["@shopify/react-native-skia/*"],
              message:
                "ADR-0008 prohibits `@shopify/react-native-skia`. Use `react-native-svg` + `react-native-reanimated` + `react-native-gesture-handler` instead.",
            },
            {
              group: ["axios/*", "undici/*", "got/*", "superagent/*"],
              message:
                "Offline-first boundary (Constitution §5): network packages are banned in `src/`.",
            },
          ],
        },
      ],
      "no-restricted-syntax": ["error", ...OFFLINE_NETWORK_SYNTAX],
    },
  },
  {
    files: ["src/db/adapters/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [...OFFLINE_NETWORK_PACKAGES, ...ADR_0008_BANNED_IMPORTS],
          patterns: [
            {
              group: ["@shopify/react-native-skia/*"],
              message:
                "ADR-0008 prohibits `@shopify/react-native-skia`.",
            },
            {
              group: ["axios/*", "undici/*", "got/*", "superagent/*"],
              message:
                "Offline-first boundary (Constitution §5): network packages are banned in `src/`.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/sdk/perf.ts"],
    rules: {
      "no-console": "off",
    },
  },
  {
    files: [
      "src/workout/**/*.{ts,tsx}",
      "src/personalization/**/*.{ts,tsx}",
      "src/rating/**/*.{ts,tsx}",
      "src/quests/**/*.{ts,tsx}",
      "src/achievements/**/*.{ts,tsx}",
      "src/streaks/**/*.{ts,tsx}",
      "src/analytics/**/*.{ts,tsx}",
      "src/progression/**/*.{ts,tsx}",
      "src/rewards/**/*.{ts,tsx}",
      "src/db/**/*.{ts,tsx}",
      "src/sync/**/*.{ts,tsx}",
      "src/data-portability/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...OFFLINE_NETWORK_SYNTAX,
        ...DETERMINISTIC_RNG_SYNTAX,
      ],
    },
  },
  {
    files: ["src/games/**/*.{ts,tsx}"],
    rules: {
      "guardrails/module-boundaries": "error",
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...OFFLINE_NETWORK_PACKAGES,
            ...ADR_0008_BANNED_IMPORTS,
            SQLITE_ADAPTER_BOUNDARY_IMPORT,
            {
              name: "@/registry",
              message:
                "Game module isolation (Constitution §11): games must stay self-contained and must not import `@/registry`. Plug into `@/sdk` instead.",
            },
          ],
          patterns: [
            {
              group: ["@/games/*"],
              message:
                "Game module isolation (Constitution §11): do not import across game modules. Move shared helpers into `@/sdk`.",
            },
            {
              group: ["@/registry/*"],
              message:
                "Game module isolation (Constitution §11): games must not import generated registry internals.",
            },
            {
              group: ["@shopify/react-native-skia/*"],
              message:
                "ADR-0008 prohibits `@shopify/react-native-skia`. Use `react-native-svg` + `react-native-reanimated` instead.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        ...OFFLINE_NETWORK_SYNTAX,
        ...DETERMINISTIC_RNG_SYNTAX,
      ],
    },
  },
  {
    files: [
      "src/games/**/engine.ts",
      "src/games/**/generator.ts",
      "src/games/**/difficulty.ts",
      "src/games/**/scoring.ts",
      "src/games/**/reducer.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...OFFLINE_NETWORK_PACKAGES,
            ...ADR_0008_BANNED_IMPORTS,
            SQLITE_ADAPTER_BOUNDARY_IMPORT,
            {
              name: "react",
              message:
                "Pure game logic (`engine/generator/difficulty/scoring/reducer.ts`) must not import React so Tier 1 `node:test` suites stay pure and deterministic. Keep UI in `screen.tsx`.",
            },
            {
              name: "react-native",
              message:
                "Pure game logic must not import `react-native`. Keep UI in `screen.tsx`.",
            },
            {
              name: "@/db",
              message:
                "Pure game logic must not import `@/db`. Keep persistence in `session.ts` or `studio-persist.ts`.",
            },
            {
              name: "@/registry",
              message:
                "Game module isolation (Constitution §11): games must not import `@/registry`.",
            },
          ],
          patterns: [
            {
              group: [
                "react-native-*",
                "expo-*",
                "@/brio",
                "@/brio/*",
                "@/app",
                "@/app/*",
                "@/db/*",
                "@/games/*",
                "@/registry/*",
              ],
              message:
                "Pure game logic modules must remain UI-, DB-, and cross-game-free so Tier 1 tests run deterministically in Node. Move UI to `screen.tsx` and persistence to `session.ts`.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        ...OFFLINE_NETWORK_SYNTAX,
        ...DETERMINISTIC_RNG_SYNTAX,
        ...PURE_GAME_CLOCK_SYNTAX,
      ],
    },
  },
  {
    files: ["src/sdk/**/*.{ts,tsx}"],
    rules: {
      "guardrails/module-boundaries": "error",
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...OFFLINE_NETWORK_PACKAGES,
            ...ADR_0008_BANNED_IMPORTS,
            SQLITE_ADAPTER_BOUNDARY_IMPORT,
            {
              name: "@/registry",
              message:
                "SDK purity (Constitution §11): `src/sdk/` is a leaf contract layer and must not import `@/registry`.",
            },
            {
              name: "@/db",
              message:
                "SDK purity (Constitution §11): `src/sdk/` must not import `@/db`. Invert dependencies via typed adapter interfaces.",
            },
          ],
          patterns: [
            {
              group: [
                "@/games/*",
                "@/registry/*",
                "@/brio",
                "@/brio/*",
                "@/app",
                "@/app/*",
                "@/db/*",
                "@/components",
                "@/components/*",
              ],
              message:
                "SDK purity (Constitution §11): `src/sdk/` is a leaf contract layer and cannot depend on games, registry, UI shells, or SQLite adapters. Inject interfaces instead.",
            },
            {
              group: ["@shopify/react-native-skia/*"],
              message:
                "ADR-0008 prohibits `@shopify/react-native-skia`.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        ...OFFLINE_NETWORK_SYNTAX,
        ...DETERMINISTIC_RNG_SYNTAX,
      ],
    },
  },
  {
    files: ["tests/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name=/^(?:setTimeout|setInterval|sleep)$/]",
          message:
            "No arbitrary sleeps or timer waits in tests. Use `createFakeClock()` from `@/sdk` or deterministic fixtures instead.",
        },
        {
          selector:
            "CallExpression[callee.object.name=/^(?:globalThis|global|window)$/][callee.property.name=/^(?:setTimeout|setInterval)$/]",
          message:
            "No arbitrary sleeps or timer waits in tests. Use `createFakeClock()` from `@/sdk` or deterministic fixtures instead.",
        },
      ],
    },
  },
  {
    files: ["scripts/**/*.mjs", "scripts/**/*.js", "plugins/**/*.js"],
    languageOptions: {
      globals: {
        __dirname: "readonly",
        Buffer: "readonly",
        console: "readonly",
        process: "readonly",
      },
    },
  },
]);
