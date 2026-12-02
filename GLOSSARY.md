# SignuDoc on Cloudflare Workers

> **Fork-only file. Do not include it in any upstream pull request.**

The words this fork uses for SignuDoc as it runs on Workers, and for keeping
the fork in step with upstream.

## Language

### Bot checks

**Bot check**:
The proof a browser gives that a person, not a script, is making a
**Protected request**: Cloudflare Turnstile or Vercel BotID.
_Avoid_: Bot protection, captcha, challenge

**Protected request**:
A request the **Bot check** guards: sign-up, sign-in, password reset,
sending a verification email, the contact form and first-run setup.
_Avoid_: Sign-in (for all of them), bot-protected route

### Keeping in step with upstream

**Daily check**:
A test of the fork with upstream's latest main merged in, run against the
Worker, once a day or by hand.
_Avoid_: Workers upstream check (the workflow, which also tests each push to
the fork), nightly build

**Trial run**:
A hand-started run of the check against an upstream ref other than main. It
is not a **Daily check**.
_Avoid_: Manual run (a hand run against main is a **Daily check**)

**Tracking issue**:
The one open issue saying the **Daily check** fails, from its first failure
until it passes again.
_Avoid_: Failure issue, CI issue

**Release reminder**:
The open issue that stands for an **Upstream release** the fork has not
merged yet.
_Avoid_: Release issue, update pull request

**Unfinished run**:
A **Daily check** that stopped with no stage failed but not every stage
succeeded. It neither passes nor fails.
_Avoid_: Cancelled run (the time limit stops runs too)

### Releases and instances

**Upstream release**:
A version upstream publishes, such as v0.9.5.
_Avoid_: Release (on its own)

**Deployment tag**:
A tag on the fork, named for the **Upstream release** it is built on and a
count, that deploys to the fork's own **Instance**.
_Avoid_: Release tag

**Workers release**:
A **Deployment tag** published for others, with its artefacts, once it has
deployed.
_Avoid_: Fork release, release (on its own)

**Instance**:
One SignuDoc run from this fork on a Cloudflare account, with its own Worker,
buckets and database.
_Avoid_: Deployment (that is the act), site
