/**
 * The private-deals/ folder: where real deals live, and the check that keeps
 * them, and stray spreadsheets and PDFs, out of Git. Node only (CLI scripts and their tests); the app never
 * reads this folder.
 */
import { execFileSync } from 'node:child_process'

export const PRIVATE_DIR = 'private-deals'
/** The one file in private-deals/ that is meant to be committed. */
export const ALLOWED = [`${PRIVATE_DIR}/README.md`]

/** Tracked or staged paths under private-deals/ that shouldn't be, from `git ls-files` output. */
export function forbiddenTracked(lsFilesOutput: string): string[] {
  return lsFilesOutput
    .split('\n')
    .map((line) => line.trim())
    .filter((path) => path && !ALLOWED.includes(path))
}

// Where spreadsheets and PDFs may be committed: the one list to change. A path
// ending in "/" allows the folder, "**/" in front means a folder of that name
// anywhere, and anything else is one exact file.
export const DATA_FILES_ALLOWED = [
  'docs/samples/',
  'docs/validation/',
  '**/__fixtures__/',
  // Generated from the fictional samples by `npm run rent-roll` and `npm run underwrite`.
  'docs/atwells-rent-roll.csv',
  'docs/rent-roll-sample-westminster-tower.csv',
  'docs/underwriting-sample-atwells-retail-row.csv',
  'docs/underwriting-sample-westminster-tower.csv',
]
const DATA_FILE = /\.(xlsx|xls|csv|pdf)$/i

/** Spreadsheets and PDFs among these paths that are outside DATA_FILES_ALLOWED. */
export function misplacedDataFiles(paths: string[]): string[] {
  const allowed = (path: string) =>
    DATA_FILES_ALLOWED.some((a) => (a.startsWith('**/') ? `/${path}`.includes(a.slice(2)) : a.endsWith('/') ? path.startsWith(a) : path === a))
  return paths.filter((p) => DATA_FILE.test(p) && !allowed(p))
}

/** Every spreadsheet or PDF tracked or staged where none belongs. */
export function dataFileProblems(): string[] {
  // -z: names with spaces or accents come as they are, not quoted.
  return misplacedDataFiles(git(['ls-files', '-z']).stdout.split('\0').filter(Boolean)).map(
    (path) =>
      `${path}: spreadsheets and PDFs can't be committed here, in case they hold real deal data. Unstage it (it stays on disk): git rm --cached "${path}", ` +
      `then move it to ${PRIVATE_DIR}/. If it is fictional and meant to be public, put it in docs/samples/, docs/validation/ or a __fixtures__/ folder (DATA_FILES_ALLOWED in scripts/privateDeals.ts).`,
  )
}

function git(args: string[]): { stdout: string; status: number } {
  try {
    return { stdout: execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), status: 0 }
  } catch (err) {
    const e = err as { stdout?: string; status?: number }
    return { stdout: e.stdout ?? '', status: e.status ?? 1 }
  }
}

/**
 * Problems with the private folder: files Git tracks or has staged there
 * (the index is what `git ls-files` lists, so this is safe as a pre-commit
 * hook), or the folder no longer being ignored. Empty when all is well.
 */
export function privateDealProblems(): string[] {
  const problems = forbiddenTracked(git(['ls-files', '--', PRIVATE_DIR]).stdout).map(
    (path) => `${path} is tracked by Git. Untrack it (it stays on disk): git rm --cached "${path}"`,
  )
  if (git(['check-ignore', '-q', `${PRIVATE_DIR}/any-deal.json`]).status !== 0) {
    problems.push(`${PRIVATE_DIR}/ is not ignored by Git. .gitignore needs "${PRIVATE_DIR}/*" and "!${PRIVATE_DIR}/README.md".`)
  }
  return problems
}
