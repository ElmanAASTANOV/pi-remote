import { expect, test } from 'vitest'
import { forApp, forGitHub, isEmpty } from './notes.mjs'

const said = `# Pi Remote 1.4.0

## Fixed
- The copy buttons work

## added
* German and Azerbaijani
Categories in the Store

## Removed

## Security
- Updates are checked twice`

test('a release has a heading and the titles that have something below them, in a fixed order', () => {
  const page = '# Pi Remote 1.4.0\n\n## Added\n- German and Azerbaijani\n- Categories in the Store\n\n## Fixed\n- The copy buttons work\n\n## Security\n- Updates are checked twice\n'
  expect(forGitHub(said, '1.4.0')).toBe(page)
  // The list for the app is made from the page.
  expect([forGitHub(page, '1.4.0'), forApp(page)]).toEqual([page, forApp(said)])
})

test('the app gets plain lines, since those that people have show each line as a change', () => {
  expect(forApp(said).split('\n')).toEqual(['German and Azerbaijani', 'Categories in the Store', 'Fixed: The copy buttons work', 'Security: Updates are checked twice'])
})

test('takes notes without titles, and those that GitHub wrote', () => {
  expect(forGitHub('One thing\nAnother one', '1.4.1')).toBe('# Pi Remote 1.4.1\n\n- One thing\n- Another one\n')
  const github = "<!-- Release notes -->\r\n## What's Changed\r\n* Faster start by @someone in https://github.com/a/b/pull/1\r\n\r\n**Full Changelog**: https://github.com/a/b/compare/v1...v2"
  expect(forApp(github)).toBe('Faster start')
  expect([isEmpty('## Added\n\n'), isEmpty(''), isEmpty(github)]).toEqual([true, true, false])
})
