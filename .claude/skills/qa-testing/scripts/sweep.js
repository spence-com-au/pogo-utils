export const meta = {
  name: 'qa-sweep',
  description: 'Test the site area by area in real browsers, and try to refute each finding',
  phases: [
    { title: 'Test', detail: 'a tester for each area, then a verifier for what it found' },
    { title: 'Performance', detail: 'alone on the machine, so its timings mean something' },
  ],
};

/* global agent, args, log, parallel, phase */

/** How many areas are worked at once. Six testers, each with a browser, keep four cores busy. */
const AT_ONCE = 6;

const SEVERITY = { type: 'string', enum: ['critical', 'high', 'medium', 'low'] };

const FOUND = {
  type: 'object',
  required: ['findings', 'covered', 'notCovered'],
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['title', 'category', 'severity', 'page', 'steps', 'expected', 'actual', 'cause', 'proof', 'issues'],
        properties: {
          title: { type: 'string', description: 'The defect in one plain sentence, as a reader would see it' },
          category: { type: 'string', enum: ['bug', 'security', 'performance', 'accessibility'] },
          severity: SEVERITY,
          page: { type: 'string' },
          steps: { type: 'string', description: 'From a fresh browser, with made-up data where the data matters' },
          expected: { type: 'string', description: 'And what says so' },
          actual: { type: 'string', description: 'With what the script printed, trimmed' },
          cause: { type: 'string', description: 'The root cause, with path:line, or what you ruled out' },
          proof: { type: 'string', description: 'The path of the script that shows it' },
          issues: { type: 'string', description: 'The issues you checked and what each says of this' },
        },
      },
    },
    covered: { type: 'array', items: { type: 'string' }, description: 'Each thing you checked that held' },
    notCovered: { type: 'array', items: { type: 'string' }, description: 'What you did not get to, and why' },
  },
};

const JUDGED = {
  type: 'object',
  required: ['verdicts'],
  properties: {
    verdicts: {
      type: 'array',
      description: 'One for each finding, in the order they were given',
      items: {
        type: 'object',
        required: ['title', 'verdict', 'severity', 'why'],
        properties: {
          title: { type: 'string', description: 'The finding’s own title' },
          verdict: { type: 'string', enum: ['confirmed', 'refuted', 'known', 'intended', 'unproven'] },
          severity: SEVERITY,
          why: { type: 'string', description: 'What you did and saw, and what to correct in the finding' },
        },
      },
    },
  },
};

const { checkout, areas, export: file, change } = args;

const COMMON = [
  `Read ${checkout}/.claude/skills/qa-testing/BRIEF.md first and work as it says.`,
  `The checkout is ${checkout}.`,
  file ? `The real export is ${file}.` : 'There is no real export this time, so use made-up ones.',
  change ? `Under test is this change: ${change}. Start from what it touches, then go on to what leans on that.` : '',
].join(' ');

/** Sends a tester to `area`, then a verifier over whatever it found. */
async function sweep(area, title) {
  const found = await agent(
    `${COMMON}\n\nYou are the tester of the area \`${area}\`, which AREAS.md beside the brief describes.`,
    { label: `test:${area}`, phase: title, schema: FOUND },
  );

  if (found === null) {
    log(`${area}: the tester gave no answer, so run it again`);

    return { area, failed: true };
  }

  const { findings, ...rest } = found;

  if (findings.length === 0) {
    log(`${area}: nothing found`);

    return { area, findings, ...rest };
  }

  const judged = await agent(
    `${COMMON}\n\nYou are the verifier of what the tester of the area \`${area}\` found:\n\n${JSON.stringify(findings)}`,
    { label: `verify:${area}`, phase: title, schema: JUDGED },
  );
  const verdicts = judged?.verdicts ?? [];
  const verified = findings.map((finding) => ({
    ...finding,
    verdict: verdicts.find((one) => one.title === finding.title) ?? {
      verdict: 'unproven',
      why: 'no verdict came back',
    },
  }));

  log(
    `${area}: ${verified.filter((one) => one.verdict.verdict === 'confirmed').length} of ${findings.length} confirmed`,
  );

  return { area, findings: verified, ...rest };
}

phase('Test');

const waiting = areas.filter((area) => area !== 'performance');
const swept = [];

await parallel(
  Array.from({ length: AT_ONCE }, () => async () => {
    while (waiting.length > 0) {
      swept.push(await sweep(waiting.shift(), 'Test'));
    }
  }),
);

if (areas.includes('performance')) {
  phase('Performance');
  swept.push(await sweep('performance', 'Performance'));
}

return swept;
