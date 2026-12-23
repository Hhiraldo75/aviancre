import { describe, expect, it } from 'vitest'
import { isEntity, isLender, namesIn, ownerKey, priorOwner, sameParty, sharesSurname } from './owners'

// Every name here is made up.
describe('owner names', () => {
  it('match however the city punctuates them', () => {
    expect(ownerKey('Example Street Realty, L.L.C.')).toBe(ownerKey('EXAMPLE STREET REALTY LLC'))
    expect(ownerKey(undefined)).toBe('')
  })

  it('are the same party in either order, with or without a middle name', () => {
    expect(sameParty('Testerly Quinn A', 'Quinn Testerly')).toBe(true)
    expect(sameParty('Quinn Marlowe Testerly', 'Quinn Testerly Jr')).toBe(true)
    expect(sameParty('Quinn Testerly', 'Robin Testerly')).toBe(false)
    expect(sameParty('', '')).toBe(false)
  })

  it('tell lenders from a company on Bank Street', () => {
    expect(isLender('Sample Savings Bank, N.A.')).toBe(true)
    expect(isLender('Secretary of Housing and Urban Development')).toBe(true)
    expect(isLender('12 Bank Street LLC')).toBe(false)
    expect(isLender('Example Holdings LLC')).toBe(false)
  })
})

describe('the seller', () => {
  const buyer = 'Example Holdings LLC'

  it('is the owner on the newest earlier roll who isn’t the buyer', () => {
    expect(priorOwner([{ name: 'EXAMPLE HOLDINGS, LLC' }, { name: 'Robin Testerly' }, { name: 'Old Owner Inc' }], buyer)?.name).toBe('Robin Testerly')
  })

  it('is never the buyer written with a middle name', () => {
    expect(priorOwner([{ name: 'Quinn Marlowe Testerly' }, { name: 'Sample Realty LLC' }], 'Quinn Testerly')?.name).toBe('Sample Realty LLC')
  })

  it('is unknown when no roll shows anyone else', () => {
    expect(priorOwner([undefined, { name: '' }, { name: buyer }], buyer)).toBeUndefined()
  })
})

describe('a shared surname', () => {
  const seller = { name: 'Quinn Testerly', surname: 'Testerly' }

  it('flags relatives and a trust or company under the family name', () => {
    expect(sharesSurname(seller, ['Robin Testerly'])).toBe(true)
    expect(sharesSurname(seller, ['Someone Else', 'Robin Testerly'])).toBe(true)
    expect(sharesSurname(seller, ['Testerly Family Trust'])).toBe(true)
    expect(sharesSurname({ name: 'Testerly Realty LLC' }, ['Robin Testerly'])).toBe(true)
  })

  it('ignores first names, unrelated buyers and two companies', () => {
    expect(sharesSurname(seller, ['Quinn Otherby'])).toBe(false)
    expect(sharesSurname(seller, ['Example Holdings LLC', ''])).toBe(false)
    expect(sharesSurname({ name: 'Example Realty LLC' }, ['Example Holdings LLC'])).toBe(false)
    expect(sharesSurname({ name: 'Harbor Example', company: true }, ['Example Holdings LLC'])).toBe(false)
  })
})

describe('the name guard', () => {
  it('finds a name in the output, and not in its absence', () => {
    expect(namesIn('{"address":"1 Example St","note":"Quinn  Testerly"}', ['QUINN TESTERLY', 'Robin Testerly'])).toBe(1)
    expect(namesIn('{"address":"1 Example St"}', ['QUINN TESTERLY', '', undefined])).toBe(0)
  })

  it('knows a company from a person', () => {
    expect([isEntity('Example Holdings LLC'), isEntity('Quinn Testerly')]).toEqual([true, false])
  })
})
