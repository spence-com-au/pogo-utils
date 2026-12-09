/**
 * Loaded with `--import` ahead of a CLI a test runs, so that the CLI's Tesseract reads are remembered for the run as
 * the test's own are: `tesseractCli`'s reads are answered through `remembered` before the CLI installs it, which leaves
 * the CLI itself as a person runs it.
 */

import { tesseractCli } from './ocr-cli.mts';
import { remembered } from './test-reads.mts';

tesseractCli.tsv = remembered(tesseractCli, 'cli').tsv;
