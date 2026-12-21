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

## On the phone (21 Dec 2026, 14:00–14:11)

Dev build `com.fitlog.app` against hosted staging, on the reference phone. `phone/sheet-login.png` and
`phone/sheet-onboarding.png` hold every screen on one page.

- Sign-in screens: welcome, sign up (email and password, and phone with a code), log in (email, and phone with a
  password), and forgot password.
- Google: "Continue with Google" opened Google's account chooser in an in-app tab. Picking the account came back to the
  app signed in and opened the six-step setup. The setup ran through targets and plan to "You are set" and Today. The
  test account's name and date of birth are made up. Captures of Google's own page are left out, because they show the
  owner's Google account.
- Found: the phone also has `com.fitlog.app.staging`, and both apps claim `fitlog://`. Android asked which app should
  open the return. Picking the staging app lost that sign-in, and the second try (picking this build) worked. A phone
  with one FitLog installed never sees this.
- Found: Google's chooser says "to continue to lybursudjkqbtflakflo.supabase.co", not "FitLog". Fixing that needs an
  app name and logo on the Google OAuth consent screen, or a custom Supabase domain. Both are owner settings.
