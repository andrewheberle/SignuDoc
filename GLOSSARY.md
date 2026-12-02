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
