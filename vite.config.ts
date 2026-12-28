import { defineConfig } from "vite-plus";

// The date-fns root re-exports every function, so importing from it adds
// several hundred milliseconds to every cold import of `@/utils` in tests.
const dateFnsRootImport = {
  name: "date-fns",
  message:
    "Import each date-fns function from its subpath, such as date-fns/format, not from the date-fns root.",
};

const deepRelativeImports = {
  group: ["../../../*", "../../../**"],
  message:
    "Don't climb more than two directories; in graph-explorer, import through the `@/` or `@shared/` alias.",
};

const graphExplorerImportPatterns = [
  deepRelativeImports,
  {
    group: ["@/connections/*", "@/connections/**"],
    message:
      "Import from the connections module barrel (@/connections), not its internals. The barrel is the module's interface.",
  },
];

const connectionsImportPatterns = [
  deepRelativeImports,
  {
    group: ["@/core"],
    message:
      "Import a specific core path (e.g. @/core/StateProvider), not the @/core barrel, from inside the connections module.",
  },
];

const activeConnectionWrite = {
  group: ["**/activeConnectionStorage"],
  importNames: ["activeConnectionIdStorageAtom"],
  message:
    "Change the active connection with useActivateConnection, which resets the state that belongs to it. Read it with activeConnectionIdAtom.",
};

