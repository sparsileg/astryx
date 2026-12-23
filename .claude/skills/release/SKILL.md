---
name: release
description: Release Astryx - correct the Guide and tutorials, bump the version, run the complete test suite, commit, push, close finished issues, build on GitHub, and put the .deb in ~/Downloads
argument-hint: "[version, e.g. 1.132.0; left out: worked out from the changes]"
disable-model-invocation: true
---

# Release Astryx

Version asked for (may be empty): $ARGUMENTS

Typing `/release` is the go-ahead for everything below: the complete test
suite, commits, pushes to `main` (which deploy the web app), closing finished
issues, and pushing the version tag. Don't ask again for those. The GitHub
release stays a draft; never publish it.

Stop and ask only where a step says so. If you stop, say what is already done
and what isn't. Run a step's independent commands at the same time, and
anything that takes minutes in the background.

## 1. See where things stand

- `git fetch --tags`, then: on `main`, and not behind `origin/main`. If it's
  behind or has diverged, stop and ask.
- The last release is the newest `v*` tag by version
  (`git tag --list 'v*' --sort=-v:refname`).
- Read every commit since that tag, and any uncommitted changes. Uncommitted
  work goes into the release if it's plainly finished; if it looks half done
  or you can't tell what it's for, stop and ask.
- Nothing changed since the last release: say so and stop.

## 2. Software up to date

- `just outdated` must list nothing. If it does, update what it lists
  ("To update" in `docs/astryx-build-release.md`), so that step 5 tests the
  update. Stop and ask if an update is a new major version or needs more than
  small code changes.
- `just audit`. With everything at its latest, an advisory still listed has no
  fix to take: put it in the report and go on. If `cargo audit` isn't
  installed, say so in the report; the GitHub build runs it too.

## 3. Guide and tutorials

They must agree 100% with each other and with how the app works. The tests
check structure and some figures, not whether the wording is true, so read:

- For each change since the last release that a user could notice, search every
  chapter in `guide/chapters/` and every tutorial in `src/js/tutorials/`, and
  `src/js/tooltips.js`, for statements about it. Compare them with the code,
  and correct what's wrong or missing.
- If a view shown in a Guide screenshot looks different now, retake that one:
  `just ui-guide-shots <id>`, and look at the new picture.
- If a chapter changed: `just guide-html`.
- If the target database changed: `just guide-stats`, and update the Target
  Database appendix from it.

## 4. Version

- Use the version asked for. If none was, work it out from all the changes
  since the last release: y for any new feature or behavior, however small
  (z goes back to 0); z when there are only bug fixes, UI tweaks and tutorial
  or Guide updates. x is Stan's decision: if the changes seem to call for it,
  stop and ask.
- It must be newer than the last tag, and have no tag or GitHub release yet.
- `just bump <version>`.

## 5. Complete test suite

- `just test-all`.
- On a failure, find the cause and fix it: the app if the app is wrong, the
  test only if the test is wrong or a deliberate change made it out of date.
  Never loosen, skip or delete a test, or re-record a snapshot, to make a
  failure go away. Stop and ask if the fix needs a decision about how the app
  should behave.
- While fixing, rerun only what failed. Then run `just test-all` again from
  the start: the release needs one complete clean run on the final code.
- A check that fails once and then passes is a problem to look into, not a
  pass. Repeat it several times, and fix the cause or report it.

## 6. Commit and push

- Commit what's uncommitted in sensible pieces, each naming its issue as
  `git log` does, and the version by itself as `Bump to <version>`. Stage
  files by name, and check that nothing private is in them: the repo is
  public.
- `git push origin main`.

## 7. Close finished issues

- Look at each open issue named in the commits since the last release. Close
  it only if its acceptance criteria are all met: tick them, comment with the
  commit, close it, and set it to Done on the project board (owner
  `sparsileg`, project 4).
- Leave open anything partly done, on hold, or waiting for Stan to do or check
  something, and list it in the report.

## 8. Build on GitHub

- Check that `HEAD` is the pushed, tested commit, then
  `git tag v<version>` and `git push origin v<version>`.
- Find the `release` run for that tag and wait for it in the background
  (`gh run watch <id> --exit-status`). It has taken 15 to 20 minutes.
- If a job fails, read its log. For a passing fault (network, runner):
  `gh run rerun <id> --failed`. If the code or workflow needs a fix, make it,
  test it and push it, then stop and ask before moving the tag or deleting the
  draft release ("Iterating using the same tag" in
  `docs/astryx-build-release.md`).

## 9. The .deb

- `gh release download v<version> --pattern 'Astryx_*_amd64.deb' --dir ~/Downloads`
- Check it with `dpkg-deb -f <file> Package Version Architecture`: the version
  must be the new one. Don't install it, and leave older .debs alone.

## 10. Report

Play 10 beeps:
`for i in $(seq 10); do paplay /usr/share/sounds/freedesktop/stereo/bell.oga; done`

Then say, briefly: the version and why that number; what's in it; what was
corrected in the Guide and tutorials; the test results, with anything that
failed and how it was fixed; issues closed and left open; the build's result
and that the release is a draft, which the Downloads page on astryx.tools doesn't
offer until Stan publishes it (`gh release edit v<version> --draft=false
--latest`); where the .deb is and the command to install
it; and anything skipped or that needs Stan.
