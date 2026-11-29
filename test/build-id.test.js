import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { devNull, tmpdir } from 'node:os'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describeBuild, gitBuildId } from '../scripts/build-id.js'
import { BUILD } from '../src/lib/build.js'

test('before any release is tagged, the build is the commit', () => {
  assert.equal(describeBuild('a1b2c3d\n'), '0.0.0-dev-a1b2c3d')
  assert.equal(describeBuild('a1b2c3d-dirty'), '0.0.0-dev-a1b2c3d-dirty')
})

test('a build of exactly the tagged commit is the version, and nothing else', () => {
  assert.equal(describeBuild('v1.0.0-0-ga1b2c3d'), '1.0.0')
  assert.equal(describeBuild('v1.0.0-0-ga1b2c3d-dirty'), '1.0.0-dirty')
})

test('a build after a release says how far past it, and which commit', () => {
  assert.equal(describeBuild('v1.0.0-14-ga1b2c3d'), '1.0.0+14.a1b2c3d')
  assert.equal(describeBuild('v1.2.3-1-ga1b2c3d-dirty'), '1.2.3+1.a1b2c3d-dirty')
})

test('a tag with a pre-release part keeps it', () => {
  assert.equal(describeBuild('v1.0.0-rc.1-0-ga1b2c3d'), '1.0.0-rc.1')
  assert.equal(describeBuild('v1.0.0-rc.1-3-ga1b2c3d'), '1.0.0-rc.1+3.a1b2c3d')
})

test('anything unrecognised is the unknown build, never a made-up version', () => {
  for (const odd of ['', '   ', undefined, null, 'fatal: not a git repository', 'v1-0-ga1b2c3d']) {
    assert.equal(describeBuild(odd), '0.0.0-dev')
  }
})

test('the app reads "0.0.0-dev" where the build has filled nothing in', () => {
  assert.equal(BUILD, '0.0.0-dev')
})

// The real git, in a repository of its own: what the label does as commits and
// tags come and go. The person's own git settings (signing every commit and tag
// and so asking for a passphrase) are kept out of it.
test('against real git: commit, tag, commit more, change a file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bizlog-build-id-'))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'tag.gpgsign=false',
        ...args,
      ],
      {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_SYSTEM: devNull },
      },
    ).trim()
  try {
    git('init', '--quiet')
    writeFileSync(join(dir, 'file.txt'), 'one')
    git('add', '.')
    git('commit', '--quiet', '-m', 'first')
    const first = git('rev-parse', '--short', 'HEAD')
    assert.equal(gitBuildId(dir), `0.0.0-dev-${first}`)

    git('tag', '-a', '-m', 'release', 'v1.0.0')
    assert.equal(gitBuildId(dir), '1.0.0')

    // A tag that isn't a version doesn't rename anything.
    git('tag', 'wip')
    assert.equal(gitBuildId(dir), '1.0.0')

    writeFileSync(join(dir, 'file.txt'), 'two')
    git('commit', '--quiet', '-am', 'second')
    const second = git('rev-parse', '--short', 'HEAD')
    assert.equal(gitBuildId(dir), `1.0.0+1.${second}`)

    writeFileSync(join(dir, 'file.txt'), 'three')
    assert.equal(gitBuildId(dir), `1.0.0+1.${second}-dirty`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('where git has nothing to say, the build is the unknown one', () => {
  const notARepository = mkdtempSync(join(tmpdir(), 'bizlog-build-id-'))
  try {
    assert.equal(gitBuildId(notARepository), '0.0.0-dev')
  } finally {
    rmSync(notARepository, { recursive: true, force: true })
  }
  assert.equal(gitBuildId(join(tmpdir(), 'bizlog-no-such-folder')), '0.0.0-dev')
})
