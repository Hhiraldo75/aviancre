/**
 * Fails if anything in private-deals/ (besides its README) is tracked or
 * staged, if the folder is no longer ignored, or if a spreadsheet or PDF is
 * tracked or staged outside DATA_FILES_ALLOWED. Safe as a pre-commit hook.
 *
 *   npm run check-private
 */
import { dataFileProblems, PRIVATE_DIR, privateDealProblems } from './privateDeals'

const problems = [...privateDealProblems(), ...dataFileProblems()]
if (problems.length) {
  console.error('Private data check failed:')
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}
console.log(`${PRIVATE_DIR}/ check passed: nothing in it is tracked, and it is ignored. No spreadsheets or PDFs outside the allowed folders.`)
