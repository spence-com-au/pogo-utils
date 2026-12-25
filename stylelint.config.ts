import stylelint from 'stylelint';

import prettierConfig from './prettier.config.ts';

export default {
  extends: ['stylelint-config-standard'],
  ignoreFiles: ['dist/**'],
  plugins: [commentWidth()],
  reportNeedlessDisables: true,
  rules: {
    'no-descending-specificity': null,

    /**
     * A comment spanning more than one line is a starred block, matching the JavaScript beside it: a bare opener, a
     * star down the left of every line after it, and the closer alone on the last. A single-line comment is left alone.
     *
     * Prettier will not do this — it reflows prose and code to `printWidth` but never the inside of a comment — so
     * without this rule nothing says which shape a comment takes, which is how two styles came to be in one repository.
     * The pattern matches the text between the delimiters, hence the leading star rather than the opener itself.
     */
    'comment-pattern': [
      '^(?:[^\\n]*|\\*\\n[\\s\\S]*)$',
      { message: 'A multi-line comment is a starred block: "/**" on its own line, then " * " on each line after it' },
    ],

    /**
     * Nor will Prettier hold a comment to `printWidth`, for the same reason, so this does, as `@stylistic/max-len` does
     * in a module. Stylelint has had no rule for a line's length since it dropped its stylistic ones, hence a rule of
     * this repository's own, below.
     */
    'pogo-utils/comment-max-line-length': prettierConfig.printWidth,
  },
} satisfies stylelint.Config;

/**
 * The plugin behind `pogo-utils/comment-max-line-length`, which reports each line a comment spans that runs past the
 * width it is given. A line is measured whole, code beside a trailing comment and all, and in characters rather than
 * UTF-16 units, as `@stylistic/max-len` measures one.
 */
function commentWidth() {
  const ruleName = 'pogo-utils/comment-max-line-length';
  const { report, ruleMessages, validateOptions } = stylelint.utils;
  const messages = ruleMessages(ruleName, {
    expected: (length: number, max: number) =>
      `Expected comment line length to be no more than ${max} characters, not ${length}`,
  });

  const rule: stylelint.RuleBase<number> = (max) => (root, result) => {
    if (!validateOptions(result, ruleName, { actual: max, possible: Number.isInteger })) {
      return;
    }

    const lines = root.source?.input.css.split('\n') ?? [];

    // A line two comments share is measured once, so it is reported once.
    const spanned = new Set<number>();

    root.walkComments(({ source }) => {
      if (!source?.start || !source.end) {
        return;
      }

      for (let line = source.start.line; line <= source.end.line; line += 1) {
        spanned.add(line);
      }
    });

    for (const line of spanned) {
      const text = lines[line - 1] ?? '';
      const length = [...text].length;

      if (length > max) {
        report({
          ruleName,
          result,
          node: root,
          message: messages.expected(length, max),
          start: { line, column: 1 },
          end: { line, column: text.length + 1 },
        });
      }
    }
  };

  return stylelint.createPlugin(ruleName, Object.assign(rule, { ruleName, messages }));
}
