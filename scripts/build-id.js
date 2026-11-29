import { execFileSync } from 'node:child_process'
import process from 'node:process'

//
// What this copy of Bizlog says it is: a label for the build, worked out from
// git when the app is built. Nothing is written down by hand and nothing is
// committed to change it — a commit can't contain its own hash, and a version
// number typed into package.json goes stale the moment the next commit lands.
// So package.json's "version" stays a placeholder (0.0.0), and the tags are the
// versions: tag a commit v1.0.0 and that commit is 1.0.0.
//
//   0.0.0-dev-abc1234        no release has been tagged yet: the commit it is
//   1.0.0                    exactly the commit tagged v1.0.0
//   1.0.0+14.abc1234         14 commits after v1.0.0 (what git describe calls
//                            v1.0.0-14-gabc1234), on its way to the next one
//   …-dirty                  added to any of these when the files being built
//                            differ from the commit — it's what's on your disk,
//                            not what's in git
//   0.0.0-dev                git isn't there (a downloaded ZIP, say)
//
// Only tags that look like v1.2.3 count, so a stray tag can't rename the app.
//
const UNKNOWN = '0.0.0-dev'

const TAGGED = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)-(\d+)-g([0-9a-f]+)(-dirty)?$/
const UNTAGGED = /^([0-9a-f]+)(-dirty)?$/

// `git describe --long --dirty --always` turned into the label above.
export function describeBuild(described) {
  const text = String(described ?? '').trim()
  const tagged = TAGGED.exec(text)
  if (tagged) {
    const [, version, count, hash, dirty = ''] = tagged
    return (Number(count) === 0 ? version : `${version}+${count}.${hash}`) + dirty
  }
  const untagged = UNTAGGED.exec(text)
  if (untagged) return `0.0.0-dev-${untagged[1]}${untagged[2] ?? ''}`
  return UNKNOWN
}

export function gitBuildId(cwd = process.cwd()) {
  try {
    const described = execFileSync(
      'git',
      ['describe', '--tags', '--match', 'v[0-9]*', '--long', '--dirty', '--always'],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return describeBuild(described)
  } catch {
    return UNKNOWN
  }
}