export default defineConfig({
  test: {
    projects: ["packages/*", "scripts"],
  },
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    printWidth: 80,
    arrowParens: "avoid",
    proseWrap: "never",
    // Oxfmt reflows Astro markup and adds whitespace that renders, such as a
    // space before the period after a link, so .astro files stay unformatted.
    ignorePatterns: ["pnpm-lock.yaml", "**/*.astro"],
    sortImports: {
      groups: [
        "type-import",
        ["value-builtin", "value-external"],
        "type-internal",
        "value-internal",
        ["type-parent", "type-sibling", "type-index"],
        ["value-parent", "value-sibling", "value-index"],
        "unknown",
      ],
    },
    sortTailwindcss: {
      functions: ["cva", "cn"],
    },
  },
  lint: {
    plugins: [
      "eslint",
      "oxc",
      "typescript",
      "unicorn",
      "import",
      "vitest",
      "promise",
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    categories: {
      correctness: "error",
    },
    env: {
      builtin: true,
    },
    ignorePatterns: [".claude/"],
    rules: {
      "vitest/require-mock-type-parameters": "off",
      "vitest/expect-expect": [
        "error",
        {
          assertFunctionNames: ["expect", "expectRoundTrip"],
        },
      ],
      "jest/require-to-throw-message": "off",
      "jest/valid-expect": "off",
      "typescript/unbound-method": "off",
      "typescript/no-floating-promises": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-member-access": "error",
      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "no-console": [
        "error",
        {
          allow: ["warn", "error"],
        },
      ],
      "typescript/consistent-type-imports": [
        "error",
        {
          fixStyle: "inline-type-imports",
        },
      ],
      "typescript/no-import-type-side-effects": "error",
      "typescript/switch-exhaustiveness-check": "error",
      "no-case-declarations": "error",
      "no-empty": "error",
      "no-fallthrough": "error",
      "no-prototype-builtins": "error",
      "no-redeclare": "error",
      "no-regex-spaces": "error",
      "preserve-caught-error": "error",
      "no-array-constructor": "error",
      "typescript/ban-ts-comment": "error",
      "typescript/no-empty-object-type": "error",
      "typescript/no-namespace": "error",
      "typescript/no-require-imports": "error",
      "typescript/no-unnecessary-type-constraint": "error",
      "typescript/no-unsafe-function-type": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "typescript/no-unsafe-enum-comparison": "error",
      "typescript/only-throw-error": "error",
      "typescript/prefer-promise-reject-errors": "error",
      "typescript/require-await": "error",
      "typescript/restrict-plus-operands": "error",
      "typescript/no-misused-promises": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
      "no-restricted-imports": ["error", { patterns: [deepRelativeImports] }],
    },
    overrides: [
      {
        files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
        rules: {
          "constructor-super": "off",
          "no-class-assign": "off",
          "no-const-assign": "off",
          "no-dupe-class-members": "off",
          "no-dupe-keys": "off",
          "no-func-assign": "off",
          "no-import-assign": "off",
          "no-new-native-nonconstructor": "off",
          "no-obj-calls": "off",
          "no-redeclare": "off",
          "no-setter-return": "off",
          "no-this-before-super": "off",
          "no-unsafe-negation": "off",
          "no-var": "error",
          "no-with": "off",
          "prefer-const": "error",
          "prefer-rest-params": "error",
          "prefer-spread": "error",
        },
      },
      {
        files: ["packages/graph-explorer/**/*.{ts,tsx}"],
        plugins: ["react", "react-perf", "jsx-a11y"],
        jsPlugins: [
          "@tanstack/eslint-plugin-query",
          {
            name: "react-compiler",
            specifier: "eslint-plugin-react-hooks",
          },
        ],
        env: {
          browser: true,
        },
        rules: {
          "react/display-name": "off",
          "react/no-unsafe": "error",
          "react/react-in-jsx-scope": "off",
          "jsx-a11y/no-autofocus": "off",
          "jsx-a11y/click-events-have-key-events": "off",
          "jsx-a11y/no-static-element-interactions": "off",
          "jsx-a11y/mouse-events-have-key-events": "off",
          "react-compiler/rules-of-hooks": "off",
          "react-compiler/exhaustive-deps": "off",
          "react-compiler/config": "error",
          "react-compiler/error-boundaries": "error",
          "react-compiler/gating": "error",
          "react-compiler/globals": "error",
          "react-compiler/immutability": "error",
          "react-compiler/incompatible-library": "warn",
          "react-compiler/preserve-manual-memoization": "error",
          "react-compiler/purity": "error",
          "react-compiler/refs": "error",
          "react-compiler/set-state-in-effect": "error",
          "react-compiler/set-state-in-render": "error",
          "react-compiler/static-components": "error",
          "react-compiler/unsupported-syntax": "warn",
          "react-compiler/use-memo": "error",
          "react/jsx-key": "error",
          "react/jsx-no-duplicate-props": "error",
          "react/jsx-no-undef": "error",
          "react/no-children-prop": "error",
          "react/no-danger-with-children": "error",
          "react/no-direct-mutation-state": "error",
          "react/no-find-dom-node": "error",
          "react/no-is-mounted": "error",
          "react/no-render-return-value": "error",
          "react/no-string-refs": "error",
          "react/jsx-no-comment-textnodes": "error",
          "react/jsx-no-target-blank": "error",
          "react/no-unescaped-entities": "error",
          "react/no-unknown-property": "error",
          "react/jsx-curly-brace-presence": "error",
          "react/rules-of-hooks": "error",
          "react/exhaustive-deps": "warn",
          "@tanstack/query/exhaustive-deps": "error",
          "@tanstack/query/no-rest-destructuring": "warn",
          "@tanstack/query/stable-query-client": "error",
          "@tanstack/query/no-unstable-deps": "error",
          "@tanstack/query/infinite-query-property-order": "error",
          "@tanstack/query/no-void-query-fn": "error",
          "@tanstack/query/mutation-property-order": "error",
        },
      },
      {
        files: ["packages/graph-explorer-proxy-server/**/*.{ts,js}"],
        plugins: ["node"],
        env: {
          node: true,
        },
      },
      {
        files: ["packages/docs/scripts/**/*.ts", "scripts/**/*.ts"],
        env: { node: true },
        rules: { "no-console": "off" },
      },
      {
        files: [
          "packages/graph-explorer/src/**/*.{ts,tsx}",
          "packages/shared/src/**/*.ts",
        ],
        excludeFiles: [
          "**/*.test.{ts,tsx}",
          "**/testing/**",
          "**/testUtils/**",
        ],
        jsPlugins: ["eslint-plugin-baseline-js", "eslint-plugin-es-x"],
        rules: {
          "baseline-js/use-baseline": [
            "error",
            {
              available: "widely",
              includeWebApis: { preset: "auto" },
              includeJsBuiltins: { preset: "auto" },
              ignoreFeatures: ["html-wrapper-methods", "top-level-await"],
            },
          ],
          "es-x/no-using-declarations": "error",
          "es-x/no-regexp-duplicate-named-capturing-groups": "error",
          "es-x/no-regexp-modifiers": "error",
          "es-x/no-import-attributes": "error",
          "es-x/no-json-modules": "error",
          "es-x/no-dynamic-import-options": "error",
          "es-x/no-trailing-dynamic-import-commas": "error",
        },
      },
      {
        files: ["packages/graph-explorer/src/**/*.{ts,tsx}"],
        excludeFiles: ["packages/graph-explorer/src/connections/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              paths: [dateFnsRootImport],
              patterns: [...graphExplorerImportPatterns, activeConnectionWrite],
            },
          ],
        },
      },
      {
        files: ["packages/graph-explorer/src/connections/**/*.{ts,tsx}"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              paths: [dateFnsRootImport],
              patterns: [...connectionsImportPatterns, activeConnectionWrite],
            },
          ],
        },
      },
      // The files that may write the stored active connection id.
      {
        files: [
          "packages/graph-explorer/src/core/StateProvider/storageAtoms.ts",
          "packages/graph-explorer/src/utils/testing/**",
          "packages/graph-explorer/src/**/*.test.{ts,tsx}",
        ],
        excludeFiles: ["packages/graph-explorer/src/connections/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              paths: [dateFnsRootImport],
              patterns: graphExplorerImportPatterns,
            },
          ],
        },
      },
      {
        files: [
          "packages/graph-explorer/src/connections/useActivateConnection.ts",
          "packages/graph-explorer/src/connections/**/*.test.{ts,tsx}",
        ],
        rules: {
          "no-restricted-imports": [
            "error",
            { paths: [dateFnsRootImport], patterns: connectionsImportPatterns },
          ],
        },
      },
    ],
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
  },
});
