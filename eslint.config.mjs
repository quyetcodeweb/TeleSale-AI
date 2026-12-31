import ts from "typescript-eslint";
import next from "@next/eslint-plugin-next";
import hooks from "eslint-plugin-react-hooks";
export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.test/**",
      "**/.next/**",
      "**/out/**",
      "**/generated/**",
      "**/next-env.d.ts",
    ],
  },
  ...ts.configs.recommended,
  {
    files: ["apps/web/**/*.tsx"],
    plugins: { "@next/next": next, "react-hooks": hooks },
    settings: { next: { rootDir: "apps/web/" } },
    rules: {
      ...next.configs["core-web-vitals"].rules,
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],
    },
  },
];
