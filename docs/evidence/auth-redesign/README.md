# Sign-in and sign-up redesign (21 Dec 2026)

Branch `ui/auth-redesign`, on top of MB-1.google.

| Screen | Before | After |
|---|---|---|
| Welcome (A-02) | `before-welcome-phone.png` (phone, MB-1.google build) | `after-welcome-light.png` |
| Log in (A-04) | `before-login.png` (SC-5 capture) | `after-login-light.png`, `after-login-dark.png` |
| Sign up (A-03) | `before-signup.png` (SC-5 capture) | same layout as log in: Google, "or", method choice, fields, one lime button |

The after captures come from the web preview at 412 × 915 against staging's public keys. Web shows layout only; the
phone build is the real check.

What changed:
- The Google button follows Google's branding guidelines: the standard colour G on Google's own light or dark button.
  It comes first on the welcome screen and sits above the form on sign-up and log-in, with an "or" line under it.
- Each screen has one lime action. The other routes ("Forgot password?", "I already have an account", "New here?") are
  links.
- The method choice is two quiet segmented controls instead of four chips under two headings.
- Show or hide the password with an eye button inside the field.
- The language chip sits in the top corner of the welcome screen.
- Google sign-in and sign-up go through Supabase Auth's own OAuth flow (PKCE, in-app browser), on every platform.
