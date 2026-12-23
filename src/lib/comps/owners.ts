/**
 * Owner-name checks for the comps refresh. Names go in, yes/no comes out:
 * nothing here returns, stores or logs a name, and neither may its callers.
 */

const ENTITY =
  /\b(LLC|LLP|LP|INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|TRUST|TRUSTEES?|REALTY|PROPERT(Y|IES)|PARTNERS?|PARTNERSHIP|ASSOC\w*|HOLDINGS?|GROUP|INVESTMENTS?|MANAGEMENT|DEVELOPMENT|ENTERPRISES?|BANK|CHURCH|UNIVERSITY|COLLEGE|HOSPITAL|FOUNDATION|CITY|STATE|AUTHORITY|AGENCY|CONDOMINIUM)\b/
const LENDER =
  /\b(BANK(?! ST(REET)?\b)|BANKING|MORTGAGE|FANNIE MAE|FREDDIE MAC|FEDERAL (NATIONAL|HOME LOAN)|SECRETARY OF|HOUSING AND URBAN|HUD|LOAN (TRUST|SERVICING)|SAVINGS|CREDIT UNION)\b/
const SUFFIXES = new Set(['JR', 'SR', 'II', 'III', 'IV', 'TR', 'TRS', 'ET', 'AL', 'ETAL', 'ETUX', 'LIFE', 'ESTATE'])

const clean = (name: string | undefined) =>
  (name ?? '')
    .toUpperCase()
    .replace(/['’.]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()

const words = (name: string | undefined) => clean(name).split(' ').filter(Boolean)

/** The same owner however the city punctuated or spaced it; empty when there's no name. */
export const ownerKey = (name: string | undefined) => clean(name).replace(/ /g, '')

export const isEntity = (name: string | undefined) => ENTITY.test(clean(name))

/** A bank, mortgage agency or HUD: the buyer in a foreclosure or a deed in lieu. */
export const isLender = (name: string | undefined) => LENDER.test(clean(name))

/**
 * The same party written two ways: any word order, with or without a middle
 * name, initials or suffixes ("Doe Jane A" and "Jane Marie Doe"). At least two
 * words must match, so relatives who share only a surname are different parties.
 */
export function sameParty(a: string | undefined, b: string | undefined): boolean {
  if (ownerKey(a) !== '' && ownerKey(a) === ownerKey(b)) return true
  const main = (n: string | undefined) => new Set(words(n).filter((w) => w.length > 1 && !SUFFIXES.has(w)))
  const [short, long] = [main(a), main(b)].sort((x, y) => x.size - y.size)
  return short.size >= 2 && [...short].every((w) => long.has(w))
}

/** An owner as a tax roll lists it: the surname on its own when the roll has one. */
export interface PriorOwner {
  name: string
  surname?: string
  /** The roll lists it as a company. */
  company?: boolean
}

const isCompany = (o: PriorOwner) => !!o.company || isEntity(o.name)

/** Surnames shorter than this match too much by chance. */
const MIN_SURNAME = 3

function surnameWords(owner: PriorOwner): string[] {
  if (isCompany(owner)) return []
  const from = owner.surname ? words(owner.surname) : words(owner.name).filter((w) => !SUFFIXES.has(w)).slice(-1)
  return from.filter((w) => w.length >= MIN_SURNAME && !SUFFIXES.has(w))
}

/**
 * True when the seller and the buyer share a surname: family, or a person and
 * a trust or company under the same name. Needs a person on at least one side.
 */
export function sharesSurname(prior: PriorOwner, buyers: (string | undefined)[]): boolean {
  const seller = surnameWords(prior)
  return buyers.filter((b): b is string => !!b?.trim()).some((buyer) => {
    const buyerWords = new Set(words(buyer))
    if (seller.some((w) => buyerWords.has(w))) return true
    const priorWords = new Set(words(prior.name))
    return isCompany(prior) && surnameWords({ name: buyer }).some((w) => priorWords.has(w))
  })
}

/** The seller: the owner on the newest earlier roll who isn't the buyer. Rolls newest first. */
export const priorOwner = (rolls: (PriorOwner | undefined)[], buyer: string | undefined): PriorOwner | undefined =>
  rolls.find((o) => o && ownerKey(o.name) !== '' && !sameParty(o.name, buyer))

/** How many of these names appear in a text about to be saved or printed. Must be 0. */
export function namesIn(text: string, names: Iterable<string | undefined>): number {
  const haystack = clean(text).replace(/ /g, '')
  let found = 0
  for (const key of new Set([...names].map(ownerKey))) if (key.length >= 6 && haystack.includes(key)) found++
  return found
}
