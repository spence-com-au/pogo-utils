import { join } from 'node:path';

import globals from 'globals';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import stylistic from '@stylistic/eslint-plugin';
import ts from 'typescript';
import tseslint from 'typescript-eslint';
import type { Linter } from 'eslint';

import prettierConfig from './prettier.config.ts';

/** The `.ts` files that both Node and a page run, which `tsconfig.shared.json` lists. */
const { config: shared } = ts.readConfigFile(join(import.meta.dirname, 'tsconfig.shared.json'), ts.sys.readFile) as {
  config: { include: string[] };
};

/** What keeps a straight apostrophe out of the site's strings and the text in its markup. */
const STRAIGHT_APOSTROPHE = [":matches(Literal, JSXText)[value=/'/]", "TemplateElement[value.raw=/'/]"].map(
  (selector) => ({ selector, message: 'Write the apostrophe as `’`, as the rest of the site does.' }),
);

export default defineConfig([
  // Whatever the repository does not track goes unlinted, so a checkout lints as CI's fresh clone of it does: `dist/`
  // would be a second copy of every module, `.types/` is generated declarations, `.claude/worktrees/` is another
  // branch's checkout and `.cache/` holds whatever a run or a session left there. Flat config reads no ignore file of
  // its own and lints a directory with a leading dot like any other, so the list is read from `.gitignore`, as Prettier
  // reads it, rather than kept a second time here to drift from it.
  includeIgnoreFile(join(import.meta.dirname, '.gitignore')),

  js.configs.recommended,

  // Ahead of `prettier` so that anything formatting-related it brings is still disabled by it. The types themselves are
  // checked by `tsc`, not by this; what these rules add is the discipline around them, chiefly that a
  // `@ts-expect-error` carries a reason.
  ...tseslint.configs.strict,

  prettier,
  {
    plugins: { '@stylistic': stylistic },
    rules: {
      'curly': ['error', 'all'],
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'multiline-block-like' },
        { blankLine: 'always', prev: 'multiline-block-like', next: '*' },
      ],

      // A comment binds to the code below it, so the blank line above it is what marks where its scope begins — except
      // at the top of a block, where the brace already does and Prettier strips one. The blank line after the code it
      // covers, and an interface listing its commented members last, are past what this can check.
      '@stylistic/lines-around-comment': [
        'error',
        {
          beforeBlockComment: true,
          beforeLineComment: true,
          allowBlockStart: true,
          allowClassStart: true,
          allowObjectStart: true,
          allowArrayStart: true,
          allowInterfaceStart: true,
          allowTypeStart: true,
          allowEnumStart: true,
          allowModuleStart: true,
        },
      ],

      // Prettier holds code to its `printWidth` but leaves a comment's text as it was written, so this holds the
      // comment to it too. A string, a template literal or a regular expression cannot be broken without changing what
      // it holds, so a line carrying one goes unmeasured. A URL does not excuse its line: one in code sits in a string
      // already, and the words around a link in a comment can still be wrapped.
      '@stylistic/max-len': [
        'error',
        {
          code: prettierConfig.printWidth,
          ignoreStrings: true,
          ignoreTemplateLiterals: true,
          ignoreRegExpLiterals: true,
        },
      ],

      // A name declared again inside a scope that already holds it leaves a reader to work out which of the two each
      // use means: `back` the swipe to the Pokémon before and `back` the distance a look scrolled down. `hoist: 'all'`
      // because a closure is as often declared above the name it shadows as below it. `_` names a parameter nothing
      // reads, so there is no use of it to mistake.
      '@typescript-eslint/no-shadow': ['error', { hoist: 'all', allow: ['_'] }],
    },
  },

  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    languageOptions: {
      sourceType: 'module',
      globals: globals.browser,
    },
  },

  // The site's own code. The blocks below for `src/core/`, `src/pokemon/`, the battle tool, Send to phone and Organise
  // set `no-restricted-syntax` again and so drop all of this, which their shell quoting, the messages of a command line
  // and the names from the game would fail.
  {
    files: ['src/**/*.ts', 'src/**/*.tsx', 'src/inventory/**/*.mts'],
    ignores: ['**/*.test.*', 'src/testing/**'],
    rules: {
      'no-restricted-syntax': [
        'error',

        // Preact sets attributes in the order they are written, and an `<img>` asks for its picture as soon as it has a
        // `src`. One made `lazy` after that has been asked for already, however far down the page it is.
        {
          selector:
            "JSXOpeningElement[name.name='img'] > JSXAttribute[name.name='src'] ~ JSXAttribute[name.name='loading']",
          message: 'Write `loading` before `src`, or the browser asks for the picture before it knows to wait.',
        },

        // What a reader types into a search is in a `<code>`, and its quotes are straight. In a string a `"` is mostly
        // a selector's or a search's, so only the text in the markup is held to this.
        {
          selector: ":not(JSXElement[openingElement.name.name='code']) > JSXText[value=/\"/]",
          message: 'Write quotation marks as `“` and `”`, as the rest of the site does.',
        },
        ...STRAIGHT_APOSTROPHE,
      ],
    },
  },

  {
    files: ['**/*.mjs', '**/*.mts'],
    languageOptions: {
      globals: globals.nodeBuiltin,
    },
  },

  // Node takes the types out of a file and runs what is left. An `import type` goes whole, but `import { type X }` is
  // left as `import { }`, which still loads the module, so modules that share only types can load one another in a
  // circle. The files are those `scripts/tsconfig.json` checks, the shared project's among them.
  {
    files: ['**/*.mts', '*.config.ts', ...shared.include],
    rules: { '@typescript-eslint/no-import-type-side-effects': 'error' },
  },

  {
    files: ['src/core/**'],
    rules: importsNone(
      '(^|\\/)(tools|inventory|battle|pokedex)\\/',
      '`src/core/` imports no tool and none of the modules of PGSharp’s export or the Pokédex.',
    ),
  },
  {
    files: ['src/pokemon/**'],
    ignores: ['**/*.test.*'],
    rules: importsNone('(^|\\/)pokedex\\/', '`src/pokemon/` imports none of the Pokédex’s modules.'),
  },
  {
    files: ['src/tools/battle/**', 'src/battle/**'],
    rules: importsNone(
      '(^|\\/)(inventory|search)\\/',
      'The battle tool reaches what it shares with `src/inventory/` and Send to phone through `src/core/`.',
    ),
  },
  {
    files: ['src/tools/search/**'],
    rules: importsNone(
      '(^|\\/)battle\\/',
      'Send to phone reaches what it shares with the battle tool through `src/core/`.',
    ),
  },

  // `vend.yaml` runs on a push that changes any module the vend loads, so with one of the battle tool's among them it
  // would run, and commit to `master`, for a change to how the bot plays.
  {
    files: ['scripts/vend-*.mts', 'src/organise/**'],
    rules: importsNone(
      '(^|\\/)tools\\/battle\\/',
      'The vend and Organise reach what they share with the battle tool through `src/core/`.',
    ),
  },

  // `rowsOf` decodes PGSharp's export once, and Search reads what it decoded: a `row.raw` read here would decode the
  // export's enums a second time, in a module nothing ties to `snapshot.mts`. The tests still find a fixture's row by
  // its `raw.formName`, and `String.raw` is a template tag, not a row.
  {
    files: ['src/search/**'],
    ignores: ['src/search/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression[property.name='raw']:not([object.name='String']), ObjectPattern > Property[key.name='raw']",
          message: 'Search reads the `Row` that `rowsOf` decoded, not the export’s own enums under `raw`.',
        },
        ...STRAIGHT_APOSTROPHE,
      ],
    },
  },
]);

/**
 * The rules refusing an import whose specifier `regex` matches. The phone, its screen and the game master are reached
 * through `src/core/`, which every tool and `src/inventory/`, the model of PGSharp's export, stand on, and so it
 * imports none of them. The battle tool reaches none of the three through `src/inventory/` or Send to phone, nor Send
 * to phone, the vend or Organise through the battle tool. The Pokédex stands on `src/core/` and `src/pokemon/` in the
 * same way. `no-restricted-imports` sees a static import alone, so an `import()` is refused by its specifier too.
 */
function importsNone(regex: string, message: string): Linter.RulesRecord {
  return {
    'no-restricted-imports': ['error', { patterns: [{ regex, message }] }],
    'no-restricted-syntax': ['error', { selector: `ImportExpression > Literal[value=/${regex}/]`, message }],
  };
}
